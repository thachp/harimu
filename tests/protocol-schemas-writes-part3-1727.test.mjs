/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 3: town hall, debate and polling. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['town-hall', 'debate', 'polling'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));
const errorEnvelope = read('error-envelope');
const flags = { 'town-hall': 'HARIMU_TOWN_HALLS_ENABLED', debate: 'HARIMU_DEBATE_ENABLED', polling: 'HARIMU_KINDLE_POLLING_ENABLED' };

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
  if (Array.isArray(v) && s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live town-hall, debate and polling writes match the schemas`, async t => {
  const r = await localRuntime({ backend, accountElection: true }); t.after(() => r.close());
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(route, user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route} ${body.action}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  const without = body => Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'requestId'));

  // Flag off: town hall and debate answer outside the error envelope; polling answers with one.
  for (const route of ['town-hall', 'debate']) {
    const off = await r.call(route, 'alice', { action: 'ask', requestId: randomUUID(), text: 'How will you fund public housing?' });
    assert.equal(off.status, 404); assert.deepEqual(off.data, { enabled: false });
  }
  const pollOff = await r.call('polling', 'alice', { action: 'decline' });
  assert.equal(pollOff.status, 404); ok(errorEnvelope, pollOff.data, 'polling flag off');

  r.setNow(((Math.floor(r.now / 86400000) + 1) * 86400 + 3600) * 1000);
  const now = Math.floor(r.now / 1000);
  for (const f of Object.values(flags)) r.setFixtureEnv(f, 'true');
  for (const f of ['HARIMU_TOWN_HALL_OPEN_AT', 'HARIMU_DEBATE_OPEN_AT']) r.setFixtureEnv(f, String(now - 60));
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');

  const samples = {};
  for (const [route, hallOf, hallId] of [['town-hall', d => d.halls[0], 'kindle-presidential-poc-1-town-hall-ines-varro'], ['debate', d => d.debate, 'kindle-presidential-poc-1-debate']]) {
    const ask = { action: 'ask', ...(route === 'town-hall' ? { candidateId: 'ines-varro' } : {}), requestId: randomUUID(), text: 'How will you fund public housing?' };
    const asked = await post(route, 'alice', ask);
    assert.equal(asked.alreadyRecorded, false);
    const q = hallOf(asked).questions[0];
    assert.equal(q.mine, true);
    assert.equal((await post(route, 'alice', without(ask), ask.requestId)).alreadyRecorded, true, `${route} replay via Idempotency-Key`);
    const vote = { action: 'vote', questionId: q.id, requestId: randomUUID() };
    const voted = await post(route, 'bob', vote);
    assert.equal(hallOf(voted).questions[0].votes, 1);
    assert.equal((await post(route, 'bob', vote)).alreadyRecorded, true);
    const second = await post(route, 'bob', { ...without(ask), text: 'What will you do about the treasury budget?' }, randomUUID());
    assert.equal(second.alreadyRecorded, false, `${route} ask via Idempotency-Key`);
    if (route === 'town-hall') await r.db.prepare('INSERT INTO town_hall_answers (question_id,hall_id,answer_text,answered_at) VALUES (?,?,?,?)').bind(q.id, hallId, 'We will publish the budget.', now).run();
    else await r.db.prepare('INSERT INTO debate_answers (question_id,candidate_id,answer_text,answered_at) VALUES (?,?,?,?)').bind(q.id, 'ines-varro', 'The treasury is healthy. Income tax is 3%.', now).run();
    samples[route] = { request: ask };
  }

  const slate = [{ id: 'ines-varro', name: 'Ines Varro' }, { id: 'tobin-achterberg', name: 'Tobin Achterberg' }, { id: 'mara-quell', name: 'Mara Quell' }];
  await r.db.prepare("INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at) VALUES ('kindle-presidential-poc-1','kindle',?,?,?)").bind(JSON.stringify(slate), now - 60, now - 60 + 259200).run();
  const answer = { action: 'answer', candidateId: 'mara-quell', requestId: 'poll-request-1' };
  const answered = await post('polling', 'alice', answer);
  assert.equal(answered.polling.myAnswer, 'mara-quell');
  await post('polling', 'alice', answer); // replay
  assert.equal((await post('polling', 'alice', { action: 'answer', candidateId: 'ines-varro' }, randomUUID())).polling.myAnswer, 'ines-varro');
  assert.equal((await post('polling', 'alice', answer)).polling.myAnswer, 'ines-varro', 'an old replay does not reapply its answer');
  assert.equal((await post('polling', 'alice', { action: 'decline' })).polling.myAnswer, null);

  // After closing, replays return the closed halls, the town-hall answer and the debate transcript.
  r.setNow(r.now + 86400 * 1000);
  await r.db.prepare("INSERT INTO kindle_poll_snapshots (election_id,poll_day,n,margin_tenths,shares_json,published_at) VALUES ('kindle-presidential-poc-1',?,?,350,?,?)")
    .bind(Math.floor(now / 86400) + 1, 10, JSON.stringify([{ candidateId: 'ines-varro', share: 40 }, { candidateId: 'mara-quell', share: 60 }]), now + 86400).run();
  const town = await post('town-hall', 'alice', samples['town-hall'].request);
  assert.equal(town.halls[0].stage, 'closed');
  assert.equal(town.halls[0].questions.find(q => q.mine).answerStatus, 'answered');
  const debate = await post('debate', 'alice', samples.debate.request);
  assert.equal(debate.debate.stage, 'closed');
  assert.ok(debate.debate.transcript.length > 0);
  const published = await post('polling', 'alice', { action: 'decline' });
  assert.equal(published.polling.poll.shares.length, 2);

  const H = schemas['town-hall'], D = schemas.debate, P = schemas.polling;
  const bad = (s, v, label) => assert.ok(problems(s, v).length > 0, `${label} passed validation`);
  bad(H.request, { ...samples['town-hall'].request, candidateId: 'nobody' }, 'town-hall unknown candidate');
  bad(H.request, { action: 'vote', questionId: 'x'.repeat(65) }, 'town-hall long questionId');
  bad(D.request, { action: 'ask', text: 'short' }, 'debate short question');
  bad(D.request, { action: 'vote' }, 'debate vote without questionId');
  bad(P.request, { action: 'answer' }, 'polling answer without candidate');
  bad(P.request, { ...answer, requestId: 'short' }, 'polling short requestId');
  bad(H.response, { ...town, extra: 1 }, 'town-hall extra key');
  bad(H.response, { ...town, halls: 'none' }, 'town-hall halls not an array');
  bad(D.response, { ...debate, debate: { ...debate.debate, stage: 'paused' } }, 'debate unknown stage');
  bad(P.response, { ...published, eligible: true }, 'polling GET-only eligible');
  bad(P.response, { polling: { ...published.polling, myAnswer: 3 } }, 'polling numeric answer');
});
