/** #1565 (docs 12.4 "Currency Confidence (0-100)"): HARIMU_SPARK_CONFIDENCE_ENABLED (GRAY 111, index 110; needs HARIMU_SPARK_SUPPLY_ENABLED). A derived 0-100 score from the Price Index shown as one
 *  extra Reserve Board line. The curve (100 at an index of 100 or less, minus one point per index point above it, floor 0) and the bands (Trusted 70+, Wavering 40-69, Shaken below 40) are
 *  [ASSUMPTION] (Architect ruling on #1565). Read-only; flag off: payload and card unchanged. SQLite + PGlite. Mutants run in mutantTree() copies only (never lib/). */
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { sparkConfidence, sparkConfidenceBand, sparkConfig } from '../lib/spark-supply-rules.ts';

const FLAG = 'HARIMU_SPARK_CONFIDENCE_ENABLED', SUPPLY = 'HARIMU_SPARK_SUPPLY_ENABLED';
const WEEK = sparkConfig.gameWeekSeconds;
const OLD_KEYS = ['lastIssuance', 'moneySupplyMinor', 'priceIndex'];
const keys = o => Object.keys(o).sort(); // the board's key order differs between the seeded and unseeded reads; the set is what is pinned
const rt = await localRuntime(); after(() => rt.close());
const view = await rt.importModule('lib/reserve-board-view.ts'), copyMod = await rt.importModule('lib/spark-confidence-copy.ts'), boardCopy = await rt.importModule('lib/reserve-board-copy.ts'), crown = await rt.importModule('lib/aurelle-debasement-copy.ts');
const spark = await rt.importModule('lib/spark-supply.ts');

test('curve [ASSUMPTION]: 100 at an index of 100 or less, one point lost per index point above it, whole points, 0 to 100, pure and never rising as the index rises', () => {
  for (const index of [0, 50, 99.9, 100]) assert.equal(sparkConfidence(index), 100, String(index));
  for (const [index, want] of [[101, 99], [110, 90], [130, 70], [131, 69], [160, 40], [161, 39], [199, 1], [200, 0], [100.4, 100], [100.6, 99], [130.4, 70], [130.6, 69], [1000, 0], [Infinity, 0], [130.5, 70]]) assert.equal(sparkConfidence(index), want, String(index));
  for (const none of [NaN, undefined, null, '120', {}]) assert.equal(sparkConfidence(none), null, `no reading: ${String(none)} is not "100, Trusted"`);
  let last = 100;
  for (let i = 0; i <= 3000; i++) { const c = sparkConfidence(i / 10), again = sparkConfidence(i / 10); assert.ok(Number.isInteger(c) && c >= 0 && c <= 100, String(i)); assert.equal(c, again); assert.ok(c <= last, `non-increasing at ${i / 10}`); last = c; }
});

test('bands [ASSUMPTION]: Trusted 70 and up, Wavering 40 to 69, Shaken below 40', () => {
  for (const [score, band] of [[100, 'high'], [70, 'high'], [69, 'middle'], [40, 'middle'], [39, 'low'], [0, 'low']]) assert.equal(sparkConfidenceBand(score), band, String(score));
  assert.deepEqual({ ...copyMod.sparkConfidenceCopy.bandLabels }, { high: 'Trusted', middle: 'Wavering', low: 'Shaken' });
  assert.deepEqual({ ...copyMod.sparkConfidenceCopy.bandLabels }, { ...crown.crownStrip.bandLabels }, 'the mirrored words equal the Crown\'s crownStrip.bandLabels, so they cannot drift');
});

test('row: one extra proposal line marked [ASSUMPTION] only when the board carries confidence; the old three rows are untouched and every row fits the line limit', () => {
  const board = { moneySupplyMinor: 1234567, lastIssuance: null, priceIndex: 101.25 };
  const off = view.reserveBoardRows(board);
  assert.deepEqual(off.rows, ['Money supply: 12345.67 SPK', 'Last issuance: none', 'Price Index: 101.3']);
  for (const [confidence, text] of [[100, 'Currency Confidence: 100 (Trusted) [ASSUMPTION]'], [55, 'Currency Confidence: 55 (Wavering) [ASSUMPTION]'], [0, 'Currency Confidence: 0 (Shaken) [ASSUMPTION]']]) {
    const on = view.reserveBoardRows({ ...board, confidence });
    assert.deepEqual(on.rows, [...off.rows, text]); assert.equal(on.header, off.header); assert.equal(on.caption, off.caption);
    for (const row of on.rows) assert.ok(row.length <= boardCopy.RESERVE_LINE_MAX, row);
  }
  assert.equal(copyMod.sparkConfidenceCopy.proposal, true); assert.match(copyMod.sparkConfidenceCopy.row, /\[ASSUMPTION\]/);
  assert.match(readFileSync('app/page.tsx', 'utf8'), /citizenNation\.id==='kindle'&&simulation\?\.reserve&&<ReserveBoardLine/, 'the card stays Kindle-only: Korund and Aurelle see no change');
});

