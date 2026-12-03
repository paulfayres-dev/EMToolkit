// Standard container library for the Tank source.
// Dimensions are NOMINAL interior values chosen to reproduce typical water capacities; real
// units vary by builder and year. Use "Custom dimensions" when the actual spec plate is known.
// Silhouette groups and ERG-style notes follow the ERG 2024 rail-car / road-trailer identification
// charts. contents: 'liquid' | 'liquefied' | 'gas' | 'cryo' | 'auto'.

const GAL = 0.003785411784;

export const BREACHES = [
  { key: 'fitting', label: 'Valve / fitting failure (≈ 1 in, 25 mm)', d: 0.025 },
  { key: 'small', label: 'Puncture (≈ 2 in, 50 mm)', d: 0.05 },
  { key: 'large', label: 'Large breach (≈ 4 in, 100 mm)', d: 0.10 },
  { key: 'major', label: 'Major tear (≈ 8 in, 200 mm)', d: 0.20 },
  { key: 'custom', label: 'Custom hole size…', d: null },
];

// d: diameter (m), L: length (horizontal) or height (vertical) (m)
export const CONTAINERS = [
  // ── Rail ──
  { id: 'rail-pressure', group: 'Rail tank cars', name: 'Pressure tank car — 33,000 gal (DOT-105/112/114)', shape: 'horizontal', d: 3.0, L: 17.7, contents: 'liquefied', fill: 85, breach: 'small', loc: 'bottom', erg: 117, pMax: '> 40 psi',
    note: 'LPG, anhydrous ammonia, butane, VCM. Protective housing on top; no bottom fittings, so a fitting failure releases from the vapour space.' },
  { id: 'rail-chlorine', group: 'Rail tank cars', name: 'Chlorine tank car — 90 ton (DOT-105)', shape: 'horizontal', d: 2.6, L: 12.4, contents: 'liquefied', fill: 79, breach: 'small', loc: 'bottom', erg: 117,
    note: '≈ 17,400 gal water capacity, 90 short tons Cl₂.' },
  { id: 'rail-general', group: 'Rail tank cars', name: 'General-service tank car — 30,000 gal (DOT-111/117)', shape: 'horizontal', d: 3.0, L: 16.1, contents: 'liquid', fill: 95, breach: 'large', loc: 'bottom', erg: 131, pMax: '< 25 psi',
    note: 'Crude oil, ethanol, acids, caustic, solvents. Bottom outlet valve; fittings visible on top.' },
  { id: 'rail-cryo', group: 'Rail tank cars', name: 'Cryogenic tank car — 34,500 gal (DOT-113)', shape: 'horizontal', d: 2.9, L: 19.8, contents: 'liquefied', fill: 90, breach: 'small', loc: 'bottom', erg: 115, pMax: '10–75 psi', cryo: true,
    note: 'LNG, liquid ethylene, argon, nitrogen, oxygen. Vacuum-insulated tank within a tank; fittings in ground-level cabinets.' },

  // ── Highway ──
  { id: 'mc331', group: 'Highway cargo tanks', name: 'MC-331 pressure trailer — 11,500 gal', shape: 'horizontal', d: 2.4, L: 9.6, contents: 'liquefied', fill: 85, breach: 'small', loc: 'bottom', erg: 117, pMax: '100–500 psi',
    note: 'LPG, anhydrous ammonia. Rounded heads, uninsulated.' },
  { id: 'mc331-bobtail', group: 'Highway cargo tanks', name: 'MC-331 bobtail — 3,000 gal', shape: 'horizontal', d: 1.6, L: 5.65, contents: 'liquefied', fill: 85, breach: 'fitting', loc: 'bottom', erg: 117,
    note: 'Propane delivery truck.' },
  { id: 'mc338', group: 'Highway cargo tanks', name: 'MC-338 cryogenic trailer — 10,000 gal', shape: 'horizontal', d: 2.3, L: 9.1, contents: 'liquefied', fill: 90, breach: 'fitting', loc: 'bottom', erg: 117, pMax: '25–500 psi', cryo: true,
    note: 'Refrigerated liquefied gases ("giant thermos bottle"); fittings in a rear cabinet.' },
  { id: 'dot406', group: 'Highway cargo tanks', name: 'DOT-406 / MC-306 fuel tanker — 9,000 gal', shape: 'horizontal', d: 2.1, L: 9.85, contents: 'liquid', fill: 95, breach: 'large', loc: 'bottom', erg: 131, pMax: '3–5 psi',
    note: 'Gasoline, diesel, ethanol. Elliptical cross-section, usually 3–5 compartments — a single-compartment breach is typically 1,500–3,000 gal (set Fill % accordingly).' },
  { id: 'dot407', group: 'Highway cargo tanks', name: 'DOT-407 / MC-307 chemical tanker — 6,500 gal', shape: 'horizontal', d: 1.9, L: 8.7, contents: 'liquid', fill: 95, breach: 'small', loc: 'bottom', erg: 137, pMax: '≥ 25 psi',
    note: 'Toxic, corrosive and flammable liquids. Circular cross-section, may have external ring stiffeners.' },
  { id: 'dot412', group: 'Highway cargo tanks', name: 'DOT-412 / MC-312 corrosive tanker — 5,000 gal', shape: 'horizontal', d: 1.7, L: 8.3, contents: 'liquid', fill: 95, breach: 'small', loc: 'bottom', erg: 137, pMax: '≥ 15 psi',
    note: 'Usually acids and caustics. Small diameter, external ring stiffeners.' },
  { id: 'tube-trailer', group: 'Highway cargo tanks', name: 'Tube trailer — single tube (≈ 2,400 psi)', shape: 'horizontal', d: 0.56, L: 11.6, contents: 'gas', pressure: 16.5e6, breach: 'fitting', loc: 'top', erg: 117,
    note: 'Compressed gases (hydrogen, helium, air, nitrogen, oxygen). Typically 9–12 tubes on a common rear manifold; one tube is modelled — multiply for a manifold failure.' },
  { id: 'vacuum', group: 'Highway cargo tanks', name: 'Vacuum tanker — 4,200 gal', shape: 'horizontal', d: 1.8, L: 6.25, contents: 'liquid', fill: 90, breach: 'large', loc: 'bottom', erg: 137,
    note: 'Spill clean-up, crude oil, produced water. Large hinged rear door.' },

  // ── Intermodal / maritime ──
  { id: 'iso-t11', group: 'Intermodal & marine (IMDG)', name: 'ISO tank container, liquids — 20 ft, 24,000 L (IMO 1 / T11–T14)', shape: 'horizontal', d: 2.3, L: 5.8, contents: 'liquid', fill: 90, breach: 'small', loc: 'bottom', erg: 137,
    note: 'IMDG portable tank for liquids. Working pressure typically 4 bar (≈ 60 psi).' },
  { id: 'iso-t50', group: 'Intermodal & marine (IMDG)', name: 'ISO tank container, liquefied gas — 20 ft (IMO 5 / T50)', shape: 'horizontal', d: 2.3, L: 5.9, contents: 'liquefied', fill: 85, breach: 'fitting', loc: 'bottom', erg: 117, pMax: '20–500 psi',
    note: 'LPG, ammonia, refrigerant gases.' },
  { id: 'iso-t75', group: 'Intermodal & marine (IMDG)', name: 'ISO tank container, cryogenic — 20 ft (IMO 7 / T75)', shape: 'horizontal', d: 2.1, L: 5.8, contents: 'liquefied', fill: 90, breach: 'fitting', loc: 'bottom', erg: 117, cryo: true,
    note: 'LNG, liquid nitrogen, argon, CO₂.' },
  { id: 'ibc', group: 'Intermodal & marine (IMDG)', name: 'IBC tote — 1,000 L (275 gal)', shape: 'vertical', d: 1.13, L: 1.0, contents: 'liquid', fill: 95, breach: 'small', loc: 'bottom', erg: 111,
    note: 'Composite IBC (31HA1). Carried in box cars, vans and freight containers.' },
  { id: 'drum', group: 'Intermodal & marine (IMDG)', name: 'Steel drum — 55 gal (208 L)', shape: 'vertical', d: 0.57, L: 0.82, contents: 'liquid', fill: 95, breach: 'fitting', loc: 'bottom', erg: 111,
    note: '1A1/1A2 drum. Bung failure or forklift puncture.' },

  // ── Toxic-gas ton containers & cylinders ──
  { id: 'ton-container', group: 'Ton containers & chlorine cylinders', name: 'Ton container — 1 ton chlorine / SO₂ / NH₃', shape: 'horizontal', d: 0.74, L: 2.03, contents: 'liquefied', fill: 66, breach: 'fitting', loc: 'bottom', erg: 124,
    note: 'Lying horizontally; the lower valve draws liquid, the upper valve draws gas.' },
  { id: 'cl-150', group: 'Ton containers & chlorine cylinders', name: '150 lb chlorine cylinder', shape: 'vertical', d: 0.24, L: 1.40, contents: 'liquefied', fill: 75, breach: 'fitting', loc: 'top', erg: 124,
    note: 'Valve at the top: an upright cylinder releases gas; a cylinder on its side can release liquid (choose "Bottom").' },

  // ── Cylinders (built below from the cylinder dimension tables) ──

  // ── Fixed storage ──
  { id: 'nurse', group: 'Fixed & farm storage', name: 'NH₃ nurse tank / propane tank — 1,000 gal', shape: 'horizontal', d: 1.0, L: 4.83, contents: 'liquefied', fill: 85, breach: 'fitting', loc: 'bottom', erg: 125,
    note: 'Agricultural anhydrous ammonia nurse tank or residential/commercial propane tank.' },
  { id: 'bullet', group: 'Fixed & farm storage', name: 'LPG bullet — 30,000 gal', shape: 'horizontal', d: 3.0, L: 16.1, contents: 'liquefied', fill: 85, breach: 'small', loc: 'bottom', erg: 115 },
  { id: 'sphere', group: 'Fixed & farm storage', name: 'Pressure sphere — 12 m (≈ 900 m³)', shape: 'sphere', d: 12, L: 12, contents: 'liquefied', fill: 80, breach: 'large', loc: 'bottom', erg: 115 },
  { id: 'ast-10k', group: 'Fixed & farm storage', name: 'Atmospheric storage tank — 10,000 bbl', shape: 'vertical', d: 15.2, L: 8.8, contents: 'liquid', fill: 90, breach: 'large', loc: 'bottom', erg: 128,
    note: 'Cone- or floating-roof tank. Give the dike area under "Max pool area".' },
];

