// Resource inventory rules: availability, the board, strike teams, staffing, qualification counts, red cards, Firefighting import.
const L = await import('../js/invlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-09T18:00:00Z'), at = (h) => new Date(t0 + h * 3600000).toISOString();
const R = (id, ag, x) => ({ id, agency_id: ag, kind: 'apparatus', category: 'engine', type: 'Type 6', name: id, qty: 1, status: 'in_service', availability: 'available', available_until: null, deleted_at: null, updated_at: at(0), ...x });
const res = [
  R('b1', 'A'), R('b2', 'A'), R('b3', 'B'), R('b4', 'B', { available_until: at(4) }), R('b5', 'C'),
  R('b6', 'C', { availability: 'local' }), R('b7', 'C', { status: 'out_of_service' }), R('b8', 'C', { available_until: at(-1) }), R('b9', 'C', { deleted_at: at(0) }),
  R('e1', 'A', { type: 'Type 1' }), R('t1', 'B', { category: 'tender', type: 'Tactical Type 1', availability: 'limited' }),
  { ...R('d1', 'A', { category: 'dozer', type: 'Type 2' }) },
  { id: 'g1', agency_id: 'A', kind: 'equipment', category: 'generator', qty: 3, status: 'in_service', availability: 'available', deleted_at: null },
  { id: 'c1', agency_id: 'B', kind: 'capability', category: 'swiftwater', qty: 1, status: 'in_service', availability: 'available', deleted_at: null },
  { id: 's1', agency_id: 'A', kind: 'staffing', details: { day: 12, night: 8 }, updated_at: at(-5), deleted_at: null }, { id: 's2', agency_id: 'A', kind: 'staffing', details: { day: 14, night: 9 }, updated_at: at(-1), deleted_at: null },
];
ok(L.availableNow(res[0], t0) && !L.availableNow(res[5], t0) && !L.availableNow(res[6], t0) && !L.availableNow(res[7], t0) && !L.availableNow(res[8], t0), 'available now: in service, offered, not expired, not removed');
ok(L.offerEnding(res[3], t0) && !L.offerEnding(res[0], t0), 'an offer ending within 12 hours is flagged');
const B = L.availableBoard(res, t0);
const e6 = B.find(g => g.key === 'apparatus|engine|Type 6');
ok(e6.qty === 5 && e6.agencies.get('A') === 2 && e6.agencies.get('C') === 1 && e6.wild, 'board: 5 Type 6 engines from 3 agencies, wildland');
ok(B[0].wild && !B.find(g => g.key === 'apparatus|engine|Type 1').wild && B.find(g => g.kind === 'equipment').qty === 3, 'board: wildland first; a Type 1 engine is not wildland; equipment counts quantity');
ok(!B.some(g => g.kind === 'staffing'), 'staffing is not on the availability board');
const st = L.strikeTeams(res, [{ agency_id: 'A', qual: 'STEN', total: 2, available: 1 }, { agency_id: 'B', qual: 'TFLD', total: 1, available: 1 }], t0);
ok(st.rows.length === 1 && st.rows[0].type === 'Type 6' && st.rows[0].engines === 5 && st.rows[0].byEngines === 1 && st.rows[0].teams === 1 && st.leaders === 1 && st.tfld === 1, 'strike teams: 5 Type 6 engines and 1 STEN make one team');
ok(L.strikeTeams(res, [], t0).rows[0].teams === 0, 'no leader, no team');
ok(L.staffingNow(res).A.details.day === 14, 'staffing: the latest report per agency');
const people = [{ agency_id: 'A', quals: ['FFT2', 'ENGB'], status: 'available', red_card: 'current', red_card_expires: '2027-06-01', deleted_at: null }, { agency_id: 'A', quals: ['FFT2'], status: 'deployed', red_card: 'current', red_card_expires: '2026-01-01', deleted_at: null }, { agency_id: 'A', quals: ['FFT2'], status: 'available', deleted_at: at(0) }];
const qc = L.qualCounts(people, 'A', '2026-12-09'), f = qc.find(x => x.qual === 'FFT2');
ok(f.total === 2 && f.available === 1 && f.red_card_current === 1 && qc.find(x => x.qual === 'ENGB').total === 1, 'qualification counts: totals, available, current red cards, removed left out');
ok(L.redCardDue({ red_card: 'current', red_card_expires: '2026-12-20' }, 30, new Date(t0)) === 'soon' && L.redCardDue({ red_card: 'current', red_card_expires: '2026-11-01' }, 30, new Date(t0)) === 'expired' && L.redCardDue({ red_card: 'current', red_card_expires: '2027-12-20' }, 30, new Date(t0)) === null, 'red card: soon, expired, fine');
const fu = L.fromFireUnit({ id: 'u1', name: 'Brush 21', type: 'e6', gallons: 300, crew: 3 }, { name: 'Crandall FD' });
ok(fu.category === 'engine' && fu.type === 'Type 6' && fu.availability === 'local' && fu.details.gallons === 300 && fu.details.fromFireUnit === 'u1' && fu.station === 'Crandall FD', 'Firefighting unit becomes a Type 6 engine, local use only');
ok(L.problem({ kind: 'apparatus', category: 'engine', qty: 1, name: '' }) && !L.problem({ kind: 'apparatus', category: 'engine', qty: 1, name: 'E1' }) && L.problem({ kind: 'equipment', category: 'pump', qty: 1, availability: 'available', available_until: at(-2) }), 'checks: unit name needed, past offer refused');
ok(L.label({ kind: 'apparatus', category: 'tender', type: 'Tactical Type 1' }) === 'Water tender, Tactical Type 1' && L.isWild({ kind: 'capability', category: 'structure' }), 'labels and wildland flags');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
