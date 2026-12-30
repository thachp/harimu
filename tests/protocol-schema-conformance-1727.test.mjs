/** #1727 slice K1: every v1 JSON Schema file is well-formed, POST request files have a response, and the Godot
 *  fixtures match their schemas. Uses the shared test-only checker. No flag, no runtime change.
 *  `protocol/schemas/v1/http-routes.json` is a route index (slice K2), not a schema, and is excluded from the walk. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DRAFT_2020_12, SUPPORTED_KEYWORDS, problems, schemaProblems } from './helpers/json-schema.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const schemaRoot = join(repo, 'protocol/schemas/v1');
const ROUTE_INDEX = 'protocol/schemas/v1/http-routes.json';
/** Existing files that fail a check. Empty unless a later schema lands broken; do not edit those files here. */
const KNOWN_EXCEPTIONS = Object.freeze({});

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const rel = path => relative(repo, path).split('\\').join('/');

function listJson(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listJson(path) : name.endsWith('.json') ? [path] : [];
  });
}

function schemaFiles() {
  return listJson(schemaRoot).filter(path => rel(path) !== ROUTE_INDEX).sort();
}

function knownOrFail(failures) {
  const unexpected = failures.filter(item => !Object.hasOwn(KNOWN_EXCEPTIONS, item.file));
  assert.deepEqual(unexpected, [], unexpected.map(item => `${item.file}: ${item.reason}`).join('\n'));
  for (const [file, reason] of Object.entries(KNOWN_EXCEPTIONS)) {
    assert.ok(failures.some(item => item.file === file), `known exception ${file} no longer fails (${reason})`);
  }
}

test('the shared checker lists every keyword used under protocol/schemas/v1 and rejects an unknown keyword', () => {
  assert.ok(SUPPORTED_KEYWORDS.includes('prefixItems') && SUPPORTED_KEYWORDS.includes('$ref') && SUPPORTED_KEYWORDS.includes('format'));
  assert.deepEqual(problems({ type: 'string', exclusiveMinimum: 0 }, 'x'), ['$ unknown keyword exclusiveMinimum']);
  assert.deepEqual(schemaProblems({ type: 'string', exclusiveMinimum: 0 }), ['$ unknown keyword exclusiveMinimum']);
  assert.deepEqual(problems({ type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string' } } }, { id: 'a' }), []);
  assert.ok(problems({ type: 'object', additionalProperties: false, properties: { id: { type: 'string' } } }, { id: 'a', extra: 1 }).includes('$.extra unexpected'));
  assert.ok(problems({ type: 'object', required: ['id'], properties: { id: { type: 'string' } } }, {}).includes('$.id required'));
  assert.deepEqual(problems({ $defs: { n: { type: 'integer', minimum: 1 } }, $ref: '#/$defs/n' }, 2), []);
  assert.ok(problems({ $defs: { n: { type: 'integer' } }, $ref: '#/$defs/n' }, '2').some(error => error.includes('type')));
  assert.deepEqual(problems({ type: 'array', prefixItems: [{ type: 'integer' }, { type: 'string' }], minItems: 2, maxItems: 2 }, [1, 'a']), []);
  assert.ok(problems({ type: 'array', uniqueItems: true, items: { type: 'string' } }, ['a', 'a']).includes('$ uniqueItems'));
  assert.deepEqual(problems({ type: 'string', format: 'date-time' }, '2026-12-16T18:05:00.000Z'), []);
  assert.ok(problems({ type: 'string', format: 'date-time' }, 'Today').includes('$ format'));
  assert.ok(schemaProblems({ type: 'string', pattern: '(' }).includes('$ invalid pattern'));
  assert.ok(schemaProblems({ type: 'object', required: ['missing'], properties: { id: { type: 'string' } } }).some(error => error.includes('missing')));
});

test('every v1 schema file parses, declares Draft 2020-12, and is structurally valid', () => {
  const files = schemaFiles();
  assert.ok(files.length > 0, 'protocol/schemas/v1 has schema files');
  assert.equal(files.some(path => rel(path) === ROUTE_INDEX), false);
  const failures = [];
  for (const path of files) {
    const file = rel(path);
    let schema;
    try { schema = readJson(path); } catch (error) { failures.push({ file, reason: `parse: ${error.message}` }); continue; }
    if (schema.$schema !== DRAFT_2020_12) failures.push({ file, reason: `$schema is ${schema.$schema}` });
    const issues = schemaProblems(schema);
    if (issues.length) failures.push({ file, reason: issues.join('; ') });
  }
  knownOrFail(failures);
});

test('each *-post-request.json has a matching *-post-response.json', () => {
  const files = schemaFiles();
  const missing = [];
  for (const path of files) {
    if (!path.endsWith('-post-request.json')) continue;
    const response = path.replace(/-post-request\.json$/, '-post-response.json');
    if (!existsSync(response)) missing.push({ file: rel(path), reason: `missing ${rel(response)}` });
  }
  knownOrFail(missing);
});

test('Godot world-snapshot and city-summaries fixtures match their schemas', () => {
  const failures = [];
  const snapshotFile = 'client-godot/fixtures/world-snapshot.json';
  const snapshot = readJson(join(repo, snapshotFile));
  const snapshotSchema = readJson(join(repo, 'protocol/schemas/v1/http/world-snapshot.json'));
  const snapshotErrors = problems(snapshotSchema, snapshot);
  if (snapshotErrors.length) failures.push({ file: snapshotFile, reason: snapshotErrors.join('; ') });

  const citiesFile = 'client-godot/fixtures/city-summaries.json';
  const citiesDoc = readJson(join(repo, citiesFile));
  const citySchema = readJson(join(repo, 'protocol/schemas/v1/http/city-summary.json'));
  const entries = citiesDoc && typeof citiesDoc.cities === 'object' && citiesDoc.cities !== null ? citiesDoc.cities : {};
  assert.ok(Object.keys(entries).length > 0, `${citiesFile} has city entries`);
  for (const [name, entry] of Object.entries(entries)) {
    const found = problems(citySchema, entry);
    if (found.length) failures.push({ file: `${citiesFile}#${name}`, reason: found.join('; ') });
  }
  knownOrFail(failures);
});
