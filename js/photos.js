// Photos for field reports, kept in this browser's IndexedDB (not
// localStorage, which is far too small for pictures). Each photo is shrunk to
// about 1600 px on its long side and saved as a JPEG. Redrawing the picture on
// a canvas also drops the file's EXIF data, including any GPS position the
// camera wrote into it: the report's own location is the one that counts.
// Photos are not part of the toolkit backup file; the page says so.

const DB = 'emt-photos', ST = 'photos', VER = 1;
export const MAX_SIDE = 1600, QUALITY = 0.8;
export const PHOTO_NOTE = 'Photos stay in this browser on this device. They are shrunk to about 1600 px (usually 200 to 600 KB each), are not in Backup, and are not uploaded. Use Download photos to keep copies.';

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!globalThis.indexedDB) return rej(new Error('This browser cannot store photos (no IndexedDB).'));
    const q = indexedDB.open(DB, VER);
    q.onupgradeneeded = () => { const s = q.result.createObjectStore(ST, { keyPath: 'id' }); s.createIndex('reportId', 'reportId'); };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error || new Error('Could not open photo storage.'));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode), s = t.objectStore(ST);
    let out; const r = fn(s);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error || new Error(/quota/i.test(t.error?.name) ? 'This device is out of space for photos.' : 'Photo storage failed.'));
  });
}

/** Shrink an image file to a JPEG blob no larger than MAX_SIDE on its long side. */
export async function shrink(file, maxSide = MAX_SIDE, quality = QUALITY) {
  if (!/^image\//.test(file.type || '')) throw new Error(`${file.name || 'That file'} is not a picture.`);
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { img = await new Promise((res, rej) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error(`Could not read ${file.name || 'that picture'}.`)); }; i.src = u; }); }
  const w0 = img.width, h0 = img.height, k = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  img.close?.();
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('Could not save that picture.');
  return { blob, w, h };
}

const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
/** Save one shrunk photo against a report. */
export async function addPhoto(reportId, { blob, w, h }, meta = {}) {
  const rec = { id: newId(), reportId, blob, w, h, size: blob.size, type: 'image/jpeg', at: new Date().toISOString(), ...meta };
  await tx('readwrite', s => s.put(rec));
  return rec;
}
/** Photos for a report, oldest first. */
export async function listPhotos(reportId) {
  const a = await tx('readonly', s => s.index('reportId').getAll(reportId)) || [];
  return a.sort((x, y) => x.at.localeCompare(y.at));
}
/** Photo counts for many reports: Map(reportId -> n). */
export async function photoCounts() {
  const all = await tx('readonly', s => s.getAll()) || [];
  const m = new Map(); for (const p of all) m.set(p.reportId, (m.get(p.reportId) || 0) + 1);
  return m;
}
export async function deletePhoto(id) { await tx('readwrite', s => s.delete(id)); }
export async function deleteForReports(ids) {
  const set = new Set(ids); if (!set.size) return 0;
  const all = await tx('readonly', s => s.getAll()) || [];
  const gone = all.filter(p => set.has(p.reportId));
  if (gone.length) await tx('readwrite', s => { for (const p of gone) s.delete(p.id); return null; });
  return gone.length;
}
