/** #1587 (docs §11.2 morning brief step 1, Decision 118): the "Since you were away" catch-up on the Welcome back card.
 *  Pure picker (bounds, window, ordering, ties), heartbeat flag off / on / empty / read failure, own-nation only, flag pins, card source. Serial; no real clock. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
const { cu } = await (async () => { const r = await localRuntime(); try { return { cu: await r.importModule('lib/catch-up.ts') }; } finally { await r.close(); } })();
const D = 86_400_000, NOW = 1_800_000_000_000;
const item = (id, ago, title = `t-${id}`) => ({ id, title, occurredAt: NOW - ago });
const pick = (items, sinceAgo = 30 * D) => cu.selectCatchUp(items, { sinceMs: NOW - sinceAgo, nowMs: NOW }).map(x => x.id);

test('the docs numbers: five items, seven days', () => { assert.equal(cu.CATCH_UP_MAX_ITEMS, 5); assert.equal(cu.CATCH_UP_MAX_DAYS, 7); });

test('picker: at most five, newest first, empty in gives empty out', () => {
  const eight = Array.from({ length: 8 }, (_, i) => item(`n${i}`, (i + 1) * 1000));
  assert.deepEqual(pick(eight), ['n0', 'n1', 'n2', 'n3', 'n4']);
  assert.deepEqual(pick(eight.slice(0, 5)), ['n0', 'n1', 'n2', 'n3', 'n4'], 'exactly five keeps five');
  assert.deepEqual(pick(eight.slice(0, 3).reverse()), ['n0', 'n1', 'n2'], 'input order does not matter');
  for (const empty of [[], null, undefined, 'nope']) assert.deepEqual(pick(empty), []);
});

test('picker: window is max(since, now - 7 days), both ends inclusive, nothing from the future', () => {
  assert.deepEqual(pick([item('edge', 7 * D), item('old', 7 * D + 1), item('new', 1)], 30 * D), ['new', 'edge'], 'since older than 7 days clamps to 7 days');
  assert.deepEqual(pick([item('a', 2 * D), item('b', 3 * D), item('c', 4 * D)], 3 * D), ['a', 'b'], 'since newer than 7 days wins; the boundary is inclusive');
  assert.deepEqual(pick([item('now', 0), item('future', -1)], 30 * D), ['now'], 'an item after now is not a past change');
  assert.deepEqual(cu.selectCatchUp([item('x', 6 * D), item('y', 8 * D)], { sinceMs: Number.NaN, nowMs: NOW }).map(x => x.id), ['x'], 'NaN since falls back to the 7 day window');
  assert.deepEqual(cu.selectCatchUp([item('x', 1)], { sinceMs: 0, nowMs: Number.NaN }), [], 'no usable now: nothing');
});

test('picker: ties break by id, one row per id, malformed rows are skipped, input is not mutated', () => {
  const tie = [item('b', 5), item('c', 5), item('a', 5), item('a', 5, 'dup')];
  const frozen = Object.freeze(tie.map(Object.freeze));
  assert.deepEqual(pick(frozen), ['a', 'b', 'c']);
  assert.equal(cu.selectCatchUp(frozen, { sinceMs: 0, nowMs: NOW })[0].title, 't-a', 'the first row for an id wins');
  assert.deepEqual(pick(frozen), pick(frozen), 'same input, same output');
  const bad = [{ id: 1, title: 'x', occurredAt: NOW - 1 }, { id: 'a', title: '', occurredAt: NOW - 1 }, { id: '', title: 'x', occurredAt: NOW - 1 }, { id: 'b', title: 'x', occurredAt: 'soon' }, { id: 'c', title: 'x' }, null, item('ok', 2)];
  assert.deepEqual(pick(bad), ['ok']);
  assert.deepEqual(Object.keys(cu.selectCatchUp([{ ...item('k', 1), text: 'long body', source: 'system' }], { sinceMs: 0, nowMs: NOW })[0]).sort(), ['id', 'occurredAt', 'title'], 'only id, title and time leave the picker');
});

test('flag: exactly "true", direct or in HARIMU_GRAY_PACK; the copy is neutral and proposal', () => {
  assert.equal(cu.CATCH_UP_FLAG, 'HARIMU_CATCH_UP_ENABLED');
  assert.equal(cu.catchUpEnabled({ HARIMU_CATCH_UP_ENABLED: 'true' }), true);
  assert.equal(cu.catchUpEnabled({ HARIMU_GRAY_PACK: JSON.stringify({ HARIMU_CATCH_UP_ENABLED: 'true' }) }), true);
  for (const off of [{}, null, { HARIMU_CATCH_UP_ENABLED: 'false' }, { HARIMU_CATCH_UP_ENABLED: 'TRUE' }, { HARIMU_GRAY_PACK: '{bad' }, { HARIMU_GRAY_PACK: { HARIMU_CATCH_UP_ENABLED: 'no' } }]) assert.equal(cu.catchUpEnabled(off), false);
  assert.equal(cu.catchUpCopy.proposal, true); assert.equal(cu.catchUpCopy.heading, 'Since you were away');
  assert.doesNotMatch(JSON.stringify(cu.catchUpCopy), /miss|behind|hurry|urgent|penalt|fall|lost|streak|reward|bonus/i, 'no guilt or pressure wording (no missed-day penalty)');
});

const H = 3600;
const beat = (r, user) => r.call('citizen/heartbeat', user, {});
const setCreated = (r, user, ms) => r.db.prepare('UPDATE citizens SET created_at = ? WHERE clerk_user_id = ?').bind(new Date(ms).toISOString(), user).run();
const away = (r, user, days) => r.db.prepare('UPDATE citizens SET last_active_at = ? WHERE clerk_user_id = ?').bind(new Date(r.now - days * D).toISOString(), user).run();
async function seed(r) {
  r.setDormancy(true);
  for (const u of ['alice', 'bob']) await setCreated(r, u, r.now - 6.5 * D); // one "Citizenship recorded" row, 6.5 days old, still inside the window
  for (let d = 1; d <= 5; d++) await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle',?,18,0,'Good standing',?,?)").bind(`k${d}`, `K${d}`, new Date(r.now - d * D).toISOString(), new Date(r.now - d * D).toISOString()).run();
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('zed','korund','Zed',18,0,'Good standing',?,?)").bind(new Date(r.now - 2 * H * 1000).toISOString(), new Date(r.now - 2 * H * 1000).toISOString()).run();
}

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) test(`heartbeat: flag off is today's exact body; on adds at most five own-nation changes inside seven days, once (${backend})`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  await seed(r);
  await away(r, 'alice', 8);
  r.setCatchUp(false);
  const off = await beat(r, 'alice');
  assert.equal(off.status, 200); assert.deepEqual(off.data, { bumped: true, welcomeBack: { status: 'away', since: new Date(r.now - 8 * D).toISOString() } }, 'flag off: no catchUp key');
  await away(r, 'alice', 8); r.setCatchUp(true);
  const on = await beat(r, 'alice');
  assert.equal(on.status, 200); assert.equal(on.data.welcomeBack.status, 'away'); assert.equal(on.data.welcomeBack.since, off.data.welcomeBack.since);
  const rows = on.data.welcomeBack.catchUp;
  assert.equal(rows.length, 5, 'six rows exist; five are shown');
  assert.ok(rows.every(x => x.id.startsWith('kindle:') && !x.id.startsWith('korund:')), 'own nation only: Zed (Korund) joined 2 hours ago and is not shown');
  assert.ok(rows.every(x => x.occurredAt >= r.now - 7 * D && x.occurredAt <= r.now), 'inside the 7 day window');
  assert.deepEqual(rows.map(x => x.occurredAt), [1, 2, 3, 4, 5].map(d => r.now - d * D), 'newest first; the 6.5 day row is the sixth and is cut');
  assert.deepEqual(Object.keys(rows[0]).sort(), ['id', 'occurredAt', 'title']);
  assert.deepEqual({ ...on.data, welcomeBack: { ...on.data.welcomeBack, catchUp: undefined } }, { ...off.data, welcomeBack: { ...off.data.welcomeBack, catchUp: undefined } }, 'nothing else in the body changes');
  const again = await beat(r, 'alice');
  assert.deepEqual(again.data, { bumped: false, welcomeBack: null }, 'no Welcome back, so no catch-up: the briefing and its list show once');
  await away(r, 'bob', 3); r.setNow(r.now + 2 * H * 1000);
  assert.deepEqual((await beat(r, 'bob')).data, { bumped: true, welcomeBack: null }, 'a return under the Away threshold gets no catch-up');
});

test('heartbeat: an empty window adds no key; a failed news read keeps the briefing; Korund sees only its own edition', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  r.setDormancy(true); r.setCatchUp(true);
  for (const u of ['alice', 'bob']) await setCreated(r, u, r.now - 20 * D); // only an old row exists
  await away(r, 'alice', 9);
  const quiet = await beat(r, 'alice');
  assert.deepEqual(quiet.data, { bumped: true, welcomeBack: { status: 'away', since: new Date(r.now - 9 * D).toISOString() } }, 'nothing in the window: the card has no list and no empty-state key');
  await away(r, 'alice', 9);
  const prepare = r.db.prepare.bind(r.db); r.db.prepare = q => { if (/world_ticks/.test(q)) throw new Error('news read failed'); return prepare(q); };
  const failed = await beat(r, 'alice'); r.db.prepare = prepare;
  assert.equal(failed.status, 200); assert.deepEqual(failed.data.welcomeBack, { status: 'away', since: new Date(r.now - 9 * D).toISOString() }, 'a failed read never loses the Welcome back');
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('zed','korund','Zed',18,0,'Good standing',?,?)").bind(new Date(r.now - D).toISOString(), new Date(r.now - D).toISOString()).run();
  await away(r, 'zed', 10);
  const korund = await beat(r, 'zed');
  assert.ok(korund.data.welcomeBack.catchUp.length >= 1 && korund.data.welcomeBack.catchUp.every(x => x.id.startsWith('korund:')), 'a Korund citizen reads the Korund edition');
});

const cardHtml = async data => {
  const { renderToStaticMarkup } = await import('react-dom/server'), React = (await import('react')).default, require = createRequire(import.meta.url), exports = {};
  const r = await localRuntime(); let dormancy; try { dormancy = await r.importModule('lib/dormancy-copy.ts'); } finally { await r.close(); }
  const src = readFileSync(new URL('../app/welcome-back.tsx', import.meta.url), 'utf8');
  new Function('exports', 'require', ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText)(exports, name => name === '@/lib/dormancy-copy' ? dormancy : name === '@/lib/catch-up' ? cu : name === '@/lib/morning-brief' ? { requestOpenNews() {} } : require(name));
  return renderToStaticMarkup(React.createElement(exports.WelcomeBack, { nationId: 'kindle', data, now: Date.parse('2026-03-01T00:00:00.000Z'), onClose() {} }));
};
test('the card: lists the changes as buttons under the heading; an empty or missing list renders nothing extra; no guilt wording', async () => {
  const base = { status: 'away', since: '2026-02-20T00:00:00.000Z' };
  const html = await cardHtml({ ...base, catchUp: [{ id: 'kindle:a', title: 'Citizenship recorded', occurredAt: 1 }, { id: 'kindle:b', title: '<b>Harvest</b>', occurredAt: 2 }] });
  assert.match(html, /aria-label="Since you were away"/); assert.match(html, /<li><button type="button">Citizenship recorded<\/button><\/li>/); assert.match(html, /&lt;b&gt;Harvest&lt;\/b&gt;/, 'titles are text, never markup');
  for (const data of [base, { ...base, catchUp: [] }]) assert.doesNotMatch(await cardHtml(data), /Since you were away|welcome-back-catch-up/);
  assert.doesNotMatch(html.slice(html.indexOf('welcome-back-catch-up'), html.indexOf('</div>')).replace(/Citizenship recorded|Harvest/g, ''), /miss|behind|hurry|urgent|penalt/i, 'the new block carries no guilt wording');
});

test('the heartbeat route and the card: gated on the flag and a returned Welcome back; list only when non-empty; links open the news panel', () => {
  const route = readFileSync('app/api/citizen/heartbeat/route.ts', 'utf8');
  assert.match(route, /if \(!body\.welcomeBack \|\| !catchUpEnabled\(env as never\)\) return json\(body\)/, 'flag off or no briefing: the body is returned untouched');
  assert.match(route, /newsEditionOptions\(env as object, userId\)/, 'the same visibility options as the news route');
  assert.doesNotMatch(route.slice(route.indexOf('const respond'), route.indexOf('} catch')), /INSERT|UPDATE|DELETE|\.run\(/, 'catch-up writes nothing');
  const card = readFileSync('app/welcome-back.tsx', 'utf8');
  assert.match(card, /data\.catchUp && data\.catchUp\.length > 0 &&/, 'nothing renders when the list is empty');
  assert.match(card, /requestOpenNews\(item\.id\)/, 'a row opens the existing news panel on that story');
  assert.doesNotMatch(card, /missed|miss out|catch up now|hurry/i);
});

test('mutants die: cap, window, order, ties, flag, gating, own nation, failure path (mutantTree copies only, never lib/)', () => {
  const C = 'lib/catch-up.ts', R = 'app/api/citizen/heartbeat/route.ts', P = 'picker|docs numbers', B = 'heartbeat:', S = 'the heartbeat route and the card';
  const cases = [
    { file: C, find: 'CATCH_UP_MAX_ITEMS = 5', replace: 'CATCH_UP_MAX_ITEMS = 6', pattern: P },
    { file: C, find: 'CATCH_UP_MAX_DAYS = 7', replace: 'CATCH_UP_MAX_DAYS = 8', pattern: P },
    { file: C, find: 'Math.max(sinceMs, sevenDays)', replace: 'Math.min(sinceMs, sevenDays)', pattern: P },
    { file: C, find: 'at < startMs', replace: 'at <= startMs', pattern: P },
    { file: C, find: ' || at > nowMs', replace: '', pattern: P },
    { file: C, find: 'Number.isFinite(sinceMs) ? Math.max(sinceMs, sevenDays) : sevenDays', replace: 'Math.max(sinceMs, sevenDays)', pattern: P },
    { file: C, find: 'b.occurredAt - a.occurredAt', replace: 'a.occurredAt - b.occurredAt', pattern: P },
    { file: C, find: '(a.id < b.id ? -1 : a.id > b.id ? 1 : 0)', replace: '(a.id < b.id ? 1 : -1)', pattern: P },
    { file: C, find: ' || seen.has(item.id)', replace: '', pattern: P },
    { file: C, find: '.slice(0, CATCH_UP_MAX_ITEMS)', replace: '', pattern: P },
    { file: C, find: 'flagOn(env, CATCH_UP_FLAG)', replace: 'true', pattern: 'flag:' },
    { file: C, find: 'proposal: true', replace: 'proposal: false', pattern: 'flag:' },
    { file: R, find: '!catchUpEnabled(env as never)', replace: 'false', pattern: B },
    { file: R, find: '!catchUpEnabled(env as never)', replace: 'false', pattern: S },
    { file: R, find: 'json(catchUp.length ? { ...body, welcomeBack: { ...body.welcomeBack, catchUp } } : body)', replace: 'json({ ...body, welcomeBack: { ...body.welcomeBack, catchUp } })', pattern: B },
    { file: R, find: '} catch { return json(body); }', replace: '} catch (error) { throw error; }', pattern: B },
    { file: R, find: 'readNationalNews(db, citizen.nation_id,', replace: "readNationalNews(db, 'kindle',", pattern: B },
    { file: R, find: 'newsEditionOptions(env as object, userId)', replace: '{}', pattern: S },
    { file: 'app/welcome-back.tsx', find: 'data.catchUp.length > 0 &&', replace: 'true &&', pattern: S },
    { file: 'app/welcome-back.tsx', find: 'requestOpenNews(item.id)', replace: 'onClose()', pattern: S },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/catch-up-1587.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
