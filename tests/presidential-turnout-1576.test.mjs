/** #1576 (docs §9.5): closed presidential results publish verified-human turnout from the #609 caption, derived on read, never stored.
 *  Numerator is humanBallots. Denominator is Kindle humans eligible for a counted vote (vote-route gates; preview testers out), excluding Dormant and Archived when dormancy is on (Away counts).
 *  `{turnout}` is an integer percent (`50%`) capped at 100% via max(denominator, numerator); a zero denominator is `0%`. Flag-off (certification) payloads stay byte-identical and do not scan citizens. No new flag, no migration. SQLite + PGlite. Mutants run in mutantTree() copies only. */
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
const localRuntime = (options = {}) => fixtureRuntime({ presidentialCalendar: true, ballotPrivacyReady: true, ...options });
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const certify = (r) => r.setFixtureEnv('HARIMU_KINDLE_CERTIFICATION_ENABLED', 'true');
const DAY = 86_400;
const vote = async (r, user) => { const { candidateIds, electionId } = await r.importModule('lib/elections.ts'); return r.call('election', user, { action: 'vote', electionId, requestId: randomUUID(), ranking: candidateIds }); };
async function citizen(r, user, { idleSeconds = 0, ageSeconds = 40 * DAY, lastActive = undefined } = {}) {
  const created = new Date(r.now - ageSeconds * 1000).toISOString();
  const active = lastActive === undefined ? new Date(r.now - idleSeconds * 1000).toISOString() : lastActive;
  const row = await r.db.prepare('SELECT clerk_user_id FROM citizens WHERE clerk_user_id=?').bind(user).first();
  if (row) await r.db.prepare('UPDATE citizens SET created_at=?, last_active_at=? WHERE clerk_user_id=?').bind(created, active, user).run();
  else await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at,last_active_at) VALUES (?,'kindle',?,18,0,'Good standing',?,?,?)").bind(user, `Private ${user}`, created, created, active).run();
  eligible(r, user);
}

test('#1576 share: integer percent, nearest whole, zero denominator is 0%, capped at 100%', () => {
  assert.equal(turnoutShare(4, 8), '50%');
  assert.equal(turnoutShare(1, 3), '33%');
  assert.equal(turnoutShare(2, 3), '67%');
  assert.equal(turnoutShare(0, 8), '0%');
  assert.equal(turnoutShare(0, 0), '0%');
  assert.equal(turnoutShare(4, 0), '0%');
  assert.equal(turnoutShare(3, 1), '100%', 'capped at 100');
  assert.equal(turnoutShare(3, 2), '100%', 'capped at 100');
  assert.equal(turnoutShare(4, 4), '100%');
  assert.equal(resultsCaption.turnout, 'Verified-human turnout: {turnout}');
  assert.match(readFileSync('app/ranked-ballot.tsx', 'utf8'), /resultsCaption\.turnout\.replace\('\{turnout\}',snapshot\.result\.turnout\)/);
});

