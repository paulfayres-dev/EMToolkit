// Public damage form and staff inbox: wording in English and Spanish, checks
// that mirror the server's limits, the token and link for the public form,
// turning a public report into a Field report, and CSV. No DOM code here so it
// can be tested in Node.

// Limits the server enforces in submit_public_report (migration 0006).
export const LIMITS = { address: 200, describe: 1000, callback: 40, photo: 600000, photoTarget: 550000, waterMax: 240, photoSide: 1280, title: 120, message: 1000, incident: 120, perHourMin: 10, perHourMax: 5000 };

export const DAMAGE_IDS = ['affected', 'minor', 'major', 'destroyed', 'inaccessible', 'unsure'];
export const KIND_IDS = ['home', 'business', 'rental', 'other'];
export const STATUS_IDS = ['new', 'reviewed', 'sent', 'duplicate', 'rejected'];

// Staff wording for the inbox (FEMA levels, short).
export const DAMAGE_STAFF = { affected: 'Affected', minor: 'Minor', major: 'Major', destroyed: 'Destroyed', inaccessible: 'Cannot reach', unsure: 'Not sure' };
export const DAMAGE_COLOR = { affected: '#4cc9f0', minor: '#ffd23f', major: '#ff9f1c', destroyed: '#ff3b5c', inaccessible: '#c77dff', unsure: '#8b9bb0' };
export const KIND_STAFF = { home: 'Home', business: 'Business', rental: 'Rental property', other: 'Other' };
export const STATUS_STAFF = { new: 'New', reviewed: 'Reviewed', sent: 'Sent to Field', duplicate: 'Duplicate', rejected: 'Rejected' };
export const STATUS_COLOR = { new: '#4cc9f0', reviewed: '#2ee6a6', sent: '#7b8cff', duplicate: '#8b9bb0', rejected: '#ff3b5c' };
export const TENURE_STAFF = { own: 'Owns', rent: 'Rents', '': 'Not said' };
export const INSURED_STAFF = { yes: 'Yes', no: 'No', unsure: 'Not sure', '': 'Not said' };

