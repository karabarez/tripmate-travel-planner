import { io } from 'socket.io-client';

const TOKEN_KEY = 'tripmate.token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => localStorage.setItem(TOKEN_KEY, t);

export async function logout() {
  localStorage.removeItem(TOKEN_KEY);
  if ('caches' in window) await caches.delete('tripmate-api');
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error ?? `request failed (${status})`);
    this.status = status;
    this.issues = body?.issues;
    this.body = body;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data);
  if (res.headers.get('x-from-cache')) data._offline = true;
  return data;
}

/** Authenticated .ics download (a plain link can't carry the bearer token). */
export async function downloadCalendar(tripId, title) {
  const res = await fetch(`/api/trips/${tripId}/calendar.ics`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, null);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: `${title}.ics` });
  a.click();
  URL.revokeObjectURL(url);
}

/** Fetch an uploaded ticket with the bearer token and open it in a new tab. */
export async function openDocument(tripId, docId) {
  const win = window.open('', '_blank'); // open synchronously so pop-up blockers allow it
  const res = await fetch(`/api/trips/${tripId}/documents/${docId}/file`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) { win?.close(); throw new ApiError(res.status, null); }
  const url = URL.createObjectURL(await res.blob());
  if (win) win.location.href = url; else window.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// A document's file as a blob: URL (for photo thumbnails). Caller revokes it.
export async function documentUrl(tripId, docId) {
  const res = await fetch(`/api/trips/${tripId}/documents/${docId}/file`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, null);
  return URL.createObjectURL(await res.blob());
}

/** Any signed-in file (photo, thumbnail) as a blob: URL. Caller revokes it. */
export async function authedBlobUrl(path) {
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, null);
  return URL.createObjectURL(await res.blob());
}

let socket = null;
export function getSocket() {
  if (!socket) socket = io({ auth: { token: getToken() }, autoConnect: true });
  return socket;
}
export function resetSocket() {
  socket?.disconnect();
  socket = null;
}

/** Place search via OpenStreetMap Nominatim (free; fine for MVP volumes). */
export async function searchPlaces(q, near) {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '5' });
  if (near?.lat != null) {
    const d = 0.3;
    params.set('viewbox', `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  }
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
  if (!res.ok) return [];
  return (await res.json()).map((p) => ({
    name: p.name || p.display_name.split(',')[0],
    label: p.display_name,
    lat: Number(p.lat),
    lng: Number(p.lon),
    category: p.type,
  }));
}