test('#1576 mutants: each of the eleven is caught', () => {
  const cases = [
    { file: 'lib/kindle-presidential-turnout.ts', find: "if (!Number.isSafeInteger(humanBallots) || humanBallots < 0 || !Number.isSafeInteger(denominator) || denominator <= 0) return '0%';", replace: "if (!Number.isSafeInteger(humanBallots) || humanBallots < 0 || !Number.isSafeInteger(denominator) || denominator < 0) return '0%';", pattern: 'zero denominator is 0%' },
    { file: 'lib/kindle-presidential-turnout.ts', find: 'return `${Math.round((100 * humanBallots) / Math.max(denominator, humanBallots))}%`;', replace: 'return `${Math.floor((100 * humanBallots) / Math.max(denominator, humanBallots))}%`;', pattern: 'nearest whole' },
    { file: 'lib/kindle-presidential-turnout.ts', find: 'return `${Math.round((100 * humanBallots) / Math.max(denominator, humanBallots))}%`;', replace: 'return `${Math.round((100 * humanBallots) / denominator)}%`;', pattern: 'capped at 100' },
    { file: 'lib/kindle-presidential-turnout.ts', find: "if (status === 'dormant' || status === 'archived') continue;", replace: "if (status === 'archived') continue;", pattern: 'Dormant excluded' },
    { file: 'lib/kindle-presidential-turnout.ts', find: "if (status === 'dormant' || status === 'archived') continue;", replace: "if (status === 'away' || status === 'dormant' || status === 'archived') continue;", pattern: 'Away still counts' },
    { file: 'lib/kindle-presidential-turnout.ts', find: 'if (!(await readVerification(row.clerk_user_id, undefined, nowMs)).countedActionsEligible) continue;', replace: 'if (false && !(await readVerification(row.clerk_user_id, undefined, nowMs)).countedActionsEligible) continue;', pattern: 'preview testers' },
    { file: 'app/api/election/route.ts', find: 'if(!certified.result)return certified;', replace: 'if(true||!certified.result)return certified;', pattern: 'closed result publishes turnout' },
    { file: 'lib/kindle-presidential-turnout.ts', find: "SELECT clerk_user_id, created_at FROM citizens WHERE nation_id='kindle'", replace: 'SELECT clerk_user_id, created_at FROM citizens', pattern: 'other-nation citizens stay out' },
    { file: 'lib/kindle-presidential-turnout.ts', find: 'const dormancyOn = dormancyEnabled(env);', replace: 'const dormancyOn = true;', pattern: 'dormancy flag off' },
    { file: 'lib/kindle-presidential-turnout.ts', find: 'if (voterActivityApplies(env, row.clerk_user_id) && !voterActivity(row.last_active_at, nowSeconds).eligible) continue;', replace: 'if (false && voterActivityApplies(env, row.clerk_user_id) && !voterActivity(row.last_active_at, nowSeconds).eligible) continue;', pattern: '14 days plus one second is out' },
    { file: 'lib/kindle-presidential-turnout.ts', find: 'if (voterActivityApplies(env, row.clerk_user_id) && !voterActivity(row.last_active_at, nowSeconds).eligible) continue;', replace: 'if ((true || voterActivityApplies(env, row.clerk_user_id)) && !voterActivity(row.last_active_at, nowSeconds).eligible) continue;', pattern: 'activity gate off' },
  ];
  assert.equal(cases.length, 11);
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/presidential-turnout-1576.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 80)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1576 (${backend}) open ballot stays byte-identical; closed result publishes turnout; stored result_json has no turnout key`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    eligible(r, 'alice'); eligible(r, 'bob');
    const open = await r.call('election', 'alice'); assert.equal(open.data.result, null); assert.equal(open.data.status, 'open');
    assert.equal((await vote(r, 'alice')).status, 200);
    const stillOpen = await r.call('election', 'alice');
    assert.equal(stillOpen.data.result, null, 'open ballot stays byte-identical');
    assert.equal(Object.hasOwn(stillOpen.data, 'turnout'), false);
    r.setNow(stillOpen.data.closesAt * 1000);
    eligible(r, 'alice'); eligible(r, 'bob'); // refresh fixture evidence; a live provider would return a fresh checkedAt
    await (await r.importModule('lib/world-simulation.ts')).advanceWorld(r.db, Math.floor(r.now / 1000));
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.status, 'closed');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', 'closed result publishes turnout'); // alice voted; alice+bob are eligible
    const stored = JSON.parse((await r.db.prepare('SELECT result_json FROM civic_elections WHERE id=?').bind(stillOpen.data.id).first()).result_json);
    assert.equal(Object.hasOwn(stored, 'turnout'), false, 'stored result_json has no turnout key');
  });

  test(`#1576 (${backend}) flag off: closed payload has no turnout key and does not scan citizens`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv('HARIMU_KINDLE_CERTIFICATION_ENABLED', 'false');
    eligible(r, 'alice'); eligible(r, 'bob');
    assert.equal((await vote(r, 'alice')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    eligible(r, 'alice'); eligible(r, 'bob');
    await (await r.importModule('lib/world-simulation.ts')).advanceWorld(r.db, Math.floor(r.now / 1000));
    const scans = [];
    const prepare = r.db.prepare.bind(r.db);
    r.db.prepare = sql => {
      if (/FROM\s+citizens\s+WHERE\s+nation_id\s*=\s*'kindle'/i.test(sql) || /^\s*SELECT\s+clerk_user_id\s*,\s*created_at/i.test(sql)) scans.push(sql);
      return prepare(sql);
    };
    const closed = await r.call('election', 'alice');
    r.db.prepare = prepare;
    assert.equal(closed.data.status, 'closed');
    assert.ok(closed.data.result);
    assert.equal(Object.hasOwn(closed.data.result, 'turnout'), false, 'flag-off closed payload has no turnout key');
    assert.deepEqual(scans, [], 'flag off: denominator does not scan citizens');
  });

  test(`#1576 (${backend}) Dormant excluded, Away still counts, unverified and under-tenure stay out, zero denominator is 0%`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true');
    // 10 verified, tenured Kindle humans; ian Dormant and jane Archived are out; hank is Away and stays in. 4 ballots / 8 eligible = 50%.
    for (const user of ['alice', 'bob', 'cara', 'dani', 'erin', 'frank', 'gina', 'hank', 'ian', 'jane']) await citizen(r, user, { idleSeconds: 0 });
    await citizen(r, 'hank', { idleSeconds: DORMANCY_DAYS.away * DAY }); // Away still counts
    await citizen(r, 'ian', { idleSeconds: DORMANCY_DAYS.dormant * DAY }); // Dormant excluded
    await citizen(r, 'jane', { idleSeconds: DORMANCY_DAYS.archived * DAY });
    for (const user of ['alice', 'bob', 'cara', 'dani']) assert.equal((await vote(r, user)).status, 200, user);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    for (const user of ['alice', 'bob', 'cara', 'dani', 'erin', 'frank', 'gina', 'hank', 'ian', 'jane']) eligible(r, user);
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 4);
    assert.equal(closed.data.result.turnout, '50%', 'Dormant excluded');
    // An unverified extra and a too-new extra must not enter the denominator (still 4/8).
    await citizen(r, 'kid', { ageSeconds: DAY, idleSeconds: 0 });
    r.setVerification('ghost', { userId: 'ghost', emailVerified: false, phoneVerified: false, phoneUnique: false, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('ghost','kindle','Private ghost',18,0,'Good standing',?,?)").bind(new Date(r.now).toISOString(), new Date(r.now).toISOString()).run();
    assert.equal((await r.call('election', 'alice')).data.result.turnout, '50%', 'unverified and under-tenure stay out');
  });

  test(`#1576 (${backend}) Dormant excluded when the activity gate is off`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'false');
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: 0 });
    await citizen(r, 'ian', { idleSeconds: DORMANCY_DAYS.dormant * DAY });
    assert.equal((await vote(r, 'alice')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: 0 });
    await citizen(r, 'ian', { idleSeconds: DORMANCY_DAYS.dormant * DAY });
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', 'Dormant excluded'); // activity off (tenure off); 1/2, not 1/3
  });

  test(`#1576 (${backend}) other-nation citizens stay out of the denominator`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    eligible(r, 'alice'); eligible(r, 'bob');
    await citizen(r, 'cara', { idleSeconds: 0 });
    await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='cara'").run();
    assert.equal((await vote(r, 'alice')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    eligible(r, 'alice'); eligible(r, 'bob'); eligible(r, 'cara');
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', 'other-nation citizens stay out');
  });

  test(`#1576 (${backend}) dormancy flag off: idle last_active_at does not shrink the denominator`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'false');
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: DORMANCY_DAYS.archived * DAY });
    assert.equal((await vote(r, 'alice')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    eligible(r, 'alice'); eligible(r, 'bob');
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', 'dormancy flag off');
  });


  test(`#1576 (${backend}) activity gate on: exactly 14 days still counts, 14 days plus one second is out`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: 0 });
    await citizen(r, 'cara', { idleSeconds: 0 });
    assert.equal((await vote(r, 'alice')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    await citizen(r, 'alice', { idleSeconds: 14 * DAY });
    await citizen(r, 'bob', { idleSeconds: 14 * DAY });
    await citizen(r, 'cara', { idleSeconds: 14 * DAY });
    const atBoundary = await r.call('election', 'alice');
    assert.equal(atBoundary.data.result.humanBallots, 1);
    assert.equal(atBoundary.data.result.turnout, '33%', 'exactly 14 days still counts'); // 1/3
    await citizen(r, 'cara', { idleSeconds: 14 * DAY + 1 }); // still Away, but can no longer vote
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '50%', '14 days plus one second is out'); // 1/2
  });

  test(`#1576 (${backend}) activity gate off: idle past 14 days still counts when either flag is off`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'false');
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: 0 });
    assert.equal((await vote(r, 'alice')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: 14 * DAY + 1 });
    const tenureOnly = await r.call('election', 'alice');
    assert.equal(tenureOnly.data.result.humanBallots, 1);
    assert.equal(tenureOnly.data.result.turnout, '50%', 'activity gate off'); // tenure on, dormancy off
    r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'false');
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    const dormancyOnly = await r.call('election', 'alice');
    assert.equal(dormancyOnly.data.result.turnout, '50%', 'activity gate off'); // dormancy on, tenure off: bob is still Away
  });
  test(`#1576 (${backend}) turnout is capped at 100% when the denominator shrinks below humanBallots`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    certify(r);
    r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
    await citizen(r, 'alice', { idleSeconds: 0 });
    await citizen(r, 'bob', { idleSeconds: 0 });
    assert.equal((await vote(r, 'alice')).status, 200);
    assert.equal((await vote(r, 'bob')).status, 200);
    const open = await r.call('election', 'alice');
    r.setNow(open.data.closesAt * 1000);
    eligible(r, 'alice'); eligible(r, 'bob');
    await citizen(r, 'bob', { idleSeconds: DORMANCY_DAYS.dormant * DAY });
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 2);
    assert.equal(closed.data.result.turnout, '100%', 'capped at 100'); // 2 ballots / 1 remaining eligible would be 200% without the cap
  });

  test(`#1576 (${backend}) preview testers are not in the denominator; 0 of 0 is 0%`, async t => {
    const r = await localRuntime({ backend, accountElectionBindings: { NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_ACCOUNT_ELECTION_POC_ENABLED: 'true' } }); t.after(() => r.close());
    certify(r);
    // alice and bob are not Tier-1; they vote through the preview exception and must not enter the denominator.
    const view = await r.call('election', 'alice');
    assert.equal(view.data.electionEligibility.scope, 'preview-citizen');
    const { candidateIds } = await r.importModule('lib/elections.ts');
    const res = await r.call('election', 'alice', { action: 'vote', electionId: view.data.id, requestId: randomUUID(), ranking: candidateIds });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    r.setNow(view.data.closesAt * 1000);
    const closed = await r.call('election', 'alice');
    assert.equal(closed.data.result.humanBallots, 1);
    assert.equal(closed.data.result.turnout, '0%', 'preview testers'); // no Tier-1 humans in the denominator
  });
}
