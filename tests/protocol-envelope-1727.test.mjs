/** #1727 build (a), from the Godot spike's protocol needs (#1747 item 2): the envelope { type, version, seq, at, payload },
 *  the `error` message type and the skip-unknown rule, in lib/protocol-envelope.ts, behind HARIMU_PROTOCOL_ENVELOPE_ENABLED
 *  (GRAY 134, dense index 133). Nothing sends envelopes yet, so flag off and flag on leave every response unchanged. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FLAG_PACKS, grayPackOf } from '../lib/flag-pack.mjs';
import { ERROR_MESSAGE_TYPE, PROTOCOL_ENVELOPE_FLAG, buildEnvelope, decodeEnvelope, encodeEnvelope, envelopeProblem, errorEnvelope } from '../lib/protocol-envelope.ts';

const FLAG = PROTOCOL_ENVELOPE_FLAG;
const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const known = { 'world.snapshot': 1, 'world.headline': 1, error: 1 };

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

test('builder and encoder: the spike shape { type, version, seq, at, payload }, version defaults to 1, round trip', () => {
  const snapshot = buildEnvelope('world.snapshot', { clock: { gameDay: 770 } }, { seq: 0, at: 1797439914 });
  assert.deepEqual(snapshot, { type: 'world.snapshot', version: 1, seq: 0, at: 1797439914, payload: { clock: { gameDay: 770 } } });
  assert.equal(encodeEnvelope(snapshot), '{"type":"world.snapshot","version":1,"seq":0,"at":1797439914,"payload":{"clock":{"gameDay":770}}}');
  assert.deepEqual(decodeEnvelope(encodeEnvelope(snapshot), known), { ok: true, message: snapshot });
  const headline = buildEnvelope('world.headline', { id: 'e1' }, { seq: 1, at: 1797439914, version: 1 });
  assert.deepEqual(decodeEnvelope(encodeEnvelope(headline), known), { ok: true, message: headline });
  for (const bad of [{ seq: -1, at: 1 }, { seq: 0.5, at: 1 }, { seq: 0, at: -1 }]) assert.throws(() => buildEnvelope('world.snapshot', {}, bad), TypeError);
  assert.throws(() => buildEnvelope('World Snapshot', {}, { seq: 0, at: 1 }), TypeError);
  assert.throws(() => buildEnvelope('world.snapshot', {}, { seq: 0, at: 1, version: 0 }), TypeError);
});

test('error message type: payload { error, reason?, status? }, rejects bad payloads', () => {
  assert.equal(ERROR_MESSAGE_TYPE, 'error');
  const e = errorEnvelope({ error: 'Not found.', reason: 'not_found', status: 404 }, { seq: 3, at: 10 });
  assert.deepEqual(e, { type: 'error', version: 1, seq: 3, at: 10, payload: { error: 'Not found.', reason: 'not_found', status: 404 } });
  assert.deepEqual(errorEnvelope({ error: 'Sign in.' }, { seq: 4, at: 10 }).payload, { error: 'Sign in.' });
  assert.deepEqual(decodeEnvelope(encodeEnvelope(e), known), { ok: true, message: e });
  assert.throws(() => errorEnvelope({ reason: 'x' }, { seq: 0, at: 1 }), TypeError);
  assert.throws(() => errorEnvelope({ error: 'x', status: -1 }, { seq: 0, at: 1 }), TypeError);
  for (const key of ['code', 'retryAfter', 'requestId']) assert.equal(key in e.payload, false, `${key} is the HTTP error envelope (§8.1), not this message`);
});

test('skip-unknown: unknown type or newer version is skipped; older versions of a known type decode; malformed is not a skip', () => {
  const frame = m => JSON.stringify(m);
  assert.deepEqual(decodeEnvelope(frame({ type: 'world.future', version: 1, seq: 1, at: 5, payload: {} }), known), { ok: false, skip: true, reason: 'unknown_type', type: 'world.future', version: 1 });
  assert.deepEqual(decodeEnvelope(frame({ type: 'world.snapshot', version: 2, seq: 0, at: 5, payload: {} }), known), { ok: false, skip: true, reason: 'newer_version', type: 'world.snapshot', version: 2 });
  assert.equal(decodeEnvelope(frame({ type: 'constructor', version: 1, seq: 0, at: 5, payload: {} }), known).reason, 'unknown_type', 'prototype names are not known types');
  assert.equal(decodeEnvelope(frame({ type: 'world.snapshot', version: 1, seq: 0, at: 5, payload: {}, extra: true }), known).ok, true, 'unknown extra fields are ignored');
  for (const [text, problem] of [['not json', 'not JSON'], ['[]', 'not an object'], ['null', 'not an object'],
    [frame({ type: 'world.snapshot', seq: 0, at: 5, payload: {} }), 'version must be an integer from 1'],
    [frame({ type: 'world.snapshot', version: 1, seq: 0, at: 5 }), 'payload is missing'],
    [frame({ v: 1, type: 'city.presence', topic: 'city:x', seq: 1, at: 5, data: {} }), 'version must be an integer from 1']]) {
    assert.deepEqual(decodeEnvelope(text, known), { ok: false, skip: false, reason: 'malformed', problem }, text);
  }
  assert.equal(envelopeProblem({ type: 'world.snapshot', version: 1, seq: 0, at: 5, payload: null }), null, 'a null payload is present');
});
