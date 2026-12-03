/** #1547: read-only foundation-truce notice and endsAt on GET /api/city and GET /api/travel when the arrived place is a founded city of the viewer's nation. No flag, no migration. No travel-off gameplay change. #1563: GET /api/travel omits the truce fields when HARIMU_TRAVEL_ENABLED is off, matching GET /api/city. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { capitalCityForNation } from '../lib/cities.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY1 = Date.UTC(2026, 9, 10, 22, 30);
const T = 10 * 86400;
const kindleCapital = { x: 5, y: 4 }; // lib/nation-openings.ts
const capital = capitalCityForNation('kindle');
const label = 'Foundation truce';
const notice = 'Newtown is newly founded. No assaults on it for 10 real days.';
const file = 'tests/foundation-truce-read-1547.test.mjs';

const absent = data => {
  assert.equal('foundationTruce' in data, false);
  assert.equal(JSON.stringify(data).includes('Foundation truce'), false);
  assert.equal(JSON.stringify(data).includes(notice), false);
};

const present = (data, endsAt) => {
  assert.deepEqual(data.foundationTruce, { label, notice, endsAt, proposal: true });
};

async function plant(t, backend, { foundedAgo, travelOn, arrive = Boolean(travelOn), arriveAt } = {}) {
  const r = await localRuntime(backend ? { backend } : {});
  t.after(() => r.close());
  r.setNow(DAY1);
  const nowS = Math.floor(DAY1 / 1000);
  const foundedAt = nowS - foundedAgo;
  await r.db.prepare("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('city-f1','kindle','Newtown',1,12,9,'kindle-charter','alice','rq-city-f1',?)").bind(foundedAt).run();
  r.setTravel(Boolean(travelOn));
  if (arrive) {
    const dest = arriveAt ?? { x: 12, y: 9 };
    await r.db.prepare("INSERT INTO citizen_travel (user_id,nation_id,from_x,from_y,to_x,to_y,departed_at,traveling_until,request_id) VALUES ('alice','kindle',?,?,?,?,?,?,?)")
      .bind(kindleCapital.x, kindleCapital.y, dest.x, dest.y, nowS - 600, nowS - 1, randomUUID()).run();
  }
  return { r, nowS, foundedAt };
}

for (const backend of ['sqlite', 'postgres']) {
  test(`GET /api/city at a seed capital omits the truce fields (${backend})`, async t => {
    const { r } = await plant(t, backend, { foundedAgo: 3 * 86400, travelOn: false });
    const res = await r.call('city', 'alice');
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.currentCityId, capital.id);
    absent(res.data);
  });

  test(`travel-off: POST /api/city to a founded city is refused and GET stays a catalog read (${backend})`, async t => {
    const { r } = await plant(t, backend, { foundedAgo: 3 * 86400, travelOn: false });
    const travelled = await r.call('city', 'alice', { action: 'travel', cityId: 'city-f1' });
    assert.equal(travelled.status, 400, JSON.stringify(travelled.data));
    const again = await r.call('city', 'alice');
    assert.equal(again.status, 200);
    assert.equal(again.data.currentCityId, capital.id);
    absent(again.data);
  });

  test(`#1563 travel-off leftover arrival omits truce (${backend})`, async t => {
    const { r } = await plant(t, backend, { foundedAgo: 3 * 86400, travelOn: false, arrive: true });
    const travel = await r.call('travel', 'alice');
    assert.equal(travel.status, 200, JSON.stringify(travel.data));
    assert.equal(travel.data.enabled, false);
    assert.equal(travel.data.location?.cityId, 'city-f1');
    absent(travel.data);
    const city = await r.call('city', 'alice');
    assert.equal(city.status, 200, JSON.stringify(city.data));
    absent(city.data);
  });

  test(`travel-on: GET /api/city and /api/travel show the truce at an arrived founded city (${backend})`, async t => {
    const { r, foundedAt } = await plant(t, backend, { foundedAgo: 3 * 86400, travelOn: true, arrive: true });
    const city = await r.call('city', 'alice');
    assert.equal(city.status, 200, JSON.stringify(city.data));
    present(city.data, foundedAt + T);
    const travel = await r.call('travel', 'alice');
    assert.equal(travel.status, 200, JSON.stringify(travel.data));
    assert.equal(travel.data.location?.cityId, 'city-f1');
    present(travel.data, foundedAt + T);
  });

  test(`fields are omitted at founded_at + 10 days exactly, and present 1 s before (${backend})`, async t => {
    const before = await plant(t, backend, { foundedAgo: T - 1, travelOn: true, arrive: true });
    const stillCity = await before.r.call('city', 'alice');
    present(stillCity.data, before.foundedAt + T);
    const stillTravel = await before.r.call('travel', 'alice');
    present(stillTravel.data, before.foundedAt + T);
    const end = await plant(t, backend, { foundedAgo: T, travelOn: true, arrive: true });
    const goneCity = await end.r.call('city', 'alice');
    assert.equal(goneCity.status, 200, JSON.stringify(goneCity.data));
    absent(goneCity.data);
    const goneTravel = await end.r.call('travel', 'alice');
    assert.equal(goneTravel.status, 200);
    absent(goneTravel.data);
  });

  test(`travel-on: arriving at a catalog city does not attach a truce (${backend})`, async t => {
    const { r } = await plant(t, backend, { foundedAgo: 3 * 86400, travelOn: true, arrive: true, arriveAt: kindleCapital });
    const city = await r.call('city', 'alice');
    assert.equal(city.status, 200, JSON.stringify(city.data));
    assert.equal(city.data.currentCityId, capital.id);
    absent(city.data);
    const travel = await r.call('travel', 'alice');
    assert.equal(travel.status, 200, JSON.stringify(travel.data));
    assert.equal(travel.data.location?.cityId, capital.id);
    absent(travel.data);
  });
}

test('helper: seed-capital and unknown ids omit; in-window copy is pinned to war-protections-copy and truceText', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const m = await r.importModule('lib/foundation-truce.ts');
  r.setNow(DAY1);
  const nowS = Math.floor(DAY1 / 1000);
  assert.deepEqual(await m.foundationTruceFields(r.db, capital.id, nowS), {});
  assert.deepEqual(await m.foundationTruceFields(r.db, 'missing', nowS), {});
  assert.deepEqual(await m.foundationTruceFields(r.db, null, nowS), {});
  await r.db.prepare("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('city-f1','kindle','Newtown',1,12,9,'kindle-charter','alice','rq-city-f1',?)").bind(nowS - 3 * 86400).run();
  assert.deepEqual(await m.foundationTruceFields(r.db, 'city-f1', nowS), {
    foundationTruce: { label, notice, endsAt: nowS - 3 * 86400 + T, proposal: true },
  });
  assert.equal(m.inFoundationTruce(100, 100 + T - 1), true);
  assert.equal(m.inFoundationTruce(100, 100 + T), false);
  assert.equal(notice, 'Newtown is newly founded. No assaults on it for 10 real days.');
  assert.equal((await r.importModule('lib/war-protections-copy.ts')).foundationTruce.proposal, true);
});

test('isNationFoundedCity and nationFoundationTruceFields are scoped to the viewer nation', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const m = await r.importModule('lib/foundation-truce.ts');
  r.setNow(DAY1);
  const nowS = Math.floor(DAY1 / 1000);
  await r.db.prepare("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('city-f1','kindle','Newtown',1,12,9,'kindle-charter','alice','rq-city-f1',?)").bind(nowS - 3 * 86400).run();
  await r.db.prepare("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('city-k1','korund','Stonefold',1,3,18,'korund-chairman-order','bob','rq-city-k1',?)").bind(nowS - 3 * 86400).run();
  assert.equal(await m.isNationFoundedCity(r.db, 'kindle', 'city-f1'), true);
  assert.equal(await m.isNationFoundedCity(r.db, 'kindle', 'city-k1'), false);
  assert.equal(await m.isNationFoundedCity(r.db, 'korund', 'city-k1'), true);
  assert.equal(await m.isNationFoundedCity(r.db, 'kindle', capital.id), false);
  assert.deepEqual(await m.nationFoundationTruceFields(r.db, 'kindle', 'city-f1', nowS), {
    foundationTruce: { label, notice, endsAt: nowS - 3 * 86400 + T, proposal: true },
  });
  assert.deepEqual(await m.nationFoundationTruceFields(r.db, 'kindle', 'city-k1', nowS), {});
  assert.deepEqual(await m.nationFoundationTruceFields(r.db, 'kindle', capital.id, nowS), {});
});

test('GET /api/travel at the capital is unchanged (no truce keys)', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  r.setTravel(true);
  const res = await r.call('travel', 'alice');
  assert.equal(res.status, 200, JSON.stringify(res.data));
  absent(res.data);
});

test('CitySummary: flag-off/no-truce markup unchanged; the notice and end time render when provided', async () => {
  const { build } = await import('esbuild');
  const out = await build({
    stdin: { contents: "export { CitySummary } from './app/scene-panels-v2.tsx';", resolveDir: new URL('..', import.meta.url).pathname, loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', packages: 'external',
    alias: { '@': new URL('..', import.meta.url).pathname.replace(/\/$/, '') },
    loader: { '.css': 'empty' }, logLevel: 'silent',
    plugins: [{ name: 'css-modules', setup: b => { b.onResolve({ filter: /\.module\.css$/ }, () => ({ path: 'm', namespace: 'cssm' })); b.onLoad({ filter: /.*/, namespace: 'cssm' }, () => ({ contents: 'export default new Proxy({}, { get: (_, k) => String(k) })' })); } }],
    define: { 'process.env.NEXT_PUBLIC_HARIMU_UI_V2_PANEL': '"true"', 'process.env.NEXT_PUBLIC_HARIMU_UI_V2_CITY': '"false"' },
  });
  const code = out.outputFiles[0].text.replace(/from "([^".][^"]*)"/g, (_, m) => `from "${import.meta.resolve(m)}"`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  const React = (await import('react')).default, { renderToStaticMarkup } = await import('react-dom/server');
  const nation = { id: 'kindle', name: 'Kindle Republic', capital: 'Forgehaven', currency: 'Spark', government: 'Republic', economy: 'e', religion: 'r' };
  const destinations = [{ id: 'household', label: 'Household', detail: 'Home' }, { id: 'workplace', label: 'Workplace', detail: 'Work' }];
  const base = renderToStaticMarkup(React.createElement(mod.CitySummary, { cityName: 'Forgehaven', city: { capital: true }, nation, destinations, onView: () => {} }));
  assert.ok(base.includes('Forgehaven'));
  assert.equal(base.includes('Foundation truce'), false);
  assert.equal(base.includes('No assaults on it'), false);
  const endsAt = Math.floor(DAY1 / 1000) + T;
  const withTruce = renderToStaticMarkup(React.createElement(mod.CitySummary, {
    cityName: 'Newtown', city: { capital: false }, nation, destinations, onView: () => {},
    foundationTruce: { label, notice, endsAt },
  }));
  assert.ok(withTruce.includes('Foundation truce'));
  assert.ok(withTruce.includes(notice));
  assert.ok(withTruce.includes(new Date(endsAt * 1000).toISOString()));
});

