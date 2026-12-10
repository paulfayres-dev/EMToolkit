// "+ Facility" on any MapLibre map: click the map, fill a short form, and the
// facility is saved to the shared facilities register (js/facilities.js), so it
// shows on the Facilities page, in the Hazmat plume tool and on every other map
// that reads the register. Usage: attachAddFacility(map, { onAdded(f) {} }).
import { FAC_CATS, LIFELINES, facilityDefaults, addFacility, isSensitive } from './facilities.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CSS = `
.afx { position: absolute; top: 10px; left: 10px; z-index: 4; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; max-width: calc(100% - 70px); font-size: 13px; }
.afx .afbtn { background: rgba(5, 9, 14, .9); font-size: 12.5px; font-weight: 600; padding: 6px 11px; white-space: nowrap; }
.afx .afbtn.on { border-color: #2ee6a6; color: #2ee6a6; }
.afx .afhint { background: rgba(5, 9, 14, .92); border: 1px solid var(--line, #263241); border-radius: 8px; padding: 5px 9px; font-size: 12px; color: var(--text, #e6edf5); }
.afx .afpanel { background: var(--panel-solid, #0d131c); border: 1px solid var(--line, #263241); border-radius: 10px; padding: 10px 12px; width: min(300px, calc(100vw - 40px)); box-shadow: 0 8px 24px rgba(0, 0, 0, .45); max-height: min(70vh, 520px); overflow-y: auto; }
.afx .afpanel h3 { margin: 0 0 6px; font-size: 13px; }
.afx .afpanel label { display: block; margin: 0 0 7px; font-size: 12px; color: var(--muted, #9fb0c3); white-space: normal; cursor: default; }
.afx .afpanel { overflow-x: hidden; }
.afx .afpanel input:not([type=checkbox]), .afx .afpanel select { width: 100%; box-sizing: border-box; margin-top: 2px; }
.afx .afpanel label.afchk { cursor: pointer; display: flex; flex-direction: row; align-items: center; justify-content: flex-start; gap: 7px; color: var(--text, #e6edf5); font-size: 12.5px; }
.afx .afpanel input[type=checkbox] { width: auto; margin: 0; flex: none; }
.afx.afinline { position: relative; top: auto; left: auto; max-width: none; z-index: 5; }
.afx.afinline .afslot { position: absolute; top: calc(100% + 6px); left: 0; }
.afx.afinline .afslot:empty { display: none; }
.afx .afpanel .afrow { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
.afx .afpanel .afmeta { font-size: 11.5px; color: var(--muted, #9fb0c3); margin: 0 0 7px; }
.afx .afpanel .afwarn { font-size: 11.5px; color: #ffafcc; margin: 0 0 7px; }
.afx .afpanel .afok { color: #2ee6a6; font-size: 12.5px; margin: 0 0 6px; }
.afx.hidden { display: none; }
@media (max-width: 600px) { .afx { top: 8px; left: 8px; } }
`;
function injectCss() {
  if (typeof document === 'undefined' || document.getElementById('afx-css')) return;
  const st = document.createElement('style'); st.id = 'afx-css'; st.textContent = CSS; document.head.appendChild(st);
}

/**
 * Add a "+ Facility" button to a MapLibre map. Click it, click the map, fill the form, Save.
 * opts: { onAdded(facility), label, defaultCat, inline: element to put the button in (else top left of the map) }. Returns { pick(), cancel(), destroy(), el }.
 */
export function attachAddFacility(map, opts = {}) {
  injectCss();
  const root = map.getContainer();
  const box = document.createElement('div'); box.className = opts.inline ? 'afx afinline' : 'afx';
  box.innerHTML = `<button type="button" class="afbtn" title="Add a facility to the shared facilities register">${esc(opts.label || '+ Facility')}</button><div class="afslot"></div>`;
  if (opts.inline) opts.inline.prepend(box); else root.appendChild(box);
  const btn = box.querySelector('.afbtn'), slot = box.querySelector('.afslot');
  let mode = null, marker = null, down = null, lastCat = opts.defaultCat || 'school', touched = {};

  const clearMarker = () => { marker?.remove(); marker = null; };
  function cancel() {
    mode = null; slot.innerHTML = ''; btn.classList.remove('on'); btn.textContent = opts.label || '+ Facility';
    map.getCanvas().style.cursor = ''; clearMarker();
  }
  function pick() {
    cancel(); mode = 'pick'; btn.classList.add('on'); btn.textContent = 'Cancel';
    slot.innerHTML = '<div class="afhint">Click the map where the facility is.</div>';
    map.getCanvas().style.cursor = 'crosshair';
  }
  function form(lat, lon) {
    mode = 'form'; map.getCanvas().style.cursor = ''; touched = {};
    clearMarker();
    if (globalThis.maplibregl?.Marker) marker = new globalThis.maplibregl.Marker({ color: '#2ee6a6' }).setLngLat([lon, lat]).addTo(map);
    const d = facilityDefaults(lastCat);
    slot.innerHTML = `<form class="afpanel" novalidate>
      <h3>New facility</h3>
      <p class="afmeta">${lat.toFixed(5)}, ${lon.toFixed(5)}</p>
      <label>Name<input name="name" autocomplete="off" maxlength="200" required></label>
      <label>Category<select name="cat">${Object.entries(FAC_CATS).map(([k, c]) => `<option value="${k}"${k === lastCat ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
      <p class="afwarn"${isSensitive({ cat: lastCat }) ? '' : ' hidden'}>STEAR registrants stay on this device only. They are never shared. Use the address, not the person's name, if you can.</p>
      <label class="afchk"><input type="checkbox" name="critical"${d.critical ? ' checked' : ''}> Critical infrastructure</label>
      <label>Community lifeline<select name="lifeline"><option value="">None</option>${LIFELINES.map(l => `<option value="${l.id}"${l.id === d.lifeline ? ' selected' : ''}>${esc(l.label)}</option>`).join('')}</select></label>
      <label>Address (optional)<input name="addr" autocomplete="off" maxlength="300"></label>
      <div class="afrow"><button type="submit" class="small primary">Save</button><button type="button" class="small ghost" data-afcancel>Cancel</button></div>
    </form>`;
    const f = slot.querySelector('form');
    f.name.focus();
    f.critical.addEventListener('change', () => { touched.critical = true; });
    f.lifeline.addEventListener('change', () => { touched.lifeline = true; });
    f.cat.addEventListener('change', () => {
      const dd = facilityDefaults(f.cat.value);
      if (!touched.critical) f.critical.checked = dd.critical;
      if (!touched.lifeline) f.lifeline.value = dd.lifeline;
      f.querySelector('.afwarn').hidden = !isSensitive({ cat: f.cat.value });
    });
    f.querySelector('[data-afcancel]').addEventListener('click', cancel);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = f.name.value.trim();
      if (!name) { f.name.focus(); f.name.placeholder = 'Name the facility'; return; }
      const cat = f.cat.value; lastCat = cat;
      const rec = { name, cat, lat: +lat.toFixed(6), lon: +lon.toFixed(6), addr: f.addr.value.trim() || undefined,
        critical: f.critical.checked, lifeline: f.lifeline.value, ciSector: facilityDefaults(cat).ciSector, src: 'added on a map' };
      let saved;
      try { saved = addFacility(rec); } catch (err) { slot.querySelector('.afmeta').textContent = err.message; return; }
      clearMarker(); mode = null; btn.classList.remove('on'); btn.textContent = opts.label || '+ Facility';
      slot.innerHTML = `<div class="afpanel"><p class="afok">Saved ${esc(saved.name)} to Facilities.</p><p class="afmeta">${isSensitive(saved) ? 'Kept on this device only.' : 'It shows on the Facilities page and in the Hazmat tool.'}</p><div class="afrow"><a class="small" href="facilities.html">Open Facilities</a><button type="button" class="small ghost" data-afcancel>Close</button></div></div>`;
      slot.querySelector('[data-afcancel]').addEventListener('click', cancel);
      setTimeout(() => { if (mode === null && slot.querySelector('.afok')) cancel(); }, 6000);
      try { opts.onAdded?.(saved); } catch (err) { console.error(err); }
    });
  }

  btn.addEventListener('click', (e) => { e.stopPropagation(); if (mode) cancel(); else pick(); });
  // Take the click before the page's own map handlers see it, while picking.
  const onDown = (e) => { if (mode === 'pick') down = [e.clientX, e.clientY]; };
  const onClick = (e) => {
    if (mode !== 'pick' || !map.getCanvasContainer().contains(e.target)) return;
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; // a drag, not a click
    e.stopPropagation(); e.preventDefault();
    const r = map.getCanvas().getBoundingClientRect();
    const ll = map.unproject([e.clientX - r.left, e.clientY - r.top]);
    form(ll.lat, ll.lng);
  };
  const onKey = (e) => { if (e.key === 'Escape' && mode) cancel(); };
  root.addEventListener('pointerdown', onDown, true);
  root.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey);
  return {
    el: box, pick, cancel,
    destroy() { cancel(); root.removeEventListener('pointerdown', onDown, true); root.removeEventListener('click', onClick, true); document.removeEventListener('keydown', onKey); box.remove(); },
  };
}
