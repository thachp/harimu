/** #1601: HARIMU_AURELLE_VOID_PLEDGES refuses listed citizens' Aurelle claimant pledges and leaves them out of the live counts that open and
 *  resolve a Rising (docs §21.3). Rows stay. Unset or empty matches today (same SQL, same behavior). Preview-only var. SQLite + PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { parseAurelleVoidPledges, aurelleVoidedPledgeIds, aurelleVoidPledgeRefusal, aurelleVoidPledgeReason, aurelleVoidPledgeError, pledgeCountsSqlWithout, AURELLE_VOID_PLEDGES_MAX_IDS } from '../lib/aurelle-void-pledges.ts';

const H = 3600;
const ids = n => Array.from({ length: n }, (_, i) => `u${i}`).join(',');
// Today's pledge-count query, pinned: the unset path must keep sending exactly this.
const TODAY = `SELECT p.claimant_id, COUNT(*) AS n FROM aurelle_pledges p JOIN citizens c ON c.clerk_user_id = p.clerk_user_id
  WHERE c.nation_id = 'aurelle' AND p.policy = 'tier1-human-v1' GROUP BY p.claimant_id`;

test('#1601 parse: unset empty blanks duplicates malformed cap and reserved words', () => {
  const warned = []; const w = m => warned.push(m);
  for (const empty of [undefined, null, '', '  ', ',', ' , ,']) assert.equal(parseAurelleVoidPledges(empty, w).size, 0);
  assert.deepEqual([...parseAurelleVoidPledges(' alice , ,bob, alice,cara ', w)].sort(), ['alice', 'bob', 'cara'], 'trim, blanks ignored, duplicates collapsed');
  assert.deepEqual([...parseAurelleVoidPledges('alice,!!!,all,ALICE_x,true,False,bad id,abc, ' + 'x'.repeat(65), w)].sort(), ['ALICE_x', 'abc', 'alice'], 'malformed and reserved ignored; valid ids kept');
  assert.equal(parseAurelleVoidPledges(ids(AURELLE_VOID_PLEDGES_MAX_IDS), w).size, 90, '90 entries is the cap');
  assert.equal(warned.length, 0);
  for (const bad of [42, ids(91)]) {
    const before = warned.length;
    assert.equal(parseAurelleVoidPledges(bad, w).size, 0, String(bad).slice(0, 48));
    assert.equal(warned.length, before + 1, `one warning: ${String(bad).slice(0, 24)}`);
  }
  assert.match(warned[0], /HARIMU_AURELLE_VOID_PLEDGES is malformed \(must be a string\).*voids nobody/);
  assert.match(warned[1], /must list at most 90 entries.*voids nobody/);
});

test('#1601 copy pin: refusal reason and error', () => {
  assert.equal(aurelleVoidPledgeReason, 'aurelle_pledge_voided');
  assert.equal(aurelleVoidPledgeError, 'This pledge cannot be recorded.');
  assert.deepEqual(aurelleVoidPledgeRefusal('alice', 'alice'), { reason: 'aurelle_pledge_voided', error: aurelleVoidPledgeError });
  assert.equal(aurelleVoidPledgeRefusal('alice', 'bob'), null);
  for (const raw of [undefined, '', '  ', 'bob,!!!,all']) assert.equal(aurelleVoidPledgeRefusal(raw, 'alice'), null);
});

test('#1601 unset and empty match today: no ids, the same count SQL string, no placeholders', () => {
  for (const raw of [undefined, '']) { assert.deepEqual(aurelleVoidedPledgeIds(raw), []); assert.equal(aurelleVoidPledgeRefusal(raw, 'alice'), null); }
  assert.deepEqual(aurelleVoidedPledgeIds('  ,all'), [], 'a var of only blanks or reserved words lists nobody');
  assert.equal(pledgeCountsSqlWithout(TODAY, []), TODAY, 'no ids: the very same string');
  assert.equal(pledgeCountsSqlWithout(TODAY, aurelleVoidedPledgeIds('')), TODAY);
  assert.equal(pledgeCountsSqlWithout(TODAY, ['a', 'b']), TODAY.replace(' GROUP BY p.claimant_id', ' AND p.clerk_user_id NOT IN (?,?) GROUP BY p.claimant_id'));
});

test('#1601 production does not carry the var; preview has it empty; every world tick site passes it', () => {
  const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
  const preview = strip(readFileSync('wrangler.jsonc', 'utf8'));
  assert.equal(preview.vars.HARIMU_AURELLE_VOID_PLEDGES, '', 'preview ships it empty: nobody listed');
  assert.ok(!readFileSync('wrangler.prod.jsonc', 'utf8').includes('HARIMU_AURELLE_VOID_PLEDGES'), 'wrangler.prod.jsonc never names it');
  assert.ok(!readFileSync('scripts/production-config.mjs', 'utf8').includes('HARIMU_AURELLE_VOID_PLEDGES'), 'the production config script never names it');
  assert.match(readFileSync('tests/wrangler-prod-501b.test.mjs', 'utf8'), /previewOnlyVars = \[[^\]]*'HARIMU_AURELLE_VOID_PLEDGES'/);
  for (const f of ['app/api/world/route.ts', 'app/api/citizen/route.ts', 'app/api/aurelle/rising/route.ts']) {
    const src = readFileSync(f, 'utf8');
    assert.equal(src.split('aurelleVoidPledges:').length - 1, 1, `${f} passes the var to advanceWorld exactly once`);
    assert.match(src, f.includes('aurelle/rising') ? /aurelleRising: true, aurelleVoidPledges: voidPledges\(\)/ : /aurelleRising: .*?, aurelleVoidPledges: .*?HARIMU_AURELLE_VOID_PLEDGES/, f);
  }
  assert.match(readFileSync('lib/world-simulation.ts', 'utf8'), /runAurelleRising\(db, now, options\.aurelleVoidPledges\)/);
});

test('#1601 mutations catch the parser, the count filter and the wiring', () => {
  const cases = [
    { file: 'lib/aurelle-void-pledges.ts', find: 'return parseAurelleVoidPledges(raw).has(userId)', replace: 'return false && parseAurelleVoidPledges(raw).has(userId)', pattern: 'listed citizen is refused' },
    { file: 'lib/aurelle-void-pledges.ts', find: 'return parseAurelleVoidPledges(raw).has(userId)', replace: 'return parseAurelleVoidPledges(raw).size > 0', pattern: 'unlisted citizen still pledges' },
    { file: 'lib/aurelle-void-pledges.ts', find: "if (raw === undefined || raw === '') return null;", replace: "if (raw === undefined || raw === '') return { reason: aurelleVoidPledgeReason, error: aurelleVoidPledgeError };", pattern: 'unset and empty match today' },
    { file: 'lib/aurelle-void-pledges.ts', find: 'if (ids.length === 0) return base;', replace: 'if (false) return base;', pattern: 'unset and empty match today' },
    { file: 'lib/aurelle-void-pledges.ts', find: 'if (ids.length === 0) return base;\n  return base.replace', replace: 'return base; return base.replace', pattern: 'listed citizen is refused' },
    { file: 'lib/aurelle-void-pledges.ts', find: "if (reservedWords.has(part.toLowerCase()) || !aurelleVoidPledgeIdPattern.test(part)) continue;", replace: 'if (false && (reservedWords.has(part.toLowerCase()) || !aurelleVoidPledgeIdPattern.test(part))) continue;', pattern: '#1601 parse' },
    { file: 'lib/aurelle-void-pledges.ts', find: 'ids.add(part);', replace: '/* no add */', pattern: '#1601 parse' },
    { file: 'lib/aurelle-void-pledges.ts', find: 'if (parts.length > AURELLE_VOID_PLEDGES_MAX_IDS)', replace: 'if (parts.length > AURELLE_VOID_PLEDGES_MAX_IDS + 1)', pattern: '#1601 parse' },
    { file: 'lib/aurelle-void-pledges.ts', find: 'if (parts.length > AURELLE_VOID_PLEDGES_MAX_IDS)', replace: 'if (parts.length >= AURELLE_VOID_PLEDGES_MAX_IDS)', pattern: '#1601 parse' },
    { file: 'lib/aurelle-rising.ts', find: "if (voidedPledge) return { status: 403, ...voidedPledge };", replace: '', pattern: 'listed citizen is refused' },
    { file: 'lib/aurelle-rising.ts', find: "counts(db, voided), weeklyAurelleHumans(db, now)", replace: 'counts(db), weeklyAurelleHumans(db, now)', pattern: 'listed citizen is refused' },
    { file: 'lib/aurelle-rising.ts', find: 'countsRead = parked(counts(db, voided))', replace: 'countsRead = parked(counts(db))', pattern: 'a listed pledge cannot open a Rising' },
    { file: 'lib/aurelle-rising.ts', find: '    : voided.includes(userId) ? aurelleVoidPledgeError\n', replace: '', pattern: 'listed citizen is refused' },
    { file: 'lib/aurelle-rising.ts', find: '(voided.length ? statement.bind(...voided) : statement)', replace: 'statement.bind(...voided)', pattern: 'unset and empty match today' },
    { file: 'lib/world-simulation.ts', find: 'runAurelleRising(db, now, options.aurelleVoidPledges)', replace: 'runAurelleRising(db, now)', pattern: 'a listed pledge cannot open a Rising' },
    { file: 'app/api/world/route.ts', find: "aurelleVoidPledges: (env as unknown as { HARIMU_AURELLE_VOID_PLEDGES?: string }).HARIMU_AURELLE_VOID_PLEDGES, ", replace: '', pattern: 'a listed pledge cannot open a Rising' },
    { file: 'app/api/aurelle/rising/route.ts', find: '{ requestId: body.requestId.toLowerCase(), claimantId: body.claimantId }, now, voidPledges())', replace: '{ requestId: body.requestId.toLowerCase(), claimantId: body.claimantId }, now)', pattern: 'listed citizen is refused' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/aurelle-void-pledges-1601.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.pattern}) ${c.file}: ${c.find.slice(0, 60)}\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const VAR = 'HARIMU_AURELLE_VOID_PLEDGES';

