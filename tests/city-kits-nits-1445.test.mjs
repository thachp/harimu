/** #1445 follow-up. Kits stay behind NEXT_PUBLIC_HARIMU_CITY_KITS. Poses and autopilot reach are numbers, not source matches. */
import test from 'node:test'; import assert from 'node:assert/strict';
import { capitalProfiles } from '../lib/game-art.ts';
import { placeKit, placeNationIds } from '../lib/place-kits.ts';
import { CITY_KITS_FLAG, cityBlocks, cityFarPose, cityFootprintScale, cityKitsEnabled, cityNearPose, driveChase, driveChaseStart, driveOpenSteer, driveStep, gateHit, gateLayout } from '../lib/city-drive.ts';
const key = CITY_KITS_FLAG, block = { w: 1.2, d: 1.2, h: 2 };
const oldNear = { wall: { sx: 1.2, sy: 2, sz: 1.2, y: 1 }, roof: { sx: 1.2 * 1.12, sy: 0.36, sz: 1.2 * 1.12, y: 2.2 }, sphere: false, cap: null };
const oldFar = { sx: block.w, sy: block.h, sz: block.d, y: block.h / 2 };
const budget = 1200;

test('flag-off poses stay the old box, and every kit wall, roof and far box stays inside the caps', () => {
  const previous = process.env[key];
  try {
    delete process.env[key];
    assert.equal(cityKitsEnabled(), false);
    assert.deepEqual(cityNearPose(block, null), oldNear);
    assert.deepEqual(cityNearPose(block, null, true), oldNear);
    assert.deepEqual(cityFarPose(block, null), oldFar);
    process.env[key] = 'true';
    assert.equal(placeNationIds.length, 10);
    for (const id of placeNationIds) {
      const kit = placeKit(id);
      for (const low of [false, true]) {
        const pose = cityNearPose(block, kit, low), city = cityBlocks(low, capitalProfiles[id].riverX)[0], cityPose = cityNearPose(city, kit, low);
        assert.ok(pose.wall.sx <= 1.45 && pose.wall.sz <= 1.45, `${id} wall ${pose.wall.sx}`);
        for (const piece of [pose.roof, pose.cap]) if (piece) assert.ok(piece.sx <= 1.5 && piece.sz <= 1.5, `${id} ${low ? 'low' : 'full'} ${piece.sx} ${piece.sz}`);
        assert.deepEqual(cityFarPose(block, kit), pose.wall, id);
        assert.deepEqual(cityFarPose(city, kit), cityPose.wall, `${id} city block`);
        const scale = cityFootprintScale(block, kit), parked = driveStep(0, 0, 0, 0, 0, [{ x: 0, z: 0, w: block.w, d: block.d, h: block.h }], scale);
        assert.ok(Math.hypot(parked.x, parked.z) >= pose.wall.sx / 2 + 0.35 - 1e-9, id);
      }
    }
    const wide = cityNearPose(block, placeKit('meridian'));
    assert.equal(wide.wall.sx, 1.45);
    assert.ok(wide.roof.sx <= 1.5 && wide.roof.sz <= 1.5);
    assert.ok(cityNearPose(block, placeKit('hoarvale')).cap.sx <= 1.5);
  } finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; }
});

test('open steer picks the side with more clearance', () => {
  const right = driveOpenSteer(0, 0, 0, [{ x: 1.2, z: 0.2, w: 1.2, d: 1.2, h: 1 }], 1);
  const left = driveOpenSteer(0, 0, 0, [{ x: -1.2, z: 0.2, w: 1.2, d: 1.2, h: 1 }], 1);
  assert.equal(right, 1);
  assert.equal(left, -1);
  assert.equal(driveOpenSteer(0, 0, 0, [], 1), 0);
});

test('kits-on autopilot reaches every gate for all 10 nations, full and low, slots 1 to 24', () => {
  const previous = process.env[key];
  process.env[key] = 'true';
  const misses = [];
  try {
    for (const id of placeNationIds) for (const low of [false, true]) {
      const blocks = cityBlocks(low, capitalProfiles[id].riverX), scale = blocks[0] ? cityFootprintScale(blocks[0], placeKit(id)) : 1;
      for (let slots = 1; slots <= 24; slots++) {
        const gates = gateLayout(slots);
        for (let index = 0; index < gates.length; index++) {
          let pose = { x: 0, z: 0, yaw: 0 }, chase = driveChaseStart(), target = index, hit = -1;
          for (let frame = 0; frame < budget && hit < 0; frame++) {
            let throttle = 0, steer = 0;
            if (target != null) {
              const chased = driveChase(pose.x, pose.z, pose.yaw, gates[target], blocks, scale, chase);
              chase = chased.next;
              if (chased.drop) target = null; else { throttle = chased.throttle; steer = chased.steer; }
            }
            pose = driveStep(pose.x, pose.z, pose.yaw, throttle, steer, blocks, scale);
            const next = gateHit(pose.x, pose.z, gates);
            if (next >= 0 && (throttle !== 0 || target != null)) hit = next;
          }
          if (hit !== index) misses.push(`${id} ${low ? 'low' : 'full'} slots ${slots} gate ${index} hit ${hit}`);
        }
      }
    }
    assert.deepEqual(misses, []);
  } finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; }
});
