import { CHEMICALS } from '../js/chem/db.js';
import { runScenario } from '../js/model/engine.js';
import { sigmas, pasquillStability, solarAltitude, kgm3ToPpm } from '../js/model/atmosphere.js';
import { vaporPressure } from '../js/model/thermo.js';
import { overpressure } from '../js/model/explosion.js';
import { contourPolygons } from '../js/model/contour.js';
const chem = id => CHEMICALS.find(c => c.id === id);
let fails = 0;
const check = (name, cond, info='') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${info}`); if (!cond) fails++; };
const met = (o={}) => ({ u10: 3, windFromDeg: 270, tempK: 298.15, tempC: 25, rh: 50, cls: 'D', mixHeight: 800, z0: 0.03, ...o });
const aegl = c => [3,2,1].map(k => ({ name: `AEGL-${k}`, value: c.aegl[k-1] })).filter(l => l.value);

// 1. Gaussian hand check: benzene vapour (passive) 1 kg/s, D, 1000 m, ground
{
  const c = chem('toluene');
  const r = runScenario({ chem: c, met: met(), source: { type: 'direct', rate: 1, duration: 3600, height: 0, tempK: 298.15 }, hazard: 'toxic', levels: aegl(c), options: { denseMode: 'gaussian' } });
  const [sy, sz] = sigmas('D', 1000, 0);
  const syE = Math.sqrt(sy*sy + (1/4.3)**2);
  const hand = kgm3ToPpm(1/(Math.PI*3*syE*sz), c.mw, 298.15);
  const model = r.profile.toPpm(r.profile.at(1000).c);
  check('Gaussian centreline @1 km matches hand calc', Math.abs(model/hand - 1) < 0.03, `${model.toFixed(1)} vs ${hand.toFixed(1)} ppm`);
  check('AEGL ordering distances', r.zones[0].distance < r.zones[1].distance && r.zones[1].distance < r.zones[2].distance, r.zones.map(z=>z.name+' '+z.distance.toFixed(0)).join(', '));
  check('Contours produced', r.zones.every(z => z.polys.length >= 1), r.zones.map(z=>z.polys.length).join('/'));
  console.log('   elapsed', r.elapsedMs.toFixed(0), 'ms; grid', r.grid.na, 'x', r.grid.nb);
}
// 2. Chlorine 10 kg/s 10 min, F stability 1.5 m/s (RMP-like) — dense gas
{
  const c = chem('chlorine');
  const r = runScenario({ chem: c, met: met({ u10: 1.5, cls: 'F', mixHeight: 120 }), source: { type: 'direct', rate: 10, duration: 600, height: 0 }, hazard: 'toxic', levels: aegl(c) });
  check('Chlorine flagged dense', r.profile.useDense, `Ri=${r.profile.crit.ri.toFixed(2)}`);
  console.log('   ', r.zones.map(z=>`${z.name} ${(z.distance/1000).toFixed(2)} km`).join(' | '));
  const rg = runScenario({ chem: c, met: met({ u10: 1.5, cls: 'F', mixHeight: 120 }), source: { type: 'direct', rate: 10, duration: 600, height: 0 }, hazard: 'toxic', levels: aegl(c), options:{denseMode:'gaussian'} });
  console.log('    gaussian-only:', rg.zones.map(z=>`${z.name} ${(z.distance/1000).toFixed(2)} km`).join(' | '));
  const pa = r.pointAnalysis(2000, 0, 0.5);
  check('Point analysis indoor < outdoor', pa.peakIn < pa.peakOut, `out ${pa.peakOut.toFixed(1)} in ${pa.peakIn.toFixed(1)} ppm, arrival ${pa.arrival}s`);
  console.log('    warnings:', r.warnings.length, r.notes.slice(-3).join(' / '));
}
// 3. Puddle: acetone 50 m² at 25 C, 3 m/s
{
  const c = chem('acetone');
  console.log('   acetone Pv(25C) kPa', (vaporPressure(c, 298.15)/1000).toFixed(1), '(lit. 30.8)');
  const r = runScenario({ chem: c, met: met(), source: { type: 'puddle', area: 50, mass: 2000 }, hazard: 'flammable', levels: [{name:'60% LEL', value: c.lel*0.6e4},{name:'10% LEL', value: c.lel*0.1e4}] });
  check('Acetone puddle rate plausible (0.05–1 kg/s)', r.src.rate > 0.05 && r.src.rate < 1, r.src.rate.toFixed(3)+' kg/s');
  console.log('   ', r.zones.map(z=>`${z.name} ${z.distance.toFixed(0)} m`).join(' | '), 'flam mass', r.flammableMass?.toFixed(2));
}
// 4. Propane tank, liquefied, 2-inch hole — toxic+VCE+BLEVE+jet
{
  const c = chem('propane');
  const tank = { type: 'tank', shape: 'horizontal', diameter: 2.5, length: 10, fill: 0.8, holeDiameter: 0.05, contents: 'liquefied', tempK: 298.15 };
  const r = runScenario({ chem: c, met: met(), source: tank, hazard: 'vce', levels: [{name:'LEL', value: c.lel*1e4},{name:'60% LEL', value: c.lel*0.6e4},{name:'10% LEL', value: c.lel*0.1e4}], options: { yieldFrac: 0.03, blastLevels: [{name:'8 psi', value: 8},{name:'3.5 psi', value: 3.5},{name:'1 psi', value: 1}] } });
  console.log('    tank rate', r.src.dischargeRate.toFixed(2), 'airborne', r.src.rate.toFixed(2), 'kg/s, inventory', r.src.inventory.toFixed(0), 'kg');
  check('Propane flam mass > 0', r.flammableMass > 0, r.flammableMass.toFixed(1)+' kg');
  console.log('    blast', r.blast.zones.map(z=>`${z.name} ${z.distance.toFixed(0)} m`).join(' | '));
  const fb = runScenario({ chem: c, met: met(), source: tank, hazard: 'fireball', levels: [{name:'10',value:10},{name:'5',value:5},{name:'2',value:2}] });
  console.log('    fireball D', fb.fire.D.toFixed(0), 'm', fb.thermal.zones.map(z=>`${z.value} kW/m² ${z.distance.toFixed(0)} m`).join(' | '), '1% lethal', fb.thermal.lethal1.toFixed(0));
  check('Fireball 10 kW/m² < 5 < 2', fb.thermal.zones[0].distance < fb.thermal.zones[1].distance);
  const jf = runScenario({ chem: c, met: met(), source: tank, hazard: 'jetfire', levels: [{name:'10',value:10},{name:'5',value:5},{name:'2',value:2}] });
  console.log('    jet', jf.notes.slice(-1)[0], jf.thermal.zones.map(z=>`${z.value}: ${z.distance.toFixed(0)} m`).join(' | '));
}
// 5. Gasoline pool fire 20 m diameter
{
  const c = chem('gasoline');
  const r = runScenario({ chem: c, met: met(), source: { type: 'puddle', area: Math.PI*100, mass: 20000 }, hazard: 'poolfire', levels: [{name:'10',value:10},{name:'5',value:5},{name:'2',value:2}] });
  console.log('    pool fire', r.notes.slice(-2).join(' '), r.thermal.zones.map(z=>`${z.value}: ${z.distance.toFixed(0)} m`).join(' | '));
  check('Pool fire 5 kW/m² between 20 and 80 m for D=20 m', r.thermal.zones[1].distance > 20 && r.thermal.zones[1].distance < 80, r.thermal.zones[1].distance.toFixed(0));
}
// 6. Blast: 1000 kg TNT surface burst, 1 psi distance (lit ~ 270–300 m for hemispherical)
{
  let lo=1,hi=5000; for(let i=0;i<60;i++){const m=(lo+hi)/2; if(overpressure(1000,m)/6894.757>1) lo=m; else hi=m;}
  check('1 t TNT surface burst 1 psi ≈ 140–200 m (Kingery–Bulmash ≈ 159 m)', lo>140 && lo<200, lo.toFixed(0)+' m');
}
// 7. stability sanity
{
  const noon = new Date('2026-06-21T18:30:00Z');
  const alt = solarAltitude(noon, 32.6, -96.45);
  check('Solar altitude at Crandall summer noon ≈ 80°', alt > 75 && alt < 84, alt.toFixed(1));
  check('Night light wind → F', pasquillStability(1.5, -10, 10).cls === 'F');
  check('Day strong sun 3 m/s → B', pasquillStability(3.5, 70, 10).cls === 'B');
}
// 8. contour of a disc
{
  const n=50, v=new Float32Array(n*n); for(let i=0;i<n;i++)for(let j=0;j<n;j++) v[i*n+j]=100-Math.hypot(i-25,j-25)*5;
  const p=contourPolygons(v,n,n,50); check('Disc contour → 1 polygon, closed', p.length===1 && p[0][0].length>20 && p[0][0][0][0]===p[0][0].at(-1)[0]);
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
