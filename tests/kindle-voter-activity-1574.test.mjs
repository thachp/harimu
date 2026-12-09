/** #1574 (docs §9.2 "Logged in at least once in the last 14 real days"): reuse HARIMU_KINDLE_VOTER_TENURE_ENABLED; parent HARIMU_DORMANCY_ENABLED so last_active_at is live.
 *  Both on, Tier-1 path: presidential, Assembly and primaries votes need a heartbeat in the last 14 real days. Either flag off: no last_active_at read, payloads byte-identical.
 *  Preview-citizen exception, verification gate and QA test citizens are unchanged. No new flag, no migration. SQLite + PGlite. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime as fixtureRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, grayPackOf } from '../lib/flag-pack.mjs';

const rt = await fixtureRuntime(); after(() => rt.close());
const { kindleEligibility, voterActivity, voterActivityCopy, voterTenureCopy, KINDLE_VOTER_ACTIVITY_DAYS } = await rt.importModule('lib/kindle-eligibility.ts');
const { voterActivityApplies, kindleVoterTenureEnabled } = await rt.importModule('lib/kindle-voter-tenure.ts');
const TENURE = 'HARIMU_KINDLE_VOTER_TENURE_ENABLED';
const DORMANCY = 'HARIMU_DORMANCY_ENABLED';
const DAY = 86_400_000;
const refused = 'You can vote after you have been active in the last 14 days.';
const tenureRefusal = n => `You can vote in ${n} more ${n === 1 ? 'day' : 'days'}.`;
const localRuntime = (options = {}) => fixtureRuntime({ presidentialCalendar: true, ballotPrivacyReady: true, ...options });
const verified = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const count = async (r, table) => Number((await r.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n);
const bothOn = r => { r.setFixtureEnv(TENURE, 'true'); r.setFixtureEnv(DORMANCY, 'true'); };
/** Join `ageMs` ago and set last_active_at to `idleMs` before the fixture clock (or a raw `lastActiveAt` string, including null). */
async function agedActive(r, user, ageMs, idleMs, lastActiveAt = undefined) {
  const created = new Date(r.now - ageMs).toISOString();
  const active = lastActiveAt === undefined ? new Date(r.now - idleMs).toISOString() : lastActiveAt;
  const row = await r.db.prepare('SELECT clerk_user_id FROM citizens WHERE clerk_user_id=?').bind(user).first();
  if (row) await r.db.prepare('UPDATE citizens SET created_at=?, last_active_at=? WHERE clerk_user_id=?').bind(created, active, user).run();
  else await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at,last_active_at) VALUES (?,'kindle',?,18,0,'Good standing',?,?,?)").bind(user, `Private ${user}`, created, created, active).run();
  verified(r, user);
}
const interceptActiveReads = r => {
  const reads = []; const prepare = r.db.prepare.bind(r.db);
  r.db.prepare = sql => { if (/SELECT last_active_at FROM citizens/i.test(sql)) reads.push(sql); return prepare(sql); };
  return { reads, restore: () => { r.db.prepare = prepare; } };
};
const presidentialVote = async (r, user) => { const { candidateIds, electionId } = await r.importModule('lib/elections.ts'); return r.call('election', user, { action: 'vote', electionId, requestId: randomUUID(), ranking: candidateIds }); };

test('#1574 rule: exactly 14 d is allowed, 14 d plus one second is refused, 10 d is allowed, missing, unparsable and future last_active_at fail closed', () => {
  const now = Date.UTC(2026, 11, 2, 12) / 1000, at = ms => new Date(now * 1000 - ms).toISOString();
  assert.equal(KINDLE_VOTER_ACTIVITY_DAYS, 14);
  assert.deepEqual(voterActivity(at(14 * DAY), now), { eligible: true }, 'exactly 14 d is allowed');
  assert.deepEqual(voterActivity(at(14 * DAY + 1000), now), { eligible: false }, '14 d plus one second is refused');
  assert.deepEqual(voterActivity(at(10 * DAY), now), { eligible: true }, '10 d idle is allowed');
  assert.deepEqual(voterActivity(at(20 * DAY), now), { eligible: false }, '20 d idle is refused');
  assert.deepEqual(voterActivity(at(0), now), { eligible: true }, 'just now');
  assert.deepEqual(voterActivity(at(-DAY), now), { eligible: false }, 'a future last_active_at fails closed');
  for (const bad of [null, undefined, '', 'not a date', 42, {}]) assert.deepEqual(voterActivity(bad, now), { eligible: false }, String(bad));
  assert.deepEqual(voterActivity(at(DAY), Number.NaN), { eligible: false }, 'fail closed');
  assert.equal(voterActivityCopy.proposal, true);
  assert.equal(voterActivityCopy.refused, refused);
});

