// Reference library: ERG guides, hazard classes, IMDG, CFR, and per-chemical deep links.

// Transport Canada's web ERG (searchable by UN number, name or guide; includes Table 1).
export const ERG_WEB = 'https://wwwapps.tc.gc.ca/saf-sec-sur/3/erg-gmu-web/';

export const ERG_GUIDES = {
  111: 'Mixed Load / Unidentified Cargo', 112: 'Explosives* — Division 1.1, 1.2, 1.3, 1.5 or 1.6', 113: 'Flammable Solids — Toxic (Wet/Desensitized Explosive)',
  114: 'Explosives* — Division 1.4', 115: 'Gases — Flammable (Including Refrigerated Liquids)', 116: 'Gases — Flammable (Unstable)',
  117: 'Gases — Toxic — Flammable (Extreme Hazard)', 118: 'Gases — Flammable — Corrosive', 119: 'Gases — Toxic — Flammable',
  120: 'Gases — Inert (Including Refrigerated Liquids)', 121: 'Gases — Inert', 122: 'Gases — Oxidizing (Including Refrigerated Liquids)',
  123: 'Gases — Toxic and/or Corrosive', 124: 'Gases — Toxic and/or Corrosive — Oxidizing', 125: 'Gases — Corrosive',
  126: 'Gases — Compressed or Liquefied (Including Refrigerant Gases)', 127: 'Flammable Liquids (Water-Miscible)', 128: 'Flammable Liquids (Water-Immiscible)',
  129: 'Flammable Liquids (Water-Miscible / Noxious)', 130: 'Flammable Liquids (Water-Immiscible / Noxious)', 131: 'Flammable Liquids — Toxic',
  132: 'Flammable Liquids — Corrosive', 133: 'Flammable Solids', 134: 'Flammable Solids — Toxic and/or Corrosive', 135: 'Substances — Spontaneously Combustible',
  136: 'Substances — Spontaneously Combustible — Toxic and/or Corrosive (Air-Reactive)', 137: 'Substances — Water-Reactive — Corrosive',
  138: 'Substances — Water-Reactive (Emitting Flammable Gases)', 139: 'Substances — Water-Reactive (Emitting Flammable and Toxic Gases)',
  140: 'Oxidizers', 141: 'Oxidizers — Toxic', 142: 'Oxidizers — Toxic (Liquid)', 143: 'Oxidizers (Unstable)', 144: 'Oxidizers (Water-Reactive)',
  145: 'Organic Peroxides (Heat and Contamination Sensitive)', 146: 'Organic Peroxides (Heat, Contamination and Friction Sensitive)',
  147: 'Lithium Ion and Sodium Ion Batteries', 148: 'Organic Peroxide (Heat and Contamination Sensitive / Temperature Controlled)',
  149: 'Substances (Self-Reactive)', 150: 'Substances (Self-Reactive / Temperature Controlled)', 151: 'Substances — Toxic (Non-Combustible)',
  152: 'Substances — Toxic (Combustible)', 153: 'Substances — Toxic and/or Corrosive (Combustible)', 154: 'Substances — Toxic and/or Corrosive (Non-Combustible)',
  155: 'Substances — Toxic and/or Corrosive (Flammable / Water-Sensitive)', 156: 'Substances — Toxic and/or Corrosive (Combustible / Water-Sensitive)',
  157: 'Substances — Toxic and/or Corrosive (Non-Combustible / Water-Sensitive)', 158: 'Infectious Substances', 159: 'Substances (Irritating)',
  160: 'Halogenated Solvents', 161: 'Radioactive Materials (Low Level Radiation)', 162: 'Radioactive Materials (Low to Moderate Level Radiation)',
  163: 'Radioactive Materials (Low to High Level Radiation)', 164: 'Radioactive Materials (Special Form / Low to High Level External Radiation)',
  165: 'Radioactive Materials (Fissile / Low to High Level Radiation)', 166: 'Radioactive Materials — Corrosive (Uranium Hexafluoride / Water-Sensitive)',
  167: 'Fluorine (Refrigerated Liquid)', 168: 'Carbon Monoxide (Refrigerated Liquid)', 169: 'Aluminum (Molten)',
  170: 'Metals (Powders, Dusts, Shavings, Borings, Turnings, or Cuttings, etc.)', 171: 'Substances (Low to Moderate Hazard)', 172: 'Gallium and Mercury',
};

/** Typical precautionary isolation on the orange guide pages (verify against the guide). */
export function ergIsolation(guide) {
  const g = parseInt(guide, 10);
  if (!g) return null;
  if (g >= 115 && g <= 126) return { spill: 100, fire: [115, 116, 117, 118, 119, 123, 124, 125].includes(g) ? 1600 : 800, phase: 'gas' };
  if (g >= 127 && g <= 132) return { spill: 50, fire: 800, phase: 'liquid' };
  if (g === 112) return { spill: 500, fire: 1600, phase: 'explosive' };
  if (g === 114) return { spill: 100, fire: 500, phase: 'explosive' };
  if (g >= 151 && g <= 157) return { spill: 50, solid: 25, fire: 800, phase: 'liquid/solid' };
  if (g === 140 || g === 141 || g === 143) return { spill: 50, solid: 25, fire: 800, phase: 'oxidizer' };
  return null;
}

