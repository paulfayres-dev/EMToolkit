// Briefings: the rules behind the page, free of the DOM so they can be tested.
// Templates and placeholders, audience filtering, the email file (.eml), the
// HTML sanitizer, fire weather thresholds and percentile levels, NWS gridpoint
// values for a day, KBDI trend, significant fires, distribution lists, the
// bilingual burn ban flyer, and a small PDF writer.
//
// Nothing here sends anything. The page builds files the user opens and sends
// in their own email program.

import { encode as qrEncode } from './qr.js';
import { SFP_COLORS, bandWords } from './nfdrsfeeds.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => (v === '' || v == null || !isFinite(+v) ? null : +v);
const pad2 = (n) => String(n).padStart(2, '0');

// ── dates ───────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ymdParts = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
/** "August 20, 2024" from "2024-08-20". */
export function longDate(s) { const p = ymdParts(s); return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : ''; }
/** "Tuesday, August 22, 2023". */
export function dayDate(s) { const p = ymdParts(s); if (!p) return ''; const w = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); return `${DAYS[w]}, ${MONTHS[p.m - 1]} ${p.d}, ${p.y}`; }
/** "20 de agosto de 2024". */
export function fechaLarga(s) { const p = ymdParts(s); return p ? `${p.d} de ${MESES[p.m - 1]} de ${p.y}` : ''; }
/** Local date YYYY-MM-DD of a time in a time zone. */
export function localYmd(t, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(new Date(t));
}
/** "07/27/2023 at 4:03 p.m." from a local "2023-07-27T16:03". */
export function fireWhen(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/); if (!m) return '';
  const date = `${m[2]}/${m[3]}/${m[1]}`; if (m[4] == null) return date;
  const h = +m[4], ap = h < 12 ? 'a.m.' : 'p.m.', h12 = h % 12 || 12;
  return `${date} at ${h12}:${m[5]} ${ap}`;
}

// ── percentile levels and thresholds (the user's reference table) ──────
export const LEVELS = [
  { n: 1, name: 'Low', min: 0, max: 49, color: '#c2d69b', key: 'green' },
  { n: 2, name: 'Moderate', min: 50, max: 74, color: '#95b3d7', key: 'blue' },
  { n: 3, name: 'High', min: 75, max: 89, color: '#ffff99', key: 'yellow' },
  { n: 4, name: 'Very High', min: 90, max: 96, color: '#fabf8f', key: 'orange' },
  { n: 5, name: 'Extreme', min: 97, max: 100, color: '#d99594', key: 'red' },
];
export const bandText = (L) => (L.n === 5 ? '97+' : `${L.min}-${L.max}`);
/** The risk level (1 to 5) for a percentile, from Risk Categories and Percentiles. */
export function levelOfPercentile(p) {
  const v = num(p); if (v == null || v < 0) return null;
  return LEVELS[v >= 97 ? 4 : v >= 90 ? 3 : v >= 75 ? 2 : v >= 50 ? 1 : 0];
}
export const levelN = (n) => LEVELS[(+n || 0) - 1] || null;
// The user's own words for an ERC band (burn ban update email, 75-89th
// percentile). Bands the user has not described are left as blanks to fill.
const ERC_WORDS = { 3: 'above average' };
const ERC_MEANING = 'any fires that do start have the potential to become large wildfires with higher resistance to control';
/** ERC percentile to the words the burn ban update uses: band, description, meaning. */
export function ercWords(p) {
  const L = levelOfPercentile(p); if (!L) return null;
  return {
    level: L, band: `${bandText(L)}${L.n === 5 ? '' : 'th'}`,
    description: ERC_WORDS[L.n] || `${L.name.toLowerCase()} (Level ${L.n})`,
    meaning: L.n >= 3 ? ERC_MEANING : '[describe what this ERC level means for fires that start]',
  };
}

const CRIT = { color: '#d99594', word: 'Critical' }, ELEV = { color: '#fabf8f', word: 'Elevated' }, BELOW = { color: '#c2d69b', word: 'Below critical' };
/** Cell color and word for each value, from the reference thresholds. Color is never the only signal. */
export const CELL = {
  temp: (t) => (num(t) == null ? null : +t >= 90 ? CRIT : BELOW),                          // 90 F or higher
  rh: (h) => (num(h) == null ? null : +h < 25 ? CRIT : +h < 30 ? ELEV : BELOW),            // under 25 critical, under 30 more fires
  wind20: (w) => (num(w) == null ? null : +w >= 20 ? CRIT : BELOW),                        // 20 mph or higher
  kbdi: (k) => (num(k) == null ? null : +k >= 575 ? { color: '#d99594', word: 'Drought' } : { color: '#c2d69b', word: 'Below drought' }),
  pct: (p) => { const L = levelOfPercentile(p); return L ? { color: L.color, word: `Level ${L.n} ${L.name}` } : null; },
  level: (n) => { const L = levelN(n); return L ? { color: L.color, word: `Level ${L.n} ${L.name}` } : null; },
  /** A percentile class 1 to 5 (TFS map class, or worked out from FEMS percentile levels) in the same colors as the levels. */
  cls: (n) => CELL.level(n),
};
/** Response category colors in the sample (Routine green to Enhanced red). */
export const CATEGORY_LEVEL = { 'Routine Operations': 1, 'Increased Awareness': 3, 'Proactive Response': 4, 'Enhanced Response': 5 };
export const CATEGORY_NAMES = Object.keys(CATEGORY_LEVEL);

/** KBDI trend: today's average minus the last saved analysis before today. */
export function kbdiTrend(date, avg, analyses = []) {
  const v = num(avg); if (v == null) return null;
  const prev = analyses.filter(a => a && !a.deletedAt && a.date < date && num(a.fuel?.kbdiAvg) != null).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!prev) return null;
  const d = Math.round(v - +prev.fuel.kbdiAvg);
  return { value: d, text: d > 0 ? `+${d}` : String(d), from: prev.date };
}

// ── NWS gridpoint data for one day ──────────────────────────────────────
const CONV = {
  'wmoUnit:degC': (c) => c * 9 / 5 + 32, 'wmoUnit:degF': (f) => f,
  'wmoUnit:km_h-1': (k) => k * 0.621371, 'wmoUnit:m_s-1': (m) => m * 2.236936, 'wmoUnit:kt': (k) => k * 1.150779,
  'wmoUnit:percent': (p) => p,
};
/** Hours in an ISO 8601 duration such as PT1H, PT13H or P1DT6H. */
export function isoHours(d) {
  const m = String(d || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/); if (!m) return 1;
  return Math.max(1, (+m[1] || 0) * 24 + (+m[2] || 0) + Math.round((+m[3] || 0) / 60));
}
/** One gridpoint property expanded to hourly [{t, v}] in US units. */
export function hourly(prop) {
  const out = []; if (!prop?.values) return out;
  const conv = CONV[prop.uom] || ((x) => x);
  for (const it of prop.values) {
    const [a, b] = String(it.validTime || '').split('/'), t0 = Date.parse(a); if (!isFinite(t0) || it.value == null) continue;
    for (let k = 0, n = Math.min(isoHours(b), 240); k < n; k++) out.push({ t: t0 + k * 3600000, v: conv(+it.value) });
  }
  return out;
}
const localHM = (t, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, h: +p.hour % 24 };
};
/**
 * The afternoon values for a local date (the window is local hours, default
 * noon to 8 pm): max temperature, min RH, max sustained wind, max gust, max
 * 20-ft wind, sky cover range, max Haines. Returns rounded US units and the
 * list of properties that had no value in the window.
 */
export function gridDay(props = {}, date, tz, { from = 12, to = 20 } = {}) {
  const pick = (name) => hourly(props[name]).filter(x => { const l = localHM(x.t, tz); return l.ymd === date && l.h >= from && l.h < to; }).map(x => x.v);
  const mx = (a) => (a.length ? Math.round(Math.max(...a)) : null), mn = (a) => (a.length ? Math.round(Math.min(...a)) : null);
  const t = pick('maxTemperature'), tAll = pick('temperature'), rh = pick('minRelativeHumidity'), rhAll = pick('relativeHumidity');
  const sky = pick('skyCover');
  const out = {
    tmax: mx(t.length ? t : tAll), rhmin: mn(rh.length ? rh : rhAll), wind: mx(pick('windSpeed')), gust: mx(pick('windGust')),
    wind20: mx(pick('twentyFootWindSpeed')), skyMin: mn(sky), skyMax: mx(sky), haines: mx(pick('hainesIndex')),
  };
  out.missing = Object.entries(out).filter(([, v]) => v == null).map(([k]) => k);
  return out;
}
export const skyText = (a, b) => (a == null ? '' : a === b ? `${a}% Cloud Coverage` : `${a}-${b}% Cloud Coverage`);

