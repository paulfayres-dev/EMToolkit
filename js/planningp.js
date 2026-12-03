// The Planning P for an EOC: the initial response leg, then the cycle of
// meetings and work periods that builds the next period's plan. Meetings in
// Operational Period N plan period N+1; the cycle ends with the briefing at
// the start of N+1. Names follow the FEMA planning process, with the EOC
// director and policy group in the incident commander's and agency
// administrator's places.
import * as store from './store.js';

const H = 3600000, M = 60000;
const PSC = 'Planning Section Chief', OSC = 'Operations Section Chief', LSC = 'Logistics Section Chief', FSC = 'Finance/Admin Section Chief';
const DIR = 'EOC Director', DEP = 'Deputy EOC Director', EMD = 'Emergency Management Director';
const PIO = 'Public Information Officer', LOFR = 'Liaison Officer', SOFR = 'Safety Officer';
const SITL = 'Situation Unit Leader', RESL = 'Resources Unit Leader';
const CGS = [DIR, DEP, PIO, LOFR, SOFR, 'Legal Advisor', OSC, PSC, LSC, FSC];

/**
 * Steps in order. kind: step (a checklist), meeting (time, attendees,
 * agenda) or work (a work period with a deadline). at: where the meeting
 * falls in the period, as a fraction of its length. Agenda items name who
 * presents.
 */
