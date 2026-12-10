/** #1674: the Aurelle Court Gazette edition lists the newest 6 stored `court-gazette` world_events rows (succession, coup, Rising, debasement writers).
 *  ARC on #1674: headline and detail verbatim, kind 'decree', source 'system', id aurelle:gazette:<world_events.id>, read only, no migration. Flag
 *  HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED (GRAY 123, preview true, prod false): flag off the edition is byte-identical and makes no extra query.
 *  Pins by indexOf. Mutants run in mutantTree() copies only. The mutant baseline accepts both Node 22's "# pass N" and Node 24's "ℹ pass N" (the #1659 fix). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED';
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const iso = (ms) => new Date(ms).toISOString();
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const NATIONS = { kindle: 'Kindle Press', aurelle: 'Aurelle Court Gazette', korund: 'Korund State Media' };
/** One row per writer (lib/aurelle-succession.ts, aurelle-coup.ts, aurelle-rising.ts, crown-debasement.ts), oldest first. Detail and headline hold quotes on purpose. */
const WRITERS = [
  { writer: 'succession', headline: "The Crown's illness is proclaimed", detail: 'Hear ye: the Sovereign keeps to the "inner rooms".', ago: 40 },
  { writer: 'coup', headline: 'A plot against the throne is unmasked', detail: 'The Herald names no house.', ago: 30 },
  { writer: 'rising', headline: 'The commons rise at the gates', detail: 'Order is promised by dawn.', ago: 20 },
  { writer: 'debasement', headline: 'A decree on the coinage', detail: 'By royal decree, the coinage is reissued at a new weight.', ago: 10 },
];

async function addGazette(r, rows) {
  for (const row of rows) await r.db.prepare("INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES (?, ?, ?, 'Aurelle', ?, ?)").bind(row.kind ?? 'court-gazette', row.headline, row.detail, row.at, -(Math.floor(Date.parse(row.at) / 1000) || 0)).run();
}
const writerRows = () => WRITERS.map((w) => ({ headline: w.headline, detail: w.detail, at: iso(NOW - w.ago * HOUR) }));
async function seed(t, backend, { flag = true, gazette = writerRows() } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(NOW);
  await addGazette(r, gazette);
  if (flag) r.setFixtureEnv(FLAG, 'true');
  return r;
}
async function edition(r, nation) {
  await r.db.prepare('UPDATE citizens SET nation_id=? WHERE clerk_user_id=?').bind(nation, 'alice').run();
  const res = await r.call('news', 'alice');
  assert.equal(res.status, 200);
  assert.equal(res.data.nationId, nation);
  assert.equal(res.data.title, NATIONS[nation]);
  return res.data;
}
const gazetteItems = (data) => (data?.items ?? []).filter((item) => String(item.id).startsWith('aurelle:gazette:'));
const counted = async (r, nation) => {
  const prepare = r.db.prepare.bind(r.db);
  const seen = [];
  r.db.prepare = (q) => { seen.push(q); return prepare(q); };
  try { return { data: await edition(r, nation), seen }; } finally { r.db.prepare = prepare; }
};

test('GRAY 123 registry: the flag is the last of 123 GRAY entries, after GRAY 122, and the pack stays under the cap', async () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), gray.length - 1, 'appended at the tip');
  assert.equal(gray.indexOf(FLAG), 122, 'GRAY 123 is zero-based index 122');
  assert.ok(gray.indexOf(FLAG) > gray.indexOf('HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED'), 'after #1662 (GRAY 122)');
  assert.equal(gray.indexOf(FLAG), gray.lastIndexOf(FLAG), 'listed once');
  const wrangler = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const preview = wrangler('wrangler.jsonc'), prod = wrangler('wrangler.prod.jsonc');
  assert.notEqual(preview.indexOf(`"${FLAG}": "true"`), -1, 'preview true');
  assert.equal(preview.indexOf(`"${FLAG}": "false"`), -1);
  assert.notEqual(prod.indexOf(`"${FLAG}": "false"`), -1, 'prod false, so prod stays dark');
  assert.equal(prod.indexOf(`"${FLAG}": "true"`), -1);
});

