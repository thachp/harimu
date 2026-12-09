/** #1612 (docs politics/elections §9.2, Term limits row: "AI President: 2 consecutive terms; may run again after one term out"): HARIMU_KINDLE_TERM_LIMIT_ENABLED (GRAY 117).
 *  The Kindle government read gains `presidentialTerms` (the sitting President's consecutive terms, capped at the existing KINDLE_MAX_CONSECUTIVE_TERMS = 2), derived on read from closed
 *  presidential result_json; the leader panel shows one line. Read-only: no write, no migration, no ballot change. Flag off: no key, no civic_elections read, no line. SQLite + PGlite.
 *  Mutants run in mutantTree() copies only (never lib/). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { localRuntime } from './helpers/local-runtime.mjs';
import { componentModule } from './helpers/component-module.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { simulateGovernment } from '../lib/government.ts';
import { KINDLE_MAX_CONSECUTIVE_TERMS } from '../lib/kindle-election.ts';
import { KINDLE_TERM_LIMIT_FLAG, consecutivePresidentialTerms, kindleTermLimitEnabled, termLimitLine } from '../lib/kindle-term-limit.ts';

const win = (winnerId, winnerName = winnerId && `Name of ${winnerId}`) => ({ winnerId, winnerName });
const payload = t => ({ ...t, line: termLimitLine(t), proposal: true });
const A = win('ines-varro', 'Ines Varro'), B = win('tobin-achterberg', 'Tobin Achterberg');

test('pure: streak of the latest winner over consecutive closed cycles, capped at the docs limit; a loss, a no-winner cycle or a missing result resets it', () => {
  assert.equal(KINDLE_MAX_CONSECUTIVE_TERMS, 2);
  assert.equal(consecutivePresidentialTerms([]), null, 'before any result');
  assert.equal(consecutivePresidentialTerms([win(null)]), null, 'the latest cycle has no winner');
  assert.equal(consecutivePresidentialTerms([win(null), A]), null, 'a no-winner latest cycle names nobody');
  assert.deepEqual(consecutivePresidentialTerms([A]), { incumbentId: 'ines-varro', incumbentName: 'Ines Varro', terms: 1, maxConsecutiveTerms: 2, mustSitOut: false });
  assert.deepEqual(consecutivePresidentialTerms([A, A]), { incumbentId: 'ines-varro', incumbentName: 'Ines Varro', terms: 2, maxConsecutiveTerms: 2, mustSitOut: true });
  assert.equal(consecutivePresidentialTerms([A, A, A]).terms, 2, 'capped at the limit');
  assert.equal(consecutivePresidentialTerms([A, A, A, A]).mustSitOut, true);
  assert.equal(consecutivePresidentialTerms([A, B]).terms, 1, 'a different winner resets');
  assert.equal(consecutivePresidentialTerms([B, A, A]).terms, 1);
  assert.equal(consecutivePresidentialTerms([A, win(null), A]).terms, 1, 'a no-winner cycle resets');
  assert.equal(consecutivePresidentialTerms([win('ines-varro', 'Other Nominee'), A]).terms, 1, 'the same slot with a different nominee is a different persona');
  assert.equal(consecutivePresidentialTerms([{ winnerId: 'x', winnerName: null }]), null);
  assert.equal(consecutivePresidentialTerms([{ winnerId: null, winnerName: 'Ines Varro' }]), null, 'a name without a winner id names nobody');
  assert.equal(consecutivePresidentialTerms([A, A], 3).terms, 2, 'the cap is the argument');
  assert.equal(consecutivePresidentialTerms([A, A], 1).terms, 1);
});

test('copy: proposal wording; the sit-out sentence only when mustSitOut; only the limit and the derived count appear as numbers', () => {
  const one = termLimitLine(consecutivePresidentialTerms([A])), two = termLimitLine(consecutivePresidentialTerms([A, A]));
  assert.equal(one, 'A President may serve at most 2 consecutive terms. Ines Varro is serving term 1 of 2.');
  assert.equal(two, 'A President may serve at most 2 consecutive terms. Ines Varro is serving term 2 of 2. Ines Varro must sit out the next race and may run again after one term out.');
  assert.doesNotMatch(one, /sit out|run again/);
  for (const line of [one, two]) assert.deepEqual(line.match(/\d+/g).filter(n => !['1', '2'].includes(n)), []);
  });

test('flag: exact "true" (direct or GRAY pack), GRAY 117 appended after #1600, preview on and production off', () => {
  assert.equal(KINDLE_TERM_LIMIT_FLAG, 'HARIMU_KINDLE_TERM_LIMIT_ENABLED');
  assert.equal(kindleTermLimitEnabled({ HARIMU_KINDLE_TERM_LIMIT_ENABLED: 'true' }), true);
  assert.equal(kindleTermLimitEnabled({ HARIMU_GRAY_PACK: JSON.stringify({ HARIMU_KINDLE_TERM_LIMIT_ENABLED: 'true' }) }), true);
  for (const off of [undefined, null, {}, { HARIMU_KINDLE_TERM_LIMIT_ENABLED: 'false' }, { HARIMU_KINDLE_TERM_LIMIT_ENABLED: 'TRUE' }, { HARIMU_GRAY_PACK: '{bad' }]) assert.equal(kindleTermLimitEnabled(off), false);
  const pack = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(pack.indexOf(KINDLE_TERM_LIMIT_FLAG), pack.lastIndexOf(KINDLE_TERM_LIMIT_FLAG)); assert.ok(pack.indexOf(KINDLE_TERM_LIMIT_FLAG) > pack.indexOf('HARIMU_RANK_BRAG_ENABLED'));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) assert.match(readFileSync(file, 'utf8'), new RegExp(`"HARIMU_KINDLE_TERM_LIMIT_ENABLED": "${want}"`), file);
});

const SLATE = names => JSON.stringify([['ines-varro', 0], ['tobin-achterberg', 1], ['mara-quell', 2]].map(([id, i]) => ({ id, name: names?.[i] ?? { 'ines-varro': 'Ines Varro', 'tobin-achterberg': 'Tobin Achterberg', 'mara-quell': 'Mara Quell' }[id], platform: 'p' })));
let seq = 0;
async function cycle(r, { winner, closed = true, names, result = winner === undefined ? undefined : { winner } }) {
  const opens = 1_000_000 + seq * 400_000; seq++;
  const closes = opens + 259200;
  await r.db.prepare('INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at,closed_at,result_json) VALUES (?,?,?,?,?,?,?)')
    .bind(`t1612-${seq}`, 'kindle', SLATE(names), opens, closes, closed ? closes + 1 : null, closed && result ? JSON.stringify(result) : null).run();
}
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }
const gov = async (r, user = 'alice') => (await r.call('citizen', user)).data.government;

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`government read (${backend}): flag off is no key and no civic_elections term read; on, the latest closed winner's streak, capped, with resets, no-winner and before-any-result cases`, async t => {
    seq = 0;
    const r = await localRuntime({ backend }); t.after(() => r.close());
    await cycle(r, { winner: 'ines-varro' });
    const off = await spy(r, () => gov(r));
    assert.equal('presidentialTerms' in off.result, false); assert.equal(off.sql.some(q => /FROM civic_elections WHERE closed_at IS NOT NULL AND result_json IS NOT NULL ORDER BY/.test(q)), false, 'flag off reads nothing');
    r.setFixtureEnv('HARIMU_KINDLE_TERM_LIMIT_ENABLED', 'false'); assert.equal('presidentialTerms' in await gov(r), false);
    r.setFixtureEnv('HARIMU_KINDLE_TERM_LIMIT_ENABLED', 'true');
    const one = await spy(r, () => gov(r));
    assert.deepEqual(one.result.presidentialTerms, { incumbentId: 'ines-varro', incumbentName: 'Ines Varro', terms: 1, maxConsecutiveTerms: 2, mustSitOut: false, line: 'A President may serve at most 2 consecutive terms. Ines Varro is serving term 1 of 2.', proposal: true });
    assert.ok(one.sql.every(q => !/^\s*(INSERT|UPDATE|DELETE)/i.test(q) || !/civic_elections/.test(q)), 'no write to civic_elections from the term read');
    await cycle(r, { winner: 'ines-varro' });
    assert.deepEqual((await gov(r)).presidentialTerms, payload(consecutivePresidentialTerms([A, A])));
    assert.match((await gov(r)).presidentialTerms.line, /must sit out the next race/);
    await cycle(r, { winner: 'ines-varro' });
    assert.equal((await gov(r)).presidentialTerms.terms, 2, 'capped');
    await cycle(r, { winner: 'tobin-achterberg' });
    assert.deepEqual((await gov(r)).presidentialTerms, payload(consecutivePresidentialTerms([B])), 'a different winner resets');
    await cycle(r, { winner: 'tobin-achterberg', names: ['Ines Varro', 'Tobin Achterberg', 'Mara Quell'] });
    assert.equal((await gov(r)).presidentialTerms.terms, 2);
    await cycle(r, { winner: 'tobin-achterberg', names: ['Ines Varro', 'A New Nominee', 'Mara Quell'] });
    assert.equal((await gov(r)).presidentialTerms.terms, 1, 'a different nominee in the same slot is another persona');
    await cycle(r, { winner: null, result: { winner: null } });
    assert.equal('presidentialTerms' in await gov(r), false, 'the latest cycle has no winner: nobody sits');
    await cycle(r, { winner: 'mara-quell', closed: false });
    assert.equal('presidentialTerms' in await gov(r), false, 'an open cycle is not a closed term (the no-winner cycle is still the latest closed one)');
    await cycle(r, { winner: 'mara-quell' });
    assert.equal((await gov(r)).presidentialTerms.terms, 1);
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    const korund = await spy(r, () => gov(r));
    assert.equal('presidentialTerms' in korund.result, false, 'Kindle only'); assert.equal(korund.sql.some(q => /FROM civic_elections WHERE closed_at IS NOT NULL AND result_json IS NOT NULL ORDER BY/.test(q)), false, 'outside Kindle nothing is read');
  });

  test(`government read (${backend}): before any closed result there is no key; a malformed or unknown winner names nobody`, async t => {
    seq = 0;
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv('HARIMU_KINDLE_TERM_LIMIT_ENABLED', 'true');
    assert.equal('presidentialTerms' in await gov(r), false, 'no rows');
    await cycle(r, { winner: 'ines-varro', closed: false });
    assert.equal('presidentialTerms' in await gov(r), false, 'only an open cycle');
    await cycle(r, { winner: 'nobody-here' });
    assert.equal('presidentialTerms' in await gov(r), false, 'a winner outside the stored slate');
    await cycle(r, { winner: 'x', result: { weird: true } });
    assert.equal('presidentialTerms' in await gov(r), false, 'no winner field');
    await cycle(r, { winner: 'ines-varro' }); await cycle(r, { winner: undefined });
    assert.equal((await gov(r)).presidentialTerms.terms, 1, 'a closed row with no stored result is not a counted cycle');
  });
}

test('flag off the rest of the payload is byte-identical (key absent); panel: the term line only with the key, mustSitOut copy only when true', async () => {
  const { LeaderPanel } = await import(await componentModule(fileURLToPath(new URL('../app/leader-panel.tsx', import.meta.url))));
  const snapshot = simulateGovernment({ nationId: 'kindle', availableBudgetMinor: 0, foodSecurity: 35, petitionCounts: {} });
  const html = props => renderToStaticMarkup(React.createElement(LeaderPanel, { snapshot: { ...snapshot, ...props } }));
  const none = html({});
  assert.doesNotMatch(none, /Term limit|consecutive terms/);
  const one = html({ presidentialTerms: payload(consecutivePresidentialTerms([A])) }), two = html({ presidentialTerms: payload(consecutivePresidentialTerms([A, A])) });
  assert.match(one, /aria-label="Term limit"[^>]*>A President may serve at most 2 consecutive terms\. Ines Varro is serving term 1 of 2\.</);
  assert.doesNotMatch(one, /must sit out/); assert.match(two, /serving term 2 of 2\. Ines Varro must sit out the next race and may run again after one term out\./);
  assert.equal(one.replace(/<p role="status" aria-label="Term limit">.*?<\/p>/, ''), none, 'the line is the only difference');
  const korund = renderToStaticMarkup(React.createElement(LeaderPanel, { snapshot: { ...simulateGovernment({ nationId: 'korund', availableBudgetMinor: 0, foodSecurity: 35, petitionCounts: {} }), presidentialTerms: payload(consecutivePresidentialTerms([A])) } }));
  assert.doesNotMatch(korund, /consecutive terms/, 'Kindle only');
  const route = readFileSync('app/api/citizen/route.ts', 'utf8');
  assert.equal(route.match(/withPresidentialTerms\(database/g).length, 3, 'all three government responses');
});

test('mutants die: flag, nation, cap, streak, reset, persona, slate lookup, no-winner, query order and limit, panel (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-term-limit.ts', P = 'app/leader-panel.tsx', R = 'app/api/citizen/route.ts', G = 'government read', U = 'pure:|copy:', S = 'flag off the rest';
  const cases = [
    { file: L, find: '!kindleTermLimitEnabled(env)', replace: 'false', pattern: G },
    { file: L, find: "snapshot.nationId !== 'kindle' || ", replace: '', pattern: G },
    { file: L, find: 'terms = Math.min(terms, max);', replace: '', pattern: U },
    { file: L, find: 'terms >= max', replace: 'terms > max', pattern: U },
    { file: L, find: 'if (cycle.winnerName !== latest.winnerName) break;', replace: 'if (cycle.winnerName === null) break;', pattern: U },
    { file: L, find: 'cycle.winnerName !== latest.winnerName', replace: 'cycle.winnerId !== latest.winnerId', pattern: U },
    { file: L, find: '!latest.winnerId || ', replace: '', pattern: U },
    { file: L, find: 'ORDER BY opens_at DESC, id DESC LIMIT ?', replace: 'ORDER BY opens_at ASC, id ASC LIMIT ?', pattern: G },
    { file: L, find: 'closed_at IS NOT NULL AND result_json IS NOT NULL', replace: 'closed_at IS NOT NULL', pattern: G },
    { file: L, find: 'slate.find(candidate => candidate.id === winner)?.name', replace: 'winner', pattern: G },
    { file: L, find: ' } } : snapshot;', replace: ' } } : { ...snapshot, presidentialTerms: null as never };', pattern: G },
    { file: L, find: '${t.mustSitOut ?', replace: '${true ?', pattern: U },
    { file: L, find: 'proposal: true as const', replace: 'proposal: false as never', pattern: G },
    { file: P, find: '{snapshot.presidentialTerms && snapshot.nationId===\'kindle\' &&', replace: '{snapshot.presidentialTerms &&', pattern: S },
    { file: R, find: "withPresidentialTerms(database, await withHoarvaleBills(database, await withPolicyLedger(database, governmentRead", replace: "withHoarvaleBills(database, await withPolicyLedger(database, governmentRead", pattern: S },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/term-limit-1612.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
