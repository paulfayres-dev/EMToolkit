// Lists behind type-or-pick fields: type freely, or pick from what pops up.
import * as store from './store.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** All 254 Texas counties. */
export const TX_COUNTIES = ["Anderson", "Andrews", "Angelina", "Aransas", "Archer", "Armstrong", "Atascosa", "Austin", "Bailey", "Bandera", "Bastrop", "Baylor", "Bee", "Bell", "Bexar", "Blanco", "Borden", "Bosque", "Bowie", "Brazoria", "Brazos", "Brewster", "Briscoe", "Brooks", "Brown", "Burleson", "Burnet", "Caldwell", "Calhoun", "Callahan", "Cameron", "Camp", "Carson", "Cass", "Castro", "Chambers", "Cherokee", "Childress", "Clay", "Cochran", "Coke", "Coleman", "Collin", "Collingsworth", "Colorado", "Comal", "Comanche", "Concho", "Cooke", "Coryell", "Cottle", "Crane", "Crockett", "Crosby", "Culberson", "Dallam", "Dallas", "Dawson", "DeWitt", "Deaf Smith", "Delta", "Denton", "Dickens", "Dimmit", "Donley", "Duval", "Eastland", "Ector", "Edwards", "El Paso", "Ellis", "Erath", "Falls", "Fannin", "Fayette", "Fisher", "Floyd", "Foard", "Fort Bend", "Franklin", "Freestone", "Frio", "Gaines", "Galveston", "Garza", "Gillespie", "Glasscock", "Goliad", "Gonzales", "Gray", "Grayson", "Gregg", "Grimes", "Guadalupe", "Hale", "Hall", "Hamilton", "Hansford", "Hardeman", "Hardin", "Harris", "Harrison", "Hartley", "Haskell", "Hays", "Hemphill", "Henderson", "Hidalgo", "Hill", "Hockley", "Hood", "Hopkins", "Houston", "Howard", "Hudspeth", "Hunt", "Hutchinson", "Irion", "Jack", "Jackson", "Jasper", "Jeff Davis", "Jefferson", "Jim Hogg", "Jim Wells", "Johnson", "Jones", "Karnes", "Kaufman", "Kendall", "Kenedy", "Kent", "Kerr", "Kimble", "King", "Kinney", "Kleberg", "Knox", "La Salle", "Lamar", "Lamb", "Lampasas", "Lavaca", "Lee", "Leon", "Liberty", "Limestone", "Lipscomb", "Live Oak", "Llano", "Loving", "Lubbock", "Lynn", "Madison", "Marion", "Martin", "Mason", "Matagorda", "Maverick", "McCulloch", "McLennan", "McMullen", "Medina", "Menard", "Midland", "Milam", "Mills", "Mitchell", "Montague", "Montgomery", "Moore", "Morris", "Motley", "Nacogdoches", "Navarro", "Newton", "Nolan", "Nueces", "Ochiltree", "Oldham", "Orange", "Palo Pinto", "Panola", "Parker", "Parmer", "Pecos", "Polk", "Potter", "Presidio", "Rains", "Randall", "Reagan", "Real", "Red River", "Reeves", "Refugio", "Roberts", "Robertson", "Rockwall", "Runnels", "Rusk", "Sabine", "San Augustine", "San Jacinto", "San Patricio", "San Saba", "Schleicher", "Scurry", "Shackelford", "Shelby", "Sherman", "Smith", "Somervell", "Starr", "Stephens", "Sterling", "Stonewall", "Sutton", "Swisher", "Tarrant", "Taylor", "Terrell", "Terry", "Throckmorton", "Titus", "Tom Green", "Travis", "Trinity", "Tyler", "Upshur", "Upton", "Uvalde", "Val Verde", "Van Zandt", "Victoria", "Walker", "Waller", "Ward", "Washington", "Webb", "Wharton", "Wheeler", "Wichita", "Wilbarger", "Willacy", "Williamson", "Wilson", "Winkler", "Wise", "Wood", "Yoakum", "Young", "Zapata", "Zavala"];

export const US_STATES = [['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['PR', 'Puerto Rico'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming']];

/** National Weather Service offices whose areas include Texas counties. */
export const NWS_OFFICES = [['FWD', 'Dallas/Fort Worth'], ['EWX', 'Austin/San Antonio'], ['HGX', 'Houston/Galveston'], ['CRP', 'Corpus Christi'], ['BRO', 'Brownsville'], ['SJT', 'San Angelo'], ['MAF', 'Midland/Odessa'], ['LUB', 'Lubbock'], ['AMA', 'Amarillo'], ['EPZ', 'El Paso/Santa Teresa'], ['SHV', 'Shreveport'], ['LCH', 'Lake Charles'], ['OUN', 'Norman']];

/** Kinds of resources an EOC typically receives from outside. Free text is fine too. */
export const RESOURCE_TYPES = ['Ambulance (ALS)', 'Ambulance (BLS)', 'Ambulance Strike Team', 'AMBUS (ambulance bus)', 'Medical Strike Team', 'Engine, Type 1', 'Engine, Type 3 (brush)', 'Engine, Type 6 (brush)', 'Water Tender', 'Ladder / Aerial', 'Rescue', 'Hazmat Team', 'Swiftwater / Flood Rescue Team', 'Urban Search and Rescue Task Force', 'Strike Team (engines)', 'Task Force', 'TIFMAS Strike Team', 'Incident Management Team', 'Damage Assessment Team', 'Debris Removal Crew', 'Chainsaw Crew', 'Public Works Crew', 'Utility Line Crew', 'Shelter Management Team', 'Mass Care Feeding Unit', 'CERT Team', 'Animal Response Team', 'Law Enforcement Patrol', 'Mobile Command Post', 'Mobile Communications Unit', 'Drone (sUAS) Team', 'Helicopter', 'Bus', 'Generator', 'Light Tower', 'Pump', 'Dump Truck', 'Front-End Loader', 'Bulldozer', 'Motor Grader', 'Potable Water', 'Ice', 'Meals (MREs)', 'Cots', 'Sandbags', 'Tarps'];

export const CHECKIN_PLACES = ['EOC', 'Staging area', 'Incident Command Post', 'Base', 'Field'];

/** <datalist> markup. Items are strings or [value, label] pairs. */
export function datalist(id, items) {
  return `<datalist id="${id}">${items.map(i => Array.isArray(i) ? `<option value="${esc(i[0])}">${esc(i[1])}</option>` : `<option value="${esc(i)}"></option>`).join('')}</datalist>`;
}
/** Distinct values already used in a field across records, most common first. */
export function used(col, key, extra = []) {
  const n = new Map();
  for (const r of store.list(col)) { const v = (r[key] || '').trim(); if (v) n.set(v, (n.get(v) || 0) + 1); }
  for (const v of extra) if (v && !n.has(v)) n.set(v, 0);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(e => e[0]);
}
/** Agencies seen anywhere: your own, check-ins, the org chart, profile. */
export function knownAgencies() {
  const s = store.settings(), a = store.list('agency')[0] || {};
  return used('roster', 'agency', [...used('org', 'agency'), a.name, a.short, s.profile?.agency].filter(Boolean));
}
