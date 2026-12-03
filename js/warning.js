// Public warning messages built to warning-research best practice, plus CAP 1.2 export for IPAWS.
//
// Content: every message names the SOURCE, the HAZARD and its consequence, the LOCATION, the TIME
// (when / until when) and the GUIDANCE (what to do and how) — Mileti & Sorensen (1990); Mileti et al.,
// START / DHS S&T "Comprehensive testing of imminent threat public messages for mobile devices" (2014);
// Kuligowski & Doermann, NIST TN 1982 (2018); FEMA IPAWS WEA guidance. Plain language, specific,
// consistent across channels, no jargon or acronyms, no all-caps, with a link for more information.
// WEA 360 order follows the START template: source, guidance, hazard, location, time.

export const COMPASS_EN = { N: 'north', NNE: 'north-northeast', NE: 'northeast', ENE: 'east-northeast', E: 'east', ESE: 'east-southeast', SE: 'southeast', SSE: 'south-southeast',
  S: 'south', SSW: 'south-southwest', SW: 'southwest', WSW: 'west-southwest', W: 'west', WNW: 'west-northwest', NW: 'northwest', NNW: 'north-northwest' };
export const COMPASS_ES = { N: 'norte', NNE: 'nor-noreste', NE: 'noreste', ENE: 'este-noreste', E: 'este', ESE: 'este-sureste', SE: 'sureste', SSE: 'sur-sureste',
  S: 'sur', SSW: 'sur-suroeste', SW: 'suroeste', WSW: 'oeste-suroeste', W: 'oeste', WNW: 'oeste-noroeste', NW: 'noroeste', NNW: 'nor-noroeste' };
const CHEM_ES = { chlorine: 'cloro', ammonia: 'amoníaco', 'anhydrous ammonia': 'amoníaco anhidro', 'hydrogen sulfide': 'sulfuro de hidrógeno', propane: 'propano', butane: 'butano',
  gasoline: 'gasolina', 'sulfur dioxide': 'dióxido de azufre', 'hydrogen chloride': 'cloruro de hidrógeno', 'hydrochloric acid': 'ácido clorhídrico', 'hydrogen fluoride': 'fluoruro de hidrógeno',
  'hydrofluoric acid': 'ácido fluorhídrico', methane: 'gas natural', 'natural gas': 'gas natural', benzene: 'benceno', phosgene: 'fosgeno', 'ethylene oxide': 'óxido de etileno',
  'nitrogen dioxide': 'dióxido de nitrógeno', 'carbon monoxide': 'monóxido de carbono', acrylonitrile: 'acrilonitrilo', 'vinyl chloride': 'cloruro de vinilo', 'hydrogen cyanide': 'cianuro de hidrógeno',
  bromine: 'bromo', 'nitric acid': 'ácido nítrico', 'sulfuric acid': 'ácido sulfúrico', 'sulfur trioxide': 'trióxido de azufre', 'ammonium nitrate': 'nitrato de amonio', hydrogen: 'hidrógeno',
  'liquefied petroleum gas': 'gas LP', lpg: 'gas LP', ethanol: 'etanol', methanol: 'metanol', toluene: 'tolueno', styrene: 'estireno', 'diesel fuel': 'diésel', 'crude oil': 'petróleo crudo' };

export function chemEs(name) {
  const n = String(name || '').toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').replace(/,.*$/, '').trim();
  return CHEM_ES[n] || null;
}