// Cylinder dimensions: Nippon Sanso "Common Industrial / Medical Cylinder Dimensions" (all values
// approximate). Diameter from the table; interior length back-calculated from the water capacity.
const IN = 0.0254, PSI = 6894.757;
function cyl(id, group, name, dIn, hIn, wcL, contents, extra = {}) {
  const d = dIn * IN * 0.92; // interior ≈ 92 % of OD for steel/aluminium HP cylinders
  const L = (wcL / 1000) / (Math.PI * (d / 2) ** 2);
  return { id, group, name: `${name} — ${dIn}″ × ${hIn}″, ${wcL} L water`, shape: 'vertical', d, L, wcL, contents, breach: 'fitting', loc: 'top', ...extra };
}
const HP = 'Cylinders — industrial high-pressure', MED = 'Cylinders — medical', LPGC = 'Cylinders — propane', AC = 'Cylinders — acetylene';
const hp = (p) => ({ pressure: p * PSI, erg: 121, note: `Compressed gas at ≈ ${p.toLocaleString()} psi (adjust "Gas pressure" to the service pressure stamped on the shoulder).` });
CONTAINERS.push(
  cyl('cyl-20', HP, 'Size 20', 5, 14, 3.5, 'gas', hp(2015)),
  cyl('cyl-40', HP, 'Size 40', 7, 17, 7.8, 'gas', hp(2015)),
  cyl('cyl-60', HP, 'Size 60', 7, 23, 10.3, 'gas', hp(2015)),
  cyl('cyl-80', HP, 'Size 80', 7, 32, 15.4, 'gas', hp(2015)),
  cyl('cyl-125', HP, 'Size 125', 7, 43, 21.6, 'gas', hp(2200)),
  cyl('cyl-150', HP, 'Size 150', 7, 47, 23.4, 'gas', hp(2200)),
  cyl('cyl-200', HP, 'Size 200', 9, 51, 43.2, 'gas', hp(2200)),
  cyl('cyl-300', HP, 'Size 300', 9, 55, 49, 'gas', hp(2400)),
  cyl('cyl-med-d', MED, 'D cylinder', 4.38, 16.7, 2.9, 'gas', hp(2015)),
  cyl('cyl-med-e', MED, 'E cylinder', 4.38, 25.4, 4.6, 'gas', hp(2015)),
  cyl('cyl-med-m', MED, 'M cylinder', 7.125, 43, 21.6, 'gas', hp(2200)),
  cyl('cyl-med-g', MED, 'G cylinder', 9, 51, 43.2, 'gas', { ...hp(2200), note: 'Often CO₂ or N₂O (liquefied — set Contents to "Liquefied gas" for those).' }),
  cyl('cyl-med-h', MED, 'H cylinder', 9, 51, 43.2, 'gas', hp(2200)),
  cyl('cyl-med-t', MED, 'T cylinder', 9, 55, 49, 'gas', hp(2400)),
  cyl('cyl-lpg20', LPGC, 'Propane 20 lb', 12, 19, 21.6, 'liquefied', { fill: 80, erg: 115 }),
  cyl('cyl-lpg33', LPGC, 'Propane 33 lb (forklift)', 12, 27, 36.3, 'liquefied', { fill: 80, erg: 115, note: 'Forklift cylinders are often used horizontally with a liquid-withdrawal valve: choose "Bottom" for a liquid release.' }),
  cyl('cyl-lpg60', LPGC, 'Propane 60 lb', 12, 44, 64.8, 'liquefied', { fill: 80, erg: 115 }),
  cyl('cyl-lpg100', LPGC, 'Propane 100 lb', 15, 49, 108.4, 'liquefied', { fill: 80, erg: 115 }),
);
// Acetylene is dissolved in acetone in a porous mass at ≈ 250 psi. To hold the rated contents in the
// real water volume, the model uses an equivalent free-gas pressure (≈ 2,000–2,400 psi). That makes the
// valve release faster than reality (desorption-limited), i.e. conservative.
const ACET = [['MC', 4, 13, 2.0, 10], ['B', 6, 20, 7.6, 40], ['AC75', 7, 26, 14.0, 75], ['SM', 8, 34, 25.0, 140], ['MED', 10, 38, 42.7, 250], ['LG310', 12, 41, 53.3, 340], ['LG390', 12, 46, 68.0, 397], ['LG420', 12, 49, 71.7, 420]];
for (const [sz, dIn, hIn, wcL, cf] of ACET) {
  const pEq = cf * 0.0283168 * 101325 / (wcL / 1000);
  CONTAINERS.push(cyl('acet-' + sz.toLowerCase(), AC, `Acetylene ${sz} (${cf} cf)`, dIn, hIn, wcL, 'gas', { pressure: pEq, erg: 116,
    note: 'Dissolved acetylene (≈ 250 psi in acetone). Modelled as free gas at an equivalent pressure that holds the rated contents, so the release rate is conservative (real releases are desorption-limited).' }));
}

export function containerById(id) { return CONTAINERS.find(c => c.id === id); }
export function waterCapacity(c) {
  const r = c.d / 2;
  return c.shape === 'sphere' ? 4 / 3 * Math.PI * r ** 3 : Math.PI * r * r * c.L;
}
export const M3_PER_GAL = GAL;