export const STEPS = [
  { id: 'notify', leg: 'initial', kind: 'step', short: 'Notifications', title: 'Notifications', at: 0,
    agenda: [['Notify the emergency management director (county judge or mayor)', EMD], ['Decide the EOC activation level and call in staff', ''], ['Notify the TDEM district coordinator', ''], ['Notify partner agencies and ESF leads', LOFR], ['Public warning, if needed', PIO]] },
  { id: 'assess', leg: 'initial', kind: 'step', short: 'Initial assessment', title: 'Initial response and assessment', at: 0,
    agenda: [['What happened, where, and how bad', ''], ['Threats to life safety now', ''], ['Field incident commanders and what they need', ''], ['Resources committed and still available', ''], ['Weather and what is coming', '']] },
  { id: 'admin', leg: 'initial', kind: 'meeting', short: 'Policy group briefing', title: 'Policy group briefing', alias: 'Agency administrator briefing', at: 1 * H, dur: 30, chair: DIR,
    attend: [EMD, 'Policy Group Member', DIR, 'Legal Advisor', PIO],
    agenda: [['Situation and what is at risk', DIR], ['Policy, priorities and limits for the response', EMD], ['Local disaster declaration: needed now or soon?', 'Legal Advisor'], ['Spending authority and cost tracking', EMD], ['Public messaging and who speaks', PIO], ['How and when the policy group will be updated', DIR]],
    out: 'Direction from the policy group; a decision on a local disaster declaration' },
  { id: 'brief201', leg: 'initial', kind: 'meeting', short: 'Incident briefing (201)', title: 'Incident briefing (ICS 201)', at: 1.5 * H, dur: 30, chair: DIR,
    attend: CGS,
    agenda: [['Situation: map and summary', SITL], ['Objectives so far and actions taken', DIR], ['Current organization', DIR], ['Resources ordered, en route and on hand', RESL], ['Safety concerns', SOFR], ['Next steps and the meeting schedule', PSC]],
    out: 'ICS 201', forms: ['201'] },
  { id: 'initial', leg: 'initial', kind: 'meeting', short: 'Initial EOC command meeting', title: 'Initial EOC command meeting', alias: 'Initial unified command meeting', at: 2 * H, dur: 30, chair: DIR,
    attend: [DIR, DEP, EMD, LOFR, 'Agency Representative', PSC],
    agenda: [['Who is in command at the EOC and how agencies share decisions', DIR], ['Jurisdictional and agency priorities and limits', 'Agency Representative'], ['Operational Period length and start time', PSC], ['EOC organization and who fills it', DIR], ['Where the EOC, staging and facilities are', LSC]],
    out: 'Operational Period, organization and meeting schedule set' },
  { id: 'objectives', kind: 'meeting', short: 'Objectives meeting', title: 'Objectives meeting', at: 0.12, dur: 30, chair: DIR,
    attend: [DIR, DEP, PSC, EMD],
    agenda: [['Progress against this period\'s objectives', PSC], ['Direction and priorities from the policy group', EMD], ['Objectives for the next period', DIR], ['Key decisions, limits and constraints', DIR], ['Tasks for command and general staff', DIR], ['Confirm the meeting schedule', PSC]],
    out: 'Objectives for the next period (ICS 202)', forms: ['202'] },
  { id: 'cgs', kind: 'meeting', short: 'Command & general staff', title: 'Command and general staff meeting', alias: 'Strategy meeting', at: 0.22, dur: 45, chair: DIR,
    attend: [...CGS, 'Agency Representative'],
    agenda: [['Situation update', SITL], ['Objectives and priorities for the next period', DIR], ['Strategies: how each objective will be met', OSC], ['Resource, logistics and cost issues', LSC], ['Information each section needs from the others', PSC], ['Direction and assignments to staff', DIR]],
    out: 'Agreed strategies and staff assignments' },
  { id: 'prepTactics', kind: 'work', short: 'Prepare for tactics', title: 'Preparing for the tactics meeting', at: 0.3,
    agenda: [['Draft work assignments by branch, group or ESF (ICS 215 worksheet)', OSC], ['Safety analysis of the draft assignments (ICS 215A)', SOFR], ['Situation and resource status ready to present', SITL], ['Resources on hand and coming', RESL]],
    out: 'Draft assignments and safety analysis' },
  { id: 'tactics', kind: 'meeting', short: 'Tactics meeting', title: 'Tactics meeting', at: 0.42, dur: 45, chair: OSC,
    attend: [OSC, PSC, LSC, SOFR, RESL, SITL],
    agenda: [['Objectives for the next period', PSC], ['Situation and resources', SITL], ['Work assignments by branch, group or ESF', OSC], ['Resource needs and shortfalls: what to request', RESL], ['Safety analysis', SOFR], ['Support: communications, supply, facilities', LSC]],
    out: 'Assignments (ICS 204) and resource requests', forms: ['204'] },
  { id: 'prepPlanning', kind: 'work', short: 'Prepare for planning', title: 'Preparing for the planning meeting', at: 0.5,
    agenda: [['Order the resources the tactics meeting found short', LSC], ['Update maps, displays and the situation summary', SITL], ['Draft the organization for the next period (ICS 203, 207)', RESL], ['Communications, medical and safety plans in draft', LSC], ['Cost to date and projected', FSC]],
    out: 'Plan ready to present' },
  { id: 'planning', kind: 'meeting', short: 'Planning meeting', title: 'Planning meeting', at: 0.6, dur: 45, chair: PSC,
    attend: [...CGS, SITL, RESL, 'Agency Representative'],
    agenda: [['Situation briefing', SITL], ['Objectives and priorities', DIR], ['Operations plan by branch, group or ESF', OSC], ['Resources: on hand, ordered, short', RESL], ['Safety', SOFR], ['Logistics: support, communications, medical', LSC], ['Finance: cost and documentation', FSC], ['Public information', PIO], ['Partner agency issues', LOFR], ['Final input from each section', PSC], ['EOC director\'s approval of the plan', DIR], ['IAP assignments and deadline', PSC]],
    out: 'An approved plan and IAP assignments' },
  { id: 'iap', kind: 'work', short: 'IAP prep & approval', title: 'IAP preparation and approval', at: 0.8,
    agenda: [['Each section turns in its IAP pieces', PSC], ['Documentation assembles and copies the IAP', 'Documentation Unit Leader'], ['EOC director reviews and approves', DIR]],
    out: 'Approved IAP for the next period', forms: ['202', '203', '204', '205', '205A', '206', '207', '208'] },
  { id: 'briefing', kind: 'meeting', short: 'Operational Period briefing', title: 'Operational Period briefing', at: 1, dur: 30, chair: PSC, everyone: true,
    attend: [...CGS, 'Agency Representative'],
    agenda: [['Opening and agenda', PSC], ['EOC director\'s remarks', DIR], ['Objectives and changes from the last period', PSC], ['Situation and weather', SITL], ['Assignments by branch, group or ESF', OSC], ['Safety message', SOFR], ['Logistics and communications', LSC], ['Finance', FSC], ['Public information', PIO], ['Partner agencies', LOFR], ['Closing', DIR]],
    out: 'Everyone coming on knows the plan' },
  { id: 'execute', kind: 'ongoing', short: 'Execute & assess', title: 'Execute the plan and assess progress' },
];
export const STEP = Object.fromEntries(STEPS.map(s => [s.id, s]));
export const CYCLE = STEPS.filter(s => !s.leg && s.kind !== 'ongoing');
export const INITIAL = STEPS.filter(s => s.leg === 'initial');

