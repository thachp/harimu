/** #1687 (docs politics/elections §9.1 Governing row, §9.4 Platform cards, ai-leadership §8.6 Pledge Tracker): HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED (GRAY 126, HARIMU_GRAY_PACK_2).
 *  The Kindle government read gains `pledgeTracker: { presidentName, partyName, pledges: [{ key, card }] }`: the sitting President's roster pledges with the catalog's card text, the sitting President being the
 *  winner of the latest closed presidential cycle matched to the roster by stored name (the #1612 reader, one civic_elections read). The leader panel lists them under "Platform pledges". Pledges only: no status.
 *  Flag off, a non-Kindle citizen, no closed cycle, no stored winner, a name off the roster or a key off the catalog: no key, no section, and with the flag off or non-Kindle no read. SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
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

const FLAG = 'HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED', on = { [FLAG]: 'true' };
const INES = { presidentName: 'Ines Varro', partyName: 'Steady Hand Party', pledges: [['jobs-full-employment', 'A job for every Resident who wants one'], ['jobs-public-works', 'Hire for public works'], ['trade-careful-deals', 'No trade deal that costs Kindle jobs'], ['jobs-mines', 'Reopen frontier mine shifts']].map(([key, card]) => ({ key, card })) };
const CORIN = { presidentName: 'Corin Halloway', partyName: 'Steady Hand Party', pledges: [['jobs-public-works', 'Hire for public works'], ['jobs-mines', 'Reopen frontier mine shifts'], ['trade-careful-deals', 'No trade deal that costs Kindle jobs']].map(([key, card]) => ({ key, card })) };
const loadLib = async t => { const r = await localRuntime({ backend: 'sqlite' }); t.after(() => r.close()); return { lib: await r.importModule('lib/kindle-pledge-tracker.ts'), rules: await r.importModule('lib/primaries-rules.ts') }; };
const row = (winner, names = ['Ines Varro', 'Tobin Achterberg', 'Mara Quell']) => ({ candidates_json: JSON.stringify(['ines-varro', 'tobin-achterberg', 'mara-quell'].map((id, i) => ({ id, name: names[i], platform: 'p' }))), result_json: JSON.stringify({ winner }) });
const stub = rows => { const calls = []; return { calls, prepare: sql => ({ bind: () => ({ all: async () => { calls.push(sql); return { results: rows }; } }) }) }; };

test('pure: every roster hopeful, incumbent and forged, maps to its party and its catalog cards in roster order; a name off the roster gives nothing', async t => {
  const { lib, rules } = await loadLib(t);
  assert.equal(rules.hopefuls.length, 9);
  for (const h of rules.hopefuls) {
    const got = lib.platformPledgesOf(h.name); assert.ok(got, h.name); assert.equal(got.presidentName, h.name);
    assert.deepEqual(got.pledges.map(p => p.key), h.pledges, `${h.name}: roster order`); assert.ok(got.pledges.every(p => p.card.length > 0 && p.card.length <= 80));
    assert.ok(got.pledges.length >= 3 && got.pledges.length <= 5);
  }
  assert.deepEqual(lib.platformPledgesOf('Ines Varro'), INES); assert.deepEqual(lib.platformPledgesOf('Corin Halloway'), CORIN);
  assert.equal(lib.platformPledgesOf('Tobin Achterberg').partyName, 'Open Ledger Party'); assert.equal(lib.platformPledgesOf('Mara Quell').partyName, 'Dockside Builders');
  for (const miss of ['A New Nominee', '', 'ines varro', 'Ines Varro ', undefined]) assert.equal(lib.platformPledgesOf(miss), null, String(miss));
});

test('pure: a roster party that does not exist, or a pledge key that is not in the catalog, gives nothing', async t => {
  const { lib } = await loadLib(t);
  const roster = [{ partyId: 'steady-hand', name: 'Hit', pledges: ['jobs-public-works', 'jobs-mines', 'trade-careful-deals'] }, { partyId: 'steady-hand', name: 'Bad key', pledges: ['jobs-public-works', 'no-such-pledge', 'jobs-mines'] }, { partyId: 'no-such-party', name: 'Bad party', pledges: ['jobs-mines'] }];
  assert.equal(lib.platformPledgesOf('Hit', roster).pledges.length, 3);
  assert.equal(lib.platformPledgesOf('Bad key', roster), null, 'one unknown key refuses the whole list'); assert.equal(lib.platformPledgesOf('Bad party', roster), null);
});

test('pure: the wrapper adds one key for Kindle with the flag on and reads once; flag off, other nations and null return the same object and read nothing; no cycle, no winner or an off-roster winner add nothing', async t => {
  const { lib } = await loadLib(t), kindle = { nationId: 'kindle', x: 1 };
  const db = stub([row('ines-varro')]), out = await lib.withPledgeTracker(db, kindle, on);
  assert.notEqual(out, kindle); assert.deepEqual(out, { nationId: 'kindle', x: 1, pledgeTracker: INES }); assert.equal('pledgeTracker' in kindle, false, 'input not mutated'); assert.equal(db.calls.length, 1, 'exactly one read');
  for (const off of [undefined, null, {}, { [FLAG]: 'false' }, { [FLAG]: 'TRUE' }]) { const d = stub([row('ines-varro')]); assert.equal(await lib.withPledgeTracker(d, kindle, off), kindle); assert.equal(d.calls.length, 0, `flag ${JSON.stringify(off)}: no read`); }
  for (const nation of ['korund', 'aurelle', 'ilmar']) { const d = stub([row('ines-varro')]), other = { nationId: nation }; assert.equal(await lib.withPledgeTracker(d, other, on), other); assert.equal(d.calls.length, 0, `${nation}: no read`); }
  const d = stub([]); assert.equal(await lib.withPledgeTracker(d, null, on), null); assert.equal(d.calls.length, 0);
  assert.equal(await lib.withPledgeTracker(stub([]), kindle, on), kindle, 'no closed cycle');
  assert.equal(await lib.withPledgeTracker(stub([row(null)]), kindle, on), kindle, 'the latest cycle has no winner');
  assert.equal(await lib.withPledgeTracker(stub([row('ines-varro', ['A New Nominee', 'Tobin Achterberg', 'Mara Quell'])]), kindle, on), kindle, 'a winner that is not on the roster');
  assert.deepEqual((await lib.withPledgeTracker(stub([row('ines-varro', ['Corin Halloway', 'Tobin Achterberg', 'Mara Quell'])]), kindle, on)).pledgeTracker, CORIN, 'a primary nominee in the incumbent slot');
  assert.equal(lib.kindlePledgeTrackerEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('flag: GRAY 126 at index 125 after #1686 (GRAY 125, index 124), in the registry and in HARIMU_GRAY_PACK_2; preview on, production off', () => {
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(reg.indexOf(FLAG), reg.lastIndexOf(FLAG)); assert.ok(reg.indexOf(FLAG) > reg.indexOf('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED')); assert.equal(reg.indexOf(FLAG), 125, 'zero-based dense index; #1686 (GRAY 125) is at index 124, this is at the tip');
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
    .bind(`t1687-${seq}`, 'kindle', row('x', names).candidates_json, opens, closes, closed ? closes + 1 : null, closed && result ? JSON.stringify(result) : null).run();
}
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }
const TERM_READ = /FROM civic_elections WHERE closed_at IS NOT NULL AND result_json IS NOT NULL ORDER BY/;
const gov = async (r, user = 'alice') => (await r.call('citizen', user)).data.government;
for (const backend of backends) {
  test(`government read (${backend}): flag off adds no read and no key; on with Kindle, exactly one read and the roster pledges; unmatched president, roster miss, open or absent cycle and non-Kindle have no key`, async t => {
    seq = 0;
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const none = await spy(r, () => gov(r)); assert.equal('pledgeTracker' in none.result, false, 'closed cycle absent');
    await cycle(r, { winner: 'ines-varro' });
    const off = await spy(r, () => gov(r)); assert.equal('pledgeTracker' in off.result, false, 'flag off'); assert.equal(off.sql.filter(q => TERM_READ.test(q)).length, 0, 'flag off: no civic_elections read');
    r.setFixtureEnv(FLAG, 'false'); assert.equal('pledgeTracker' in await gov(r), false);
    r.setFixtureEnv(FLAG, 'true');
    const got = await spy(r, () => gov(r)); assert.deepEqual(got.result.pledgeTracker, INES);
    assert.equal(got.sql.filter(q => TERM_READ.test(q)).length, 1, 'flag on, Kindle: exactly one read'); assert.equal(got.sql.length, off.sql.length + 1, 'and nothing else added');
    const rest = { ...got.result }; delete rest.pledgeTracker; assert.deepEqual(rest, off.result, 'the rest of the payload is unchanged');
    await cycle(r, { winner: 'ines-varro', names: ['Corin Halloway', 'Tobin Achterberg', 'Mara Quell'] }); assert.deepEqual((await gov(r)).pledgeTracker, CORIN, 'a forged hopeful who won the primary');
    await cycle(r, { winner: 'ines-varro', names: ['A New Nominee', 'Tobin Achterberg', 'Mara Quell'] }); assert.equal('pledgeTracker' in await gov(r), false, 'roster miss: nothing, no fallback to the slot id');
    await cycle(r, { winner: 'tobin-achterberg' }); assert.equal((await gov(r)).pledgeTracker.presidentName, 'Tobin Achterberg');
    await cycle(r, { winner: 'mara-quell', closed: false }); assert.equal((await gov(r)).pledgeTracker.presidentName, 'Tobin Achterberg', 'an open cycle is not the sitting President');
    await cycle(r, { winner: null, result: { winner: null } }); assert.equal('pledgeTracker' in await gov(r), false, 'the latest closed cycle has no winner');
    await cycle(r, { winner: 'mara-quell' }); const last = await spy(r, () => gov(r)); assert.deepEqual([last.result.pledgeTracker.presidentName, last.result.pledgeTracker.partyName], ['Mara Quell', 'Dockside Builders']);
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    const other = await spy(r, () => gov(r)); assert.equal('pledgeTracker' in other.result, false, 'Kindle only'); assert.equal(other.sql.filter(q => TERM_READ.test(q)).length, 0, 'non-Kindle: no read');
  });

  test(`government read (${backend}): the POST paths that return the government (petition, enroll) carry the key too`, async t => {
    seq = 0;
    const r = await localRuntime({ backend }); t.after(() => r.close());
    await cycle(r, { winner: 'ines-varro' });
    r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    const enroll = async () => (await r.call('citizen', 'alice', { action: 'enroll', nationId: 'kindle', expectedNationId: 'kindle' })).data.government; // already Kindle: the repeat choice returns the read
    assert.equal('pledgeTracker' in await enroll(), false, 'enroll, flag off');
    r.setFixtureEnv(FLAG, 'true');
    assert.deepEqual((await enroll()).pledgeTracker, INES, 'enroll');
    const petition = (await r.call('citizen', 'alice', { action: 'government-petition', topic: 'work', requestId: crypto.randomUUID() })).data.government;
    assert.deepEqual(petition.pledgeTracker, INES, 'petition (one per citizen per day, so filed once, flag on)');
  });
}

test('panel: one "Platform pledges" section from the payload, Kindle only, no status; the section is the only difference', async () => {
  const { LeaderPanel } = await import(await componentModule(fileURLToPath(new URL('../app/leader-panel.tsx', import.meta.url))));
  const snap = nationId => simulateGovernment({ nationId, availableBudgetMinor: 0, foodSecurity: 35, petitionCounts: {} });
  const html = (nationId, extra) => renderToStaticMarkup(React.createElement(LeaderPanel, { snapshot: { ...snap(nationId), ...extra } }));
  const none = html('kindle', {}); assert.doesNotMatch(none, /Platform pledges/);
  const withKey = html('kindle', { pledgeTracker: INES });
  assert.match(withKey, /<section aria-label="Platform pledges"><h4>Platform pledges<\/h4><p>Ines Varro · Steady Hand Party /);
  for (const p of INES.pledges) assert.ok(withKey.includes(`<li>${p.card}</li>`), p.key);
  assert.equal((withKey.match(/<section aria-label="Platform pledges">/g) ?? []).length, 1); assert.doesNotMatch(withKey, /Pledge Tracker|kept|broken|Kept|Broken/i);
  assert.equal(withKey.replace(/<section aria-label="Platform pledges">.*?<\/section>/, ''), none, 'the section is the only difference');
  assert.doesNotMatch(html('korund', { pledgeTracker: INES }), /Platform pledges/, 'Kindle only');
  const route = readFileSync('app/api/citizen/route.ts', 'utf8');
  assert.equal(route.match(/await withPledgeTracker\(database, withPresidentialDeadline\(withAssemblyDeadline\(withCyclePhase\(/g).length, 3, 'all three government responses');
});

test('mutants die: flag, nation, roster match, catalog guard, payload, party, read source, panel and route wiring (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-pledge-tracker.ts', P = 'app/leader-panel.tsx', R = 'app/api/citizen/route.ts', U = 'pure:', G = 'government read', A = `${U}|${G}`;
  const cases = [
    { file: L, find: " || !kindlePledgeTrackerEnabled(env)", replace: '', pattern: A },
    { file: L, find: "snapshot.nationId !== 'kindle' || ", replace: '', pattern: A },
    { file: L, find: 'candidate.name === presidentName', replace: 'candidate.name !== presidentName', pattern: A },
    { file: L, find: 'roster.find(candidate => candidate.name === presidentName)', replace: 'roster[0]', pattern: A },
    { file: L, find: '|| !party) return null;', replace: ') return null;', pattern: 'pure:' },
    { file: L, find: 'cards.every(', replace: 'cards.some(', pattern: 'pure:' },
    { file: L, find: 'terms ? platformPledgesOf(terms.incumbentName) : null', replace: "terms ? platformPledgesOf('Ines Varro') : null", pattern: A },
    { file: L, find: 'terms ? platformPledgesOf(terms.incumbentName) : null', replace: "platformPledgesOf(terms ? terms.incumbentName : 'Ines Varro')", pattern: A },
    { file: L, find: 'partyName: party.name', replace: 'partyName: party.id', pattern: A },
    { file: L, find: '{ ...snapshot, pledgeTracker: tracker }', replace: '{ ...snapshot, pledgeTracker: { ...tracker, pledges: tracker.pledges.slice(1) } }', pattern: A },
    { file: L, find: 'readPresidentialTerms(db);', replace: 'readPresidentialTerms(db); await readPresidentialTerms(db);', pattern: A },
    { file: P, find: "{snapshot.pledgeTracker && snapshot.nationId==='kindle' &&", replace: '{snapshot.pledgeTracker &&', pattern: 'panel:' },
    { file: P, find: '<h4>Platform pledges</h4>', replace: '<h4>Pledge Tracker</h4>', pattern: 'panel:' },
    { file: P, find: '<li key={item.key}>{item.card}</li>', replace: '<li key={item.key}>{item.key}</li>', pattern: 'panel:' },
    { file: R, find: '    government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, ', replace: '    government: withCycleCalendar(await withPartyPlankRanking(database, await ((db, value) => value)(database, ', pattern: G },
    { file: R, find: 'ok:true, government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, ', replace: 'ok:true, government: withCycleCalendar(await withPartyPlankRanking(database, await ((db, value) => value)(database, ', pattern: G },
    { file: R, find: 'government:withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, ', replace: 'government:withCycleCalendar(await withPartyPlankRanking(database, await ((db, value) => value)(database, ', pattern: G },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/pledge-tracker-1687.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