test('#1574 helper: activity only on the Tier-1 path, verification refuses first, tenure refuses before activity, no activity keeps today\'s keys', () => {
  const denied = { tier: 0, countedActionsEligible: false, status: 'required', reason: 'Verify first.' }, ok = { tier: 1, countedActionsEligible: true, status: 'eligible', reason: 'Your account is verified.' };
  const young = { eligible: false, daysRemaining: 3 }, old = { eligible: true, daysRemaining: 0 };
  const stale = { eligible: false }, fresh = { eligible: true };
  assert.deepEqual(kindleEligibility(ok, { on: false, reason: 'p' }, old, stale), { eligible: false, scope: 'tier1', reason: refused, verification: ok, tenure: old, activity: stale });
  assert.deepEqual(kindleEligibility(ok, { on: false, reason: 'p' }, young, stale), { eligible: false, scope: 'tier1', reason: tenureRefusal(3), verification: ok, tenure: young, activity: stale }, 'tenure refuses before activity');
  assert.deepEqual(kindleEligibility(denied, { on: false, reason: 'p' }, old, stale), { eligible: false, scope: 'tier1', reason: 'Verify first.', verification: denied, tenure: old, activity: stale }, 'verification refuses first');
  assert.deepEqual(kindleEligibility(ok, { on: true, reason: 'p' }, old, stale), { eligible: true, scope: 'preview-citizen', reason: 'p', verification: ok }, 'the preview exception ignores activity');
  assert.deepEqual(kindleEligibility(ok, { on: false, reason: 'p' }, old, fresh), { eligible: true, scope: 'tier1', reason: ok.reason, verification: ok, tenure: old, activity: fresh });
  for (const none of [undefined, null]) assert.deepEqual(Object.keys(kindleEligibility(ok, { on: false, reason: 'p' }, old, none)), ['eligible', 'scope', 'reason', 'verification', 'tenure']);
  assert.equal(kindleEligibility(ok, { on: false, reason: 'p' }, old).activity, undefined);
  assert.equal(voterTenureCopy.proposal, true);
});

test('#1574 flag: activity applies only when tenure and dormancy are both exactly "true"; QA test citizens stay exempt', () => {
  const id = 'qa-1';
  for (const off of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
    assert.equal(voterActivityApplies({ [TENURE]: 'true', [DORMANCY]: off }, id), false, `dormancy ${off}`);
    assert.equal(voterActivityApplies({ [TENURE]: off, [DORMANCY]: 'true' }, id), false, `tenure ${off}`);
  }
  assert.equal(voterActivityApplies({ [TENURE]: 'true', [DORMANCY]: 'true' }, id), true);
  assert.equal(kindleVoterTenureEnabled({ [TENURE]: 'true' }), true);
  const qa = { HARIMU_QA_TEST_CITIZENS: 'true', NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_QA_TEST_CITIZEN_IDS: 'qa-1' };
  assert.equal(voterActivityApplies({ [TENURE]: 'true', [DORMANCY]: 'true', ...qa }, 'qa-1'), false, 'listed QA citizen is exempt');
  assert.equal(voterActivityApplies({ [TENURE]: 'true', [DORMANCY]: 'true', ...qa }, 'someone-else'), true);
  assert.equal(voterActivityApplies({ [TENURE]: 'true', [DORMANCY]: 'true', ...qa, NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'false' }, 'qa-1'), true, 'production build never exempts');
});

