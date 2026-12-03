/** #1598: Korund hidden radio reveals omitted foreign headlines and the global / Diplomatic Hall channel at Suspicion risk (docs §11.5, §18.1).
 *  Reuses #749 illicit-act figures (2 per listen, cap 4 per real UTC day, no Correction Duty). Flag off: Korund reads stay byte-identical and do not read korund_radio_listens.
 *  Migration 0141 is required because gray_trades, citizen_economy_events, and world_events cannot honestly store listen timestamps. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';

const H = 3600, FLAG = 'HARIMU_KORUND_HIDDEN_RADIO_ENABLED';
const warIds = (body) => [...(body?.simulation?.wars?.wars ?? [])].map((row) => row.id).sort();
const tune = (r, user = 'alice', requestId = randomUUID()) => r.call('citizen', user, { action: 'korund-tune-radio', requestId });

assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 114); // GRAY 115 at dense index 114, after #1592. indexOf only.

test('#1598 migration 0141 twins are identical and registered in the bootstrap', () => {
  const drizzle = readFileSync('drizzle/0141_korund_radio_listens.sql', 'utf8');
  const postgres = readFileSync('db/postgres/0141_korund_radio_listens.sql', 'utf8');
  assert.equal(drizzle, postgres);
  assert.match(drizzle, /CREATE TABLE IF NOT EXISTS korund_radio_listens/);
  const boot = readFileSync('lib/db.ts', 'utf8');
  assert.match(boot, /hiddenRadioListenSchemas/);
  assert.match(boot, /#1598/);
});

test('hallVisibleTo is client-safe: Korund only when tuned; hallOpenTo stays the write gate', async (t) => {
  const r = await localRuntime(); t.after(() => r.close());
  const { hallVisibleTo, hallOpenTo } = await r.importModule('lib/diplomatic-hall.ts');
  const { globalChatClosedFor } = await r.importModule('lib/global-chat.ts');
  assert.equal(hallOpenTo('korund'), false);
  assert.equal(hallVisibleTo('korund'), false);
  assert.equal(hallVisibleTo('korund', true), true);
  assert.equal(hallVisibleTo('kindle', false), true);
  assert.equal(globalChatClosedFor('korund', 'green'), 'nation_closed');
  assert.equal(globalChatClosedFor('korund', 'green', { radioListen: true }), null);
});

async function seed(t, backend, { radio = true } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_DIPLOMATIC_HALL_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_GLOBAL_CHAT_ENABLED', 'true');
  if (radio) r.setFixtureEnv(FLAG, 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  const now = Math.floor(r.now / 1000);
  await r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES ('w-foreign','r-foreign','aurelle:kindle','kindle','aurelle','','AI',?,?,NULL,NULL)").bind(now, now + 48 * H).run();
  await r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES ('w-home','r-home','kindle:korund','kindle','korund','','AI',?,?,NULL,NULL)").bind(now, now + 48 * H).run();
  return { r, now };
}

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1598 flag off: Korund reads stay byte-identical and do not read korund_radio_listens (${backend})`, async (t) => {
    const { r } = await seed(t, backend, { radio: false });
    const first = await r.call('citizen', 'alice');
    assert.equal(first.status, 200);
    assert.equal(first.data.korundPlan.hiddenRadio, undefined);
    assert.deepEqual(warIds(first.data), ['w-home']);
    const prepare = r.db.prepare.bind(r.db); const seen = [];
    r.db.prepare = (sql) => { seen.push(String(sql)); return prepare(sql); };
    const refused = await tune(r);
    assert.equal(refused.status, 404);
    const second = await r.call('citizen', 'alice');
    const world = await r.call('world', 'alice');
    const news = await r.call('news', 'alice');
    const hall = await r.call('diplomatic-hall', 'alice');
    const chat = await r.call('global-chat', 'alice');
    r.db.prepare = prepare;
    assert.equal(second.status, 200);
    assert.equal(JSON.stringify(second.data.korundPlan), JSON.stringify(first.data.korundPlan));
    assert.deepEqual(warIds(second.data), ['w-home']);
    assert.deepEqual(warIds(world.data), ['w-home']);
    assert.deepEqual((news.data.items ?? []).filter((i) => i.id.startsWith('war:')).map((i) => i.id).sort().filter((id) => id.includes('w-foreign')), []);
    assert.equal(hall.status, 403);
    assert.equal(chat.status, 403);
    assert.ok(!seen.some((sql) => /korund_radio_listens/.test(sql)), 'flag off never reads or writes korund_radio_listens');
    assert.equal((await r.db.prepare('SELECT COUNT(*) AS n FROM korund_radio_listens').first()).n, 0);
  });

  test(`#1598 tune reveals foreign headlines and the global channel, at Suspicion risk, POST stays closed (${backend})`, async (t) => {
    const { r, now } = await seed(t, backend);
    const before = await r.call('citizen', 'alice');
    assert.equal(before.data.korundPlan.hiddenRadio.tuned, false);
    assert.deepEqual(warIds(before.data), ['w-home']);
    const requestId = randomUUID();
    const first = await tune(r, 'alice', requestId);
    assert.equal(first.status, 200, JSON.stringify(first.data));
    const replay = await tune(r, 'alice', requestId);
    assert.equal(replay.status, 200);
    assert.equal(replay.data.replayed, true);
    const citizen = await r.call('citizen', 'alice');
    const world = await r.call('world', 'alice');
    const news = await r.call('news', 'alice');
    assert.equal(citizen.data.korundPlan.hiddenRadio.tuned, true);
    assert.ok(citizen.data.korundPlan.hiddenRadio.suspicion?.line.includes('Low'), 'one listen is Suspicion 2, Low band');
    assert.deepEqual(warIds(citizen.data), ['w-foreign', 'w-home']);
    assert.deepEqual(warIds(world.data), ['w-foreign', 'w-home']);
    assert.ok((news.data.items ?? []).some((i) => i.id === 'war:w-foreign:declared'), 'tuned Korund news includes the omitted foreign headline');
    const hall = await r.call('diplomatic-hall', 'alice');
    assert.equal(hall.status, 200);
    assert.equal(hall.data.compose, false);
    const hallPost = await r.call('diplomatic-hall', 'alice', { action: 'post', id: randomUUID(), text: 'hello from the radio' });
    assert.equal(hallPost.status, 403);
    assert.equal(hallPost.data.reason, 'nation_closed');
    const chat = await r.call('global-chat', 'alice');
    assert.equal(chat.status, 200);
    const chatPost = await r.call('global-chat', 'alice', { action: 'post', id: randomUUID(), text: 'hello from the radio' });
    assert.equal(chatPost.status, 403);
    assert.equal(chatPost.data.reason, 'nation_closed');
    await tune(r);
    await tune(r);
    const capped = await r.call('citizen', 'alice');
    assert.ok(capped.data.korundPlan.hiddenRadio.suspicion?.line.includes('Low'), 'shared cap of 4 keeps the Low band');
    const { deriveDuties, readUndergroundView } = await r.importModule('lib/korund-underground.ts');
    assert.deepEqual(deriveDuties([]), []);
    const view = await readUndergroundView(r.db, 'alice', 'stonehearth', 0, now);
    assert.equal(view.duty, null, 'listens never start Correction Duty');
    const notables = await r.importModule('lib/national-news.ts');
    const publicEdition = await notables.readNationalNews(r.db, 'korund', r.now, { war: true });
    assert.ok(!(publicEdition.items ?? []).some((i) => i.id.includes('w-foreign')), 'notables / public context keep the fog');
  });

  test(`#1598 the daily cap is shared and resets at the next real UTC day (${backend})`, async (t) => {
    const { r, now } = await seed(t, backend);
    const { suspicionLevelWithGray } = await r.importModule('lib/underground-rules.ts');
    const day = Math.floor(now / 86400) * 86400;
    assert.equal(suspicionLevelWithGray([], [day + 10, day + 20, day + 30], day + 40), 4);
    assert.equal(suspicionLevelWithGray([], [day + 10, day + 86400 + 10], day + 86400 + 20), 3);
    for (const [id, at] of [['a', day + 10], ['b', day + 20], ['c', day + 30]]) {
      await r.db.prepare('INSERT INTO korund_radio_listens (request_id, clerk_user_id, listened_at) VALUES (?,?,?)').bind(id, 'alice', at).run();
    }
    const sameDay = await r.call('citizen', 'alice');
    const low = sameDay.data.korundPlan.hiddenRadio.suspicion?.line;
    r.setNow((day + 86400 + 60) * 1000);
    const next = await tune(r);
    assert.equal(next.status, 200);
    const after = await r.call('citizen', 'alice');
    assert.equal(after.data.korundPlan.hiddenRadio.tuned, true);
    assert.ok(low && after.data.korundPlan.hiddenRadio.suspicion?.line, 'Suspicion still shows after the UTC-day rollover');
  });
}

test('mutants die: reveal gate, shared cap, duty exclusion, flag-off identity (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/war.ts', find: ' && !options.revealForeign', replace: '', pattern: 'tune reveals foreign headlines' },
    { file: 'lib/global-chat.ts', find: 'options.radioListen ? null : ', replace: '', pattern: 'tune reveals foreign headlines' },
    { file: 'lib/diplomatic-hall.ts', find: ' || (nationId === \'korund\' && radioTuned === true)', replace: '', pattern: 'hallVisibleTo is client-safe' },
    { file: 'lib/korund-underground.ts', find: '[...trades, ...listens]', replace: 'trades', pattern: 'tune reveals foreign headlines' },
    { file: 'lib/korund-hidden-radio.ts', find: 'nationId === \'korund\' && hiddenRadioEnabled(env) && await radioTunedToday(db, userId, now)', replace: 'nationId === \'korund\' && await radioTunedToday(db, userId, now)', pattern: 'flag off: Korund reads stay byte-identical' },
    { file: 'lib/korund-hidden-radio.ts', find: 'hiddenRadioEnabled(env) && await radioTunedToday(db, userId, now)', replace: 'hiddenRadioEnabled(env)', pattern: 'tune reveals foreign headlines' },
    { file: 'lib/underground-rules.ts', find: 'cfg.graySuspicionDailyCap - used', replace: 'cfg.graySuspicionDailyCap', pattern: 'the daily cap is shared' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/hidden-radio-1598.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
