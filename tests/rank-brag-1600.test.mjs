/** #1600 (docs Kindle "Gameplay hooks": human citizens can publicly brag about income and rank; §11.6 Kindle ladder): HARIMU_RANK_BRAG_ENABLED (GRAY 116) plus HARIMU_CIVIC_RANK_ENABLED and
 *  HARIMU_CITY_CHAT_ENABLED. POST /api/citizen/civic-rank {action:'share-rank', id} posts ONE server-composed line naming only the caller's own civic rank to their current city chat; the client sends
 *  no text; the city-chat limits, ban, shadow-mute and replay-by-id apply. Rank only, Resident cannot be shared, no migration. SQLite + PGlite. Mutants run in mutantTree() copies only (never lib/). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { civicLadders } from '../lib/civic-rank-rules.ts';
import { rankBragEnabled, rankBragLine, RANK_BRAG_FLAG, RANK_BRAG_LOWEST_RANK } from '../lib/rank-brag.ts';

const FLAGS = [RANK_BRAG_FLAG, 'HARIMU_CIVIC_RANK_ENABLED', 'HARIMU_CITY_CHAT_ENABLED'];
const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'); // whole seconds: the ban and shadow-mute vars reject fractions

test('line: fixed sentence naming only the rank; Resident, empty and unknown input share nothing; no digits; every other Kindle step is shareable', () => {
  assert.equal(RANK_BRAG_FLAG, 'HARIMU_RANK_BRAG_ENABLED');
  assert.equal(RANK_BRAG_LOWEST_RANK, civicLadders.kindle[0].rank, 'the unshareable step is the ladder\'s first');
  assert.equal(rankBragLine('Resident'), null);
  for (const none of [null, undefined, '', '   ', 5, {}]) assert.equal(rankBragLine(none), null, String(none));
  assert.deepEqual(civicLadders.kindle.slice(1).map(s => rankBragLine(s.rank)), [
    'I hold the civic rank of Citizen in the Kindle Republic.', 'I hold the civic rank of Emberwarden in the Kindle Republic.', 'I hold the civic rank of Leading Citizen in the Kindle Republic.']);
  for (const step of civicLadders.kindle.slice(1)) { const line = rankBragLine(step.rank); assert.doesNotMatch(line, /\d/); assert.doesNotMatch(line, /SPK|wallet|shift|income|earn/i); assert.ok(line.length <= 280); }
  assert.match(readFileSync('lib/rank-brag.ts', 'utf8'), /proposal: true/);
});

test('flags: all three must be "true" (the brag flag also from the GRAY pack); any one off is off; GRAY 116 is pinned by name', () => {
  const on = { HARIMU_RANK_BRAG_ENABLED: 'true', HARIMU_CIVIC_RANK_ENABLED: 'true', HARIMU_CITY_CHAT_ENABLED: 'true' };
  assert.equal(rankBragEnabled(on), true);
  assert.equal(rankBragEnabled({ ...on, HARIMU_RANK_BRAG_ENABLED: undefined, HARIMU_GRAY_PACK: JSON.stringify({ HARIMU_RANK_BRAG_ENABLED: 'true' }) }), true);
  for (const f of FLAGS) for (const v of [undefined, 'false', 'TRUE', '1', '']) { const env = { ...on, [f]: v }; if (f === RANK_BRAG_FLAG) env.HARIMU_GRAY_PACK = undefined; assert.equal(rankBragEnabled(env), false, `${f}=${v}`); }
  for (const none of [null, undefined, {}]) assert.equal(rankBragEnabled(none), false);
  assert.equal(rankBragEnabled({ ...on, HARIMU_GRAY_PACK: '{bad', HARIMU_RANK_BRAG_ENABLED: undefined }), false);
  const pack = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.ok(pack.includes(RANK_BRAG_FLAG)); assert.equal(pack.indexOf(RANK_BRAG_FLAG), pack.lastIndexOf(RANK_BRAG_FLAG)); assert.ok(pack.indexOf(RANK_BRAG_FLAG) > pack.indexOf('HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED'));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) assert.match(readFileSync(file, 'utf8'), new RegExp(`"HARIMU_RANK_BRAG_ENABLED": "${want}"`), file);
});

const SHIFT = "INSERT INTO work_shifts (id,clerk_user_id,work_order_id,order_name,output,capacity_spent,started_at,completes_at,claimed_at) VALUES (?,?,'harvest','Harvest','food',1,?,?,?)";
async function setup(t, backend, flags = FLAGS) {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  for (const f of flags) r.setFixtureEnv(f, 'true');
  const sec = () => Math.floor(r.now / 1000), later = s => r.setNow(r.now + s * 1000);
  const settle = async (user, n) => { for (let i = 0; i < n; i++) await r.db.prepare(SHIFT).bind(`s1600-${user}-${i}`, user, iso(r.now - 7200000), iso(r.now - 3600000), iso(r.now - 1000)).run(); };
  const share = (user, extra = {}, id = randomUUID()) => r.call('citizen/civic-rank', user, { action: 'share-rank', id, ...extra });
  const chat = async user => (await r.call('city-chat', user)).data.messages;
  const rows = async () => Number((await r.db.prepare('SELECT COUNT(*) AS n FROM city_chat_messages').first()).n);
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
  return { r, sec, later, settle, share, chat, rows };
}
const LINE = { Citizen: 'I hold the civic rank of Citizen in the Kindle Republic.', Emberwarden: 'I hold the civic rank of Emberwarden in the Kindle Republic.' };

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`flags (${backend}): any one of the three off is 404 before auth or any DB access and /api/citizen has no rankBrag key; all on, a Citizen's payload carries the exact line`, async t => {
    const c = await setup(t, backend); await c.settle('alice', 3);
    assert.deepEqual(Object.keys((await c.r.call('citizen', 'bob')).data).includes('rankBrag'), false, 'Resident: no key');
    assert.equal((await c.r.call('citizen', 'alice')).data.rankBrag, LINE.Citizen);
    for (const off of FLAGS) {
      c.r.setFixtureEnv(off, 'false');
      const prepare = c.r.db.prepare.bind(c.r.db); let touched = 0; c.r.db.prepare = q => { touched++; return prepare(q); };
      for (const user of [null, 'alice']) { const res = await c.share(user); assert.equal(res.status, 404, off); assert.equal(res.data.reason, 'not_found'); }
      c.r.db.prepare = prepare; assert.equal(touched, 0, `${off}: no DB access`);
      assert.equal('rankBrag' in (await c.r.call('citizen', 'alice')).data, false, `${off}: no key`);
      c.r.setFixtureEnv(off, 'true');
    }
    assert.equal(await c.rows(), 0);
  });

  test(`share (${backend}): Citizen and up post exactly the composed line in their city; Resident, other nations, signed-out, cross-origin and bad ids are refused with no row`, async t => {
    const c = await setup(t, backend);
    const resident = await c.share('bob'); assert.equal(resident.status, 409); assert.equal(resident.data.reason, 'nothing_to_share');
    assert.equal((await c.share(null)).status, 401);
    assert.equal((await c.r.call('citizen/civic-rank', 'alice', { action: 'share-rank', id: randomUUID() }, 'https://evil.invalid')).status, 403);
    for (const bad of [{ action: 'post', id: randomUUID() }, { action: 'share-rank', id: 'nope' }, { action: 'share-rank' }, { id: randomUUID() }]) assert.equal((await c.r.call('citizen/civic-rank', 'alice', bad)).status, 400, JSON.stringify(bad));
    await c.settle('alice', 3);
    await c.r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run(); await c.settle('bob', 30);
    assert.equal((await c.share('bob')).status, 403, 'only Kindle has the ladder');
    assert.equal(await c.rows(), 0);
    const ok = await c.share('alice'); assert.equal(ok.status, 200); assert.equal(ok.cache, 'private, no-store');
    assert.deepEqual(ok.data, { shared: true, text: LINE.Citizen, cityId: ok.data.cityId });
    const seen = await c.chat('alice'); assert.deepEqual(seen.map(m => m.body), [LINE.Citizen]);
    assert.match(seen[0].handle, /^Citizen-[0-9a-f]{16}$/, 'the pseudonymous chat name, never the display name');
    c.later(11); for (let i = 3; i < 10; i++) await c.r.db.prepare(SHIFT).bind(`s1600-alice-${i}`, 'alice', iso(c.r.now - 7200000), iso(c.r.now - 3600000), iso(c.r.now - 1000)).run();
    for (const id of ['e1600a', 'e1600b']) {
      await c.r.db.prepare("INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at) VALUES (?,'kindle',?,0,259200)").bind(id, JSON.stringify(['a', 'b', 'c'])).run();
      await c.r.db.prepare("INSERT INTO civic_voter_receipts (election_id,clerk_user_id,request_id,checked_at,ballot_written,policy) VALUES (?,?,?,0,1,'tier1-human-v1')").bind(id, 'alice', `rq-${id}`).run();
    }
    assert.equal((await c.share('alice')).data.text, LINE.Emberwarden, 'the line follows the current rank');
    assert.deepEqual((await c.chat('alice')).map(m => m.body), [LINE.Citizen, LINE.Emberwarden]);
  });

  test(`share (${backend}): the client sends no text (extra keys ignored), replay by id posts once, a reused id is refused, the 10 s gap applies, own-post delete works`, async t => {
    const c = await setup(t, backend); await c.settle('alice', 3); await c.settle('bob', 3);
    const id = randomUUID();
    const first = await c.share('alice', { text: 'I am the King', rank: 'Leading Citizen', body: 'x', message: 'x', expectedCityId: 'elsewhere' }, id);
    assert.equal(first.status, 200); assert.equal(first.data.text, LINE.Citizen);
    assert.equal((await c.share('alice', {}, id)).status, 200, 'replay is fine'); assert.equal(await c.rows(), 1);
    assert.equal((await c.share('bob', {}, id)).status, 409, 'another citizen cannot take the id'); assert.equal(await c.rows(), 1);
    const fast = await c.share('alice'); assert.equal(fast.status, 429); assert.equal(fast.data.reason, 'rate_limited');
    c.later(11); assert.equal((await c.share('alice')).status, 200); assert.equal(await c.rows(), 2);
    const mine = (await c.chat('alice')).at(-1); assert.equal(mine.mine, true);
    const cityId = (await c.r.call('city-chat', 'alice')).data.cityId;
    assert.equal((await c.r.call('city-chat', 'alice', { action: 'delete', id: mine.id, expectedCityId: cityId })).status, 200);
    assert.equal(await c.rows(), 2, 'soft delete'); assert.deepEqual((await c.chat('bob')).map(m => m.body), [LINE.Citizen]);
    for (let i = 0; i < 19; i++) { c.later(11); await c.share('alice'); }
    c.later(11); assert.equal((await c.share('alice')).status, 429, 'the hourly cap is the city chat\'s own');
  });

  test(`share (${backend}): the operator chat ban refuses it (replays too, no row) and ends with the window; shadow-mute shows the line only to its author`, async t => {
    const c = await setup(t, backend); await c.settle('alice', 3); await c.settle('bob', 3);
    const end = c.sec() + 3600, id = randomUUID(); const info = console.info, logged = []; console.info = line => logged.push(String(line));
    try {
      c.r.setFixtureEnv('HARIMU_CHAT_BAN', `alice@${iso(c.r.now - 60000)}..${iso(end * 1000)}`);
      for (const rid of [id, id]) { const res = await c.share('alice', {}, rid); assert.equal(res.status, 403); assert.equal(res.data.reason, 'chat_banned'); }
    } finally { console.info = info; }
    assert.equal(await c.rows(), 0); assert.equal(logged.filter(l => l.includes('chat_ban_refused')).length, 2); assert.equal(logged.some(l => l.includes('I hold')), false, 'never the text');
    assert.equal((await c.share('bob')).status, 200, 'others are unaffected');
    c.later(3700); c.r.setFixtureEnv('HARIMU_CHAT_BAN', `alice@${iso(c.r.now - 3800000)}..${iso(end * 1000)}`);
    assert.equal((await c.share('alice')).status, 200, 'after the window');
    c.r.setFixtureEnv('HARIMU_CHAT_SHADOW_MUTE', `bob@${iso(c.r.now - 1000)}`);
    c.later(11); assert.equal((await c.share('bob')).status, 200);
    assert.equal((await c.chat('bob')).length, 3, 'bob still sees his own muted line');
    assert.equal((await c.chat('alice')).length, 2, 'alice sees bob\'s earlier line and her own, not the muted one');
  });
}

test('card: no button without rankBrag; the confirm shows the exact line and the call sends only the action and an id; the route never reads client text', async () => {
  const require = createRequire(import.meta.url), src = readFileSync('app/civic-rank-card.tsx', 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {}; new Function('exports', 'require', js)(exports, name => name.startsWith('@/lib/') ? require(`../lib/${name.slice(6)}.ts`) : require(name));
  const { renderToStaticMarkup } = require('react-dom/server'), React = require('react');
  const rank = { rank: 'Citizen', next: 'Emberwarden', progress: { have: { shifts: 3, civicActs: 0, walletMinor: 0 }, needs: { shifts: 10, civicActs: 2, walletMinor: 0 } } };
  for (const props of [{ civicRank: rank }, { civicRank: rank, rankBrag: null }, { civicRank: rank, rankBrag: '' }]) assert.doesNotMatch(renderToStaticMarkup(React.createElement(exports.CivicRankCard, props)), /Share my rank/);
  const html = renderToStaticMarkup(React.createElement(exports.CivicRankCard, { civicRank: rank, rankBrag: LINE.Citizen }));
  assert.match(html, /<button type="button">Share my rank in city chat<\/button>/); assert.match(html, /Civic rank: Citizen/);
  assert.equal(renderToStaticMarkup(React.createElement(exports.CivicRankCard, { civicRank: null, rankBrag: LINE.Citizen })), '');
  assert.match(src, /<blockquote>\{line\}<\/blockquote>/, 'the confirm shows the exact server line');
  assert.match(src, /JSON\.stringify\(\{ action: 'share-rank', id: crypto\.randomUUID\(\) \}\)/, 'no client text');
  const route = readFileSync('app/api/citizen/civic-rank/route.ts', 'utf8').slice(readFileSync('app/api/citizen/civic-rank/route.ts', 'utf8').indexOf('export async function POST'));
  assert.doesNotMatch(route, /body\.(text|rank|body|message)/); assert.match(route, /rankBragLine\(\(await readCivicRank/);
});

test('mutants die: flag combo, Resident, nation, server text, ban, replay, shared limits, key gating, card (mutantTree copies only, never lib/)', () => {
  const L = 'lib/rank-brag.ts', R = 'app/api/citizen/civic-rank/route.ts', K = 'app/api/citizen/route.ts', Cd = 'app/civic-rank-card.tsx', F = 'flags', S = 'share \\(|line:', CARD = 'card:';
  const cases = [
    { file: L, find: "&& (env as { HARIMU_CIVIC_RANK_ENABLED?: string })?.HARIMU_CIVIC_RANK_ENABLED === 'true'", replace: '', pattern: F },
    { file: L, find: "&& (env as { HARIMU_CITY_CHAT_ENABLED?: string })?.HARIMU_CITY_CHAT_ENABLED === 'true'", replace: '', pattern: F },
    { file: L, find: 'flagOn(env, RANK_BRAG_FLAG)', replace: 'true', pattern: F },
    { file: L, find: "rank !== RANK_BRAG_LOWEST_RANK", replace: 'true', pattern: 'line:' },
    { file: L, find: 'proposal: true', replace: 'proposal: false', pattern: 'line:' },
    { file: L, find: 'I hold the civic rank of ${rank} in the Kindle Republic.', replace: 'I hold the civic rank of ${rank} in the Kindle Republic (${rank.length}).', pattern: 'line:' },
    { file: R, find: 'if (!rankBragEnabled(env))', replace: 'if (false)', pattern: F },
    { file: R, find: 'if (nationId !== \'kindle\')', replace: 'if (false)', pattern: S },
    { file: R, find: 'if (!text) return', replace: 'if (false) return', pattern: S },
    { file: R, find: 'rankBragLine((await readCivicRank(db, userId, nationId))?.rank)', replace: 'rankBragLine(typeof body.rank === \'string\' ? body.rank : (await readCivicRank(db, userId, nationId))?.rank)', pattern: S },
    { file: R, find: 'if (banned) return', replace: 'if (false) return', pattern: S },
    { file: R, find: 'if (prior) return', replace: 'if (false) return', pattern: S },
    { file: R, find: 'prior.user_id === userId && ', replace: '', pattern: S },
    { file: R, find: 'postCityChatBinds(id, text, t, userId, nationId, currentCityId)', replace: 'postCityChatBinds(id, text, t, userId, nationId, currentCityId).map((v, i) => i === 9 ? 0 : v)', pattern: S },
    { file: R, find: "body.action !== 'share-rank' || ", replace: '', pattern: S },
    { file: R, find: 'if (!isSameOriginCommand(request))', replace: 'if (false)', pattern: S },
    { file: K, find: 'civicRank && rankBragEnabled(env) && rankBragLine(civicRank.rank)', replace: 'civicRank && rankBragLine(civicRank.rank)', pattern: F },
    { file: Cd, find: '{rankBrag ? <ShareRank line={rankBrag} /> : null}', replace: '<ShareRank line={rankBrag ?? \'\'} />', pattern: CARD },
    { file: Cd, find: "JSON.stringify({ action: 'share-rank', id: crypto.randomUUID() })", replace: "JSON.stringify({ action: 'share-rank', id: crypto.randomUUID(), text: line })", pattern: CARD },
    { file: Cd, find: '<blockquote>{line}</blockquote>', replace: '<blockquote>{line.toUpperCase()}</blockquote>', pattern: CARD },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/rank-brag-1600.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