test('all four writers insert court-gazette rows into world_events (fixture for the writer rows seeded below)', () => {
  for (const file of ['aurelle-succession', 'aurelle-coup', 'aurelle-rising', 'crown-debasement']) {
    const src = readFileSync(new URL(`../lib/${file}.ts`, import.meta.url), 'utf8');
    assert.notEqual(src.indexOf('INSERT INTO world_events'), -1, `${file} writes world_events`);
    assert.notEqual(src.indexOf("'court-gazette'"), -1, `${file} writes kind court-gazette`);
  }
});

for (const backend of backends) {
  test(`flag off: the Aurelle edition is byte-identical and makes no extra query (${backend})`, async (t) => {
    const r = await seed(t, backend, { flag: false });
    const unset = await counted(r, 'aurelle');
    assert.deepEqual(gazetteItems(unset.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const off = await counted(r, 'aurelle');
    assert.deepEqual(gazetteItems(off.data), []);
    assert.equal(JSON.stringify(off.data.items), JSON.stringify(unset.data.items), 'stored rows exist, the edition is unchanged');
    assert.deepEqual(off.seen, unset.seen, 'same queries, same order');
    assert.equal(off.seen.some((q) => q.indexOf('world_events') !== -1), false, 'flag off never touches world_events');
    r.setFixtureEnv(FLAG, 'true');
    const on = await counted(r, 'aurelle');
    assert.equal(on.seen.length, off.seen.length + 1, 'flag on adds exactly one query');
    assert.equal(on.seen.filter((q) => q.indexOf('world_events') !== -1).length, 1);
  });

  test(`flag on: the Aurelle edition shows the stored rows verbatim, newest first, as system decree items (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FLAG, 'false');
    const base = (await edition(r, 'aurelle')).items;
    r.setFixtureEnv(FLAG, 'true');
    const data = await edition(r, 'aurelle');
    const items = gazetteItems(data);
    assert.equal(items.length, WRITERS.length, 'one item per writer row');
    const stored = (await r.db.prepare("SELECT id, headline, detail, occurred_at FROM world_events WHERE kind='court-gazette' ORDER BY occurred_at DESC, id DESC").all()).results;
    assert.equal(stored.length, WRITERS.length);
    items.forEach((item, i) => {
      assert.deepEqual(item, { id: `aurelle:gazette:${stored[i].id}`, title: stored[i].headline, text: stored[i].detail, occurredAt: Date.parse(stored[i].occurred_at), source: 'system', kind: 'decree' });
    });
    assert.deepEqual(items.map((item) => item.title), ['A decree on the coinage', 'The commons rise at the gates', 'A plot against the throne is unmasked', "The Crown's illness is proclaimed"], 'newest first, one row from each of the four writers');
    assert.equal(items[3].title, "The Crown's illness is proclaimed", 'quotes survive verbatim');
    assert.equal(items[3].text, 'Hear ye: the Sovereign keeps to the "inner rooms".');
    assert.equal(JSON.stringify(data.items.filter((item) => !String(item.id).startsWith('aurelle:gazette:'))), JSON.stringify(base), 'every other item is unchanged');
    const ids = data.items.map((item) => String(item.id));
    for (let i = 1; i < items.length; i += 1) assert.ok(ids.indexOf(items[i - 1].id) < ids.indexOf(items[i].id), `newest first at ${i}`);
  });

  test(`only court-gazette rows count, a bad time is skipped, and equal instants list the higher id first (${backend})`, async (t) => {
    const same = iso(NOW - 5 * HOUR);
    const r = await seed(t, backend, { gazette: [
      ...writerRows(),
      { kind: 'city-tier-aurelle', headline: 'Tier drop', detail: 'Not a gazette line.', at: iso(NOW - HOUR) },
      { kind: 'tournament', headline: 'Other', detail: 'Not a gazette line.', at: iso(NOW - HOUR) },
      { headline: 'Unparsable time', detail: 'Skipped.', at: 'not-a-time' },
      { headline: 'Tie first stored', detail: 'a', at: same },
      { headline: 'Tie second stored', detail: 'b', at: same },
    ] });
    const items = gazetteItems(await edition(r, 'aurelle'));
    const titles = items.map((item) => item.title);
    assert.equal(titles.indexOf('Tier drop'), -1);
    assert.equal(titles.indexOf('Other'), -1);
    assert.equal(titles.indexOf('Unparsable time'), -1);
    assert.equal(titles.indexOf('Tie second stored'), titles.indexOf('Tie first stored') - 1, 'higher id first on the same instant');
    assert.ok(titles.indexOf('Tie first stored') < titles.indexOf('A decree on the coinage'), 'the newer pair comes before the older writer rows');
    assert.equal(titles.length, 5, 'the unparsable row sorts first as text, takes one of the 6 slots and is dropped; the other five are the tied pair and the newest three writer rows');
    assert.ok(items.every((item) => Number.isFinite(item.occurredAt)));
  });

  test(`newest 6 only, ahead of the edition's own 12-item cap (${backend})`, async (t) => {
    const many = Array.from({ length: 9 }, (_, i) => ({ headline: `Proclamation ${i}`, detail: `Body ${i}`, at: iso(NOW - (i + 1) * HOUR) }));
    const r = await seed(t, backend, { gazette: many });
    for (let i = 0; i < 8; i += 1) {
      const at = iso(NOW - (40 + i) * 24 * HOUR);
      await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)").bind(`subject-${i}`, 'aurelle', `Subject ${i}`, at, at).run();
    }
    r.setFixtureEnv(FLAG, 'false');
    const off = await edition(r, 'aurelle');
    assert.equal(off.items.length, 12, 'fixture: the edition is already full without the Gazette rows');
    r.setFixtureEnv(FLAG, 'true');
    const data = await edition(r, 'aurelle');
    const items = gazetteItems(data);
    assert.equal(items.length, 6, 'newest 6 of 9');
    assert.deepEqual(items.map((item) => item.title), [0, 1, 2, 3, 4, 5].map((i) => `Proclamation ${i}`));
    assert.equal(data.items.length, 12, 'the 12-item cap still applies');
    const ids = data.items.map((item) => String(item.id));
    assert.equal(ids.indexOf(items[0].id), 0, 'the newest Gazette line leads the edition');
    assert.ok(ids.indexOf(items[5].id) < ids.indexOf(off.items.at(-1).id) || ids.indexOf(off.items.at(-1).id) === -1, 'Gazette lines displace the oldest items, not the reverse');
    assert.equal(ids.some((id) => id.indexOf('Proclamation 6') !== -1), false);
  });

  test(`Kindle and Korund editions are unchanged with the flag on (${backend})`, async (t) => {
    const r = await seed(t, backend);
    for (const nation of ['kindle', 'korund']) {
      r.setFixtureEnv(FLAG, 'false');
      const off = await counted(r, nation);
      r.setFixtureEnv(FLAG, 'true');
      const on = await counted(r, nation);
      assert.deepEqual(gazetteItems(on.data), [], nation);
      assert.equal(JSON.stringify(on.data.items), JSON.stringify(off.data.items), `${nation} edition byte-identical flag on vs off`);
      assert.deepEqual(on.seen, off.seen, `${nation} makes the same queries`);
    }
  });
}

