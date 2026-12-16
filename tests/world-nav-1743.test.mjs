/** #1743 (follow-up to #1728/#1740): /world header section nav, map text equivalent, unique news keys, and payload-content fixtures that kill QA1's six
 *  surviving #1740 mutants (ended wars kept, non-in-force treaties kept, populationBand dropped, capitals dropped, news dropped, read time shifted).
 *  No new flag: UI_PACK 86 and GRAY 131 only. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
async function snapshot(r) {
  const route = await r.importModule('app/api/world/snapshot/route.ts'), reads = [], writes = [], prepare = r.db.prepare.bind(r.db);
  r.db.prepare = sql => { (writePattern.test(sql) ? writes : reads).push(sql); return prepare(sql); };
  try { const res = await route.GET(); return { status: res.status, body: await res.json(), reads: reads.length, writes: writes.length }; }
  finally { r.db.prepare = prepare; }
}

test('#1743 page: header nav links every section id, the map has a text equivalent, and news keys cannot collide', async () => {
  const client = await read('app/world/world-dashboard.tsx'), css = await read('app/world/world-dashboard.css');
  const nav = client.match(/const sections = (\[[\s\S]*?\]) as const;/)[1];
  assert.deepEqual([...nav.matchAll(/\['([a-z]+)', '([^']+)'\]/g)].map(m => [m[1], m[2]]),
    [['download', 'Download Harimu'], ['map', 'World map'], ['wars', 'Wars and treaties'], ['nations', 'Nations'], ['markets', 'Markets'], ['news', 'News and gazettes']]);
  for (const id of ['download', 'map', 'wars', 'nations', 'markets', 'news']) assert.equal((client.match(new RegExp(`<section id="${id}"`, 'g')) ?? []).length, 1, `section #${id}`);
  assert.match(client, /<nav aria-label="World sections"><ul className="world-dash-nav">\{sections\.map\(\(\[id, label\]\) => <li key=\{id\}><a href=\{`#\$\{id\}`\}>\{label\}<\/a>/);
  assert.match(css, /\.world-dash a:focus-visible \{ outline: 2px solid #f1d58a/);
  assert.match(client, /<title id="world-map-title">/); assert.match(client, /<desc id="world-map-desc">/);
  assert.match(client, /role="img" aria-labelledby="world-map-title world-map-desc"/);
  assert.match(client, /<table className="world-dash-sr"><caption>Squares and capitals by nation<\/caption>/);
  assert.match(client, /<th scope="col">Nation<\/th><th scope="col">Squares<\/th><th scope="col">Capitals<\/th>/); assert.match(client, /<th scope="row">\{name\}<\/th>/);
  assert.match(css, /\.world-dash-sr \{ position: absolute; width: 1px; height: 1px;/);
  assert.match(client, /snap\?\.news\.map\(\(e, i\) => <li key=\{i\}>/); assert.doesNotMatch(client, /key=\{`\$\{e\.occurredAt\}/);
  assert.doesNotMatch(await read('app/page.tsx'), /world-dash/, '/ is untouched');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: #1743 payload contents: ended wars and non-in-force treaties excluded, bands, capitals, news and read time kept`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  for (const flag of ['HARIMU_WORLD_SNAPSHOT_ENABLED', 'HARIMU_WAR_ENABLED', 'HARIMU_DIPLOMACY_ENABLED', 'HARIMU_SPARK_SUPPLY_ENABLED']) r.setFixtureEnv(flag, 'true');
  assert.equal((await r.call('world')).status, 200); // starts the world clock
  const now = Math.floor(r.now / 1000), run = sql => r.db.prepare(sql).run();
  // One open war (included) and one ended war (excluded).
  await run(`INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at) VALUES ('w-open','rw-open','aurelle:kindle','kindle','aurelle','border','fixture',${now - 3 * 86400},${now - 3 * 86400 + 172800})`);
  await run(`INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES ('w-ended','rw-ended','aurelle:korund','korund','aurelle','border','fixture',${now - 9 * 86400},${now - 9 * 86400 + 172800},${now - 86400},'treaty')`);
  // One in-force treaty (included) and one proposed treaty (excluded).
  await run(`INSERT INTO treaties (id,request_id,pair_key,kind,proposer_nation,other_nation,proposed_by,proposed_at,status,decided_at,ratified_at,ends_at) VALUES ('t-live','rt-live','kindle:korund','trade','kindle','korund','fixture',${now - 5 * 86400},'in_force',${now - 4 * 86400},${now - 4 * 86400},${now + 30 * 86400})`);
  await run(`INSERT INTO treaties (id,request_id,pair_key,kind,proposer_nation,other_nation,proposed_by,proposed_at,status) VALUES ('t-proposed','rt-proposed','aurelle:korund','non-aggression','aurelle','korund','fixture',${now - 86400},'proposed')`);

  const on = await snapshot(r);
  assert.equal(on.status, 200); assert.equal(on.writes, 0, 'no writes'); assert.equal(on.reads, 25, 'same read count as #1728');
  const body = on.body;
  // Wars: the open one is listed with its status; the ended one is not.
  assert.deepEqual(body.wars, [{ attacker: 'kindle', defender: 'aurelle', status: 'active', declaredAt: now - 3 * 86400 }]);
  // Treaties: the in-force one is listed; the proposed one is not.
  assert.deepEqual(body.treaties, [{ kind: 'trade', nations: ['kindle', 'korund'], endsAt: now + 30 * 86400 }]);
  // Capitals: exactly the four seeded capital squares, by index in row order (y, x).
  const squares = (await r.db.prepare('SELECT feature FROM world_squares ORDER BY y,x').all()).results;
  const capitals = squares.flatMap((s, i) => s.feature === 'capital' ? [i] : []);
  assert.equal(capitals.length, 4); assert.deepEqual(body.map.capitals, capitals);
  assert.ok(body.map.capitals.every(i => body.map.owners[i]), 'every capital square has an owner');
  // News: the three seeded events, in order, with their text.
  const events = (await r.db.prepare('SELECT kind, headline, detail, location, occurred_at FROM world_events ORDER BY sort_order').all()).results;
  assert.equal(events.length, 3);
  assert.deepEqual(body.news, events.map(e => ({ kind: e.kind, headline: e.headline, detail: e.detail, location: e.location, occurredAt: e.occurred_at })));
  // Population band: present for the live nations (alice and bob are Kindle citizens), and a string band, never a count.
  const kindle = body.nations.find(n => n.id === 'kindle');
  assert.equal(typeof kindle.populationBand, 'string'); assert.ok(['thriving', 'growing', 'needs-citizens', 'coming-soon'].includes(kindle.populationBand), kindle.populationBand);
  assert.ok(body.nations.filter(n => n.populationBand).length >= 3, 'live nations carry a band');
  // Read time: asOf is the read time, and it moves with the clock.
  assert.equal(body.asOf, now);
  r.setNow(r.now + 3600 * 1000);
  const later = await snapshot(r); assert.equal(later.body.asOf, now + 3600); assert.equal(later.reads, 25);
});