const round15 = (t) => Math.round(t / (15 * M)) * 15 * M;
/**
 * When each step happens in a period. In the first period the initial leg
 * runs from the incident start and the cycle fits in the time after it.
 */
export function scheduleTimes(period, { first = false, incidentStart } = {}) {
  const ps = Date.parse(period.start), pe = Date.parse(period.end);
  const out = {};
  let from = ps;
  if (first) {
    const t0 = Math.min(Number.isFinite(incidentStart) ? incidentStart : ps, ps);
    for (const s of INITIAL) out[s.id] = s.kind === 'step' ? t0 : round15(t0 + s.at);
    from = Math.max(ps, round15(t0 + 2.5 * H));
  }
  for (const s of CYCLE) out[s.id] = s.id === 'briefing' ? pe : round15(from + (pe - from) * s.at);
  return out;
}
/** When a work period is due: the time of the next meeting. */
export function dueOf(stepId, times) {
  const i = STEPS.findIndex(s => s.id === stepId);
  const nx = STEPS.slice(i + 1).find(s => s.kind === 'meeting' && times[s.id] != null);
  return nx ? times[nx.id] : null;
}

/** Make sure a period has its meetings, and keep untouched ones in step with the period's times. */
export function ensureSchedule(inc, period, { first = false } = {}) {
  const times = scheduleTimes(period, { first, incidentStart: Date.parse(inc.startedAt || inc.createdAt) });
  const have = store.list('meetings', m => m.periodId === period.id);
  const add = [], fix = [];
  for (const s of STEPS) {
    if (times[s.id] == null) continue;
    const m = have.find(x => x.step === s.id);
    const at = new Date(times[s.id]).toISOString();
    if (!m) add.push({ incidentId: inc.id, periodId: period.id, step: s.id, at, dur: s.dur || 0, location: '', status: 'scheduled', auto: true, done: [], notes: '', exercise: !!inc.exercise });
    else if (m.auto && m.status === 'scheduled' && m.at !== at) fix.push({ id: m.id, at });
  }
  if (add.length) store.putMany('meetings', add);
  if (fix.length) store.putMany('meetings', fix);
  return store.list('meetings', m => m.periodId === period.id);
}
/** The step the team is on: the first one in order not yet held or skipped; the cycle ends in "execute". */
export function currentStep(meetings) {
  for (const s of STEPS) {
    const m = meetings.find(x => x.step === s.id);
    if (m && m.status === 'scheduled') return s.id;
  }
  return 'execute';
}
/** Name for a seat from an org chart list ({position, name}). */
export function holderOf(org, pos) {
  if (!pos) return '';
  return org.filter(o => o.position === pos && o.name).map(o => o.name).join(', ');
}

/** A calendar file (.ics) for the meetings given. */
export function toICS(meetings, { incName = '', location = '' } = {}) {
  const z = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = (s) => String(s || '').replace(/[\\;,]/g, c => `\\${c}`).replace(/\n/g, '\\n');
  const ev = meetings.filter(m => STEP[m.step]?.kind === 'meeting' && m.status !== 'skipped').map(m => {
    const s = STEP[m.step], end = new Date(Date.parse(m.at) + (m.dur || s.dur || 30) * M).toISOString();
    return ['BEGIN:VEVENT', `UID:${m.id}@emtoolkit`, `DTSTAMP:${z(new Date().toISOString())}`, `DTSTART:${z(m.at)}`, `DTEND:${z(end)}`,
      `SUMMARY:${esc(`${incName ? `${incName}: ` : ''}${s.title}`)}`, `LOCATION:${esc(m.location || location)}`,
      `DESCRIPTION:${esc(s.agenda.map((a, i) => `${i + 1}. ${a[0]}${a[1] ? ` (${a[1]})` : ''}`).join('\n'))}`, 'END:VEVENT'].join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EM Toolkit//Planning P//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
}
