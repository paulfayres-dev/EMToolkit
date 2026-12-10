// Equipment rules: checklist coverage, due dates, out of service, repairs, kits, warranty, supplies, codes and barcodes.
const L = await import('../js/equiplib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-10T18:00:00Z'), D = L.DAY, iso = (t) => new Date(t).toISOString();
const R = (id, x) => ({ id, kind: 'apparatus', category: 'engine', name: id, status: 'in_service', deleted_at: null, ...x });
const res = [R('e1'), R('e2'), R('g1', { kind: 'equipment', category: 'generator' }), R('g2', { kind: 'equipment', category: 'generator', deleted_at: iso(t0) }), R('k1', { kind: 'equipment', category: 'kit' }), R('p1', { kind: 'equipment', category: 'pfd', parent_id: 'k1' })];
const plans = [
  { id: 'daily', name: 'Daily', every_days: 1, remind_days: 0, kind: 'apparatus', resource_ids: [], steps: ['a'] },
  { id: 'gen', name: 'Gen', every_days: 30, remind_days: 5, kind: 'equipment', category: 'generator', resource_ids: [], auto_oos: true, steps: ['a'] },
  { id: 'kit', name: 'Kit', every_days: 90, remind_days: 14, kind: '', resource_ids: ['k1'], steps: ['a'] },
  { id: 'off', name: 'Paused', every_days: 1, remind_days: 0, kind: 'apparatus', resource_ids: [], paused: true, steps: ['a'] },
];
ok(L.covers(plans[0], res[0]) && !L.covers(plans[0], res[2]) && L.covers(plans[1], res[2]) && !L.covers(plans[1], res[3]) && L.covers(plans[2], res[4]) && !L.covers(plans[2], res[5]), 'coverage by kind and category, by name, and not removed items');
const insp = [
  { id: 'i1', resource_id: 'e1', plan_id: 'daily', at: iso(t0 - 6 * 3600000), outcome: 'pass' },
  { id: 'i2', resource_id: 'e2', plan_id: 'daily', at: iso(t0 - 3 * D), outcome: 'fail' },
  { id: 'i3', resource_id: 'g1', plan_id: 'gen', at: iso(t0 - 40 * D), outcome: 'pass' },
  { id: 'i4', resource_id: 'k1', plan_id: 'kit', at: iso(t0 - 80 * D), outcome: 'pass' },
];
const due = L.dueList(res, plans, insp, t0), st = (r, p) => due.find(d => d.resource.id === r && d.plan.id === p);
ok(due.length === 4 && !due.some(d => d.plan.id === 'off'), 'paused checklist ignored');
ok(st('e1', 'daily').state === 'ok' && st('e2', 'daily').state === 'overdue' && st('e2', 'daily').failed && st('e2', 'daily').daysLeft === -2, 'daily: done today ok; 3 days ago overdue, last failed');
ok(st('g1', 'gen').state === 'overdue' && st('k1', 'kit').state === 'soon', 'monthly overdue; quarterly in its warning window');
ok(due[0].state === 'overdue', 'overdue sorted first');
ok(L.dueList([R('g9', { kind: 'equipment', category: 'generator' })], plans, [], t0)[0].state === 'never', 'never inspected');
ok(L.autoOutOfService(due).join() === 'g1', 'only the overdue generator on an out-of-service checklist');
ok(L.autoOutOfService(L.dueList([R('g1', { kind: 'equipment', category: 'generator', status: 'out_of_service' })], plans, insp, t0)).length === 0, 'already out of service is left alone');
ok(L.outcomeOf([{ result: 'pass' }, { result: 'na' }]) === 'pass' && L.outcomeOf([{ result: 'pass' }, { result: 'fail' }]) === 'fail', 'any fail fails the inspection');

// repairs
const reps = [
  { id: 'r1', resource_id: 'e2', status: 'open', out_of_service: true, due: '2026-12-01', cost: 450.5 },
  { id: 'r2', resource_id: 'e1', status: 'open', out_of_service: false, cost: null },
  { id: 'r3', resource_id: 'e1', status: 'done', out_of_service: true, cost: 100 },
  { id: 'r4', resource_id: 'e1', status: 'cancelled', cost: 999 },
];
const rs = L.repairSummary(reps, t0);
ok(rs.open.length === 2 && rs.overdue.length === 1 && rs.oos.length === 1 && rs.cost === 550.5, 'repair summary: open, late, out of service, cost (not cancelled)');
ok(L.statusAfterRepairs(R('e2'), reps) === 'out_of_service' && L.statusAfterRepairs(R('e1', { status: 'out_of_service' }), reps) === 'in_service' && L.statusAfterRepairs(R('e1', { status: 'committed' }), reps) === 'committed', 'status follows open out-of-service repairs');

// kits and warranty
const kt = L.kitTree(res);
ok(kt.kids.get('k1').map(r => r.id).join() === 'p1' && !kt.top.some(r => r.id === 'p1') && kt.top.some(r => r.id === 'k1'), 'kit holds the PFD');
ok(L.makesLoop('k1', 'p1', res) && !L.makesLoop('p1', 'e1', res), 'a kit cannot go inside what it holds');
const loop = [R('a', { parent_id: 'b' }), R('b', { parent_id: 'a' })];
ok(L.kitTree(loop).top.length === 2, 'a loop in the data still shows both');
const wa = L.warrantyAlerts([R('w1', { warranty_ends: '2027-01-15' }), R('w2', { warranty_ends: '2027-06-01' }), R('w3', { warranty_ends: '2026-11-01' })], t0);
ok(wa.length === 2 && wa[0].resource.id === 'w3' && wa[0].daysLeft < 0 && wa[1].daysLeft === 36, 'warranty ending in 60 days or ended');

