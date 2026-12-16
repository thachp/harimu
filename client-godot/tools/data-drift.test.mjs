// #1729. Run: node --experimental-strip-types --test client-godot/tools/data-drift.test.mjs
// Not in the npm test glob (tests/*.test.mjs) on purpose: the spike adds nothing to the web app's CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drift, tables } from './sync-data.mjs';
import { vectors } from './gen-vectors.mjs';

test('client-godot/data/*.json match lib/place-kits.ts, lib/game-art.ts and lib/nation-crests.ts', () => {
  assert.deepEqual(drift(), []);
  assert.equal(Object.keys(tables()['place_kits.json'].kits).length, 10);
});
test('tests/vectors.json is generated from the current TypeScript', () => {
  const saved = JSON.parse(readFileSync(new URL('../tests/vectors.json', import.meta.url), 'utf8'));
  assert.deepEqual(saved, JSON.parse(JSON.stringify(vectors())));
});
test('fixture is protocol messages: one snapshot plus typed, versioned events', () => {
  const fixture = JSON.parse(readFileSync(new URL('../fixtures/world-visitor.json', import.meta.url), 'utf8'));
  assert.equal(fixture.snapshot.type, 'world.snapshot');
  assert.equal(fixture.snapshot.version, 1);
  assert.equal(fixture.snapshot.payload.nations.length, 10);
  for (const event of fixture.events) { assert.equal(typeof event.type, 'string'); assert.equal(Number.isInteger(event.version), true); }
});
test('fixtures/residents-ai-sample.json is generated from aiCoResidents for each capital', async () => {
  const { residentsFixture } = await import('./build-residents-fixture.mjs');
  const saved = JSON.parse(readFileSync(new URL('../fixtures/residents-ai-sample.json', import.meta.url), 'utf8'));
  assert.deepEqual(saved, JSON.parse(JSON.stringify(residentsFixture())));
  assert.equal(Object.keys(saved.cities).length, 10);
  for (const city of Object.values(saved.cities)) for (const r of city.residents) { assert.equal(r.kind, 'ai'); assert.equal(r.you, false); }
});