// ── sanitizer (a small tag list; works without a DOM) ───────────────────
const ALLOW = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', p: 'p', div: 'p', br: 'br', ul: 'ul', ol: 'ol', li: 'li', a: 'a', h3: 'h3', h4: 'h4' };
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'head', 'title', 'textarea', 'select', 'button', 'form', 'frameset', 'frame', 'applet']);
const SAFE_URL = /^(https?:|mailto:|tel:)/i;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const attrOf = (attrs, name) => { const m = String(attrs || '').match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')); return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : null; };
/** Keep only simple formatting (b, i, u, p, br, lists, links, h3, h4). Everything else is dropped or escaped. */
export function sanitize(html) {
  const src = String(html ?? ''), re = /<!--[\s\S]*?(?:-->|$)|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<|[^<]+/g;
  let out = '', m, skip = null, depth = 0; const stack = [];
  while ((m = re.exec(src))) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    const name = m[1]?.toLowerCase(), close = tok.startsWith('</');
    if (skip) { if (name === skip) depth += close ? -1 : (/\/>$/.test(tok) ? 0 : 1); if (depth <= 0) skip = null; continue; }
    if (!name) { out += tok === '<' ? '&lt;' : esc(decodeEntities(tok)); continue; }
    if (DROP.has(name)) { if (!close && !/\/>$/.test(tok)) { skip = name; depth = 1; } continue; }
    const tag = ALLOW[name]; if (!tag) continue;
    if (tag === 'br') { if (!close) out += '<br>'; continue; }
    if (close) { const i = stack.lastIndexOf(tag); if (i < 0) continue; while (stack.length > i) out += `</${stack.pop()}>`; continue; }
    if (tag === 'a') { const href = (attrOf(m[2], 'href') || '').trim(); stack.push('a'); out += SAFE_URL.test(href) ? `<a href="${esc(href)}">` : '<a>'; continue; }
    if (tag === 'p' && stack.includes('p')) { const i = stack.lastIndexOf('p'); while (stack.length > i) out += `</${stack.pop()}>`; }
    stack.push(tag); out += `<${tag}>`;
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out.replace(/<a>([\s\S]*?)<\/a>/g, '$1').replace(/<p>\s*<\/p>/g, '').trim();
}
/** Plain text from (sanitized) HTML: paragraphs, line breaks, bullets, links with their address. */
export function htmlToText(html) {
  let s = sanitize(html);
  s = s.replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, (m, h, t) => { const href = decodeEntities(h), text = decodeEntities(t.replace(/<[^>]+>/g, '')); return esc(href === text || /^mailto:|^tel:/.test(href) ? text : `${text} (${href})`); });
  const ol = [];
  s = s.replace(/<(\/?)(ol|ul|li|p|h3|h4|br)>/g, (m, c, t) => {
    if (t === 'br') return '\n';
    if (t === 'ol') { if (c) ol.pop(); else ol.push(0); return '\n'; }
    if (t === 'ul') { if (c) ol.pop(); else ol.push(null); return '\n'; }
    if (t === 'li') { if (c) return '\n'; const k = ol.length ? ol[ol.length - 1] : null; if (k == null) return '* '; ol[ol.length - 1] = k + 1; return `${k + 1}. `; }
    return c ? '\n\n' : '\n';
  });
  s = decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\u00a0/g, ' ');
  return s.split('\n').map(l => l.replace(/[ \t]+$/, '').replace(/^[ \t]+(?=\S)/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ── audiences, settings, links ──────────────────────────────────────────
export const AUDIENCES = {
  fd: 'Fire Departments', dispatch: '911 Dispatch', precincts: 'County Precincts', le: 'Law Enforcement',
  commissioners: 'Commissioners', cities: 'Cities', oem: 'OEM staff',
};
/** Public product links (agency products, no personal details). Everything else is blank. */
export const DEFAULT_LINKS = {
  hwo: 'https://forecast.weather.gov/product.php?site=FWD&issuedby=FWD&product=HWO&format=txt',
  tfs: 'https://twc.tamu.edu/tfs/rawsd/',
  kbdi: 'https://twc.tamu.edu/tfs/kbdi_daily/',
  ticc: 'https://ticc.tamu.edu/',
  nwsFire: 'https://www.weather.gov/fwd/fireweather',
  spcPage: 'https://www.spc.noaa.gov/products/fire_wx/fwdy1.html',
  thresholds: '', percentiles: '', airport: '',
};
export const LINK_LABELS = {
  hwo: 'Hazardous Weather Outlook', tfs: 'TFS fire danger (NFDRS)', kbdi: 'Keetch-Byram Drought Index (KBDI)', ticc: 'TICC predictive services',
  nwsFire: 'NWS fire weather graphic', spcPage: 'SPC Day 1 fire weather outlook', thresholds: 'Critical Thresholds by Predictive Service Area',
  percentiles: "Firefighter's Guide to Percentiles and Thresholds", airport: 'Local airport weather conditions',
};
export const SPC_DAY1_IMG = 'https://www.spc.noaa.gov/products/fire_wx/day1otlk_fire.gif';
const TFS = 'https://twc.tamu.edu/tfs/rawsd/';
/** The three TFS forecast maps on page one, and the source map for each fuel value. */
export const TFS_MAPS = [
  { key: 'rawsfcst', label: 'Forecast fire danger (NFDRS)', url: `${TFS}rawsfcst.png` },
  { key: 'ercfcstper', label: 'Forecast ERC percentile', url: `${TFS}ercfcstper.png` },
  { key: 'bifcstper', label: 'Forecast BI percentile', url: `${TFS}bifcstper.png` },
];
export const FUEL_SOURCES = {
  kbdi: 'https://twc.tamu.edu/tfs/kbdi_daily/', fm1: `${TFS}onefcst.png`, fm10: `${TFS}Tenfcstper.png`, fm100: `${TFS}hundfcstper.png`, fm1000: `${TFS}thouper.png`,
  dryness: `${TFS}dryfcst.png`, erc: `${TFS}ercfcstper.png`, bi: `${TFS}bifcstper.png`, sfp: 'https://ticc.tamu.edu/',
};
/** Device settings for the page, all blank except public links. */
export const DEFAULT_SETTINGS = {
  senderName: '', senderTitle: '', office: '', address: '', phone1Label: 'Office', phone1: '', phone2Label: 'Cell', phone2: '', email: '',
  signature: '', disclaimer: '', logoL: '', logoR: '', links: { ...DEFAULT_LINKS }, maps: TFS_MAPS.map(m => m.url),
  hotline: '', qrUrl: '', qrLabel: 'Outdoor Burning', permitsUrl: '', signEmail: '', violatorForm: '', permitSystem: '',
  lat: '', lon: '', afternoonFrom: 12, afternoonTo: 20, toSender: false,
};
export function withDefaults(s = {}) { return { ...DEFAULT_SETTINGS, ...s, links: { ...DEFAULT_LINKS, ...(s.links || {}) }, maps: Array.isArray(s.maps) && s.maps.length === 3 ? s.maps : TFS_MAPS.map(m => m.url) }; }
export const LOGO_MAX_BYTES = 120000, PHOTO_MAX_BYTES = 300000;

// ── shipped templates ───────────────────────────────────────────────────
// The Burn Ban Update is the user's own email, word for word, with the
// specifics replaced by placeholders. Phone numbers and personal contact
// details are never in the template: they come from Settings on the device.
const P = (t) => `<p>${t}</p>`;
export const NAMING_EXAMPLES = [
  'Creeks: [local creek names], etc.',
  'Geographic Areas: [hills, cemeteries, communities], etc.',
  'Cities + direction: [City] North, [City] South, [City] East, [City] West, etc.',
];
export const SHIPPED_VERSION = 1;
export const SHIPPED = [
  {
    id: 'shipped-burnban-update', source: 'shipped', version: SHIPPED_VERSION, title: 'Burn Ban Update', kind: 'burnban', esf: 4, draft: false,
    subject: 'Burn Ban Update', audiences: ['fd', 'dispatch', 'precincts', 'le'],
    note: 'Your burn ban update email with the specifics as placeholders.',
    sections: [
      { id: 'open', heading: '', audiences: [], body: P('All,') },
      { id: 'situation', heading: '', audiences: [], body: P('A burn ban has been issued for {county} County, effective {effectiveDate}. Our average KBDI exceeded 575 {kbdiWhen} (county average {kbdiAvg}) and our highest value is currently {kbdiMax}. KBDI values are greatest in {worstArea}. On days that relative humidity drops below {rhThreshold}%, we will likely experience increased call volume. In addition, the Energy Release Component (ERC) is {ercDescription} ({ercBand} percentile), which means that {ercMeaning}.') },
      { id: 'fd', heading: 'Implications for Fire Departments', audiences: ['fd'], body: P('During low humidity, normal firefighting tactics (riding in a brush truck and making one pass with water) may not be effective. For any fire that has the potential to require the Texas A&amp;M Forest Service, we should make every effort to secure an anchor point with either a hand crew, motor grader, or bulldozer, giving crews a safe entry point into the black and creating a starting point for Texas A&amp;M Forest Service operations. Size-ups should include estimated acreage, fuel type, the direction of travel, and any known “values at risk.” A value-at-risk may include structures, vehicles, infrastructure, or agricultural assets. Any resource requests should be made through dispatch, who will contact the appropriate agency.') },
      { id: 'naming', heading: 'Incident Naming', audiences: ['fd'], body: P('These guidelines should be used by {county} County Fire Departments to properly name large wildfires in accordance with the Texas A&amp;M Forest Service policies and guidelines. Per their guidelines fires cannot be named after a business or a road or street, but rather a generic landmark of some type. Some examples are:') + '{namingExamples}' },
      { id: 'imt', heading: 'Use of the Incident Management Team (Type III IMT)', audiences: ['fd'], body: P('On days with high potential for significant wildland fires, the {county} County Fire Marshal’s Office or Office of Emergency Management may put the local IMT on standby. The IMT is not designed to “take over” the incident from the fire department with primary jurisdiction, but will provide additional support staff to the Incident Commander. Upon deployment, the IMT will report to the Incident Commander and assist as needed. We will strive to have a drone operator on the IMT to fly the drone with thermal imaging available to incident commanders for any large incidents.') },
      { id: 'dispatch', heading: 'Implications for 911 Dispatch', audiences: ['dispatch'], body: P('Please have dispatchers review the Wildland Fire Response Plan that is attached. The FMO will notify dispatch if we meet the criteria for a “Proactive” or “Enhanced” response. Please ensure that you have contact information for each County Commissioner or their designated representative to request any bulldozers or motor graders. Emergency Management should be notified for any incidents in which more than three departments respond, or if any state resources have been requested.') },
      { id: 'precincts', heading: 'Implications for County Precincts', audiences: ['precincts'], body: P('Please determine whether or not you will make bulldozers or road graders available for firefighting purposes. If so, please ensure they are response ready with fuel and DEF.') },
      { id: 'le', heading: 'Implications for Law Enforcement', audiences: ['le'], body: P('All county peace officers are authorized to issue citations for a burn ban violation, but this is limited to the unincorporated areas of {county} County. County peace officers will not be expected to enforce the burn ban or a municipality’s ordinance inside the incorporated limits of a city or town. It is the officer’s discretion to determine if the offender should receive a warning or a citation.') },
      { id: 'signs', heading: 'Burn Ban Signs', audiences: ['fd'], body: P('If your fire department needs burn ban signs, please send an email to {signEmail} with the number of signs you need and where you would like them dropped off. The signs have been ordered and we are still awaiting delivery. These signs will be in English and Spanish, and include an international symbol. We have also attached a burn ban flyer to this email, that you can print and post at your local businesses.') },
      { id: 'permits', heading: 'Open Burn Permits', audiences: ['fd', 'le'], body: P('Those who have obtained an outdoor burning permit through the Fire Marshal’s Office will not be able to activate their permit during the burn ban. Of course, we will have people who decide to burn without a permit. When we are called for a burn ban violation, we will educate the offender about {permitSystem}, and provide the QR Code link for outdoor burning rules on our website.') },
      { id: 'violator', heading: 'Report a Violator (burn ban violations and illegal burns)', audiences: ['fd'], body: P('If call volume is high, FMO personnel may not be able to respond immediately; we only have a few people to cover the entire county. If you are unable or unwilling to hold the scene until FMO personnel arrive, please do your best to obtain name, date of birth, driver’s license number, and a phone number for the individual who was burning. We have created a form ({violatorForm}) for firefighters to report burn ban and illegal burn violators to our office. Please post the attached QR codes somewhere in each apparatus. We do not expect you to engage individuals who are confrontational, but do ask for your assistance in educating and gathering as much information as possible from those who are cooperative.') },
      { id: 'close', heading: '', audiences: [], body: P('Let me know if you have any questions or input. Please feel free to share as necessary.') + P('Thanks,') },
    ],
    attachments: [
      { kind: 'file', name: 'Wildland Fire Response Plan (PDF)' }, { kind: 'flyer', name: 'Burn ban flyer (PDF)' },
      { kind: 'qr', key: 'qrUrl', name: 'Outdoor Burning QR code' }, { kind: 'qr', key: 'permitsUrl', name: 'Permits QR code' }, { kind: 'qr', key: 'violatorForm', name: 'Report Violator QR code' },
    ],
    placeholders: [
      { key: 'county', label: 'County name', type: 'text', from: 'agency.county' },
      { key: 'effectiveDate', label: 'Effective date', type: 'date', from: 'burnban.start' },
      { key: 'kbdiWhen', label: 'When the average passed 575', type: 'text', default: 'over the weekend' },
      { key: 'kbdiAvg', label: 'KBDI county average', type: 'number', from: 'kbdi.avg' },
      { key: 'kbdiMax', label: 'Highest KBDI value', type: 'number', from: 'kbdi.max' },
      { key: 'worstArea', label: 'Where KBDI is highest', type: 'text', default: 'the northern half of the county' },
      { key: 'rhThreshold', label: 'Relative humidity threshold (%)', type: 'number', default: '20' },
      { key: 'ercPct', label: 'ERC percentile', type: 'number', from: 'fwa.ercPct', hidden: false },
      { key: 'ercBand', label: 'ERC percentile band', type: 'text', compute: 'ercBand' },
      { key: 'ercDescription', label: 'ERC description', type: 'text', compute: 'ercDescription' },
      { key: 'ercMeaning', label: 'What the ERC level means', type: 'text', compute: 'ercMeaning' },
      { key: 'namingExamples', label: 'Local incident naming examples', type: 'list', default: NAMING_EXAMPLES },
      { key: 'signEmail', label: 'Email for sign requests', type: 'email', from: 'settings.signEmail' },
      { key: 'permitSystem', label: 'Permit system name', type: 'text', from: 'settings.permitSystem' },
      { key: 'violatorForm', label: 'Violator report form link', type: 'url', from: 'settings.violatorForm' },
    ],
  },
  {
    id: 'shipped-fwa', source: 'shipped', version: SHIPPED_VERSION, title: 'Fire Weather Analysis', kind: 'fwa', esf: 4, draft: false,
    subject: 'Fire Weather Analysis: {fwaDate}', audiences: ['fd', 'dispatch', 'oem'],
    note: 'The daily product. Build it on the Fire Weather Analysis tab; the body and PDF come from the saved analysis.',
    sections: [{ id: 'body', heading: '', audiences: [], body: '{fwaBody}' }],
    attachments: [{ kind: 'fwa', name: 'Fire Weather Analysis (PDF)' }],
    placeholders: [
      { key: 'fwaDate', label: 'Analysis date', type: 'text', from: 'fwa.dayDate' },
      { key: 'fwaBody', label: 'Analysis', type: 'html', from: 'fwa.html' },
    ],
  },
  {
    id: 'shipped-redflag', source: 'shipped', version: SHIPPED_VERSION, title: 'Red Flag Warning notice', kind: 'redflag', esf: 4, draft: true,
    subject: 'Red Flag Warning: {rfDate}', audiences: ['fd', 'dispatch', 'oem'],
    note: 'Starting draft. Edit it before use: bracketed text is for you to fill.',
    sections: [
      { id: 'open', heading: '', audiences: [], body: P('All,') },
      { id: 'body', heading: '', audiences: [], body: P('The National Weather Service has issued a Red Flag Warning for {county} County from {rfStart} to {rfEnd}. Forecast fire danger (NFDRS) is {nfdrsLevel}.') + P('Under the Wildland Fire Response Plan, a Red Flag Warning will cause an increase to the next higher action level during the warning period. Fire departments move to {responseCategory}:') + '{responseActions}' + P('Actions will return to the current NFDRS level when the Red Flag Warning expires.') },
      { id: 'more', heading: '', audiences: [], body: P('[Add anything else for this warning.]') },
      { id: 'close', heading: '', audiences: [], body: P('Thanks,') },
    ],
    attachments: [],
    placeholders: [
      { key: 'county', label: 'County name', type: 'text', from: 'agency.county' },
      { key: 'rfDate', label: 'Date', type: 'date', from: 'today' },
      { key: 'rfStart', label: 'Warning starts', type: 'text' },
      { key: 'rfEnd', label: 'Warning ends', type: 'text' },
      { key: 'nfdrsLevel', label: 'Forecast fire danger', type: 'text', from: 'fwa.level' },
      { key: 'responseCategory', label: 'Response category during the warning', type: 'text', from: 'plan.category' },
      { key: 'responseActions', label: 'Plan actions', type: 'list', from: 'plan.actions' },
    ],
  },
  {
    id: 'shipped-burnban-lifted', source: 'shipped', version: SHIPPED_VERSION, title: 'Burn Ban Lifted', kind: 'burnban', esf: 4, draft: true,
    subject: 'Burn Ban Lifted', audiences: ['fd', 'dispatch', 'precincts', 'le'],
    note: 'Starting draft. Edit it before use: bracketed text is for you to fill.',
    sections: [
      { id: 'open', heading: '', audiences: [], body: P('All,') },
      { id: 'body', heading: '', audiences: [], body: P('The burn ban for {county} County has been lifted, effective {liftedDate}. [Reason, for example recent rainfall and the current KBDI.]') },
      { id: 'permits', heading: 'Open Burn Permits', audiences: ['fd', 'le'], body: P('[Say when outdoor burning permits can be activated again and what rules still apply.]') },
      { id: 'signs', heading: 'Burn Ban Signs', audiences: ['fd'], body: P('[Say what to do with burn ban signs.]') },
      { id: 'close', heading: '', audiences: [], body: P('Let me know if you have any questions or input. Please feel free to share as necessary.') + P('Thanks,') },
    ],
    attachments: [],
    placeholders: [
      { key: 'county', label: 'County name', type: 'text', from: 'agency.county' },
      { key: 'liftedDate', label: 'Lifted effective', type: 'date', from: 'today' },
    ],
  },
  {
    id: 'shipped-response-dispatch', source: 'shipped', version: SHIPPED_VERSION, title: 'Proactive / Enhanced Response notice to dispatch', kind: 'response', esf: 4, draft: true,
    subject: '{responseCategory}: {noticeDate}', audiences: ['dispatch'],
    note: 'Starting draft. Edit it before use: bracketed text is for you to fill.',
    sections: [
      { id: 'open', heading: '', audiences: [], body: P('Dispatch,') },
      { id: 'body', heading: '', audiences: [], body: P('Forecast fire danger (NFDRS) for {noticeDate} is {nfdrsLevel}. We meet the criteria for a {responseCategory} under the Wildland Fire Response Plan. The plan actions are:') + '{responseActions}' + P('[Add the time period, any IMT standby, or other notes.]') },
      { id: 'close', heading: '', audiences: [], body: P('Thanks,') },
    ],
    attachments: [],
    placeholders: [
      { key: 'noticeDate', label: 'Date', type: 'date', from: 'today' },
      { key: 'nfdrsLevel', label: 'Forecast fire danger', type: 'text', from: 'fwa.level' },
      { key: 'responseCategory', label: 'Response category', type: 'text', from: 'plan.category' },
      { key: 'responseActions', label: 'Plan actions', type: 'list', from: 'plan.actions' },
    ],
  },
];
export const isShipped = (t) => t?.source === 'shipped';
/** A user copy of a template (shipped templates are not edited in place). */
export function copyTemplate(t, newId) {
  const c = JSON.parse(JSON.stringify(t));
  delete c.createdAt; delete c.updatedAt; delete c.deletedAt; delete c.agencyId;
  return { ...c, id: newId, source: 'user', copiedFrom: t.id, title: `${t.title} (copy)` };
}

// ── placeholders ────────────────────────────────────────────────────────
export const PH_RE = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
/** Placeholder keys used in a template's subject and sections. */
export function usedKeys(t) {
  const s = new Set(); const scan = (x) => { for (const m of String(x || '').matchAll(PH_RE)) s.add(m[1]); };
  scan(t.subject); for (const sec of t.sections || []) { scan(sec.heading); scan(sec.body); }
  return [...s];
}
/** Values with computed placeholders worked out (ERC band and words). */
export function resolveValues(t, values = {}) {
  const v = { ...values }, w = ercWords(v.ercPct);
  for (const p of t.placeholders || []) {
    if (!p.compute || (v[p.key] != null && v[p.key] !== '' && v.__manual?.[p.key])) continue;
    if (p.compute === 'ercBand') v[p.key] = w ? w.band : '';
    if (p.compute === 'ercDescription') v[p.key] = w ? w.description : '';
    if (p.compute === 'ercMeaning') v[p.key] = w ? w.meaning : '';
  }
  return v;
}
const phOf = (t, key) => (t.placeholders || []).find(p => p.key === key) || { key, label: key, type: 'text' };
const blankOf = (p) => `[${p.label || p.key}]`;
const listOf = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/\n/)).map(x => String(x).trim()).filter(Boolean);
/** One placeholder's value as HTML (escaped) or as plain text. Empty values become a bracketed blank. */
export function formatValue(p, v, html) {
  const empty = v == null || v === '' || (Array.isArray(v) && !v.length);
  if (p.type === 'html') return empty ? (html ? esc(blankOf(p)) : blankOf(p)) : (html ? String(v) : htmlToText(String(v)));
  if (empty) return html ? esc(blankOf(p)) : blankOf(p);
  if (p.type === 'list') { const a = listOf(v); if (!a.length) return html ? esc(blankOf(p)) : blankOf(p); return html ? `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `\n${a.map(x => `* ${x}`).join('\n')}\n`; }
  if (p.type === 'date') { const d = longDate(v) || String(v); return html ? esc(d) : d; }
  if (p.type === 'url') { const u = String(v).trim(); return html ? (/^https?:\/\//i.test(u) ? `<a href="${esc(u)}">${esc(u)}</a>` : esc(u)) : u; }
  if (p.type === 'email') { const e = String(v).trim(); return html ? (/^[^@\s]+@[^@\s]+$/.test(e) ? `<a href="mailto:${esc(e)}">${esc(e)}</a>` : esc(e)) : e; }
  return html ? esc(v) : String(v);
}
/** Replace {key} in a string. HTML mode escapes values; unknown keys become [key]. */
export function fill(str, t, values, { html = false } = {}) {
  return String(str ?? '').replace(PH_RE, (m, k) => formatValue(phOf(t, k), values[k], html));
}

/** Sections for one audience (general sections plus that audience's), or all sections when audience is null. */
export function sectionsFor(t, audience = null) {
  return (t.sections || []).filter(s => audience == null || !s.audiences?.length || s.audiences.includes(audience));
}
/**
 * The messages to build. mode 'each': one per picked audience, with only its
 * sections. mode 'all': one combined message with every section.
 */
export function plan(t, picked = [], mode = 'each') {
  if (mode === 'all' || !picked.length) return [{ audience: null, label: picked.length ? picked.map(a => AUDIENCES[a] || a).join(', ') : 'Everyone', sections: sectionsFor(t, null) }];
  return picked.map(a => ({ audience: a, label: AUDIENCES[a] || a, sections: sectionsFor(t, a) }));
}

export const EXERCISE_LINE = 'EXERCISE EXERCISE EXERCISE. This is an exercise message. It is not real.';
/** Signature lines from the device settings. */
export function signatureLines(s) {
  s = withDefaults(s);
  const L = [s.senderName, s.senderTitle, ...String(s.office || '').split('\n'), ...String(s.address || '').split('\n')].map(x => String(x || '').trim()).filter(Boolean);
  for (const [l, n] of [[s.phone1Label, s.phone1], [s.phone2Label, s.phone2]]) if (String(n || '').trim()) L.push(`${String(l || 'Phone').trim()}: ${String(n).trim()}`);
  if (s.email) L.push(s.email.trim());
  return L;
}
/**
 * Build one message: { subject, html, text }. `overrides` per section id:
 * { off: true } leaves a section out, { body } replaces its body for this send.
 */
export function renderMessage(t, values, sections, { settings = {}, exercise = false, overrides = {}, audienceLabel = '' } = {}) {
  const v = resolveValues(t, values), s = withDefaults(settings);
  const subj = fill(t.subject, t, v).replace(/\s+/g, ' ').trim() || t.title;
  const subject = exercise ? `EXERCISE: ${subj}` : subj;
  const live = sections.filter(x => !overrides[x.id]?.off);
  const secHtml = live.map(x => {
    const body = sanitizeBody(overrides[x.id]?.body ?? x.body);
    return `${x.heading ? `<h3 style="font-size:12pt;margin:14px 0 4px;text-decoration:underline">${esc(fill(x.heading, t, v))}</h3>` : ''}${fill(body, t, v, { html: true })}`;
  }).join('\n');
  const sig = signatureLines(s), sigHtml = s.signature ? esc(s.signature).replace(/\n/g, '<br>') : sig.map(esc).join('<br>');
  const ex = exercise ? `<p style="background:#ffd166;color:#000;font-weight:700;padding:6px 8px;border:2px solid #000">${esc(EXERCISE_LINE)}</p>` : '';
  const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#000;line-height:1.35">${ex}${secHtml}${sigHtml ? `<p>${sigHtml}</p>` : ''}${s.disclaimer ? `<p style="font-size:9pt;color:#555">${esc(s.disclaimer)}</p>` : ''}${ex}</div>`;
  const secText = live.map(x => `${x.heading ? `${fill(x.heading, t, v)}\n\n` : ''}${htmlToText(fill(sanitizeBody(overrides[x.id]?.body ?? x.body), t, v, { html: true }))}`).join('\n\n');
  const sigText = s.signature ? String(s.signature).trim() : sig.join('\n');
  const text = [exercise ? EXERCISE_LINE : '', secText, sigText, s.disclaimer || '', exercise ? EXERCISE_LINE : ''].filter(Boolean).join('\n\n');
  return { subject, html, text, audienceLabel };
}
/** Template bodies may hold {placeholders} and simple formatting only. */
export const sanitizeBody = (b) => sanitize(b);
/** Placeholders still blank in a message (bracketed). */
export const blanksIn = (text) => [...new Set(String(text || '').match(/\[[^\]\n]{2,80}\]/g) || [])];

