/** #1564 (docs §9.2 "Citizen tenure ≥ 14 real days"): HARIMU_KINDLE_VOTER_TENURE_ENABLED (GRAY 110, index 109). With the flag on, the Kindle presidential, Assembly and primaries votes on
 *  the Tier-1 path need 14 real days since citizens.created_at; the preview-citizen exception, the verification gate and QA test citizens (HARIMU_QA_TEST_CITIZENS) are unchanged.
 *  Flag off: byte-identical payloads and no created_at read. SQLite + PGlite. Mutants run in mutantTree() copies only (never lib/). */
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime as fixtureRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, grayPackOf } from '../lib/flag-pack.mjs';

// The lib modules use extensionless imports, so load them through the runtime's transpiled copies.
const rt = await fixtureRuntime(); after(() => rt.close());
const { kindleEligibility, voterTenure, voterTenureCopy, KINDLE_VOTER_TENURE_DAYS } = await rt.importModule('lib/kindle-eligibility.ts');
const { kindleVoterTenureEnabled, voterTenureApplies } = await rt.importModule('lib/kindle-voter-tenure.ts');
const FLAG = 'HARIMU_KINDLE_VOTER_TENURE_ENABLED';
const DAY = 86_400_000;
const refusal = n => `You can vote in ${n} more ${n === 1 ? 'day' : 'days'}.`;
const localRuntime = (options = {}) => fixtureRuntime({ presidentialCalendar: true, ballotPrivacyReady: true, ...options });
const verified = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const count = async (r, table) => Number((await r.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n);
/** Citizen `user` joined `ageMs` before the fixture clock (inserted when missing). */
async function aged(r, user, ageMs, createdAt = null) {
  const iso = createdAt ?? new Date(r.now - ageMs).toISOString();
  const row = await r.db.prepare('SELECT clerk_user_id FROM citizens WHERE clerk_user_id=?').bind(user).first();
  if (row) await r.db.prepare('UPDATE citizens SET created_at=? WHERE clerk_user_id=?').bind(iso, user).run();
  else await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle',?,18,0,'Good standing',?,?)").bind(user, `Private ${user}`, iso, iso).run();
  verified(r, user);
}
const presidentialVote = async (r, user) => { const { candidateIds, electionId } = await r.importModule('lib/elections.ts'); return r.call('election', user, { action: 'vote', electionId, requestId: randomUUID(), ranking: candidateIds }); };

test('#1564 rule: 13 d 23 h 59 m is refused, exactly 14 d is allowed, missing, unparsable and future created_at fail closed', () => {
  const now = Date.UTC(2026, 11, 2, 12) / 1000, at = ms => new Date(now * 1000 - ms).toISOString();
  assert.equal(KINDLE_VOTER_TENURE_DAYS, 14);
  assert.deepEqual(voterTenure(at(14 * DAY - 60_000), now), { eligible: false, daysRemaining: 1 }, '13 d 23 h 59 m');
  assert.deepEqual(voterTenure(at(14 * DAY), now), { eligible: true, daysRemaining: 0 }, 'exactly 14 d');
  assert.deepEqual(voterTenure(at(14 * DAY + 1), now), { eligible: true, daysRemaining: 0 });
  assert.deepEqual(voterTenure(at(0), now), { eligible: false, daysRemaining: 14 }, 'just joined');
  assert.deepEqual(voterTenure(at(10.5 * DAY), now), { eligible: false, daysRemaining: 4 }, 'partial days round up');
  assert.deepEqual(voterTenure(at(-DAY), now), { eligible: false, daysRemaining: 14 }, 'a future created_at has no tenure');
  for (const bad of [null, undefined, '', 'not a date', 42, {}]) assert.deepEqual(voterTenure(bad, now), { eligible: false, daysRemaining: 14 }, String(bad));
  assert.deepEqual(voterTenure(at(DAY), Number.NaN), { eligible: false, daysRemaining: 14 });
  assert.equal(voterTenureCopy.proposal, true);
  assert.equal(voterTenureCopy.refused(14), 'You can vote in 14 more days.'); assert.equal(voterTenureCopy.refused(1), 'You can vote in 1 more day.');
});

test('#1564 helper: tenure only on the Tier-1 path, verification refuses first, no tenure keeps today\'s four keys', () => {
  const denied = { tier: 0, countedActionsEligible: false, status: 'required', reason: 'Verify first.' }, ok = { tier: 1, countedActionsEligible: true, status: 'eligible', reason: 'Your account is verified.' };
  const young = { eligible: false, daysRemaining: 3 }, old = { eligible: true, daysRemaining: 0 };
  assert.deepEqual(kindleEligibility(ok, { on: false, reason: 'p' }, young), { eligible: false, scope: 'tier1', reason: refusal(3), verification: ok, tenure: young });
  assert.deepEqual(kindleEligibility(ok, { on: false, reason: 'p' }, old), { eligible: true, scope: 'tier1', reason: ok.reason, verification: ok, tenure: old });
  assert.deepEqual(kindleEligibility(denied, { on: false, reason: 'p' }, young), { eligible: false, scope: 'tier1', reason: 'Verify first.', verification: denied, tenure: young }, 'verification refuses first');
  assert.deepEqual(kindleEligibility(ok, { on: true, reason: 'p' }, young), { eligible: true, scope: 'preview-citizen', reason: 'p', verification: ok }, 'the preview exception ignores tenure');
  for (const none of [undefined, null]) assert.deepEqual(Object.keys(kindleEligibility(ok, { on: false, reason: 'p' }, none)), ['eligible', 'scope', 'reason', 'verification']);
  assert.equal(kindleEligibility(ok, { on: false, reason: 'p' }).tenure, undefined);
});

test('#1564 flag: exactly "true" turns it on; QA test citizens are exempt only through the existing HARIMU_QA_TEST_CITIZENS mechanism', () => {
  for (const off of [undefined, '', 'false', 'TRUE', '1', 'yes']) { assert.equal(kindleVoterTenureEnabled({ [FLAG]: off }), false, String(off)); assert.equal(voterTenureApplies({ [FLAG]: off }, 'qa'), false); }
  assert.equal(kindleVoterTenureEnabled(null), false); assert.equal(kindleVoterTenureEnabled({ [FLAG]: 'true' }), true);
  const qa = { HARIMU_QA_TEST_CITIZENS: 'true', NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_QA_TEST_CITIZEN_IDS: 'qa-1, qa-2' };
  assert.equal(voterTenureApplies({ [FLAG]: 'true' }, 'qa-1'), true, 'flag on, no QA settings: applies');
  assert.equal(voterTenureApplies({ [FLAG]: 'true', ...qa }, 'qa-1'), false, 'listed QA citizen is exempt');
  assert.equal(voterTenureApplies({ [FLAG]: 'true', ...qa }, 'qa-2'), false);
  assert.equal(voterTenureApplies({ [FLAG]: 'true', ...qa }, 'someone-else'), true, 'unlisted account is not exempt');
  assert.equal(voterTenureApplies({ [FLAG]: 'true', ...qa, HARIMU_QA_TEST_CITIZENS: 'false' }, 'qa-1'), true);
  assert.equal(voterTenureApplies({ [FLAG]: 'true', ...qa, NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'false' }, 'qa-1'), true, 'production build never exempts');
});

test('#1564 pack: GRAY label 110 sits at dense index 109 (indexOf by name), preview true, production false', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 109);
  const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(grayPackOf(strip(readFileSync('wrangler.jsonc', 'utf8')).vars)[FLAG], 'true');
  assert.equal(grayPackOf(strip(readFileSync('wrangler.prod.jsonc', 'utf8')).vars)[FLAG], 'false');
});

