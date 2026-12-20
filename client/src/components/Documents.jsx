import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { api, openDocument, documentUrl } from '../lib/api.js';

// Everything the group needs on the road: tickets, bookings, IDs and visas, insurance, photos.
const KIND = {
  flight: ['plane', 'Flight'], train: ['train', 'Train'], bus: ['bus', 'Bus'], hotel: ['bed', 'Stay'],
  id: ['shield', 'ID / visa'], insurance: ['shield', 'Insurance'], other: ['file', 'Document'],
};
const FILTERS = [
  ['all', 'All', () => true],
  ['travel', 'Tickets', (d) => ['flight', 'train', 'bus'].includes(d.kind)],
  ['hotel', 'Stays', (d) => d.kind === 'hotel'],
  ['id', 'IDs & visas', (d) => d.kind === 'id'],
  ['insurance', 'Insurance', (d) => d.kind === 'insurance'],
  ['photos', 'Photos', (d) => isImage(d)],
];
const isImage = (d) => /^image\/(jpeg|png|webp)$/.test(d.mime);
// ID numbers are partly hidden on the cards; the full number is in the file itself.
const MASKED = new Set(['passport_no', 'visa_no']);
const mask = (v) => (v.length > 4 ? `${v.slice(0, 2)}${'•'.repeat(v.length - 4)}${v.slice(-2)}` : v);
// The fields worth showing on a ticket card, in order.
const SHOW = [
  ['flight', 'Flight'], ['train', 'Train'], ['pnr', 'PNR'], ['booking_ref', 'Booking ref'], ['terminal', 'Terminal'],
  ['departure', 'Departs'], ['arrival', 'Arrives'], ['seat', 'Seat'], ['coach', 'Coach'], ['berth', 'Berth'],
  ['check_in', 'Check-in'], ['check_out', 'Check-out'], ['room', 'Room'], ['baggage', 'Baggage'],
  ['passport_no', 'Passport'], ['visa_no', 'Visa'], ['policy_no', 'Policy'], ['valid_until', 'Valid until'], ['helpline', 'Helpline'],
];
const SUGGEST = {
  flight: ['Which terminal is our flight?', 'What time is boarding?', 'How much check-in baggage do we have?'],
  train: ['Which coach and berth are we in?', 'What is the train PNR?'],
  hotel: ["What's the hotel check-in time?", "What's the hotel address?", 'Is breakfast included?'],
  bus: ['Where is the bus boarding point?'],
  id: ['When does the passport expire?'],
  insurance: ["What's the insurance helpline?", 'What is the policy number?'],
  other: ['What does this document cover?'],
};
const METHOD = {
  field: 'Read straight from the document',
  ai: 'Written from your documents',
  claude: 'Answered by Claude from your documents',
  search: 'Best matching line from your documents',
  none: '',
};

const readAsBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});
const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};
// Phone photos are often 4-12 MB: shrink to at most 2000 px as JPEG before upload. Text stays
// readable and uploads are much faster.
async function shrinkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900_000) return { mime: file.type, b64: await readAsBase64(file) };
  try {
    const bmp = await createImageBitmap(file);
    const f = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return { mime: 'image/jpeg', b64: await readAsBase64(blob) };
  } catch {
    return { mime: file.type, b64: await readAsBase64(file) };
  }
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseDay(v) {
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = v.match(/^(\d{1,2})[\s/.-]([A-Za-z]{3})[A-Za-z]*[\s/.-](\d{2,4})$/);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) return new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = v.match(/^(\d{1,2})[\s/.-](\d{1,2})[\s/.-](\d{2,4})$/); // Indian/European order: day first
  if (m) return new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
  return null;
}
// Many countries want a passport valid 6 months beyond the trip.
function expiryWarning(d, trip) {
  const v = d.fields?.valid_until?.[0];
  const when = v && parseDay(v);
  if (!when || Number.isNaN(when.getTime())) return null;
  const end = new Date(`${String(trip.end_date).slice(0, 10)}T00:00:00`);
  const sixMonths = new Date(end); sixMonths.setMonth(sixMonths.getMonth() + 6);
  if (when < end) return { level: 'bad', text: 'Expires before the trip ends' };
  if (d.kind === 'id' && when < sixMonths) return { level: 'warn', text: 'Expires within 6 months of the trip: some countries refuse entry' };
  return null;
}

function Thumb({ tripId, doc, onOpen }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let u = '';
    documentUrl(tripId, doc.id).then((x) => { u = x; setUrl(x); }).catch(() => {});
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [tripId, doc.id]);
  return (
    <button type="button" className="doc-thumb" onClick={onOpen} aria-label={`Open ${doc.filename}`}>
      {url ? <img src={url} alt="" /> : <span className="spinner" />}
    </button>
  );
}

