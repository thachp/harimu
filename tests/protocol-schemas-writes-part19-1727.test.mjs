/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 19: POST /api/citizen nation-work group and POST /api/citizen/heartbeat. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-nation-work-request');
const response = read('citizen-post-nation-work-response');
const beatRequest = read('citizen-heartbeat-post-request');
const beatResponse = read('citizen-heartbeat-post-response');
const errorEnvelope = read('error-envelope');

function problems(s, v, path = '$') {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  const isObject = v !== null && typeof v === 'object' && !Array.isArray(v);
  const typeOk = t => t === 'object' ? isObject : t === 'array' ? Array.isArray(v) : t === 'null' ? v === null
    : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t;
  if (s.anyOf && !s.anyOf.some(sub => !problems(sub, v, path).length)) fail('anyOf');
  if (s.oneOf && s.oneOf.filter(sub => !problems(sub, v, path).length).length !== 1) fail('oneOf');
  if ('const' in s && v !== s.const) fail('const');
  if (s.enum && !s.enum.includes(v)) fail('enum');
  if (s.type !== undefined && ![].concat(s.type).some(typeOk)) fail('type');
  if (typeof v === 'number' && ((s.minimum !== undefined && v < s.minimum) || (s.maximum !== undefined && v > s.maximum))) fail('range');
  if (typeof v === 'string') {
    if (s.pattern && !new RegExp(s.pattern).test(v)) fail('pattern');
    if ((s.minLength !== undefined && v.length < s.minLength) || (s.maxLength !== undefined && v.length > s.maxLength)) fail('length');
  }
  if (isObject) {
    for (const k of s.required ?? []) if (!(k in v)) errors.push(`${path}.${k} required`);
    for (const k of Object.keys(v)) {
      if (s.properties && Object.hasOwn(s.properties, k)) errors.push(...problems(s.properties[k], v[k], `${path}.${k}`));
      else if (s.additionalProperties === false) errors.push(`${path}.${k} unexpected`);
    }
  }
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) fail('item count');
    if (s.uniqueItems && new Set(v.map(item => JSON.stringify(item))).size !== v.length) fail('unique items');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);