test('mutants of the as-of bound, travel viewing city, nation scoping, endsAt, and the travel flag gate are caught', () => {
  const cases = [
    {
      file: 'lib/foundation-truce.ts',
      find: 'Math.floor(now) < Math.floor(foundedAt) + FOUNDATION_TRUCE_SECONDS',
      replace: 'Math.floor(now) <= Math.floor(foundedAt) + FOUNDATION_TRUCE_SECONDS',
      pattern: 'omitted at founded_at \\+ 10 days exactly, and present 1 s before \\(sqlite\\)',
    },
    {
      file: 'lib/foundation-truce.ts',
      find: 'endsAt: Math.floor(city.foundedAt) + FOUNDATION_TRUCE_SECONDS',
      replace: 'endsAt: Math.floor(now)',
      pattern: 'travel-on: GET /api/city and /api/travel show the truce at an arrived founded city \\(sqlite\\)',
    },
    {
      file: 'lib/foundation-truce.ts',
      find: 'if (!inFoundationTruce(city.foundedAt, now)) return null;',
      replace: 'if (false && !inFoundationTruce(city.foundedAt, now)) return null;',
      pattern: 'omitted at founded_at \\+ 10 days exactly, and present 1 s before \\(sqlite\\)',
    },
    {
      file: 'app/api/city/route.ts',
      find: 'if(id&&await isNationFoundedCity(db,nationId,id))return id;',
      replace: 'if(false&&id&&await isNationFoundedCity(db,nationId,id))return id;',
      pattern: 'travel-on: GET /api/city and /api/travel show the truce at an arrived founded city \\(sqlite\\)',
    },
    {
      file: 'lib/foundation-truce.ts',
      find: 'SELECT 1 AS x FROM world_cities WHERE id=? AND nation_id=?',
      replace: 'SELECT 1 AS x FROM world_cities WHERE id=? AND (nation_id=? OR 1=1)',
      pattern: 'isNationFoundedCity and nationFoundationTruceFields are scoped to the viewer nation',
    },
    {
      file: 'app/api/travel/route.ts',
      find: 'if (!enabled) return privateJson(state); // #1563: same travel flag gate as GET /api/city; omit nationFoundationTruceFields',
      replace: 'if (false && !enabled) return privateJson(state); // #1563: same travel flag gate as GET /api/city; omit nationFoundationTruceFields',
      pattern: '#1563 travel-off leftover arrival omits truce \\(sqlite\\)',
    },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find} -> ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
