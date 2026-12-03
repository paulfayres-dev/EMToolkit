// Public warning drafts for a protective action area, any hazard. The
// structure follows the same warning research as the hazmat composer
// (warning.js): source, hazard and why it matters, location, protective
// action and how, time. Spanish drafts use the same order.
import { hazardWords } from './warning.js';

const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
/** Plain hazard words by incident type (or the hazmat model's words). */
export function hazardFor(inc, area) {
  const d = area?.detail || {};
  if (area?.source === 'hazmat' && d.hazard) return hazardWords(d.hazard, d.chem, d.gas !== false);
  const t = inc?.type || '';
  if (/hazmat/i.test(t)) return { short: 'hazardous materials release', long: 'a hazardous materials release', effect: 'Breathing the air near it can cause serious injury.',
    es_short: 'fuga de materiales peligrosos', es_long: 'una fuga de materiales peligrosos', es_effect: 'Respirar el aire cerca puede causar lesiones graves.' };
  if (/wildland|fire/i.test(t)) return { short: 'wildfire', long: 'a wildfire', effect: 'Fire and smoke are moving toward homes. Leave before roads are blocked.',
    es_short: 'incendio forestal', es_long: 'un incendio forestal', es_effect: 'El fuego y el humo avanzan hacia las casas. Salga antes de que se bloqueen los caminos.' };
  if (/flood|hurricane|tropical/i.test(t)) return { short: /flood/i.test(t) ? 'flooding' : 'hurricane flooding', long: /flood/i.test(t) ? 'flooding' : 'flooding and high winds from the hurricane', effect: 'Water over roads can sweep a vehicle away. Do not drive through flooded roads.',
    es_short: 'inundación', es_long: 'inundaciones', es_effect: 'El agua sobre los caminos puede arrastrar un vehículo. No maneje por caminos inundados.' };
  if (/tornado|severe|earthquake/i.test(t)) return { short: `${/earthquake/i.test(t) ? 'earthquake' : 'storm'} damage`, long: `${/earthquake/i.test(t) ? 'earthquake' : 'severe storm'} damage`, effect: 'Downed power lines, gas leaks and damaged buildings are dangerous. Stay away from them.',
    es_short: 'daños por la tormenta', es_long: `daños por ${/earthquake/i.test(t) ? 'el terremoto' : 'la tormenta'}`, es_effect: 'Los cables caídos, las fugas de gas y los edificios dañados son peligrosos. Aléjese de ellos.' };
  if (/winter/i.test(t)) return { short: 'winter storm', long: 'a winter storm with ice on roads and power outages', effect: 'Cold and icy roads can kill.',
    es_short: 'tormenta invernal', es_long: 'una tormenta invernal con hielo en los caminos y cortes de luz', es_effect: 'El frío y los caminos con hielo pueden ser mortales.' };
  return { short: 'emergency', long: 'an emergency', effect: 'It can be dangerous.', es_short: 'emergencia', es_long: 'una emergencia', es_effect: 'Puede ser peligroso.' };
}
function fit(limit, parts) {
  const p = parts.filter(Boolean).map(s => s.trim());
  let out = p.join(' ');
  while (out.length > limit && p.length > 2) { const i = p.findIndex(s => /^Info:/.test(s)); p.splice(i >= 0 ? i : p.length - 1, 1); out = p.join(' '); }
  return out.length > limit ? `${out.slice(0, limit - 1)}…` : out;
}
/**
 * x: { agency, agencyShort, url, phone, action ('evacuate'|'shelter'|'warn'), hazard (hazardFor),
 *      place, placeShort, via [road names], shelters [{name, addr, afn, pets}], untilEn, untilEs, issuedEn, nextEn, airborne }
 */