const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export default function Documents({ tripId, trip, canEdit, flash, tick }) {
  const [docs, setDocs] = useState(null);
  const [uploading, setUploading] = useState('');
  const [drag, setDrag] = useState(false);
  const [paste, setPaste] = useState(null); // { name, text } while the paste box is open
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answers, setAnswers] = useState([]);
  const [filter, setFilter] = useState('all');
  const fileInput = useRef(null);
  const cameraInput = useRef(null);

  const load = () => api(`/trips/${tripId}/documents`).then((d) => setDocs(d.documents)).catch((e) => flash(e.message));
  useEffect(() => { load(); }, [tripId, tick]);

  const upload = async (filename, mime, data_b64) => {
    setUploading(filename);
    try {
      const { document: d } = await api(`/trips/${tripId}/documents`, { method: 'POST', body: { filename, mime, data_b64 } });
      const n = Object.keys(d.fields ?? {}).length;
      flash(/^image\//.test(mime) && !d.chunks
        ? `${d.filename}: saved (no text found in the photo)`
        : `${d.filename}: read as ${KIND[d.kind] ? `a ${KIND[d.kind][1].toLowerCase()}` : 'a document'}${n ? `, found ${n} key detail${n > 1 ? 's' : ''}` : ''}`);
      load();
    } catch (e) {
      flash(e.message);
    } finally {
      setUploading('');
    }
  };

  const onFiles = async (files) => {
    for (const f of [...files]) {
      const low = f.name.toLowerCase();
      const type = f.type || (low.endsWith('.pdf') ? 'application/pdf' : /\.(jpe?g)$/.test(low) ? 'image/jpeg' : low.endsWith('.png') ? 'image/png' : 'text/plain');
      if (/^image\/(heic|heif)$/.test(type) || /\.(heic|heif)$/.test(low)) { flash(`${f.name}: HEIC photos can't be opened here. Use JPG or PNG, or a screenshot.`); continue; }
      const { mime, b64 } = await shrinkPhoto(f.type ? f : new File([f], f.name, { type }));
      if (b64.length * 0.75 > 8 * 1024 * 1024) { flash(`${f.name} is over 8 MB`); continue; }
      await upload(mime === 'image/jpeg' && !/\.jpe?g$/.test(low) ? f.name.replace(/\.[^.]+$/, '') + '.jpg' : f.name, mime || type, b64);
    }
  };

  const savePaste = async (e) => {
    e.preventDefault();
    const name = (paste.name.trim() || 'Pasted booking').replace(/\.txt$/i, '');
    await upload(`${name}.txt`, 'text/plain', toBase64(paste.text));
    setPaste(null);
  };

  const ask = async (q) => {
    const text = (q ?? question).trim();
    if (text.length < 2) return;
    setAsking(true);
    try {
      const out = await api(`/trips/${tripId}/documents/ask`, { method: 'POST', body: { question: text } });
      setAnswers((a) => [{ q: text, ...out }, ...a].slice(0, 8));
      setQuestion('');
    } catch (e) {
      flash(e.message);
    } finally {
      setAsking(false);
    }
  };

  const remove = async (d) => {
    if (!window.confirm(`Delete ${d.filename} for everyone on this trip?`)) return;
    try { await api(`/trips/${tripId}/documents/${d.id}`, { method: 'DELETE' }); load(); } catch (e) { flash(e.message); }
  };

  if (!docs) return <p className="muted">Loading…</p>;
  const kinds = [...new Set(docs.map((d) => d.kind))];
  const shownDocs = docs.filter(FILTERS.find(([k]) => k === filter)[2]);
  const counts = Object.fromEntries(FILTERS.map(([k, , f]) => [k, docs.filter(f).length]));
  const suggestions = (kinds.length ? kinds : []).flatMap((k) => SUGGEST[k] ?? []).slice(0, 4);

  return (
    <div className="stack">
      <div className="card ask-card">
        <div className="row spread wrap">
          <h3><Icon name="sparkle" size={18} /> Ask about your documents</h3>
          <span className="muted small">Everyone on the trip can ask</span>
        </div>
        <form className="ask-row" onSubmit={(e) => { e.preventDefault(); ask(); }}>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500}
            placeholder={docs.length ? 'e.g. Which terminal is our flight? When does my passport expire?' : 'Upload a document first, then ask anything about it'}
            disabled={!docs.length} />
          <button disabled={asking || !docs.length || question.trim().length < 2}><Icon name="send" size={16} /> {asking ? 'Looking…' : 'Ask'}</button>
        </form>
        {suggestions.length > 0 && (
          <div className="row wrap suggest-qs">
            {suggestions.map((s) => <button key={s} type="button" className="chip" onClick={() => ask(s)} disabled={asking}>{s}</button>)}
          </div>
        )}
        {answers.map((a, i) => (
          <div key={i} className="answer">
            <p className="q">{a.q}</p>
            <p className="a">{a.answer}</p>
            {a.sources?.length > 0 && (
              <div className="answer-src">
                {METHOD[a.method] && <span className="muted small">{METHOD[a.method]}{a.answered_by ? ` by ${a.answered_by}` : ''} ·</span>}
                {a.sources.map((s, j) => (
                  <button key={j} type="button" className="linklike small" onClick={() => openDocument(tripId, s.document_id).catch((e) => flash(e.message))}>
                    {s.n ? `[${s.n}] ` : ''}{s.filename}{s.page ? `, page ${s.page}` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {canEdit && (
        <div
          className={`dropzone ${drag ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
        >
          <Icon name="upload" size={28} />
          {uploading
            ? <p><span className="spinner inline" /> Reading {uploading}… <span className="muted small">(the first upload can take half a minute)</span></p>
            : <p><strong>Drop documents and photos here</strong><br /><span className="muted small">Tickets, hotel bookings, passports, visas, insurance. PDF, photo (JPG, PNG) or text, up to 8 MB. Text in photos is read too.</span></p>}
          <div className="row wrap center">
            <button type="button" disabled={Boolean(uploading)} onClick={() => fileInput.current.click()}><Icon name="upload" size={15} /> Choose files</button>
            <button type="button" className="ghost" disabled={Boolean(uploading)} onClick={() => cameraInput.current.click()}><Icon name="camera" size={15} /> Take a photo</button>
            <button type="button" className="ghost" disabled={Boolean(uploading)} onClick={() => setPaste({ name: '', text: '' })}>Paste text</button>
          </div>
          <input ref={fileInput} type="file" accept=".pdf,.txt,.eml,.html,.jpg,.jpeg,.png,.webp,application/pdf,text/plain,image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        </div>
      )}

      {paste && (
        <form className="card stack" onSubmit={savePaste}>
          <h3>Paste a booking</h3>
          <p className="muted small">Copy the text from your confirmation email or app and paste it here.</p>
          <input placeholder="Name, e.g. Hotel Pearl Palace" value={paste.name} onChange={(e) => setPaste({ ...paste, name: e.target.value })} maxLength={120} />
          <textarea rows={8} value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} required minLength={20}
            placeholder={'Booking reference: ABC123\nCheck-in: 21 Dec from 14:00\n…'} />
          <div className="row">
            <button disabled={paste.text.trim().length < 20 || Boolean(uploading)}>Save</button>
            <button type="button" className="ghost" onClick={() => setPaste(null)}>Cancel</button>
          </div>
        </form>
      )}

      {docs.length === 0 && !canEdit && <p className="muted">No documents uploaded yet.</p>}
      {docs.length > 2 && (
        <div className="row wrap doc-filters">
          {FILTERS.filter(([k]) => k === 'all' || counts[k]).map(([k, l]) => (
            <button key={k} type="button" className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l} <span className="muted">{counts[k]}</span></button>
          ))}
        </div>
      )}
      <div className="ticket-grid">
        {shownDocs.map((d) => {
          const photo = isImage(d);
          const [icon, label] = photo && !d.chunks ? ['image', 'Photo'] : KIND[d.kind] ?? KIND.other;
          const shown = SHOW.filter(([k]) => d.fields?.[k]?.length).slice(0, 6);
          const warn = expiryWarning(d, trip);
          const open = () => openDocument(tripId, d.id).catch((e) => flash(e.message));
          return (
            <div key={d.id} className={`ticket-card ${d.kind} ${photo ? 'photo' : ''}`}>
              {photo && <Thumb tripId={tripId} doc={d} onOpen={open} />}
              <div className="ticket-head">
                <span className="ticket-icon"><Icon name={icon} size={20} /></span>
                <div className="grow">
                  <strong title={d.filename}>{d.filename}</strong>
                  <small className="muted">{label}{photo ? '' : ` · ${d.page_count} page${d.page_count > 1 ? 's' : ''}`} · {size(d.size_bytes)} · {d.uploaded_by_name ?? 'someone'}</small>
                </div>
              </div>
              {warn && <p className={`doc-warn ${warn.level}`}><Icon name="alert" size={15} /> {warn.text}</p>}
              {shown.length > 0 ? (
                <dl className="ticket-fields">
                  {shown.map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{d.fields[k].slice(0, 2).map((v) => (MASKED.has(k) ? mask(v) : v)).join(', ')}</dd></div>)}
                </dl>
              ) : !photo || d.chunks ? <p className="muted small">No standard details found; you can still ask about it.</p> : null}
              <div className="row ticket-actions">
                <button type="button" className="ghost small" onClick={open}>Open</button>
                {d.fields?.flight?.[0] && (
                  <a className="small" href={`https://www.google.com/search?q=${encodeURIComponent(`${d.fields.flight[0]} flight status`)}`} target="_blank" rel="noreferrer">Live flight status</a>
                )}
                {d.fields?.pnr?.[0] && d.kind === 'train' && (
                  <a className="small" href="https://www.indianrail.gov.in/enquiry/PNR/PnrEnquiry.html" target="_blank" rel="noreferrer">Check PNR status</a>
                )}
                {canEdit && <button type="button" className="ghost small push" onClick={() => remove(d)} aria-label={`Delete ${d.filename}`}><Icon name="trash" size={15} /></button>}
              </div>
            </div>
          );
        })}
      </div>
      {docs.length > 0 && shownDocs.length === 0 && <p className="muted">Nothing in this group.</p>}
      <p className="muted small">Only people on this trip can see these. Passport and visa numbers are partly hidden on the cards. Text in photos is read on TripMate's own server.</p>
    </div>
  );
}
