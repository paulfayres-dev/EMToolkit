// PubChem PUG-REST / PUG-View lookup for chemicals outside the curated library.
// Returns parsed numbers where the text is unambiguous, plus the raw strings so the
// user can check every value before relying on it.
const BASE = 'https://pubchem.ncbi.nlm.nih.gov/rest';

async function j(url) { const r = await fetch(url); if (!r.ok) throw new Error(`PubChem HTTP ${r.status}`); return r.json(); }

function strings(section, acc = []) {
  if (!section) return acc;
  for (const inf of section.Information || []) {
    const v = inf.Value || {};
    if (v.StringWithMarkup) for (const s of v.StringWithMarkup) acc.push(s.String);
    if (v.Number) acc.push(`${v.Number.join(' ')} ${v.Unit || ''}`.trim());
  }
  for (const s of section.Section || []) strings(s, acc);
  return acc;
}

async function heading(cid, h) {
  try {
    const d = await j(`${BASE}/pug_view/data/compound/${cid}/JSON?heading=${encodeURIComponent(h)}`);
    return strings({ Section: d.Record?.Section || [] });
  } catch { return []; }
}

function firstTempC(list) {
  for (const s of list) {
    let m = s.match(/(-?\d+(?:\.\d+)?)\s*°?\s*C\b/);
    if (m) return +m[1];
    m = s.match(/(-?\d+(?:\.\d+)?)\s*°?\s*F\b/);
    if (m) return (+m[1] - 32) * 5 / 9;
  }
  return null;
}
function firstPercent(list, re) {
  for (const s of list) { if (re && !re.test(s)) continue; const m = s.match(/(\d+(?:\.\d+)?)\s*%/); if (m) return +m[1]; }
  return null;
}

export async function pubchemLookup(query) {
  const q = encodeURIComponent(query.trim());
  const cids = await j(`${BASE}/pug/compound/name/${q}/cids/JSON`);
  const cid = cids.IdentifierList.CID[0];
  const props = await j(`${BASE}/pug/compound/cid/${cid}/property/MolecularWeight,MolecularFormula,IUPACName,Title/JSON`);
  const p = props.PropertyTable.Properties[0];
  const [bp, fl, lel, uel, un, dot, cas, aegl, density] = await Promise.all([
    heading(cid, 'Boiling Point'), heading(cid, 'Flammable Limits'), heading(cid, 'Lower Explosive Limit (LEL)'),
    heading(cid, 'Upper Explosive Limit (UEL)'), heading(cid, 'UN Number'), heading(cid, 'DOT Emergency Guidelines'),
    heading(cid, 'CAS'), heading(cid, 'Acute Exposure Guideline Levels (AEGLs)'), heading(cid, 'Density'),
  ]);
  const unNum = (un.join(' ').match(/\b(?:UN|NA)\s?(\d{4})\b/) || [])[1] || '';
  const erg = (dot.join(' ').match(/GUIDE\s+(\d{3}P?)/i) || [])[1] || '';
  const casNo = (cas.join(' ').match(/\b\d{2,7}-\d{2}-\d\b/) || [])[0] || '';
  return {
    cid, name: p.Title || p.IUPACName, formula: p.MolecularFormula, mw: +p.MolecularWeight, cas: casNo,
    tb: firstTempC(bp), lel: firstPercent(lel) ?? firstPercent(fl, /lower|LEL|LFL/i), uel: firstPercent(uel) ?? firstPercent(fl, /upper|UEL|UFL/i),
    un: unNum, erg,
    raw: { boilingPoint: bp.slice(0, 4), flammableLimits: [...lel, ...uel, ...fl].slice(0, 4), aegl: aegl.slice(0, 8), density: density.slice(0, 3), dot: dot.slice(0, 2) },
    url: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
  };
}