// Everything the public form says, in plain words. Keys must match in both languages.
export const T = {
  en: {
    lang: 'Español', langName: 'English',
    safety: 'If anyone is hurt or in danger, call 911. This form is not watched all day and night.',
    loading: 'Loading the form...',
    closed: 'This form is not taking reports right now. If anyone is hurt or in danger, call 911.',
    noLink: 'This link is missing its code. Use the full link or QR code your county gave you.',
    offline: 'We could not reach the form. Check your internet connection and try again.',
    retry: 'Try again',
    exercise: 'EXERCISE. This form is for a practice drill only. Do not report real damage here.',
    from: 'From',
    intro: 'Tell us about damage to a home or business. This helps teams know where to look. Do not give your name.',
    required: 'Required',
    optional: 'Optional',
    where: 'Where is the damage?',
    address: 'Street address',
    addressHint: 'House number, street, and city. Example: 100 Main St, Springfield',
    useLoc: 'Use my location',
    locWorking: 'Finding your location...',
    locOk: 'Location shared',
    locAbout: 'accurate to about',
    feet: 'feet',
    locRemove: 'Remove location',
    locNo: 'Could not get your location. Type the address instead.',
    locOnlyHere: 'Only use this if you are at the damaged property now.',
    kind: 'What kind of property is it?',
    kinds: { home: 'A home', business: 'A business', rental: 'A home I rent out to others', other: 'Something else' },
    damage: 'How bad is the damage?',
    dmg: {
      affected: ['A little damage. Still safe to live in.', 'Things like missing shingles, a broken window, or a fallen fence. No water in the rooms people live in.'],
      minor: ['Some damage. Needs repairs before it is safe to live in.', 'Things like a leaking roof, broken doors, or a little water inside the rooms people live in. Repairs could be done soon.'],
      major: ['Bad damage. Not safe to live in.', 'Walls, roof, or floors are badly broken, or water inside was deeper than about 1 and a half feet.'],
      destroyed: ['Destroyed. It is gone or cannot be fixed.', 'Only the floor or frame is left, or the building is falling down.'],
      inaccessible: ['I cannot get to it.', 'Roads are closed, water is too high, or it is not safe to go there.'],
      unsure: ['I am not sure.', 'That is OK. A team can look.'],
    },
    tenure: 'Do you own it or rent it?',
    own: 'I own it', rent: 'I rent it',
    primary: 'Is this where you live most of the year?',
    yes: 'Yes', no: 'No', notSure: 'Not sure',
    insured: 'Do you have insurance that may cover this damage?',
    water: 'Did flood water get inside?',
    waterIn: 'How deep was the water inside, in inches?',
    waterHint: '12 inches is 1 foot. Your best guess is fine.',
    describe: 'Tell us what happened',
    describeHint: 'Short is fine. Example: Tree fell on the roof. Water came in the kitchen.',
    left: 'letters left',
    photo: 'Add one photo',
    photoHint: 'A photo of the damage helps. We make it smaller before sending.',
    photoBtn: 'Choose or take a photo',
    photoWorking: 'Getting the photo ready...',
    photoReady: 'Photo ready',
    photoRemove: 'Remove photo',
    photoBad: 'That photo could not be used. Try a different one.',
    callback: 'Phone number for a call back',
    callbackHint: 'Only if you want someone to call you. Staff may not be able to call everyone.',
    privacyH: 'Your privacy',
    privacy: [
      'We collect only what you type here, plus the location and photo if you add them. We do not ask for your name.',
      'Only the county emergency management staff can see your report. The location and photo help teams find the damage.',
      'This form does not sign you up for FEMA help. To apply for FEMA help, go to DisasterAssistance.gov or call FEMA.',
    ],
    fema: 'Go to DisasterAssistance.gov',
    send: 'Send report',
    sending: 'Sending...',
    fix: 'Please fix the items marked in red.',
    errAddress: 'Type the address, or tap Use my location.',
    errAddressLong: 'The address is too long.',
    errDamage: 'Pick how bad the damage is.',
    errWater: 'Water depth must be a number from 0 to 240 inches.',
    errDescribe: 'Please make this shorter.',
    errCallback: 'Use only numbers and these marks: + ( ) - and spaces.',
    errSend: 'Your report was not sent:',
    doneH: 'Thank you. Your report was sent.',
    ref: 'Your report number',
    keep: 'Keep this number. Use it if you talk to county staff about this report.',
    doneEx: 'This was an exercise. Nothing real was reported.',
    another: 'Report another property',
    draftKept: 'We kept what you typed before. It is only on this device.',
    clear: 'Start over',
    clearAsk: 'Clear everything on this form?',
  },
  es: {
    lang: 'English', langName: 'Español',
    safety: 'Si alguien está herido o en peligro, llame al 911. Nadie revisa este formulario todo el día y toda la noche.',
    loading: 'Cargando el formulario...',
    closed: 'Este formulario no está recibiendo reportes ahora. Si alguien está herido o en peligro, llame al 911.',
    noLink: 'A este enlace le falta su código. Use el enlace completo o el código QR que le dio su condado.',
    offline: 'No pudimos abrir el formulario. Revise su conexión a internet e intente otra vez.',
    retry: 'Intentar otra vez',
    exercise: 'SIMULACRO. Este formulario es solo para una práctica. No reporte daños reales aquí.',
    from: 'De',
    intro: 'Cuéntenos sobre daños a una casa o negocio. Esto ayuda a los equipos a saber dónde buscar. No dé su nombre.',
    required: 'Obligatorio',
    optional: 'Opcional',
    where: '¿Dónde están los daños?',
    address: 'Dirección',
    addressHint: 'Número de casa, calle y ciudad. Ejemplo: 100 Main St, Springfield',
    useLoc: 'Usar mi ubicación',
    locWorking: 'Buscando su ubicación...',
    locOk: 'Ubicación compartida',
    locAbout: 'con precisión de unos',
    feet: 'pies',
    locRemove: 'Quitar ubicación',
    locNo: 'No pudimos obtener su ubicación. Escriba la dirección.',
    locOnlyHere: 'Use esto solo si está en la propiedad dañada ahora.',
    kind: '¿Qué tipo de propiedad es?',
    kinds: { home: 'Una casa', business: 'Un negocio', rental: 'Una casa que le rento a otras personas', other: 'Otra cosa' },
    damage: '¿Qué tan graves son los daños?',
    dmg: {
      affected: ['Pocos daños. Todavía se puede vivir ahí.', 'Por ejemplo, faltan tejas, hay una ventana rota o se cayó una cerca. No entró agua a los cuartos donde vive la gente.'],
      minor: ['Algunos daños. Necesita reparaciones antes de que sea seguro vivir ahí.', 'Por ejemplo, el techo gotea, hay puertas rotas o entró un poco de agua a los cuartos donde vive la gente. Se puede reparar pronto.'],
      major: ['Daños graves. No es seguro vivir ahí.', 'Las paredes, el techo o los pisos están muy rotos, o el agua adentro subió más de un pie y medio.'],
      destroyed: ['Destruida. Ya no existe o no se puede arreglar.', 'Solo queda el piso o la estructura, o el edificio se está cayendo.'],
      inaccessible: ['No puedo llegar.', 'Las calles están cerradas, el agua está muy alta o no es seguro ir.'],
      unsure: ['No estoy seguro.', 'Está bien. Un equipo puede revisar.'],
    },
    tenure: '¿Es dueño o renta?',
    own: 'Soy dueño', rent: 'Rento',
    primary: '¿Vive aquí la mayor parte del año?',
    yes: 'Sí', no: 'No', notSure: 'No estoy seguro',
    insured: '¿Tiene seguro que pueda cubrir estos daños?',
    water: '¿Entró agua de inundación?',
    waterIn: '¿Qué tan alta llegó el agua adentro, en pulgadas?',
    waterHint: '12 pulgadas es 1 pie. Un cálculo aproximado está bien.',
    describe: 'Cuéntenos qué pasó',
    describeHint: 'Puede ser corto. Ejemplo: Se cayó un árbol en el techo. Entró agua a la cocina.',
    left: 'letras disponibles',
    photo: 'Agregue una foto',
    photoHint: 'Una foto de los daños ayuda. La hacemos más pequeña antes de enviarla.',
    photoBtn: 'Elegir o tomar una foto',
    photoWorking: 'Preparando la foto...',
    photoReady: 'Foto lista',
    photoRemove: 'Quitar foto',
    photoBad: 'No se pudo usar esa foto. Pruebe con otra.',
    callback: 'Número de teléfono para devolverle la llamada',
    callbackHint: 'Solo si quiere que alguien le llame. Es posible que el personal no pueda llamar a todos.',
    privacyH: 'Su privacidad',
    privacy: [
      'Solo guardamos lo que escribe aquí, y la ubicación y la foto si las agrega. No pedimos su nombre.',
      'Solo el personal de manejo de emergencias del condado puede ver su reporte. La ubicación y la foto ayudan a los equipos a encontrar los daños.',
      'Este formulario no es una solicitud de ayuda de FEMA. Para pedir ayuda de FEMA, visite DisasterAssistance.gov o llame a FEMA.',
    ],
    fema: 'Ir a DisasterAssistance.gov',
    send: 'Enviar reporte',
    sending: 'Enviando...',
    fix: 'Por favor corrija lo que está marcado en rojo.',
    errAddress: 'Escriba la dirección, o toque Usar mi ubicación.',
    errAddressLong: 'La dirección es demasiado larga.',
    errDamage: 'Elija qué tan graves son los daños.',
    errWater: 'La altura del agua debe ser un número de 0 a 240 pulgadas.',
    errDescribe: 'Por favor escriba algo más corto.',
    errCallback: 'Use solo números y estos signos: + ( ) - y espacios.',
    errSend: 'Su reporte no se envió:',
    doneH: 'Gracias. Su reporte fue enviado.',
    ref: 'Su número de reporte',
    keep: 'Guarde este número. Úselo si habla con el personal del condado sobre este reporte.',
    doneEx: 'Esto fue un simulacro. No se reportó nada real.',
    another: 'Reportar otra propiedad',
    draftKept: 'Guardamos lo que escribió antes. Solo está en este aparato.',
    clear: 'Empezar de nuevo',
    clearAsk: '¿Borrar todo en este formulario?',
  },
};
export const t = (lang) => T[lang] || T.en;

