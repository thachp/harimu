/** #1727 ARC item (b), from #1747 items 3–5: capitalCityId in GET /api/world and GET /api/world/snapshot, and the public visitor summary
 *  GET /api/cities/summary?cityId=<id>, behind HARIMU_CITY_ID_SUMMARY_ENABLED (GRAY 135, dense index 134). Flag off: world reads byte-identical
 *  and the summary is a 404 before any read. On: catalog slug ids, stored state only, no auth, public fields only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { FLAG_PACKS, expandFlagPacks } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import * as cities from '../lib/cities.ts';
import { districtLabels } from '../lib/neighborhood-walk.ts';
import { cityTierUnlockFields } from '../lib/city-tier.ts';

const FLAG = 'HARIMU_CITY_ID_SUMMARY_ENABLED';
const nations = ['kindle', 'korund', 'aurelle', 'fulmara', 'meridian', 'confluence', 'ilmar', 'hoarvale', 'veldwood', 'varkand'];
const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
function spy(r) {
  const reads = [], writes = [], prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db);
  r.db.prepare = sql => { (writePattern.test(sql) ? writes : reads).push(sql.replace(/\s+/g, ' ').slice(0, 90)); return prepare(sql); };
  r.db.batch = statements => { writes.push(`batch(${statements.length})`); return batch(statements); };
  return { reads, writes, restore() { r.db.prepare = prepare; r.db.batch = batch; } };
}
const headersOf = res => [...res.headers].sort().map(([k, v]) => `${k}: ${v}`).join('\n');
async function summary(r, query = '', init) {
  const route = await r.importModule('app/api/cities/summary/route.ts'), probe = spy(r);
  try { const res = await route.GET(new Request(`https://fixture.invalid/api/cities/summary${query}`, init)); return { status: res.status, headers: headersOf(res), text: await res.text(), reads: probe.reads, writes: probe.writes }; }
  finally { probe.restore(); }
}
async function snapshot(r) {
  const route = await r.importModule('app/api/world/snapshot/route.ts'); const res = await route.GET();
  return { status: res.status, headers: headersOf(res), text: await res.text() };
}
async function world(r) { const res = await r.call('world'); return { status: res.status, cache: res.cache, data: res.data }; }
const maxTick = async r => Number((await r.db.prepare('SELECT COALESCE(MAX(tick),0) AS t FROM world_ticks').first()).t);
const withoutIds = body => ({ ...body, nations: body.nations.map(entry => Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'capitalCityId'))) });

test('flags: GRAY 135 at dense index 134, preview "true", production "false"; new modules registered in local-runtime', async () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 134);
  assert.equal(gray.indexOf('HARIMU_PROTOCOL_ENVELOPE_ENABLED'), 133);
  const preview = expandFlagPacks(strip(await read('wrangler.jsonc')).vars), prod = expandFlagPacks(strip(await read('wrangler.prod.jsonc')).vars);
  assert.equal(preview[FLAG], 'true'); assert.equal(prod[FLAG], 'false');
  const helper = await read('tests/helpers/local-runtime.mjs');
  for (const m of ['lib/city-summary.ts', 'app/api/cities/summary/route.ts', 'lib/neighborhood-walk.ts', 'lib/city-presence.ts']) assert.ok(helper.includes(`'${m}'`), m);
});

test('ARC ruling on #1727 (7781043230): city ids are globally unique, so the §7.2 topic city:<id> uses the bare slug the summary route takes', () => {
  const owners = new Map();
  const add = (id, nation) => owners.set(id, (owners.get(id) ?? new Set()).add(nation));
  for (const n of nations) {
    for (const c of [...cities.citiesForNation(n), ...cities.residentCitiesForNation(n), ...cities.gatedResidentCitiesForNation(n)]) add(c.id, n);
    const o = cities.outpostCityForNation(n); if (o) add(o.id, n);
  }
  const slugs = [...owners.keys()];
  assert.ok(slugs.length >= 45, `collected ${slugs.length} distinct slugs`);
  assert.equal(new Set(slugs).size, slugs.length, 'catalog slugs are a Set with the same size');
  assert.deepEqual(slugs.filter(id => owners.get(id).size > 1), [], 'no slug belongs to two nations: globally unique, not just per nation');
  const founded = /^city-[a-z]+-\d+-\d+$/;
  assert.deepEqual(slugs.filter(id => founded.test(id) || id.startsWith('city-')), [], 'no catalog slug can collide with a founded id city-<nation>-<x>-<y>');
  for (const id of ['city-kindle-21-13', 'city-korund-0-0', 'city-aurelle-123-45']) assert.ok(founded.test(id));
});

test('city ids are stable catalog slugs, unique across all nations, outposts and gated residents, and never display names', () => {
  const all = [];
  for (const n of nations) {
    for (const c of [...cities.citiesForNation(n), ...cities.residentCitiesForNation(n), ...cities.gatedResidentCitiesForNation(n)]) all.push(c);
    const o = cities.outpostCityForNation(n); if (o) all.push(o);
  }
  const ids = [...new Set(all.map(c => c.id))];
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'no duplicate city ids');
  for (const c of all) { assert.match(c.id, /^[a-z0-9-]+$/); assert.notEqual(c.id, c.name); }
  assert.equal(cities.capitalCityForNation('kindle').id, 'forgehaven'); assert.equal(cities.capitalCityForNation('korund').id, 'stonehearth');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: flag off is byte-identical on both world reads, and the summary is a 404 before any read`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true');
  assert.equal((await r.call('world')).status, 200);
  r.setNow(r.now + 60 * 1000);
  const base = { w: await world(r), s: await snapshot(r), c: await summary(r, '?cityId=forgehaven') };
  r.setFixtureEnv(FLAG, 'false');
  const off = { w: await world(r), s: await snapshot(r), c: await summary(r, '?cityId=forgehaven') };
  assert.equal(JSON.stringify(off.w), JSON.stringify(base.w)); assert.deepEqual(off.s, base.s);
  for (const c of [base.c, off.c]) { assert.equal(c.status, 404); assert.deepEqual([...c.reads, ...c.writes], [], 'no SQL'); assert.deepEqual(JSON.parse(c.text), { error: 'Not found.', reason: 'not_found' }); }
  assert.deepEqual(off.c, base.c);
  for (const body of [base.w.data, JSON.parse(base.s.text)]) for (const n of body.nations) assert.equal('capitalCityId' in n, false);
  r.setFixtureEnv(FLAG, 'TRUE'); assert.equal((await summary(r, '?cityId=forgehaven')).status, 404, 'only the exact string "true" enables it');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: flag on adds capitalCityId to both world reads and nothing else`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true');
  assert.equal((await r.call('world')).status, 200);
  const w0 = await world(r), s0 = await snapshot(r);
  r.setFixtureEnv(FLAG, 'true');
  const w1 = await world(r), s1 = await snapshot(r);
  assert.equal(w1.status, 200); assert.equal(s1.status, 200);
  assert.deepEqual(w1.data.nations.map(n => [n.id, n.capitalCityId]), w1.data.nations.map(n => [n.id, cities.capitalCityForNation(n.id).id]));
  assert.deepEqual(JSON.parse(s1.text).nations.map(n => [n.id, n.capitalCityId]), JSON.parse(s1.text).nations.map(n => [n.id, cities.capitalCityForNation(n.id).id]));
  assert.equal(w1.data.nations.length, 10);
  assert.deepEqual(withoutIds(w1.data), w0.data, 'GET /api/world: only capitalCityId is added');
  assert.deepEqual(withoutIds(JSON.parse(s1.text)), JSON.parse(s0.text), 'snapshot: only capitalCityId is added');
  assert.equal(w1.cache, w0.cache); assert.equal(s1.headers, s0.headers);
  assert.deepEqual(Object.keys(JSON.parse(s1.text).nations[0]).at(-1), 'capitalCityId');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: the public summary needs no auth, is read-only, and returns public fields only`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv(FLAG, 'true');
  assert.equal((await r.call('world')).status, 200);
  r.setNow(r.now + 3 * 7200 * 1000); // three ticks due: a read that advanced the world would process them
  const before = await maxTick(r);
  const res = await summary(r, '?cityId=forgehaven');
  assert.equal(res.status, 200, res.text);
  assert.match(res.headers, /cache-control: public, s-maxage=60/);
  assert.deepEqual(res.writes, [], 'no writes'); assert.equal(await maxTick(r), before, 'due ticks stay due');
  assert.deepEqual(res.reads, [], 'catalog city, tier growth off: no SQL at all');
  const body = JSON.parse(res.text);
  assert.deepEqual(Object.keys(body), ['cityId', 'nationId', 'presenceKey', 'name', 'capital', 'role', 'kind', 'tier', 'tierName', 'districtSlots', 'districts']);
  assert.deepEqual(body, { cityId: 'forgehaven', nationId: 'kindle', presenceKey: 'kindle:forgehaven', name: 'Forgehaven', capital: true, role: cities.capitalCityForNation('kindle').role, kind: 'catalog',
    tier: 1, ...(({ tierName, districtSlots }) => ({ tierName, districtSlots }))(cityTierUnlockFields(1)), districts: districtLabels(cityTierUnlockFields(1).districtSlots) });
  assert.deepEqual(body.districts, ['Residential', 'Industrial']);
  const signedIn = await summary(r, '?cityId=stonehearth', { headers: { cookie: '__session=whatever', authorization: 'Bearer x' } });
  assert.equal(signedIn.text, (await summary(r, '?cityId=stonehearth')).text, 'same body whatever the viewer sends');
  const korund = JSON.parse(signedIn.text); assert.equal(korund.nationId, 'korund'); assert.equal(korund.presenceKey, 'korund:stonehearth');
  const outpost = JSON.parse((await summary(r, '?cityId=ashby-crossing')).text); assert.equal(outpost.kind, 'outpost'); assert.equal(outpost.nationId, 'kindle');
  const resident = JSON.parse((await summary(r, '?cityId=tarrek-foundry')).text); assert.equal(resident.capital, false); assert.equal(resident.nationId, 'kindle');
  assert.doesNotMatch(res.text + signedIn.text, /clerk|presence":|coResidents|wallet|founded_by|homeCityId|currentCityId/i, 'no private player data');
  for (const q of ['', '?cityId=', '?cityId=Forgehaven', '?cityId=no-such-city', "?cityId=forgehaven'%20OR%201=1", '?cityId=city-kindle-21-13']) {
    const miss = await summary(r, q); assert.equal(miss.status, 404, q); assert.deepEqual(miss.writes, []);
  }
  assert.equal((await summary(r, '?cityId=brasswell-port')).status, 404, 'a flag-gated resident is absent while its flag is off');
  r.setFixtureEnv('HARIMU_KINDLE_BRASSWELL_PORT_ENABLED', 'true');
  const port = await summary(r, '?cityId=brasswell-port'); assert.equal(port.status, 200, port.text); assert.equal(JSON.parse(port.text).nationId, 'kindle');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: founded cities resolve by stored id, and stored tier is used when tier growth is on`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv(FLAG, 'true'); r.setCityFounding(true);
  assert.equal((await r.call('world')).status, 200);
  const founded = await r.call('world/found-city', 'alice', { action: 'kindle-charter', x: 21, y: 13, name: 'Emberford', requestId: 'found-1727-01' });
  assert.equal(founded.status, 200, JSON.stringify(founded.data));
  const res = await summary(r, '?cityId=city-kindle-21-13'); assert.equal(res.status, 200, res.text);
  const body = JSON.parse(res.text);
  assert.deepEqual([body.cityId, body.nationId, body.presenceKey, body.name, body.kind, body.tier], ['city-kindle-21-13', 'kindle', 'kindle:city-kindle-21-13', 'Emberford', 'founded', 1]);
  assert.equal((await summary(r, '?cityId=city-korund-21-13')).status, 404, 'nation in the id must match the row');
  await r.db.prepare("UPDATE world_cities SET tier=3 WHERE id='city-kindle-21-13'").run();
  const grown = JSON.parse((await summary(r, '?cityId=city-kindle-21-13')).text), t3 = cityTierUnlockFields(3);
  assert.deepEqual([grown.tier, grown.tierName, grown.districtSlots, grown.districts], [3, t3.tierName, t3.districtSlots, districtLabels(t3.districtSlots)], 'a founded city reports its stored tier');
  assert.equal(grown.districts.length, 6);
  assert.equal(await r.db.prepare("SELECT id FROM world_cities WHERE id='forgehaven'").first(), null, 'catalog cities have no world_cities row');
  r.setFixtureEnv('HARIMU_CITY_TIER_GROWTH_ENABLED', 'false');
  assert.equal(JSON.parse((await summary(r, '?cityId=forgehaven')).text).tier, 1, 'tier growth off: catalog cities report tier 1, as GET /api/city does');
  r.setFixtureEnv('HARIMU_CITY_TIER_GROWTH_ENABLED', 'true');
  const cap = await summary(r, '?cityId=forgehaven'); const stored = await r.db.prepare("SELECT tier FROM world_cities WHERE id='forgehaven'").first();
  const expected = stored ? Number(stored.tier) : 1, info = cityTierUnlockFields(expected);
  assert.deepEqual([JSON.parse(cap.text).tier, JSON.parse(cap.text).districtSlots, JSON.parse(cap.text).districts], [expected, info.districtSlots, districtLabels(info.districtSlots)]);
});

test('source: the summary and the snapshot additions never advance the world, write, or read auth', async () => {
  const code = (await read('app/api/cities/summary/route.ts') + await read('lib/city-summary.ts')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(code, /advanceWorld|authenticatedUserId|clerk|cookies/i);
  assert.doesNotMatch(code, /\b(INSERT|UPDATE|DELETE)\b/);
});

test('QA1 #1753 nit 2: cityId format and length validation is pinned (removing the regex fails here)', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  r.setFixtureEnv(FLAG, 'true'); r.setCityFounding(true);
  assert.equal((await r.call('world')).status, 200);
  const founded = await r.call('world/found-city', 'alice', { action: 'kindle-charter', x: 21, y: 13, name: 'Emberford', requestId: 'found-1727-02' });
  assert.equal(founded.status, 200, JSON.stringify(founded.data));
  const mod = await r.importModule('lib/city-summary.ts');
  // Ids that pass the founded-id pattern but fail ^[a-z0-9-]{1,64}$: only the regex stops them before the bound SELECT.
  const tooLong = ['city-kindle-' + '0'.repeat(50) + '-21-13', 'city-kindle-21-' + '0'.repeat(50) + '13', 'city-' + 'a'.repeat(60) + '-1-1'];
  for (const id of tooLong) {
    assert.ok(id.length > 64, id);
    assert.equal(await mod.resolvePublicCity(r.db, id), null, id);
    const res = await summary(r, `?cityId=${id}`);
    assert.equal(res.status, 404, id); assert.deepEqual([...res.reads, ...res.writes], [], `${id}: rejected before any SQL`);
  }
  for (const id of ['Forgehaven', 'forge_haven', 'forge.haven', 'forge haven', 'forge/haven', '-'.repeat(65), 'a'.repeat(65)]) {
    assert.equal(await mod.resolvePublicCity(r.db, id), null, id);
    const res = await summary(r, `?cityId=${encodeURIComponent(id)}`);
    assert.equal(res.status, 404, id); assert.deepEqual([...res.reads, ...res.writes], [], `${id}: rejected before any SQL`);
  }
  const ok64 = 'city-kindle-' + '0'.repeat(46) + '-1';
  assert.equal(ok64.length, 60); assert.match(ok64, /^[a-z0-9-]{1,64}$/);
  const probe = await summary(r, `?cityId=${ok64}`); assert.equal(probe.status, 404); assert.equal(probe.reads.length, 1, 'a valid-format founded-shaped id does run the one bound SELECT');
  assert.equal((await summary(r, '?cityId=' + 'a'.repeat(64))).reads.length, 0, '64 lower-case letters pass the regex and miss every catalog city without SQL');
  assert.equal((await summary(r, '?cityId=city-kindle-21-13')).status, 200);
});

test('QA1 #1753 nit 4: a repeated cityId parameter uses the first value', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  r.setFixtureEnv(FLAG, 'true');
  const first = await summary(r, '?cityId=forgehaven&cityId=stonehearth');
  assert.equal(first.status, 200, first.text); assert.equal(JSON.parse(first.text).cityId, 'forgehaven');
  const swapped = await summary(r, '?cityId=stonehearth&cityId=forgehaven');
  assert.equal(JSON.parse(swapped.text).cityId, 'stonehearth');
  const badFirst = await summary(r, '?cityId=no-such-city&cityId=forgehaven');
  assert.equal(badFirst.status, 404, 'the first value decides, even when a later one is valid');
});