// ── email file (.eml, RFC 5322 with MIME) ───────────────────────────────
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
}
export const utf8 = (s) => new TextEncoder().encode(String(s ?? ''));
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);
/** RFC 2047 encoded words (UTF-8, base64), each at most 75 characters, never splitting a character. */
export function encodeWord(s) {
  s = String(s ?? ''); if (isAscii(s)) return s;
  const words = []; let cur = [];
  const len = (a) => Math.ceil(a.reduce((n, x) => n + x.length, 0) / 3) * 4 + 12;
  for (const ch of s) { const b = [...utf8(ch)]; if (cur.length && len([...cur, b]) > 75) { words.push(cur); cur = []; } cur.push(b); }
  if (cur.length) words.push(cur);
  return words.map(w => `=?UTF-8?B?${base64(new Uint8Array(w.flat()))}?=`).join('\r\n ');
}
const addr = (a) => { if (!a) return ''; const e = typeof a === 'string' ? a : a.email; const n = typeof a === 'string' ? '' : (a.name || ''); if (!validEmail(e)) return ''; return n ? `${isAscii(n) ? `"${n.replace(/["\\]/g, '')}"` : encodeWord(n)} <${e}>` : e; };
export const validEmail = (e) => /^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(String(e || '').trim());
const foldList = (name, list) => { const a = list.map(addr).filter(Boolean); if (!a.length) return ''; return `${name}: ${a.join(',\r\n ')}`; };
const rfcDate = (d) => {
  const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${D[d.getUTCDay()]}, ${pad2(d.getUTCDate())} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} +0000`;
};
const fileParam = (name) => { const n = String(name || 'file').replace(/[\r\n"\\]/g, ''); return isAscii(n) ? `filename="${n}"` : `filename*=UTF-8''${encodeURIComponent(n)}`; };
const typeParam = (name) => { const n = String(name || 'file').replace(/[\r\n"\\]/g, ''); return isAscii(n) ? `name="${n}"` : `name="${encodeWord(n).replace(/\r\n /g, ' ')}"`; };
let bseq = 0;
const boundary = (tag, seed) => `----=_emt_${tag}_${seed}_${(++bseq).toString(36)}`;
const part = (headers, bytes) => `${headers.join('\r\n')}\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(base64(bytes))}`;
/**
 * A complete email file. HTML with a plain text alternative, inline images
 * (referenced as cid:...) and attachments. `to` may be empty (the user fills
 * it in); everyone in `bcc` goes on the Bcc line. X-Unsent makes Outlook open
 * it as a new message to send, not as a received one.
 */
export function buildEml({ from = null, to = [], bcc = [], subject = '', html = '', text = '', inline = [], attachments = [], date = new Date(), id = '' } = {}) {
  const seed = (id || String(date.getTime())).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || 'x';
  const alt = boundary('alt', seed), rel = boundary('rel', seed), mix = boundary('mix', seed);
  const altBody = `--${alt}\r\n${part(['Content-Type: text/plain; charset=UTF-8'], utf8(text))}--${alt}\r\n${part(['Content-Type: text/html; charset=UTF-8'], utf8(`<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`))}--${alt}--\r\n`;
  let body = altBody, type = `multipart/alternative; boundary="${alt}"`;
  if (inline.length) {
    body = `--${rel}\r\nContent-Type: ${type}\r\n\r\n${altBody}` + inline.map(im => `--${rel}\r\n${part([`Content-Type: ${im.type || 'image/png'}; ${typeParam(im.name)}`, `Content-ID: <${im.cid}>`, `Content-Disposition: inline; ${fileParam(im.name)}`], im.bytes)}`).join('') + `--${rel}--\r\n`;
    type = `multipart/related; type="multipart/alternative"; boundary="${rel}"`;
  }
  if (attachments.length) {
    body = `--${mix}\r\nContent-Type: ${type}\r\n\r\n${body}` + attachments.map(a => `--${mix}\r\n${part([`Content-Type: ${a.type || 'application/octet-stream'}; ${typeParam(a.name)}`, `Content-Disposition: attachment; ${fileParam(a.name)}`], a.bytes)}`).join('') + `--${mix}--\r\n`;
    type = `multipart/mixed; boundary="${mix}"`;
  }
  const H = [];
  if (from && addr(from)) H.push(`From: ${addr(from)}`);
  H.push(foldList('To', to) || 'To: ');
  const b = foldList('Bcc', bcc); if (b) H.push(b);
  H.push(`Subject: ${encodeWord(subject.replace(/[\r\n]+/g, ' '))}`, `Date: ${rfcDate(date)}`, `Message-ID: <${seed}.${date.getTime().toString(36)}@em-toolkit.invalid>`, 'MIME-Version: 1.0', 'X-Unsent: 1', `Content-Type: ${type}`);
  return `${H.join('\r\n')}\r\n\r\n${body}`;
}
/** A mailto: link for short plain text, or null when it would be too long for email programs. */
export function mailtoLink({ to = [], bcc = [], subject = '', text = '' }, max = 1900) {
  const q = [bcc.length ? `bcc=${bcc.map(encodeURIComponent).join(',')}` : '', `subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(text)}`].filter(Boolean).join('&');
  const u = `mailto:${to.map(encodeURIComponent).join(',')}?${q}`;
  return u.length <= max ? u : null;
}
export const EMAIL_NOTE = 'The Toolkit does not send email itself. Open the file in your email program to send it.';

// ── distribution lists ──────────────────────────────────────────────────
export const DEFAULT_LISTS = Object.entries(AUDIENCES).map(([audience, name]) => ({ id: `list-${audience}`, name, audience, entries: [] }));
/** Email addresses and in-system names a set of lists reaches, without duplicates. */
export function reach(lists) {
  const emails = new Map(), names = new Map(), agencies = new Map();
  for (const l of lists) for (const e of l.entries || []) {
    if (validEmail(e.email)) emails.set(e.email.trim().toLowerCase(), e.email.trim());
    if (e.inSystem?.trim()) names.set(e.inSystem.trim().toLowerCase(), e.inSystem.trim());
    if (e.ref?.kind === 'agency' && e.ref.id) agencies.set(e.ref.id, e.ref.label || e.org || '');
  }
  return { emails: [...emails.values()], names: [...names.values()], agencies: [...agencies.entries()].map(([id, label]) => ({ id, label })) };
}
const csvQ = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@\t]/.test(s) ? `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s; };
export const toCsv = (rows) => rows.map(r => r.map(csvQ).join(',')).join('\r\n');
/** Parse CSV text (quotes, commas and newlines in quotes). */
export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; const s = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
export const LIST_COLS = ['list', 'audience', 'organization', 'role', 'email', 'in_system_name', 'reference'];
export function listsCsv(lists) {
  const rows = [LIST_COLS];
  for (const l of lists) for (const e of l.entries || []) rows.push([l.name, l.audience || '', e.org || '', e.role || '', e.email || '', e.inSystem || '', e.ref ? `${e.ref.kind}:${e.ref.id}` : '']);
  return toCsv(rows);
}
/** Lists from CSV: [{name, audience, entries}]. Rows without an organization, email or name are skipped. */
export function listsFromCsv(text, newId = () => Math.random().toString(36).slice(2)) {
  const rows = parseCsv(text); if (!rows.length) return { lists: [], skipped: 0 };
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = (k) => h.indexOf(k);
  if (ix('list') < 0) throw new Error(`The first row must name the columns: ${LIST_COLS.join(', ')}.`);
  const by = new Map(); let skipped = 0;
  for (const r of rows.slice(1)) {
    const g = (k) => (ix(k) >= 0 ? String(r[ix(k)] ?? '').trim() : '');
    const name = g('list'); if (!name) { skipped++; continue; }
    const e = { id: newId(), org: g('organization'), role: g('role'), email: g('email'), inSystem: g('in_system_name') };
    const ref = g('reference').match(/^(firedept|agency|person):(.+)$/); if (ref) e.ref = { kind: ref[1], id: ref[2], label: e.org };
    if (!e.org && !e.email && !e.inSystem) { skipped++; continue; }
    if (e.email && !validEmail(e.email)) { e.note = 'Email looks wrong'; }
    if (!by.has(name)) by.set(name, { name, audience: g('audience'), entries: [] });
    by.get(name).entries.push(e);
  }
  return { lists: [...by.values()], skipped };
}

