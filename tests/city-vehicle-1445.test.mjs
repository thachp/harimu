/** #1445 slice 6c. NEXT_PUBLIC_HARIMU_CITY_VEHICLE is HARIMU_UI_PACK index 79. Preview on, production off. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFile } from 'node:fs/promises';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { capitalProfiles } from '../lib/game-art.ts';
import { placeKit, placeNationIds } from '../lib/place-kits.ts';
import { nationCrest } from '../lib/nation-crests.ts';
import { driveStep } from '../lib/city-drive.ts';
import { CITY_VEHICLE_FLAG, cityVehicleEnabled, vehicleBodyColor, vehicleLook } from '../lib/city-vehicle.ts';
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8'), strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')), key = CITY_VEHICLE_FLAG;
const geom = look => look.pieces.map(p => [p.shape, p.x, p.y, p.z, p.sx, p.sy, p.sz].join(':')).join('|');
const brown = 0x6d5a45, keyline = 0x33281e, cabin = 0xcbb98a, poleOf = look => look.pieces.filter(p => p.color === brown && p.sx === 0.04 && p.sy === 0.4 && p.sz === 0.04);
/** #1701: roof geometry with the keyline piece removed. Its height goes back on the band, so a faint nation matches the others of its roof. */
const roofGeom = look => { const key = look.pieces.find(p => p.color === keyline && p.sy === 0.02), mark = Number.parseInt(look.banner.slice(1), 16); return geom({ pieces: look.pieces.filter(p => p !== key).map(p => key && p.color === mark && p.sx === key.sx && p.sz === key.sz ? { ...p, y: (key.y - key.sy / 2) + (p.sy + key.sy) / 2, sy: p.sy + key.sy } : p) }); };
const hex = n => `#${n.toString(16).padStart(6, '0')}`;
const lum = h => { const c = h.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722; };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const blend = field => { const n = Number.parseInt(field.slice(1), 16); const ch = shift => Math.round(((n >> shift) & 255) * 0.7 + ((brown >> shift) & 255) * 0.3); return (ch(16) << 16) | (ch(8) << 8) | ch(0); };
const withVehicle = fn => { const previous = process.env[key]; process.env[key] = 'true'; try { return fn(); } finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; } };
const seatOf = (look, pole) => look.pieces.filter(p => p !== pole).reduce((top, part) => {
  if (part.shape === 'sphere') { const rx = part.sx / 2, ry = part.sy / 2, rz = part.sz / 2, nx = (pole.x - part.x) / rx, nz = (pole.z - part.z) / rz, h2 = 1 - nx * nx - nz * nz; return h2 >= 0 ? Math.max(top, part.y + ry * Math.sqrt(h2)) : top; }
  return Math.abs(pole.x - part.x) <= part.sx / 2 && Math.abs(pole.z - part.z) <= part.sz / 2 ? Math.max(top, part.y + part.sy / 2) : top;
}, 0);

