#!/usr/bin/env node
// #1729 build-size export. Lists the files in an exported Godot 4 .pck (pack format 3 or 4) and checks that the
// export presets left out tests/, tools/, fixtures/residents-ai-sample.json and fixtures/raw/, and kept the offline
// world fixture, the data tables, the walk scene and the scripts.
//   godot --headless --path client-godot --export-pack Linux /tmp/harimu-walk.pck
//   node client-godot/tools/check-export-pack.mjs /tmp/harimu-walk.pck
import { readFileSync } from 'node:fs';

export function listPack(buffer) {
  if (buffer.toString('latin1', 0, 4) !== 'GDPC') throw new Error('not a Godot pack');
  const format = buffer.readUInt32LE(4);
  if (format !== 3 && format !== 4) throw new Error(`unsupported pack format ${format}`);
  let offset = Number(buffer.readBigUInt64LE(32));
  const count = buffer.readUInt32LE(offset);
  offset += 4;
  const files = [];
  for (let i = 0; i < count; i++) {
    const length = buffer.readUInt32LE(offset);
    offset += 4;
    const name = buffer.toString('utf8', offset, offset + length).replace(/\0+$/, '');
    offset += length;
    const size = Number(buffer.readBigUInt64LE(offset + 8));
    offset += 16 + 16 + 4;
    files.push({ name: name.replace(/^res:\/\//, ''), size });
  }
  return files;
}

const EXCLUDED = [/^tests\//, /^tools\//, /^fixtures\/residents-ai-sample\.json$/, /^fixtures\/raw\//];
const REQUIRED = [
  'fixtures/world-visitor.json',
  'fixtures/world-snapshot.json',
  'fixtures/city-summaries.json',
  'data/capital_profiles.json',
  'data/nation_crests.json',
  'data/place_kits.json',
  /^scenes\/neighborhood_walk\.tscn(\.remap)?$/,
  ...['neighborhood_walk', 'walk_logic', 'world_source', 'place_data', 'residents', 'world_feed', 'headline_ticker', 'city_summary', 'world_overview', 'http_errors', 'city_chat'].map(s => new RegExp(`^scripts/${s}\\.(gd|gdc|gd\\.remap)$`)),
];

export function checkPack(files) {
  const names = files.map(f => f.name);
  const problems = [];
  for (const name of names) if (EXCLUDED.some(re => re.test(name))) problems.push(`excluded file is in the pack: ${name}`);
  for (const need of REQUIRED) {
    const found = typeof need === 'string' ? names.includes(need) : names.some(n => need.test(n));
    if (!found) problems.push(`required file is missing from the pack: ${need}`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const path = process.argv[2];
  if (!path) {
    console.error('usage: node tools/check-export-pack.mjs <exported.pck>');
    process.exit(2);
  }
  let files;
  try {
    files = listPack(readFileSync(path));
  } catch (err) {
    const why = err && err.code ? err.code : err.message;
    console.error(`check-export-pack: ${path}: ${why === 'not a Godot pack' ? 'bad magic, not a Godot pack' : why}`);
    process.exit(1);
  }
  for (const f of files) console.log(`${String(f.size).padStart(8)}  ${f.name}`);
  const problems = checkPack(files);
  for (const p of problems) console.error(`FAIL ${p}`);
  console.log(`check-export-pack: ${files.length} files, ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
