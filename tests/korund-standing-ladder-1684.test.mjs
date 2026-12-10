/** #1684: Korund Standing ladder adds the docs §11.6 steps Party Member and Cadre (honorary) above Exemplary Worker.
 *  ARC on #1684: 0 → Worker, 1–2 → Good standing, 3–7 → Exemplary Worker, 8–14 → Party Member, 15+ → Cadre (honorary).
 *  Derived on read from the #737 Plan medal total only. Rides HARIMU_KORUND_STANDING_ENABLED. No new flag, no migration, honors only.
 *  Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  korundPlanStanding, korundStandingCadre, korundStandingCadreAt, korundStandingCopy, korundStandingExemplary, korundStandingExemplaryAt,
  korundStandingGood, korundStandingGoodAt, korundStandingLabel, korundStandingPartyMember, korundStandingPartyMemberAt, korundStandingWorker,
} from '../lib/korund-standing-rules.ts';
import { civicLadders } from '../lib/civic-rank-rules.ts';
import { aurelleRankThresholds } from '../lib/aurelle-rank-rules.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const WEEK = 50400;
const RULES = 'lib/korund-standing-rules.ts';

test('ARC table: 0 Worker, 1–2 Good standing, 3–7 Exemplary Worker, 8–14 Party Member, 15+ Cadre (honorary)', () => {
  assert.equal(korundStandingGoodAt, 1);
  assert.equal(korundStandingExemplaryAt, 3);
  assert.equal(korundStandingPartyMemberAt, 8);
  assert.equal(korundStandingCadreAt, 15);
  assert.equal(korundStandingPartyMember, 'Party Member');
  assert.equal(korundStandingCadre, 'Cadre (honorary)');
  const table = [
    [0, korundStandingWorker], [1, korundStandingGood], [2, korundStandingGood],
    [3, korundStandingExemplary], [7, korundStandingExemplary],
    [8, korundStandingPartyMember], [14, korundStandingPartyMember],
    [15, korundStandingCadre], [16, korundStandingCadre], [40, korundStandingCadre], [1000, korundStandingCadre],
  ];
  for (const [total, label] of table) assert.equal(korundStandingLabel(total), label, `${total} medals`);
});

test('boundaries 0/1, 2/3, 7/8 and 14/15 each flip exactly once', () => {
  const pairs = [
    [0, 1, korundStandingWorker, korundStandingGood],
    [2, 3, korundStandingGood, korundStandingExemplary],
    [7, 8, korundStandingExemplary, korundStandingPartyMember],
    [14, 15, korundStandingPartyMember, korundStandingCadre],
  ];
  for (const [below, at, lower, upper] of pairs) {
    assert.equal(korundStandingLabel(below), lower, `${below} medals`);
    assert.equal(korundStandingLabel(at), upper, `${at} medals`);
  }
});

test('no demotion: the label never goes down as the medal total rises, and a later medal inside a band does not raise', () => {
  const order = [korundStandingWorker, korundStandingGood, korundStandingExemplary, korundStandingPartyMember, korundStandingCadre];
  let last = 0;
  for (let total = 0; total <= 30; total += 1) {
    const index = order.indexOf(korundStandingLabel(total));
    assert.equal(index >= last, true, `${total} medals went down the ladder`);
    last = index;
  }
  const at = (total, lastWeek) => korundPlanStanding({ total, lastWeek });
  assert.deepEqual(at(8, true), { label: 'Party Member', score: 8, raised: true });
  assert.deepEqual(at(9, true), { label: 'Party Member', score: 9, raised: false });
  assert.deepEqual(at(15, true), { label: 'Cadre (honorary)', score: 15, raised: true });
  assert.deepEqual(at(16, true), { label: 'Cadre (honorary)', score: 16, raised: false });
  assert.equal(at(15, false).raised, false, 'an older medal does not raise again');
  assert.equal(korundStandingCopy.line('Cadre (honorary)'), 'Standing: Cadre (honorary)');
});

test('Kindle and Aurelle ladders are unchanged by the Korund ladder', () => {
  assert.deepEqual(civicLadders.kindle.map((step) => step.rank), ['Resident', 'Citizen', 'Emberwarden', 'Leading Citizen']);
  assert.equal('korund' in civicLadders, false);
  assert.deepEqual(aurelleRankThresholds.map((step) => step.key), ['commoner', 'freeholder', 'knight', 'baron']);
});

async function setup(t, { standing = true } = {}) {
  const r = await localRuntime(); t.after(() => r.close());
  await r.db.prepare("UPDATE citizens SET nation_id='korund'").run(); await r.call('world', null);
  r.setFixtureEnv('HARIMU_KORUND_MEDALS_ENABLED', 'true');
  if (standing) r.setFixtureEnv('HARIMU_KORUND_STANDING_ENABLED', 'true');
  const epoch = Number((await r.db.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first()).epoch_seconds);
  return { r, epoch };
}
async function settle(r, user, at, shifts) {
  for (let i = 0; i < shifts; i++) {
    const id = randomUUID(), iso = new Date((at + i) * 1000).toISOString();
    await r.db.prepare('INSERT INTO work_shifts VALUES (?,?,?,?,?,?,?,?,?)').bind(id, user, 'aurelle-food-estate', 'Korund fixture', '4 state food', 4, iso, iso, iso).run();
    await r.db.prepare('INSERT INTO korund_settlements(shift_id,clerk_user_id,wage_minor,food_output,settled_at) VALUES (?,?,800,4,?)').bind(id, user, at + i).run();
  }
}
const earnWeek = (r, epoch, week) => Promise.all([settle(r, 'alice', epoch + week * WEEK + 100, 2), settle(r, 'bob', epoch + week * WEEK + 200, 8)]);
const citizen = async (r) => (await r.call('citizen', 'alice')).data;

test('flag on: the citizen read climbs to Party Member at 8 medals and Cadre (honorary) at 15, and citizens.standing is not written', async (t) => {
  const { r, epoch } = await setup(t);
  const expected = (total) => total >= 15 ? 'Cadre (honorary)' : total >= 8 ? 'Party Member' : total >= 3 ? 'Exemplary Worker' : total >= 1 ? 'Good standing' : 'Worker';
  for (let week = 0; week < 16; week += 1) {
    await earnWeek(r, epoch, week);
    r.setNow((epoch + (week + 1) * WEEK + 100) * 1000);
    const total = week + 1;
    const standing = (await citizen(r)).korundPlan.planStanding;
    assert.equal(standing.score, total, `week ${week}`);
    assert.equal(standing.label, expected(total), `${total} medals`);
  }
  assert.equal((await r.db.prepare("SELECT standing FROM citizens WHERE clerk_user_id='alice'").first()).standing, 'Good standing');
});

test('flag off: the citizen read has no planStanding, even with 16 medals', async (t) => {
  const { r, epoch } = await setup(t, { standing: false });
  for (let week = 0; week < 16; week += 1) await earnWeek(r, epoch, week);
  r.setNow((epoch + 16 * WEEK + 100) * 1000);
  const row = (await citizen(r)).korundPlan;
  assert.equal('planStanding' in row, false);
});

test('mutants die: shifting each new boundary by one, and dropping a new step (mutantTree copies only, never lib/)', () => {
  const boundaries = 'boundaries 0/1, 2/3, 7/8 and 14/15';
  const table = 'ARC table';
  const cadreLine = '  if (total >= korundStandingCadreAt) return korundStandingCadre;\n';
  const partyLine = '  if (total >= korundStandingPartyMemberAt) return korundStandingPartyMember;\n';
  const cases = [
    { name: 'Party Member boundary down (8 → 7)', find: 'export const korundStandingPartyMemberAt = 8;', replace: 'export const korundStandingPartyMemberAt = 7;', pattern: boundaries },
    { name: 'Party Member boundary up (8 → 9)', find: 'export const korundStandingPartyMemberAt = 8;', replace: 'export const korundStandingPartyMemberAt = 9;', pattern: boundaries },
    { name: 'Cadre boundary down (15 → 14)', find: 'export const korundStandingCadreAt = 15;', replace: 'export const korundStandingCadreAt = 14;', pattern: boundaries },
    { name: 'Cadre boundary up (15 → 16)', find: 'export const korundStandingCadreAt = 15;', replace: 'export const korundStandingCadreAt = 16;', pattern: boundaries },
    { name: 'Cadre step dropped', find: cadreLine, replace: '', pattern: boundaries },
    { name: 'Party Member step dropped', find: partyLine, replace: '', pattern: boundaries },
    { name: 'Cadre and Party Member checks swapped', find: cadreLine + partyLine, replace: partyLine + cadreLine, pattern: table },
    { name: 'Cadre label drops "(honorary)"', find: "korundStandingCadre = 'Cadre (honorary)';", replace: "korundStandingCadre = 'Cadre';", pattern: table },
  ];
  const tree = mutantTree();
  const killed = [];
  try {
    for (const c of cases) {
      const src = readFileSync(new URL(`../${RULES}`, import.meta.url), 'utf8');
      assert.equal(src.split(c.find).length - 1, 1, `${c.name}: find string matches once`);
      const restore = tree.mutate(RULES, c.find, c.replace);
      try {
        const result = tree.run(['tests/korund-standing-ladder-1684.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.name}):\n${result.stdout}\n${result.stderr}`);
        killed.push(c.name);
      } finally { restore(); }
    }
  } finally {
    tree.close();
  }
  assert.equal(killed.length, cases.length);
});
