// Attached files (a signed order scan, a posted agenda) kept in this
// browser's IndexedDB. The app has no attachment storage on the server for
// these yet, so they stay on this device only: not in Backup and not shared
// when signed in. The page says so next to every attachment.

const DB = 'emt-files', ST = 'files', VER = 1;
export const MAX_BYTES = 10 * 1024 * 1024;
export const FILE_NOTE = 'Kept in this browser on this device only (not uploaded, not in Backup, not shared when signed in). Keep the original with the County Clerk.';
export const OK_TYPES = /^(application\/pdf|image\/(png|jpeg|gif|webp|heic|heif))$/;

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!globalThis.indexedDB) return rej(new Error('This browser cannot store files (no IndexedDB).'));
    const q = indexedDB.open(DB, VER);
    q.onupgradeneeded = () => q.result.createObjectStore(ST, { keyPath: 'id' });
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error || new Error('Could not open file storage.'));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode), r = fn(t.objectStore(ST));
    t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage refused the file (the device may be full).'));
  });
}
/** Why a file cannot be kept, or ''. */
export function fileProblem(file) {
  if (!file) return 'Pick a file.';
  if (file.size > MAX_BYTES) return `That file is ${(file.size / 1048576).toFixed(1)} MB; the limit is 10 MB. Scan at a lower resolution or as PDF.`;
  if (!OK_TYPES.test(file.type || '')) return 'Attach a PDF or a picture (PNG, JPEG).';
  return '';
}
/** Keep a file; returns { id, name, size, type }. */
export async function putFile(file, owner = '') {
  const p = fileProblem(file); if (p) throw new Error(p);
  const id = globalThis.crypto?.randomUUID?.() || `f${Date.now()}${Math.random().toString(36).slice(2)}`;
  const rec = { id, owner, name: file.name || 'file', size: file.size, type: file.type, blob: file, at: new Date().toISOString() };
  await tx('readwrite', s => s.put(rec));
  return { id, name: rec.name, size: rec.size, type: rec.type };
}
export async function getFile(id) { return id ? tx('readonly', s => s.get(id)) : null; }
export async function deleteFile(id) { if (id) await tx('readwrite', s => s.delete(id)); }
export const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
