// #1729. Test vectors from the TypeScript walk logic, for the GDScript port (tests/run_tests.gd, tolerance 1e-6).
// node --experimental-strip-types client-godot/tools/gen-vectors.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { houseSlots, residentSpots, stepWalk, walkTagHidden, walkTagPositions, walkTagText, walkTagY } from '../../lib/neighborhood-walk.ts';
import { capitalProfiles } from '../../lib/game-art.ts';
import { housePlot, landmarkBlock, landmarkPieces, placeKit, placeNationIds, plotReach, poleBlock } from '../../lib/place-kits.ts';

export function vectors() {
  const blockers = [landmarkBlock, poleBlock], nations = {}, steps = [], walks = [];
  for (const id of placeNationIds) {
    const kit = placeKit(id), plots = houseSlots(4).map(house => housePlot(house, kit)), reach = plotReach(plots[0]);
    nations[id] = { houses: houseSlots(4), plots, reach, pieces: landmarkPieces(kit.landmark, capitalProfiles[id].palette) };
  }
  // Single steps: open ground, both clamps, a zero-length push, each blocker and a house edge.
  const kit = nations.aurelle, cases = [[0, -2, 0, 1, 0], [0, -2, 0.7, 1, 1], [13.95, 0, Math.PI / 2, 1, 0], [0, -13.95, Math.PI, 1, -1], [0, 0, 0, 0, 0], [0.95, 0, 0, 0, 0], [0.3, 0.2, 1.1, 1, 0], [kit.plots[0].x - 0.5, kit.plots[0].z, 0, 0, 1], [kit.plots[1].x, kit.plots[1].z - 1, 0, 1, 0], [-3.3, 4.1, -2.2, -1, 1]];
  for (const id of ['aurelle', 'kindle', 'meridian']) for (const [x, z, yaw, forward, strafe] of cases) steps.push({ nation: id, x, z, yaw, forward, strafe, out: stepWalk(x, z, yaw, forward, strafe, nations[id].plots, nations[id].reach, blockers) });
  // Walks: 120 frames from spawn with a steady turn, as a held key plus mouse drag would make.
  for (const id of ['aurelle', 'kindle', 'meridian', 'confluence']) { let x = 0, z = -2, yaw = 0; const path = []; for (let i = 0; i < 120; i++) { const next = stepWalk(x, z, yaw, 1, i % 40 < 10 ? 1 : 0, nations[id].plots, nations[id].reach, blockers); x = next.x; z = next.z; yaw += 0.021; if (i % 10 === 9) path.push({ i, x, z }); } walks.push({ nation: id, turn: 0.021, frames: 120, path }); }
  const residentSpotsByCount = {};
  for (const count of [0, 1, 2, 3, 4, 5, 12, 15]) residentSpotsByCount[count] = residentSpots(count);
  // Name tags (#1714): projection from the spawn camera and two turned cameras, plus the overlap hiding.
  const tagCameras = [
    { name: 'spawn', x: 0, y: 3.2, z: -8, lx: 0, ly: 1.2, lz: -2, fov: 55 },
    { name: 'turned', x: 4.2, y: 3.2, z: -4.2, lx: 0, ly: 1.2, lz: 0, fov: 55 },
    { name: 'behind', x: 0, y: 3.2, z: 8, lx: 0, ly: 1.2, lz: 2, fov: 55 },
  ];
  const tagPositions = [];
  for (const camera of tagCameras) for (const count of [1, 3, 5, 15]) for (const viewport of [{ width: 1280, height: 800 }, { width: 818, height: 588 }]) {
    const spots = residentSpots(count);
    tagPositions.push({ camera: camera.name, count, viewport, placed: walkTagPositions(camera, spots, spots, viewport) });
  }
  tagPositions.push({ camera: 'level', count: 3, viewport: { width: 800, height: 600 }, spots: [{ x: 0, z: 6 }, { x: 30, z: 0 }, { x: 0.4, z: 1 }], placed: walkTagPositions({ x: 0, y: walkTagY, z: 5, lx: 0, ly: walkTagY, lz: 0, fov: 55 }, [{ x: 0, z: 6 }, { x: 30, z: 0 }, { x: 0.4, z: 1 }], [0, 1, 2], { width: 800, height: 600 }) });
  const at = (depth, show = true) => ({ x: 0, y: 0, show, depth }), rect = (left, top, right, bottom) => ({ left, top, right, bottom });
  const hiddenCases = [
    { placed: [at(5), at(9), at(7), at(3, false)], rects: [rect(0, 0, 100, 20), rect(50, 0, 150, 20), rect(300, 0, 400, 20), rect(0, 0, 100, 20)] },
    { placed: [at(9), at(5)], rects: [rect(0, 0, 100, 20), rect(90, 10, 200, 30)] },
    { placed: [at(5), at(9)], rects: [rect(0, 0, 100, 20), rect(100, 0, 200, 20)] },
    { placed: [at(5), at(9), at(7)], rects: [rect(0, 0, 100, 20), null, rect(10, 0, 110, 20)] },
  ].map(c => ({ ...c, hidden: [...walkTagHidden(c.placed, c.rects)] }));
  const tagText = [
    { resident: { name: 'Mara Vale', kind: 'ai', you: false } }, { resident: { name: 'Corwen Highmere', kind: 'human', you: false } }, { resident: { name: 'Aelis of Windrest', kind: 'human', you: true } },
  ].map(c => ({ ...c, text: walkTagText(c.resident) }));
  return { tagY: walkTagY, tagCameras, tagPositions, tagHidden: hiddenCases, tagText, residentSpots: residentSpotsByCount, generatedFrom: 'lib/neighborhood-walk.ts stepWalk, houseSlots, residentSpots; lib/place-kits.ts housePlot, plotReach, landmarkPieces', tolerance: 1e-6, nations, steps, walks };
}
const file = new URL('../tests/vectors.json', import.meta.url), text = `${JSON.stringify(vectors(), null, 1)}\n`;
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) { if (readFileSync(file, 'utf8') !== text) { console.error('tests/vectors.json is stale'); process.exit(1); } console.log('tests/vectors.json matches the TS'); }
  else { writeFileSync(file, text); console.log('wrote tests/vectors.json'); }
}
