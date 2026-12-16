/** #1727 build (a), from the Godot spike's protocol needs (#1747 item 2): the harimu-docs#42 §7.2 envelope { v, type, topic, seq, at, data },
 *  the `error` message type and the skip-unknown rule, in lib/protocol-envelope.ts, behind HARIMU_PROTOCOL_ENVELOPE_ENABLED
 *  (GRAY 134, dense index 133). Shape per the ARC ruling on #1750: https://github.com/thachp/harimu/pull/1750#issuecomment-7779307722
 *  Nothing sends envelopes yet, so flag off and flag on leave every response unchanged. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { FLAG_PACKS, grayPackOf } from '../lib/flag-pack.mjs';
import { ERROR_MESSAGE_TYPE, KNOWN_MESSAGE_TYPES, PROTOCOL_ENVELOPE_FLAG, PROTOCOL_MAJOR, buildEnvelope, decodeEnvelope, encodeEnvelope, envelopeProblem, errorEnvelope } from '../lib/protocol-envelope.ts';

const FLAG = PROTOCOL_ENVELOPE_FLAG;
const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const known = KNOWN_MESSAGE_TYPES;

test('flags: GRAY 134 at dense index 133, preview "true", production "false", registered in local-runtime', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 133);
  assert.equal(gray.indexOf(FLAG), gray.indexOf('HARIMU_PROTOCOL_HEADER_ENABLED') + 1);
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.equal(grayPackOf(preview.vars)[FLAG], 'true');
  assert.equal(grayPackOf(prod.vars)[FLAG], 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf(FLAG), 133);
  assert.equal(preview.vars[FLAG], undefined, 'packed, not its own binding');
  assert.match(read('tests/helpers/local-runtime.mjs'), /'lib\/protocol-envelope\.ts'/);
});

test('flag off (and on): nothing in worker/ or app/ imports the envelope module, so every response is unchanged', () => {
  const files = [];
  const walk = dir => { for (const name of readdirSync(new URL(dir, root))) { const rel = `${dir}/${name}`; if (statSync(new URL(rel, root)).isDirectory()) walk(rel); else if (/\.(ts|tsx|mjs|js)$/.test(name)) files.push(rel); } };
  walk('worker'); walk('app');
  assert.ok(files.length > 50);
  assert.deepEqual(files.filter(f => read(f).includes('protocol-envelope')), [], 'no runtime wiring yet');
  assert.deepEqual([...read('lib/protocol-envelope.ts').matchAll(/^import /gm)], [], 'pure module: no imports');
});

test('builder and encoder: the §7.2 shape { v, type, topic, seq, at, data }, v defaults to 1, round trip, no per-type version', () => {
  assert.equal(PROTOCOL_MAJOR, 1);
  const presence = buildEnvelope('city.presence', { count: 2 }, { topic: 'city:kindle:ringhall', seq: 1842, at: 1796925300 });
  assert.deepEqual(presence, { v: 1, type: 'city.presence', topic: 'city:kindle:ringhall', seq: 1842, at: 1796925300, data: { count: 2 } });
  assert.equal(encodeEnvelope(presence), '{"v":1,"type":"city.presence","topic":"city:kindle:ringhall","seq":1842,"at":1796925300,"data":{"count":2}}');
  assert.deepEqual(decodeEnvelope(encodeEnvelope(presence), known), { ok: true, message: presence });
  for (const topic of ['world', 'player:me', 'region:kindle:north', 'nation:korund', 'chat:city']) assert.equal(buildEnvelope('world.clock', {}, { topic, seq: 1, at: 1 }).topic, topic);
  const hello = buildEnvelope('hello', { protocol: { min: 1, max: 1 } }, { seq: 1, at: 1 });
  assert.deepEqual(Object.keys(hello), ['v', 'type', 'seq', 'at', 'data'], 'topic is optional: hello carries none');
  assert.equal(encodeEnvelope(hello), '{"v":1,"type":"hello","seq":1,"at":1,"data":{"protocol":{"min":1,"max":1}}}');
  assert.equal('version' in presence, false); assert.equal('payload' in presence, false);
  for (const bad of [{ seq: -1, at: 1 }, { seq: 1.5, at: 1 }, { seq: 1, at: -1 }, { seq: 1, at: 1, v: 0 }, { seq: 0, at: 1 }, { seq: 1, at: 1, topic: 'City Ringhall' }, { seq: 1, at: 1, topic: '' }]) assert.throws(() => buildEnvelope('world.clock', {}, bad), TypeError, JSON.stringify(bad));
  assert.throws(() => buildEnvelope('World Clock', {}, { seq: 1, at: 1 }), TypeError);
});

test('error message type: data { error, reason?, status? }, topic optional, rejects bad data', () => {
  assert.equal(ERROR_MESSAGE_TYPE, 'error');
  const e = errorEnvelope({ error: 'Not found.', reason: 'not_found', status: 404 }, { seq: 3, at: 10, topic: 'player:me' });
  assert.deepEqual(e, { v: 1, type: 'error', topic: 'player:me', seq: 3, at: 10, data: { error: 'Not found.', reason: 'not_found', status: 404 } });
  const plain = errorEnvelope({ error: 'Sign in.' }, { seq: 4, at: 10 });
  assert.deepEqual(plain, { v: 1, type: 'error', seq: 4, at: 10, data: { error: 'Sign in.' } });
  assert.deepEqual(decodeEnvelope(encodeEnvelope(e), known), { ok: true, message: e });
  assert.throws(() => errorEnvelope({ reason: 'x' }, { seq: 1, at: 1 }), TypeError);
  assert.throws(() => errorEnvelope({ error: 'x', status: -1 }, { seq: 1, at: 1 }), TypeError);
  for (const key of ['code', 'retryAfter', 'requestId']) assert.equal(key in e.data, false, `${key} is the HTTP error envelope (§8.1), not this message`);
});

test('skip-unknown: unknown type or v above the supported major is skipped; unknown extra fields ignored; malformed is not a skip', () => {
  const frame = m => JSON.stringify(m);
  assert.deepEqual(decodeEnvelope(frame({ v: 1, type: 'world.future', topic: 'world', seq: 1, at: 5, data: {} }), known), { ok: false, skip: true, reason: 'unknown_type', type: 'world.future', v: 1 });
  assert.deepEqual(decodeEnvelope(frame({ v: 2, type: 'world.clock', topic: 'world', seq: 1, at: 5, data: {} }), known), { ok: false, skip: true, reason: 'newer_major', type: 'world.clock', v: 2 });
  assert.equal(decodeEnvelope(frame({ v: 2, type: 'world.clock', seq: 1, at: 5, data: {} }), known, 2).ok, true, 'a receiver that supports major 2 reads it');
  assert.equal(decodeEnvelope(frame({ v: 1, type: 'constructor', seq: 1, at: 5, data: {} }), known).reason, 'unknown_type', 'prototype names are not known types');
  assert.equal(decodeEnvelope(frame({ v: 1, type: 'world.clock', seq: 1, at: 5, data: {}, extra: true }), known).ok, true, 'unknown extra fields are ignored');
  for (const [text, problem] of [['not json', 'not JSON'], ['[]', 'not an object'], ['null', 'not an object'],
    [frame({ type: 'world.clock', seq: 1, at: 5, data: {} }), 'v must be an integer from 1'],
    [frame({ v: 1, type: 'world.clock', seq: 1, at: 5 }), 'data is missing'],
    [frame({ v: 1, type: 'world.clock', topic: 7, seq: 1, at: 5, data: {} }), 'topic must be a topic name'],
    [frame({ type: 'world.snapshot', version: 1, seq: 1, at: 5, payload: {} }), 'v must be an integer from 1']]) {
    assert.deepEqual(decodeEnvelope(text, known), { ok: false, skip: false, reason: 'malformed', problem }, text);
  }
  assert.equal(envelopeProblem({ v: 1, type: 'world.clock', seq: 1, at: 5, data: null }), null, 'null data is present');
});

test('ARC ruling on #1727: world.snapshot and world.headline are known types on topic world; the snapshot is seq 1', () => {
  assert.ok(KNOWN_MESSAGE_TYPES.includes('world.snapshot'));
  assert.ok(KNOWN_MESSAGE_TYPES.includes('world.headline'));
  assert.equal(new Set(KNOWN_MESSAGE_TYPES).size, KNOWN_MESSAGE_TYPES.length);
  assert.ok(Object.isFrozen(KNOWN_MESSAGE_TYPES));
  const snapshot = buildEnvelope('world.snapshot', { clock: { gameDay: 770 }, nations: [] }, { topic: 'world', seq: 1, at: 1797439914 });
  assert.deepEqual(decodeEnvelope(encodeEnvelope(snapshot), KNOWN_MESSAGE_TYPES), { ok: true, message: snapshot });
  const headline = buildEnvelope('world.headline', { id: 'e1', headline: 'Harvest' }, { topic: 'world', seq: 2, at: 1797439914 });
  assert.deepEqual(decodeEnvelope(encodeEnvelope(headline), KNOWN_MESSAGE_TYPES), { ok: true, message: headline });
});

test('QA1 nit: buildEnvelope with undefined data round-trips through its own decoder as {}', () => {
  const built = buildEnvelope('world.clock', undefined, { topic: 'world', seq: 1, at: 5 });
  assert.deepEqual(built.data, {});
  const text = encodeEnvelope(built);
  assert.equal(text, '{"v":1,"type":"world.clock","topic":"world","seq":1,"at":5,"data":{}}');
  assert.deepEqual(decodeEnvelope(text, known), { ok: true, message: built });
  assert.throws(() => encodeEnvelope({ v: 1, type: 'world.clock', seq: 1, at: 5, data: undefined }), /data is missing/, 'a hand-made message with undefined data is refused by the encoder');
  assert.equal(decodeEnvelope('{"v":1,"type":"world.clock","seq":1,"at":5,"data":null}', known).ok, true, 'null data stays allowed');
});

test('QA1 nit and ARC ruling: seq < 1 is rejected by the builder, encoder and decoder', () => {
  for (const seq of [0, -1, 0.5]) {
    assert.throws(() => buildEnvelope('hello', {}, { seq, at: 1 }), TypeError, `seq ${seq}`);
    assert.throws(() => encodeEnvelope({ v: 1, type: 'hello', seq, at: 1, data: {} }), TypeError, `seq ${seq}`);
  }
  assert.deepEqual(decodeEnvelope('{"v":1,"type":"hello","seq":0,"at":1,"data":{}}', known), { ok: false, skip: false, reason: 'malformed', problem: 'seq must be an integer from 1' });
  assert.equal(decodeEnvelope('{"v":1,"type":"hello","seq":1,"at":1,"data":{}}', known).ok, true);
});

test('QA1 nit: a string v "1" is malformed', () => {
  assert.deepEqual(decodeEnvelope('{"v":"1","type":"hello","seq":1,"at":1,"data":{}}', known), { ok: false, skip: false, reason: 'malformed', problem: 'v must be an integer from 1' });
  assert.throws(() => buildEnvelope('hello', {}, { seq: 1, at: 1, v: '1' }), TypeError);
});

const STATUS = 'error data.status must be an HTTP status (integer 100 to 599)';

test('QA1 nit: error-type data is validated on decode', () => {
  const frame = data => JSON.stringify({ v: 1, type: 'error', seq: 1, at: 1, ...(data === 'missing' ? {} : { data }) });
  for (const ok of [{ error: 'Sign in.' }, { error: 'Not found.', reason: 'not_found' }, { error: 'Slow down.', reason: 'rate_limited', status: 429 }, { error: 'x', status: 0 }]) {
    assert.equal(decodeEnvelope(frame(ok), known).ok, ok.status !== 0, JSON.stringify(ok)); // #1752 nit 2: status 0 is outside 100 to 599
  }
  for (const [bad, problem] of [[{ reason: 5 }, 'error data.error must be a string'], [{}, 'error data.error must be a string'], [{ error: 5 }, 'error data.error must be a string'],
    ['Sign in.', 'error data must be an object'], [null, 'error data must be an object'], [{ error: 'x', reason: 5 }, 'error data.reason must be a string'],
    [{ error: 'x', status: '404' }, STATUS], [{ error: 'x', status: 4.5 }, STATUS], [{ error: 'x', status: -1 }, STATUS], [{ error: 'x', status: 0 }, STATUS]]) {
    assert.deepEqual(decodeEnvelope(frame(bad), known), { ok: false, skip: false, reason: 'malformed', problem }, JSON.stringify(bad));
  }
  assert.equal(decodeEnvelope(JSON.stringify({ v: 1, type: 'world.clock', seq: 1, at: 1, data: { reason: 5 } }), known).ok, true, 'only the error type gets the error data check');
  assert.equal(decodeEnvelope(JSON.stringify({ v: 2, type: 'error', seq: 1, at: 1, data: { reason: 5 } }), known).reason, 'newer_major', 'a newer major is skipped before per-type checks');
});

test('QA1 #1752 nit 1: decode rejects world.snapshot and world.headline on a topic other than world, and non-object data', () => {
  const frame = m => JSON.stringify({ v: 1, seq: 1, at: 5, data: {}, ...m });
  for (const type of ['world.snapshot', 'world.headline']) {
    assert.equal(decodeEnvelope(frame({ type, topic: 'world' }), known).ok, true, type);
    assert.equal(decodeEnvelope(frame({ type }), known).ok, true, `${type}: an absent topic is accepted (§7.2 does not require topic)`);
    for (const topic of ['city:kindle:ringhall', 'nation:korund', 'player:me', 'worlds']) {
      assert.deepEqual(decodeEnvelope(frame({ type, topic }), known), { ok: false, skip: false, reason: 'malformed', problem: `${type} belongs to topic world` }, `${type} on ${topic}`);
    }
    for (const data of ['Harvest', 7, true, null, []]) {
      assert.deepEqual(decodeEnvelope(frame({ type, topic: 'world', data }), known), { ok: false, skip: false, reason: 'malformed', problem: `${type} data must be an object` }, `${type} data ${JSON.stringify(data)}`);
    }
  }
  assert.equal(decodeEnvelope(frame({ type: 'world.clock', topic: 'nation:korund', data: 'x' }), known).ok, true, 'other types keep their own topic and data rules');
  const without = known.filter(t => t !== 'world.headline');
  assert.deepEqual(decodeEnvelope(frame({ type: 'world.headline', topic: 'nation:korund', data: 'x' }), without), { ok: false, skip: true, reason: 'unknown_type', type: 'world.headline', v: 1 }, 'a receiver that does not know the type skips it before the world check');
  assert.equal(decodeEnvelope(frame({ v: 2, type: 'world.snapshot', topic: 'nation:korund', data: 'x' }), known).reason, 'newer_major', 'a newer major is skipped before the world check');
});

test('QA1 #1752 nit 2: error data ignores extra keys, and status must be an integer from 100 to 599', () => {
  const frame = data => JSON.stringify({ v: 1, type: 'error', seq: 1, at: 1, data });
  for (const status of [100, 404, 426, 599]) assert.equal(decodeEnvelope(frame({ error: 'x', status }), known).ok, true, `status ${status}`);
  for (const status of [99, 600, 999]) assert.deepEqual(decodeEnvelope(frame({ error: 'x', status }), known), { ok: false, skip: false, reason: 'malformed', problem: STATUS }, `status ${status}`);
  // QA1 on #1754 and ARC ruling https://github.com/thachp/harimu/pull/1754#issuecomment-7781315812: validate only error, reason and status; accept and preserve extra keys (§6: clients must ignore unknown fields; §8.1 plans code, retryAfter, requestId, details).
  for (const extra of [{ code: 'rate_limited' }, { retryAfter: 5 }, { requestId: 'r1' }, { details: {} }, { code: 'x', retryAfter: 5, requestId: 'r1', details: {} }]) {
    const data = { error: 'Slow down.', reason: 'rate_limited', status: 429, ...extra };
    const decoded = decodeEnvelope(frame(data), known);
    assert.equal(decoded.ok, true, JSON.stringify(extra));
    assert.deepEqual(decoded.message.data, data, 'extra keys are passed through untouched, not stripped');
  }
  assert.equal(decodeEnvelope(frame({ error: 'x', code: 5, status: 999 }), known).reason, 'malformed', 'extra keys do not excuse a bad status');
  assert.equal(decodeEnvelope(frame({ reason: 'x', code: 'y' }), known).reason, 'malformed', 'extra keys do not excuse a missing error');
  assert.throws(() => errorEnvelope({ error: 'x', status: 999 }, { seq: 1, at: 1 }), /HTTP status/, 'the builder refuses a status outside 100 to 599 too');
  assert.equal(errorEnvelope({ error: 'x', status: 599, code: 'ignored' }, { seq: 1, at: 1 }).data.status, 599, 'the builder still strips extra keys');
});

test('QA1 #1752 nit 3: bad error data sent to a receiver that does not know the error type is skipped, not malformed', () => {
  const without = known.filter(t => t !== 'error');
  for (const data of [{ reason: 5 }, 'Sign in.', null, { error: 'x', status: 999 }, { error: 'x', reason: 5, code: 'y' }]) {
    const text = JSON.stringify({ v: 1, type: 'error', seq: 1, at: 1, data });
    assert.deepEqual(decodeEnvelope(text, without), { ok: false, skip: true, reason: 'unknown_type', type: 'error', v: 1 }, JSON.stringify(data));
    assert.equal(decodeEnvelope(text, known).reason, 'malformed', `a receiver that knows error reports it malformed: ${JSON.stringify(data)}`);
  }
});