async function setup(t, backend) {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_AURELLE_RISING_ENABLED', 'true');
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id IN ('alice','bob')").run();
  const iso = new Date(r.now).toISOString();
  for (const u of ['carol', 'dave'])
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,6,0,'Good standing',?,?)").bind(u, 'aurelle', u, iso, iso).run();
  const tier1 = ['alice', 'bob', 'carol']; // dave stays Tier 0
  const verify = () => { for (const u of tier1) r.setVerification(u, { userId: u, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 }); };
  const at = ms => { r.setNow(ms); verify(); };
  verify();
  const pledge = (u, claimantId, requestId = randomUUID()) => r.call('aurelle/rising', u, { action: 'aurelle-pledge', requestId, claimantId });
  const unrest = async (fromSeconds, toSeconds, value, stability = 30) => {
    const rows = []; for (let s = fromSeconds, i = 0; s <= toSeconds; s += 2 * H, i++) rows.push(r.db.prepare("INSERT INTO nation_stability_scores (nation_id,tick,scheduled_at,computed_at,stability,unrest,inputs_json,breakdown_json) VALUES ('aurelle',?,?,?,?,?,'{}','{}')").bind(100000 + Math.floor(s / (2 * H)), s, s, stability, value));
    await r.db.batch(rows);
  };
  const risings = async () => (await r.db.prepare('SELECT * FROM aurelle_risings ORDER BY opened_at').all()).results;
  const pledges = async () => (await r.db.prepare('SELECT clerk_user_id, claimant_id, request_id FROM aurelle_pledges ORDER BY clerk_user_id').all()).results;
  const count = async (id = 'larkspire') => (await r.call('aurelle/rising', 'bob')).data.claimants.find(c => c.id === id).pledges;
  // Three verified Aurelle humans this week (alice, bob, carol): one pledge meets ceil(3 x 15%) = 1.
  const humans = async () => { const lib = await r.importModule('lib/collective-petitions.ts'); const n = Math.floor(r.now / 1000); for (const u of ['bob', 'carol']) await lib.recordVerifiedHumanVisit(r.db, u, n, { aurelleRising: true }); };
  return { r, at, pledge, unrest, risings, pledges, count, humans };
}

