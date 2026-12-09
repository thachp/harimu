/** #1577 (docs §12.10 "Newcomer farming", §20 "Economy guards"): HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED (GRAY 112; dense index assigned at squash, pinned by
 *  indexOf only). A buyer whose citizens.created_at is under 48 h old may spend at most 200.00 SPK (20000 minor) per rolling 24 h on fixed-lot listing buys.
 *  The cap is one extra AND on the guarded fillListingSql INSERT; over it the buy is 409 newcomer_daily_cap and writes nothing. Flag off: unchanged. SQLite + PGlite. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { FLAG_PACKS, grayPackOf } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED', HOUR = 3600_000, LOT = 8000; // one lot: 8 food x 10.00 SPK = 80.00 SPK

test('#1577 flag: GRAY pack only (indexOf, no length pin here), preview "true", production "false"', () => {
  const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
  const preview = strip(readFileSync('wrangler.jsonc', 'utf8')), prod = strip(readFileSync('wrangler.prod.jsonc', 'utf8'));
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 110);
  assert.equal(preview.vars[FLAG], undefined); assert.equal(prod.vars[FLAG], undefined);
  assert.equal(grayPackOf(preview.vars)[FLAG], 'true'); assert.equal(grayPackOf(prod.vars)[FLAG], 'false');
  const src = readFileSync('lib/newcomer-transfer-cap.ts', 'utf8');
  assert.match(src, /youngSeconds: 48 \* 3600, windowSeconds: 24 \* 3600, capMinor: 20000/);
  assert.match(src, /proposal: true/);
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  async function setup(t, { flag = 'true', buyerAgeHours = 0 } = {}) {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv(FLAG, flag);
    await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
    await r.db.batch([
      ...[1, 2, 3].map(() => r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'buy','food',10,-1,1)").bind(randomUUID(), 'alice')),
      r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,3,1)").bind(randomUUID(), 'alice'),
      r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,90000,1)").bind(randomUUID(), 'bob'),
    ]);
    if (buyerAgeHours) await r.db.prepare('UPDATE citizens SET created_at=? WHERE clerk_user_id=?').bind(new Date(r.now - buyerAgeHours * HOUR).toISOString(), 'bob').run();
    const list = async () => { const res = await r.call('citizen', 'alice', { action: 'create-listing', requestId: randomUUID(), item: 'food', quantity: 8, unitMinor: 1000 });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      return res.data.playerMarket.listings.filter(l => l.mine && l.status === 'open').map(l => l.id); };
    const lots = async n => { let ids = []; for (let i = 0; i < n; i++) ids = await list(); return ids; };
    const buy = (listingId, requestId = randomUUID()) => r.call('citizen', 'bob', { action: 'buy-listing', requestId, listingId });
    const fills = async () => Number((await r.db.prepare("SELECT COUNT(*) AS n FROM player_fills WHERE buyer_id='bob'").first()).n);
    const wallet = async () => Number((await r.db.prepare("SELECT balance FROM citizen_wallet_balances WHERE clerk_user_id='bob'").first()).balance);
    return { r, lots, buy, fills, wallet };
  }

  test(`${backend}: a new buyer spends up to 200.00 SPK a day; the third 80.00 SPK lot is 409 newcomer_daily_cap and writes nothing`, async t => {
    const { r, lots, buy, fills, wallet } = await setup(t);
    const [a, b, c] = await lots(3);
    const first = randomUUID();
    assert.equal((await buy(a, first)).status, 200);
    const second = await buy(b);
    assert.equal(second.status, 200);
    assert.deepEqual(second.data.playerMarket.newcomerCap, { remainingMinor: 20000 - 2 * LOT });
    const before = await wallet();
    const third = await buy(c);
    assert.equal(third.status, 409);
    assert.equal(third.data.reason, 'newcomer_daily_cap');
    assert.match(third.data.error, /200\.00 SPK a day/);
    assert.equal(await fills(), 2); assert.equal(await wallet(), before);
    assert.equal((await buy(a, first)).status, 200, 'a replay of a landed buy still returns 200');
    const gone = await buy(randomUUID());
    assert.equal(gone.status, 409); assert.equal(gone.data.reason, undefined, 'other failures keep the generic refusal');
    r.setNow(r.now + 24 * HOUR - 1000);
    assert.equal((await buy(c)).status, 409, 'still inside the rolling 24 h');
    r.setNow(r.now + 1000);
    assert.equal((await buy(c)).status, 200, 'the first fills roll out of the window (bob is 24 h old, still young)');
    assert.equal(await fills(), 3);
  });

  test(`${backend}: an account 48 h old is exempt; the seller's age never matters`, async t => {
    const { r, lots, buy, fills } = await setup(t, { buyerAgeHours: 48 });
    const ids = await lots(3);
    for (const id of ids) assert.equal((await buy(id)).status, 200);
    assert.equal(await fills(), 3);
    assert.equal((await r.call('citizen', 'bob')).data.playerMarket.newcomerCap, undefined);
  });

  test(`${backend}: parallel buys cannot pass the cap`, async t => {
    const { lots, buy, fills } = await setup(t);
    const [a, b, c] = await lots(3);
    assert.equal((await buy(a)).status, 200);
    const results = await Promise.all([buy(b), buy(c)]);
    assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
    assert.equal(results.find(x => x.status === 409).data.reason, 'newcomer_daily_cap');
    assert.equal(await fills(), 2);
  });

  test(`${backend}: flag off: no cap, no newcomerCap key and no cap SQL`, async t => {
    const { r, lots, buy, fills } = await setup(t, { flag: 'false' });
    const ids = await lots(3);
    const seen = [], prepare = r.db.prepare.bind(r.db);
    t.mock.method(r.db, 'prepare', sql => { seen.push(sql); return prepare(sql); });
    for (const id of ids) { const res = await buy(id); assert.equal(res.status, 200); assert.deepEqual(Object.keys(res.data.playerMarket), ['available', 'listings']); }
    assert.equal(await fills(), 3);
    assert.ok(seen.some(sql => sql.includes('INSERT INTO player_fills')), 'the spy sees the fill');
    assert.equal(seen.some(sql => /f\.filled_at >|b\.created_at <=|c\.created_at AS created_at/.test(sql)), false);
  });
}