test('#1564 mutants: each of the nine is caught', () => {
  const E = 'lib/kindle-eligibility.ts';
  const cases = [
    { file: E, find: 'if (elapsed >= KINDLE_VOTER_TENURE_DAYS * dayMs)', replace: 'if (elapsed > KINDLE_VOTER_TENURE_DAYS * dayMs)', pattern: 'exactly 14 d is allowed' },
    { file: E, find: 'export const KINDLE_VOTER_TENURE_DAYS = 14;', replace: 'export const KINDLE_VOTER_TENURE_DAYS = 7;', pattern: 'exactly 14 d is allowed' },
    { file: 'app/api/assembly/route.ts', find: 'on ? null : await readVoterTenure(', replace: 'null && await readVoterTenure(', pattern: 'assembly' },
    { file: 'app/api/primaries/route.ts', find: 'on ? null : await readVoterTenure(', replace: 'null && await readVoterTenure(', pattern: 'primaries' },
    { file: 'app/api/election/route.ts', find: 'accountLevel?null:await readVoterTenure(', replace: 'null&&await readVoterTenure(', pattern: 'presidential' },
    { file: E, find: "if (!Number.isFinite(created) || !Number.isFinite(nowSeconds)) return { eligible: false, daysRemaining: KINDLE_VOTER_TENURE_DAYS };", replace: "if (!Number.isFinite(created) || !Number.isFinite(nowSeconds)) return { eligible: true, daysRemaining: 0 };", pattern: 'fail closed' },
    { file: E, find: "if (preview.on) return { eligible: true, scope: 'preview-citizen', reason: preview.reason, verification };", replace: "if (preview.on && !tenure) return { eligible: true, scope: 'preview-citizen', reason: preview.reason, verification };", pattern: 'helper' },
    { file: 'app/api/election/route.ts', find: "if(!el.ok)return json({error:el.view.reason,verification},403);", replace: "if(false)return json({error:el.view.reason,verification},403);", pattern: 'presidential' },
    { file: 'app/api/election/route.ts', find: "if(!el.ok)return json({error:el.view.reason,verification},403);", replace: '', also: { find: 'const saved=await receipt();if(!saved||saved.clerk_user_id!==userId||saved.election_id!==pub||saved.ballot_written!==1)return json({error:\'Already voted', replace: "if(!el.ok)return json({error:el.view.reason,verification},403);const saved=await receipt();if(!saved||saved.clerk_user_id!==userId||saved.election_id!==pub||saved.ballot_written!==1)return json({error:'Already voted" }, pattern: 'presidential' },
  ];
  assert.equal(cases.length, 9);
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore1 = tree.mutate(c.file, c.find, c.replace), restore2 = c.also ? tree.mutate(c.file, c.also.find, c.also.replace) : () => {}; // `also`: the refusal moved after the ballot write
      const restore = () => { restore2(); restore1(); };
      try {
        const result = tree.run(['tests/kindle-voter-tenure-1564.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1564 (${backend}) presidential: flag off is byte-identical; flag on refuses under 14 d with no row; 13 d 23 h 59 m refused; exactly 14 d allowed; unparsable created_at refused`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    verified(r, 'alice'); verified(r, 'bob');
    // Flag off: a brand-new account votes today, and the eligibility block is the old three keys. No created_at read.
    const reads = []; const prepare = r.db.prepare.bind(r.db); r.db.prepare = sql => { if (/^\s*SELECT created_at FROM citizens/i.test(sql)) reads.push(sql); return prepare(sql); };
    const before = await r.call('election', 'alice'); assert.equal(before.status, 200);
    assert.deepEqual(Object.keys(before.data.electionEligibility), ['eligible', 'scope', 'reason']); assert.equal(before.data.electionEligibility.eligible, true);
    assert.equal((await presidentialVote(r, 'alice')).status, 200, 'flag off: a just-created account votes today');
    assert.deepEqual(reads, [], 'flag off: citizens.created_at is never read'); r.db.prepare = prepare;
    const rows = async () => [await count(r, 'civic_voter_receipts'), await count(r, 'civic_anonymous_ballots')];
    const start = await rows();
    r.setFixtureEnv(FLAG, 'true');
    const view = await r.call('election', 'bob');
    assert.deepEqual(view.data.electionEligibility, { eligible: false, scope: 'tier1', reason: refusal(14), tenure: { eligible: false, daysRemaining: 14 } });
    const young = await presidentialVote(r, 'bob');
    assert.equal(young.status, 403); assert.equal(young.data.error, refusal(14)); assert.equal(young.data.verification.countedActionsEligible, true);
    await aged(r, 'bob', 14 * DAY - 60_000);
    const edge = await presidentialVote(r, 'bob'); assert.equal(edge.status, 403); assert.equal(edge.data.error, refusal(1), '13 d 23 h 59 m');
    await aged(r, 'bob', 0, 'not a date');
    const bad = await presidentialVote(r, 'bob'); assert.equal(bad.status, 403); assert.equal(bad.data.error, refusal(14), 'unparsable created_at fails closed');
    assert.deepEqual(await rows(), start, 'no receipt and no ballot row on any refusal');
    await aged(r, 'bob', 14 * DAY);
    assert.equal((await r.call('election', 'bob')).data.electionEligibility.eligible, true);
    assert.equal((await presidentialVote(r, 'bob')).status, 200, 'exactly 14 d votes');
    assert.deepEqual(await rows(), [start[0] + 1, start[1] + 1]);
  });

  test(`#1564 (${backend}) presidential: preview exception, unverified citizens and QA test citizens`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv(FLAG, 'true');
    // Verification refuses first, whatever the tenure.
    const unverified = await presidentialVote(r, 'alice'); assert.equal(unverified.status, 403); assert.notEqual(unverified.data.error, refusal(14)); assert.equal(unverified.data.error, unverified.data.verification.reason);
    // QA exemption: listed account on a preview build with HARIMU_QA_TEST_CITIZENS on; an unlisted new account is still refused.
    await aged(r, 'qa-1', 0); await aged(r, 'newbie', 0);
    r.setFixtureEnv('HARIMU_QA_TEST_CITIZENS', 'true'); r.setFixtureEnv('HARIMU_QA_TEST_CITIZEN_IDS', 'qa-1');
    assert.equal((await presidentialVote(r, 'newbie')).status, 403, 'QA settings without the preview build exempt nobody');
    r.setFixtureEnv('NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'true');
    assert.equal((await presidentialVote(r, 'newbie')).data.error, refusal(14), 'unlisted account is not exempt');
    const qa = await presidentialVote(r, 'qa-1'); assert.equal(qa.status, 200, JSON.stringify(qa.data));
  });

  test(`#1564 (${backend}) presidential: the approved preview-citizen exception is exempt`, async t => {
    const r = await localRuntime({ backend, accountElectionBindings: { NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_ACCOUNT_ELECTION_POC_ENABLED: 'true' } }); t.after(() => r.close());
    r.setFixtureEnv(FLAG, 'true');
    const view = await r.call('election', 'alice'); assert.equal(view.status, 200);
    assert.deepEqual(view.data.electionEligibility, { eligible: true, scope: 'preview-citizen', reason: 'Signed-in Kindle citizens may vote once in this preview PoC.' });
    const res = await r.call('election', 'alice', { action: 'vote', electionId: view.data.id, requestId: randomUUID(), ranking: (await r.importModule('lib/elections.ts')).candidateIds });
    assert.equal(res.status, 200, JSON.stringify(res.data));
  });

  test(`#1564 (${backend}) assembly: refused under 14 d with no row, 13 d 23 h 59 m refused, exactly 14 d votes, flag off unchanged, GET carries the reason`, async t => {
    const r = await localRuntime({ backend, presidentialCalendar: false }); t.after(() => r.close()); // the presidential calendar would also schedule the mid-term t.after(() => r.close());
    const open = Math.floor(r.now / 1000) + 3600;
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true'); r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(open)); r.setNow((open + 60) * 1000);
    const electionId = (await r.call('assembly', 'alice')).data.id;
    const vote = user => r.call('assembly', user, { action: 'vote', electionId, requestId: randomUUID(), partyId: 'steady-hand' });
    const rows = async () => [await count(r, 'assembly_voter_receipts'), await count(r, 'assembly_anonymous_ballots')];
    verified(r, 'alice'); verified(r, 'bob');
    for (const user of ['alice', 'bob']) await r.db.prepare("INSERT INTO citizen_city_locations (user_id,nation_id,home_city_id,current_city_id,updated_at) VALUES (?,'kindle','forgehaven','forgehaven',?)").bind(user, Math.floor(r.now / 1000)).run(); // the district is server-derived from the home city
    assert.deepEqual(Object.keys((await r.call('assembly', 'alice')).data.eligibility), ['eligible', 'scope', 'reason', 'verification'], 'flag off: today\'s four keys');
    const off = await vote('alice'); assert.equal(off.status, 200, `flag off: a just-created account votes today ${JSON.stringify(off.data)}`);
    const start = await rows();
    r.setFixtureEnv(FLAG, 'true');
    const view = (await r.call('assembly', 'bob')).data.eligibility; assert.equal(view.eligible, false); assert.equal(view.reason, refusal(14)); assert.deepEqual(view.tenure, { eligible: false, daysRemaining: 14 });
    const young = await vote('bob'); assert.equal(young.status, 403); assert.equal(young.data.error, refusal(14));
    await aged(r, 'bob', 14 * DAY - 60_000); const edge = await vote('bob'); assert.equal(edge.status, 403); assert.equal(edge.data.error, refusal(1));
    await aged(r, 'bob', 0, 'garbage'); assert.equal((await vote('bob')).data.error, refusal(14));
    assert.deepEqual(await rows(), start, 'no receipt and no ballot row on any refusal');
    await aged(r, 'bob', 14 * DAY); const ok = await vote('bob'); assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.deepEqual(await rows(), [start[0] + 1, start[1] + 1]);
  });

  test(`#1564 (${backend}) primaries: vote refused under 14 d with no row, 13 d 23 h 59 m refused, exactly 14 d votes, joining a party is not a vote`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const open = Math.floor(r.now / 1000) + 3600;
    r.setFixtureEnv('HARIMU_PRIMARIES_ENABLED', 'true'); r.setFixtureEnv('HARIMU_PRIMARIES_OPEN_AT', String(open)); r.setFixtureEnv(FLAG, 'true');
    verified(r, 'alice'); verified(r, 'bob');
    const joined = await r.call('primaries', 'bob', { action: 'join', partyId: 'steady-hand' }); assert.equal(joined.status, 200, 'flag on: joining a party needs no tenure');
    const { hopefulIdsOf } = await r.importModule('lib/primaries.ts');
    const vote = user => r.call('primaries', user, { action: 'vote', electionId: 'kindle-primary-1', requestId: randomUUID(), ranking: hopefulIdsOf('steady-hand') });
    r.setNow((open + 60) * 1000); verified(r, 'alice'); verified(r, 'bob');
    const rows = async () => [await count(r, 'primary_voter_receipts'), await count(r, 'primary_anonymous_ballots')];
    const view = (await r.call('primaries', 'bob')).data.eligibility; assert.equal(view.reason, refusal(14)); assert.equal(view.eligible, false);
    const young = await vote('bob'); assert.equal(young.status, 403); assert.equal(young.data.error, refusal(14));
    await aged(r, 'bob', 14 * DAY - 60_000); assert.equal((await vote('bob')).data.error, refusal(1));
    await aged(r, 'bob', 0, ''); assert.equal((await vote('bob')).data.error, refusal(14));
    assert.deepEqual(await rows(), [0, 0], 'no receipt and no ballot row on any refusal');
    await aged(r, 'bob', 14 * DAY); const ok = await vote('bob'); assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.deepEqual(await rows(), [1, 1]);
    r.setFixtureEnv(FLAG, undefined);
    assert.deepEqual(Object.keys((await r.call('primaries', 'alice')).data.eligibility), ['eligible', 'scope', 'reason', 'verification'], 'flag off: today\'s four keys');
  });
}
