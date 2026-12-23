/** #1727 §8.3 item 3: `Idempotency-Key` fallback on the remaining requestId / message-id write routes, behind HARIMU_PROTOCOL_HEADER_ENABLED (GRAY 133).
 *  Flag off: the header is ignored. Flag on: header fills an absent body id; body id wins when both match; mismatch or malformed header is 400.
 *  SQLite and HARIMU_TEST_STORAGE=postgres (PGlite). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_PROTOCOL_HEADER_ENABLED';
const remaining = [
  'app/api/global-chat/route.ts', 'app/api/party-chat/route.ts', 'app/api/congregation-chat/route.ts', 'app/api/embassy-chat/route.ts', 'app/api/dm-chat/route.ts',
  'app/api/square/route.ts', 'app/api/diplomatic-hall/route.ts', 'app/api/citizen/civic-rank/route.ts', 'app/api/reports/route.ts',
  'app/api/army/route.ts', 'app/api/army/drill/route.ts', 'app/api/army/quartermaster/route.ts',
  'app/api/citizen/route.ts', 'app/api/city/route.ts', 'app/api/city/home/route.ts', 'app/api/congregations/route.ts', 'app/api/congregations/donations/route.ts',
  'app/api/debate/route.ts', 'app/api/faith/route.ts', 'app/api/faith/holy-sites/route.ts', 'app/api/market/orders/route.ts', 'app/api/party-donations/route.ts',
  'app/api/polling/route.ts', 'app/api/primaries/route.ts', 'app/api/relocation/claim/route.ts', 'app/api/tessera/rewards/route.ts', 'app/api/town-hall/route.ts',
  'app/api/travel/route.ts', 'app/api/world/found-city/route.ts', 'app/api/world/registry/route.ts', 'app/api/assembly/route.ts', 'app/api/aurelle/charters/route.ts',
  'app/api/aurelle/rising/route.ts', 'app/api/canvassing/route.ts', 'app/api/news/route.ts', 'app/api/notables/route.ts', 'app/api/war/route.ts', 'app/api/aurelle-succession/route.ts',
];
const already = ['app/api/petitions/route.ts', 'app/api/election/route.ts', 'app/api/addresses/route.ts', 'app/api/city-chat/route.ts'];
const norm = x => JSON.parse(JSON.stringify(x).replace(/Citizen-[0-9a-f]{16}/g, 'Citizen-#'));

test('#1727 remaining: GRAY 133 stays at dense index 132; remaining write routes import the helper; #1782 routes stay wired', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 132);
  for (const file of [...remaining, ...already]) assert.match(readFileSync(file, 'utf8'), /applyIdempotencyKey/, file);
});

async function family(t, name, backend) {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  if (name === 'global-chat') r.setFixtureEnv('HARIMU_GLOBAL_CHAT_ENABLED', 'true');
  if (name === 'reports') { r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true'); }
  if (name === 'army') { r.setFixtureEnv('HARIMU_ARMIES_ENABLED', 'true'); r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true'); }
  const field = name === 'global-chat' ? 'id' : 'requestId';
  let targetId;
  if (name === 'reports') {
    targetId = randomUUID();
    assert.equal((await r.call('square', 'bob', { action: 'post', id: targetId, text: 'hello square', expectedNationId: 'kindle' })).status, 200);
  }
  const command = id => {
    const base = name === 'global-chat' ? { action: 'post', text: 'hello global' }
      : name === 'reports' ? { targetKind: 'citizen-message', targetId, reasonId: 'spam-other' }
      : { action: 'join', unitId: 'kindle-home-guard' };
    return id === undefined ? base : { ...base, [field]: id };
  };
  const stored = async id => name === 'global-chat' ? (await r.db.prepare('SELECT id FROM global_chat_messages WHERE id=?').bind(id).all()).results
    : name === 'reports' ? (await r.db.prepare('SELECT request_id FROM moderation_reports WHERE request_id=?').bind(id).all()).results
    : (await r.db.prepare('SELECT request_id FROM army_requests WHERE request_id=?').bind(id).all()).results;
  const post = (body, key) => r.call(name, 'alice', body, 'https://fixture.invalid', '', key === undefined ? {} : { 'Idempotency-Key': key });
  return { r, name, field, command, stored, post };
}

for (const backend of ['sqlite', 'postgres']) {
  for (const name of ['global-chat', 'reports', 'army']) {
    test(`#1727 remaining ${backend} ${name}: GRAY 133 off ignores Idempotency-Key (valid, malformed or disagreeing)`, async t => {
      for (const flag of [undefined, 'false']) {
        const f = await family(t, name, backend); if (flag !== undefined) f.r.setFixtureEnv(FLAG, flag);
        const id = randomUUID();
        const withKey = await f.post(f.command(id), randomUUID());
        const g = await family(t, name, backend); if (flag !== undefined) g.r.setFixtureEnv(FLAG, flag);
        assert.deepEqual(norm(withKey), norm(await g.post(g.command(id))), String(flag));
        const h = await family(t, name, backend); if (flag !== undefined) h.r.setFixtureEnv(FLAG, flag);
        assert.equal((await h.post(h.command(id), 'garbage')).status, withKey.status, `${flag} malformed`);
        const i = await family(t, name, backend); if (flag !== undefined) i.r.setFixtureEnv(FLAG, flag);
        assert.equal((await i.post(i.command(undefined), randomUUID())).status, 400, 'header-only without the flag is still the missing-id 400');
      }
    });

    test(`#1727 remaining ${backend} ${name}: GRAY 133 on accepts the header as the id, keeps body ids, refuses mismatch and malformed headers`, async t => {
      const make = async () => { const f = await family(t, name, backend); f.r.setFixtureEnv(FLAG, 'true'); return f; };
      let f = await make(); const upper = randomUUID().toUpperCase();
      let res = await f.post(f.command(undefined), `  ${upper} `);
      assert.equal(res.status, name === 'reports' ? 201 : 200, JSON.stringify(res.data));
      assert.equal((await f.stored(upper.toLowerCase())).length, 1);
      res = await f.post(f.command(upper.toLowerCase())); assert.equal(res.status, name === 'reports' ? 201 : 200);
      f = await make(); const bodyId = randomUUID().toUpperCase(); res = await f.post(f.command(bodyId)); assert.equal(res.status, name === 'reports' ? 201 : 200, JSON.stringify(res.data));
      f = await make(); const same = randomUUID(); res = await f.post(f.command(same.toUpperCase()), same); assert.equal(res.status, name === 'reports' ? 201 : 200, JSON.stringify(res.data));
      f = await make(); res = await f.post(f.command(randomUUID()), randomUUID());
      assert.equal(res.status, 400); assert.equal(res.data.reason, 'idempotency_key_mismatch');
      f = await make(); res = await f.post(f.command(undefined), 'not-a-uuid');
      assert.equal(res.status, 400); assert.equal(res.data.reason, 'idempotency_key_invalid');
      f = await make(); res = await f.post(f.command(undefined)); assert.equal(res.status, 400); assert.notEqual(res.data.reason, 'idempotency_key_invalid'); assert.notEqual(res.data.reason, 'idempotency_key_mismatch');
      if (name === 'global-chat') {
        f = await make(); res = await f.post({ action: 'delete' }, randomUUID()); assert.equal(res.status, 400); assert.equal(res.data.error, 'Invalid message.');
        const mid = randomUUID(); assert.equal((await f.post(f.command(mid))).status, 200);
        res = await f.post({ action: 'delete', id: mid }, randomUUID()); assert.equal(res.status, 200, JSON.stringify(res.data));
      }
    });
  }
}