/** Hazard wording by model hazard type. gas: true when the material is a gas at ambient conditions. */
export function hazardWords(hazard, chem, gas) {
  const c = String(chem || 'chemical').replace(/,.*$/, '').toLowerCase(), es = chemEs(chem);
  const ces = es || 'un químico peligroso';
  switch (hazard) {
    case 'toxic': return gas
      ? { short: `${c} gas leak`, long: `a leak of toxic ${c} gas`, effect: 'Breathing the gas can cause serious injury or death.',
          es_short: `fuga de gas ${es ? `de ${es}` : 'tóxico'}`, es_long: `una fuga de gas tóxico ${es ? `de ${es}` : ''}`.trim(), es_effect: 'Respirar el gas puede causar lesiones graves o la muerte.' }
      : { short: `toxic ${c} vapor`, long: `a spill of ${c} releasing toxic vapor`, effect: 'Breathing the vapor can cause serious injury.',
          es_short: `vapor tóxico ${es ? `de ${es}` : ''}`.trim(), es_long: `un derrame de ${ces} que libera vapor tóxico`, es_effect: 'Respirar el vapor puede causar lesiones graves.' };
    case 'flammable': case 'vce': return { short: `flammable ${c} gas leak`, long: `a leak of flammable ${c} gas that could ignite or explode`, effect: 'A fire or explosion is possible. Do not use anything that could make a spark.',
      es_short: `fuga de gas inflamable${es ? ` (${es})` : ''}`, es_long: `una fuga de ${ces} inflamable que podría incendiarse o explotar`, es_effect: 'Puede haber un incendio o una explosión. No use nada que pueda producir chispas.' };
    case 'poolfire': case 'jetfire': return { short: `${c} fire`, long: `a ${c} fire`, effect: 'Heat and smoke can cause serious injury.',
      es_short: `incendio de ${ces}`, es_long: `un incendio de ${ces}`, es_effect: 'El calor y el humo pueden causar lesiones graves.' };
    case 'fireball': return { short: `tank explosion risk`, long: `a ${c} tank that could explode in a fireball`, effect: 'An explosion could throw fire and debris a long distance.',
      es_short: 'riesgo de explosión de tanque', es_long: `un tanque de ${ces} que podría explotar`, es_effect: 'Una explosión podría lanzar fuego y escombros a gran distancia.' };
    default: return { short: 'explosion risk', long: `a risk of explosion involving ${c}`, effect: 'An explosion could break windows and throw debris.',
      es_short: 'riesgo de explosión', es_long: `un riesgo de explosión con ${ces}`, es_effect: 'Una explosión podría romper ventanas y lanzar escombros.' };
  }
}

const GUIDE = {
  sip: { s: 'Go indoors now', l: 'Go inside now. Close all windows and doors. Turn off air conditioning, heating and fans. Stay off the roads.',
    es_s: 'Entre a un edificio ya', es_l: 'Entre a un edificio ahora. Cierre puertas y ventanas. Apague el aire acondicionado, la calefacción y los ventiladores. No salga a las calles.' },
  evac: { s: 'Leave the area now', l: 'Leave now.', es_s: 'Salga del área ya', es_l: 'Salga ahora.' },
};