/** A fresh, empty answer set for the public form. */
export function blankAnswers() {
  return { address: '', lat: null, lon: null, acc: null, damage: '', kind: 'home', tenure: '', primary: '', insured: '', water: '', waterIn: '', describe: '', callback: '', photo: '', website: '' };
}

/** Check the answers the way the server will. Returns { field: messageKey }; empty when fine. */
export function validate(a) {
  const e = {};
  const addr = String(a.address || '').trim();
  const hasLoc = a.lat != null && a.lon != null && isFinite(a.lat) && isFinite(a.lon);
  if (addr.length > LIMITS.address) e.address = 'errAddressLong';
  else if (addr.length < 5 && !hasLoc) e.address = 'errAddress';
  if (!DAMAGE_IDS.includes(a.damage)) e.damage = 'errDamage';
  if (a.water === 'yes' && String(a.waterIn ?? '').trim() !== '') {
    const w = Number(a.waterIn);
    if (!isFinite(w) || w < 0 || w > LIMITS.waterMax) e.waterIn = 'errWater';
  }
  if (String(a.describe || '').trim().length > LIMITS.describe) e.describe = 'errDescribe';
  const cb = String(a.callback || '').trim();
  if (cb.length > LIMITS.callback || (cb && !/^[0-9+()\-.\s]*$/.test(cb)) || (cb && (cb.match(/\d/g) || []).length < 7)) e.callback = 'errCallback';
  if (a.photo && (a.photo.length > LIMITS.photo || !a.photo.startsWith('data:image/jpeg;base64,'))) e.photo = 'photoBad';
  return e;
}

