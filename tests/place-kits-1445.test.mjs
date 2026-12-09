/** #1445 slice 6a. NEXT_PUBLIC_HARIMU_PLACE_KITS is HARIMU_UI_PACK index 77. Preview on, production off. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { housePlot, kitSignature, placeKit, placeKitsEnabled, placeNationIds, PLACE_KITS_FLAG, plotReach } from '../lib/place-kits.ts';
import { stepWalk } from '../lib/neighborhood-walk.ts';
const ids = ['kindle', 'confluence', 'meridian', 'korund', 'aurelle', 'ilmar', 'hoarvale', 'varkand', 'veldwood', 'fulmara'];
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')), key = PLACE_KITS_FLAG;
test('every nation has a kit, the ten are distinct, and an unknown id is Kindle', () => {
  assert.deepEqual([...placeNationIds], ids);
  const kits = ids.map(id => placeKit(id));
  kits.forEach((kit, index) => { assert.equal(kit.id, ids[index]); assert.ok(['gable', 'flat', 'stepped', 'dome'].includes(kit.roof)); assert.ok(kit.width > 0 && kit.height > 0 && kit.spacing > 0); assert.match(kit.banner, /^#[0-9a-fA-F]{6}$/); });
  assert.equal(new Set(kits.map(kitSignature)).size, 10);
  assert.deepEqual(placeKit('no-such-nation'), placeKit('kindle')); assert.equal(placeKit('').id, 'kindle');
  assert.deepEqual(housePlot({ x: 2, z: -3 }, null), { x: 2, z: -3, wall: [1.7, 1.3, 1.5], wallY: 0.75, roof: [1.9, 0.45, 1.7], roofY: 1.55, sphere: null });
  assert.equal(plotReach(housePlot({ x: 0, z: 0 }, null)), 1.35);
  for (const id of ids) { const shape = housePlot({ x: 0, z: 0 }, placeKit(id)); assert.ok(plotReach(shape) >= Math.hypot(shape.wall[0] / 2, shape.wall[2] / 2) + 0.2, id); }
  const close = stepWalk(0, 0, 0, 1, 0, [{ x: 0, z: 0 }]), far = stepWalk(0, 0, 0, 1, 0, [{ x: 0, z: 0 }], 2.5); assert.ok(Math.hypot(far.x, far.z) > Math.hypot(close.x, close.z));
  assert.ok(housePlot({ x: 2, z: 4 }, placeKit('ilmar')).sphere); assert.equal(housePlot({ x: 8, z: 0 }, placeKit('veldwood')).x, 8 * placeKit('veldwood').spacing);
});
test('flag is index 77, pack length 81, and on only for the exact string "true"', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true', 'true ']) assert.equal(placeKitsEnabled(value), false, String(value));
  assert.equal(placeKitsEnabled('true'), true);
  const previous = process.env[key];
  try { delete process.env[key]; assert.equal(placeKitsEnabled(), false); process.env[key] = 'true'; assert.equal(placeKitsEnabled(), true); process.env[key] = 'TRUE'; assert.equal(placeKitsEnabled(), false); }
  finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; }
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 83); assert.equal(FLAG_PACKS.HARIMU_UI_PACK.at(77), key, 'index 77'); assert.equal(FLAG_PACKS.HARIMU_UI_PACK.at(76), 'NEXT_PUBLIC_HARIMU_NATION_CITIES_3D');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BETTER_AUTH_ENABLED'), 81); assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_WORLD_ID_ENABLED'), 82);
  assert.equal(FLAG_PACKS.HARIMU_ARMY_PACK.at(-1), 'HARIMU_WAR_EVACUATION_ENABLED'); assert.equal(FLAG_PACKS.HARIMU_ARMY_PACK.at(-2), 'HARIMU_VARKAND_NATIONAL_SERVICE_ENABLED');
  const preview = strip(await read('wrangler.jsonc')), prod = strip(await read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined); assert.equal(prod.vars[key], undefined); assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true'); assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.match(await read('lib/place-kits.ts'), /try \{ return process\.env\.NEXT_PUBLIC_HARIMU_PLACE_KITS/);
  assert.match(await read('app/nation-cities-scene.tsx'), /placeKitsEnabled\(\) \? placeKit/); assert.match(await read('app/neighborhood-walk.tsx'), /housePlot\(house, kits\)/);
});
