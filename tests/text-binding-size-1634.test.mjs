/** #1634: Cloudflare rejects a text binding over 5 KiB (error 10054; run 48330237767 failed on HARIMU_GRAY_PACK at 5133 B).
 *  Every [vars] value in the checked-in deploy configs must stay under 4.5 kB (4608 B, UTF-8), so a pack can grow a little between releases.
 *  A string is measured as is; a JSON object var (a flag pack) is measured as the compact JSON that wrangler uploads.
 *  When this fails for a pack, do not raise the cap: open the next binding (see GRAY_PACK_SPLIT in lib/flag-pack.mjs). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACK_BINDINGS, FLAG_PACKS, GRAY_PACK_SPLIT, expandFlagPacks, flagOn, flagValue, grayPackOf } from '../lib/flag-pack.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const TEXT_BINDING_CAP_BYTES = 4608;
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const configs = { 'wrangler.jsonc': strip(readFileSync('wrangler.jsonc', 'utf8')), 'wrangler.prod.jsonc': strip(readFileSync('wrangler.prod.jsonc', 'utf8')) };
const bytes = value => Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
/** Every [vars] block: the top level and any `env.<name>.vars`. */
const varBlocks = config => [['vars', config.vars ?? {}], ...Object.entries(config.env ?? {}).map(([name, env]) => [`env.${name}.vars`, env?.vars ?? {}])];
const oversized = config => varBlocks(config).flatMap(([block, vars]) => Object.entries(vars).filter(([, value]) => bytes(value) > TEXT_BINDING_CAP_BYTES).map(([name, value]) => `${block}.${name} is ${bytes(value)} B`));

test('no text binding in either deploy config is over 4.5 kB (4608 B)', () => {
  for (const [file, config] of Object.entries(configs)) {
    assert.ok(varBlocks(config).some(([, vars]) => Object.keys(vars).length > 50), `${file} has its vars block`);
    assert.deepEqual(oversized(config), [], `${file}: a text binding is over ${TEXT_BINDING_CAP_BYTES} B`);
  }
});

test('the GRAY and UI packs are named and under the cap in both configs, in every env', () => {
  for (const [file, config] of Object.entries(configs)) for (const [block, vars] of varBlocks(config)) {
    for (const name of ['HARIMU_GRAY_PACK', 'HARIMU_GRAY_PACK_2', 'HARIMU_UI_PACK']) {
      assert.ok(name in vars, `${file} ${block} has ${name}`);
      assert.ok(bytes(vars[name]) <= TEXT_BINDING_CAP_BYTES, `${file} ${block}.${name} is ${bytes(vars[name])} B, over ${TEXT_BINDING_CAP_BYTES}`);
    }
    assert.ok(bytes(vars.HARIMU_GRAY_PACK) < 5120 && bytes(vars.HARIMU_GRAY_PACK_2) < 5120 && bytes(vars.HARIMU_UI_PACK) < 5120, 'and far under the 5 KiB Cloudflare limit');
  }
});

test('the size check itself catches an oversized binding (string and JSON object)', () => {
  const big = { vars: { A: 'x'.repeat(TEXT_BINDING_CAP_BYTES + 1), B: { K: 'y'.repeat(TEXT_BINDING_CAP_BYTES) }, C: 'x'.repeat(TEXT_BINDING_CAP_BYTES), D: 'é'.repeat(TEXT_BINDING_CAP_BYTES / 2 + 1) }, env: { staging: { vars: { E: 'z'.repeat(TEXT_BINDING_CAP_BYTES + 1) } } } };
  assert.deepEqual(oversized(big).map(line => line.split(' ')[0]), ['vars.A', 'vars.B', 'vars.D', 'env.staging.vars.E']);
});