/** The r object submit_public_report() takes. */
export function payload(a) {
  const hasLoc = a.lat != null && a.lon != null && isFinite(a.lat) && isFinite(a.lon);
  const w = a.water === 'yes' && String(a.waterIn ?? '').trim() !== '' ? Number(a.waterIn) : null;
  return {
    address: String(a.address || '').trim().slice(0, LIMITS.address),
    lat: hasLoc ? +(+a.lat).toFixed(6) : '', lon: hasLoc ? +(+a.lon).toFixed(6) : '',
    located: hasLoc ? 'device' : 'address',
    damage: DAMAGE_IDS.includes(a.damage) ? a.damage : 'unsure',
    kind: KIND_IDS.includes(a.kind) ? a.kind : 'other',
    tenure: ['own', 'rent'].includes(a.tenure) ? a.tenure : '',
    primary: a.primary === 'yes' ? 'true' : a.primary === 'no' ? 'false' : '',
    insured: ['yes', 'no', 'unsure'].includes(a.insured) ? a.insured : '',
    waterIn: w != null && isFinite(w) ? String(w) : '',
    describe: String(a.describe || '').trim().slice(0, LIMITS.describe),
    callback: String(a.callback || '').trim().slice(0, LIMITS.callback),
    photo: a.photo || '',
    website: a.website || '',
  };
}

