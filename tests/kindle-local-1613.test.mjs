/** #1613 (docs Kindle "Gameplay hooks", Assimilation: a newcomer counts as "local" after one election cycle; politics/elections 9.1 cycle = 120 real days): HARIMU_KINDLE_LOCAL_ENABLED (GRAY 118, preview "true",
 *  production "false"). GET /api/citizen carries `kindleLocal: true` only when the flag is on, the citizen is in Kindle and citizens.created_at is at least 120 real days old; the citizen card shows one Local honor line
 *  when the key is present. Honor only: no office, vote weight, price or speech bonus. No migration, no extra read. SQLite + PGlite. Mutants run in mutantTree() copies only (never lib/). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { kindleLocal, kindleLocalApplies, kindleLocalEnabled, kindleLocalCopy, KINDLE_LOCAL_DAYS, KINDLE_LOCAL_FLAG } from '../lib/kindle-local.ts';
import { KINDLE_PRESIDENTIAL_TERM_DAYS } from '../lib/kindle-election.ts';

const DAY = 86_400;
const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const NOW = 1_800_000_000, createdAgo = secs => iso((NOW - secs) * 1000);

test('pure: one 120-day cycle, inclusive at exactly 120 days; missing, garbage and future dates are never local', () => {
  assert.equal(KINDLE_LOCAL_FLAG, 'HARIMU_KINDLE_LOCAL_ENABLED');
  assert.equal(KINDLE_LOCAL_DAYS, 120); assert.equal(KINDLE_LOCAL_DAYS, KINDLE_PRESIDENTIAL_TERM_DAYS, 'the existing presidential cycle length');
  assert.equal(kindleLocal(createdAgo(119 * DAY), NOW), false);
  assert.equal(kindleLocal(createdAgo(120 * DAY - 1), NOW), false, 'one second short');
  assert.equal(kindleLocal(createdAgo(120 * DAY), NOW), true, 'exactly one cycle');
  assert.equal(kindleLocal(createdAgo(400 * DAY), NOW), true);
  for (const bad of [null, undefined, '', 'not a date', 5, {}, createdAgo(-DAY), createdAgo(-200 * DAY)]) assert.equal(kindleLocal(bad, NOW), false, String(bad));
  for (const now of [Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(kindleLocal(createdAgo(200 * DAY), now), false);
});

test('gate: needs the flag (also from the GRAY pack), the exact string "true", and the kindle nation', () => {
  const old = createdAgo(200 * DAY), on = { HARIMU_KINDLE_LOCAL_ENABLED: 'true' };
  assert.equal(kindleLocalApplies(on, 'kindle', old, NOW), true);
  assert.equal(kindleLocalApplies({ HARIMU_GRAY_PACK: JSON.stringify({ HARIMU_KINDLE_LOCAL_ENABLED: 'true' }) }, 'kindle', old, NOW), true);
  for (const v of [undefined, 'false', 'TRUE', '1', '']) assert.equal(kindleLocalApplies({ HARIMU_KINDLE_LOCAL_ENABLED: v }, 'kindle', old, NOW), false, String(v));
  for (const none of [null, undefined, {}]) assert.equal(kindleLocalEnabled(none), false);
  assert.equal(kindleLocalApplies({ HARIMU_GRAY_PACK: '{bad' }, 'kindle', old, NOW), false);
  for (const nation of ['korund', 'aurelle', 'varkand', null, undefined, '', 'Kindle']) assert.equal(kindleLocalApplies(on, nation, old, NOW), false, String(nation));
  assert.equal(kindleLocalApplies(on, 'kindle', createdAgo(119 * DAY), NOW), false);
});

test('flag pins: GRAY pack entry once (pinned by indexOf, after the rank brag), preview "true", production "false"; copy is new wording, proposal, honor only', () => {
  const pack = FLAG_PACKS.HARIMU_GRAY_PACK, at = pack.indexOf(KINDLE_LOCAL_FLAG);
  assert.ok(at > pack.indexOf('HARIMU_RANK_BRAG_ENABLED')); assert.equal(at, pack.lastIndexOf(KINDLE_LOCAL_FLAG));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) assert.match(readFileSync(file, 'utf8'), new RegExp(`"HARIMU_KINDLE_LOCAL_ENABLED": "${want}"`), file);
  assert.equal(kindleLocalCopy.proposal, true); assert.match(readFileSync('lib/kindle-local.ts', 'utf8'), /proposal/);
  assert.match(kindleLocalCopy.line, /^Local: /); assert.doesNotMatch(kindleLocalCopy.line + kindleLocalCopy.note, /\d|bonus|discount|price/i);
  assert.match(kindleLocalCopy.note, /grants no office or vote weight/);
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  async function setup(t, on = true) {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    if (on) r.setFixtureEnv(KINDLE_LOCAL_FLAG, 'true');
    for (const user of ['alice', 'bob']) await r.call('citizen', user);
    const age = (user, secs, nation = 'kindle') => r.db.prepare('UPDATE citizens SET nation_id=?, created_at=? WHERE clerk_user_id=?').bind(nation, iso(r.now - secs * 1000), user).run();
    const get = async user => (await r.call('citizen', user)).data;
    return { r, age, get };
  }

  test(`route (${backend}): a Kindle citizen gets kindleLocal: true at exactly 120 days, not one second short; other nations, garbage and missing dates get no key`, async t => {
    const c = await setup(t);
    await c.age('alice', 120 * DAY - 1); assert.equal('kindleLocal' in await c.get('alice'), false, '119d 23:59:59');
    await c.age('alice', 120 * DAY); assert.equal((await c.get('alice')).kindleLocal, true, 'exactly one cycle');
    await c.age('alice', 365 * DAY); assert.equal((await c.get('alice')).kindleLocal, true);
    await c.age('bob', 5 * DAY); assert.equal('kindleLocal' in await c.get('bob'), false, 'a newcomer');
    for (const nation of ['korund', 'aurelle']) { await c.age('alice', 365 * DAY, nation); assert.equal('kindleLocal' in await c.get('alice'), false, nation); }
    await c.age('alice', 365 * DAY);
    await c.r.db.prepare("UPDATE citizens SET created_at='not a date' WHERE clerk_user_id='alice'").run(); assert.equal('kindleLocal' in await c.get('alice'), false, 'garbage');
    await c.r.db.prepare("UPDATE citizens SET created_at=? WHERE clerk_user_id='alice'").bind(iso(c.r.now + 5 * DAY * 1000)).run(); assert.equal('kindleLocal' in await c.get('alice'), false, 'future');
    assert.equal('kindleLocal' in (await c.r.call('citizen', null)).data, false, 'signed out');
  });

  test(`flag off (${backend}): no kindleLocal key for a 400-day Kindle citizen, the payload is byte-identical to flag-on minus the key, and the flag adds no database read`, async t => {
    const c = await setup(t, false); await c.age('alice', 400 * DAY);
    const count = async () => { const prepare = c.r.db.prepare.bind(c.r.db); let n = 0; c.r.db.prepare = q => { n++; return prepare(q); }; const data = await c.get('alice'); c.r.db.prepare = prepare; return { n, data }; };
    for (const v of [undefined, 'false', 'TRUE', '']) { if (v !== undefined) c.r.setFixtureEnv(KINDLE_LOCAL_FLAG, v); assert.equal('kindleLocal' in await c.get('alice'), false, String(v)); }
    c.r.setFixtureEnv(KINDLE_LOCAL_FLAG, 'false'); const off = await count();
    c.r.setFixtureEnv(KINDLE_LOCAL_FLAG, 'true'); const on = await count();
    assert.equal(on.data.kindleLocal, true); assert.equal(on.n, off.n, 'same number of queries: tenure rides on the profile row');
    const { kindleLocal: _drop, ...rest } = on.data; assert.equal(JSON.stringify(rest), JSON.stringify(off.data));
    c.r.setFixtureEnv(KINDLE_LOCAL_FLAG, 'false'); await c.r.db.prepare("UPDATE citizens SET created_at='not a date' WHERE clerk_user_id='alice'").run();
    assert.equal('kindleLocal' in await c.get('alice'), false, 'off with a garbage date: still just no key');
  });
}

test('card: the Local line renders only for kindleLocal === true, as a status with the exact new wording; the page gates it on Kindle and reads the key without a client clock', () => {
  const require = createRequire(import.meta.url), src = readFileSync('app/kindle-local-line.tsx', 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {}; new Function('exports', 'require', js)(exports, name => name.startsWith('@/lib/') ? require(`../lib/${name.slice(6)}.ts`) : require(name));
  const { renderToStaticMarkup } = require('react-dom/server'), React = require('react');
  const render = props => renderToStaticMarkup(React.createElement(exports.KindleLocalLine, props));
  for (const props of [{}, { local: false }, { local: null }, { local: undefined }, { local: 'true' }, { local: 1 }]) assert.equal(render(props), '', JSON.stringify(props));
  assert.equal(render({ local: true }), `<p class="kindle-local" role="status" aria-label="Local">${kindleLocalCopy.line} ${kindleLocalCopy.note}</p>`);
  const page = readFileSync('app/page.tsx', 'utf8');
  assert.match(page, /citizenNation\.id==='kindle' && !guestActive && <KindleLocalLine local=\{kindleLocal\} \/>/);
  assert.match(page, /setKindleLocal\(snapshot\.kindleLocal === true\)/);
  assert.doesNotMatch(src, /Date\.|created_at|enrolledAt/, 'the server decides; the client has no clock');
});

test('mutants die: flag, nation, 120-day gate, inclusive boundary, parse guards, key, page gate, card (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-local.ts', K = 'app/api/citizen/route.ts', P = 'app/page.tsx', C = 'app/kindle-local-line.tsx';
  const PURE = 'pure:', GATE = 'gate:', ROUTE = 'route \\(', OFF = 'flag off \\(', CARD = 'card:';
  const cases = [
    { file: L, find: 'flagOn(env, KINDLE_LOCAL_FLAG)', replace: 'true', pattern: GATE },
    { file: L, find: "nationId === 'kindle' && ", replace: '', pattern: GATE },
    { file: L, find: "kindleLocalEnabled(env) && nationId", replace: 'nationId', pattern: GATE },
    { file: L, find: '>= KINDLE_LOCAL_DAYS * 86_400_000', replace: '> KINDLE_LOCAL_DAYS * 86_400_000', pattern: PURE },
    { file: L, find: '>= KINDLE_LOCAL_DAYS * 86_400_000', replace: '>= (KINDLE_LOCAL_DAYS - 1) * 86_400_000', pattern: PURE },
    { file: L, find: '>= KINDLE_LOCAL_DAYS * 86_400_000', replace: '>= 14 * 86_400_000', pattern: PURE },
    { file: L, find: 'KINDLE_LOCAL_DAYS = KINDLE_PRESIDENTIAL_TERM_DAYS', replace: 'KINDLE_LOCAL_DAYS = 30', pattern: PURE },
    { file: L, find: 'nowSeconds * 1000 - enrolled', replace: 'Math.abs(nowSeconds * 1000 - enrolled)', pattern: PURE },
    { file: L, find: 'if (!Number.isFinite(nowSeconds)) return false;', replace: '', pattern: PURE },
    { file: L, find: "typeof enrolledAt === 'string' ? Date.parse(enrolledAt) : Number.NaN", replace: 'Date.parse(String(enrolledAt))', pattern: PURE },
    { file: L, find: 'proposal: true as const', replace: 'proposal: false as const', pattern: 'flag pins:' },
    { file: L, find: 'It grants no office or vote weight.', replace: 'It grants a 5% discount.', pattern: 'flag pins:' },
    { file: K, find: 'profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow) ? { kindleLocal: true } : {}', replace: 'profile && kindleLocal(profile.created_at, civicNow) ? { kindleLocal: true } : {}', pattern: OFF },
    { file: K, find: 'profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow) ? { kindleLocal: true } : {}', replace: 'profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow) ? { kindleLocal: profile.nation_id } : {}', pattern: ROUTE },
    { file: K, find: 'profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow)', replace: 'profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow + 60 * 86400)', pattern: ROUTE },
    { file: K, find: 'profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow)', replace: 'profile && kindleLocalApplies(env, \'kindle\', profile.created_at, civicNow)', pattern: ROUTE },
    { file: P, find: "citizenNation.id==='kindle' && !guestActive && <KindleLocalLine", replace: "!guestActive && <KindleLocalLine", pattern: CARD },
    { file: P, find: 'setKindleLocal(snapshot.kindleLocal === true)', replace: 'setKindleLocal(true)', pattern: CARD },
    { file: C, find: 'if (local !== true) return null;', replace: 'if (local === null) return null;', pattern: CARD },
    { file: C, find: 'role="status"', replace: 'role="alert"', pattern: CARD },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/kindle-local-1613.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