for (const backend of ['sqlite', 'postgres']) test(`${backend}: live nation work and heartbeat writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  await r.call('world', null);
  const { nationOpenings } = await r.importModule('lib/nation-openings.ts');
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    return res.data;
  };
  const unavailable = async (user, body, label) => {
    const res = await r.call('citizen', user, body);
    assert.equal(res.status, 404, `${label}: ${JSON.stringify(res.data).slice(0, 500)}`);
    assert.equal(typeof res.data.error, 'string');
    assert.ok(problems(response, res.data).length > 0, `${label} error passed as a success response`);
    return res.data;
  };
  const bindings = { HARIMU_QA_TEST_CITIZENS: 'true', NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW: 'true', HARIMU_QA_TEST_CITIZEN_IDS: 'alice,bob' };
  for (const [k, v] of Object.entries(bindings)) r.setFixtureEnv(k, v);
  for (const n of nationOpenings) if (n.openingFlag) r.setFixtureEnv(n.openingFlag, 'true');
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'false');
  r.setFixtureEnv('HARIMU_NATION_WORK_ENABLED', 'false');
  const setNation = (user, nation) => r.db.prepare('UPDATE citizens SET nation_id=? WHERE clerk_user_id=?').bind(nation, user).run();

  const startBody = { action: 'nation-start-work', jobId: 'confluence-cooperative-harvest', requestId: randomUUID() };
  ok(errorEnvelope, await unavailable('bob', startBody, 'work flag off'), 'work flag off envelope');
  r.setFixtureEnv('HARIMU_NATION_WORK_ENABLED', 'true');

  let covered = 0;
  for (const nation of nationOpenings) {
    const user = nation.jobs?.length ? 'bob' : 'alice';
    await setNation(user, nation.id);
    if (!nation.jobs?.length) {
      for (const body of [
        { action: 'nation-start-work', jobId: `${nation.id}-work`, requestId: randomUUID() },
        { action: 'nation-claim-work', shiftId: randomUUID() }]) {
        assert.equal((await unavailable(user, body, nation.id)).reason, 'unavailable', nation.id);
      }
      continue;
    }
    for (const job of nation.jobs) {
      r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'false');
      await r.db.prepare('UPDATE citizens SET capacity=24 WHERE clerk_user_id=?').bind(user).run();
      const id = randomUUID();
      const started = await post(user, { action: 'nation-start-work', jobId: job.id, requestId: id.toUpperCase() });
      assert.equal(started.replayed, undefined);
      assert.equal(started.shiftDay, undefined);
      assert.equal(started.nationWorkPlan.nationId, nation.id);
      assert.deepEqual(started.nationWorkPlan.currency, nation.currency);
      assert.deepEqual(started.nationWorkPlan.shifts.filter(s => s.id === id).map(s => [s.jobId, s.claimedAt, s.wageMinor]), [[job.id, null, null]]);
      assert.deepEqual(await post(user, { action: 'nation-start-work', jobId: job.id }, id), { ...started, replayed: true });

      const claim = { action: 'nation-claim-work', shiftId: id.toUpperCase() };
      const early = await r.call('citizen', user, claim);
      assert.equal(early.status, 409);
      assert.equal(early.data.reason, 'underway');
      assert.ok(problems(response, early.data).length > 0);
      await unavailable('alice', claim, 'another citizen claim');

      r.setNow(r.now + Math.ceil(job.hours * 3600) * 1000);
      r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'true');
      const claimed = await post(user, claim);
      assert.equal(claimed.replayed, undefined);
      assert.equal(typeof claimed.shiftDay.started, 'number');
      assert.equal(claimed.nationWorkPlan.walletMinor, started.nationWorkPlan.walletMinor + job.wageMinor);
      assert.deepEqual(await post(user, claim, randomUUID()), { ...claimed, replayed: true });
      covered++;
    }
  }
  assert.ok(covered > 0, 'at least one nation serves generic work');

  // Future nations use the same library functions; exercise it with test-only openings and different currencies.
  const work = await r.importModule('lib/nation-work.ts');
  for (const nation of nationOpenings.filter(n => !n.jobs?.length && n.openingFlag)) {
    const user = `future-${nation.id}`;
    const at = new Date(r.now).toISOString();
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,NULL,18,0,'Good standing',?,?)").bind(user, nation.id, at, at).run();
    const job = { id: `${nation.id}-test-work`, name: 'Test work', capacityCost: 2, hours: 1.5, wageMinor: 500, output: 'Test output' };
    const options = { enabled: true, bindings: { ...bindings, [nation.openingFlag]: 'true', HARIMU_QA_TEST_CITIZEN_IDS: user },
      openings: [{ id: nation.id, openingFlag: nation.openingFlag, currency: { code: 'TST', name: 'Test currency' }, wage: { fundMinor: 2000 }, jobs: [job] }] };
    const id = randomUUID();
    for (const [body, advance] of [[{ action: 'nation-start-work', jobId: job.id, requestId: id }, false], [{ action: 'nation-claim-work', shiftId: id }, true]]) {
      if (advance) r.setNow(r.now + 5400 * 1000);
      ok(request, body, `${nation.id} ${body.action}`);
      const result = await work.executeNationWork(r.db, user, body, Math.floor(r.now / 1000), options);
      assert.equal(result.status, 200, `${nation.id}: ${JSON.stringify(result)}`);
      const plan = await work.readNationWork(r.db, user, options);
      ok(response, { ...result, ok: true, nationWorkPlan: plan, shifts: [], capacity: 16 }, `${nation.id} library result`);
    }
  }

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  const off = await r.call('citizen', 'bob', { action: 'nation-start-work', jobId: startBody.jobId }, 'https://fixture.invalid', '', { 'Idempotency-Key': randomUUID() });
  assert.equal(off.status, 400);
  ok(errorEnvelope, off.data, 'header flag off');

  const beat = async (user, body = {}) => {
    ok(beatRequest, body, 'heartbeat request');
    const res = await r.call('citizen/heartbeat', user, body);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    ok(beatResponse, res.data, 'heartbeat response');
    return res.data;
  };
  const day = 86400000;
  const away = async (user, days) => {
    const since = new Date(r.now - days * day).toISOString();
    await r.db.prepare('UPDATE citizens SET last_active_at=? WHERE clerk_user_id=?').bind(since, user).run();
    return since;
  };
  r.setDormancy(false);
  const disabled = await r.call('citizen/heartbeat', 'alice', {});
  assert.equal(disabled.status, 404);
  ok(errorEnvelope, disabled.data, 'heartbeat flag off');
  r.setDormancy(true);
  const anon = await r.call('citizen/heartbeat', null, {});
  assert.equal(anon.status, 401);
  ok(errorEnvelope, anon.data, 'heartbeat anonymous');
  const foreign = await r.call('citizen/heartbeat', 'alice', {}, 'https://other.invalid');
  assert.equal(foreign.status, 403);
  ok(errorEnvelope, foreign.data, 'heartbeat foreign origin');

  assert.deepEqual(await beat('not-enrolled'), { bumped: false, welcomeBack: null });
  assert.deepEqual(await beat('alice'), { bumped: true, welcomeBack: null });
  assert.deepEqual(await beat('alice'), { bumped: false, welcomeBack: null });
  r.setNow(r.now + 3600 * 1000);
  assert.deepEqual(await beat('alice', null), { bumped: true, welcomeBack: null });

  await setNation('alice', 'kindle');
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('recent','kindle',NULL,18,0,'Good standing',?,?)").bind(new Date(r.now).toISOString(), new Date(r.now).toISOString()).run();
  let since = await away('alice', 8);
  assert.deepEqual(await beat('alice'), { bumped: true, welcomeBack: { status: 'away', since } });
  r.setCatchUp(true);
  await away('alice', 8);
  const caught = await beat('alice', { welcomeBack: true });
  assert.ok(caught.welcomeBack.catchUp.length > 0);

  r.setCatchUp(false);
  await setNation('alice', 'korund');
  for (const [days, status] of [[31, 'dormant'], [181, 'archived']]) {
    since = await away('alice', days);
    assert.deepEqual((await beat('alice')).welcomeBack, { status, since });
  }

  const badRequest = [
    {}, { action: 'nation-start-work', requestId: randomUUID() }, { ...startBody, jobId: 'Bad Job' },
    { ...startBody, jobId: 'a'.repeat(65) }, { ...startBody, extra: true },
    { action: 'nation-claim-work' }, { action: 'nation-claim-work', shiftId: 'bad' }, { action: 'korund-start-work', requestId: randomUUID() }];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  assert.ok(problems(beatRequest, 'text').length > 0);
  assert.ok(problems(response, { error: 'Invalid request.' }).length > 0);
  assert.ok(problems(beatResponse, { bumped: true }).length > 0);
  assert.ok(problems(beatResponse, { bumped: true, welcomeBack: { status: 'active', since } }).length > 0);
});
