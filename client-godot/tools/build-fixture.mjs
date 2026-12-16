// #1729. Wraps the one-time capture of GET https://preview.harimu.com/api/world as protocol messages.
// Never re-fetch: every /api/world call advances the sim. Run: node client-godot/tools/build-fixture.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('../fixtures/', import.meta.url), rawName = 'preview-api-world-2026-12-16T1651Z.json', capturedAt = '2026-12-16T16:51:55Z';
const world = JSON.parse(readFileSync(new URL(`raw/${rawName}`, here), 'utf8')), clock = world.simulation.clock;
const nations = world.nations.map(({ id, name, shortName, capital, population, populationBand, color, softColor, motto, government }) => ({ id, name, shortName, capital, population, populationBand, color, softColor, motto, government }));
const snapshot = { type: 'world.snapshot', version: 1, seq: 0, at: clock.nowSeconds, payload: { clock: { gameDay: clock.gameDay, nowSeconds: clock.nowSeconds, latestTick: clock.latestTick, cadenceSeconds: clock.cadenceSeconds, compression: clock.compression }, nations } };
const events = world.worldEvents.map((event, index) => ({ type: 'world.headline', version: 1, seq: index + 1, at: clock.nowSeconds, payload: event }));
const out = { source: { request: 'GET https://preview.harimu.com/api/world', capturedAt, raw: `raw/${rawName}`, note: 'Captured once. /api/world advances the sim on every call, so it is never polled. Visitor mode: no sign-in, no /api/city.' }, snapshot, events };
writeFileSync(new URL('world-visitor.json', here), `${JSON.stringify(out, null, 2)}\n`);
console.log(`snapshot: ${nations.length} nations, gameDay ${clock.gameDay}; events: ${events.length}`);