test('GRAY is split in registry order: two bindings, no overlap, none missing, and every value is preview "true" / production "false"', () => {
  assert.equal(GRAY_PACK_SPLIT, 90, 'the split is frozen: moving it would move a flag between bindings');
  const registry = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.deepEqual(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK, registry.slice(0, 90));
  assert.deepEqual(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2, registry.slice(90));
  assert.equal(new Set(registry).size, registry.length, 'no duplicate GRAY flag');
  for (const [file, expected] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const { vars } = configs[file];
    // The first 90 keep the order they had in the wrangler files (a few differ from the registry order, which no test pins); the second binding is in registry order.
    assert.deepEqual(Object.keys(vars.HARIMU_GRAY_PACK).sort(), [...registry.slice(0, 90)].sort(), `${file}: HARIMU_GRAY_PACK holds exactly GRAY 1-90`);
    assert.deepEqual(Object.keys(vars.HARIMU_GRAY_PACK_2), registry.slice(90), `${file}: HARIMU_GRAY_PACK_2 holds GRAY 91 onward, in registry order`);
    assert.deepEqual(Object.keys(grayPackOf(vars)).slice(33), registry.slice(33), 'merged, the order from GRAY 34 on is the registry order the index pins read');
    assert.deepEqual(Object.keys(grayPackOf(vars)).sort(), [...registry].sort());
    assert.ok(Object.entries(grayPackOf(vars)).every(([flag, value]) => value === expected || (['HARIMU_RETIRED_GRAY_83', 'HARIMU_REALTIME_CITY_CHAT_ENABLED'].includes(flag) && value === 'false')), `${file}: every GRAY flag is "${expected}" (#469: the retired placeholder is "false" in both)`);
    const flat = expandFlagPacks(vars);
    for (const flag of registry) assert.equal(flat[flag], ['HARIMU_RETIRED_GRAY_83', 'HARIMU_REALTIME_CITY_CHAT_ENABLED'].includes(flag) ? 'false' : expected, `${file} ${flag}`); // #469 retired placeholder and #1727 C1 city chat (until C3) are "false" in both
  }
});

test('the runtime reads a GRAY flag from either binding (object or JSON text), and a direct string still wins', () => {
  const first = FLAG_PACKS.HARIMU_GRAY_PACK[0], last = FLAG_PACKS.HARIMU_GRAY_PACK.at(-1), firstOfSecond = FLAG_PACKS.HARIMU_GRAY_PACK[90];
  for (const { vars } of Object.values(configs)) {
    const expected = vars.HARIMU_GRAY_PACK[first];
    for (const env of [vars, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]))]) {
      for (const flag of [first, firstOfSecond, last]) assert.equal(flagValue(env, flag), flag === 'HARIMU_REALTIME_CITY_CHAT_ENABLED' ? 'false' : expected, flag); // #1727 C1: last flag is off in both configs until C3
    }
    assert.equal(flagOn({ HARIMU_GRAY_PACK_2: vars.HARIMU_GRAY_PACK_2, [last]: 'false' }, last), false, 'a direct string wins over the second binding');
    assert.equal(flagOn({ HARIMU_GRAY_PACK: vars.HARIMU_GRAY_PACK }, last), false, 'a flag in the second binding is off when only the first is bound (fail closed)');
  }
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: '{not json' }, last), false, 'a bad second binding fails closed');
});

test('mutants: an unsplit pack, a lookup that skips the second binding, or a wrong cap are caught (#1509: mutantTree only)', () => {
  const file = 'tests/text-binding-size-1634.test.mjs';
  const cases = [
    { file: 'lib/flag-pack.mjs', find: 'export const GRAY_PACK_SPLIT = 90;', replace: 'export const GRAY_PACK_SPLIT = 117;' },
    { file: 'lib/flag-pack.mjs', find: 'for (const packName of Object.keys(FLAG_PACK_BINDINGS)) {', replace: 'for (const packName of Object.keys(FLAG_PACKS)) {' },
    { file: 'lib/flag-pack.mjs', find: 'HARIMU_GRAY_PACK_2: FLAG_PACKS.HARIMU_GRAY_PACK.slice(GRAY_PACK_SPLIT),', replace: 'HARIMU_GRAY_PACK_2: FLAG_PACKS.HARIMU_GRAY_PACK.slice(GRAY_PACK_SPLIT + 1),' },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], '^(?!mutants).*');
        assert.notEqual(result.status, 0, `mutant survived (${c.find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
