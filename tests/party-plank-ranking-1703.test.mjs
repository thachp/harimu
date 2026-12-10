/** #1703 (docs politics/elections §9.4, ai-leadership §8.8; follow-up to #831 and #1687): HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED (GRAY 127, HARIMU_GRAY_PACK_2), and only while HARIMU_PLANK_VOTES_ENABLED is on too (ARC A3).
 *  The Kindle government read gains `partyPlankRanking: { partyName, planks: [{ key, card, votes }] }`: the sitting President's party's catalog planks with at least one up-vote from a CURRENT member, most votes first then catalog order,
 *  at most 5, counts only. The leader panel lists them under "Party plank up-votes". Either flag off, non-Kindle, no closed cycle, no roster match or no up-vote: no key, no section; gated off adds no read.
 *  SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { localRuntime } from './helpers/local-runtime.mjs';
import { componentModule } from './helpers/component-module.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, FLAG_PACK_BINDINGS } from '../lib/flag-pack.mjs';
import { simulateGovernment } from '../lib/government.ts';

const FLAG = 'HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED', PLANKS = 'HARIMU_PLANK_VOTES_ENABLED', both = { [FLAG]: 'true', [PLANKS]: 'true' };
const loadLib = async t => { const r = await localRuntime({ backend: 'sqlite' }); t.after(() => r.close()); return { lib: await r.importModule('lib/kindle-party-plank-ranking.ts'), catalog: (await r.importModule('lib/kindle-parties.ts')).pledgeCatalog }; };
const row = (winner, names = ['Ines Varro', 'Tobin Achterberg', 'Mara Quell']) => ({ candidates_json: JSON.stringify(['ines-varro', 'tobin-achterberg', 'mara-quell'].map((id, i) => ({ id, name: names[i], platform: 'p' }))), result_json: JSON.stringify({ winner }) });
const stub = (rows, counts) => { const calls = []; return { calls, prepare: sql => ({ bind: () => ({ all: async () => { calls.push(sql); return { results: /party_plank_votes/.test(sql) ? counts : rows }; } }) }) }; };
const plankCalls = d => d.calls.filter(q => /party_plank_votes/.test(q)).length;

test('pure: planks with at least one up-vote, most votes first then catalog order, capped at 5, unknown keys and bad counts dropped', async t => {
  const { lib, catalog } = await loadLib(t), k = catalog.map(p => p.key), card = key => catalog.find(p => p.key === key).card;
  assert.equal(lib.partyPlankCap, 5);
  const plank = (key, votes) => ({ key, card: card(key), votes });
  assert.deepEqual(lib.rankPlanks([]), [], 'no votes');
  assert.deepEqual(lib.rankPlanks([{ pledge_key: k[3], n: 1 }, { pledge_key: k[1], n: 2 }, { pledge_key: k[0], n: 1 }]), [plank(k[1], 2), plank(k[0], 1), plank(k[3], 1)], 'votes desc, then catalog order, even when the counts arrive out of order');
  assert.deepEqual(lib.rankPlanks(k.map((key, i) => ({ pledge_key: key, n: 1 + (i === 7 ? 4 : 0) }))).map(p => p.key), [k[7], k[0], k[1], k[2], k[3]], 'cap of 5, a late plank with more votes first, then catalog order');
  assert.equal(lib.rankPlanks(k.slice(0, 6).map(key => ({ pledge_key: key, n: 1 }))).length, 5, 'six planks give five');
  assert.equal(lib.rankPlanks(k.slice(0, 5).map(key => ({ pledge_key: key, n: 1 }))).length, 5, 'five planks give five');
  assert.equal(lib.rankPlanks(k.slice(0, 4).map(key => ({ pledge_key: key, n: 1 }))).length, 4, 'four planks give four');
  assert.deepEqual(lib.rankPlanks([{ pledge_key: 'no-such-plank', n: 9 }, { pledge_key: k[2], n: 0 }, { pledge_key: k[4], n: Number.NaN }]), [], 'not in the catalog, zero or NaN');
  assert.deepEqual(lib.rankPlanks([{ pledge_key: k[0], n: '2' }]), [plank(k[0], 2)], 'a driver that returns the count as text');
  assert.deepEqual(lib.rankPlanks([{ pledge_key: 'a', n: 1 }, { pledge_key: 'c', n: 1 }], [{ key: 'c', card: 'C' }, { key: 'a', card: 'A' }]), [{ key: 'c', card: 'C', votes: 1 }, { key: 'a', card: 'A', votes: 1 }], 'tie: the given catalog order');
});

test('wrapper: both flags on adds one key with two reads; either flag off, other nations and null give the same object and no read; no cycle, no winner, off-roster winner or no up-votes add nothing', async t => {
  const { lib, catalog } = await loadLib(t), kindle = { nationId: 'kindle', x: 1 }, counts = [{ pledge_key: catalog[2].key, n: 2 }, { pledge_key: catalog[0].key, n: 1 }];
  const db = stub([row('ines-varro')], counts), out = await lib.withPartyPlankRanking(db, kindle, both);
  assert.deepEqual(out, { nationId: 'kindle', x: 1, partyPlankRanking: { partyName: 'Steady Hand Party', planks: [{ key: catalog[2].key, card: catalog[2].card, votes: 2 }, { key: catalog[0].key, card: catalog[0].card, votes: 1 }] } });
  assert.notEqual(out, kindle); assert.equal('partyPlankRanking' in kindle, false, 'input not mutated'); assert.equal(db.calls.length, 2, 'the closed-cycle read plus one grouped count'); assert.equal(plankCalls(db), 1);
  assert.match(db.calls.find(q => /party_plank_votes/.test(q)), /JOIN party_members m ON m\.clerk_user_id=v\.clerk_user_id AND m\.party_id=v\.party_id\s+WHERE v\.party_id=\? GROUP BY v\.pledge_key/);
  const gated = [undefined, null, {}, { [FLAG]: 'true' }, { [PLANKS]: 'true' }, { [FLAG]: 'false', [PLANKS]: 'true' }, { [FLAG]: 'true', [PLANKS]: 'false' }, { [FLAG]: 'TRUE', [PLANKS]: 'true' }, { [FLAG]: 'true', [PLANKS]: 'TRUE' }];
  for (const env of gated) { const d = stub([row('ines-varro')], counts); assert.equal(await lib.withPartyPlankRanking(d, kindle, env), kindle); assert.equal(d.calls.length, 0, `${JSON.stringify(env)}: no read`); }
  assert.deepEqual((await lib.withPartyPlankRanking(stub([row('ines-varro')], counts), kindle, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }), [PLANKS]: 'true' })).partyPlankRanking.partyName, 'Steady Hand Party', 'the ranking flag is read out of the second GRAY binding');
  for (const nation of ['korund', 'aurelle', 'ilmar']) { const d = stub([row('ines-varro')], counts), other = { nationId: nation }; assert.equal(await lib.withPartyPlankRanking(d, other, both), other); assert.equal(d.calls.length, 0, `${nation}: no read`); }
  const n = stub([], counts); assert.equal(await lib.withPartyPlankRanking(n, null, both), null); assert.equal(n.calls.length, 0);
  const none = stub([], counts); assert.equal(await lib.withPartyPlankRanking(none, kindle, both), kindle, 'no closed cycle'); assert.equal(plankCalls(none), 0, 'and no plank read without a President');
  assert.equal(await lib.withPartyPlankRanking(stub([row(null)], counts), kindle, both), kindle, 'the latest cycle has no winner');
  const off = stub([row('ines-varro', ['A New Nominee', 'Tobin Achterberg', 'Mara Quell'])], counts); assert.equal(await lib.withPartyPlankRanking(off, kindle, both), kindle, 'a winner that is not on the roster'); assert.equal(plankCalls(off), 0);
  const quiet = stub([row('ines-varro')], []); assert.equal(await lib.withPartyPlankRanking(quiet, kindle, both), kindle, 'no up-vote'); assert.equal(quiet.calls.length, 2);
  assert.equal((await lib.withPartyPlankRanking(stub([row('tobin-achterberg')], counts), kindle, both)).partyPlankRanking.partyName, 'Open Ledger Party');
  assert.equal((await lib.withPartyPlankRanking(stub([row('ines-varro', ['Corin Halloway', 'Tobin Achterberg', 'Mara Quell'])], counts), kindle, both)).partyPlankRanking.partyName, 'Steady Hand Party', 'a forged nominee in the incumbent slot');
  assert.equal((await lib.withPartyPlankRanking(stub([row('mara-quell')], counts), kindle, both)).partyPlankRanking.partyName, 'Dockside Builders');
});

test('flag: GRAY 127 at index 126 after #1687 (GRAY 126), in the registry and in HARIMU_GRAY_PACK_2; preview on, production off', () => {
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(reg.indexOf(FLAG), reg.lastIndexOf(FLAG)); assert.ok(reg.indexOf(FLAG) > reg.indexOf('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED')); assert.equal(reg.indexOf(FLAG), 126, 'zero-based dense index at the real tip while #1700 (GRAY 127) is not on dev; it becomes 127 when #1700 lands first (renumber or rematch)');
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(FLAG)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(FLAG));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${FLAG}": "${want}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const NAMES = ['Ines Varro', 'Tobin Achterberg', 'Mara Quell'];
let seq = 0;
async function cycle(r, { winner, closed = true, names = NAMES, result = winner === undefined ? undefined : { winner } }) {
  const opens = 1_000_000 + seq * 400_000; seq++; const closes = opens + 259200;
  await r.db.prepare('INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at,closed_at,result_json) VALUES (?,?,?,?,?,?,?)')
    .bind(`t1703-${seq}`, 'kindle', row('x', names).candidates_json, opens, closes, closed ? closes + 1 : null, closed && result ? JSON.stringify(result) : null).run();
}
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }
const TERM_READ = /FROM civic_elections WHERE closed_at IS NOT NULL AND result_json IS NOT NULL ORDER BY/, COUNT_READ = /FROM party_plank_votes v JOIN party_members m/;
const gov = async (r, user = 'alice') => (await r.call('citizen', user)).data.government;
async function voters(r, catalog) {
  const k = catalog.map(p => p.key), iso = new Date(r.now).toISOString();
  for (const u of ['u1', 'u2', 'u3', 'u4', 'x1', 'ex1', 'gone']) await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?, 'kindle', ?, 18, 0, 'Good standing', ?, ?)").bind(u, u, iso, iso).run();
  const join = (u, party) => r.db.prepare('INSERT INTO party_members (clerk_user_id,party_id,joined_at) VALUES (?,?,1) ON CONFLICT(clerk_user_id) DO UPDATE SET party_id=excluded.party_id').bind(u, party).run();
  const vote = (u, party, key, slot) => r.db.prepare('INSERT INTO party_plank_votes (clerk_user_id,party_id,pledge_key,voted_at,slot) VALUES (?,?,?,1,?)').bind(u, party, key, slot).run();
  for (const u of ['u1', 'u2', 'u3', 'u4', 'ex1', 'gone']) await join(u, 'steady-hand');
  return { k, join, vote };
}
for (const backend of backends) {
  test(`government read (${backend}): both flags needed; no read when gated off; exactly the closed-cycle read plus one grouped count when on; ranking, cap, ex-members, matched and unmatched president, non-Kindle`, async t => {
    seq = 0;
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const catalog = (await r.importModule('lib/kindle-parties.ts')).pledgeCatalog, { k, join, vote } = await voters(r, catalog);
    const card = key => catalog.find(p => p.key === key).card;
    await cycle(r, { winner: 'ines-varro' });
    const base = await spy(r, () => gov(r)); assert.equal('partyPlankRanking' in base.result, false, 'both flags off');
    for (const [ranking, planks, label] of [['true', undefined, 'ranking on, plank votes unset'], ['true', 'false', 'ranking on, plank votes off'], [undefined, 'true', 'plank votes on, ranking unset'], ['false', 'true', 'plank votes on, ranking off']]) {
      r.setFixtureEnv(FLAG, ranking); r.setFixtureEnv(PLANKS, planks);
      const gated = await spy(r, () => gov(r)); assert.equal('partyPlankRanking' in gated.result, false, label); assert.equal(gated.sql.filter(q => TERM_READ.test(q) || COUNT_READ.test(q)).length, 0, `${label}: no read`);
    }
    r.setFixtureEnv(FLAG, 'true'); r.setFixtureEnv(PLANKS, 'true');
    const none = await spy(r, () => gov(r)); assert.equal('partyPlankRanking' in none.result, false, 'no up-votes: no key');
    assert.equal(none.sql.filter(q => TERM_READ.test(q)).length, 1); assert.equal(none.sql.filter(q => COUNT_READ.test(q)).length, 1); assert.equal(none.sql.length, base.sql.length + 2, 'both flags on, no votes: two reads');
    // steady-hand members u1..u4 and two ex-members; open-ledger member x1
    await join('x1', 'open-ledger');
    for (const [u, keys] of [['u1', [k[0], k[1], k[2]]], ['u2', [k[0], k[1], k[3]]], ['u3', [k[0], k[4], k[5]]]]) for (const [i, key] of keys.entries()) await vote(u, 'steady-hand', key, i + 1);
    await vote('u4', 'steady-hand', 'no-such-plank', 1); await vote('x1', 'open-ledger', k[9], 1);
    await vote('ex1', 'steady-hand', k[7], 1); await vote('ex1', 'steady-hand', k[7 + 1], 2); await join('ex1', 'open-ledger'); // switched: the old party's votes stop counting
    await vote('gone', 'steady-hand', k[7], 1); await r.db.prepare("DELETE FROM party_members WHERE clerk_user_id='gone'").run(); // left: stops counting
    const on = await spy(r, () => gov(r));
    assert.deepEqual(on.result.partyPlankRanking, { partyName: 'Steady Hand Party', planks: [[k[0], 3], [k[1], 2], [k[2], 1], [k[3], 1], [k[4], 1]].map(([key, votes]) => ({ key, card: card(key), votes })) }, 'k0 3, k1 2, then k2 k3 k4 by catalog order; k5 is the sixth and capped out; ex-members, the other party and an unknown key never count');
    assert.equal(on.sql.filter(q => TERM_READ.test(q)).length, 1); assert.equal(on.sql.filter(q => COUNT_READ.test(q)).length, 1); assert.equal(on.sql.length, base.sql.length + 2, 'exactly the closed-cycle read plus one grouped count');
    const rest = { ...on.result }; delete rest.partyPlankRanking; assert.deepEqual(rest, base.result, 'the rest of the payload is unchanged');
    await join('u3', 'open-ledger'); assert.equal((await gov(r)).partyPlankRanking.planks.find(p => p.key === k[0]).votes, 2, 'a member who switches parties stops counting');
    await join('u3', 'steady-hand');
    r.setFixtureEnv(PLANKS, 'false'); assert.equal('partyPlankRanking' in await gov(r), false, 'plank votes off again: no key'); r.setFixtureEnv(PLANKS, 'true');
    r.setFixtureEnv('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED', 'true'); const bothKeys = await gov(r); assert.equal(bothKeys.pledgeTracker.presidentName, 'Ines Varro', 'composes with #1687'); assert.equal(bothKeys.partyPlankRanking.partyName, 'Steady Hand Party'); r.setFixtureEnv('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED', undefined);
    await cycle(r, { winner: 'tobin-achterberg' }); assert.deepEqual((await gov(r)).partyPlankRanking, { partyName: 'Open Ledger Party', planks: [{ key: k[9], card: card(k[9]), votes: 1 }] }, "the sitting President's party, not the viewer's: x1's one up-vote");
    await cycle(r, { winner: 'mara-quell' }); assert.equal('partyPlankRanking' in await gov(r), false, "Dockside Builders' members voted nothing");
    await cycle(r, { winner: 'ines-varro', names: ['A New Nominee', 'Tobin Achterberg', 'Mara Quell'] }); assert.equal('partyPlankRanking' in await gov(r), false, 'unmatched president: nothing, no fallback to the slot id');
    await cycle(r, { winner: 'ines-varro', names: ['Corin Halloway', 'Tobin Achterberg', 'Mara Quell'] }); assert.equal((await gov(r)).partyPlankRanking.partyName, 'Steady Hand Party', 'a forged hopeful of the same party');
    await cycle(r, { winner: 'tobin-achterberg', closed: false }); assert.equal((await gov(r)).partyPlankRanking.partyName, 'Steady Hand Party', 'an open cycle is not the sitting President');
    await cycle(r, { winner: null, result: { winner: null } }); assert.equal('partyPlankRanking' in await gov(r), false, 'the latest closed cycle has no winner');
    await cycle(r, { winner: 'ines-varro' });
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    const other = await spy(r, () => gov(r)); assert.equal('partyPlankRanking' in other.result, false, 'Kindle only'); assert.equal(other.sql.filter(q => TERM_READ.test(q) || COUNT_READ.test(q)).length, 0, 'non-Kindle: no read');
  });

  test(`government read (${backend}): the POST paths that return the government (petition, enroll) carry the key too, only with both flags on`, async t => {
    seq = 0;
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const catalog = (await r.importModule('lib/kindle-parties.ts')).pledgeCatalog, { k, vote } = await voters(r, catalog);
    await vote('u1', 'steady-hand', k[2], 1); await cycle(r, { winner: 'ines-varro' });
    r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    const enroll = async () => (await r.call('citizen', 'alice', { action: 'enroll', nationId: 'kindle', expectedNationId: 'kindle' })).data.government;
    assert.equal('partyPlankRanking' in await enroll(), false, 'enroll, both flags off');
    r.setFixtureEnv(FLAG, 'true'); assert.equal('partyPlankRanking' in await enroll(), false, 'enroll, plank votes off');
    r.setFixtureEnv(PLANKS, 'true');
    const want = { partyName: 'Steady Hand Party', planks: [{ key: k[2], card: catalog[2].card, votes: 1 }] };
    assert.deepEqual((await enroll()).partyPlankRanking, want, 'enroll');
    const petition = (await r.call('citizen', 'alice', { action: 'government-petition', topic: 'work', requestId: crypto.randomUUID() })).data.government;
    assert.deepEqual(petition.partyPlankRanking, want, 'petition (one per citizen per day, so filed once, both flags on)');
  });
}

test('panel: one "Party plank up-votes" section from the payload, Kindle only, after Platform pledges, counts only; the section is the only difference', async () => {
  const { LeaderPanel } = await import(await componentModule(fileURLToPath(new URL('../app/leader-panel.tsx', import.meta.url))));
  const snap = nationId => simulateGovernment({ nationId, availableBudgetMinor: 0, foodSecurity: 35, petitionCounts: {} });
  const html = (nationId, extra) => renderToStaticMarkup(React.createElement(LeaderPanel, { snapshot: { ...snap(nationId), ...extra } }));
  const ranking = { partyName: 'Steady Hand Party', planks: [{ key: 'a', card: 'A job for every Resident who wants one', votes: 3 }, { key: 'b', card: 'Hire for public works', votes: 1 }] };
  const none = html('kindle', {}); assert.doesNotMatch(none, /Party plank up-votes/);
  const withKey = html('kindle', { partyPlankRanking: ranking });
  assert.match(withKey, /<section aria-label="Party plank up-votes"><h4>Party plank up-votes<\/h4><p>Steady Hand Party /);
  assert.ok(withKey.includes('<li>A job for every Resident who wants one · 3 up-votes</li>')); assert.ok(withKey.includes('<li>Hire for public works · 1 up-vote</li>'));
  assert.equal((withKey.match(/<section aria-label="Party plank up-votes">/g) ?? []).length, 1);
  assert.equal(withKey.replace(/<section aria-label="Party plank up-votes">.*?<\/section>/, ''), none, 'the section is the only difference');
  assert.doesNotMatch(html('korund', { partyPlankRanking: ranking }), /Party plank up-votes/, 'Kindle only');
  const pledges = { presidentName: 'Ines Varro', partyName: 'Steady Hand Party', pledges: [{ key: 'p', card: 'Hire for public works' }] }, both2 = html('kindle', { pledgeTracker: pledges, partyPlankRanking: ranking });
  assert.ok(both2.indexOf('Platform pledges</h4>') > 0 && both2.indexOf('Platform pledges</h4>') < both2.indexOf('Party plank up-votes</h4>'), 'after Platform pledges');
  assert.equal(readFileSync('app/api/citizen/route.ts', 'utf8').match(/await withPartyPlankRanking\(database, await withPledgeTracker\(database, withPresidentialDeadline\(withAssemblyDeadline\(withCyclePhase\(/g).length, 3, 'all three government responses');
});

test('mutants die: both flags, nation, roster match, cap, order, zero filter, member join, party filter, payload, read count, panel and route wiring (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-party-plank-ranking.ts', P = 'app/leader-panel.tsx', R = 'app/api/citizen/route.ts', G = 'government read', A = `pure:|wrapper:|${G}`;
  const cases = [
    { file: L, find: ' && plankVotesFlagOn(env)', replace: '', pattern: A },
    { file: L, find: 'flagOn(env, KINDLE_PARTY_PLANK_RANKING_FLAG) && ', replace: '', pattern: A },
    { file: L, find: "snapshot.nationId !== 'kindle' || ", replace: '', pattern: A },
    { file: L, find: 'candidate.name === terms.incumbentName', replace: 'candidate.name !== terms.incumbentName', pattern: A },
    { file: L, find: 'if (!party) return snapshot;', replace: 'if (!party) return { ...snapshot, partyPlankRanking: { partyName: "", planks: [] } };', pattern: A },
    { file: L, find: '.filter(plank => plank.votes > 0)', replace: '.filter(plank => plank.votes >= 0)', pattern: A },
    { file: L, find: 'b.votes - a.votes || a.order - b.order', replace: 'a.votes - b.votes || a.order - b.order', pattern: A },
    { file: L, find: '.slice(0, partyPlankCap)', replace: '.slice(0, partyPlankCap + 1)', pattern: A },
    { file: L, find: '.slice(0, partyPlankCap)', replace: '.slice(0, partyPlankCap - 1)', pattern: A },
    { file: L, find: 'export const partyPlankCap = 5;', replace: 'export const partyPlankCap = 3;', pattern: A },
    { file: L, find: 'JOIN party_members m ON m.clerk_user_id=v.clerk_user_id AND m.party_id=v.party_id', replace: 'JOIN party_members m ON m.clerk_user_id=v.clerk_user_id', pattern: A },
    { file: L, find: 'FROM party_plank_votes v JOIN party_members m', replace: 'FROM party_plank_votes v LEFT JOIN party_members m', pattern: A },
    { file: L, find: 'WHERE v.party_id=?', replace: 'WHERE v.party_id<>?', pattern: A },
    { file: L, find: 'partyName: party.name', replace: 'partyName: party.id', pattern: A },
    { file: L, find: 'return planks.length ? {', replace: 'return true ? {', pattern: A },
    { file: L, find: 'card: plank.card, votes:', replace: 'card: plank.key, votes:', pattern: A },
    { file: L, find: 'readPresidentialTerms(db);', replace: 'readPresidentialTerms(db); await readPresidentialTerms(db);', pattern: A },
    { file: P, find: "{snapshot.partyPlankRanking && snapshot.nationId==='kindle' &&", replace: '{snapshot.partyPlankRanking &&', pattern: 'panel:' },
    { file: P, find: '<h4>Party plank up-votes</h4>', replace: '<h4>Plank Ranking</h4>', pattern: 'panel:' },
    { file: P, find: "item.votes === 1 ? 'up-vote' : 'up-votes'", replace: "'up-votes'", pattern: 'panel:' },
    { file: R, find: '    government: withCycleCalendar(await withPartyPlankRanking(database, ', replace: '    government: await ((db, value) => value)(database, ', pattern: G },
    { file: R, find: 'ok:true, government: withCycleCalendar(await withPartyPlankRanking(database, ', replace: 'ok:true, government: await ((db, value) => value)(database, ', pattern: G },
    { file: R, find: 'government:withCycleCalendar(await withPartyPlankRanking(database, ', replace: 'government:await ((db, value) => value)(database, ', pattern: G },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/party-plank-ranking-1703.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
