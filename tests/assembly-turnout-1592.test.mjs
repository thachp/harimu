/** #1592 (docs §9.5): closed counted Assembly midterm results publish verified-human turnout from the #609 caption, derived on read, never stored.
 *  Reuses turnoutShare and presidentialTurnoutDenominator from #1576 (integer percent, 100% cap, same tenure / activity / dormancy gates; preview testers out).
 *  Attaches only on kindle-assembly-midterm-* / tier1-human-v1, never the account-preview PoC. Flag-off payloads stay byte-identical and do not scan citizens. No migration. SQLite + PGlite. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime as fixtureRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const rt = await fixtureRuntime(); after(() => rt.close());
const { turnoutShare } = await rt.importModule('lib/kindle-presidential-turnout.ts');
const { resultsCaption } = await rt.importModule('lib/kindle-certification-copy.ts');
const { DORMANCY_DAYS } = await rt.importModule('lib/dormancy-rules.ts');
const { assemblyElectionId } = await rt.importModule('lib/assembly.ts');
const localRuntime = (options = {}) => fixtureRuntime({ ballotPrivacyReady: true, ...options });
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const flagOn = (r) => r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED', 'true');
const DAY = 86_400, W = 72 * 3600, PARTY = 'steady-hand';
const vote = (r, user, electionId = assemblyElectionId) => r.call('assembly', user, { action: 'vote', electionId, requestId: randomUUID(), partyId: PARTY });
async function citizen(r, user, { idleSeconds = 0, ageSeconds = 40 * DAY, lastActive = undefined, nation = 'kindle' } = {}) {
  const created = new Date(r.now - ageSeconds * 1000).toISOString();
  const active = lastActive === undefined ? new Date(r.now - idleSeconds * 1000).toISOString() : lastActive;
  const row = await r.db.prepare('SELECT clerk_user_id FROM citizens WHERE clerk_user_id=?').bind(user).first();
  if (row) await r.db.prepare('UPDATE citizens SET nation_id=?, created_at=?, last_active_at=? WHERE clerk_user_id=?').bind(nation, created, active, user).run();
  else await r.db.prepare('INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at,last_active_at) VALUES (?,?,?,18,0,\'Good standing\',?,?,?)').bind(user, nation, `Private ${user}`, created, created, active).run();
  if (nation === 'kindle') eligible(r, user);
}
async function midterm(r, { turnout = true } = {}) {
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED', turnout ? 'true' : 'false');
  const open = Math.floor(r.now / 1000);
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(open));
  return open;
}
async function closeWindow(r, open) {
  r.setNow((open + W + 5) * 1000);
}

test('#1592 share and caption: reuse #1576 turnoutShare and the #609 line; the Assembly ballot formats the payload only', () => {
  assert.equal(turnoutShare(1, 2), '50%');
  assert.equal(turnoutShare(3, 1), '100%', 'capped at 100');
  assert.equal(turnoutShare(0, 0), '0%');
  assert.equal(resultsCaption.turnout, 'Verified-human turnout: {turnout}');
  assert.match(readFileSync('app/assembly-ballot.tsx', 'utf8'), /turnoutCaption\.turnout\.replace\('\{turnout\}', result\.turnout\)/);
  assert.doesNotMatch(readFileSync('app/assembly-ballot.tsx', 'utf8'), /from '@\/lib\/kindle-presidential-turnout'|from '\.\.\/lib\/kindle-presidential-turnout'/);
});

test('#1592 mutants: each of the five is caught', () => {
  const cases = [
    { file: 'app/api/assembly/route.ts', find: 'if (!assemblyTurnoutEnabled(env)) return snapshot;', replace: 'if (false && !assemblyTurnoutEnabled(env)) return snapshot;', pattern: 'flag off: closed midterm has no turnout key' },
    { file: 'app/api/assembly/route.ts', find: "snapshot.scope !== 'tier1' || !snapshot.id.startsWith('kindle-assembly-midterm-')", replace: "false && (snapshot.scope !== 'tier1' || !snapshot.id.startsWith('kindle-assembly-midterm-'))", pattern: 'account-preview PoC never gets a turnout key' },
    { file: 'app/api/assembly/route.ts', find: "if (snapshot.status !== 'closed' || !snapshot.result || snapshot.scope !== 'tier1' || !snapshot.id.startsWith('kindle-assembly-midterm-')) return snapshot;", replace: "if (true || snapshot.status !== 'closed' || !snapshot.result || snapshot.scope !== 'tier1' || !snapshot.id.startsWith('kindle-assembly-midterm-')) return snapshot;", pattern: 'closed midterm publishes turnout' },
    { file: 'lib/kindle-presidential-turnout.ts', find: "if (status === 'dormant' || status === 'archived') continue;", replace: "if (status === 'archived') continue;", pattern: 'Dormant excluded when the activity gate is off' },
    { file: 'lib/kindle-presidential-turnout.ts', find: "SELECT clerk_user_id, created_at FROM citizens WHERE nation_id='kindle'", replace: 'SELECT clerk_user_id, created_at FROM citizens', pattern: 'other-nation citizens stay out' },
  ];
  assert.equal(cases.length, 5);
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/assembly-turnout-1592.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 80)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1592 (${backend}) open midterm stays byte-identical; closed midterm publishes turnout; stored result_json has no turnout key`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    await citizen(r, 'alice'); await citizen(r, 'bob');
    const opened = await r.call('assembly', 'alice');
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    assert.equal(opened.data.status, 'open'); assert.equal(opened.data.scope, 'tier1');
    assert.equal(opened.data.result, null); assert.equal(Object.hasOwn(opened.data, 'turnout'), false);
    assert.equal((await vote(r, 'alice', opened.data.id)).status, 200);
    const stillOpen = await r.call('assembly', 'alice');
    assert.equal(stillOpen.data.status, 'open');
    assert.equal(stillOpen.data.result, null, 'open midterm stays byte-identical');
    assert.equal(Object.hasOwn(stillOpen.data.result ?? {}, 'turnout'), false);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob');
    await r.call('world', null); await r.call('world', null);
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    assert.equal(closed.data.status, 'closed');
    assert.ok(closed.data.result);
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', '1 of 2 eligible Kindle humans');
    const stored = await r.db.prepare('SELECT result_json FROM assembly_elections WHERE id=?').bind(closed.data.id).first();
    assert.ok(stored?.result_json);
    assert.equal(Object.hasOwn(JSON.parse(stored.result_json), 'turnout'), false, 'stored result_json has no turnout key');
  });

  test(`#1592 (${backend}) flag off: closed midterm has no turnout key and does not scan citizens`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r, { turnout: false });
    await citizen(r, 'alice'); await citizen(r, 'bob');
    assert.equal((await vote(r, 'alice')).status, 200);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob');
    await r.call('world', null); await r.call('world', null);
    const scans = [];
    const prepare = r.db.prepare.bind(r.db);
    r.db.prepare = sql => {
      if (/FROM\s+citizens\s+WHERE\s+nation_id\s*=\s*'kindle'/i.test(sql) || /^\s*SELECT\s+clerk_user_id\s*,\s*created_at/i.test(sql)) scans.push(sql);
      return prepare(sql);
    };
    const closed = await r.call('assembly', 'alice');
    r.db.prepare = prepare;
    assert.equal(closed.data.status, 'closed');
    assert.ok(closed.data.result);
    assert.equal(Object.hasOwn(closed.data.result, 'turnout'), false, 'flag-off closed midterm has no turnout key');
    assert.deepEqual(scans, [], 'flag off: denominator does not scan citizens');
  });

  test(`#1592 (${backend}) account-preview PoC never gets a turnout key, even with the flag on`, async t => {
    const r = await fixtureRuntime({ backend, accountElectionBindings: { NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_ACCOUNT_ELECTION_POC_ENABLED: 'true' } }); t.after(() => r.close());
    const open = await midterm(r);
    await citizen(r, 'alice'); await citizen(r, 'bob');
    const opened = await r.call('assembly', 'alice');
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    assert.equal(opened.data.scope, 'preview-citizen');
    assert.match(opened.data.id, /account-poc/);
    assert.equal((await vote(r, 'alice', opened.data.id)).status, 200);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob');
    await r.call('world', null); await r.call('world', null);
    const scans = [];
    const prepare = r.db.prepare.bind(r.db);
    r.db.prepare = sql => {
      if (/FROM\s+citizens\s+WHERE\s+nation_id\s*=\s*'kindle'/i.test(sql) || /^\s*SELECT\s+clerk_user_id\s*,\s*created_at/i.test(sql)) scans.push(sql);
      return prepare(sql);
    };
    const closed = await r.call('assembly', 'alice');
    r.db.prepare = prepare;
    assert.equal(closed.data.status, 'closed');
    assert.ok(closed.data.result);
    assert.equal(closed.data.scope, 'preview-citizen');
    assert.equal(Object.hasOwn(closed.data.result, 'turnout'), false, 'account-preview PoC never gets a turnout key');
    assert.deepEqual(scans, [], 'PoC close does not scan citizens for a denominator');
  });

  test(`#1592 (${backend}) Dormant excluded, Away still counts, unverified and under-tenure stay out, zero denominator is 0%`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    flagOn(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true');
    const open = await midterm(r);
    await citizen(r, 'alice', { idleSeconds: 2 * DAY, ageSeconds: 40 * DAY });
    await citizen(r, 'bob', { idleSeconds: 8 * DAY, ageSeconds: 40 * DAY }); // Away, still counts
    await citizen(r, 'dormant', { idleSeconds: (DORMANCY_DAYS.dormant + 1) * DAY, ageSeconds: 40 * DAY });
    await citizen(r, 'young', { idleSeconds: 0, ageSeconds: 7 * DAY }); // under tenure
    await citizen(r, 'unverified', { idleSeconds: 0, ageSeconds: 40 * DAY });
    r.setVerification('unverified', { userId: 'unverified', emailVerified: false, phoneVerified: false, phoneUnique: false, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    assert.equal((await vote(r, 'alice')).status, 200);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob'); eligible(r, 'dormant'); eligible(r, 'young');
    r.setVerification('unverified', { userId: 'unverified', emailVerified: false, phoneVerified: false, phoneUnique: false, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', '1 of alice+Away bob; Dormant, under-tenure and unverified are out');
  });

  test(`#1592 (${backend}) activity gate on: exactly 14 days still counts, 14 days plus one second is out`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true');
    await citizen(r, 'alice', { ageSeconds: 40 * DAY });
    await citizen(r, 'bob', { ageSeconds: 40 * DAY });
    assert.equal((await vote(r, 'alice')).status, 200);
    await closeWindow(r, open);
    // Idle is measured at read time, after the 72h close jump, so set the activity instants against the closed clock.
    await citizen(r, 'alice', { idleSeconds: 14 * DAY, ageSeconds: 40 * DAY });
    await citizen(r, 'bob', { idleSeconds: 14 * DAY + 1, ageSeconds: 40 * DAY });
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.data.result.turnout, '100%', 'exactly 14 days still counts; 14 days plus one second is out');
  });

  test(`#1592 (${backend}) activity gate off: idle past 14 days still counts when either flag is off`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'false');
    await citizen(r, 'alice', { idleSeconds: 20 * DAY, ageSeconds: 40 * DAY });
    await citizen(r, 'bob', { idleSeconds: 20 * DAY, ageSeconds: 40 * DAY });
    assert.equal((await vote(r, 'alice')).status, 200);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob');
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.data.result.turnout, '50%', 'activity gate off: idle past 14 days still counts');
  });

  test(`#1592 (${backend}) Dormant excluded when the activity gate is off`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'false');
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    await citizen(r, 'alice'); await citizen(r, 'bob');
    await citizen(r, 'ian', { idleSeconds: 0, ageSeconds: 40 * DAY });
    assert.equal((await vote(r, 'alice')).status, 200);
    await closeWindow(r, open);
    await citizen(r, 'alice', { idleSeconds: 0, ageSeconds: 40 * DAY });
    await citizen(r, 'bob', { idleSeconds: 0, ageSeconds: 40 * DAY });
    await citizen(r, 'ian', { idleSeconds: DORMANCY_DAYS.dormant * DAY, ageSeconds: 40 * DAY });
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', 'Dormant excluded'); // activity off (tenure off); 1/2, not 1/3
  });

  test(`#1592 (${backend}) other-nation citizens stay out of the denominator`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    await citizen(r, 'alice'); await citizen(r, 'bob');
    await citizen(r, 'cara', { idleSeconds: 0, ageSeconds: 40 * DAY });
    await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='cara'").run();
    assert.equal((await vote(r, 'alice')).status, 200);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob'); eligible(r, 'cara');
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', 'other-nation citizens stay out');
  });

  test(`#1592 (${backend}) turnout is capped at 100% when the denominator shrinks below humanBallots`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    await citizen(r, 'alice'); await citizen(r, 'bob');
    assert.equal((await vote(r, 'alice')).status, 200);
    assert.equal((await vote(r, 'bob')).status, 200);
    await closeWindow(r, open);
    eligible(r, 'alice'); eligible(r, 'bob');
    await citizen(r, 'bob', { idleSeconds: (DORMANCY_DAYS.dormant + 1) * DAY, ageSeconds: 40 * DAY });
    eligible(r, 'bob');
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.data.result.humanBallots, 2);
    assert.equal(closed.data.result.turnout, '100%', 'capped at 100 when denom shrinks below humanBallots');
  });

  test(`#1592 (${backend}) preview testers are not in the counted midterm denominator; 0 of 0 is 0%`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = await midterm(r);
    // Fixture citizens stay unverified / not counted-actions-eligible. Tick while open so the election row exists, then close with zero ballots.
    await r.call('world', null); await r.call('world', null);
    await closeWindow(r, open);
    await r.call('world', null); await r.call('world', null);
    const closed = await r.call('assembly', 'alice');
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    assert.equal(closed.data.status, 'closed');
    assert.equal(closed.data.result.humanBallots, 0);
    assert.equal(closed.data.result.turnout, '0%');
  });
}
