// Communications (ESF 2): tally, stale checks, PACE fallback and the status text.
import { tally, paceNow, paceTrouble, statusText, isStale } from '../js/commslib.js';
import { JOBAIDS, PRIORITY } from '../js/jobaids.js';
import { readSeries, overall } from '../js/netfeeds.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const now = Date.parse('2026-06-01T15:00:00Z');
const ago = (m) => new Date(now - m * 60000).toISOString();
const sys = [
  { id: 'a', kind: 'radio', name: 'County radio system', status: 'up', checkedAt: ago(10) },
  { id: 'b', kind: 'cell', name: 'Cellular', provider: 'Verizon', status: 'down', checkedAt: ago(90), since: ago(120), ticket: 'V-881', note: 'Two towers on generator' },
  { id: 'c', kind: 'cell', name: 'Cellular', provider: 'AT&T', status: 'degraded', checkedAt: ago(5) },
  { id: 'd', kind: 'satellite', name: 'Satellite phones', status: 'unknown' },
  { id: 'e', kind: 'internet', name: 'EOC internet', status: 'down', retired: true },
];
const t = tally(sys, [{ kind: 'Portable radio' }, { kind: 'Hotspot', returnedAt: ago(1) }], now);
ok(t.down === 1 && t.degraded === 1 && t.up === 1 && t.unknown === 1 && t.total === 4, 'tally counts live systems by status; removed ones are left out');
ok(t.stale === 1, 'one checked system is more than an hour old');
ok(t.gearOut === 1, 'returned equipment is not counted as out');
ok(isStale(sys[1], now) && !isStale(sys[0], now) && isStale(sys[3], now), 'stale: over an hour, or never checked');
ok(paceTrouble('Cell phone', sys).map(s => s.id).join() === 'b,c', 'a plain "cell" entry depends on every carrier with trouble');
ok(paceTrouble('Verizon cell phone', sys).map(s => s.id).join() === 'b', 'naming a carrier picks that carrier only');
ok(paceTrouble('County radio, EOC talkgroup', sys).length === 0, 'radio that is up is no trouble');
const row = { p: 'Verizon phones', a: 'County radio system talkgroup EOC 1', c: 'Satellite phone', e: 'Runner' };
const n = paceNow(row, sys);
ok(n.use?.k === 'a' && n.skipped.length === 1 && n.skipped[0].k === 'p', 'primary on a down carrier: use the alternate');
const n2 = paceNow({ p: 'AT&T cell' }, sys);
ok(n2.use?.k === 'p' && n2.use.degraded.length === 1, 'a degraded system is still used, flagged as degraded');
ok(paceNow({ p: 'Verizon' }, sys).use === null, 'every planned way down: nothing to use');
const txt = statusText({ incident: { name: 'Flood' }, systems: sys, pace: [{ link: 'shelter', ...row }], gear: [{ kind: 'Portable radio' }], now });
ok(/DOWN\n- Cellular \(Verizon\): down since .*Two towers on generator\. Ticket V-881\. No restoration time yet\./.test(txt), 'status text: the down system with its note and ticket');
ok(/DEGRADED\n- Cellular \(AT&T\): degraded/.test(txt) && /NOT YET CHECKED: Satellite phones/.test(txt), 'status text: degraded and unchecked');
ok(/EOC and shelters: use alternate, County radio system/.test(txt), 'status text: which way to use instead');
ok(!/EOC internet/.test(txt), 'removed systems are left out of the status');
ok(/Not checked in the last hour: Cellular \(Verizon\)/.test(txt), 'status text names stale checks');
ok(!/—/.test(txt), 'no em dashes');
const j = JOBAIDS[2];
ok(j.more && j.sources.length >= 10 && /TSICP|Interoperability Channel Plan/.test(j.sources.map(s => s[0]).join()), 'ESF 2 job aid has detail and Texas sources');
ok(!/—/.test(JSON.stringify(j)) && PRIORITY.length === 4, 'job aid has no em dashes; priority services listed');
// IODA readings: the latest point against the median of the day before, leaving out the last hour.
const ser = (src, vals) => ({ datasource: src, from: 1000, step: 600, values: vals });
const flat = Array(144).fill(1000);
ok(readSeries(ser('bgp', [...flat, 990])).level === 'normal', 'IODA: 99% of normal is normal');
ok(readSeries(ser('bgp', [...flat, 850])).level === 'drop', 'IODA: 85% is a drop');
const r = readSeries(ser('ping-slash24', [...flat, 900, 700, 600, 500, 400, 300, null]));
ok(r.level === 'outage' && r.value === 300 && r.base === 1000, 'IODA: an outage does not lower its own baseline; trailing gaps skipped');
ok(readSeries(ser('bgp', [null, null])).level === 'nodata', 'IODA: no values, no data');
ok(overall([{ source: 'merit-nt', level: 'outage' }, { source: 'bgp', level: 'normal' }, { source: 'ping-slash24', level: 'drop' }]) === 'drop', 'IODA: the telescope alone does not decide the level');
ok(overall([{ source: 'merit-nt', level: 'outage' }]) === 'nodata', 'IODA: telescope only gives no level');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
