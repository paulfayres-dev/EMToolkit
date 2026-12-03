// Curated starter library.
// Units in this file: tb °C, hvap kJ/kg (at tb), cpl J/(kg·K), rhol kg/m³ (near tb or 20 °C),
// hc MJ/kg (lower heat of combustion), lel/uel vol %, aegl = [AEGL-1, -2, -3] 60-min ppm
// (null = not recommended / not established), idlh ppm, rmp = EPA RMP toxic endpoint mg/L
// (40 CFR 68 App. A), burnRate kg/(m²·s) & kBeta m⁻¹ (Babrauskas),
// antoine = [A, B, C] for log10(P/mmHg) = A − B/(C + T/°C), valid roughly 0–100 °C.
//
// PROVENANCE: values were compiled from standard references (EPA AEGL tables, NIOSH NPG,
// 40 CFR 68, CRC/Perry's/Yaws thermophysical data, Babrauskas pool-burning data, UN Model
// Regulations / ERG 2024). They are a convenience starting point, NOT a substitute for the
// primary sources. Confirm every value used in a report against the current source
// (the Reference panel links to each). Entries marked verify:true carry lower confidence.

const RAW = [
  { id: 'chlorine', name: 'Chlorine', syn: ['Cl2'], cas: '7782-50-5', un: '1017', erg: '124', tih: true,
    dot: { cls: '2.3', sub: '5.1, 8' }, imdg: { cls: '2.3', sub: '5.1, 8', ems: 'F-C, S-U', mp: null },
    mw: 70.906, tb: -34.04, hvap: 288, cpl: 926, rhol: 1563, gamma: 1.34, hc: null, lel: null, uel: null,
    aegl: [0.5, 2.0, 20], idlh: 10, rmp: 0.0087, npg: '0115', state: 'gas' },
  { id: 'ammonia', name: 'Ammonia, anhydrous', syn: ['NH3', 'anhydrous ammonia'], cas: '7664-41-7', un: '1005', erg: '125', tih: true,
    dot: { cls: '2.2', sub: 'inhalation hazard (domestic); 2.3 (8) international', note: '49 CFR 172.101 lists 2.2 for domestic transport; international (IMDG/ICAO) class is 2.3' },
    imdg: { cls: '2.3', sub: '8', ems: 'F-C, S-U', mp: false },
    mw: 17.031, tb: -33.34, hvap: 1371, cpl: 4440, rhol: 682, gamma: 1.31, hc: 18.6, lel: 15, uel: 28,
    aegl: [30, 160, 1100], idlh: 300, rmp: 0.14, npg: '0028', state: 'gas' },
  { id: 'h2s', name: 'Hydrogen sulfide', syn: ['H2S', 'sour gas'], cas: '7783-06-4', un: '1053', erg: '117', tih: true,
    dot: { cls: '2.3', sub: '2.1' }, imdg: { cls: '2.3', sub: '2.1', ems: 'F-D, S-U', mp: null },
    mw: 34.08, tb: -60.3, hvap: 548, cpl: 2020, rhol: 950, gamma: 1.32, hc: 15.2, lel: 4.0, uel: 44,
    aegl: [0.51, 27, 50], idlh: 100, rmp: 0.042, npg: '0337', state: 'gas' },
  { id: 'hcl', name: 'Hydrogen chloride, anhydrous', syn: ['HCl', 'hydrochloric acid gas'], cas: '7647-01-0', un: '1050', erg: '125', tih: true,
    dot: { cls: '2.3', sub: '8' }, imdg: { cls: '2.3', sub: '8', ems: 'F-C, S-U', mp: false },
    mw: 36.46, tb: -85.05, hvap: 443, cpl: 1600, rhol: 1190, gamma: 1.41, hc: null, lel: null, uel: null,
    aegl: [1.8, 22, 100], idlh: 50, rmp: 0.030, npg: '0332', state: 'gas' },
  { id: 'hf', name: 'Hydrogen fluoride, anhydrous', syn: ['HF', 'AHF'], cas: '7664-39-3', un: '1052', erg: '125', tih: true,
    dot: { cls: '8', sub: '6.1', pg: 'I' }, imdg: { cls: '8', sub: '6.1', pg: 'I', ems: null, mp: false },
    mw: 20.006, tb: 19.5, hvap: 373, cpl: 2550, rhol: 990, gamma: 1.40, hc: null, lel: null, uel: null,
    aegl: [1.0, 24, 44], idlh: 30, rmp: 0.016, npg: '0334', state: 'liquid', verify: true,
    note: 'HF vapour associates (oligomerises) strongly; ideal-gas density and Clausius–Clapeyron estimates are approximate. Releases often form dense aerosol.' },
  { id: 'so2', name: 'Sulfur dioxide', syn: ['SO2'], cas: '7446-09-5', un: '1079', erg: '125', tih: true,
    dot: { cls: '2.3', sub: '8' }, imdg: { cls: '2.3', sub: '8', ems: 'F-C, S-U', mp: false },
    mw: 64.066, tb: -10.05, hvap: 389, cpl: 1360, rhol: 1460, gamma: 1.29, hc: null, lel: null, uel: null,
    aegl: [0.20, 0.75, 27], idlh: 100, rmp: 0.0078, npg: '0575', state: 'gas', verify: true },
  { id: 'phosgene', name: 'Phosgene', syn: ['COCl2', 'carbonyl chloride'], cas: '75-44-5', un: '1076', erg: '125', tih: true,
    dot: { cls: '2.3', sub: '8' }, imdg: { cls: '2.3', sub: '8', ems: 'F-C, S-U', mp: false },
    mw: 98.92, tb: 8.3, hvap: 247, cpl: 1020, rhol: 1432, gamma: 1.17, hc: null, lel: null, uel: null,
    aegl: [null, 0.30, 0.75], idlh: 2, rmp: 0.00081, npg: '0504', state: 'gas' },
  { id: 'co', name: 'Carbon monoxide', syn: ['CO'], cas: '630-08-0', un: '1016', erg: '119', tih: true,
    dot: { cls: '2.3', sub: '2.1' }, imdg: { cls: '2.3', sub: '2.1', ems: 'F-D, S-U', mp: false },
    mw: 28.01, tb: -191.5, hvap: 216, cpl: 2150, rhol: 789, gamma: 1.40, hc: 10.1, lel: 12.5, uel: 74,
    aegl: [null, 83, 330], idlh: 1200, rmp: null, npg: '0105', state: 'gas' },
  { id: 'hcn', name: 'Hydrogen cyanide, stabilized', syn: ['HCN', 'hydrocyanic acid'], cas: '74-90-8', un: '1051', erg: '117', tih: true,
    dot: { cls: '6.1', sub: '3', pg: 'I' }, imdg: { cls: '6.1', sub: '3', pg: 'I', ems: null, mp: null },
    mw: 27.03, tb: 25.6, hvap: 933, cpl: 2610, rhol: 687, gamma: 1.31, hc: 24.7, lel: 5.6, uel: 40,
    aegl: [2.0, 7.1, 15], idlh: 50, rmp: 0.011, npg: '0333', state: 'liquid' },
  { id: 'no2', name: 'Nitrogen dioxide / dinitrogen tetroxide', syn: ['NO2', 'N2O4'], cas: '10102-44-0', un: '1067', erg: '124', tih: true,
    dot: { cls: '2.3', sub: '5.1, 8' }, imdg: { cls: '2.3', sub: '5.1, 8', ems: null, mp: false },
    mw: 46.006, tb: 21.15, hvap: 414, cpl: 1500, rhol: 1443, gamma: 1.29, hc: null, lel: null, uel: null,
    aegl: [0.50, 12, 20], idlh: 13, rmp: null, npg: '0454', state: 'liquid', verify: true,
    note: 'NO₂ ⇌ N₂O₄ equilibrium; molecular weight and heat of vaporisation are effective values.' },
  { id: 'eo', name: 'Ethylene oxide', syn: ['EO', 'oxirane'], cas: '75-21-8', un: '1040', erg: '119P', tih: true,
    dot: { cls: '2.3', sub: '2.1' }, imdg: { cls: '2.3', sub: '2.1', ems: 'F-D, S-U', mp: false },
    mw: 44.053, tb: 10.7, hvap: 580, cpl: 1950, rhol: 882, gamma: 1.21, hc: 27.0, lel: 3.0, uel: 100,
    aegl: [null, 45, 200], idlh: 800, rmp: 0.090, npg: '0275', state: 'gas' },
  { id: 'mic', name: 'Methyl isocyanate', syn: ['MIC'], cas: '624-83-9', un: '2480', erg: '155P', tih: true,
    dot: { cls: '6.1', sub: '3', pg: 'I' }, imdg: { cls: '6.1', sub: '3', pg: 'I', ems: null, mp: false },
    mw: 57.05, tb: 39.1, hvap: 500, cpl: 1900, rhol: 958, gamma: 1.15, hc: 18.6, lel: 5.3, uel: 26,
    aegl: [null, 0.067, 0.20], idlh: 3, rmp: 0.0012, npg: '0423', state: 'liquid', verify: true },
  { id: 'bromine', name: 'Bromine', syn: ['Br2'], cas: '7726-95-6', un: '1744', erg: '154', tih: true,
    dot: { cls: '8', sub: '6.1', pg: 'I' }, imdg: { cls: '8', sub: '6.1', pg: 'I', ems: null, mp: false },
    mw: 159.81, tb: 58.8, hvap: 187, cpl: 474, rhol: 3102, gamma: 1.29, hc: null, lel: null, uel: null,
    aegl: [0.033, 0.24, 8.5], idlh: 3, rmp: 0.0065, npg: '0064', state: 'liquid', verify: true },
  { id: 'methane', name: 'Methane / LNG', syn: ['natural gas', 'LNG', 'CH4'], cas: '74-82-8', un: '1972', erg: '115', tih: false,
    dot: { cls: '2.1' }, imdg: { cls: '2.1', ems: 'F-D, S-U', mp: false }, unAlt: 'UN1971 (compressed)',
    mw: 16.043, tb: -161.5, hvap: 510, cpl: 3480, rhol: 422, gamma: 1.31, hc: 50.0, lel: 5.0, uel: 15,
    aegl: [null, null, null], idlh: null, npg: null, state: 'gas', burnRate: 0.078, kBeta: 1.1, sep: 220,
    note: 'Simple asphyxiant — no AEGLs. Use flammable endpoints, or set a toxic LOC (e.g. oxygen-displacement concentration) manually.' },
  { id: 'propane', name: 'Propane / LPG', syn: ['LPG', 'C3H8'], cas: '74-98-6', un: '1978', erg: '115', tih: false,
    dot: { cls: '2.1' }, imdg: { cls: '2.1', ems: 'F-D, S-U', mp: false }, unAlt: 'UN1075 (petroleum gases, liquefied)',
    mw: 44.097, tb: -42.1, hvap: 426, cpl: 2520, rhol: 582, gamma: 1.13, hc: 46.35, lel: 2.1, uel: 9.5,
    aegl: [5500, 17000, 33000], idlh: 2100, npg: '0524', state: 'gas', burnRate: 0.099, kBeta: 1.4,
    note: 'AEGL-2 and AEGL-3 exceed 10 % and 50 % of the LEL respectively — safety considerations against explosion hazard govern.' },
  { id: 'butane', name: 'n-Butane', syn: ['C4H10'], cas: '106-97-8', un: '1011', erg: '115', tih: false,
    dot: { cls: '2.1' }, imdg: { cls: '2.1', ems: 'F-D, S-U', mp: false },
    mw: 58.12, tb: -0.5, hvap: 385, cpl: 2390, rhol: 601, gamma: 1.10, hc: 45.75, lel: 1.6, uel: 8.4,
    aegl: [5500, 17000, 53000], idlh: 1600, npg: '0068', state: 'gas', burnRate: 0.078, kBeta: 2.7, verify: true },
  { id: 'hydrogen', name: 'Hydrogen', syn: ['H2'], cas: '1333-74-0', un: '1049', erg: '115', tih: false,
    dot: { cls: '2.1' }, imdg: { cls: '2.1', ems: 'F-D, S-U', mp: false }, unAlt: 'UN1966 (refrigerated liquid)',
    mw: 2.016, tb: -252.9, hvap: 446, cpl: 9700, rhol: 70.8, gamma: 1.41, hc: 120.0, lel: 4.0, uel: 75,
    aegl: [null, null, null], idlh: null, npg: null, state: 'gas', burnRate: 0.017, kBeta: 6.1,
    note: 'Buoyant at ambient temperature. Very low ignition energy; flames are nearly invisible in daylight.' },
  { id: 'ethylene', name: 'Ethylene', syn: ['ethene', 'C2H4'], cas: '74-85-1', un: '1962', erg: '116P', tih: false,
    dot: { cls: '2.1' }, imdg: { cls: '2.1', ems: 'F-D, S-U', mp: false }, unAlt: 'UN1038 (refrigerated liquid)',
    mw: 28.054, tb: -103.7, hvap: 482, cpl: 2420, rhol: 568, gamma: 1.24, hc: 47.2, lel: 2.7, uel: 36,
    aegl: [null, null, null], idlh: null, npg: null, state: 'gas' },
  { id: 'vcm', name: 'Vinyl chloride, stabilized', syn: ['VCM', 'chloroethene'], cas: '75-01-4', un: '1086', erg: '116P', tih: false,
    dot: { cls: '2.1' }, imdg: { cls: '2.1', ems: 'F-D, S-U', mp: false },
    mw: 62.5, tb: -13.4, hvap: 330, cpl: 1270, rhol: 969, gamma: 1.18, hc: 18.8, lel: 3.6, uel: 33,
    aegl: [250, 1200, 4800], idlh: null, npg: '0658', state: 'gas', note: 'NIOSH: potential occupational carcinogen (IDLH not determined).' },
  { id: 'benzene', antoine: [6.90565, 1211.033, 220.79], name: 'Benzene', syn: ['C6H6'], cas: '71-43-2', un: '1114', erg: '130', tih: false,
    dot: { cls: '3', pg: 'II' }, imdg: { cls: '3', pg: 'II', ems: null, mp: false },
    mw: 78.11, tb: 80.1, hvap: 394, cpl: 1740, rhol: 876, gamma: 1.10, hc: 40.1, lel: 1.2, uel: 7.8,
    aegl: [52, 800, 4000], idlh: 500, npg: '0049', state: 'liquid', burnRate: 0.085, kBeta: 2.7 },
  { id: 'toluene', antoine: [6.95464, 1344.8, 219.482], name: 'Toluene', syn: ['methylbenzene'], cas: '108-88-3', un: '1294', erg: '130', tih: false,
    dot: { cls: '3', pg: 'II' }, imdg: { cls: '3', pg: 'II', ems: null, mp: false },
    mw: 92.14, tb: 110.6, hvap: 360, cpl: 1700, rhol: 867, gamma: 1.09, hc: 40.5, lel: 1.1, uel: 7.1,
    aegl: [67, 560, 3700], idlh: 500, npg: '0619', state: 'liquid', verify: true },
  { id: 'gasoline', name: 'Gasoline (motor spirit)', syn: ['petrol', 'motor fuel'], cas: '86290-81-5', un: '1203', erg: '128', tih: false,
    dot: { cls: '3', pg: 'II' }, imdg: { cls: '3', pg: 'II', ems: null, mp: null },
    mw: 72, tb: 48, hvap: 390, cpl: 2220, rhol: 740, gamma: 1.08, hc: 43.7, lel: 1.4, uel: 7.6,
    aegl: [null, null, null], idlh: null, npg: null, state: 'liquid', burnRate: 0.055, kBeta: 2.1, verify: true,
    note: 'Multicomponent mixture represented as a single pseudo-component (vapour MW ≈ 72, pseudo-boiling point chosen to reproduce ≈ 45 kPa vapour pressure at 25 °C). Evaporation of a real pool slows as light ends deplete.' },
  { id: 'acetone', antoine: [7.02447, 1161.0, 224.0], name: 'Acetone', syn: ['propanone'], cas: '67-64-1', un: '1090', erg: '127', tih: false,
    dot: { cls: '3', pg: 'II' }, imdg: { cls: '3', pg: 'II', ems: 'F-E, S-D', mp: false },
    mw: 58.08, tb: 56.05, hvap: 501, cpl: 2160, rhol: 784, gamma: 1.12, hc: 28.6, lel: 2.5, uel: 12.8,
    aegl: [200, 3200, 5700], idlh: 2500, npg: '0004', state: 'liquid', burnRate: 0.041, kBeta: 1.9 },
  { id: 'methanol', antoine: [8.08097, 1582.271, 239.726], name: 'Methanol', syn: ['methyl alcohol', 'MeOH'], cas: '67-56-1', un: '1230', erg: '131', tih: false,
    dot: { cls: '3', sub: '6.1', pg: 'II' }, imdg: { cls: '3', sub: '6.1', pg: 'II', ems: 'F-E, S-D', mp: false },
    mw: 32.04, tb: 64.7, hvap: 1100, cpl: 2530, rhol: 792, gamma: 1.20, hc: 19.9, lel: 6.0, uel: 36,
    aegl: [530, 2100, 7200], idlh: 6000, npg: '0397', state: 'liquid', burnRate: 0.017, kBeta: 100,
    note: 'Burns with a nearly invisible, low-soot flame in daylight.' },
  { id: 'styrene', antoine: [7.14016, 1574.51, 224.09], name: 'Styrene monomer, stabilized', syn: ['vinylbenzene'], cas: '100-42-5', un: '2055', erg: '128P', tih: false,
    dot: { cls: '3', pg: 'III' }, imdg: { cls: '3', pg: 'III', ems: null, mp: false },
    mw: 104.15, tb: 145.2, hvap: 355, cpl: 1690, rhol: 906, gamma: 1.08, hc: 40.5, lel: 0.9, uel: 6.8,
    aegl: [20, 130, 1100], idlh: 700, npg: '0571', state: 'liquid',
    note: 'Polymerisation hazard (P): runaway polymerisation can rupture containers when inhibitor is depleted or the material is heated.' },
  { id: 'cs2', antoine: [6.94279, 1169.11, 241.59], name: 'Carbon disulfide', syn: ['CS2'], cas: '75-15-0', un: '1131', erg: '131', tih: false,
    dot: { cls: '3', sub: '6.1', pg: 'I' }, imdg: { cls: '3', sub: '6.1', pg: 'I', ems: null, mp: false },
    mw: 76.14, tb: 46.3, hvap: 351, cpl: 1000, rhol: 1263, gamma: 1.23, hc: 13.6, lel: 1.3, uel: 50,
    aegl: [13, 160, 480], idlh: 500, rmp: 0.16, npg: '0104', state: 'liquid',
    note: 'Autoignition temperature ≈ 90 °C — can be ignited by steam lines and hot surfaces.' },
  { id: 'an', name: 'Ammonium nitrate', syn: ['AN', 'NH4NO3'], cas: '6484-52-2', un: '1942', erg: '140', tih: false,
    dot: { cls: '5.1', pg: 'III' }, imdg: { cls: '5.1', pg: 'III', ems: 'F-H, S-Q', mp: false },
    mw: 80.04, tb: 210, hvap: 0, cpl: 1740, rhol: 1725, gamma: 1, hc: null, lel: null, uel: null,
    aegl: [null, null, null], idlh: null, npg: null, state: 'solid', tntFactor: 0.32, verify: true,
    note: 'Explosion only (mass-explosion model). Published TNT equivalence for AN spans ≈ 0.15–0.42 depending on confinement, contamination and fire exposure; 0.32 is a commonly used central value.' },
];

