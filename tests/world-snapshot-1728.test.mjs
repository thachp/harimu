/** #1728 (ARC ruling on #1728): GET /api/world/snapshot behind HARIMU_WORLD_SNAPSHOT_ENABLED (GRAY 131) and the /world page behind
 *  NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD (UI_PACK). Off: 404 before any read, byte-identical unset vs "false". On: stored state only (no advanceWorld,
 *  no writes, due ticks stay due), public s-maxage=60, Korund fogged with no stability, leaders for the 3 live nations. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { FLAG_PACKS, expandFlagPacks } from '../lib/flag-pack.mjs';
import { worldDashboardEnabled } from '../lib/world-dashboard.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
function spy(r) {
  const reads = [], writes = [], prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db);
  r.db.prepare = sql => { (writePattern.test(sql) ? writes : reads).push(sql.replace(/\s+/g, ' ').slice(0, 80)); return prepare(sql); };
  r.db.batch = statements => { writes.push(`batch(${statements.length})`); return batch(statements); };
  return { reads, writes, restore() { r.db.prepare = prepare; r.db.batch = batch; } };
}
async function get(r) {
  const route = await r.importModule('app/api/world/snapshot/route.ts'), probe = spy(r);
  try { const res = await route.GET(); return { status: res.status, cache: res.headers.get('Cache-Control'), text: await res.text(), reads: probe.reads, writes: probe.writes }; }
  finally { probe.restore(); }
}
const maxTick = async r => Number((await r.db.prepare('SELECT COALESCE(MAX(tick),0) AS t FROM world_ticks').first()).t);

test('flags: GRAY tip and UI_PACK tip by indexOf, preview "true", production "false"; the page 404s unless the exact string "true"', async () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK, ui = FLAG_PACKS.HARIMU_UI_PACK;
  assert.ok(gray.indexOf('HARIMU_WORLD_SNAPSHOT_ENABLED') > gray.indexOf('HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED'));
  assert.ok(ui.indexOf('NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD') > ui.indexOf('NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS'));
  const preview = expandFlagPacks(strip(await read('wrangler.jsonc')).vars), prod = expandFlagPacks(strip(await read('wrangler.prod.jsonc')).vars);
  for (const key of ['HARIMU_WORLD_SNAPSHOT_ENABLED', 'NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD']) { assert.equal(preview[key], 'true', key); assert.equal(prod[key], 'false', key); }
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true']) assert.equal(worldDashboardEnabled(value), false, String(value));
  assert.equal(worldDashboardEnabled('true'), true);
  const page = await read('app/world/page.tsx'), client = await read('app/world/world-dashboard.tsx');
  assert.match(page, /if \(!worldDashboardEnabled\(\)\) notFound\(\);/);
  assert.deepEqual([...client.matchAll(/fetch\('([^']+)'/g)].map(m => m[1]), ['/api/world/snapshot'], 'the page reads only the snapshot');
  const code = (await read('app/api/world/snapshot/route.ts') + await read('lib/world-snapshot.ts')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(code, /advanceWorld|authenticatedUserId|cookies|headers\(/, 'no tick and no viewer in the snapshot code');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: flag off is a 404 with no reads; on is public, cached, read-only and fog-safe`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true'); r.setFixtureEnv('HARIMU_DIPLOMACY_ENABLED', 'true'); r.setFixtureEnv('HARIMU_SPARK_SUPPLY_ENABLED', 'true');
  const unset = await get(r); r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'false'); const off = await get(r);
  for (const res of [unset, off]) { assert.equal(res.status, 404); assert.equal(res.cache, 'private, no-store'); assert.deepEqual([...res.reads, ...res.writes], [], 'no SQL at all'); }
  assert.equal(off.text, unset.text, 'byte-identical unset vs "false"');
  assert.deepEqual(JSON.parse(off.text), { error: 'Not found.', reason: 'not_found' });

  assert.equal((await r.call('world')).status, 200); // starts the world clock
  r.setNow(r.now + 3 * 7200 * 1000); // three ticks are now due: advanceWorld would process them
  const before = await maxTick(r);
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true'); const on = await get(r);
  assert.equal(on.status, 200, on.text); assert.equal(on.cache, 'public, s-maxage=60');
  assert.deepEqual(on.writes, [], 'no writes'); assert.equal(await maxTick(r), before, 'due ticks stay due: no advanceWorld');
  assert.equal(on.reads.length, 25, JSON.stringify(on.reads)); // readWorldSimulation (war, diplomacy, reserve on) plus nations, citizen counts, world_events and world_squares
  for (const table of ['FROM nations', 'FROM citizens', 'FROM world_events', 'FROM world_squares']) assert.equal(on.reads.filter(sql => sql.includes(table)).length, 1, table);
  const again = await get(r); assert.equal(again.reads.length, on.reads.length, 'same read count every call'); assert.equal(again.text, on.text, 'same body for every caller');
  const body = JSON.parse(on.text);
  assert.deepEqual(Object.keys(body), ['asOf', 'gameDay', 'nations', 'map', 'wars', 'treaties', 'priceIndex', 'news']);
  const korund = body.nations.find(n => n.id === 'korund'), kindle = body.nations.find(n => n.id === 'kindle');
  assert.equal(korund.fogged, true); assert.equal('stability' in korund, false, 'Korund: no stability figure');
  assert.equal('fogged' in kindle, false); assert.ok('stability' in kindle);
  assert.deepEqual(body.nations.filter(n => n.leader).map(n => [n.id, n.leader.title]), [['kindle', 'President'], ['korund', 'Chairman'], ['aurelle', 'Monarch']]);
  assert.equal(body.nations.length - 3, body.nations.filter(n => n.leader === null).length, 'the other nations show Coming soon');
  assert.equal(body.map.owners.length, body.map.width * body.map.height);
  assert.ok(Array.isArray(body.treaties) && Array.isArray(body.wars) && typeof body.priceIndex === 'number');
  assert.doesNotMatch(on.text, /treasury|clerk|display_name|Private alice|alice|systemStats|citizensApprox|approvedStability|pendingTicks/i, 'no private or fogged fields');
  const world = await r.call('world'); assert.equal(world.status, 200); assert.ok(await maxTick(r) > before, 'control: GET /api/world does advance the due ticks');
});