test('bands: no reading (NaN or a missing Price Index) omits the key and the row; Infinity is 0 (Shaken)', () => {
  const board = { moneySupplyMinor: 5, lastIssuance: null, priceIndex: NaN };
  for (const bad of [NaN, undefined, null]) {
    const out = spark.withSparkConfidence({ ...board, priceIndex: bad }, true);
    assert.deepEqual(Object.keys(out).sort(), OLD_KEYS, `payload: no confidence key for ${String(bad)}`); assert.equal('confidence' in out, false);
  }
  const card = view.reserveBoardRows(spark.withSparkConfidence(board, true)); // NaN is the one no-reading value a board can carry into the card
  assert.equal(card.rows.length, 3, 'card: no Currency Confidence row'); assert.doesNotMatch(card.rows.join('|'), /Confidence|Trusted/);
  assert.equal(spark.withSparkConfidence({ ...board, priceIndex: Infinity }, true).confidence, 0);
  assert.equal(view.reserveBoardRows(spark.withSparkConfidence({ ...board, priceIndex: Infinity }, true)).rows[3], 'Currency Confidence: 0 (Shaken) [ASSUMPTION]');
  assert.equal(spark.withSparkConfidence({ ...board, priceIndex: 100 }, false).confidence, undefined, 'flag off adds nothing');
  assert.equal(spark.withSparkConfidence({ ...board, priceIndex: 100 }, true).confidence, 100);
});