test('flag is index 79, pack length 83, on only for the exact string "true", and off returns null', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true', 'true ']) assert.equal(cityVehicleEnabled(value), false, String(value));
  assert.equal(cityVehicleEnabled('true'), true);
  const previous = process.env[key];
  try {
    for (const value of [undefined, '', 'false', 'TRUE', '1', ' true', 'true ']) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
      assert.equal(cityVehicleEnabled(), false, String(value)); assert.equal(vehicleLook('aurelle'), null, String(value)); assert.equal(vehicleLook('ilmar', true), null, String(value));
    }
    process.env[key] = 'true';
    assert.equal(placeNationIds.length, 10);
    for (const id of placeNationIds) {
      const full = vehicleLook(id, false), low = vehicleLook(id, true), mark = Number.parseInt(placeKit(id).banner.slice(1), 16), field = nationCrest(id).field;
      const pennantRatio = contrast(hex(full.body), full.banner), canopyRatio = contrast(hex(full.body), hex(cabin));
      assert.equal(full.id, id); assert.equal(full.roof, placeKit(id).roof); assert.equal(full.banner, placeKit(id).banner); assert.equal(full.banner, nationCrest(id).mark, id); assert.equal(full.body, blend(field), id); assert.equal(full.body, vehicleBodyColor(field), id);
      assert.ok(pennantRatio >= 5, `${id} body vs pennant ${pennantRatio.toFixed(2)}`); assert.ok(canopyRatio >= 2.7, `${id} body vs canopy ${canopyRatio.toFixed(2)}`);
      const drops = id !== 'aurelle' && (placeKit(id).roof === 'gable' || placeKit(id).roof === 'stepped');
      assert.equal(low.pieces.length < full.pieces.length, drops, id); assert.equal(full.pieces.filter(p => p.color === mark).length, 2, id); assert.equal(low.pieces.filter(p => p.color === mark).length, 2, id);
      for (const look of [full, low]) { const poles = poleOf(look), cloth = look.pieces.find(p => p.sx === 0.22 && p.sy === 0.14 && p.sz === 0.03); assert.equal(poles.length, 1, `${id} pole`); assert.ok(Math.abs(poles[0].y - poles[0].sy / 2 - seatOf(look, poles[0])) < 1e-9, `${id} seat`); assert.equal(cloth.color, mark); assert.equal(cloth.z, poles[0].z); assert.ok(cloth.y + cloth.sy / 2 <= poles[0].y + poles[0].sy / 2 + 1e-9); }
      for (const part of [...full.pieces, ...low.pieces]) { assert.ok(Math.abs(part.x) + part.sx / 2 <= 0.45 + 1e-9, `${id} x ${part.x} ${part.sx}`); assert.ok(Math.abs(part.z) + part.sz / 2 <= 0.85 + 1e-9, `${id} z ${part.z} ${part.sz}`); }
    }
    assert.equal(new Set(placeNationIds.map(id => vehicleLook(id).body)).size, placeNationIds.length);
    assert.notEqual(vehicleLook('aurelle').body, brown); assert.notEqual(vehicleLook('aurelle').body, vehicleLook('kindle').body);
    for (const roof of ['gable', 'flat', 'stepped', 'dome']) assert.equal(new Set(placeNationIds.filter(id => placeKit(id).roof === roof && id !== 'aurelle').map(id => roofGeom(vehicleLook(id)))).size, 1, roof);
    assert.equal(new Set(['kindle', 'confluence', 'korund', 'ilmar'].map(id => geom(vehicleLook(id)))).size, 4);
    const gable = vehicleLook('confluence').pieces.filter(p => p.color === cabin), stepped = vehicleLook('korund').pieces.filter(p => p.color === cabin), flat = vehicleLook('kindle').pieces.find(p => p.color === cabin);
    assert.equal(gable.length, 2); assert.ok(gable[1].sy > gable[0].sy && gable[1].sx < gable[0].sx); assert.equal(vehicleLook('confluence', true).pieces.filter(p => p.color === cabin).length, 1);
    assert.equal(stepped.length, 2); assert.ok(stepped[1].sx < stepped[0].sx && stepped[1].y > stepped[0].y); assert.equal(vehicleLook('korund', true).pieces.filter(p => p.color === cabin).length, 1);
    assert.ok(flat.sy <= 0.1 && flat.sx > 0.6);
    for (const low of [false, true]) { const spheres = vehicleLook('ilmar', low).pieces.filter(p => p.shape === 'sphere'); assert.equal(spheres.length, 1, low ? 'low' : 'full'); assert.deepEqual(spheres[0], { shape: 'sphere', x: 0, y: 0.78, z: -0.1, sx: 0.52, sy: 0.36, sz: 0.52, color: cabin }); }
    for (const id of placeNationIds) if (id !== 'aurelle') { const body = vehicleLook(id).pieces[0]; assert.equal(body.color, vehicleLook(id).body); assert.deepEqual([body.x, body.z, body.sx, body.sz], [0, 0, 0.9, 1.7]); assert.ok(Math.abs(body.y + body.sy / 2 - 0.6) < 1e-9 && Math.abs(body.sy - 0.28) < 1e-9, id); assert.equal(vehicleLook(id).cart, false); }
    const cart = vehicleLook('aurelle'), horse = cart.pieces.find(p => p.shape === 'box' && p.z > 0), bed = cart.pieces.find(p => p.sz > 0.8);
    assert.equal(cart.cart, true); assert.equal(cart.pieces.filter(p => p.shape === 'cylinder').length, 2); assert.ok(cart.pieces.filter(p => p.shape === 'cylinder').every(wheel => wheel.color === brown)); assert.equal(cart.pieces.filter(p => p.shape === 'sphere').length, 0);
    assert.equal(bed.color, blend(nationCrest('aurelle').field)); assert.equal(horse.color, brown); assert.ok(horse.z - horse.sz / 2 >= bed.z + bed.sz / 2 - 1e-9); assert.equal(vehicleLook('aurelle', true).pieces.filter(p => p.shape === 'cylinder').length, 2);
    const head = cart.pieces.find(p => p.color === brown && p.z > horse.z && p.y > horse.y), legs = cart.pieces.filter(p => p.color === brown && p.sy > 0.2 && p.sx < 0.08 && p.z > 0), shafts = cart.pieces.filter(p => p.color === brown && p.sz > 0.4 && Math.abs(p.x) > 0.1);
    assert.ok(head); assert.equal(legs.length, 4); assert.ok(legs.every(leg => Math.abs(leg.y - leg.sy / 2) < 1e-9)); assert.equal(shafts.length, 2);
    assert.ok(shafts.every(shaft => shaft.z - shaft.sz / 2 <= bed.z + bed.sz / 2 + 1e-9 && shaft.z + shaft.sz / 2 >= horse.z - horse.sz / 2 - 1e-9));
    assert.ok(Math.abs(poleOf(cart)[0].y - poleOf(cart)[0].sy / 2 - (bed.y + bed.sy / 2)) < 1e-9);
    const ilmar = vehicleLook('ilmar'), ilmarPole = poleOf(ilmar)[0], dome = ilmar.pieces.find(p => p.shape === 'sphere');
    assert.ok(Math.abs(ilmarPole.y - ilmarPole.sy / 2 - (ilmar.pieces[0].y + ilmar.pieces[0].sy / 2)) < 1e-9);
    assert.ok(((ilmarPole.x - dome.x) / (dome.sx / 2)) ** 2 + ((ilmarPole.z - dome.z) / (dome.sz / 2)) ** 2 > 1);
    assert.equal(vehicleLook('no-such').id, 'kindle'); assert.equal(geom(vehicleLook('no-such')), geom(vehicleLook('kindle')));
    assert.deepEqual(driveStep(0, 0, 0, 1, 0.5, []), { x: Math.sin(-0.025) * 0.26, z: Math.cos(-0.025) * 0.26, yaw: -0.025 });
  } finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; }
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key), 79); assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 87); assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_CITY_KITS'), 78);
  const preview = strip(await read('wrangler.jsonc')), prod = strip(await read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined); assert.equal(prod.vars[key], undefined); assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true'); assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.match(await read('lib/city-vehicle.ts'), /try \{ return process\.env\.NEXT_PUBLIC_HARIMU_CITY_VEHICLE/);
  const scene = await read('app/city-drive.tsx');
  assert.match(scene, /vehicleLook\(nationId, low\)/); assert.match(scene, /if \(!ride\)/); assert.match(scene, /BoxGeometry\(0\.9, 0\.36, 1\.7\)/); assert.match(scene, /color: 0x6d5a45/); assert.match(scene, /BoxGeometry\(0\.7, 0\.32, 0\.72\)/); assert.match(scene, /color: 0xcbb98a/); assert.match(scene, /city-vehicle/);
  assert.doesNotMatch(await read('lib/city-drive.ts'), /CITY_VEHICLE|vehicleLook/);
  assert.doesNotMatch(`${scene}\n${await read('app/city-drive.css')}\n${await read('lib/city-vehicle.ts')}`, /overflow-wrap:\s*anywhere|word-break:\s*break-all/);
});