test('#1574 pack: no new flag; production stays false for tenure and dormancy', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(TENURE), 109);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VOTER_ACTIVITY_ENABLED'), -1);
  const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
  const preview = strip(readFileSync('wrangler.jsonc', 'utf8')).vars, prod = strip(readFileSync('wrangler.prod.jsonc', 'utf8')).vars;
  assert.equal(grayPackOf(preview)[TENURE], 'true'); assert.equal(grayPackOf(prod)[TENURE], 'false');
  assert.equal(preview.HARIMU_DORMANCY_ENABLED, 'true'); assert.equal(prod.HARIMU_DORMANCY_ENABLED, 'false');
});

test('#1574 mutants: each of the eight is caught', () => {
  const E = 'lib/kindle-eligibility.ts', T = 'lib/kindle-voter-tenure.ts';
  const cases = [
    { file: E, find: 'return { eligible: idle <= KINDLE_VOTER_ACTIVITY_DAYS * 86_400_000 };', replace: 'return { eligible: idle < KINDLE_VOTER_ACTIVITY_DAYS * 86_400_000 };', pattern: 'exactly 14 d is allowed' },
    { file: E, find: 'export const KINDLE_VOTER_ACTIVITY_DAYS = 14;', replace: 'export const KINDLE_VOTER_ACTIVITY_DAYS = 7;', pattern: '10 d is allowed' },
    { file: E, find: 'if (!Number.isFinite(last) || !Number.isFinite(nowSeconds)) return { eligible: false };', replace: 'if (!Number.isFinite(last) || !Number.isFinite(nowSeconds)) return { eligible: true };', pattern: 'fail closed' },
    { file: T, find: 'voterTenureApplies(env, userId) && dormancyEnabled(env)', replace: 'voterTenureApplies(env, userId)', pattern: 'activity applies only when tenure and dormancy' },
    { file: T, find: 'voterTenureApplies(env, userId) && dormancyEnabled(env)', replace: 'dormancyEnabled(env) && !qaTestCitizenAllowed(env ?? undefined, userId)', pattern: 'activity applies only when tenure and dormancy' },
    { file: 'app/api/election/route.ts', find: 'accountLevel?null:await readVoterActivity(db,bindings,userId)', replace: 'null', pattern: 'presidential' },
    { file: 'app/api/assembly/route.ts', find: 'on ? null : await readVoterActivity(db, flags, userId)', replace: 'null', pattern: 'assembly' },
    { file: 'app/api/primaries/route.ts', find: 'on ? null : await readVoterActivity(db, flags, userId)', replace: 'null', pattern: 'primaries' },
  ];
  assert.equal(cases.length, 8);
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/kindle-voter-activity-1574.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 80)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1574 (${backend}) presidential: both flags on pin the boundary; either flag off never reads last_active_at and stays byte-identical`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    await agedActive(r, 'alice', 20 * DAY, 0); await agedActive(r, 'bob', 20 * DAY, 0, null);
    const offKeys = Object.keys((await r.call('election', 'alice')).data.electionEligibility);
    assert.deepEqual(offKeys, ['eligible', 'scope', 'reason']);
    const spyOff = interceptActiveReads(r);
    assert.equal((await presidentialVote(r, 'alice')).status, 200, 'both flags off: a null last_active_at still votes');
    assert.deepEqual(spyOff.reads, [], 'both flags off: last_active_at is never read'); spyOff.restore();
    // Tenure on, dormancy off: tenure is enforced, activity is not.
    r.setFixtureEnv(TENURE, 'true');
    const spyTenure = interceptActiveReads(r);
    await agedActive(r, 'carol', 20 * DAY, 0, null); verified(r, 'carol');
    assert.equal((await presidentialVote(r, 'carol')).status, 200, 'dormancy off: null last_active_at still votes');
    assert.deepEqual(spyTenure.reads, [], 'dormancy off'); spyTenure.restore();
    r.setFixtureEnv(TENURE, undefined); r.setFixtureEnv(DORMANCY, 'true');
    const spyDorm = interceptActiveReads(r);
    await agedActive(r, 'dave', 20 * DAY, 0, null); verified(r, 'dave');
    assert.equal((await presidentialVote(r, 'dave')).status, 200, 'tenure off: null last_active_at still votes');
    assert.deepEqual(spyDorm.reads, [], 'tenure off'); spyDorm.restore();
    r.setFixtureEnv(DORMANCY, undefined);
    assert.deepEqual(Object.keys((await r.call('election', 'alice')).data.electionEligibility), offKeys, 'flags cleared: today\'s three keys');

    bothOn(r);
    const rows = async () => [await count(r, 'civic_voter_receipts'), await count(r, 'civic_anonymous_ballots')];
    const start = await rows();
    await agedActive(r, 'erin', 20 * DAY, 0, null); verified(r, 'erin');
    const missing = await presidentialVote(r, 'erin');
    assert.equal(missing.status, 403); assert.equal(missing.data.error, refused, 'fail closed');
    await agedActive(r, 'erin', 20 * DAY, 14 * DAY + 1000);
    const plus = await presidentialVote(r, 'erin'); assert.equal(plus.status, 403); assert.equal(plus.data.error, refused, '14 d plus one second is refused');
    assert.equal((await r.call('election', 'erin')).data.electionEligibility.reason, refused);
    assert.deepEqual((await r.call('election', 'erin')).data.electionEligibility.activity, { eligible: false });
    assert.deepEqual(await rows(), start, 'no receipt and no ballot row on any refusal');
    await agedActive(r, 'erin', 20 * DAY, 14 * DAY);
    assert.equal((await r.call('election', 'erin')).data.electionEligibility.eligible, true);
    assert.equal((await presidentialVote(r, 'erin')).status, 200, 'exactly 14 d is allowed');
    assert.deepEqual(await rows(), [start[0] + 1, start[1] + 1]);
  });

  test(`#1574 (${backend}) presidential: preview exception, unverified citizens, tenure-before-activity, and QA exemption`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    bothOn(r);
    const unverified = await presidentialVote(r, 'alice'); assert.equal(unverified.status, 403); assert.notEqual(unverified.data.error, refused);
    // Tenure refuses before activity: under-14-day tenure with a stale login.
    await agedActive(r, 'bob', 0, 20 * DAY); const young = await presidentialVote(r, 'bob');
    assert.equal(young.status, 403); assert.equal(young.data.error, tenureRefusal(14));
    await agedActive(r, 'qa-1', 20 * DAY, 20 * DAY); await agedActive(r, 'newbie', 20 * DAY, 20 * DAY);
    r.setFixtureEnv('HARIMU_QA_TEST_CITIZENS', 'true'); r.setFixtureEnv('HARIMU_QA_TEST_CITIZEN_IDS', 'qa-1');
    r.setFixtureEnv('NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'true');
    assert.equal((await presidentialVote(r, 'newbie')).data.error, refused, 'unlisted account is not exempt');
    assert.equal((await presidentialVote(r, 'qa-1')).status, 200, 'listed QA citizen is exempt');
  });

  test(`#1574 (${backend}) presidential: the approved preview-citizen exception is exempt`, async t => {
    const r = await localRuntime({ backend, accountElectionBindings: { NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_ACCOUNT_ELECTION_POC_ENABLED: 'true' } }); t.after(() => r.close());
    bothOn(r); await agedActive(r, 'alice', 20 * DAY, 20 * DAY);
    const view = await r.call('election', 'alice');
    assert.deepEqual(view.data.electionEligibility, { eligible: true, scope: 'preview-citizen', reason: 'Signed-in Kindle citizens may vote once in this preview PoC.' });
    const res = await r.call('election', 'alice', { action: 'vote', electionId: view.data.id, requestId: randomUUID(), ranking: (await r.importModule('lib/elections.ts')).candidateIds });
    assert.equal(res.status, 200, JSON.stringify(res.data));
  });

  test(`#1574 (${backend}) assembly: both flags on refuse a stale login with no row; exactly 14 d votes; dormancy off never reads last_active_at`, async t => {
    const r = await localRuntime({ backend, presidentialCalendar: false }); t.after(() => r.close());
    const open = Math.floor(r.now / 1000) + 3600;
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true'); r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(open)); r.setNow((open + 60) * 1000);
    const electionId = (await r.call('assembly', 'alice')).data.id;
    const vote = user => r.call('assembly', user, { action: 'vote', electionId, requestId: randomUUID(), partyId: 'steady-hand' });
    const rows = async () => [await count(r, 'assembly_voter_receipts'), await count(r, 'assembly_anonymous_ballots')];
    await agedActive(r, 'alice', 20 * DAY, 0); await agedActive(r, 'bob', 20 * DAY, 14 * DAY + 1000);
    for (const user of ['alice', 'bob']) await r.db.prepare("INSERT INTO citizen_city_locations (user_id,nation_id,home_city_id,current_city_id,updated_at) VALUES (?,'kindle','forgehaven','forgehaven',?)").bind(user, Math.floor(r.now / 1000)).run();
    assert.deepEqual(Object.keys((await r.call('assembly', 'alice')).data.eligibility), ['eligible', 'scope', 'reason', 'verification'], 'flag off: today\'s four keys');
    const spy = interceptActiveReads(r);
    r.setFixtureEnv(TENURE, 'true');
    assert.equal((await vote('alice')).status, 200, 'dormancy off: a just-active tenure still votes');
    assert.deepEqual(spy.reads, [], 'dormancy off'); spy.restore();
    const start = await rows();
    bothOn(r);
    const view = (await r.call('assembly', 'bob')).data.eligibility;
    assert.equal(view.eligible, false); assert.equal(view.reason, refused); assert.deepEqual(view.activity, { eligible: false });
    const stale = await vote('bob'); assert.equal(stale.status, 403); assert.equal(stale.data.error, refused);
    assert.deepEqual(await rows(), start, 'no receipt and no ballot row on any refusal');
    await agedActive(r, 'bob', 20 * DAY, 14 * DAY);
    assert.equal((await vote('bob')).status, 200, 'exactly 14 d is allowed');
    assert.deepEqual(await rows(), [start[0] + 1, start[1] + 1]);
  });

  test(`#1574 (${backend}) primaries: vote refused when stale, exactly 14 d votes, joining a party is not a vote`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = Math.floor(r.now / 1000) + 3600;
    r.setFixtureEnv('HARIMU_PRIMARIES_ENABLED', 'true'); r.setFixtureEnv('HARIMU_PRIMARIES_OPEN_AT', String(open));
    bothOn(r);
    await agedActive(r, 'bob', 20 * DAY, 20 * DAY);
    const joined = await r.call('primaries', 'bob', { action: 'join', partyId: 'steady-hand' }); assert.equal(joined.status, 200, 'joining a party needs no activity');
    const { hopefulIdsOf } = await r.importModule('lib/primaries.ts');
    const vote = user => r.call('primaries', user, { action: 'vote', electionId: 'kindle-primary-1', requestId: randomUUID(), ranking: hopefulIdsOf('steady-hand') });
    r.setNow((open + 60) * 1000); verified(r, 'bob'); await agedActive(r, 'bob', 20 * DAY, 20 * DAY);
    const rows = async () => [await count(r, 'primary_voter_receipts'), await count(r, 'primary_anonymous_ballots')];
    const view = (await r.call('primaries', 'bob')).data.eligibility; assert.equal(view.reason, refused); assert.equal(view.eligible, false);
    const stale = await vote('bob'); assert.equal(stale.status, 403); assert.equal(stale.data.error, refused);
    assert.deepEqual(await rows(), [0, 0], 'no receipt and no ballot row on any refusal');
    await agedActive(r, 'bob', 20 * DAY, 14 * DAY);
    assert.equal((await vote('bob')).status, 200, 'exactly 14 d is allowed');
    assert.deepEqual(await rows(), [1, 1]);
  });
}