export const CHEMICALS = RAW.map(normalise);

export function normalise(c) {
  return {
    ...c,
    tbC: c.tb,
    tb: c.tb + 273.15,
    hvap: (c.hvap || 0) * 1000,
    hc: c.hc != null ? c.hc * 1e6 : null,
    aegl: c.aegl || [null, null, null],
  };
}

export function findChemical(q) {
  const s = q.trim().toLowerCase().replace(/^un\s*/, '');
  if (!s) return [];
  return CHEMICALS.filter(c =>
    c.name.toLowerCase().includes(s) || c.cas === s || c.un === s ||
    (c.syn || []).some(x => x.toLowerCase().includes(s)));
}

/** Build a chemical from user-entered or PubChem-derived values (units as in RAW). */
export function customChemical(v) {
  const tb = +v.tb;
  const mw = +v.mw;
  const hvap = v.hvap ? +v.hvap : 88 * (tb + 273.15) / (mw / 1000) / 1000; // Trouton fallback
  return normalise({
    id: 'custom-' + (v.cas || v.name || 'x').replace(/\W+/g, ''), name: v.name || 'Custom chemical', syn: [], cas: v.cas || '',
    un: v.un || '', erg: v.erg || '', tih: !!v.tih, dot: {}, imdg: {},
    mw, tb, hvap, cpl: +v.cpl || 2000, rhol: +v.rhol || 1000, gamma: +v.gamma || 1.2,
    hc: v.hc ? +v.hc : null, lel: v.lel ? +v.lel : null, uel: v.uel ? +v.uel : null,
    aegl: [v.aegl1 ? +v.aegl1 : null, v.aegl2 ? +v.aegl2 : null, v.aegl3 ? +v.aegl3 : null],
    idlh: v.idlh ? +v.idlh : null, npg: null, state: tb < 20 ? 'gas' : 'liquid', custom: true, verify: true,
    note: v.hvap ? 'User-defined chemical.' : 'User-defined chemical; heat of vaporisation estimated by Trouton\'s rule.',
  });
}
