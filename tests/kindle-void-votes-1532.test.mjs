/** #1532: HARIMU_KINDLE_VOID_VOTES refuses listed citizens at Kindle presidential cast time (docs §21.3).
 *  Already-cast anonymous rankings stay in the tally. Unset or empty matches today. SQLite + PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { localRuntime as fixtureRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { parseKindleVoidVotes, kindleVoidVoteRefusal, kindleVoidVoteReason, kindleVoidVoteError, KINDLE_VOID_VOTES_MAX_IDS } from '../lib/kindle-void-votes.ts';

const localRuntime = (options = {}) => fixtureRuntime({ presidentialCalendar: true, ballotPrivacyReady: true, ...options });
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const ids = n => Array.from({ length: n }, (_, i) => `u${i}`).join(',');

async function electionIds(r) {
  const { candidateIds, electionId } = await r.importModule('lib/elections.ts');
  return { candidateIds, electionId, vote: (ranking = candidateIds) => ({ action: 'vote', electionId, requestId: randomUUID(), ranking }) };
}

test('#1532 parse: unset empty blanks duplicates malformed cap and reserved words', () => {
  const warned = []; const w = m => warned.push(m);
  for (const empty of [undefined, null, '', '  ', ',', ' , ,']) assert.equal(parseKindleVoidVotes(empty, w).size, 0);
  assert.deepEqual([...parseKindleVoidVotes(' alice , ,bob, alice,cara ', w)].sort(), ['alice', 'bob', 'cara'], 'trim, blanks ignored, duplicates collapsed');
  assert.deepEqual([...parseKindleVoidVotes('alice,!!!,all,ALICE_x,true,False,bad id,abc, ' + 'x'.repeat(65), w)].sort(), ['ALICE_x', 'abc', 'alice'], 'malformed and reserved ignored; valid ids kept');
  assert.equal(parseKindleVoidVotes(ids(KINDLE_VOID_VOTES_MAX_IDS), w).size, 90, '90 entries is the cap');
  assert.equal(warned.length, 0);
  for (const bad of [42, ids(91)]) {
    const before = warned.length;
    assert.equal(parseKindleVoidVotes(bad, w).size, 0, String(bad).slice(0, 48));
    assert.equal(warned.length, before + 1, `one warning: ${String(bad).slice(0, 24)}`);
  }
  assert.match(warned[0], /HARIMU_KINDLE_VOID_VOTES is malformed \(must be a string\).*voids nobody/);
  assert.match(warned[1], /must list at most 90 entries.*voids nobody/);
});

test('#1532 copy pin: refusal reason and error', () => {
  assert.equal(kindleVoidVoteReason, 'kindle_vote_voided');
  assert.equal(kindleVoidVoteError, 'This vote cannot be recorded.');
  assert.ok(kindleVoidVoteError.endsWith('.'));
  assert.ok(kindleVoidVoteError.length <= 80);
  assert.deepEqual(kindleVoidVoteRefusal('alice', 'alice'), { reason: 'kindle_vote_voided', error: kindleVoidVoteError });
  assert.equal(kindleVoidVoteRefusal('alice', 'bob'), null);
  for (const raw of [undefined, '', '  ', 'bob,!!!,all']) assert.equal(kindleVoidVoteRefusal(raw, 'alice'), null);
});

test('#1532 mutations catch the parser and route filters', () => {
  const cases = [
    { file: 'lib/kindle-void-votes.ts', find: 'return parseKindleVoidVotes(raw).has(userId)', replace: 'return false && parseKindleVoidVotes(raw).has(userId)', pattern: 'listed citizen is 403' },
    { file: 'lib/kindle-void-votes.ts', find: 'return parseKindleVoidVotes(raw).has(userId)', replace: 'return parseKindleVoidVotes(raw).size > 0', pattern: 'unlisted can vote' },
    { file: 'lib/kindle-void-votes.ts', find: "if (reservedWords.has(part.toLowerCase()) || !kindleVoidVoteIdPattern.test(part)) continue;", replace: 'if (false && (reservedWords.has(part.toLowerCase()) || !kindleVoidVoteIdPattern.test(part))) continue;', pattern: 'malformed cap and reserved' },
    { file: 'lib/kindle-void-votes.ts', find: "if (reservedWords.has(part.toLowerCase()) || !kindleVoidVoteIdPattern.test(part)) continue;", replace: 'if (reservedWords.has(part.toLowerCase()) || !kindleVoidVoteIdPattern.test(part)) return new Set();', pattern: 'malformed cap and reserved' },
    { file: 'lib/kindle-void-votes.ts', find: 'ids.add(part);', replace: '/* no add */', pattern: 'duplicates malformed cap' },
    { file: 'lib/kindle-void-votes.ts', find: 'if (parts.length > KINDLE_VOID_VOTES_MAX_IDS)', replace: 'if (parts.length > KINDLE_VOID_VOTES_MAX_IDS + 1)', pattern: 'malformed cap and reserved' },
    { file: 'lib/kindle-void-votes.ts', find: 'if (parts.length > KINDLE_VOID_VOTES_MAX_IDS)', replace: 'if (parts.length >= KINDLE_VOID_VOTES_MAX_IDS)', pattern: 'malformed cap and reserved' },
    { file: 'lib/kindle-void-votes.ts', find: "if (raw === undefined || raw === '') return null;", replace: "if (raw === undefined || raw === '') return { reason: kindleVoidVoteReason, error: kindleVoidVoteError };", pattern: 'unset and empty match today' },
    { file: 'lib/elections.ts', find: 'return {...result,districts:await humanDistrictCounts(db,id)};', replace: "return {...result,humanBallots:result.humanBallots-((env as {HARIMU_KINDLE_VOID_VOTES?:string}).HARIMU_KINDLE_VOID_VOTES?1:0),districts:await humanDistrictCounts(db,id)};", pattern: 'still verifies after the var lists' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/kindle-void-votes-1532.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.pattern}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1532 (${backend}): listed citizen is 403 and unlisted can vote; unset and empty match today`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const { vote } = await electionIds(r);
    const ballots = async () => Number((await r.db.prepare('SELECT COUNT(*) AS n FROM civic_anonymous_ballots').first()).n);
    const receipts = async () => Number((await r.db.prepare('SELECT COUNT(*) AS n FROM civic_voter_receipts WHERE ballot_written=1').first()).n);
    eligible(r, 'alice'); eligible(r, 'bob');
    r.setFixtureEnv('HARIMU_KINDLE_VOID_VOTES', undefined);
    assert.equal((await r.call('election', 'alice', vote())).status, 200, 'unset matches today');
    r.setFixtureEnv('HARIMU_KINDLE_VOID_VOTES', '');
    assert.equal((await r.call('election', 'bob', vote())).status, 200, 'empty matches today');
    assert.equal(await ballots(), 2);
    const iso = new Date(r.now).toISOString();
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle',?,18,1240,'Good standing',?,?)").bind('cara', 'cara', iso, iso).run();
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle',?,18,1240,'Good standing',?,?)").bind('dani', 'dani', iso, iso).run();
    eligible(r, 'cara'); eligible(r, 'dani');
    r.setFixtureEnv('HARIMU_KINDLE_VOID_VOTES', 'cara, !!!, all, cara');
    const refused = await r.call('election', 'cara', vote());
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.data, { reason: 'kindle_vote_voided', error: 'This vote cannot be recorded.' });
    assert.equal(await ballots(), 2); assert.equal(await receipts(), 2);
    assert.equal((await r.call('election', 'dani', vote())).status, 200, 'unlisted can vote');
    assert.equal(await ballots(), 3);
  });

  test(`#1532 (${backend}): a closed election still verifies after the var lists a voter who already voted`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const logged = []; const info = console.info;
    console.info = (...a) => { const l = a.join(' '); if (l.includes('kindle_void_votes_already_cast')) logged.push(l); else info(...a); };
    t.after(() => { console.info = info; });
    const { vote, electionId } = await electionIds(r);
    eligible(r, 'alice'); eligible(r, 'bob');
    const command = vote();
    const first = await r.call('election', 'alice', command);
    assert.equal(first.status, 200);
    assert.equal((await r.call('election', 'bob', vote())).status, 200);
    r.setFixtureEnv('HARIMU_KINDLE_VOID_VOTES', 'alice');
    assert.equal((await r.call('election', 'alice', command)).status, 200, 'already-recorded retry is not a change');
    assert.equal((await r.call('election', 'alice', vote())).status, 403);
    assert.equal(Number((await r.db.prepare('SELECT COUNT(*) AS n FROM civic_anonymous_ballots').first()).n), 2);
    const close = first.data.closesAt;
    r.setNow(close * 1000);
    await (await r.importModule('lib/world-simulation.ts')).advanceWorld(r.db, Math.floor(r.now / 1000));
    const closed = await r.call('election', 'alice');
    assert.equal(closed.status, 200);
    assert.equal(closed.data.status, 'closed');
    assert.equal(closed.data.result.humanBallots, 2);
    assert.deepEqual(logged.map(l => JSON.parse(l)), [{ event: 'kindle_void_votes_already_cast', electionId, count: 1 }]);
    assert.equal(logged.some(l => /alice|bob/.test(l)), false, 'the log line carries the count only, no ids');
    r.setFixtureEnv('HARIMU_KINDLE_VOID_VOTES', 'alice,bob,cara');
    const again = await r.call('election', 'bob');
    assert.equal(again.status, 200);
    assert.deepEqual(again.data.result, closed.data.result);
  });
}