export const HAZARD_CLASSES = [
  ['1', 'Explosives', 'Divisions 1.1 mass explosion · 1.2 projection · 1.3 fire/minor blast · 1.4 minor · 1.5 very insensitive (mass explosion) · 1.6 extremely insensitive'],
  ['2.1', 'Flammable gases', ''], ['2.2', 'Non-flammable, non-toxic gases', 'Includes asphyxiants and oxidising gases'], ['2.3', 'Toxic gases', 'Poison-inhalation hazard zones A–D (49 CFR 173.116)'],
  ['3', 'Flammable liquids', 'Flash point ≤ 60 °C (combustible liquids up to 93 °C in US domestic transport)'],
  ['4.1', 'Flammable solids', 'Self-reactive substances, desensitised explosives, polymerising substances'], ['4.2', 'Spontaneously combustible', 'Pyrophoric and self-heating'], ['4.3', 'Dangerous when wet', 'Emit flammable gases in contact with water'],
  ['5.1', 'Oxidizers', ''], ['5.2', 'Organic peroxides', ''], ['6.1', 'Toxic substances', 'PIH/TIH liquids carry inhalation hazard zones A/B'], ['6.2', 'Infectious substances', ''],
  ['7', 'Radioactive material', ''], ['8', 'Corrosives', ''], ['9', 'Miscellaneous', 'Lithium batteries, environmentally hazardous substances, elevated-temperature materials'],
];

export const EMS_FIRE = {
  'F-A': 'General fire schedule', 'F-B': 'Explosives', 'F-C': 'Non-flammable gases', 'F-D': 'Flammable gases',
  'F-E': 'Non-water-reactive flammable liquids', 'F-G': 'Water-reactive substances',
  'F-H': 'Oxidizing substances (potential explosion)', 'F-I': 'Radioactive material', 'F-J': 'Radioactive material (fissile/UF6)',
};

export const IMDG_SEGREGATION_TERMS = [
  ['1 · Away from', 'Effectively segregated so incompatible goods cannot interact dangerously in an accident; may be in the same compartment or hold, or on deck, with a minimum horizontal separation of 3 m (projected vertically).'],
  ['2 · Separated from', 'In different compartments or holds when stowed under deck; on deck, a minimum horizontal separation of 6 m.'],
  ['3 · Separated by a complete compartment or hold from', 'Vertical or horizontal separation by a complete intervening compartment or hold; on deck, a minimum horizontal separation of 12 m.'],
  ['4 · Separated longitudinally by an intervening complete compartment or hold from', 'Vertical separation alone does not meet this requirement; on deck, a minimum horizontal separation of 24 m.'],
];

