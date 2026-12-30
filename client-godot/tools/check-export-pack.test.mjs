// Tests for tools/check-export-pack.mjs, on packs built in memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPack, checkPack } from './check-export-pack.mjs';

function pack(names) {
  const parts = [Buffer.alloc(112)];
  parts[0].write('GDPC', 0, 'latin1');
  parts[0].writeUInt32LE(4, 4);
  parts[0].writeBigUInt64LE(112n, 32);
  const dir = [Buffer.alloc(4)];
  dir[0].writeUInt32LE(names.length, 0);
  for (const name of names) {
    const padded = Buffer.from(name + '\0');
    const len = Buffer.alloc(4);
    len.writeUInt32LE(padded.length, 0);
    const rest = Buffer.alloc(16 + 16 + 4);
    rest.writeBigUInt64LE(BigInt(name.length), 8);
    dir.push(len, padded, rest);
  }
  return Buffer.concat([...parts, ...dir]);
}

const good = [
  'fixtures/world-visitor.json',
  'fixtures/world-snapshot.json',
  'fixtures/city-summaries.json',
  'data/capital_profiles.json',
  'data/nation_crests.json',
  'data/place_kits.json',
  'scenes/neighborhood_walk.tscn.remap',
  'scripts/neighborhood_walk.gdc',
  'scripts/walk_logic.gdc',
  'scripts/world_source.gdc',
  'scripts/place_data.gdc',
  'scripts/residents.gdc',
  'scripts/world_feed.gdc',
  'scripts/headline_ticker.gdc',
  'scripts/city_summary.gdc',
  'scripts/world_overview.gdc',
  'scripts/http_errors.gdc',
  'scripts/city_chat.gdc',
];

test('lists pack entries', () => {
  const files = listPack(pack(good));
  assert.deepEqual(files.map(f => f.name), good);
  assert.equal(files[0].size, good[0].length);
});

test('a clean export passes', () => {
  assert.deepEqual(checkPack(listPack(pack(good))), []);
});

test('excluded files fail', () => {
  for (const bad of ['tests/run_tests.gd', 'tools/gen-vectors.mjs', 'fixtures/residents-ai-sample.json', 'fixtures/raw/preview-api-world-2026-12-16T1651Z.json']) {
    const problems = checkPack(listPack(pack([...good, bad])));
    assert.equal(problems.length, 1, bad);
  }
});

test('a missing world fixture fails', () => {
  const problems = checkPack(listPack(pack(good.filter(n => n !== 'fixtures/world-visitor.json'))));
  assert.deepEqual(problems, ['required file is missing from the pack: fixtures/world-visitor.json']);
});

test('a non-pack file prints a one-line error and exits 1', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const script = fileURLToPath(new URL('./check-export-pack.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'check-export-pack-'));
  const bad = join(dir, 'not-a-pack.txt');
  writeFileSync(bad, 'hello, this is not a Godot pack\n');
  const run = spawnSync(process.execPath, [script, bad], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  assert.deepEqual(run.stderr.trimEnd().split('\n'), [`check-export-pack: ${bad}: bad magic, not a Godot pack`]);
  assert.ok(!/\n\s+at /.test(run.stderr), 'no stack trace');
  const good = join(dir, 'good.pck');
  writeFileSync(good, pack([
    'fixtures/world-visitor.json', 'data/capital_profiles.json', 'data/nation_crests.json', 'data/place_kits.json',
    'scenes/neighborhood_walk.tscn.remap', 'scripts/neighborhood_walk.gdc', 'scripts/walk_logic.gdc',
    'scripts/world_source.gdc', 'scripts/place_data.gdc', 'scripts/residents.gdc',
    'scripts/world_feed.gdc', 'scripts/headline_ticker.gdc', 'scripts/city_summary.gdc', 'scripts/world_overview.gdc',
    'fixtures/world-snapshot.json', 'fixtures/city-summaries.json', 'scripts/http_errors.gdc', 'scripts/city_chat.gdc',
  ]));
  const ok = spawnSync(process.execPath, [script, good], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
});