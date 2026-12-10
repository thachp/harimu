/** #1655 (docs politics/elections §9.1, Voting row): HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED (GRAY 121, HARIMU_GRAY_PACK_2).
 *  The presidential vote opens on world day 30 and every 120 days after (presidentialWindow, #918 / #936). With the flag on, a waiting or closed ballot with no vote window running
 *  also carries `nextOpen: { at (UTC ms), line, proposal: true }` on GET /api/election and on the POST responses that share published(); the ballot shows the line.
 *  Flag off, an open ballot, a running window, an unset or malformed anchor, or a non-Kindle caller: no key, no line, the same SQL. A label only. SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, FLAG_PACK_BINDINGS } from '../lib/flag-pack.mjs';
import { KINDLE_PRESIDENTIAL_NEXT_OPEN_FLAG, kindlePresidentialNextOpenEnabled, nextPresidentialOpen, presidentialNextOpenLine, withPresidentialNextOpen } from '../lib/kindle-presidential-next-open.ts';

const DAY = 86400, H = 3600, S = 1_792_368_000, first = S + 30 * DAY, every = 120 * DAY, W = 72 * H;
const iso = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const on = { HARIMU_KINDLE_CYCLE_START_AT: String(S), HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED: 'true' };

test('pure: the next open is the founding open before day 30, never inside a running window, and the next 120-day mark between windows', () => {
  assert.equal(nextPresidentialOpen(on, S), first); assert.equal(nextPresidentialOpen(on, S + 10 * DAY), first); assert.equal(nextPresidentialOpen(on, first - 1), first, 'one second before the founding open');
  assert.equal(nextPresidentialOpen(on, first), null, 'at the open instant the window is running'); assert.equal(nextPresidentialOpen(on, first + W - 1), null, 'last second of the window');
  assert.equal(nextPresidentialOpen(on, first + W), first + every, 'the close instant: the window is over, the next cycle is next'); assert.equal(nextPresidentialOpen(on, first + every - 1), first + every);
  assert.equal(nextPresidentialOpen(on, first + every), null, 'cycle 1 window running'); assert.equal(nextPresidentialOpen(on, first + every + W), first + 2 * every);
  assert.equal(nextPresidentialOpen(on, first + 7 * every + 5 * DAY), first + 8 * every);
  for (const raw of [undefined, '', 'x', '0', '-5', '1.5', '1234567890123']) assert.equal(nextPresidentialOpen({ HARIMU_KINDLE_CYCLE_START_AT: raw }, first - 5), null, String(raw));
  assert.equal(nextPresidentialOpen({}, first - 5), null);
  for (const bad of [NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 2, undefined, null, '1800000000']) assert.equal(nextPresidentialOpen(on, bad), null, String(bad));
});

test('pure: the line is the UTC date; waiting and closed gain nextOpen, open does not; flag off is the same object', () => {
  assert.equal(presidentialNextOpenLine(1_800_000_000_000), 'The next presidential vote opens 2027-01-15 08:00 UTC.');
  const now = first - DAY;
  for (const status of ['waiting', 'closed']) {
    const snap = { status, id: 'x' }, out = withPresidentialNextOpen(snap, on, now);
    assert.notEqual(out, snap); assert.deepEqual(out.nextOpen, { at: first * 1000, line: `The next presidential vote opens ${iso(first * 1000)} UTC.`, proposal: true }); assert.equal('nextOpen' in snap, false, 'input not mutated');
  }
  const open = { status: 'open' }; assert.equal(withPresidentialNextOpen(open, on, now), open);
  const waiting = { status: 'waiting' };
  assert.equal(withPresidentialNextOpen(waiting, on, first + H), waiting, 'a running window, even while waiting');
  assert.equal(withPresidentialNextOpen(waiting, { ...on, HARIMU_KINDLE_CYCLE_START_AT: 'x' }, now), waiting, 'malformed anchor');
  assert.equal(withPresidentialNextOpen(waiting, on, NaN), waiting, 'bad clock');
  for (const off of [undefined, null, {}, { ...on, HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED: 'false' }, { ...on, HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED: 'TRUE' }, { HARIMU_KINDLE_CYCLE_START_AT: String(S), HARIMU_GRAY_PACK_2: '{bad' }]) assert.equal(withPresidentialNextOpen(waiting, off, now), waiting);
  assert.equal(kindlePresidentialNextOpenEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('flag: GRAY 121 appended at the tip of the registry and of HARIMU_GRAY_PACK_2; preview on, production off', () => {
  assert.equal(KINDLE_PRESIDENTIAL_NEXT_OPEN_FLAG, 'HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED');
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK, f = KINDLE_PRESIDENTIAL_NEXT_OPEN_FLAG;
  assert.equal(reg.indexOf(f), reg.lastIndexOf(f)); assert.ok(reg.indexOf(f) > reg.indexOf('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED'));
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(f)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(f));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${f}": "${want}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const I = ['ines-varro', 'tobin-achterberg', 'mara-quell'];
async function setup(t, backend, { accountElection = true, anchor = 'cycle0' } = {}) {
  const r = await localRuntime({ backend, accountElection }); t.after(() => r.close());
  const now0 = Math.floor(r.now / 1000), s = now0 - 30 * DAY - H; // 1 hour into the cycle-0 window, like election-per-window-936
  if (anchor === 'cycle0') r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s)); else if (anchor !== null) r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', anchor);
  const go = (d, h = 0) => r.setNow((s + d * DAY + h * H) * 1000);
  const get = async () => r.call('election', 'alice');
  const tick = async () => { await r.call('world', null); await r.call('world', null); };
  const vote = async (requestId = randomUUID()) => r.call('election', 'alice', { action: 'vote', electionId: (await get()).data.id, requestId, ranking: I });
  return { r, s, go, get, tick, vote };
}
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }

for (const backend of backends) {
  test(`GET /api/election (${backend}): flag off has no key and the same SQL as on; on, waiting and closed carry nextOpen, an open window does not`, async t => {
    const c = await setup(t, backend), { r } = c;
    c.go(10); // before the founding open
    const off = await spy(r, c.get); assert.equal(off.result.status, 200); assert.equal(off.result.data.status, 'waiting'); assert.equal('nextOpen' in off.result.data, false, 'flag off: no key');
    r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'false'); assert.equal('nextOpen' in (await c.get()).data, false);
    r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'true');
    const before = await spy(r, c.get), w = before.result.data;
    assert.equal(w.status, 'waiting'); assert.deepEqual(w.nextOpen, { at: (c.s + 30 * DAY) * 1000, line: `The next presidential vote opens ${iso((c.s + 30 * DAY) * 1000)} UTC.`, proposal: true }, 'before the founding open: the founding open');
    assert.deepEqual(before.sql, off.sql, 'no extra read: the SQL list is identical with the flag on');
    const rest = { ...w }; delete rest.nextOpen; assert.deepEqual(rest, off.result.data, 'the rest of the payload is unchanged');
    c.go(30, -1); assert.equal((await c.get()).data.nextOpen.at, (c.s + 30 * DAY) * 1000, 'one hour before the open');
    c.go(30, 1); const open = (await c.get()).data; assert.equal(open.status, 'open'); assert.equal('nextOpen' in open, false, 'open: no line');
    assert.equal((await c.vote()).status, 200); c.go(32, 23); assert.equal((await c.get()).data.status, 'open');
    c.go(34); await c.tick(); const closed = (await c.get()).data; assert.equal(closed.status, 'closed'); assert.equal(closed.nextOpen.at, (c.s + 150 * DAY) * 1000); assert.match(closed.nextOpen.line, /^The next presidential vote opens \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/);
    c.go(149, 23); assert.equal((await c.get()).data.nextOpen.at, (c.s + 150 * DAY) * 1000, 'between windows the last count still shows the next open');
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    const korund = await c.get(); assert.equal(korund.status, 403); assert.equal('nextOpen' in korund.data, false, 'Kindle only');
  });

  test(`GET /api/election (${backend}): a running window that still reads waiting, and an unset or malformed anchor, have no key`, async t => {
    const gated = await setup(t, backend, { accountElection: false }); gated.r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'true'); gated.go(30, 1);
    let got = (await gated.get()).data; assert.equal(got.status, 'waiting'); assert.equal(got.privacyReady, false); assert.equal('nextOpen' in got, false, 'inside the window with the ballot waiting: no key (the next open would be 120 days off)');
    gated.go(10); got = (await gated.get()).data; assert.equal(got.status, 'waiting'); assert.equal(got.nextOpen.at, (gated.s + 30 * DAY) * 1000, 'the same waiting ballot outside the window shows the open');
    for (const anchor of [null, 'not-a-date', '0']) {
      const c = await setup(t, backend, { anchor }); c.r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'true');
      got = (await c.get()).data; assert.equal(got.status, 'waiting', String(anchor)); assert.equal('nextOpen' in got, false, `anchor ${anchor}`);
    }
  });

  test(`POST /api/election (${backend}): the alreadyRecorded retry and the vote response share published() and carry the key when the ballot is closed`, async t => {
    const c = await setup(t, backend), { r } = c; r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'true');
    const requestId = randomUUID(), first = await c.vote(requestId); assert.equal(first.status, 200); assert.equal('nextOpen' in first.data, false, 'open window: no key on the vote response');
    c.go(34); await c.tick();
    const retry = await r.call('election', 'alice', { action: 'vote', electionId: (await c.get()).data.id, requestId, ranking: I });
    assert.equal(retry.status, 200); assert.equal(retry.data.alreadyRecorded, true); assert.equal(retry.data.status, 'closed'); assert.equal(retry.data.nextOpen.at, (c.s + 150 * DAY) * 1000);
    r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'false');
    assert.equal('nextOpen' in (await r.call('election', 'alice', { action: 'vote', electionId: (await c.get()).data.id, requestId, ranking: I })).data, false);
  });
}

test('panel: the presidential ballot renders one line from the payload (tests/ranked-ballot-ui.test.mjs) and adds no import', () => {
  const panel = readFileSync('app/ranked-ballot.tsx', 'utf8');
  assert.equal(panel.match(/snapshot\.nextOpen&&<p role="status" aria-label="Next presidential vote">\{snapshot\.nextOpen\.line\}<\/p>/g).length, 1);
  assert.equal(panel.match(/^import /gm).length, 11, 'the panel imports are unchanged'); assert.doesNotMatch(panel, /kindle-presidential-next-open/);
  assert.equal(readFileSync('app/api/election/route.ts', 'utf8').match(/withPresidentialNextOpen\(await publishedBase\(/g).length, 1);
});

test('mutants die: flag, status rule, window rule, anchor guard, strictly-after, ms conversion, line, payload, route wiring and panel (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-presidential-next-open.ts', P = 'app/ranked-ballot.tsx', R = 'app/api/election/route.ts', U = 'pure:|flag:', G = 'GET /api/election|POST /api/election', A = `${U}|${G}`;
  const cases = [
    { file: L, find: '!kindlePresidentialNextOpenEnabled(env) || ', replace: '', pattern: A },
    { file: L, find: "snapshot.status !== 'waiting' && snapshot.status !== 'closed'", replace: "snapshot.status !== 'waiting'", pattern: A },
    { file: L, find: "snapshot.status !== 'waiting' && snapshot.status !== 'closed'", replace: "snapshot.status === 'open' && false", pattern: A },
    { file: L, find: 'if (presidentialWindow(calendar, nowSeconds) !== null) return null;', replace: '', pattern: A },
    { file: L, find: 'const at = seconds * 1000;', replace: 'const at = seconds;', pattern: A },
    { file: L, find: ".slice(0, 16).replace('T', ' ')", replace: '.slice(0, 10)', pattern: A },
    { file: L, find: 'proposal: true as const', replace: 'proposal: false as never', pattern: A },
    { file: L, find: 'table.kindle.nextPresidentialAt', replace: 'table.kindle.nextAssemblyAt', pattern: A },
    { file: R, find: 'withPresidentialNextOpen(await publishedBase(snapshot,now,db),env,now)', replace: 'publishedBase(snapshot,now,db)', pattern: G },
  ];
  const panelCases = [
    { file: P, find: '{snapshot.nextOpen&&<p', replace: '{!snapshot.nextOpen&&<p' },
    { file: P, find: '{snapshot.nextOpen.line}', replace: '{snapshot.nextOpen.at}' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/presidential-next-open-1655.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
    for (const c of panelCases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/ranked-ballot-ui.test.mjs'], '#1655');
        assert.notEqual(result.status, 0, `panel mutant survived (${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
