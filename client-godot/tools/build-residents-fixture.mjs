// #1729 residents follow-up. Builds client-godot/fixtures/residents-ai-sample.json from the TypeScript.
// Test input only (ARC ruling on #1762): the running client never loads this file; tests inject it to check the rendering.
// The AI residents are exactly what
// the web roster computes, aiCoResidents(nationId, capitalCityId, now) in lib/city-location.ts: 3 of the nation's Notables,
// chosen by city hash, with a cosmetic working/idle status from the hour. Evaluated at the world fixture's clock
// (fixtures/world-visitor.json snapshot.at), so the fixture is deterministic.
// Run: node --experimental-strip-types client-godot/tools/build-residents-fixture.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';

// lib/ imports omit the .ts extension; add it the way the bundler does.
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); } catch (error) {
    if (specifier.startsWith('.') && !/\\.[a-z]+$/.test(specifier)) return next(specifier + '.ts', context);
    throw error;
  }
}`));

const { aiCoResidents } = await import('../../lib/city-location.ts');
const { nationNotables } = await import('../../lib/notable-choice.ts');
const { citiesForNation } = await import('../../lib/cities.ts');

export function residentsFixture() {
  const world = JSON.parse(readFileSync(new URL('../fixtures/world-visitor.json', import.meta.url), 'utf8'));
  const now = world.snapshot.at;
  const cities = {};
  for (const nation of world.snapshot.payload.nations) {
    const capital = citiesForNation(nation.id).find(city => city.capital);
    cities[nation.id] = {
      cityId: capital.id,
      cityName: capital.name,
      notables: nationNotables(nation.id).map(({ id, name }) => ({ id, name })),
      residents: aiCoResidents(nation.id, capital.id, now),
    };
  }
  return {
    source: {
      generatedFrom: 'lib/city-location.ts aiCoResidents(nationId, capitalCityId, now); lib/notable-choice.ts nationNotables; lib/cities.ts citiesForNation',
      clock: 'fixtures/world-visitor.json snapshot.at',
      nowSeconds: now,
      note: 'Visitor mode: no sign-in, no GET /api/city, so no human residents and nobody has you: true. AI residents only, real Notable names.',
    },
    cities,
  };
}

const file = new URL('../fixtures/residents-ai-sample.json', import.meta.url), text = `${JSON.stringify(residentsFixture(), null, 2)}\n`;
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== text) { console.error('fixtures/residents-ai-sample.json is stale'); process.exit(1); }
    console.log('fixtures/residents-ai-sample.json matches the TypeScript');
  } else { writeFileSync(file, text); console.log('wrote fixtures/residents-ai-sample.json'); }
}