/** Build all messages from a context. Returns {wea90, wea360, wea360es, full, fullEs, social, headline, instruction, description}. */
export function composeMessages(x) {
  const H = x.hazard, ces = COMPASS_ES[x.dir], cen = COMPASS_EN[x.dir];
  const awayEn = x.away.map(d => COMPASS_EN[d]).join(' or '), awayEs = x.away.map(d => COMPASS_ES[d]).join(' o ');
  const shel = x.shelters.slice(0, 2);
  const evacHow = (es) => {
    const parts = [];
    if (es) {
      parts.push(`Vaya hacia el ${awayEs}. No vaya hacia el ${ces}.`);
      if (x.via.length) parts.push(`Use ${x.via.slice(0, 2).join(' o ')}.`);
      if (shel.length) parts.push(`Refugio abierto: ${shel.map(s => s.name + (s.addr ? `, ${s.addr}` : '')).join('; ')}.`);
    } else {
      parts.push(`Go ${awayEn}. Do not go ${cen}.`);
      if (x.via.length) parts.push(`Use ${x.via.slice(0, 2).join(' or ')}.`);
      if (shel.length) parts.push(`Shelter open at ${shel.map(s => s.name + (s.addr ? `, ${s.addr}` : '')).join('; ')}.`);
    }
    return parts.join(' ');
  };
  const where = x.action === 'both'
    ? `within ${x.isoEn} of ${x.place} (leave), and up to ${x.reachEn} ${cen} of there (go indoors)`
    : x.action === 'evac' ? `within ${x.isoEn || x.reachEn} of ${x.place}` : `in or near ${x.place}, and up to ${x.reachEn} ${cen} of there`;
  const whereEs = x.action === 'both'
    ? `a menos de ${x.isoEs} de ${x.place}; refúgiese adentro hasta ${x.reachEs} al ${ces}`
    : x.action === 'evac' ? `a menos de ${x.isoEs || x.reachEs} de ${x.place}` : `en o cerca de ${x.place}, y hasta ${x.reachEs} al ${ces}`;
  // guidance
  const gEn = x.action === 'sip' ? GUIDE.sip.l : x.action === 'evac' ? `${GUIDE.evac.l} ${evacHow(false)}` : `Near the scene: leave now. ${evacHow(false)} Farther ${cen}: go inside, close windows and doors, turn off air conditioning.`;
  const gEs = x.action === 'sip' ? GUIDE.sip.es_l : x.action === 'evac' ? `${GUIDE.evac.es_l} ${evacHow(true)}` : `Cerca del lugar: salga ahora. ${evacHow(true)} Más al ${ces}: entre, cierre puertas y ventanas, apague el aire acondicionado.`;
  const until = x.untilEn ? `Until ${x.untilEn}.` : '';
  const untilEs = x.untilEs ? `Vigente hasta las ${x.untilEs}.` : '';
  const info = x.url ? ` Info: ${x.url}` : '';
  const infoEs = x.url ? ` Info: ${x.url}` : '';
  // WEA 360 (START order: source, guidance, hazard, location, time)
  const wea360 = fit(360, [
    `${x.agency}: ${x.action === 'evac' ? GUIDE.evac.s + '.' : x.action === 'sip' ? GUIDE.sip.s + '.' : 'Leave the area near the scene now; others go indoors.'}`,
    x.action === 'evac' ? evacHow(false) : x.action === 'sip' ? 'Close windows and doors. Turn off air conditioning and fans.'
      : `Within ${x.isoEn} of the scene: leave, going ${awayEn}. Up to ${x.reachEn} ${cen}: go inside, close windows and doors, turn off air conditioning.`,
    `${cap(H.long)} ${x.action === 'sip' ? 'is affecting' : 'near'} ${x.action === 'sip' ? `${x.place} and areas up to ${x.reachEn} ${cen}` : x.place}.`,
    until, info.trim()], x.agencyShort);
  const wea360es = fit(360, [
    `${x.agency}: ${x.action === 'evac' ? GUIDE.evac.es_s + '.' : x.action === 'sip' ? GUIDE.sip.es_s + '.' : 'Salga del área cercana ahora; los demás entren a un edificio.'}`,
    x.action === 'evac' ? evacHow(true) : x.action === 'sip' ? 'Cierre puertas y ventanas. Apague el aire acondicionado.'
      : `A menos de ${x.isoEs} del lugar: salga hacia el ${awayEs}. Hasta ${x.reachEs} al ${ces}: entre, cierre puertas y ventanas, apague el aire acondicionado.`,
    `${cap(H.es_long)} ${x.action === 'sip' ? `afecta ${x.place} y hasta ${x.reachEs} al ${ces}` : `cerca de ${x.place}`}.`,
    untilEs, infoEs.trim()], x.agencyShort);
  // WEA 90: source, hazard, location, guidance (time and link usually do not fit)
  const act90 = x.action === 'evac' ? 'Leave area now' : x.action === 'sip' ? 'Go indoors now' : 'Leave area or go indoors now';
  const cands = [
    `${x.agencyShort}: ${cap(H.short)} near ${x.placeShort}. ${act90}.${x.untilShort ? ` Until ${x.untilShort}.` : ''}`,
    `${x.agencyShort}: ${cap(H.short)} near ${x.placeShort}. ${act90}.`,
    `${x.agencyShort}: ${cap(H.short)} in ${x.placeShort}. ${act90}.`,
    `${x.agencyShort}: ${cap(H.short)}. ${act90}.`,
  ];
  const wea90 = cands.find(c => c.length <= 90) || cands[cands.length - 1].slice(0, 90);
  const headline = `${cap(H.short)} — ${x.action === 'evac' ? 'evacuate' : x.action === 'sip' ? 'shelter in place' : 'evacuate near the scene, shelter in place downwind'} — ${x.placeShort}`;
  const description = `${cap(H.long)} near ${x.place}. ${H.effect} Affected area: ${where}.`;
  const instruction = `${gEn} ${x.afn ? 'Check on neighbors who may need help. ' : ''}Call 911 only for emergencies. ${until}`.trim();
  const full = [
    `${x.agency} — ${x.action === 'sip' ? 'Shelter-in-place order' : x.action === 'evac' ? 'Evacuation order' : 'Evacuation and shelter-in-place order'}${x.issuedEn ? `, issued ${x.issuedEn}` : ''}.`,
    `What is happening: ${H.long} near ${x.place}. ${H.effect}`,
    `Who must act: people ${where}.`,
    `What to do now: ${gEn}`,
    x.action !== 'evac' ? 'If you are in a vehicle: close the windows and vents, turn off the air intake, and drive away from the area if you can do so without going toward the release; otherwise go into the nearest building.' : '',
    x.action !== 'sip' && shel.length ? `Shelters: ${x.shelters.map(s => s.name + (s.addr ? ` (${s.addr})` : '') + (s.afn ? ' — accessible' : '') + (s.pets ? ' — pets welcome' : '')).join('; ')}.` : '',
    x.afn ? 'If you or someone you care for needs help to leave or to shelter, call ' + (x.phone || '911') + '. Check on neighbors.' : '',
    `How long: ${x.untilEn ? `until ${x.untilEn}, or until officials say it is safe` : 'until officials say it is safe'}. Do not go to the scene. Do not call 911 except for emergencies.`,
    `More information: ${[x.url, x.phone].filter(Boolean).join(' · ') || 'local radio and TV'}.${x.nextEn ? ` Next update by ${x.nextEn}.` : ''}`,
  ].filter(Boolean).join('\n\n');
  const fullEs = [
    `${x.agency} — ${x.action === 'sip' ? 'Orden de refugiarse en el lugar' : x.action === 'evac' ? 'Orden de evacuación' : 'Orden de evacuación y de refugiarse en el lugar'}.`,
    `Qué pasa: ${H.es_long} cerca de ${x.place}. ${H.es_effect}`,
    `Quién debe actuar: personas ${whereEs}.`,
    `Qué hacer ahora: ${gEs}`,
    x.action !== 'sip' && shel.length ? `Refugios: ${x.shelters.map(s => s.name + (s.addr ? ` (${s.addr})` : '')).join('; ')}.` : '',
    `Hasta cuándo: ${x.untilEs ? `hasta las ${x.untilEs}, o hasta que las autoridades digan que es seguro` : 'hasta que las autoridades digan que es seguro'}. No vaya al lugar. Llame al 911 solo para emergencias.`,
    `Más información: ${[x.url, x.phone].filter(Boolean).join(' · ') || 'radio y televisión locales'}.`,
  ].filter(Boolean).join('\n\n');
  const social = fit(280, [`${x.agencyShort}: ${x.action === 'sip' ? 'SHELTER IN PLACE' : x.action === 'evac' ? 'EVACUATE' : 'EVACUATE near the scene / SHELTER IN PLACE downwind'} — ${H.short} near ${x.placeShort}.`,
    x.action === 'sip' ? 'Go inside, close windows and doors, turn off AC.' : `Go ${awayEn}; avoid ${cen}.`, until, x.url || ''], x.agencyShort);
  return { wea90, wea360, wea360es, full, fullEs, social, headline, description, instruction, where };
}
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
function fit(limit, parts) {
  const p = parts.filter(Boolean).map(s => s.trim());
  let out = p.join(' ');
  while (out.length > limit && p.length > 1) {
    // drop the least important optional part first: link, then time, then the how-to sentence
    const idx = p.findIndex(s => /^Info:|^https?:/.test(s)) >= 0 ? p.findIndex(s => /^Info:|^https?:/.test(s))
      : p.length > 3 ? p.length - 1 : 1;
    p.splice(idx, 1); out = p.join(' ');
  }
  return out.length > limit ? out.slice(0, limit - 1) + '…' : out;
}