/** Size to draw a photo at: long edge no more than max, never upscaled. */
export function fitSize(w, h, max = LIMITS.photoSide) {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
/** JPEG qualities to try in order, then smaller sizes, until the data URL fits. */
export const PHOTO_STEPS = [[1280, 0.8], [1280, 0.7], [1280, 0.6], [1280, 0.5], [1024, 0.5], [800, 0.5], [640, 0.45], [480, 0.4]];

// URL-safe alphabet: 64 characters, so a random byte masked to 6 bits picks one without bias.
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** A random token for the public link (24 characters, 144 bits). */
export function makeToken(n = 24, rand = (k) => globalThis.crypto.getRandomValues(new Uint8Array(k))) {
  const b = rand(n);
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHA[b[i] & 63];
  return s;
}
export const tokenOk = (s) => typeof s === 'string' && s.length >= 16 && s.length <= 64 && /^[A-Za-z0-9_-]+$/.test(s);

/** The public form link: same folder as the page you are on, plus report.html?t=TOKEN. */
export function reportLink(href, token) {
  const u = new URL(href);
  u.hash = ''; u.search = '';
  u.pathname = u.pathname.replace(/[^/]*$/, '') + 'report.html';
  u.searchParams.set('t', token);
  return u.toString();
}

/** Field damage level for a public damage answer. Cannot reach and not sure stay unassessed. */
export function fieldDamage(d) { return ['affected', 'minor', 'major', 'destroyed'].includes(d) ? d : ''; }

const yn = (b) => b === true ? 'yes' : b === false ? 'no' : '';

/**
 * A Field report (store collection 'reports') made from a public report row.
 * opts: { incidentId, seq, lat, lon, now, enteredBy }. lat/lon override the row
 * (for an address looked up by staff). The callback number is never copied.
 */
export function toFieldReport(p, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const lat = opts.lat ?? p.lat ?? null, lon = opts.lon ?? p.lon ?? null;
  const has = lat != null && lon != null;
  const water = p.water_in != null && p.water_in !== '' ? Number(p.water_in) : null;
  const facts = [
    `Public damage form, ref ${p.ref}.`,
    `Resident says: ${DAMAGE_STAFF[p.damage] || 'Not sure'}${p.damage === 'inaccessible' ? ' (cannot get to it)' : ''}.`,
    `Property: ${KIND_STAFF[p.kind] || 'Other'}.`,
    water != null ? `Water inside: ${water} in.` : '',
  ].filter(Boolean).join(' ');
  return {
    incidentId: opts.incidentId ?? null,
    seq: opts.seq ?? null,
    type: 'structure',
    lat: has ? +lat : null, lon: has ? +lon : null,
    locMethod: has ? (opts.lat != null ? 'address' : p.located === 'device' ? 'gps' : 'address') : null,
    location: p.address || '',
    magnitude: null, magKind: 'estimated',
    damage: fieldDamage(p.damage),
    injured: 0, trapped: 0, fatalities: 0,
    source: 'public', sourceDetail: `Public form ref ${p.ref}`,
    observedAt: p.created_at || now, receivedAt: p.created_at || now,
    narrative: [p.describe || '', facts].filter(Boolean).join('\n'),
    notes: `Callback on file in Public reports, ref ${p.ref}.`,
    status: 'unverified', needsResponse: false, resolved: false,
    enteredBy: opts.enteredBy || 'Public form',
    exercise: !!p.exercise,
    ia: { tenure: ['own', 'rent'].includes(p.tenure) ? p.tenure : '', primary: p.primary_res === true || p.primary_res === false ? p.primary_res : null, insured: ['yes', 'no', 'unsure'].includes(p.insured) ? p.insured : '', waterIn: water != null && isFinite(water) ? water : null },
    intakeRef: p.ref,
  };
}

/** Field incidents a public report may go to: exercise reports only to exercise incidents, real only to real. */
export function incidentsFor(p, incidents) {
  const want = String(p.incident_name || '').trim().toLowerCase();
  const named = (i) => (want && String(i.name || '').trim().toLowerCase() === want ? 1 : 0);
  return incidents.filter(i => !i.deletedAt && !!i.exercise === !!p.exercise)
    .sort((a, b) => named(b) - named(a) || (a.status === 'closed') - (b.status === 'closed') || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

// Spreadsheet programs run cells that start with these; prefix a quote so they stay text.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const CSV_COLS = ['ref', 'created_at', 'exercise', 'incident_name', 'status', 'damage', 'kind', 'tenure', 'primary_res', 'insured', 'water_in', 'address', 'lat', 'lon', 'located', 'describe', 'review_note', 'field_ref'];
/** Inbox CSV. Never includes the photo. The callback column only with { withCallback: true }. */
export function csv(rows, { withCallback = false } = {}) {
  const cols = withCallback ? [...CSV_COLS, 'callback'] : CSV_COLS;
  const val = (r, c) => c === 'exercise' ? (r.exercise ? 'EXERCISE' : '') : c === 'primary_res' ? yn(r.primary_res) : r[c];
  return [cols.join(','), ...rows.filter(r => !r.deleted_at).map(r => cols.map(c => cell(val(r, c))).join(','))].join('\r\n') + '\r\n';
}

/** Counts for the inbox header. */
export function tally(rows) {
  const o = { total: 0, new: 0, exercise: 0, byDamage: {}, byStatus: {} };
  for (const r of rows) {
    if (r.deleted_at) continue;
    o.total++; if (r.status === 'new') o.new++; if (r.exercise) o.exercise++;
    o.byDamage[r.damage] = (o.byDamage[r.damage] || 0) + 1;
    o.byStatus[r.status] = (o.byStatus[r.status] || 0) + 1;
  }
  return o;
}

/** Inbox filter: status ('' all, 'open' = new or reviewed), damage, and text. */
export function filterRows(rows, { status = '', damage = '', q = '' } = {}) {
  const s = q.trim().toLowerCase();
  return rows.filter(r => !r.deleted_at
    && (!status || (status === 'open' ? ['new', 'reviewed'].includes(r.status) : r.status === status))
    && (!damage || r.damage === damage)
    && (!s || `${r.ref} ${r.address} ${r.describe}`.toLowerCase().includes(s)));
}

/** Settings form values to a public_intake row patch, with the server's limits. Returns { row, error }. */
export function settingsRow(f) {
  const title = String(f.title || '').trim(), message = String(f.message || '').trim(), incident = String(f.incident_name || '').trim();
  const per = Math.round(Number(f.per_hour));
  if (!title) return { error: 'Give the form a title.' };
  if (title.length > LIMITS.title) return { error: `Keep the title under ${LIMITS.title} characters.` };
  if (message.length > LIMITS.message) return { error: `Keep the message under ${LIMITS.message} characters.` };
  if (incident.length > LIMITS.incident) return { error: `Keep the incident name under ${LIMITS.incident} characters.` };
  if (!isFinite(per) || per < LIMITS.perHourMin || per > LIMITS.perHourMax) return { error: `Reports per hour must be from ${LIMITS.perHourMin} to ${LIMITS.perHourMax}.` };
  let closes = null;
  if (f.closes_at) { const t = Date.parse(f.closes_at); if (!isFinite(t)) return { error: 'The closing time is not a date.' }; closes = new Date(t).toISOString(); }
  return { row: { open: !!f.open, title, message, incident_name: incident, exercise: !!f.exercise, closes_at: closes, per_hour: per } };
}