// ── significant wildland fires ──────────────────────────────────────────
export const SIGFIRE_FIELDS = ['name', 'start', 'acres', 'approx', 'cause', 'temp', 'rh', 'wind', 'gust', 'departments', 'brush', 'engines', 'tenders', 'dozers', 'air', 'units', 'incidentId', 'exercise'];
export function blankSigfire() { return { name: '', start: '', acres: '', approx: true, cause: '', temp: '', rh: '', wind: '', gust: '', departments: '', brush: '', engines: '', tenders: '', dozers: '', air: '', units: '', incidentId: null, exercise: false }; }
/**
 * Prefill a significant fire from a wildfire incident: name, start, exercise,
 * departments and unit counts from the Firefighting page's unit status records
 * and incoming mutual aid for that incident.
 */
export function sigfireFromIncident(inc, { depts = [], statuses = [], mutual = [] } = {}) {
  const f = { ...blankSigfire(), name: inc?.name || '', incidentId: inc?.id || null, exercise: !!inc?.exercise };
  const st = String(inc?.startedAt || ''); const d = st ? new Date(st) : null;
  if (d && isFinite(d)) f.start = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const unitIds = new Set(statuses.filter(s => s && !s.deletedAt && s.incidentId === inc?.id && s.status === 'committed').map(s => s.unitId));
  const deptNames = new Set(); const names = []; let brush = 0, engines = 0, tenders = 0;
  const GROUP = { e1: 'engine', e2: 'engine', e3: 'brush', e4: 'brush', e5: 'brush', e6: 'brush', e7: 'brush', tts: 'tender', ttt: 'tender' };
  for (const dp of depts) for (const u of dp.units || []) {
    if (!unitIds.has(u.id)) continue;
    deptNames.add(dp.short || dp.name); names.push(u.name);
    const g = GROUP[u.type]; if (g === 'brush') brush++; else if (g === 'engine') engines++; else if (g === 'tender') tenders++;
  }
  for (const m of mutual) if (m && !m.deletedAt && m.incidentId === inc?.id && m.direction === 'in' && m.agency) deptNames.add(m.agency);
  f.departments = [...deptNames].join(', '); f.units = names.join(', ');
  if (unitIds.size) { f.brush = String(brush); f.engines = String(engines); f.tenders = String(tenders); }
  return f;
}
export const SIGFIRE_COLS = ['name', 'start', 'acres', 'approximate', 'cause', 'temperature_f', 'rh_pct', 'wind_mph', 'gusts_mph', 'departments', 'brush_trucks', 'engines', 'tenders', 'dozers_graders', 'air_support', 'unit_numbers', 'incident_id', 'exercise', 'has_photo'];
export function sigfiresCsv(list, photoIds = new Set()) {
  return toCsv([SIGFIRE_COLS, ...list.map(f => [f.name, f.start, f.acres, f.approx ? 'yes' : 'no', f.cause, f.temp, f.rh, f.wind, f.gust, f.departments, f.brush, f.engines, f.tenders, f.dozers, f.air, f.units, f.incidentId || '', f.exercise ? 'yes' : 'no', photoIds.has(f.id) ? 'yes' : 'no'])]);
}
/** Fires to include by default: this calendar year, oldest first, real fires only unless the analysis is an exercise. */
export function defaultFires(list, date, exercise = false) {
  const y = String(date || '').slice(0, 4);
  return list.filter(f => !f.deletedAt && String(f.start || '').startsWith(y) && (exercise || !f.exercise)).sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

// ── Fire Weather Analysis ───────────────────────────────────────────────
export function blankAnalysis(date) {
  return {
    date, nfdrs: null, nfdrsSrc: '', circ: {}, circOther: '', redFlag: false,
    response: { category: '', actions: [], source: 'manual', reasons: [] },
    fuel: { kbdiAvg: '', kbdiMin: '', kbdiMax: '', fm1: '', fm10: '', fm100: '', fm1000: '', dryness: '', erc: '', ercPct: '', ercClass: '', bi: '', biPct: '', biClass: '', sfp: '', sfpCode: '', sfpDays: [], levels: {} },
    wx: { tmax: '', rhmin: '', wind: '', gust: '', wind20: '', skyMin: '', skyMax: '', haines: '', levels: {} },
    src: {}, sigfireIds: null, notes: '',
  };
}
/** Accentuating circumstances, from the plan (page 2). */
export const CIRCUMSTANCES = [
  { k: 'fireworks', label: "Fireworks (New Year's Day or Fourth of July)" }, { k: 'event', label: 'Special events' }, { k: 'terror', label: 'Domestic terrorism' },
  { k: 'prep', label: 'National Wildland Fire Preparedness Level' }, { k: 'other', label: 'Other factors sufficient to move to a higher level of action' },
];
/** The user's definitions (Reference Material), kept as written, without em dashes. */
export const DEFINITIONS = [
  ['1-Hour Fuels', 'Fuels up to 1/4" in diameter.'],
  ['10-Hour Fuels', 'Fuels between 1/4" - 1" in diameter.'],
  ['100-Hour Fuels', 'Fuels between 1" - 3" in diameter.'],
  ['1000-Hour Fuels', 'Fuels between 3" - 8" in diameter.'],
  ['20’ Wind Speed', 'Values at 20 mph or greater meet the critical fire weather threshold.'],
  ['Accentuating Circumstances', 'Triggers a higher fire department response category. These may include the use of fireworks during New Year’s Day or Fourth of July; special events; domestic terrorism; National Wildland Fire Preparedness Level; and other factors that may be sufficient cause to move to a higher level of action.'],
  ['Burning Index (BI)', 'The potential difficulty of fire containment as it relates to flame length at the head of the fire.'],
  ['Cloud Cover', 'Less cloud cover increases fuel dryness and pre-heating.'],
  ['Energy Release Component (ERC)', 'The available energy (BTU) per unit area (square foot) within the flaming front at the head of a fire. Reflects the contribution of all live and dead fuels to overall fire intensity.'],
  ['Forecast Fuel Dryness', 'Based on 100-hour fuel moisture and the Energy Release Component (ERC).'],
  ['Haines Index', 'Potential for large wildfires to exhibit extreme fire behavior.\n2: Very Low Potential (Moist Stable Lower Atmosphere)\n3: Very Low Potential\n4: Low Potential\n5: Moderate Potential\n6: High Potential (Dry Unstable Lower Atmosphere)'],
  ['KBDI', 'Keetch-Byram Drought Index is a scale of 0-800. Drought is indicated by values of 575 or greater.'],
  ['NFDRS', 'The NFDRS uses components of the Energy Release Component (ERC) and the Burn Index (BI) indices. NFDRS uses 5 levels to describe Fire Danger (Low, Moderate, High, Very High, and Extreme).'],
  ['NWS Fire Weather Threat Index', 'Scale of 1-100. Uses wind speeds and relative humidity to calculate risk.'],
  ['Red Flag Warning', 'Issued by the National Weather Service, Red Flag Warnings in North Texas are based on: 1) 20-foot wind speeds (sustained) of 20 mph or higher, 2) relative humidity of 30% or less, and 3) afternoon temperatures at or above normal.'],
  ['Relative Humidity', 'Values less than 25% meet the critical fire weather threshold. Values less than 30% typically result in more frequent fires.'],
  ['Significant Fire Potential (SFP)', 'Uses the Burning Index and Energy Release Component to determine the potential difficulty in stopping the forward progress of a fire.'],
  ['Surface Wind Speed', 'Sustained surface winds used to calculate NWS Fire Weather Threat Index.'],
  ['Temperature', '90° Fahrenheit or higher meets the critical fire weather threshold.'],
];
const v0 = (x, unit = '') => (x === '' || x == null ? 'N/A' : `${x}${unit}`);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The 7-day SFP as one short line: "Thu Very dry · Fri Dry · Sat Dry (CRITICAL trigger) ...". */
export function sfpStrip(days) {
  if (!Array.isArray(days) || !days.length) return '';
  return days.map(d => { const p = ymdParts(d.date); const w = p ? WD[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] : `Day ${d.day}`; return `${w} ${d.na ? 'n/a' : d.valid === false ? 'not issued' : d.word}${d.trigger ? ` (${d.trigger.type} trigger)` : ''}`; }).join(' · ');
}
/** One line per data source behind the fuel values that were filled in automatically. */
export function fuelSourcesText(a) {
  const seen = new Set();
  for (const [k, v] of Object.entries(a.src || {})) {
    if (!v?.auto || k === 'wx' || k === 'kbdi' || v.typed) continue;
    seen.add([v.source, (v.stations || []).join('; '), v.model, v.valid ? `valid ${v.valid}` : ''].filter(Boolean).join(', '));
  }
  return [...seen].join('. ');
}
/** The rows of the fuel and weather tables: [{label, link, cells:[{text, cell}]}]. Shared by HTML and PDF. */
export function analysisRows(a, trend = null) {
  const f = a.fuel || {}, w = a.wx || {}, lv = (k, src) => (src.levels?.[k] ? CELL.level(src.levels[k]) : null);
  const kb = CELL.kbdi(f.kbdiAvg);
  const ercL = levelOfPercentile(f.ercPct), biL = levelOfPercentile(f.biPct);
  // An exact percentile (typed) wins; else the class from the data feed (a band, not a number).
  const pctText = (p, c) => (num(p) != null ? ` (${p}th percentile)` : levelN(c) ? ` (${bandWords(+c)})` : '');
  const pctCell = (p, c, L0) => (L0 ? CELL.pct(p) : levelN(c) ? CELL.cls(+c) : null);
  const sfpCell = lv('sfp', f) || (num(f.sfpCode) != null && SFP_COLORS[f.sfpCode] ? { color: SFP_COLORS[f.sfpCode], word: '' } : null);
  const fuel = [
    { label: 'Keetch-Byram Drought Index (KBDI)', link: FUEL_SOURCES.kbdi, cells: [
      { text: `Average: ${v0(f.kbdiAvg)}`, cell: kb }, { text: `Range: ${f.kbdiMin !== '' && f.kbdiMax !== '' && f.kbdiMin != null && f.kbdiMax != null ? `${f.kbdiMin} - ${f.kbdiMax}` : 'N/A'}`, cell: kb }, { text: `Trend: ${trend ? trend.text : 'N/A'}`, cell: kb }] },
    ...(f.fm1 !== '' && f.fm1 != null ? [{ label: '1-Hour Fuel Moisture', link: FUEL_SOURCES.fm1, cells: [{ text: `Value: ${v0(f.fm1)}`, cell: null }] }] : []),
    { label: '10-Hour Fuel Moisture', link: FUEL_SOURCES.fm10, cells: [{ text: `Value: ${v0(f.fm10)}`, cell: lv('fm10', f) }] },
    { label: '100-Hour Fuel Moisture', link: FUEL_SOURCES.fm100, cells: [{ text: `Value: ${v0(f.fm100)}`, cell: lv('fm100', f) }] },
    { label: '1000-Hour Fuel Moisture', link: FUEL_SOURCES.fm1000, cells: [{ text: `Value: ${v0(f.fm1000)}`, cell: lv('fm1000', f) }] },
    { label: 'Forecast Fuel Dryness', link: FUEL_SOURCES.dryness, cells: [{ text: f.dryness ? `“${f.dryness}”` : 'N/A', cell: lv('dryness', f) }] },
    { label: 'Forecast Energy Release Component (ERC)', link: FUEL_SOURCES.erc, cells: [{ text: `Value: ${v0(f.erc)}${pctText(f.ercPct, f.ercClass)}`, cell: pctCell(f.ercPct, f.ercClass, ercL) }] },
    { label: 'Forecast Burning Index (BI)', link: FUEL_SOURCES.bi, cells: [{ text: `Value: ${v0(f.bi)}${pctText(f.biPct, f.biClass)}`, cell: pctCell(f.biPct, f.biClass, biL) }] },
    { label: 'Significant Fire Potential (SFP)', link: FUEL_SOURCES.sfp, cells: [{ text: f.sfp ? `“${f.sfp}”` : 'N/A', cell: sfpCell, sub: sfpStrip(f.sfpDays) }] },
  ];
  const wx = [
    { label: 'Temperature', cells: [{ text: `Afternoon Max: ${v0(w.tmax, '° F')}`, cell: CELL.temp(w.tmax) }] },
    { label: 'Relative Humidity', cells: [{ text: `Afternoon Min: ${v0(w.rhmin, '%')}`, cell: CELL.rh(w.rhmin) }] },
    { label: 'Surface Wind Speed', cells: [{ text: `Sustained: ${v0(w.wind, ' mph')}`, cell: lv('wind', w) }, { text: `Gusts: ${v0(w.gust, ' mph')}`, cell: lv('gust', w) }] },
    { label: 'Forecast 20’ Wind Speed', cells: [{ text: `Afternoon Max: ${v0(w.wind20, ' mph')}`, cell: CELL.wind20(w.wind20) }] },
    { label: 'Forecast Cloud Cover', cells: [{ text: skyText(num(w.skyMin), num(w.skyMax)) || 'N/A', cell: lv('sky', w) }] },
    { label: 'Haines Index', cells: [{ text: `Value: ${v0(w.haines)}`, cell: lv('haines', w) }] },
  ];
  return { fuel, wx };
}
export const categoryLevel = (name) => levelN(CATEGORY_LEVEL[name] || 0);

const S = {
  page: 'font-family:Calibri,Arial,sans-serif;color:#000;background:#fff;max-width:720px;margin:0 auto 18px;padding:24px 28px',
  bar: 'background:#000;color:#fff;font-weight:700;text-align:center;padding:3px 6px;border:1px solid #000',
  tab: 'width:100%;border-collapse:collapse;font-size:10.5pt;margin:10px 0',
  td: 'border:1px solid #000;padding:3px 6px;text-align:center',
  lab: 'border:1px solid #000;padding:3px 6px;text-align:center;background:#dbe5f1',
};
const wordTag = (c) => (c?.word ? ` <span style="font-size:8pt;font-weight:700">[${esc(c.word)}]</span>` : '');
const cellTd = (c, colspan = 1) => `<td colspan="${colspan}" style="${S.td};background:${c.cell?.color || '#fff'}">${esc(c.text)}${wordTag(c.cell)}${c.sub ? `<br><span style="font-size:8pt">${esc(c.sub)}</span>` : ''}</td>`;
/** Letterhead HTML. Logos are data URLs (page) or cid: references (email). */
export function letterheadHtml(s, { logoL = '', logoR = '' } = {}) {
  s = withDefaults(s);
  const lines = String(s.office || '').split('\n').map(x => x.trim()).filter(Boolean);
  const addrL = String(s.address || '').split('\n').map(x => x.trim()).filter(Boolean).join(', ');
  const contact = [s.phone1 ? `${s.phone1Label || 'Office'}: ${s.phone1}` : '', s.email].filter(Boolean).join(' | ');
  if (!lines.length && !addrL && !contact && !logoL && !logoR) return '';
  const img = (src) => (src ? `<img src="${esc(src)}" alt="" width="72" height="72" style="width:72px;height:72px;object-fit:contain">` : '');
  return `<table style="width:100%;border-collapse:collapse;border-bottom:2px solid #000;margin-bottom:10px"><tr><td style="width:80px;vertical-align:middle">${img(logoL)}</td><td style="text-align:center;vertical-align:middle">${lines.map((l, i) => `<div style="font-family:Georgia,serif;font-weight:700;font-size:${i < 2 ? '15pt' : '11pt'}">${esc(l)}</div>`).join('')}${addrL ? `<div style="font-size:9.5pt;margin-top:4px">${esc(addrL)}</div>` : ''}${contact ? `<div style="font-size:9.5pt">${esc(contact)}</div>` : ''}</td><td style="width:80px;vertical-align:middle;text-align:right">${img(logoR)}</td></tr></table>`;
}
/**
 * The Fire Weather Analysis as HTML with inline styles (for the page, print
 * and the email body). opts: settings, trend, fires, photos (id -> src),
 * logos {logoL, logoR}, email (true: images that can fail get a link beside them).
 */
export function analysisHtml(a, { settings = {}, trend = null, fires = [], photos = {}, logos = {}, exercise = false, email = false } = {}) {
  const s = withDefaults(settings), L = levelN(a.nfdrs), cat = a.response?.category, CL = categoryLevel(cat);
  const head = letterheadHtml(s, logos) + `<div style="text-align:center;margin:6px 0 10px"><div style="font-variant:small-caps;font-weight:700;font-size:13pt;letter-spacing:.03em">Fire Weather Analysis</div><div style="font-variant:small-caps;font-size:11pt">${esc(dayDate(a.date))}</div></div>`;
  const ex = exercise ? `<div style="background:#ffd166;border:2px solid #000;font-weight:700;text-align:center;padding:4px">${esc(EXERCISE_LINE)}</div>` : '';
  const page = (inner, last) => `<div class="fwpage" style="${S.page};${last ? '' : 'page-break-after:always;break-after:page;'}">${ex}${inner}${ex}</div>`;
  const link = (u, t) => (u ? `<a href="${esc(u)}" style="color:#0000ee">${esc(t)}</a>` : esc(t));
  const maps = (s.maps || []).filter(Boolean);
  const circ = CIRCUMSTANCES.filter(c => a.circ?.[c.k]).map(c => c.label).concat(a.redFlag ? ['Red Flag Warning'] : []).concat(a.circOther ? [a.circOther] : []);
  const p1 = head
    + `<table style="${S.tab}"><tr><td style="${S.bar}">Forecast Fire Danger (NFDRS)</td></tr><tr><td style="${S.td};background:${L?.color || '#fff'};font-weight:700">${L ? `Level ${L.n}: ${esc(L.name)}` : 'Not rated'}</td></tr>`
    + `<tr><td style="${S.td};background:#fff">${maps.map((u, i) => `<a href="${esc(u)}" style="display:inline-block;width:31%;margin:0 1%;vertical-align:top;color:#0000ee;font-size:8.5pt"><img class="fwmap" src="${esc(u)}" alt="${esc(TFS_MAPS[i]?.label || 'TFS forecast map')}" style="width:100%;height:auto;display:block;border:0">${email ? esc(TFS_MAPS[i]?.label || 'Map') : ''}</a>`).join('')}<div style="font-size:8.5pt;margin-top:2px">Source: ${link(s.links.tfs, 'Texas A&M Forest Service fire danger maps')}${a.nfdrsSrc ? ` · Level set from ${esc(a.nfdrsSrc)}` : ''}</div></td></tr></table>`
    + `<table style="${S.tab}"><tr><td style="${S.bar}">Accentuating Circumstances</td></tr><tr><td style="${S.td}">${circ.length ? esc(circ.join('; ')) : 'None noted'}</td></tr><tr><td style="${S.td}">${link(s.links.hwo, 'Hazardous Weather Outlook')}</td></tr></table>`
    + `<table style="${S.tab}"><tr><td style="${S.bar}">Fire Department Response Category</td></tr><tr><td style="${S.td};background:${CL?.color || '#fff'};font-weight:700">${esc(cat || 'Not set')}${a.response?.reasons?.length ? ` <span style="font-weight:400;font-size:9pt">(raised: ${esc(a.response.reasons.join('; '))})</span>` : ''}</td></tr><tr><td style="border:1px solid #000;padding:3px 6px;text-align:left">${(a.response?.actions || []).length ? `<ul style="margin:4px 0;padding-left:20px">${a.response.actions.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<span>The plan lists no added actions at this level.</span>'}</td></tr></table>`;
  const R = analysisRows(a, trend);
  const rowsHtml = (rows) => rows.map(r => {
    const n = r.cells.length, span = n === 1 ? 3 : n === 2 ? [2, 1] : [1, 1, 1];
    return `<tr><td style="${S.lab};width:34%">${r.link ? link(r.link, r.label) : esc(r.label)}</td>${r.cells.map((c, i) => cellTd(c, Array.isArray(span) ? span[i] : span)).join('')}</tr>`;
  }).join('');
  const p2 = head
    + `<table style="${S.tab}"><tr><td colspan="4" style="${S.bar}">Fuel Analysis</td></tr>${rowsHtml(R.fuel)}</table>`
    + `<table style="${S.tab}"><tr><td colspan="4" style="${S.bar}">Weather Analysis</td></tr>${rowsHtml(R.wx)}</table>`
    + `<p style="font-size:8.5pt;margin:2px 0 8px">Colors follow the reference thresholds (Reference Material). The bracketed word gives the same level in words.${fuelSourcesText(a) ? ` Fuel values: ${esc(fuelSourcesText(a))}.` : ''}${a.src?.wx?.auto ? ` Weather values: ${esc(a.src.wx.source || 'NWS')}, ${esc(a.src.wx.at || '')}.` : ''}</p>`
    + `<table style="width:100%;border-collapse:collapse"><tr><td style="width:50%;vertical-align:top;padding-right:4px"><a href="${esc(s.links.spcPage)}" style="color:#0000ee;font-size:9pt"><img class="fwmap" src="${esc(SPC_DAY1_IMG)}" alt="SPC Day 1 fire weather outlook" style="width:100%;height:auto;border:0;display:block">SPC Day 1 fire weather outlook</a></td><td style="width:50%;vertical-align:top;padding-left:4px;font-size:9pt">${link(s.links.nwsFire, 'NWS fire weather risk graphic')}<br><span style="color:#444">Open the link for today's graphic.</span></td></tr></table>`;
  const firePages = fires.map((f) => {
    const yr = String(f.start || '').slice(0, 4);
    const t = (x) => `<td style="border:1px solid #000;padding:3px 6px">${esc(x)}</td>`;
    const ph = photos[f.id];
    return head.replace(/<div style="text-align:center;margin:6px 0 10px">[\s\S]*$/, '') + `<div style="text-align:center;font-weight:700;font-size:12pt;margin:8px 0">${esc(yr)} Significant Wildland Fires</div>`
      + `<table style="${S.tab}"><tr><td colspan="4" style="${S.bar}">${esc(f.name || 'Unnamed fire')}${f.exercise ? ' (EXERCISE)' : ''}</td></tr>`
      + `<tr>${t(fireWhen(f.start))}${t(`${f.approx ? '~' : ''}${v0(f.acres)} acres burned`)}<td colspan="2" style="border:1px solid #000;padding:3px 6px">Cause: ${esc(f.cause || 'N/A')}</td></tr>`
      + `<tr>${t(`Temp: ${v0(f.temp, '° F')}`)}${t(`Humidity: ${v0(f.rh, '%')}`)}<td colspan="2" style="border:1px solid #000;padding:3px 6px">Wind: ${esc(v0(f.wind, ' mph'))}, ${esc(v0(f.gust, ' mph'))} gusts</td></tr>`
      + `<tr><td colspan="4" style="border:1px solid #000;padding:3px 6px">Departments: ${esc(f.departments || 'N/A')}</td></tr>`
      + `<tr>${t(`Brush Trucks: ${v0(f.brush)}`)}${t(`Engines: ${v0(f.engines)}`)}${t(`Tenders: ${v0(f.tenders)}`)}${t(`Dozers/Graders: ${v0(f.dozers)}`)}</tr>`
      + `<tr><td colspan="2" style="border:1px solid #000;padding:3px 6px">Air Support: ${esc(f.air || 'N/A')}</td><td colspan="2" style="border:1px solid #000;padding:3px 6px">Units: ${esc(f.units || 'N/A')}</td></tr></table>`
      + (ph ? `<img src="${esc(ph)}" alt="${esc(f.name || 'Fire')} photo" style="width:100%;height:auto;border:1px solid #000;display:block">` : '');
  });
  const ref = head.replace(/<div style="text-align:center;margin:6px 0 10px">[\s\S]*$/, '') + `<div style="text-align:center;font-weight:700;font-size:12pt;margin:8px 0">Reference Material</div>`
    + `<table style="${S.tab};font-size:9pt"><tr><td colspan="2" style="${S.bar}">Definitions</td></tr>${DEFINITIONS.map(([k, d]) => `<tr><td style="border:1px solid #000;padding:2px 6px;width:28%;font-weight:700;vertical-align:top">${esc(k)}</td><td style="border:1px solid #000;padding:2px 6px">${esc(d).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>`
    + `<table style="${S.tab};font-size:9.5pt"><tr><td style="${S.bar}">Resources</td></tr>${['thresholds', 'percentiles', 'airport', 'ticc', 'kbdi', 'tfs'].map(k => `<tr><td style="border:1px solid #000;padding:2px 6px;text-align:center">${s.links[k] ? link(s.links[k], LINK_LABELS[k]) : `${esc(LINK_LABELS[k])} <span style="color:#666">(add the link in Settings)</span>`}</td></tr>`).join('')}</table>`
    + `<table style="${S.tab};font-size:9.5pt"><tr><td colspan="5" style="${S.bar}">Risk Categories and Percentiles</td></tr><tr>${LEVELS.map(l => `<td style="${S.td};background:${l.color};width:20%"><b>Level ${l.n}</b><br>${esc(l.name)}<br>${esc(bandText(l))}</td>`).join('')}</tr></table>`;
  const pages = [p1, p2, ...firePages, ref];
  return pages.map((p, i) => page(p, i === pages.length - 1)).join('\n');
}
/** Short plain text of the analysis for an email alternative or an in-system message. */
export function analysisText(a, { trend = null, fires = [], exercise = false } = {}) {
  const L = levelN(a.nfdrs), R = analysisRows(a, trend), out = [];
  if (exercise) out.push(EXERCISE_LINE);
  out.push(`FIRE WEATHER ANALYSIS: ${dayDate(a.date)}`, '', `Forecast fire danger (NFDRS): ${L ? `Level ${L.n}: ${L.name}` : 'Not rated'}`);
  const circ = CIRCUMSTANCES.filter(c => a.circ?.[c.k]).map(c => c.label).concat(a.redFlag ? ['Red Flag Warning'] : []).concat(a.circOther ? [a.circOther] : []);
  out.push(`Accentuating circumstances: ${circ.join('; ') || 'None noted'}`, `Response category: ${a.response?.category || 'Not set'}`);
  for (const x of a.response?.actions || []) out.push(`* ${x}`);
  out.push('', 'FUEL ANALYSIS'); for (const r of R.fuel) out.push(`${r.label}: ${r.cells.map(c => `${c.text}${c.cell?.word ? ` [${c.cell.word}]` : ''}${c.sub ? ` (next days: ${c.sub})` : ''}`).join('; ')}`);
  if (fuelSourcesText(a)) out.push(`Fuel values: ${fuelSourcesText(a)}.`);
  out.push('', 'WEATHER ANALYSIS'); for (const r of R.wx) out.push(`${r.label}: ${r.cells.map(c => `${c.text}${c.cell?.word ? ` [${c.cell.word}]` : ''}`).join('; ')}`);
  if (fires.length) { out.push('', 'SIGNIFICANT WILDLAND FIRES'); for (const f of fires) out.push(`${f.name}: ${fireWhen(f.start)}, ${f.approx ? '~' : ''}${v0(f.acres)} acres, cause ${f.cause || 'N/A'}`); }
  if (exercise) out.push('', EXERCISE_LINE);
  return out.join('\n');
}
export const FWA_COLS = ['date', 'nfdrs_level', 'level_name', 'response_category', 'kbdi_avg', 'kbdi_min', 'kbdi_max', 'kbdi_trend', 'fm10', 'fm100', 'fm1000', 'fuel_dryness', 'erc', 'erc_pct', 'erc_level', 'bi', 'bi_pct', 'bi_level', 'sfp', 'tmax_f', 'rhmin_pct', 'wind_mph', 'gust_mph', 'wind20_mph', 'sky_cover', 'haines', 'sources', 'saved_by', 'exercise'];
export function analysesCsv(list) {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
  return toCsv([FWA_COLS, ...sorted.map(a => {
    const f = a.fuel || {}, w = a.wx || {}, L = levelN(a.nfdrs), tr = kbdiTrend(a.date, f.kbdiAvg, sorted);
    const srcs = Object.entries(a.src || {}).map(([k, v]) => `${k}: ${v.auto ? 'auto' : 'manual'}${v.source ? ` (${v.source}${v.at ? ` ${v.at}` : ''})` : ''}`).join('; ');
    return [a.date, a.nfdrs || '', L?.name || '', a.response?.category || '', f.kbdiAvg, f.kbdiMin, f.kbdiMax, tr ? tr.text : '', f.fm10, f.fm100, f.fm1000, f.dryness, f.erc, f.ercPct, levelOfPercentile(f.ercPct)?.n || f.ercClass || '', f.bi, f.biPct, levelOfPercentile(f.biPct)?.n || f.biClass || '', f.sfp, w.tmax, w.rhmin, w.wind, w.gust, w.wind20, skyText(num(w.skyMin), num(w.skyMax)), w.haines, srcs, a.by ? `${a.by} (typed)` : '', a.exercise ? 'yes' : 'no'];
  })]);
}

// ── bilingual burn ban flyer ────────────────────────────────────────────
// The user's flyer text, with the PDF's broken characters fixed
// ("información", "a partir", "a continuación", "verificar").
export function flyerText(date, hotline = '') {
  const phone = String(hotline || '').trim() || '[Hotline number]';
  return {
    en: { title: ['BURN BAN', 'IN EFFECT'], begin: [['Beginning ', false], [longDate(date) || '[start date]', true], [', no outdoor burning is allowed.', false]], verify: 'To verify the status of the burn ban, please call:', phone, scan: 'Scan the QR code below for the most current information about outdoor burning.' },
    es: { title: ['PROHIBICIÓN DE', 'QUEMADURAS', 'EN EFECTO'], begin: [['A partir del ', false], [fechaLarga(date) || '[fecha de inicio]', true], [', no se permite quemar al aire libre.', false]], verify: 'Para verificar el estado de la prohibición de quemar, llame al:', phone, scan: 'Escanee el código QR a continuación para obtener la información más actualizada sobre la quema al aire libre.' },
  };
}
export const SPANISH_NOTE = 'Have a Spanish speaker check this before posting.';
// The no-burning symbol in a 100 by 100 box: a flame under a red circle and slash.
export const FLAME_PATH = 'M50 14 C58 30 76 40 74 62 C73 80 62 90 50 90 C38 90 27 80 26 64 C25 50 34 42 38 30 C42 40 44 46 48 48 C50 36 46 24 50 14 Z';
export const FLAME_INNER = 'M50 56 C55 65 62 70 60 78 C59 84 54 87 50 87 C46 87 41 84 41 78 C41 71 46 67 50 56 Z';
export function noBurnSvg(size = 220) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="No burning symbol"><title>No burning</title><path d="${FLAME_PATH}" fill="#111"/><path d="${FLAME_INNER}" fill="#fff"/><circle cx="50" cy="50" r="43" fill="none" stroke="#e00000" stroke-width="9"/><line x1="19.6" y1="19.6" x2="80.4" y2="80.4" stroke="#e00000" stroke-width="9"/></svg>`;
}
export function qrSvgOf(url, cell = 4) {
  if (!url) return '';
  const q = qrEncode(url, { ecl: 'M' }), n = q.size + 8; let d = '';
  q.modules.forEach((r, y) => r.forEach((on, x) => { if (on) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * cell}" height="${n * cell}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
/** The flyer as HTML (English left, Spanish right; stacks on narrow screens). */
export function flyerHtml({ date, hotline, qrUrl, qrLabel = 'Outdoor Burning', exercise = false }) {
  const T = flyerText(date, hotline), runs = (r) => r.map(([t, b]) => (b ? `<b>${esc(t)}</b>` : esc(t))).join('');
  const col = (x, art, lang) => `<div class="flcol" lang="${lang}"><div class="fltitle">${x.title.map(esc).join('<br>')}</div><p>${runs(x.begin)}</p><p>${esc(x.verify)}</p><div class="flphone${hotline ? '' : ' blank'}">${esc(x.phone)}</div><p>${esc(x.scan)}</p><div class="flart">${art}</div></div>`;
  const qr = qrUrl ? `<div class="flqr">${qrSvgOf(qrUrl, 4)}<div class="flqrl">${esc(qrLabel || '')}</div></div>` : '<div class="flqr blank">[Add the QR code link in Settings]</div>';
  return `<div class="flyerdoc">${exercise ? `<div class="flex">${esc(EXERCISE_LINE)}</div>` : ''}<div class="flcols">${col(T.en, qr, 'en')}${col(T.es, noBurnSvg(220), 'es')}</div></div>`;
}

// ── PDF writer (Letter, Helvetica, WinAnsi, filled boxes, JPEG images) ──
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HBW = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const SPECIAL_W = { '’': [222, 278], '‘': [222, 278], '“': [333, 500], '”': [333, 500], '•': [350, 350], '°': [400, 400], '–': [556, 556], '…': [1000, 1000], '\u00a0': [278, 278] };
export function charWidth(ch, bold) {
  const c = ch.codePointAt(0);
  if (c >= 32 && c <= 126) return (bold ? HBW : HW)[c - 32];
  if (SPECIAL_W[ch]) return SPECIAL_W[ch][bold ? 1 : 0];
  const base = ch.normalize('NFD')[0];
  if (base !== ch && base.codePointAt(0) < 127) return charWidth(base, bold) || 556;
  return 556;
}
export const textWidth = (s, size, bold = false) => [...String(s)].reduce((w, ch) => w + charWidth(ch, bold), 0) * size / 1000;
const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '\u2014': 0x97, '™': 0x99 };
/** A PDF string literal in WinAnsi encoding. */
export function pdfStr(s) {
  let o = '(';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0); let b = WIN[ch] ?? (c < 256 ? c : 63);
    if (c === 0x2014) b = 0x2d;
    if (b === 40 || b === 41 || b === 92) o += `\\${String.fromCharCode(b)}`;
    else if (b < 32 || b > 126) o += `\\${b.toString(8).padStart(3, '0')}`;
    else o += String.fromCharCode(b);
  }
  return `${o})`;
}
/** Word wrap to a width in points. */
export function wrapText(s, size, maxW, bold = false) {
  const out = [];
  for (const para of String(s ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${word}` : word;
      if (textWidth(t, size, bold) <= maxW || !line) line = t; else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}
/** Width and height of a JPEG, and its number of color components. */
export function jpegInfo(b) {
  if (!(b?.[0] === 0xff && b[1] === 0xd8)) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
    i += 2 + len;
  }
  return null;
}
const rgb = (hex) => { const h = String(hex || '#000').replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(x => (x / 255).toFixed(3)).join(' '); };
const f2 = (n) => (Math.round(n * 100) / 100).toString();
/** A tiny PDF document builder. Coordinates are points from the top left. */
export class Pdf {
  constructor({ w = 612, h = 792 } = {}) { this.w = w; this.h = h; this.pages = []; this.images = []; this.page = null; }
  addPage() { this.page = { ops: [], links: [] }; this.pages.push(this.page); return this; }
  op(s) { this.page.ops.push(s); return this; }
  rect(x, y, w, h, { fill = null, stroke = '#000', lw = 0.75 } = {}) {
    const Y = this.h - y - h;
    if (fill) this.op(`${rgb(fill)} rg ${f2(x)} ${f2(Y)} ${f2(w)} ${f2(h)} re f`);
    if (stroke) this.op(`${lw} w ${rgb(stroke)} RG ${f2(x)} ${f2(Y)} ${f2(w)} ${f2(h)} re S`);
    return this;
  }
  line(x1, y1, x2, y2, { color = '#000', lw = 1, cap = 0 } = {}) { return this.op(`${lw} w ${cap} J ${rgb(color)} RG ${f2(x1)} ${f2(this.h - y1)} m ${f2(x2)} ${f2(this.h - y2)} l S`); }
  text(x, y, s, { size = 11, bold = false, color = '#000', align = 'left', width = 0 } = {}) {
    const w = textWidth(s, size, bold); let X = x;
    if (align === 'center') X = x + (width - w) / 2; else if (align === 'right') X = x + width - w;
    return this.op(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${f2(X)} ${f2(this.h - y - size * 0.78)} Td ${pdfStr(s)} Tj ET`);
  }
  /** Mixed bold and plain runs on one line, centered in a width. */
  runs(x, y, runs, { size = 11, color = '#000', width = 0 } = {}) {
    const total = runs.reduce((n, [t, b]) => n + textWidth(t, size, b), 0); let X = x + Math.max(0, (width - total) / 2);
    for (const [t, b] of runs) { this.text(X, y, t, { size, bold: b, color }); X += textWidth(t, size, b); }
    return this;
  }
  /** Wrapped text; returns the height used. */
  para(x, y, s, { size = 10, bold = false, color = '#000', width = 300, align = 'left', lead = 1.25 } = {}) {
    const L = wrapText(s, size, width, bold);
    L.forEach((l, i) => this.text(x, y + i * size * lead, l, { size, bold, color, align, width }));
    return L.length * size * lead;
  }
  link(x, y, w, h, url) { if (url) this.page.links.push({ x, y, w, h, url }); return this; }
  image(bytes, x, y, w, h) {
    const info = jpegInfo(bytes); if (!info) return this;
    let k = this.images.findIndex(im => im.bytes === bytes);
    if (k < 0) { this.images.push({ bytes, ...info }); k = this.images.length - 1; }
    return this.op(`q ${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(this.h - y - h)} cm /Im${k} Do Q`);
  }
  /** An SVG-like path (M, C, L, Z absolute) scaled from a box into the page. */
  path(d, x, y, scale, { fill = null, stroke = null, lw = 1 } = {}) {
    const t = (px, py) => `${f2(x + px * scale)} ${f2(this.h - (y + py * scale))}`; let o = '';
    for (const m of d.matchAll(/([MCLZ])([^MCLZ]*)/g)) {
      const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
      if (m[1] === 'M') o += `${t(n[0], n[1])} m `; else if (m[1] === 'L') o += `${t(n[0], n[1])} l `;
      else if (m[1] === 'C') o += `${t(n[0], n[1])} ${t(n[2], n[3])} ${t(n[4], n[5])} c `; else o += 'h ';
    }
    if (fill) this.op(`${rgb(fill)} rg ${o}f`);
    if (stroke) this.op(`${lw} w ${rgb(stroke)} RG ${o}S`);
    return this;
  }
  circle(cx, cy, r, { stroke = '#000', lw = 1, fill = null } = {}) {
    const k = 0.5523 * r, Y = this.h - cy;
    const o = `${f2(cx + r)} ${f2(Y)} m ${f2(cx + r)} ${f2(Y + k)} ${f2(cx + k)} ${f2(Y + r)} ${f2(cx)} ${f2(Y + r)} c ${f2(cx - k)} ${f2(Y + r)} ${f2(cx - r)} ${f2(Y + k)} ${f2(cx - r)} ${f2(Y)} c ${f2(cx - r)} ${f2(Y - k)} ${f2(cx - k)} ${f2(Y - r)} ${f2(cx)} ${f2(Y - r)} c ${f2(cx + k)} ${f2(Y - r)} ${f2(cx + r)} ${f2(Y - k)} ${f2(cx + r)} ${f2(Y)} c `;
    if (fill) this.op(`${rgb(fill)} rg ${o}f`);
    if (stroke) this.op(`${lw} w ${rgb(stroke)} RG ${o}S`);
    return this;
  }
  /** The finished file as bytes. */
  bytes(title = '') {
    const chunks = [], offs = []; let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? latin1(x) : x; chunks.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const nP = this.pages.length, imgBase = 5, pageBase = imgBase + this.images.length;
    const pageIds = this.pages.map((_, i) => pageBase + i * 2);
    let next = pageBase + nP * 2; const linkIds = this.pages.map(p => p.links.map(() => next++));
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${pageIds.map(i => `${i} 0 R`).join(' ')}] /Count ${nP} >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    this.images.forEach((im, i) => obj(imgBase + i, [`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comps === 1 ? 'DeviceGray' : im.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`, im.bytes, '\nendstream']));
    const xo = this.images.length ? `/XObject << ${this.images.map((_, i) => `/Im${i} ${imgBase + i} 0 R`).join(' ')} >>` : '';
    this.pages.forEach((p, i) => {
      const content = latin1(p.ops.join('\n'));
      const annots = linkIds[i].length ? ` /Annots [${linkIds[i].map(n => `${n} 0 R`).join(' ')}]` : '';
      obj(pageIds[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.w} ${this.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xo} >> /Contents ${pageIds[i] + 1} 0 R${annots} >>`);
      obj(pageIds[i] + 1, [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream']);
      p.links.forEach((l, k) => obj(linkIds[i][k], `<< /Type /Annot /Subtype /Link /Rect [${f2(l.x)} ${f2(this.h - l.y - l.h)} ${f2(l.x + l.w)} ${f2(this.h - l.y)}] /Border [0 0 0] /A << /S /URI /URI ${pdfStr(l.url)} >> >>`));
    });
    const infoId = next; obj(infoId, `<< /Title ${pdfStr(title)} /Producer (EM Toolkit) >>`);
    const xref = len, n = infoId + 1;
    push(`xref\n0 ${n}\n0000000000 65535 f \n${Array.from({ length: n - 1 }, (_, i) => `${String(offs[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${n} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}
function latin1(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }

/** Letterhead on a PDF page; returns the y below it. images: {logoL, logoR} as JPEG bytes. */
function pdfHead(pdf, s, images, M) {
  s = withDefaults(s); let y = M;
  const lines = String(s.office || '').split('\n').map(x => x.trim()).filter(Boolean);
  const addrL = String(s.address || '').split('\n').map(x => x.trim()).filter(Boolean).join(', ');
  const contact = [s.phone1 ? `${s.phone1Label || 'Office'}: ${s.phone1}` : '', s.email].filter(Boolean).join(' | ');
  const W = pdf.w - 2 * M;
  if (images?.logoL) pdf.image(images.logoL, M, y, 60, 60);
  if (images?.logoR) pdf.image(images.logoR, pdf.w - M - 60, y, 60, 60);
  let ty = y + 4;
  lines.forEach((l, i) => { const sz = i < 2 ? 14 : 10; pdf.text(M, ty, l, { size: sz, bold: true, align: 'center', width: W }); ty += sz * 1.25; });
  if (addrL) { pdf.text(M, ty + 2, addrL, { size: 9, align: 'center', width: W }); ty += 12; }
  if (contact) { pdf.text(M, ty + 2, contact, { size: 9, align: 'center', width: W }); ty += 12; }
  const bottom = Math.max(ty, images?.logoL || images?.logoR ? y + 62 : y) + 6;
  if (bottom > y + 6) pdf.line(M, bottom, pdf.w - M, bottom, { lw: 1.2 });
  return bottom + 10;
}
function pdfExercise(pdf) {
  pdf.rect(36, 14, pdf.w - 72, 16, { fill: '#ffd166', stroke: '#000' }).text(36, 17, EXERCISE_LINE, { size: 9, bold: true, align: 'center', width: pdf.w - 72 });
  pdf.rect(36, pdf.h - 30, pdf.w - 72, 16, { fill: '#ffd166', stroke: '#000' }).text(36, pdf.h - 27, EXERCISE_LINE, { size: 9, bold: true, align: 'center', width: pdf.w - 72 });
}
/**
 * The Fire Weather Analysis as a PDF. images: { logoL, logoR, photos: {id: bytes} }
 * as JPEG bytes. Outside map images (TFS, SPC) are not embedded: the PDF gives
 * their links, since a page cannot copy pictures from other sites.
 */
export function analysisPdf(a, { settings = {}, trend = null, fires = [], images = {}, exercise = false } = {}) {
  const s = withDefaults(settings), pdf = new Pdf(), M = 40, W = 612 - 2 * M;
  const start = (title = true) => {
    pdf.addPage(); if (exercise) pdfExercise(pdf);
    let y = pdfHead(pdf, s, images, M + (exercise ? 6 : 0));
    if (title) { pdf.text(M, y, 'FIRE WEATHER ANALYSIS', { size: 12, bold: true, align: 'center', width: W }); pdf.text(M, y + 15, dayDate(a.date).toUpperCase(), { size: 10, align: 'center', width: W }); y += 34; }
    return y;
  };
  const bar = (y, t) => { pdf.rect(M, y, W, 16, { fill: '#000' }); pdf.text(M, y + 3, t, { size: 10, bold: true, color: '#fff', align: 'center', width: W }); return y + 16; };
  const box = (y, t, { fill = '#fff', bold = false, h = 16, x = M, w = W, size = 10, url = '' } = {}) => {
    pdf.rect(x, y, w, h, { fill }); const L = wrapText(t, size, w - 8, bold);
    const th = L.length * size * 1.2; L.forEach((l, i) => pdf.text(x + 4, y + (h - th) / 2 + i * size * 1.2 + 1, l, { size, bold, align: 'center', width: w - 8, color: url ? '#0000ee' : '#000' }));
    if (url) pdf.link(x, y, w, h, url);
    return y + h;
  };
  // page 1
  let y = start(); const L = levelN(a.nfdrs);
  y = bar(y, 'Forecast Fire Danger (NFDRS)');
  y = box(y, L ? `Level ${L.n}: ${L.name}` : 'Not rated', { fill: L?.color || '#fff', bold: true });
  y = box(y, 'Forecast fire danger maps (Texas A&M Forest Service): open the links', { h: 16, size: 9 });
  const mw = W / 3; (s.maps || []).forEach((u, i) => { box(y, TFS_MAPS[i]?.label || 'Map', { x: M + i * mw, w: mw, size: 8.5, url: u }); }); y += 16 + 12;
  y = bar(y, 'Accentuating Circumstances');
  const circ = CIRCUMSTANCES.filter(c => a.circ?.[c.k]).map(c => c.label).concat(a.redFlag ? ['Red Flag Warning'] : []).concat(a.circOther ? [a.circOther] : []);
  const ch = Math.max(16, wrapText(circ.join('; ') || 'None noted', 10, W - 8).length * 12 + 4);
  y = box(y, circ.join('; ') || 'None noted', { h: ch });
  y = box(y, 'Hazardous Weather Outlook', { url: s.links.hwo }) + 12;
  y = bar(y, 'Fire Department Response Category');
  const CL = categoryLevel(a.response?.category);
  y = box(y, a.response?.category || 'Not set', { fill: CL?.color || '#fff', bold: true });
  const acts = a.response?.actions || [];
  const lines = acts.length ? acts.flatMap(x => wrapText(x, 10, W - 24).map((l, i) => [l, i === 0])) : [['The plan lists no added actions at this level.', false]];
  const ah = lines.length * 13 + 8; pdf.rect(M, y, W, ah);
  lines.forEach(([l, first], i) => { if (acts.length && first) pdf.circle(M + 9, y + 8.5 + i * 13, 1.6, { fill: '#000', stroke: null }); pdf.text(M + 16, y + 4 + i * 13, l, { size: 10 }); });
  y += ah;
  if (a.response?.reasons?.length) pdf.text(M, y + 4, `Raised: ${a.response.reasons.join('; ')}`, { size: 8.5 });
  // page 2
  y = start(); const R = analysisRows(a, trend), LW = 190, VW = W - LW;
  const row = (r) => {
    const n = r.cells.length, cw = n === 2 ? [VW * 2 / 3, VW / 3] : Array(n).fill(VW / n);
    const tx = (c) => `${c.text}${c.cell?.word ? `  [${c.cell.word}]` : ''}${c.sub ? `  ${c.sub}` : ''}`;
    const lines = Math.max(wrapText(r.label, 9.5, LW - 8).length, ...r.cells.map((c, i) => wrapText(tx(c), 9.5, cw[i] - 8).length));
    const lh = Math.max(18, lines * 11.5 + 6); let x = M + LW;
    box(y, r.label, { x: M, w: LW, h: lh, fill: '#dbe5f1', size: 9.5, url: r.link || '' });
    r.cells.forEach((c, i) => { box(y, tx(c), { x, w: cw[i], h: lh, fill: c.cell?.color || '#fff', size: 9.5 }); x += cw[i]; });
    y += lh;
  };
  y = bar(y, 'Fuel Analysis'); R.fuel.forEach(row); y += 12;
  y = bar(y, 'Weather Analysis'); R.wx.forEach(row); y += 6;
  y += pdf.para(M, y, `Colors follow the reference thresholds; the bracketed word gives the same level in words.${fuelSourcesText(a) ? ` Fuel values: ${fuelSourcesText(a)}.` : ''}${a.src?.wx?.auto ? ` Weather values: ${a.src.wx.source || 'NWS'}, ${a.src.wx.at || ''}.` : ''}`, { size: 8.5, width: W }) + 8;
  y = box(y, 'SPC Day 1 fire weather outlook (open the link)', { url: s.links.spcPage, size: 9.5 });
  y = box(y, 'NWS fire weather risk graphic (open the link)', { url: s.links.nwsFire, size: 9.5 });
  // significant fires
  for (const f of fires) {
    y = start(false);
    pdf.text(M, y, `${String(f.start || '').slice(0, 4)} Significant Wildland Fires`, { size: 12, bold: true, align: 'center', width: W }); y += 22;
    y = bar(y, `${f.name || 'Unnamed fire'}${f.exercise ? ' (EXERCISE)' : ''}`);
    const q = W / 4, cell = (x, w, t) => { pdf.rect(x, y, w, 16); pdf.text(x + 4, y + 3.5, t, { size: 9.5 }); };
    cell(M, q, fireWhen(f.start)); cell(M + q, q, `${f.approx ? '~' : ''}${v0(f.acres)} acres burned`); cell(M + 2 * q, 2 * q, `Cause: ${f.cause || 'N/A'}`); y += 16;
    cell(M, q, `Temp: ${v0(f.temp, '° F')}`); cell(M + q, q, `Humidity: ${v0(f.rh, '%')}`); cell(M + 2 * q, 2 * q, `Wind: ${v0(f.wind, ' mph')}, ${v0(f.gust, ' mph')} gusts`); y += 16;
    const dl = wrapText(`Departments: ${f.departments || 'N/A'}`, 9.5, W - 8); pdf.rect(M, y, W, dl.length * 12 + 5); dl.forEach((l, i) => pdf.text(M + 4, y + 3.5 + i * 12, l, { size: 9.5 })); y += dl.length * 12 + 5;
    cell(M, q, `Brush Trucks: ${v0(f.brush)}`); cell(M + q, q, `Engines: ${v0(f.engines)}`); cell(M + 2 * q, q, `Tenders: ${v0(f.tenders)}`); cell(M + 3 * q, q, `Dozers/Graders: ${v0(f.dozers)}`); y += 16;
    const ul = wrapText(`Air Support: ${f.air || 'N/A'}    Units: ${f.units || 'N/A'}`, 9.5, W - 8); pdf.rect(M, y, W, ul.length * 12 + 5); ul.forEach((l, i) => pdf.text(M + 4, y + 3.5 + i * 12, l, { size: 9.5 })); y += ul.length * 12 + 5 + 6;
    const ph = images.photos?.[f.id], info = ph && jpegInfo(ph);
    if (info) { const maxH = 792 - M - y - (exercise ? 34 : 0); let w = W, h = (info.h / info.w) * w; if (h > maxH) { h = maxH; w = (info.w / info.h) * h; } pdf.image(ph, M + (W - w) / 2, y, w, h); pdf.rect(M + (W - w) / 2, y, w, h); }
  }
  // reference
  y = start(false);
  pdf.text(M, y, 'Reference Material', { size: 12, bold: true, align: 'center', width: W }); y += 20;
  y = bar(y, 'Definitions'); const KW = 150;
  for (const [k, d] of DEFINITIONS) {
    const kl = wrapText(k, 8.5, KW - 8, true), dl = wrapText(d, 8.5, W - KW - 8), h = Math.max(kl.length, dl.length) * 10.2 + 4;
    pdf.rect(M, y, KW, h); pdf.rect(M + KW, y, W - KW, h);
    kl.forEach((l, i) => pdf.text(M + 4, y + 2 + i * 10.2, l, { size: 8.5, bold: true })); dl.forEach((l, i) => pdf.text(M + KW + 4, y + 2 + i * 10.2, l, { size: 8.5 }));
    y += h;
  }
  y += 8; y = bar(y, 'Resources');
  for (const k of ['thresholds', 'percentiles', 'airport']) y = box(y, s.links[k] ? LINK_LABELS[k] : `${LINK_LABELS[k]} (add the link in Settings)`, { url: s.links[k] || '', size: 9 });
  y += 8; y = bar(y, 'Risk Categories and Percentiles');
  const lw5 = W / 5; LEVELS.forEach((l, i) => { pdf.rect(M + i * lw5, y, lw5, 40, { fill: l.color }); pdf.text(M + i * lw5, y + 4, `Level ${l.n}`, { size: 9, bold: true, align: 'center', width: lw5 }); pdf.text(M + i * lw5, y + 16, l.name, { size: 9, align: 'center', width: lw5 }); pdf.text(M + i * lw5, y + 28, bandText(l), { size: 9, align: 'center', width: lw5 }); });
  return pdf.bytes(`Fire Weather Analysis ${a.date}`);
}
/** The bilingual flyer as a one page landscape PDF (QR and symbol drawn as vectors). */
export function flyerPdf({ date, hotline, qrUrl, qrLabel = 'Outdoor Burning', exercise = false }) {
  const pdf = new Pdf({ w: 792, h: 612 }).addPage(), T = flyerText(date, hotline), half = 396, M = 24, cw = half - 2 * M;
  if (exercise) pdfExercise(pdf);
  const col = (x0, t) => {
    let y = exercise ? 46 : 36;
    for (const line of t.title) { pdf.text(x0, y, line, { size: t.title.length > 2 ? 30 : 38, bold: true, color: '#e00000', align: 'center', width: cw }); y += t.title.length > 2 ? 38 : 48; }
    y += 6; pdf.runs(x0, y, t.begin, { size: 10.5, width: cw }); y += 18;
    y += pdf.para(x0, y, t.verify, { size: 10.5, width: cw, align: 'center' }) + 8;
    pdf.text(x0, y, t.phone, { size: 34, bold: true, align: 'center', width: cw, color: hotline ? '#000' : '#e00000' }); y += 50;
    y += pdf.para(x0, y, t.scan, { size: 10.5, width: cw, align: 'center' }) + 10;
    return y;
  };
  const yE = col(M, T.en), yS = col(half + M, T.es);
  const art = 190;
  if (qrUrl) {
    const q = qrEncode(qrUrl, { ecl: 'M' }), fx = M + (cw - art) / 2, fy = yE, cell = (art - 24) / (q.size + 2);
    pdf.rect(fx, fy, art, art + 34, { fill: '#222', stroke: null }); pdf.rect(fx + 8, fy + 8, art - 16, art - 16, { fill: '#fff', stroke: null });
    q.modules.forEach((r, yy) => r.forEach((on, xx) => { if (on) pdf.rect(fx + 12 + (xx + 1) * cell, fy + 12 + (yy + 1) * cell, cell + 0.2, cell + 0.2, { fill: '#000', stroke: null }); }));
    pdf.text(fx, fy + art + 6, qrLabel || '', { size: 15, bold: true, color: '#fff', align: 'center', width: art });
    pdf.link(fx, fy, art, art + 34, qrUrl);
  } else pdf.text(M, yE + 40, '[Add the QR code link in Settings]', { size: 12, color: '#e00000', align: 'center', width: cw });
  const sx = half + M + (cw - art) / 2, sy = yS, k = art / 100;
  pdf.path(FLAME_PATH, sx, sy, k, { fill: '#111111' }); pdf.path(FLAME_INNER, sx, sy, k, { fill: '#ffffff' });
  pdf.circle(sx + 50 * k, sy + 50 * k, 43 * k, { stroke: '#e00000', lw: 9 * k }); pdf.line(sx + 19.6 * k, sy + 19.6 * k, sx + 80.4 * k, sy + 80.4 * k, { color: '#e00000', lw: 9 * k });
  return pdf.bytes('Burn Ban Flyer');
}

// ── records: briefings, log text, bulletins ─────────────────────────────
export const METHODS = { eml: 'Email file', copied: 'Copied as formatted text', mailto: 'Opened in email program (mailto)', insystem: 'In-system message', bulletin: 'Shared bulletin' };
export function briefingLogText(b) {
  const how = (b.methods || []).map(m => METHODS[m] || m).join(', ');
  const to = (b.lists || []).map(l => l.name).join(', ') || 'no list';
  const tail = (b.methods || []).includes('eml') ? ' The Toolkit made the email file; it does not send email.' : '';
  return `${b.exercise ? 'EXERCISE: ' : ''}Briefing "${b.subject}" prepared (${how}) for ${to}${b.count ? ` (${b.count} recipients)` : ''}${b.by ? ` by ${b.by} (typed)` : ''}.${tail}`;
}
export const BRIEF_COLS = ['when', 'template', 'subject', 'how', 'lists', 'recipients', 'by', 'by_is', 'exercise', 'incident_id'];
export function briefingsCsv(list) {
  return toCsv([BRIEF_COLS, ...[...list].sort((a, b) => String(b.at).localeCompare(String(a.at))).map(b => [b.at, b.templateTitle || '', b.subject, (b.methods || []).map(m => METHODS[m] || m).join('; '), (b.lists || []).map(l => l.name).join('; '), b.count || 0, b.by || '', b.by ? 'typed, not verified' : '', b.exercise ? 'yes' : 'no', b.incidentId || ''])]);
}
/** The row a shared bulletin inserts: sanitized body, attachment metadata only (no file contents). */
export function bulletinRow({ agencyId, title, html, audiences = [], recipients = [], exercise = false, incidentId = null, attachments = [], byName = '' }) {
  const body = sanitize(html);
  if (!String(title || '').trim()) throw new Error('A bulletin needs a title.');
  if (body.length > 200000) throw new Error('The bulletin is too long for the shared server.');
  return {
    agency_id: agencyId, title: `${exercise && !/^EXERCISE/.test(title) ? 'EXERCISE: ' : ''}${String(title).trim()}`.slice(0, 300), body_html: body,
    audiences: audiences.map(String).slice(0, 40), recipient_agencies: recipients.filter(Boolean), exercise: !!exercise, incident_id: incidentId ? String(incidentId) : '',
    attachments: attachments.map(a => ({ name: String(a.name || '').slice(0, 200), type: String(a.type || ''), size: +a.size || 0 })), sent_by_name: String(byName || '').slice(0, 120),
  };
}
/** Is this error the shared server saying the bulletins table does not exist yet? */
export const missingTable = (e) => /does not exist|schema cache|PGRST205|42P01|Could not find the table/i.test(String(e?.message || e || '') + String(e?.code || ''));
