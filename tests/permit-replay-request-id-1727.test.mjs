/** #1727 F1: replaying a residence permit request returns the same permit.requestId. SQLite + Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

for (const backend of ['sqlite', 'postgres']) test(`${backend}: permit replay returns the same requestId`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_HOME_CITY_MOVE_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_INTERNAL_PERMIT_ENABLED', 'true');
  await r.call('citizen', 'alice');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();

  const requestId = randomUUID();
  const body = { action: 'request-permit', cityId: 'strova-mines', requestId };
  const first = await r.call('city-home', 'alice', body);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.replayed, false);
  assert.equal(first.data.permit.requestId, requestId);

  const replay = await r.call('city-home', 'alice', body);
  assert.equal(replay.status, 200, JSON.stringify(replay.data));
  assert.deepEqual(replay.data, { ok: true, permit: first.data.permit, replayed: true });
  assert.equal(replay.data.permit.requestId, first.data.permit.requestId);

  r.setNow(r.now + 61000);
  const granted = await r.call('city-home', 'alice', body);
  assert.equal(granted.status, 200, JSON.stringify(granted.data));
  assert.equal(granted.data.replayed, true);
  assert.equal(granted.data.permit.status, 'granted');
  assert.equal(granted.data.permit.requestId, requestId);
});