for (const backend of backends) {
  test(`#1601 (${backend}): listed citizen is refused and unlisted citizen still pledges; replay stays 200; rows stay and counts follow the var`, async t => {
    const { r, at, pledge, pledges, count } = await setup(t, backend);
    r.setFixtureEnv(VAR, undefined);
    const landed = randomUUID();
    assert.equal((await pledge('alice', 'larkspire', landed)).status, 200, 'unset matches today');
    r.setFixtureEnv(VAR, '');
    assert.equal((await pledge('bob', 'larkspire')).status, 200, 'empty matches today');
    assert.equal(await count(), 2);
    r.setFixtureEnv(VAR, 'alice, !!!, all, alice');
    assert.equal(await count(), 1, 'a listed pledge is left out of the live count');
    assert.equal((await pledges()).length, 2, 'the row stays');
    assert.equal((await pledge('alice', 'larkspire', landed)).data.replayed, true, 'replay of an already-accepted request id is still 200');
    const mine = await r.call('aurelle/rising', 'alice');
    assert.equal(mine.data.pledge.allowed, false); assert.equal(mine.data.pledge.reason, 'This pledge cannot be recorded.');
    assert.equal(mine.data.myPledge.claimantId, 'larkspire', 'the listed citizen still sees their own row');
    at(r.now + 8 * 86400 * 1000);
    const change = await pledge('alice', 'brightvane');
    assert.equal(change.status, 403);
    assert.equal(change.data.reason, 'aurelle_pledge_voided'); assert.equal(change.data.error, 'This pledge cannot be recorded.');
    assert.deepEqual((await pledges()).map(p => [p.clerk_user_id, p.claimant_id]), [['alice', 'larkspire'], ['bob', 'larkspire']], 'no write for the refused change');
    const fresh = await pledge('carol', 'vaelcourt'); assert.equal(fresh.status, 200, 'unlisted citizen still pledges');
    assert.equal(await count('vaelcourt'), 1);
    const dave = await pledge('dave', 'brightvane'); assert.equal(dave.status, 403, 'Tier 0 is still refused for its own reason'); assert.notEqual(dave.data.reason, 'aurelle_pledge_voided');
    r.setFixtureEnv(VAR, 'alice');
    const before = JSON.stringify(await pledges());
    r.setFixtureEnv(VAR, undefined);
    assert.equal(await count(), 2, 'removing the id restores the count');
    assert.equal(JSON.stringify(await pledges()), before, 'with no write');
  });

  test(`#1601 (${backend}): a listed pledge cannot open a Rising and an unlisted one does`, async t => {
    const { r, pledge, unrest, risings, humans } = await setup(t, backend);
    const now = Math.floor(r.now / 1000);
    await humans();
    assert.equal((await pledge('alice', 'larkspire')).status, 200);
    await unrest(now - 50 * H, now, 70);
    r.setFixtureEnv(VAR, 'alice');
    await r.call('world', null); await r.call('world', null);
    assert.equal((await risings()).length, 0, 'the only pledge is voided: the share is not met, no Rising opens');
    r.setFixtureEnv(VAR, 'carol,dave');
    await r.call('world', null);
    const [rising] = await risings();
    assert.equal((await risings()).length, 1, 'a var that lists someone else changes nothing');
    assert.equal(rising.claimant_id, 'larkspire'); assert.equal(Number(rising.pledges_at_open), 1);
  });

  test(`#1601 (${backend}): a voided pledge cannot carry a Rising at close; the stored snapshot stays; Rising does not open or succeed`, async t => {
    const { r, at, pledge, unrest, risings, humans } = await setup(t, backend);
    const now = Math.floor(r.now / 1000);
    await humans();
    assert.equal((await pledge('alice', 'larkspire')).status, 200);
    await unrest(now - 50 * H, now, 70);
    await r.call('world', null);
    const [open] = await risings(); assert.ok(open);
    at((Number(open.closes_at) + 1) * 1000);
    await unrest(Number(open.closes_at) - 2 * H, Number(open.closes_at), 70, 30);
    r.setFixtureEnv(VAR, 'alice');
    await r.call('world', null); await r.call('world', null);
    const [done] = await risings();
    assert.equal(done.outcome, 'failed', 'with the only pledge voided the live count is 0 at close');
    assert.equal(Number(done.pledges_at_open), 1, 'the snapshot taken at open is left as written');
    assert.equal(Number(done.pledges_at_close), 0);
    assert.equal((await r.readGovernment('aurelle', 'bob')).crown, undefined, 'the crown stays');
  });

  test(`#1601 (${backend}): unset and empty match today: the same SQL reaches the database and nothing extra is bound`, async t => {
    const { r, pledge, humans } = await setup(t, backend);
    await humans();
    const run = async value => {
      r.setFixtureEnv(VAR, value);
      const seen = []; const original = r.db.prepare.bind(r.db);
      r.db.prepare = sql => {
        const text = String(sql).replace(/\s+/g, ' ').trim(), statement = original(sql);
        if (!/GROUP BY p\.claimant_id/.test(text)) { seen.push(text); return statement; }
        const bind = statement.bind.bind(statement); // the count query: note every bind call and its argument count
        statement.bind = (...args) => { seen.push(`${text} #bind(${args.length})`); return bind(...args); };
        seen.push(text); return statement;
      };
      try { await r.call('aurelle/rising', 'bob'); await r.call('world', null); await pledge('alice', 'vaelcourt'); } finally { r.db.prepare = original; }
      return seen.filter(s => /aurelle_pledges/.test(s));
    };
    const absent = await run(undefined);
    assert.ok(absent.some(s => s === TODAY.replace(/\s+/g, ' ').trim()), 'the count query is exactly today\'s string');
    assert.ok(absent.every(s => !/NOT IN/.test(s) && !/#bind/.test(s)), 'unset: the count query is never bound');
    const empty = await run('');
    assert.deepEqual(empty.filter(s => /GROUP BY/.test(s)), absent.filter(s => /GROUP BY/.test(s)), 'empty sends the same count SQL as unset');
    assert.ok(empty.every(s => !/NOT IN/.test(s) && !/#bind/.test(s)), 'empty: the count query is never bound');
    const listed = await run('zed');
    assert.ok(listed.some(s => /NOT IN \(\?\) GROUP BY/.test(s)), 'a listed id is the only thing that adds the clause');
    assert.ok(listed.some(s => /#bind\(1\)$/.test(s)), 'and the only thing that binds');
  });
}