test('newsEditionOptions passes courtGazette only when the flag is on, and only Aurelle reads it', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  r.setNow(NOW);
  await addGazette(r, writerRows());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('courtGazette' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal('courtGazette' in news.newsEditionOptions({ [FLAG]: 'false' }, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').courtGazette, true);
  assert.equal(news.newsEditionOptions({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }, 'alice').courtGazette, true, 'reads the pack binding too');
  assert.equal(gazetteItems(await news.readNationalNews(r.db, 'aurelle', NOW, { courtGazette: true })).length, 4);
  assert.deepEqual(gazetteItems(await news.readNationalNews(r.db, 'aurelle', NOW, {})), []);
  for (const nation of ['kindle', 'korund']) assert.deepEqual(gazetteItems(await news.readNationalNews(r.db, nation, NOW, { courtGazette: true })), [], nation);
});

test('mutants die: kind filter, order, tie, limit, verbatim fields, label, source, id, time guard, Aurelle-only, flag gate (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/aurelle-court-gazette-edition-1674.test.mjs';
  const mod = 'lib/aurelle-court-gazette-edition.ts';
  const cases = [
    { file: mod, find: "WHERE kind = 'court-gazette'", replace: "WHERE kind <> 'zzz'", pattern: 'only court-gazette rows count' },
    { file: mod, find: 'ORDER BY occurred_at DESC, id DESC', replace: 'ORDER BY occurred_at ASC, id DESC', pattern: 'newest 6 only' },
    { file: mod, find: 'ORDER BY occurred_at DESC, id DESC', replace: 'ORDER BY occurred_at DESC, id ASC', pattern: 'only court-gazette rows count' },
    { file: mod, find: 'AURELLE_COURT_GAZETTE_EDITION_LIMIT = 6', replace: 'AURELLE_COURT_GAZETTE_EDITION_LIMIT = 7', pattern: 'newest 6 only' },
    { file: mod, find: 'AURELLE_COURT_GAZETTE_EDITION_LIMIT = 6', replace: 'AURELLE_COURT_GAZETTE_EDITION_LIMIT = 5', pattern: 'newest 6 only' },
    { file: mod, find: 'title: row.headline', replace: 'title: row.detail', pattern: 'shows the stored rows verbatim' },
    { file: mod, find: 'text: row.detail', replace: 'text: row.headline', pattern: 'shows the stored rows verbatim' },
    { file: mod, find: "kind: 'decree' as const", replace: "kind: 'record' as const", pattern: 'shows the stored rows verbatim' },
    { file: mod, find: "source: 'system' as const", replace: "source: 'deterministic' as const", pattern: 'shows the stored rows verbatim' },
    { file: mod, find: '`aurelle:gazette:${row.id}`', replace: '`aurelle:gazette:x${row.id}`', pattern: 'shows the stored rows verbatim' },
    { file: mod, find: 'const occurredAt = Date.parse(row.occurred_at);', replace: 'const occurredAt = Date.parse(row.occurred_at) / 1000;', pattern: 'ahead of the edition' },
    { file: mod, find: 'if (!Number.isFinite(occurredAt)) return [];', replace: '', pattern: 'a bad time is skipped' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.courtGazette", replace: 'options.courtGazette', pattern: 'Kindle and Korund editions are unchanged' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.courtGazette", replace: "nationId==='aurelle'", pattern: 'flag off' },
    { file: 'lib/national-news.ts', find: "flagOn(raw, 'HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED') ?", replace: 'true ?', pattern: 'newsEditionOptions passes courtGazette' },
    { file: 'lib/national-news.ts', find: "flagOn(raw, 'HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED') ?", replace: "flagOn(raw, 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED') ?", pattern: 'newsEditionOptions passes courtGazette' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  let killed = 0;
  try {
    // A mutant only counts as killed when the same pattern passes on the unmutated copy, so a broken test cannot kill everything.
    for (const pattern of new Set(cases.map((c) => c.pattern))) {
      const base = tree.run([unit], pattern);
      assert.equal(base.status, 0, `baseline for "${pattern}" must pass:\n${base.stdout}\n${base.stderr}`);
      // The summary prefix depends on the default reporter: "ℹ pass N" (spec, Node 24) but "# pass N" (TAP, Node 22, as in CI).
      assert.match(base.stdout, /^(?:ℹ|#) pass [1-9]/m, `baseline for "${pattern}" must run at least one test`);
    }
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([unit], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
        killed += 1;
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
  assert.equal(killed, cases.length);
});
