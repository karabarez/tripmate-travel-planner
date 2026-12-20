import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { api, authedBlobUrl } from '../lib/api.js';
import { useUser } from '../App.jsx';

// Trip photo album. Everyone on the trip can add photos; each person can change their own,
// editors and the owner can change any. Photos are shrunk in the browser before upload
// (phone photos are often 5-10 MB), and a small thumbnail is made for the grid.

const FULL_PX = 1600;
const THUMB_PX = 480;
function fmtDay(startIso, i) {
  const d = new Date(`${startIso.slice(0, 10)}T00:00:00`);
  d.setDate(d.getDate() + i);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

const blobToB64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = reject;
  r.readAsDataURL(blob);
});

async function resize(bmp, maxPx, quality) {
  const f = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
  return { blob, width: c.width, height: c.height };
}

/** Shrink a photo to at most 1600 px and make a 480 px thumbnail. Throws a friendly message on HEIC etc. */
async function preparePhoto(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${file.name}: this browser can't open that kind of photo. Use JPG, PNG or WebP (iPhone: Settings → Camera → Formats → Most Compatible).`);
  }
  let full = await resize(bmp, FULL_PX, 0.82);
  if (full.blob.size > 2.8 * 1024 * 1024) full = await resize(bmp, FULL_PX, 0.6);
  const thumb = await resize(bmp, THUMB_PX, 0.72);
  bmp.close?.();
  return { data_b64: await blobToB64(full.blob), thumb_b64: await blobToB64(thumb.blob), width: full.width, height: full.height };
}

/** Which trip day a photo belongs to, from the file's date. null when it's outside the trip. */
function dayFor(file, trip, days) {
  const t = new Date(file.lastModified);
  const start = new Date(`${trip.start_date.slice(0, 10)}T00:00:00`);
  const i = Math.floor((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - start) / 86400000);
  return i >= 0 && i < days ? i : null;
}

function useBlobUrl(path) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u = null, live = true;
    authedBlobUrl(path).then((x) => { if (live) setUrl(u = x); else URL.revokeObjectURL(x); }).catch(() => {});
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [path]);
  return url;
}

function Thumb({ tripId, photo, onOpen }) {
  const url = useBlobUrl(`/trips/${tripId}/photos/${photo.id}/thumb`);
  return (
    <button className="ph-thumb" onClick={onOpen} title={photo.caption || 'Open photo'}>
      {url ? <img src={url} alt={photo.caption || 'Trip photo'} loading="lazy" /> : <span className="spinner" />}
      {photo.caption && <span className="ph-cap">{photo.caption}</span>}
    </button>
  );
}

