/** #1445 slice 6b. NEXT_PUBLIC_HARIMU_CITY_KITS is HARIMU_UI_PACK index 78. Preview on, production off. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { kitSignature, placeNationIds } from '../lib/place-kits.ts';
import { CITY_KITS_FLAG, cityDriveKit, cityFootprintScale, cityKitsEnabled, cityNearPose, driveStep } from '../lib/city-drive.ts';
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')), key = CITY_KITS_FLAG;
const block = { w: 1.2, d: 1.2, h: 2 }, old = { wall: { sx: 1.2, sy: 2, sz: 1.2, y: 1 }, roof: { sx: 1.2 * 1.12, sy: 0.36, sz: 1.2 * 1.12, y: 2.2 }, sphere: false, cap: null };
test('flag is index 78 via indexOf, pack length 83, and on only for the exact string "true"', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true', 'true ']) assert.equal(cityKitsEnabled(value), false, String(value));
  assert.equal(cityKitsEnabled('true'), true);
  const previous = process.env[key];
  try {
    delete process.env[key]; assert.equal(cityKitsEnabled(), false); assert.equal(cityDriveKit('aurelle'), null); assert.deepEqual(cityNearPose(block, cityDriveKit('ilmar')), old);
    const sample = [{ x: 0.2, z: -0.1, w: 1.2, d: 1.2, h: 1 }], off = driveStep(0, 0, 0, 1, 0, sample), dx = 0 - 0.2, dz = 0.26 + 0.1, min = 1.2 / 2 + 0.35, len = Math.hypot(dx, dz);
    assert.deepEqual(off, { x: len < min ? 0.2 + (dx / len) * min : 0, z: len < min ? -0.1 + (dz / len) * min : 0.26, yaw: 0 }); assert.deepEqual(off, driveStep(0, 0, 0, 1, 0, sample, 1));
    process.env[key] = 'true'; assert.equal(cityKitsEnabled(), true);
    assert.equal(placeNationIds.length, 10); assert.equal(new Set(placeNationIds.map(id => kitSignature(cityDriveKit(id)))).size, 10);
    assert.equal(new Set(placeNationIds.map(id => JSON.stringify(cityNearPose(block, cityDriveKit(id), false)))).size, 10);
    assert.equal(cityNearPose(block, cityDriveKit('ilmar'), false).sphere, true); assert.equal(cityNearPose(block, cityDriveKit('ilmar'), true).sphere, true);
    assert.equal(cityNearPose(block, cityDriveKit('korund'), true).cap, null); assert.ok(cityNearPose(block, cityDriveKit('korund'), false).cap);
    assert.equal(cityNearPose(block, cityDriveKit('kindle'), false).cap, null);
    for (const id of placeNationIds) { const kit = cityDriveKit(id), pose = cityNearPose(block, kit, false), span = cityFootprintScale(block, kit), parked = driveStep(0, 0, 0, 0, 0, [{ x: 0, z: 0, w: block.w, d: block.d, h: block.h }], span); assert.ok(pose.wall.sx <= 1.45 && pose.wall.sz <= 1.45, id); assert.ok(Math.hypot(parked.x, parked.z) >= pose.wall.sx / 2 + 0.35 - 0.0001, id); assert.equal(pose.wall.sy, block.h * kit.height); }
    assert.ok(cityNearPose(block, cityDriveKit('varkand')).wall.sx < block.w * cityDriveKit('varkand').width); assert.ok(cityNearPose(block, cityDriveKit('meridian')).wall.sx < block.w * cityDriveKit('meridian').width);
    process.env[key] = 'TRUE'; assert.equal(cityDriveKit('kindle'), null); assert.deepEqual(cityNearPose(block, null), old);
  } finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; }
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key), 78); assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 83); assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_PLACE_KITS'), 77);
  const preview = strip(await read('wrangler.jsonc')), prod = strip(await read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined); assert.equal(prod.vars[key], undefined); assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true'); assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.match(await read('lib/city-drive.ts'), /try \{ return process\.env\.NEXT_PUBLIC_HARIMU_CITY_KITS/); assert.match(await read('lib/city-drive.ts'), /cityKitsEnabled\(\) \? placeKit/);
  const scene = await read('app/city-drive.tsx');
  assert.match(scene, /cityDriveKit\(nationId\)/); assert.match(scene, /cityNearPose/); assert.match(scene, /SphereGeometry\(0\.5, low \? 5 : 8, low \? 4 : 6\)/);
  assert.match(scene, /block\.w \* 1\.12, 0\.36, block\.d \* 1\.12/); assert.match(scene, /gateHit\(pose\.x, pose\.z, gates\)/); assert.match(scene, /BoxGeometry\(0\.28, 1\.5, 0\.28\)/);
  assert.match(scene, /BoxGeometry\(0\.07, 1\.7, 0\.07\)/); assert.match(scene, /BoxGeometry\(0\.46, 0\.3, 0\.05\)/); assert.match(scene, /city-kits/);
  assert.doesNotMatch(`${scene}\n${await read('app/city-drive.css')}`, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
});