const JARGON = /\b(AEGL|ERPG|PAC|TEEL|IDLH|ppm|ERG|TIH|LOC|SIP|HAZMAT|haz-?mat|plume|PAD|isopleth|downwind|IPAWS|WEA|EOC)\b/i;
/** Best-practice checks for one message. */
export function checkMessage(text, { kind, agency, agencyShort, place, placeShort, limit, es = false }) {
  const t = text || '';
  const has = (re) => re.test(t);
  const items = [
    ['Source named', t.includes(agency) || t.includes(agencyShort)],
    ['Hazard stated', es ? has(/fuga|gas|vapor|incendio|explosi|químico|derrame|inundaci|tormenta|terremoto|huracán|hielo|daños|emergencia/i) : has(/leak|gas|vapor|fire|explos|spill|chemical|hazardous|flood|storm|tornado|earthquake|hurricane|ice|damage|emergency/i)],
    ['Location given', t.includes(placeShort) || t.includes(place) || has(es ? /norte|sur|este|oeste/i : /north|south|east|west|within/i)],
    ['Protective action (what to do)', es ? has(/salga|entre|refúgi|cierre|quédese|esté listo/i) : has(/leave|go inside|go indoors|indoors|stay inside|shelter|evacuat|close/i)],
  ];
  if (kind !== 'wea90') items.push(['Time (in effect until)', es ? has(/hasta/i) : has(/until|\bby \d/i)]);
  if (kind !== 'wea90') items.push(['How to do it (specific steps)', es ? has(/cierre|vaya hacia|use |apague|prepare|refugio abierto|no salga|no maneje/i) : has(/close|go (north|south|east|west)|use |turn off|pack |shelter open|stay off/i)]);
  if (limit) items.push([`Length ≤ ${limit} characters (${t.length})`, t.length <= limit]);
  items.push(['Plain language — no acronyms or jargon', !JARGON.test(t.replace(/\b(Info|EMS|OEM|EOC)\b/g, ''))]);
  const letters = t.replace(/[^A-Za-z]/g, ''), upper = t.replace(/[^A-Z]/g, '');
  if (kind !== 'social') items.push(['Not in ALL CAPS', letters.length < 20 || upper.length / letters.length < 0.5]);
  return items;
}