test('flag pack: GRAY 111 at dense index 110, preview true, production false, no migration', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 110);
  const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
  const preview = strip(readFileSync('wrangler.jsonc', 'utf8')), prod = strip(readFileSync('wrangler.prod.jsonc', 'utf8'));
  assert.equal(preview.vars.HARIMU_GRAY_PACK[FLAG], 'true'); assert.equal(prod.vars.HARIMU_GRAY_PACK[FLAG], 'false');
  assert.equal(Object.keys(preview.vars.HARIMU_GRAY_PACK).indexOf(FLAG), 110); assert.equal(Object.keys(prod.vars.HARIMU_GRAY_PACK).indexOf(FLAG), 110);
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1565 (${backend}) routes: flag off is byte-identical; flag on adds confidence that is 100 at the seeded index and falls as the index rises; no supply flag means no board`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv(SUPPLY, 'true');
    await r.call('world', null);
    const s = await r.importModule('lib/spark-supply.ts');
    const epoch = Number((await r.db.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first()).epoch_seconds);
    await r.db.prepare("INSERT INTO economy_funds (id, initial_minor) VALUES ('kindle-treasury', 1000000) ON CONFLICT(id) DO UPDATE SET initial_minor = 1000000").run();
    const base = await s.readReserveBoard(r.db, epoch + 10);
    assert.deepEqual(keys(base), OLD_KEYS, 'flag off: the board read has today\'s keys');
    assert.deepEqual(keys(await s.readReserveBoard(r.db, epoch + 10, { confidence: false })), OLD_KEYS);
    assert.equal((await s.readReserveBoard(r.db, epoch + 10, { confidence: true })).confidence, 100, '100 at the seeded Price Index');
    assert.equal((await s.issueSpark(r.db, { requestId: randomUUID(), route: 'emergency', basisPoints: 1000 }, epoch + 10, { enabled: true })).ok, true);
    const soon = await s.readReserveBoard(r.db, epoch + 10 + WEEK, { confidence: true }), later = await s.readReserveBoard(r.db, epoch + 10 + 10 * WEEK, { confidence: true });
    assert.ok(soon.priceIndex > 100 && later.priceIndex > soon.priceIndex);
    assert.equal(soon.confidence, sparkConfidence(soon.priceIndex)); assert.equal(later.confidence, sparkConfidence(later.priceIndex));
    assert.ok(soon.confidence < 100 && later.confidence < soon.confidence, `${soon.confidence} then ${later.confidence}: lower as the index rises`);
    assert.deepEqual(keys(await s.readReserveBoard(r.db, epoch + 10 + 10 * WEEK)), OLD_KEYS);
    for (const route of ['world', 'citizen']) {
      const user = route === 'world' ? null : 'alice';
      const off = (await r.call(route, user)).data.simulation.reserve; assert.deepEqual(keys(off), OLD_KEYS, `${route}: flag off`);
      r.setFixtureEnv(FLAG, 'true');
      const on = (await r.call(route, user)).data.simulation.reserve;
      assert.deepEqual(keys(on), ['confidence', ...OLD_KEYS], `${route}: flag on`); assert.equal(on.confidence, sparkConfidence(on.priceIndex)); assert.ok(on.confidence < 100);
      assert.deepEqual({ ...on, confidence: undefined }, { ...off, confidence: undefined }, `${route}: the other figures do not change`);
      r.setFixtureEnv(SUPPLY, undefined);
      assert.equal('reserve' in (await r.call(route, user)).data.simulation, false, `${route}: the confidence flag alone shows nothing`);
      r.setFixtureEnv(SUPPLY, 'true'); r.setFixtureEnv(FLAG, undefined);
    }
    // The citizen POST (enroll) returns the world snapshot from advanceWorld, a separate wiring from the GET read.
    const enrolled = async user => { const res = await r.call('citizen', user, { action: 'enroll', nationId: 'kindle', expectedNationId: null }); assert.equal(res.status, 200, JSON.stringify(res.data)); return res.data.simulation.reserve; };
    assert.deepEqual(keys(await enrolled('carol')), OLD_KEYS, 'POST enroll: flag off');
    r.setFixtureEnv(FLAG, 'true');
    const posted = await enrolled('dave');
    assert.deepEqual(keys(posted), ['confidence', ...OLD_KEYS], 'POST enroll: flag on'); assert.equal(posted.confidence, sparkConfidence(posted.priceIndex)); assert.ok(posted.confidence < 100);
  });
}

test('mutants: each is caught', () => {
  const R = 'lib/spark-supply-rules.ts', V = 'lib/reserve-board-view.ts', W = 'lib/world-simulation.ts', S = 'lib/spark-supply.ts';
  const cases = [
    { file: R, find: 'Math.round(100 - ', replace: 'Math.floor(100 - ', pattern: 'curve' },
    { file: R, find: 'sparkConfig.priceBase)))', replace: 'sparkConfig.priceBase + 1)))', pattern: 'curve' },
    { file: R, find: 'Math.min(100, Math.max(0, ', replace: 'Math.min(100, Math.max(-5, ', pattern: 'curve' },
    { file: R, find: 'confidence >= 70', replace: 'confidence > 70', pattern: 'bands' },
    { file: R, find: 'confidence >= 40', replace: 'confidence > 40', pattern: 'bands' },
    { file: V, find: "typeof reserve.confidence === 'number'", replace: 'true', pattern: 'row' },
    { file: S, find: 'const confidence = enabled ?', replace: 'const confidence = true ?', pattern: 'routes' },
    { file: W, find: '{confidence:options.reserveConfidence}', replace: '{confidence:false}', pattern: 'routes' },
    { file: 'app/api/world/route.ts', find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: 'reserveConfidence: false', pattern: 'routes' },
    { file: 'app/api/citizen/route.ts', find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: 'reserveConfidence: false', pattern: 'routes' },
    { file: 'app/api/citizen/route.ts', find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: 'reserveConfidence: true', pattern: 'routes' },
    // The citizen route has two sites (GET read, POST enroll). `pre` rewrites the first (GET) site into an equivalent spelling so the mutant lands on the POST site.
    { file: 'app/api/citizen/route.ts', pre: { find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: "reserveConfidence: (flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED'))" }, find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: 'reserveConfidence: false', pattern: 'routes' },
    { file: 'app/api/citizen/route.ts', pre: { find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: "reserveConfidence: (flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED'))" }, find: "reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED')", replace: 'reserveConfidence: true', pattern: 'routes' },
    { file: R, find: "typeof priceIndex !== 'number' || Number.isNaN(priceIndex) ? null :", replace: "typeof priceIndex !== 'number' ? null : Number.isNaN(priceIndex) ? 100 :", pattern: 'curve' },
    { file: R, find: "typeof priceIndex !== 'number' || Number.isNaN(priceIndex) ? null :", replace: "Number.isNaN(priceIndex) ? null :", pattern: 'curve' },
    { file: S, find: 'return confidence === null ? board : { ...board, confidence };', replace: 'return { ...board, confidence: confidence ?? 100 };', pattern: 'no reading' },
    { file: V, find: "typeof reserve.confidence === 'number'", replace: "reserve.confidence !== null", pattern: 'no reading' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restorePre = c.pre ? tree.mutate(c.file, c.pre.find, c.pre.replace) : () => {}, restoreMain = tree.mutate(c.file, c.find, c.replace);
      const restore = () => { restoreMain(); restorePre(); };
      try {
        const result = tree.run(['tests/spark-confidence-1565.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
