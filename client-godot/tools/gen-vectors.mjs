// #1729. Test vectors from the TypeScript walk logic, for the GDScript port (tests/run_tests.gd, tolerance 1e-6).
// node --experimental-strip-types client-godot/tools/gen-vectors.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { houseSlots, residentSpots, stepWalk } from '../../lib/neighborhood-walk.ts';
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
  return { residentSpots: residentSpotsByCount, generatedFrom: 'lib/neighborhood-walk.ts stepWalk, houseSlots, residentSpots; lib/place-kits.ts housePlot, plotReach, landmarkPieces', tolerance: 1e-6, nations, steps, walks };
}
const file = new URL('../tests/vectors.json', import.meta.url), text = `${JSON.stringify(vectors(), null, 1)}\n`;
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) { if (readFileSync(file, 'utf8') !== text) { console.error('tests/vectors.json is stale'); process.exit(1); } console.log('tests/vectors.json matches the TS'); }
  else { writeFileSync(file, text); console.log('wrote tests/vectors.json'); }
}