// ───────────────────────── CAP 1.2 ─────────────────────────
const xmlEsc = (s) => String(s ?? '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
const capTime = (d) => {
  const o = -d.getTimezoneOffset(), sgn = o >= 0 ? '+' : '-', a = Math.abs(o);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sgn}${p(Math.floor(a / 60))}:${p(a % 60)}`;
};

/** CAP 1.2 alert (IPAWS profile parameters: CMAMtext / CMAMlongtext for WEA, SAME event code). */
export function buildCAP({ sender, senderName, status, eventCode, event, category, sent, expires, msgs, areaDesc, polygon, web, contact }) {
  const id = `PlumeScope-${sent.getTime().toString(36)}`;
  const info = (lang, headline, description, instruction, cmam, cmamLong) => `
  <info>
    <language>${lang}</language>
    <category>${category}</category>
    <event>${xmlEsc(event)}</event>
    <responseType>${eventCode === 'EVI' ? 'Evacuate' : 'Shelter'}</responseType>
    <urgency>Immediate</urgency>
    <severity>Extreme</severity>
    <certainty>Observed</certainty>
    <eventCode><valueName>SAME</valueName><value>${eventCode}</value></eventCode>
    <expires>${capTime(expires)}</expires>
    <senderName>${xmlEsc(senderName)}</senderName>
    <headline>${xmlEsc(headline)}</headline>
    <description>${xmlEsc(description)}</description>
    <instruction>${xmlEsc(instruction)}</instruction>${web ? `\n    <web>${xmlEsc(web)}</web>` : ''}${contact ? `\n    <contact>${xmlEsc(contact)}</contact>` : ''}
    ${cmam ? `<parameter><valueName>CMAMtext</valueName><value>${xmlEsc(cmam)}</value></parameter>` : ''}
    <parameter><valueName>CMAMlongtext</valueName><value>${xmlEsc(cmamLong)}</value></parameter>
    <area>
      <areaDesc>${xmlEsc(areaDesc)}</areaDesc>
      <polygon>${polygon.map(([lon, lat]) => `${lat.toFixed(5)},${lon.toFixed(5)}`).join(' ')}</polygon>
    </area>
  </info>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- DRAFT generated by PlumeScope. Review, then send only through IPAWS-authorised alerting software. -->
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>${id}</identifier>
  <sender>${xmlEsc(sender)}</sender>
  <sent>${capTime(sent)}</sent>
  <status>${status}</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>
  <code>IPAWSv1.0</code>${info('en-US', msgs.headline, msgs.description, msgs.instruction, msgs.wea90, msgs.wea360)}${info('es-US', msgs.headline, msgs.fullEs.split('\n\n')[1] || '', msgs.fullEs.split('\n\n')[3] || '', '', msgs.wea360es)}
</alert>`;
}

/** Convex hull (lon/lat) of points, then pushed outward by `buffer` m; ≤ 100 vertices, closed. */
export function alertPolygon(points, frame, buffer = 200) {
  const P = points.map(([lon, lat]) => frame.toENU(lon, lat));
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  let hull = lo.slice(0, -1).concat(up.slice(0, -1));
  const cx = hull.reduce((a, p) => a + p[0], 0) / hull.length, cy = hull.reduce((a, p) => a + p[1], 0) / hull.length;
  hull = hull.map(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return [x + (x - cx) / d * buffer, y + (y - cy) / d * buffer]; });
  while (hull.length > 99) hull = hull.filter((_, i) => i % 2 === 0);
  const ring = hull.map(([x, y]) => frame.toLngLat(x, y));
  ring.push(ring[0]);
  return ring;
}