// supplies
const sup = [
  { id: 's1', name: 'Water', qty: 10, min_qty: 20, expires: '2027-09-01' },
  { id: 's2', name: 'MRE', qty: 40, min_qty: 10, expires: '2026-12-20' },
  { id: 's3', name: 'Gloves', qty: 5, min_qty: 0, expires: '2026-11-30' },
  { id: 's4', name: 'Old', qty: 0, min_qty: 0, expires: '2026-01-01' },
];
const sa = L.supplyAlerts(sup, t0);
ok(sa.low.map(s => s.id).join() === 's1' && sa.expired.map(s => s.id).join() === 's3' && sa.expiring.map(s => s.id).join() === 's2' && sa.expiring[0].daysLeft === 10, 'low, expired (with stock), expiring in 30 days');
ok(L.applyMove(10, -4) === 6 && L.applyMove(1.5, 2.25) === 3.75, 'moves');
let threw = false; try { L.applyMove(3, -5); } catch { threw = true; } ok(threw, 'cannot take more than on hand');
const use = L.usageByIncident([{ supply_id: 's1', delta: -6, incident: 'Flood 2026' }, { supply_id: 's1', delta: -2, incident: 'Flood 2026' }, { supply_id: 's1', delta: 30, incident: 'Flood 2026' }, { supply_id: 's2', delta: -1, incident: '' }], sup.map(s => ({ ...s, unit: 'case' })));
ok(use['Flood 2026']['Water (case)'] === 8 && Object.keys(use).length === 1, 'usage by incident counts only what went out');

// codes and barcodes
ok(L.normalizeCode(' eq-0001 ') === 'EQ-0001' && L.normalizeCode('https://x/equipment.html#code=eq-7') === 'EQ-7', 'codes cleaned, label links understood');
ok(L.findCode('eq-1', { resources: [R('e1', { code: 'EQ-1' })] }).type === 'resource' && L.findCode('SUP-2', { supplies: [{ id: 's', code: 'sup-2' }] }).type === 'supply' && L.findCode('X', {}) === null, 'lookup by code');
ok(L.nextCode('EQ', ['EQ-0001', 'eq-0002', '']) === 'EQ-0003', 'next free code');
const w = L.code128('EQ-1');
const sum = [...w].reduce((s, c) => s + +c, 0);
ok(w.startsWith('211214') && w.endsWith('2331112') && sum === 11 * 6 + 13, 'Code 128 B: start B, 4 characters, check, stop');
// check digit: start 104 + E(37)*1 + Q(49)*2 + -(13)*3 + 1(17)*4 = 104+37+98+39+68 = 346; 346 % 103 = 37 -> same pattern as E
ok(w.slice(30, 36) === w.slice(6, 12), 'check character worked out (37, the same as E)');
ok(/^<svg[\s\S]*<rect x="10"/.test(L.barcodeSvg('EQ-1')), 'barcode SVG');
threw = false; try { L.code128('café'); } catch { threw = true; } ok(threw, 'characters a barcode cannot hold are refused');
ok(L.PLAN_TEMPLATES.every(t => t.steps.length && t.every_days > 0), 'templates are complete');

// funding, disposition and custody
const cu = [
  { resource_id: 'e1', action: 'out', holder: 'Crew 2', at: iso(t0 - 20 * D) },
  { resource_id: 'e1', action: 'in', holder: 'Crew 2', at: iso(t0 - 10 * D) },
  { resource_id: 'e1', action: 'out', holder: 'Shelter team', incident: 'Flood', at: iso(t0 - 2 * D) },
  { resource_id: 'g1', action: 'out', holder: 'Public works', at: iso(t0 - 30 * D) },
  { resource_id: 'k1', action: 'out', holder: 'X', at: iso(t0 - 40 * D), deleted_at: iso(t0) },
];
const h1 = L.currentHolder(cu, 'e1');
ok(h1?.holder === 'Shelter team' && h1.incident === 'Flood' && L.currentHolder(cu, 'e2') === null && L.currentHolder(cu, 'k1') === null, 'current holder is the latest check-out; removed rows ignored');
ok(L.currentHolder(cu.slice(0, 2), 'e1') === null, 'checked back in: no holder');
const od = L.overdueOut(cu, res, t0, 14);
ok(od.length === 1 && od[0].resource.id === 'g1' && od[0].daysOut === 30, 'out longer than 14 days is flagged');
ok(/Already checked out to Shelter team/.test(L.custodyProblem(cu, 'e1', 'out', 'Y')) && L.custodyProblem(cu, 'e2', 'out', '') === 'Say who has it.' && L.custodyProblem(cu, 'e2', 'in') === 'It is not checked out.' && L.custodyProblem(cu, 'e1', 'in') === '' && L.custodyProblem(cu, 'e2', 'out', 'Z') === '', 'check out and in only when it makes sense');
const cr = L.custodyRows(cu, (id) => id.toUpperCase());
ok(cr.length === 5 && cr[1][1] === 'E1' && cr[1][2] === 'Checked out' && cr[1][3] === 'Shelter team' && /Item/.test(cr[0][1]), 'custody CSV rows, newest first, without removed rows');
ok(L.isDisposed({ disposition: 'sold' }) && !L.isDisposed({ disposition: '' }) && Object.keys(L.DISPOSITIONS).length === 5, 'disposition labels and test');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