test('an unknown nation id wears Kindle field body', () => withVehicle(() => {
  assert.equal(placeKit('no-such').id, 'kindle');
  assert.equal(vehicleLook('no-such').body, blend(nationCrest('kindle').field));
  assert.equal(vehicleLook('no-such').body, vehicleLook('kindle').body);
}));

test('a missing crest falls back to brown', () => {
  assert.equal(nationCrest('nowhere'), null); assert.equal(nationCrest('__proto__'), null);
  assert.equal(vehicleBodyColor(nationCrest('nowhere')?.field), brown); assert.equal(vehicleBodyColor(null), brown);
});

test('each nation has one mark trim on the bottom of the body, the 0.9 by 1.7 footprint holds, and low graphics keeps the band', () => withVehicle(() => {
  const spec = id => id === 'aurelle' ? { x: 0, y: 0.32, z: -0.2, sx: 0.78, sy: 0.18, sz: 0.94 } : { x: 0, y: 0.42, z: 0, sx: 0.9, sy: 0.36, sz: 1.7 };
  const clothOf = look => look.pieces.find(p => p.sx === 0.22 && p.sy === 0.14 && p.sz === 0.03);
  const bandsOf = look => { const cloth = clothOf(look), mark = Number.parseInt(look.banner.slice(1), 16); return look.pieces.filter(p => p.color === mark && p !== cloth); };
  const stone = { kindle: 0x555c5d, varkand: 0x535f59, meridian: 0x716975, hoarvale: 0x71888d };
  for (const id of placeNationIds) {
    const full = vehicleLook(id, false), low = vehicleLook(id, true), origin = spec(id);
    for (const look of [full, low]) {
      const cloth = clothOf(look), bands = bandsOf(look), mark = Number.parseInt(look.banner.slice(1), 16);
      assert.equal(bands.length, 1, `${id} trim`); assert.equal(cloth.color, mark, `${id} cloth`);
      const band = bands[0], body = look.pieces.find(p => p.color === look.body && p.sx === origin.sx && p.sz === origin.sz);
      const bodyLo = body.y - body.sy / 2, bodyHi = body.y + body.sy / 2, bandLo = band.y - band.sy / 2, bandHi = band.y + band.sy / 2;
      const faint = contrast(look.banner, hex(capitalProfiles[id].palette.stone)) < 3, key = look.pieces.find(p => p.color === keyline && p.sy === 0.02 && p.sx === origin.sx && p.sz === origin.sz);
      assert.equal(band.shape, 'box'); assert.equal(band.sy, faint ? 0.06 : 0.08); assert.equal(band.color, mark); assert.deepEqual([band.x, band.z, band.sx, band.sz], [origin.x, origin.z, origin.sx, origin.sz]);
      assert.equal(Boolean(key), faint, `${id} keyline`);
      if (key) { const ratio = contrast(hex(key.color), hex(capitalProfiles[id].palette.stone)); assert.equal(key.shape, 'box'); assert.equal(key.color, keyline); assert.ok(ratio >= 3, `${id} keyline vs stone ${ratio.toFixed(2)}`); assert.deepEqual([key.x, key.z, key.sx, key.sz], [band.x, band.z, band.sx, band.sz]); assert.ok(Math.abs(key.y + key.sy / 2 - bandLo) < 1e-9, `${id} keyline under the band`); }
      assert.ok(band.y < body.y, `${id} sits at the bottom`); assert.ok(bandHi <= bodyLo + 1e-9, `${id} overlaps the body`); assert.ok(Math.abs(bodyLo - bandHi) < 1e-9, `${id} gap`);
      assert.deepEqual([body.x, body.z, body.sx, body.sz], [origin.x, origin.z, origin.sx, origin.sz]);
      const unionLo = key ? key.y - key.sy / 2 : Math.min(bandLo, bodyLo);
      assert.ok(Math.abs(unionLo - (origin.y - origin.sy / 2)) < 1e-9, `${id} union bottom`); assert.ok(Math.abs(Math.max(bandHi, bodyHi) - (origin.y + origin.sy / 2)) < 1e-9, `${id} union top`);
      for (const part of look.pieces) { assert.ok(Math.abs(part.x) + part.sx / 2 <= 0.45 + 1e-9, `${id} footprint x`); assert.ok(Math.abs(part.z) + part.sz / 2 <= 0.85 + 1e-9, `${id} footprint z`); }
      if (id !== 'aurelle') assert.deepEqual([band.sx, band.sz], [0.9, 1.7]);
      assert.ok(contrast(hex(band.color), hex(look.body)) >= 5, `${id} trim vs body`);
    }
    assert.deepEqual(bandsOf(low), bandsOf(full), `${id} low graphics`);
    const keyOf = look => look.pieces.find(p => p.color === keyline && p.sy === 0.02);
    assert.equal(Boolean(keyOf(low)), Boolean(keyOf(full)), `${id} low graphics keyline`);
    if (stone[id]) { const ratio = contrast(hex(bandsOf(full)[0].color), hex(stone[id])); assert.ok(ratio >= 3.7, `${id} trim vs stone ${ratio.toFixed(2)}`); }
  }
  const named = (id, low = false) => vehicleLook(id, low).pieces.some(p => p.color === keyline && p.sy === 0.02);
  assert.equal(named('aurelle'), true); assert.equal(named('ilmar'), true); assert.equal(named('veldwood'), true); assert.equal(named('fulmara'), false); assert.equal(named('kindle'), false);
  assert.equal(named('aurelle', true), true); assert.equal(named('ilmar', true), true);
}));