export const REG_LIBRARY = [
  { group: 'Emergency response', items: [
    ['ERG 2024 — Transport Canada web version', 'https://wwwapps.tc.gc.ca/saf-sec-sur/3/erg-gmu-web/', 'Search by UN number, name or guide: orange guides, Table 1 isolation/protective-action distances, Table 2 water-reactive TIH, Table 3 large-spill distances.'],
    ['ERG 2024 — PHMSA (PDF & app)', 'https://www.phmsa.dot.gov/hazmat/erg/emergency-response-guidebook-erg', 'US edition download and mobile app.'],
    ['CAMEO Chemicals — NOAA', 'https://cameochemicals.noaa.gov/', 'Chemical datasheets, reactivity prediction, USCG CHRIS and ERG data, mixture reactivity worksheets.'],
    ['NIOSH Pocket Guide to Chemical Hazards', 'https://www.cdc.gov/niosh/npg/', 'IDLH, REL/PEL, physical properties, PPE and first aid.'],
    ['EPA AEGL values', 'https://www.epa.gov/aegl/access-acute-exposure-guideline-levels-aegls-values', 'Acute Exposure Guideline Levels (10 min – 8 h).'],
    ['DOE Protective Action Criteria (PAC)', 'https://www.energy.gov/ehss/protective-action-criteria-pac-aegls-erpgs-teels', 'AEGL → ERPG → TEEL hierarchy for > 3 000 chemicals.'],
    ['PubChem', 'https://pubchem.ncbi.nlm.nih.gov/', 'Properties, GHS classification, LCSS safety summaries.'],
    ['CHEMTREC', 'https://www.chemtrec.com/', '24 h emergency response centre: +1 800 424 9300 (US/Canada).'],
  ]},
  { group: 'US DOT — 49 CFR', items: [
    ['§172.101 Hazardous Materials Table', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-172/subpart-B/section-172.101', 'Proper shipping name, class, UN/NA, PG, labels, special provisions, packaging, quantity limits, vessel stowage.'],
    ['§172.102 Special provisions', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-172/subpart-B/section-172.102', ''],
    ['Part 172 Subpart G — Emergency response information', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-172/subpart-G', ''],
    ['Part 173 — Shippers, classification & packaging', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-173', 'Incl. §173.115–116 gas definitions & inhalation hazard zones.'],
    ['Part 174 — Rail', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-174', ''],
    ['Part 176 — Carriage by vessel', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-176', 'Incl. §176.83 segregation (vessel).'],
    ['Part 177 — Highway', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-177', 'Incl. §177.848 segregation table (highway).'],
    ['§171.22–25 — Use of IMDG / ICAO / TDG', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-A/part-171/subpart-C', 'Authorisation and conditions for shipping under international standards.'],
  ]},
  { group: 'Maritime', items: [
    ['IMDG Code — IMO', 'https://www.imo.org/en/OurWork/Safety/Pages/DangerousGoods-default.aspx', 'Dangerous Goods List (Ch. 3.2), segregation (Ch. 7.2), stowage (Ch. 7.1). Check the current mandatory amendment.'],
    ['EmS Guide (IMDG Supplement)', 'https://www.imo.org/en/OurWork/Safety/Pages/DangerousGoods-default.aspx', 'Fire (F-) and Spillage (S-) emergency schedules.'],
    ['MFAG — Medical First Aid Guide', 'https://www.imo.org/en/OurWork/Safety/Pages/DangerousGoods-default.aspx', 'IMDG Supplement.'],
    ['IBC Code / MARPOL Annex II', 'https://www.imo.org/en/OurWork/Environment/Pages/BulkLiquidCargoes.aspx', 'Noxious liquid substances in bulk.'],
    ['IGC Code', 'https://www.imo.org/en/OurWork/Safety/Pages/IGC-Code.aspx', 'Liquefied gases in bulk.'],
    ['IMSBC Code', 'https://www.imo.org/en/OurWork/Safety/Pages/BulkCarriers-Default.aspx', 'Solid bulk cargoes (incl. Group B chemical hazards).'],
    ['USCG — 46 CFR', 'https://www.ecfr.gov/current/title-46', 'Shipping: tank vessels (Part 30–39), dangerous cargoes (Part 148, 150, 151, 153, 154).'],
  ]},
  { group: 'Process safety & planning', items: [
    ['EPA RMP — 40 CFR 68', 'https://www.ecfr.gov/current/title-40/chapter-I/subchapter-C/part-68', 'Worst-case & alternative release scenarios; App. A toxic endpoints.'],
    ['EPA RMP Offsite Consequence Analysis Guidance', 'https://www.epa.gov/rmp/rmp-guidance-offsite-consequence-analysis', 'Reference tables and methods for OCA.'],
    ['OSHA PSM — 29 CFR 1910.119', 'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-H/section-1910.119', ''],
    ['OSHA HAZWOPER — 29 CFR 1910.120', 'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-H/section-1910.120', ''],
    ['NFPA 921 — Fire & Explosion Investigations', 'https://www.nfpa.org/codes-and-standards/nfpa-921-standard-development/921', ''],
    ['NFPA 472/1072 — Hazmat responder competence', 'https://www.nfpa.org/', ''],
    ['CSB investigation reports', 'https://www.csb.gov/investigations/', 'US Chemical Safety Board case histories.'],
  ]},
  { group: 'Air', items: [
    ['ICAO Technical Instructions / IATA DGR', 'https://www.iata.org/en/programs/cargo/dgr/', ''],
    ['49 CFR Part 175 — Aircraft', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-175', ''],
  ]},
];

export function chemicalLinks(c) {
  const L = [];
  const q = encodeURIComponent(c.cas || c.name);
  if (c.un) L.push(['CAMEO Chemicals — UN' + c.un, `https://cameochemicals.noaa.gov/unna/${c.un}`]);
  L.push(['PubChem', `https://pubchem.ncbi.nlm.nih.gov/compound/${encodeURIComponent(c.cas || c.name)}`]);
  if (c.npg) L.push([`NIOSH Pocket Guide (${c.npg})`, `https://www.cdc.gov/niosh/npg/npgd${c.npg}.html`]);
  else L.push(['NIOSH Pocket Guide — CAS index', 'https://www.cdc.gov/niosh/npg/npgdcas.html']);
  L.push(['EPA AEGL values', 'https://www.epa.gov/aegl/access-acute-exposure-guideline-levels-aegls-values']);
  L.push([c.un ? `ERG 2024 — search UN${c.un} (Transport Canada)` : 'ERG 2024 (Transport Canada)', 'https://wwwapps.tc.gc.ca/saf-sec-sur/3/erg-gmu-web/']);
  L.push(['49 CFR §172.101 table', 'https://www.ecfr.gov/current/title-49/subtitle-B/chapter-I/subchapter-C/part-172/subpart-B/section-172.101']);
  L.push(['ECHA substance search', `https://echa.europa.eu/search-for-chemicals?p_p_id=disssimplesearch_WAR_disssearchportlet&_disssimplesearch_WAR_disssearchportlet_searchOccurred=true&_disssimplesearch_WAR_disssearchportlet_sessionCriteriaId=&_disssimplesearch_WAR_disssearchportlet_keywords=${q}`]);
  return L;
}