export function areaMessages(x) {
  const H = x.hazard, A = x.action, shel = (x.shelters || []).slice(0, 2), via = (x.via || []).slice(0, 2);
  const s = {
    evacuate: { en: 'Leave the area now.', es: 'Salga del área ahora.', en90: 'Leave area now', title: 'Evacuation order', titleEs: 'Orden de evacuación', soc: 'EVACUATE' },
    shelter: { en: x.airborne ? 'Go indoors now.' : 'Stay inside now.', es: x.airborne ? 'Entre a un edificio ahora.' : 'Quédese adentro ahora.', en90: x.airborne ? 'Go indoors now' : 'Stay inside now', title: 'Shelter-in-place order', titleEs: 'Orden de refugiarse en el lugar', soc: 'SHELTER IN PLACE' },
    warn: { en: 'Be ready to leave.', es: 'Esté listo para salir.', en90: 'Be ready to leave', title: 'Evacuation advisory', titleEs: 'Aviso de evacuación', soc: 'BE READY TO LEAVE' },
  }[A] || {};
  const howEn = A === 'evacuate' ? [via.length ? `Use ${via.join(' or ')}.` : '', shel.length ? `Shelter open at ${shel.map(h => h.name + (h.addr ? `, ${h.addr}` : '')).join('; ')}.` : ''].filter(Boolean).join(' ')
    : A === 'shelter' ? (x.airborne ? 'Close windows and doors. Turn off air conditioning and fans.' : 'Stay off the roads.')
    : 'Pack medicines, papers, phone chargers and pets. Leave now if you need extra time.';
  const howEs = A === 'evacuate' ? [via.length ? `Use ${via.join(' o ')}.` : '', shel.length ? `Refugio abierto: ${shel.map(h => h.name + (h.addr ? `, ${h.addr}` : '')).join('; ')}.` : ''].filter(Boolean).join(' ')
    : A === 'shelter' ? (x.airborne ? 'Cierre puertas y ventanas. Apague el aire acondicionado y los ventiladores.' : 'No salga a los caminos.')
    : 'Prepare medicinas, documentos, cargadores y mascotas. Salga ya si necesita más tiempo.';
  const until = x.untilEn ? `Until ${x.untilEn}.` : '', untilEs = x.untilEs ? `Vigente hasta las ${x.untilEs}.` : '';
  const info = x.url ? `Info: ${x.url}` : '';
  const wea360 = fit(360, [`${x.agency}: ${s.en}`, howEn, `${cap(H.long)} near ${x.place}.`, until, info]);
  const wea360es = fit(360, [`${x.agency}: ${s.es}`, howEs, `${cap(H.es_long)} cerca de ${x.place}.`, untilEs, info]);
  const cands = [`${x.agencyShort}: ${cap(H.short)} near ${x.placeShort}. ${s.en90}.${x.untilShort ? ` Until ${x.untilShort}.` : ''}`, `${x.agencyShort}: ${cap(H.short)} near ${x.placeShort}. ${s.en90}.`, `${x.agencyShort}: ${cap(H.short)}. ${s.en90}.`];
  const wea90 = cands.find(c => c.length <= 90) || cands[cands.length - 1].slice(0, 90);
  const where = `in ${x.place}`;
  const headline = `${cap(H.short)}: ${s.title.toLowerCase()} for ${x.placeShort}`;
  const description = `${cap(H.long)} near ${x.place}. ${H.effect}`;
  const instruction = `${s.en} ${howEn} Check on neighbors who may need help. Call 911 only for emergencies. ${until}`.replace(/\s+/g, ' ').trim();
  const full = [
    `${x.agency}: ${s.title}${x.issuedEn ? `, issued ${x.issuedEn}` : ''}.`,
    `What is happening: ${H.long} near ${x.place}. ${H.effect}`,
    `Who must act: everyone ${where}.`,
    `What to do now: ${s.en} ${howEn}`.trim(),
    A !== 'shelter' && x.shelters?.length ? `Shelters: ${x.shelters.map(h => h.name + (h.addr ? ` (${h.addr})` : '') + (h.afn ? ', accessible' : '') + (h.pets ? ', pets welcome' : '')).join('; ')}.` : '',
    `If you or someone you care for needs help to ${A === 'shelter' ? 'stay safe' : 'leave'}, call ${x.phone || '911'}. Check on neighbors.`,
    `How long: ${x.untilEn ? `until ${x.untilEn}, or until officials say it is safe` : 'until officials say it is safe'}. Do not go to the area. Call 911 only for emergencies.`,
    `More information: ${[x.url, x.phone].filter(Boolean).join(' · ') || 'local radio and TV'}.${x.nextEn ? ` Next update by ${x.nextEn}.` : ''}`,
  ].filter(Boolean).join('\n\n');
  const fullEs = [
    `${x.agency}: ${s.titleEs}.`,
    `Qué pasa: ${H.es_long} cerca de ${x.place}. ${H.es_effect}`,
    `Quién debe actuar: todas las personas en ${x.place}.`,
    `Qué hacer ahora: ${s.es} ${howEs}`.trim(),
    `Hasta cuándo: ${x.untilEs ? `hasta las ${x.untilEs}, o hasta que las autoridades digan que es seguro` : 'hasta que las autoridades digan que es seguro'}. No vaya al área. Llame al 911 solo para emergencias.`,
    `Más información: ${[x.url, x.phone].filter(Boolean).join(' · ') || 'radio y televisión locales'}.`,
  ].join('\n\n');
  const social = fit(280, [`${x.agencyShort}: ${s.soc}: ${H.short} near ${x.placeShort}.`, howEn, until, x.url || '']);
  return { wea90, wea360, wea360es, full, fullEs, social, headline, description, instruction, where };
}
