// Offline copy of Field Reports: registers sw.js for this page only, saves
// the files this page already loaded into the same cache (the service worker
// only sees requests made after it starts), and can turn it all off again.
export const CACHE = 'emt-field-v1';
export const OFFLINE_NOTE = 'Works offline after you have opened it once online on this device. Map tiles may be missing offline.';
const supported = () => 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;

/** Start the offline copy. Returns 'on', 'unsupported' or an error message. */
export async function enableOffline() {
  if (!supported()) return 'unsupported';
  try {
    await navigator.serviceWorker.register('sw.js', { scope: './field' });
    await saveLoaded();
    return 'on';
  } catch (e) { return e?.message || String(e); }
}
/** Put this page and the same-site files it has loaded into the cache. */
export async function saveLoaded() {
  const here = location.origin;
  const urls = new Set([location.href.split('#')[0].split('?')[0]]);
  for (const e of performance.getEntriesByType('resource')) { try { const u = new URL(e.name); if (u.origin === here) urls.add(u.href.split('#')[0]); } catch { /* skip */ } }
  const c = await caches.open(CACHE);
  await Promise.all([...urls].map(async (u) => { try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) await c.put(u, r); } catch { /* offline now: keep what is saved */ } }));
  return urls.size;
}
/** Turn the offline copy off: unregister and delete the saved files. */
export async function disableOffline() {
  if (!('serviceWorker' in navigator)) return;
  for (const r of await navigator.serviceWorker.getRegistrations()) if (/\/field$/.test(new URL(r.scope).pathname)) await r.unregister();
  for (const k of await caches.keys()) if (k.startsWith('emt-field-')) await caches.delete(k);
}