function Viewer({ tripId, trip, days, photos, index, setIndex, canChange, onChanged, flash }) {
  const p = photos[index];
  const url = useBlobUrl(`/trips/${tripId}/photos/${p.id}/full`);
  const [caption, setCaption] = useState(p.caption);
  useEffect(() => setCaption(p.caption), [p.id, p.caption]);
  const mine = canChange(p);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'Escape') setIndex(null);
      if (e.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
      if (e.key === 'ArrowRight' && index < photos.length - 1) setIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos.length]);

  const save = async (body) => {
    try { await api(`/trips/${tripId}/photos/${p.id}`, { method: 'PATCH', body }); onChanged(); } catch (e) { flash(e.message); }
  };
  const remove = async () => {
    if (!confirm('Delete this photo for everyone on the trip?')) return;
    try {
      await api(`/trips/${tripId}/photos/${p.id}`, { method: 'DELETE' });
      setIndex(photos.length > 1 ? Math.max(0, index - 1) : null);
      onChanged();
    } catch (e) { flash(e.message); }
  };

  return (
    <div className="ph-viewer" role="dialog" aria-label="Photo" onClick={(e) => e.target === e.currentTarget && setIndex(null)}>
      <button className="ph-close" onClick={() => setIndex(null)} aria-label="Close"><Icon name="close" size={22} /></button>
      {index > 0 && <button className="ph-nav left" onClick={() => setIndex(index - 1)} aria-label="Previous"><Icon name="left" size={28} /></button>}
      {index < photos.length - 1 && <button className="ph-nav right" onClick={() => setIndex(index + 1)} aria-label="Next"><Icon name="right" size={28} /></button>}
      <figure>
        {url ? <img src={url} alt={p.caption || 'Trip photo'} /> : <span className="spinner light" />}
        <figcaption>
          {mine ? (
            <form className="row wrap" onSubmit={(e) => { e.preventDefault(); save({ caption }); }}>
              <input className="grow" value={caption} maxLength={300} placeholder="Add a caption" onChange={(e) => setCaption(e.target.value)} />
              <select value={p.day_index ?? ''} onChange={(e) => save({ day_index: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">No day</option>
                {Array.from({ length: days }, (_, i) => <option key={i} value={i}>Day {i + 1} · {fmtDay(trip.start_date, i)}</option>)}
              </select>
              {caption !== p.caption && <button className="small">Save</button>}
            </form>
          ) : p.caption && <p>{p.caption}</p>}
          <div className="row spread small">
            <span>Added by {p.uploaded_by_name ?? 'someone'} · {index + 1} of {photos.length}</span>
            <span className="row">
              {url && <a className="ph-link" href={url} download={`trip-photo-${index + 1}.jpg`}><Icon name="download" size={15} /> Download</a>}
              {mine && <button className="ph-link danger" onClick={remove}><Icon name="trash" size={15} /> Delete</button>}
            </span>
          </div>
        </figcaption>
      </figure>
    </div>
  );
}

export default function Photos({ tripId, trip, days, role, flash, tick }) {
  const { user } = useUser();
  const [photos, setPhotos] = useState(null);
  const [day, setDay] = useState('auto');
  const [progress, setProgress] = useState(null);
  const [open, setOpen] = useState(null);
  const input = useRef(null);
  const camera = useRef(null);

  const load = () => api(`/trips/${tripId}/photos`).then((d) => setPhotos(d.photos)).catch((e) => flash(e.message));
  useEffect(() => { load(); }, [tripId, tick]);

  const canChange = (p) => p.uploaded_by === user?.id || role !== 'viewer';

  const upload = async (files) => {
    const list = [...files];
    if (!list.length) return;
    const problems = [];
    for (const [i, file] of list.entries()) {
      setProgress(`Adding ${i + 1} of ${list.length}…`);
      try {
        const prepared = await preparePhoto(file);
        await api(`/trips/${tripId}/photos`, { method: 'POST', body: {
          ...prepared,
          day_index: day === 'auto' ? dayFor(file, trip, days) : day === 'none' ? null : Number(day),
          taken_at: new Date(file.lastModified).toISOString(),
        } });
      } catch (e) {
        problems.push(e.message.startsWith(file.name) ? e.message : `${file.name}: ${e.message}`);
      }
    }
    setProgress(null);
    if (input.current) input.current.value = '';
    if (camera.current) camera.current.value = '';
    const added = list.length - problems.length;
    flash(problems.length ? problems[0] : `Added ${added} photo${added === 1 ? '' : 's'}`);
    load();
  };

  if (!photos) return <div className="page-loader"><span className="spinner" /></div>;

  const groups = [
    ...Array.from({ length: days }, (_, i) => ({ key: i, title: `Day ${i + 1}`, sub: fmtDay(trip.start_date, i), items: photos.filter((p) => p.day_index === i) })),
    { key: 'none', title: 'Other photos', sub: 'Not tied to a day', items: photos.filter((p) => p.day_index == null) },
  ].filter((g) => g.items.length);
  const ordered = groups.flatMap((g) => g.items);

  return (
    <div className="stack">
      <div className="card ph-head">
        <div className="grow">
          <h3><Icon name="image" size={19} /> Trip photos</h3>
          <p className="muted small">
            {photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'} from the group. ` : 'Nothing here yet. '}
            Everyone on the trip can add photos. Only people on this trip can see them.
          </p>
        </div>
        <div className="ph-actions">
          <label className="small muted">Put under
            <select value={day} onChange={(e) => setDay(e.target.value)}>
              <option value="auto">The day it was taken</option>
              {Array.from({ length: days }, (_, i) => <option key={i} value={i}>Day {i + 1}</option>)}
              <option value="none">No day</option>
            </select>
          </label>
          <button className="btn btn-accent" disabled={Boolean(progress)} onClick={() => input.current.click()}><Icon name="upload" size={17} /> {progress ?? 'Add photos'}</button>
          <button className="btn btn-ghost" disabled={Boolean(progress)} onClick={() => camera.current.click()}><Icon name="camera" size={17} /> Take a photo</button>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple hidden onChange={(e) => upload(e.target.files)} />
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => upload(e.target.files)} />
        </div>
      </div>

      {groups.map((g) => (
        <section key={g.key} className="card">
          <div className="row spread"><h3>{g.title}</h3><span className="muted small">{g.sub} · {g.items.length}</span></div>
          <div className="ph-grid">
            {g.items.map((p) => <Thumb key={p.id} tripId={tripId} photo={p} onOpen={() => setOpen(ordered.indexOf(p))} />)}
          </div>
        </section>
      ))}

      {open != null && ordered[open] && (
        <Viewer tripId={tripId} trip={trip} days={days} photos={ordered} index={open} setIndex={setOpen}
                canChange={canChange} onChanged={load} flash={flash} />
      )}
    </div>
  );
}
