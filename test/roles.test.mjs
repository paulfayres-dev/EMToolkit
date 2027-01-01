// Roles: Developer, Agency Admin, Agency User with custom roles (js/rolelib.js, server change 0013).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../js/rolelib.js';

const m = (role, custom_role = null, kind = '') => ({ role, status: 'active', custom_role, agency: { kind } });
const logi = { id: 'r1', name: 'Logistics', home: 'member', perms: { incidents: 'view', equipment: 'edit', resources: 'none' } };

// Levels
assert.equal(R.levelIn(m('admin'), 'wildland'), 'edit', 'admin changes every area');
assert.equal(R.levelIn(m('editor'), 'damage'), 'edit', 'agency user without a custom role changes every area');
assert.equal(R.levelIn(m('viewer'), 'damage'), 'view', 'view only views every area');
assert.equal(R.levelIn(m('partner'), 'incidents'), 'none', 'partners are separate');
assert.equal(R.levelIn(m('editor', logi), 'incidents'), 'view');
assert.equal(R.levelIn(m('editor', logi), 'equipment'), 'edit');
assert.equal(R.levelIn(m('editor', logi), 'resources'), 'none');
assert.equal(R.levelIn(m('editor', logi), 'wildland'), 'none', 'an area the role leaves out is none');
assert.equal(R.levelIn({ ...m('admin'), status: 'pending' }, 'incidents'), 'none', 'pending has nothing');
assert.equal(R.levelIn(null, 'incidents'), 'none');
assert.ok(R.canEdit(m('editor', logi), 'equipment') && !R.canEdit(m('editor', logi), 'incidents') && R.canView(m('editor', logi), 'incidents'));

// Labels, in the order the user asked: Developer, Agency Admin, Agency User
assert.deepEqual(R.VIEW_AS.map(v => v.label), ['Developer', 'Agency Admin', 'Agency User']);
assert.equal(R.roleLabel(m('admin'), { developer: true }), 'Developer', 'a developer is shown as Developer, not an agency role');
assert.equal(R.roleLabel(m('admin')), 'Agency Admin');
assert.equal(R.roleLabel(m('editor')), 'Agency User');
assert.equal(R.roleLabel(m('viewer')), 'Agency User, view only');
assert.equal(R.roleLabel(m('editor', logi)), 'Agency User: Logistics');

// Home focus
assert.equal(R.homeFocus(m('admin', null, 'em')), 'em');
assert.equal(R.homeFocus(m('admin', null, 'fire')), 'fm');
assert.equal(R.homeFocus(m('admin', null, 'business')), 'admin');
assert.equal(R.homeFocus(m('editor')), 'member');
assert.equal(R.homeFocus(m('editor', { ...logi, home: 'em' })), 'em', 'a custom role sets the home');

// Drafts and checks
const d = R.roleDraft({ name: '  PIO ', perms: { incidents: 'edit', bogus: 'edit', wildland: 'owner' } });
assert.equal(d.name, 'PIO'); assert.equal(d.perms.incidents, 'edit'); assert.equal(d.perms.wildland, 'none'); assert.ok(!('bogus' in d.perms));
assert.equal(Object.keys(d.perms).length, R.AREAS.length);
assert.match(R.roleProblem({ name: '' }), /name/);
assert.match(R.roleProblem({ name: 'x'.repeat(41) }), /40/);
assert.match(R.roleProblem({ name: 'logistics' }, [logi]), /already/);
assert.equal(R.roleProblem({ id: 'r1', name: 'Logistics' }, [logi]), '', 'renaming a role to itself is fine');

// The areas match the server's list (0013)
const sql = readFileSync(new URL('../supabase/migrations/0013_custom_roles.sql', import.meta.url), 'utf8');
const list = sql.match(/if k not in \(([^)]+)\)/)[1].match(/'([a-z]+)'/g).map(s => s.slice(1, -1));
assert.deepEqual(list.sort(), R.AREAS.map(a => a.k).sort(), 'area list matches the server');

// No page decides editing by the old admin/editor list any more
for (const f of ['aar', 'equipment', 'intake', 'inventory', 'plans', 'readiness', 'structures', 'volunteers', 'facilities', 'wfcloud', 'wfmsmigrate']) {
  const s = readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8');
  assert.ok(!/\['admin', 'editor'\]\.includes/.test(s), `${f}.js uses the area check`);
}
console.log('roles tests passed');
