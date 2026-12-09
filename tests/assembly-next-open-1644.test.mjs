/** #1644 (docs politics/elections §9.1, Governing row "Mid-term Assembly election at day 60"): HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED (GRAY 120, HARIMU_GRAY_PACK_2).
 *  GET /api/assembly already returns `nextOpensAt` (epoch seconds, #351). With the flag on, a waiting or closed snapshot also carries `nextOpen: { at (UTC ms), line, proposal: true }` and the Assembly panel shows the line.
 *  Flag off, an open election, a null nextOpensAt, or a non-Kindle caller: no key, no line, the same SQL. A label only. SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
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
import { KINDLE_ASSEMBLY_NEXT_OPEN_FLAG, assemblyNextOpenLine, kindleAssemblyNextOpenEnabled, withAssemblyNextOpen } from '../lib/kindle-assembly-next-open.ts';

const DAY = 86400, W = 72 * 3600;
const iso = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

test('pure: the line is the UTC date; waiting and closed gain nextOpen, open and null/invalid do not; flag off is the same object', () => {
  const on = { HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED: 'true' }, at = 1_800_000_000;
  assert.equal(assemblyNextOpenLine(at * 1000), `The next mid-term Assembly election opens ${iso(at * 1000)} UTC.`);
  assert.equal(assemblyNextOpenLine(at * 1000), 'The next mid-term Assembly election opens 2027-01-15 08:00 UTC.');
  for (const status of ['waiting', 'closed']) {
    const snap = { status, nextOpensAt: at, id: 'x' }, out = withAssemblyNextOpen(snap, on);
    assert.notEqual(out, snap); assert.deepEqual(out.nextOpen, { at: at * 1000, line: assemblyNextOpenLine(at * 1000), proposal: true }); assert.equal(out.nextOpensAt, at, 'epoch seconds are kept'); assert.equal('nextOpen' in snap, false, 'input not mutated');
  }
  const open = { status: 'open', nextOpensAt: at }; assert.equal(withAssemblyNextOpen(open, on), open, 'open election: no line');
  for (const bad of [null, undefined, 0, -5, 1.5, NaN, Infinity, '1800000000', Number.MAX_SAFE_INTEGER]) { const s = { status: 'waiting', nextOpensAt: bad }; assert.equal(withAssemblyNextOpen(s, on), s, String(bad)); }
  const waiting = { status: 'waiting', nextOpensAt: at };
  for (const off of [undefined, null, {}, { HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED: 'false' }, { HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED: 'TRUE' }, { HARIMU_GRAY_PACK_2: '{bad' }]) assert.equal(withAssemblyNextOpen(waiting, off), waiting);
  assert.equal(kindleAssemblyNextOpenEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('flag: GRAY 120 appended at the tip of the registry and of HARIMU_GRAY_PACK_2; preview on, production off', () => {
  assert.equal(KINDLE_ASSEMBLY_NEXT_OPEN_FLAG, 'HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED');
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK, f = KINDLE_ASSEMBLY_NEXT_OPEN_FLAG;
  assert.equal(reg.indexOf(f), reg.lastIndexOf(f)); assert.ok(reg.indexOf(f) > reg.indexOf('HARIMU_KINDLE_CYCLE_PHASE_ENABLED'));
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(f)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(f));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${f}": "${want}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const previewEnv = { NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_ACCOUNT_ELECTION_POC_ENABLED: 'true' };
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
async function setup(t, backend, { account = true, cycleStartOffset = 0, openAtOffset = null } = {}) {
  const r = await localRuntime({ backend, ...(account ? { accountElectionBindings: previewEnv } : {}) }); t.after(() => r.close());
  const nowS = () => Math.floor(r.now / 1000), start = nowS() + (cycleStartOffset ?? 0);
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
  if (cycleStartOffset !== null) r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(start));
  if (openAtOffset !== null) r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(nowS() + openAtOffset));
  const get = async () => (await r.call('assembly', 'alice'));
  const at = s => r.setNow(s * 1000);
  const tick = async () => { await r.call('world', null); await r.call('world', null); };
  return { r, start, get, at, tick, nowS };
}
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }

for (const backend of backends) {
  test(`GET /api/assembly (${backend}): flag off has no key and the same SQL as on; on, waiting and closed carry nextOpen, open does not`, async t => {
    const c = await setup(t, backend), { r } = c, open0 = c.start + 60 * DAY, open1 = open0 + 120 * DAY;
    const off = await spy(r, c.get); assert.equal(off.result.status, 200); assert.equal('nextOpen' in off.result.data, false, 'flag off: no key'); assert.equal(off.result.data.nextOpensAt, open0);
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'false'); assert.equal('nextOpen' in (await c.get()).data, false);
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'true');
    const waiting = await spy(r, c.get), w = waiting.result.data;
    assert.equal(w.status, 'waiting'); assert.deepEqual(w.nextOpen, { at: open0 * 1000, line: `The next mid-term Assembly election opens ${iso(open0 * 1000)} UTC.`, proposal: true }); assert.equal(w.nextOpensAt, open0, 'nextOpensAt stays in epoch seconds');
    assert.deepEqual(waiting.sql, off.sql, 'no extra read: the SQL list is identical with the flag on');
    const rest = { ...w }; delete rest.nextOpen; assert.deepEqual(rest, off.result.data, 'the rest of the payload is unchanged');
    c.at(open0 + 60); const open = (await c.get()).data; assert.equal(open.status, 'open'); assert.equal('nextOpen' in open, false, 'open: no line');
    await c.tick(); c.at(open0 + W + 5); await c.tick(); await c.tick();
    const closed = (await c.get()).data; assert.equal(closed.status, 'closed'); assert.equal(closed.nextOpen.at, open1 * 1000); assert.equal(closed.nextOpensAt, open1); assert.match(closed.nextOpen.line, /^The next mid-term Assembly election opens \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/);
    c.at(open1 - 60); assert.equal((await c.get()).data.nextOpen.at, open1 * 1000, 'between elections the last count still shows the next date');
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    const korund = await c.get(); assert.equal(korund.status, 403); assert.equal('nextOpen' in korund.data, false, 'Kindle only');
  });

  test(`GET /api/assembly (${backend}): a null nextOpensAt (no cycle start, a past manual open, a privacy-gated scope) has no key`, async t => {
    const none = await setup(t, backend, { cycleStartOffset: null }); none.r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'true');
    let got = (await none.get()).data; assert.equal(got.status, 'waiting'); assert.equal(got.nextOpensAt, null); assert.equal('nextOpen' in got, false, 'no cycle start and no open time');
    const past = await setup(t, backend, { cycleStartOffset: null, openAtOffset: -100 }); past.r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'true');
    got = (await past.get()).data; assert.equal(got.nextOpensAt, null); assert.equal('nextOpen' in got, false, 'a manual open time in the past');
    const gated = await setup(t, backend, { account: false }); gated.r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'true');
    got = (await gated.get()).data; assert.equal(got.status, 'waiting'); assert.equal(got.scope, null); assert.equal(got.nextOpensAt, null); assert.equal('nextOpen' in got, false, 'privacy-gated scope');
    const future = await setup(t, backend, { cycleStartOffset: null, openAtOffset: 500 }); future.r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'true');
    got = (await future.get()).data; assert.equal(got.nextOpen.at, (future.nowS() + 500) * 1000, 'a future manual open time counts: it is the existing nextOpensAt');
  });
}

test('panel: the line renders once with the key, in waiting and closed, and not without it', async () => {
  const { AssemblyPanel } = await import(await componentModule(fileURLToPath(new URL('../app/assembly-ballot.tsx', import.meta.url))));
  const base = { enabled: true, nationId: 'kindle', id: 'x', scope: 'preview-citizen', opensAt: null, closesAt: null, nextOpensAt: 1_800_000_000, seats: { perDistrict: 6, up: 3 }, districts: [], parties: [{ id: 'p', name: 'Party', ideology: 'i', color: '#000', blurb: 'b', ai: true }], yourDistrict: { id: 'd', name: 'District' }, voted: false, result: null, headlines: [] };
  const html = snapshot => renderToStaticMarkup(React.createElement(AssemblyPanel, { snapshot, selected: '', onSelect() {}, onVote() {}, reason: null }));
  const nextOpen = { at: 1_800_000_000_000, line: assemblyNextOpenLine(1_800_000_000_000), proposal: true };
  for (const status of ['waiting', 'closed']) {
    const without = html({ ...base, status }), withKey = html({ ...base, status, nextOpen });
    assert.doesNotMatch(without, /Next mid-term Assembly election|next mid-term Assembly election opens/);
    assert.match(withKey, /aria-label="Next mid-term Assembly election"[^>]*>The next mid-term Assembly election opens 2027-01-15 08:00 UTC\.</);
    assert.equal(withKey.match(/next mid-term Assembly election opens/g).length, 1);
    assert.equal(withKey.replace(/<p role="status" aria-label="Next mid-term Assembly election">.*?<\/p>/, ''), without, 'the line is the only difference');
  }
  assert.equal(readFileSync('app/api/assembly/route.ts', 'utf8').match(/withAssemblyNextOpen\(await readAssembly/g).length, 1);
});

test('mutants die: flag, status rule, null guards, epoch seconds to ms, line, payload, route wiring and panel (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-assembly-next-open.ts', P = 'app/assembly-ballot.tsx', R = 'app/api/assembly/route.ts', U = 'pure:|flag:', G = 'GET /api/assembly', A = U + '|' + G;
  const cases = [
    { file: L, find: '!kindleAssemblyNextOpenEnabled(env) || ', replace: '', pattern: A },
    { file: L, find: "snapshot.status !== 'waiting' && snapshot.status !== 'closed'", replace: "snapshot.status !== 'waiting'", pattern: A },
    { file: L, find: "snapshot.status !== 'waiting' && snapshot.status !== 'closed'", replace: "snapshot.status === 'open' && false", pattern: A },
    { file: L, find: '|| seconds <= 0 ', replace: '', pattern: 'pure:' },
    { file: L, find: '!Number.isSafeInteger(seconds) || ', replace: '', pattern: 'pure:' },
    { file: L, find: 'const at = seconds * 1000;', replace: 'const at = seconds;', pattern: A },
    { file: L, find: ".slice(0, 16).replace('T', ' ')", replace: ".slice(0, 10)", pattern: A },
    { file: L, find: 'proposal: true as const', replace: 'proposal: false as never', pattern: A },
    { file: L, find: 'return { ...snapshot, nextOpen:', replace: 'return { ...snapshot, nextOpensAt: at, nextOpen:', pattern: A },
    { file: R, find: 'withAssemblyNextOpen(await readAssembly(db, userId, now, scope, timing), env)', replace: 'await readAssembly(db, userId, now, scope, timing)', pattern: G },
    { file: P, find: '{snapshot.nextOpen && <p', replace: '{!snapshot.nextOpen && <p', pattern: 'panel:' },
    { file: P, find: '{snapshot.nextOpen.line}', replace: '{snapshot.nextOpen.at}', pattern: 'panel:' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/assembly-next-open-1644.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
