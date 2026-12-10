/** #1700 (ARC on #1700, docs §12.4 "Currency Confidence … falls with … sanctions"): in-force embargoes (−5 each) and targeted goods sanctions (−3 each) imposed ON Aurelle lower Crown Currency
 *  Confidence at read time, combined cap −15, separate from the −30 lost-war cap. Dedicated flag HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED (GRAY 128) ANDed with HARIMU_CROWN_DEBASEMENT_ENABLED
 *  and each measure's own flag. Overlap option B: a sanction counts 0 where an embargo counted here covers its pair. Confidence only; derived on read; no migration. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import {
  crownConfidenceWithSanctions, crownSanctionConfidencePoints, SANCTION_CONFIDENCE_CAP, SANCTION_EMBARGO_CONFIDENCE_DROP, SANCTION_TARGETED_CONFIDENCE_DROP,
} from '../lib/crown-sanction-confidence-rules.ts';
import {
  CROWN_SANCTION_CONFIDENCE_FLAG, crownEmbargoConfidenceCounted, crownSanctionConfidenceGates, crownTargetedSanctionConfidenceCounted,
} from '../lib/crown-sanction-confidence.ts';
import { crownConfig } from '../lib/crown-debasement-rules.ts';

const tickSeconds = 7200;
const bothGates = { embargoes: true, sanctions: true };

test('#1700 curve: −5 per embargo, −3 per sanction, combined term capped at −15, clamped 0–100, never positive', () => {
  assert.equal(SANCTION_EMBARGO_CONFIDENCE_DROP, 5);
  assert.equal(SANCTION_TARGETED_CONFIDENCE_DROP, 3);
  assert.equal(SANCTION_CONFIDENCE_CAP, 15);
  assert.equal(crownSanctionConfidencePoints({ embargoes: 1 }), -5);
  assert.equal(crownSanctionConfidencePoints({ sanctions: 1 }), -3);
  assert.equal(crownSanctionConfidencePoints({ embargoes: 2 }), -10);
  assert.equal(crownSanctionConfidencePoints({ embargoes: 3 }), -15);
  assert.equal(crownSanctionConfidencePoints({ embargoes: 4 }), -15, 'four embargoes are capped at −15');
  assert.equal(crownSanctionConfidencePoints({ embargoes: 3, sanctions: 2 }), -15, 'embargoes plus sanctions stay at −15');
  assert.equal(crownSanctionConfidencePoints({ embargoes: 2, sanctions: 2 }), -15, 'raw −16 is capped at −15');
  assert.equal(crownSanctionConfidencePoints({ embargoes: 2, sanctions: 1 }), -13);
  assert.equal(crownSanctionConfidencePoints({ sanctions: 5 }), -15);
  assert.equal(crownSanctionConfidencePoints({}), 0);
  assert.equal(Object.is(crownSanctionConfidencePoints({}), 0), true, 'no −0');
  assert.equal(crownSanctionConfidencePoints({ embargoes: -2, sanctions: 1.5 }), 0);
  assert.equal(crownConfidenceWithSanctions(100, { embargoes: 1 }), 95);
  assert.equal(crownConfidenceWithSanctions(100, { embargoes: 3 }), 85);
  assert.equal(crownConfidenceWithSanctions(100, { embargoes: 3, sanctions: 3 }), 85);
  assert.equal(crownConfidenceWithSanctions(100, { sanctions: 2 }), 94);
  assert.equal(crownConfidenceWithSanctions(10, { embargoes: 3 }), 0, 'floored at 0');
  assert.equal(crownConfidenceWithSanctions(4, { embargoes: 1 }), 0);
  assert.equal(crownConfidenceWithSanctions(200, { embargoes: 1 }), 95, 'clamped to 100 first');
  assert.equal(crownConfidenceWithSanctions(-5, { embargoes: 1 }), 0);
  assert.equal(crownConfidenceWithSanctions(Number.NaN, { embargoes: 1 }), 95);
  for (let e = 0; e <= 5; e++) for (let s = 0; s <= 5; s++) assert.ok(crownConfidenceWithSanctions(100, { embargoes: e, sanctions: s }) <= 100 && crownConfidenceWithSanctions(100, { embargoes: e, sanctions: s }) >= 85);
});

test('#1700 gates: the new flag, debasement and each measure flag are ANDed; neither measure counted gives no gates', () => {
  const all = { [CROWN_SANCTION_CONFIDENCE_FLAG]: 'true', HARIMU_CROWN_DEBASEMENT_ENABLED: 'true', HARIMU_EMBARGO_ENABLED: 'true', HARIMU_TARGETED_SANCTIONS_ENABLED: 'true' };
  assert.deepEqual(crownSanctionConfidenceGates(all), { embargoes: true, sanctions: true });
  assert.equal(CROWN_SANCTION_CONFIDENCE_FLAG, 'HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED');
  for (const off of [CROWN_SANCTION_CONFIDENCE_FLAG, 'HARIMU_CROWN_DEBASEMENT_ENABLED']) {
    const env = { ...all, [off]: 'false' };
    assert.equal(crownEmbargoConfidenceCounted(env), false, `embargoes need ${off}`);
    assert.equal(crownTargetedSanctionConfidenceCounted(env), false, `sanctions need ${off}`);
    assert.equal(crownSanctionConfidenceGates(env), undefined);
  }
  const noEmbargo = { ...all, HARIMU_EMBARGO_ENABLED: 'false' };
  assert.equal(crownEmbargoConfidenceCounted(noEmbargo), false);
  assert.equal(crownTargetedSanctionConfidenceCounted(noEmbargo), true);
  assert.deepEqual(crownSanctionConfidenceGates(noEmbargo), { embargoes: false, sanctions: true });
  const noSanctions = { ...all, HARIMU_TARGETED_SANCTIONS_ENABLED: 'false' };
  assert.equal(crownEmbargoConfidenceCounted(noSanctions), true);
  assert.equal(crownTargetedSanctionConfidenceCounted(noSanctions), false);
  assert.deepEqual(crownSanctionConfidenceGates(noSanctions), { embargoes: true, sanctions: false });
  assert.equal(crownSanctionConfidenceGates({}), undefined);
  assert.equal(crownSanctionConfidenceGates({ [CROWN_SANCTION_CONFIDENCE_FLAG]: 'true', HARIMU_CROWN_DEBASEMENT_ENABLED: 'true' }), undefined, 'the new flag alone, with neither measure on, counts nothing');
});

const setFlags = (r, { on = true, debasement = true, embargo = true, sanctions = true, stability = false } = {}) => {
  r.setFixtureEnv(CROWN_SANCTION_CONFIDENCE_FLAG, on ? 'true' : undefined);
  r.setFixtureEnv('HARIMU_CROWN_DEBASEMENT_ENABLED', debasement ? 'true' : undefined);
  r.setFixtureEnv('HARIMU_EMBARGO_ENABLED', embargo ? 'true' : undefined);
  r.setFixtureEnv('HARIMU_TARGETED_SANCTIONS_ENABLED', sanctions ? 'true' : undefined);
  r.setFixtureEnv('HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED', stability ? 'true' : undefined);
};

const insertDecree = async (r, { id, year, at, confidenceAfter }) => {
  await r.db.prepare('INSERT INTO crown_decrees (id,request_id,game_year,percent_bp,parity_before,parity_after,confidence_before,confidence_after,decreed_by,decreed_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, `req-${id}`.padEnd(12, 'x'), year, 1000, 1000, 1100, crownConfig.baselineConfidence, confidenceAfter, 'Monarch', at).run();
};
const insertSanction = async (r, { id, actor, target = 'aurelle', at, liftedAt }) => {
  const pair = [actor, target].sort().join(':');
  const lifted = liftedAt ?? null;
  await r.db.prepare('INSERT INTO goods_sanctions (id,request_id,pair_key,actor_nation,target_nation,goods,proposed_by,proposed_at,status,decided_at,imposed_at,lifted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, `req-${id}`.padEnd(12, 'x'), pair, actor, target, ',wood,', 'AI', at, lifted == null ? 'in_force' : 'lifted', at, at, lifted).run();
};
const insertEmbargo = async (r, { id, actor, target = 'aurelle', at, liftedAt }) => {
  const pair = [actor, target].sort().join(':');
  const lifted = liftedAt ?? null;
  await r.db.prepare('INSERT INTO embargoes (id,request_id,pair_key,actor_nation,target_nation,proposed_by,proposed_at,status,decided_at,imposed_at,lifted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, `req-${id}`.padEnd(12, 'x'), pair, actor, target, 'AI', at, lifted == null ? 'in_force' : 'lifted', at, at, lifted).run();
};
const insertAurelleLoss = async (r, { id, at }) => {
  await r.db.prepare('INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(`w-${id}`, `rw-${id}`, 'aurelle:kindle', 'kindle', 'aurelle', '', 'AI', at, at + 172800, at, 'treaty').run();
  await r.db.prepare('INSERT INTO war_end_terms (id,request_id,war_id,kind,proposer_nation,other_nation,squares_json,proposed_at,status,decided_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, `re-${id}`, `w-${id}`, 'surrender', 'aurelle', 'kindle', null, at, 'enacted', at).run();
};

const spySql = async (r, fn) => {
  const seen = [];
  const prepare = r.db.prepare.bind(r.db);
  r.db.prepare = (sql, ...rest) => { seen.push(String(sql)); return prepare(sql, ...rest); };
  try { return { value: await fn(), seen }; } finally { r.db.prepare = prepare; }
};
const nationRow = async (r, nationId, tick = 1) => {
  const row = await r.db.prepare('SELECT nation_id,tick,stability,unrest,inputs_json,breakdown_json FROM nation_stability_scores WHERE nation_id=? AND tick=?').bind(nationId, tick).first();
  return row && { ...row, inputs: JSON.parse(row.inputs_json), breakdown: JSON.parse(row.breakdown_json) };
};
const previewTick = async (r) => {
  const preview = await r.call('world', null);
  return { epoch: preview.data.simulation.clock.epochSeconds, tickAt: preview.data.simulation.clock.epochSeconds + tickSeconds };
};
const aurelleScore = (world) => world.data.simulation.stability.find((row) => row.nationId === 'aurelle');
const mintAt = async (r, at, gates = bothGates, warLoss = false) => {
  const crown = await r.importModule('lib/crown-debasement.ts');
  return (await crown.readCrownMint(r.db, at, { sanctions: gates, ...(warLoss ? { warLoss: true } : {}) })).currencyConfidence;
};
const readsMeasuresAgainstAurelle = (seen) => seen.some((sql) => /SELECT actor_nation FROM (embargoes|goods_sanctions) WHERE target_nation='aurelle'/i.test(sql));

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1700 values: one embargo −5, one targeted sanction −3, both nations −10 / −6; stored decree Confidence is unchanged; plan panel and Stability agree (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      await r.db.prepare("UPDATE citizens SET nation_id='aurelle'").run();
      const { epoch } = await previewTick(r);
      const now = epoch + 100;
      assert.equal(await mintAt(r, now), 100);
      await insertEmbargo(r, { id: 'e-k', actor: 'kindle', at: epoch + 1 });
      assert.equal(await mintAt(r, now), 95, 'one embargo −5');
      r.setNow(now * 1000);
      assert.equal((await r.call('citizen', 'alice')).data.aurellePlan.mint.currencyConfidence, 95, 'the plan panel route shows the term');
      await insertEmbargo(r, { id: 'e-o', actor: 'korund', at: epoch + 2 });
      assert.equal(await mintAt(r, now), 90, 'two embargoes −10');
      const crown = await r.importModule('lib/crown-debasement.ts');
      assert.equal((await crown.readCrownMint(r.db, now, { sanctions: bothGates })).lastDecree, null, 'nothing is written to the decree history');
      await insertDecree(r, { id: 'd-90', year: 1, at: epoch, confidenceAfter: 90 });
      const mint = await crown.readCrownMint(r.db, now, { sanctions: bothGates });
      assert.equal(mint.currencyConfidence, 80);
      assert.equal(mint.lastDecree.confidenceAfter, 90, 'stored decree Confidence is unchanged');
    } finally { await r.close(); }
  });

  test(`#1700 values: a targeted sanction alone costs −3 each, two sanctions −6, with no embargo on those pairs (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      const { epoch } = await previewTick(r);
      const now = epoch + 100;
      await insertSanction(r, { id: 's-k', actor: 'kindle', at: epoch + 1 });
      assert.equal(await mintAt(r, now), 97, 'one sanction −3');
      await insertSanction(r, { id: 's-o', actor: 'korund', at: epoch + 2 });
      assert.equal(await mintAt(r, now), 94, 'two sanctions −6');
    } finally { await r.close(); }
  });

  test(`#1700 overlap: a sanction counts 0 where a counted embargo covers its pair, and in full where it does not (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      const { epoch } = await previewTick(r);
      const now = epoch + 100;
      await insertSanction(r, { id: 's-k', actor: 'kindle', at: epoch + 1 });
      await insertEmbargo(r, { id: 'e-k', actor: 'kindle', at: epoch + 1 });
      assert.equal(await mintAt(r, now), 95, 'embargo −5 and the same-pair sanction 0');
      await insertSanction(r, { id: 's-o', actor: 'korund', at: epoch + 2 });
      assert.equal(await mintAt(r, now), 92, 'a sanction from the other pair counts in full: −5 −3');
      assert.equal(await mintAt(r, now, { embargoes: false, sanctions: true }), 94, 'embargo gate off: no embargo is counted, so both sanctions count in full');
      assert.equal(await mintAt(r, now, { embargoes: true, sanctions: false }), 95, 'sanction gate off: only the embargo counts');
      // An embargo Aurelle imposes is not counted here, so it must not zero a sanction against Aurelle: a pair is never charged by neither.
      const r2 = await localRuntime({ backend });
      try {
        setFlags(r2);
        const e2 = await previewTick(r2);
        await insertEmbargo(r2, { id: 'a-k', actor: 'aurelle', target: 'kindle', at: e2.epoch + 1 });
        await insertSanction(r2, { id: 'k-a', actor: 'kindle', at: e2.epoch + 1 });
        assert.equal(await mintAt(r2, e2.epoch + 100), 97, 'the Aurelle-imposed embargo is not counted, so the Kindle sanction counts in full');
      } finally { await r2.close(); }
    } finally { await r.close(); }
  });

  test(`#1700 same-imposer overlap (ARC on #1709): X embargoes Aurelle and Y sanctions Aurelle, Y's sanction counts in full; X embargoes plus X sanctions, X's sanction counts 0 (${backend})`, async () => {
    const cross = await localRuntime({ backend });
    const same = await localRuntime({ backend });
    try {
      setFlags(cross);
      setFlags(same);
      const cx = await previewTick(cross);
      await insertEmbargo(cross, { id: 'e-k', actor: 'kindle', at: cx.epoch + 1 }); // X = kindle
      await insertSanction(cross, { id: 's-o', actor: 'korund', at: cx.epoch + 1 }); // Y = korund
      assert.equal(await mintAt(cross, cx.epoch + 100), 92, 'X embargo −5 and Y sanction −3 in full');
      const cs = await previewTick(same);
      await insertEmbargo(same, { id: 'e-k', actor: 'kindle', at: cs.epoch + 1 });
      await insertSanction(same, { id: 's-k', actor: 'kindle', at: cs.epoch + 1 });
      assert.equal(await mintAt(same, cs.epoch + 100), 95, 'X embargo −5 and X sanction 0');
    } finally { await cross.close(); await same.close(); }
  });

  test(`#1700 overlap: with HARIMU_EMBARGO_ENABLED off through the routes the sanction counts in full even though an embargo row exists (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r, { embargo: false, stability: true });
      await r.db.prepare("UPDATE citizens SET nation_id='aurelle'").run();
      const { epoch, tickAt } = await previewTick(r);
      await insertEmbargo(r, { id: 'e-k', actor: 'kindle', at: epoch + 1 });
      await insertSanction(r, { id: 's-k', actor: 'kindle', at: epoch + 1 });
      r.setNow((tickAt + 5) * 1000);
      const world = await r.call('world', null);
      assert.equal(world.status, 200);
      assert.equal((await nationRow(r, 'aurelle')).inputs.crownConfidence, 97, 'Stability input: the embargo is not counted, the sanction is');
      assert.equal((await r.call('citizen', 'alice')).data.aurellePlan.mint.currencyConfidence, 97);
    } finally { await r.close(); }
  });

  test(`#1700 only the target side counts: measures Aurelle imposes and measures between other nations are ignored (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      const { epoch } = await previewTick(r);
      const now = epoch + 100;
      await insertEmbargo(r, { id: 'a-k', actor: 'aurelle', target: 'kindle', at: epoch + 1 });
      await insertSanction(r, { id: 'a-o', actor: 'aurelle', target: 'korund', at: epoch + 1 });
      await insertEmbargo(r, { id: 'k-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
      await insertSanction(r, { id: 'o-k', actor: 'korund', target: 'kindle', at: epoch + 1 });
      assert.equal(await mintAt(r, now), 100, 'nothing against Aurelle: no term');
    } finally { await r.close(); }
  });

  test(`#1700 as-of bounds: imposed_at ≤ at counts, lifted_at ≤ at stops, no decay (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      const { epoch } = await previewTick(r);
      const imposed = epoch + 10, lifted = epoch + 50;
      await insertEmbargo(r, { id: 'e-k', actor: 'kindle', at: imposed, liftedAt: lifted });
      await insertSanction(r, { id: 's-o', actor: 'korund', at: imposed, liftedAt: lifted });
      assert.equal(await mintAt(r, imposed - 1), 100, 'before imposed_at: nothing');
      assert.equal(await mintAt(r, imposed), 92, 'at imposed_at: counts');
      assert.equal(await mintAt(r, lifted - 1), 92, 'no decay while in force');
      assert.equal(await mintAt(r, lifted), 100, 'at lifted_at: no longer counts');
      assert.equal(await mintAt(r, lifted + 1000), 100);
      const crown = await r.importModule('lib/crown-debasement.ts');
      assert.equal(await crown.readCrownConfidenceAt(r.db, imposed - 1, { sanctions: bothGates }), 100);
      assert.equal(await crown.readCrownConfidenceAt(r.db, imposed, { sanctions: bothGates }), 92);
      assert.equal(await crown.readCrownConfidenceAt(r.db, lifted - 1, { sanctions: bothGates }), 92);
      assert.equal(await crown.readCrownConfidenceAt(r.db, lifted, { sanctions: bothGates }), 100);
      await insertEmbargo(r, { id: 'e-late', actor: 'korund', at: lifted + 100 });
      assert.equal(await mintAt(r, lifted + 99), 100, 'a measure imposed after the as-of time is ignored');
    } finally { await r.close(); }
  });

  test(`#1700 cap: the combined term never exceeds −15, even with defensive duplicate historical rows; the −30 war-loss cap is separate (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      const { epoch } = await previewTick(r);
      const now = epoch + 100;
      // The live-per-direction unique index allows only two simultaneous embargoes on Aurelle; rows that are lifted after `now` are still in force as of `now`, so seed four.
      for (const [i, actor] of ['kindle', 'korund', 'kindle', 'korund'].entries()) await insertEmbargo(r, { id: `e${i}`, actor, at: epoch + 1 + i, liftedAt: epoch + 1000 + i });
      assert.equal(await mintAt(r, now), 85, 'four embargoes are capped at −15');
      for (let i = 0; i < 4; i++) await insertAurelleLoss(r, { id: `loss${i}`, at: epoch + 1 + i });
      assert.equal(await mintAt(r, now, bothGates, true), 55, 'war-loss −30 (own cap) and sanctions −15 (own cap) stack: 100 − 30 − 15');
    } finally { await r.close(); }
  });

  test(`#1700 composition: applied after war losses, floored at 0, never raises Confidence (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      const { epoch } = await previewTick(r);
      const now = epoch + 100;
      await insertDecree(r, { id: 'd-90', year: 1, at: epoch, confidenceAfter: 90 });
      await insertAurelleLoss(r, { id: 'loss1', at: epoch + 1 });
      await insertEmbargo(r, { id: 'e-k', actor: 'kindle', at: epoch + 1 });
      assert.equal(await mintAt(r, now, bothGates, true), 75, '90 − 10 (war) − 5 (embargo)');
      assert.equal(await mintAt(r, now, bothGates, false), 85, 'war-loss flag off: 90 − 5');
      await insertDecree(r, { id: 'd-3', year: 2, at: epoch + 2, confidenceAfter: 3 });
      assert.equal(await mintAt(r, now), 0, 'floored at 0');
      assert.ok(await mintAt(r, now) >= 0 && await mintAt(r, now) <= 100);
    } finally { await r.close(); }
  });

  test(`#1700 Stability input: the #1506 currency term reads the as-of sanctions Confidence at the tick (${backend})`, async () => {
    const on = await localRuntime({ backend });
    const decreeOnly = await localRuntime({ backend });
    try {
      setFlags(on, { stability: true });
      setFlags(decreeOnly, { on: false, stability: true });
      const pOn = await previewTick(on);
      const pOff = await previewTick(decreeOnly);
      for (const [r, p] of [[on, pOn], [decreeOnly, pOff]]) await insertDecree(r, { id: 'd-85', year: 1, at: p.epoch, confidenceAfter: 85 });
      await insertEmbargo(on, { id: 'e-k', actor: 'kindle', at: pOn.epoch + 1 });
      await insertSanction(on, { id: 's-o', actor: 'korund', at: pOn.tickAt });
      await insertEmbargo(on, { id: 'e-late', actor: 'korund', at: pOn.tickAt + 1 });
      await insertEmbargo(on, { id: 'e-lifted', actor: 'korund', at: pOn.epoch + 1, liftedAt: pOn.epoch + 5 });
      on.setNow((pOn.tickAt + 5) * 1000);
      decreeOnly.setNow((pOff.tickAt + 5) * 1000);
      const world = await on.call('world', null);
      const baseWorld = await decreeOnly.call('world', null);
      assert.equal(world.status, 200);
      const baseRow = await nationRow(decreeOnly, 'aurelle');
      const row = await nationRow(on, 'aurelle');
      assert.equal(baseRow.inputs.crownConfidence, 85);
      assert.deepEqual(baseRow.breakdown.stability.find((item) => item.input === 'currency'), { input: 'currency', points: -1, detail: 'Crown Currency Confidence 85/100' });
      assert.equal(row.inputs.crownConfidence, 77, '85 − 5 (embargo) − 3 (korund sanction at the tick); the later and the lifted embargo are ignored');
      assert.deepEqual(row.breakdown.stability.find((item) => item.input === 'currency'), { input: 'currency', points: -2, detail: 'Crown Currency Confidence 77/100' });
      assert.equal(row.stability, baseRow.stability - 1);
      assert.equal(aurelleScore(world).stability, row.stability);
      for (const nationId of ['kindle', 'korund']) assert.deepEqual((await nationRow(on, nationId)).inputs, (await nationRow(decreeOnly, nationId)).inputs, `${nationId} inputs are untouched`);
      assert.equal(row.unrest, baseRow.unrest, 'Confidence only: Unrest is untouched');
      assert.deepEqual(aurelleScore(baseWorld).nationId, 'aurelle');
    } finally { await on.close(); await decreeOnly.close(); }
  });

  test(`#1700 flag off: the new flag off leaves the plan panel and Stability byte-identical and reads neither table (${backend})`, async () => {
    const baseline = await localRuntime({ backend });
    const off = await localRuntime({ backend });
    try {
      for (const r of [baseline, off]) { setFlags(r, { on: false, stability: true }); await r.db.prepare("UPDATE citizens SET nation_id='aurelle'").run(); }
      const bp = await previewTick(baseline);
      baseline.setNow((bp.tickAt + 5) * 1000);
      const { value: baseWorld, seen: baseSeen } = await spySql(baseline, () => baseline.call('world', null));
      const { value: baseCitizen, seen: baseCitizenSeen } = await spySql(baseline, () => baseline.call('citizen', 'alice'));
      const baseRow = await nationRow(baseline, 'aurelle');

      const p = await previewTick(off);
      await insertEmbargo(off, { id: 'e-k', actor: 'kindle', at: p.epoch + 1 });
      await insertSanction(off, { id: 's-o', actor: 'korund', at: p.epoch + 1 });
      off.setNow((p.tickAt + 5) * 1000);
      const { value: world, seen } = await spySql(off, () => off.call('world', null));
      const { value: citizen, seen: citizenSeen } = await spySql(off, () => off.call('citizen', 'alice'));
      assert.deepEqual(await nationRow(off, 'aurelle'), baseRow);
      assert.deepEqual(aurelleScore(world), aurelleScore(baseWorld));
      assert.deepEqual(citizen.data.aurellePlan.mint, baseCitizen.data.aurellePlan.mint);
      assert.equal(baseCitizen.data.aurellePlan.mint.currencyConfidence, 100);
      assert.equal(readsMeasuresAgainstAurelle([...seen, ...citizenSeen]), false, 'the measures against Aurelle are not read');
      assert.deepEqual([...seen, ...citizenSeen].sort(), [...baseSeen, ...baseCitizenSeen].sort(), 'the SQL issued is exactly the flag-off baseline: no extra reads');
      const crown = await off.importModule('lib/crown-debasement.ts');
      const { value, seen: directSeen } = await spySql(off, () => crown.readCrownMint(off.db, p.epoch + 100, {}));
      assert.equal(value.currencyConfidence, 100);
      assert.equal(readsMeasuresAgainstAurelle(directSeen), false);
    } finally { await baseline.close(); await off.close(); }
  });

  test(`#1700 each ANDed gate off on its own: byte-identical to the baseline without those rows, and that table is not read (${backend})`, async () => {
    // [flags that go off, rows that must then be invisible, tables that must not be read]
    const cases = [
      { name: 'EMBARGO_ENABLED off', flags: { embargo: false }, rows: ['embargo'], expect: 94, notRead: /embargoes/i },
      { name: 'TARGETED_SANCTIONS_ENABLED off', flags: { sanctions: false }, rows: ['sanction'], expect: 95, notRead: /goods_sanctions/i },
      { name: 'CROWN_DEBASEMENT_ENABLED off', flags: { debasement: false }, rows: ['embargo', 'sanction'], expect: 100, notRead: /embargoes|goods_sanctions/i },
    ];
    for (const c of cases) {
      const r = await localRuntime({ backend });
      try {
        setFlags(r, { ...c.flags, stability: true });
        await r.db.prepare("UPDATE citizens SET nation_id='aurelle'").run();
        const { epoch, tickAt } = await previewTick(r);
        await insertEmbargo(r, { id: 'e-k', actor: 'kindle', at: epoch + 1 });
        await insertSanction(r, { id: 's-o', actor: 'korund', at: epoch + 1 });
        await insertSanction(r, { id: 's-k', actor: 'kindle', at: epoch + 1 });
        r.setNow((tickAt + 5) * 1000);
        const { value: world, seen } = await spySql(r, () => r.call('world', null));
        const { value: citizen, seen: citizenSeen } = await spySql(r, () => r.call('citizen', 'alice'));
        assert.equal(world.status, 200, c.name);
        const row = await nationRow(r, 'aurelle');
        const all = [...seen, ...citizenSeen];
        // The term only reads its own SQL: the measure's table is queried with target_nation='aurelle' only by this feature.
        assert.equal(all.some((sql) => /SELECT actor_nation FROM (embargoes|goods_sanctions) WHERE target_nation='aurelle'/i.test(sql) && c.notRead.test(sql)), false, `${c.name}: that table is not read`);
        if (c.flags.debasement === false) {
          assert.equal(row.inputs.crownConfidence, undefined, `${c.name}: no Confidence input at all`);
          assert.equal(citizen.data.aurellePlan?.mint, undefined);
        } else {
          assert.equal(row.inputs.crownConfidence, c.expect, c.name);
          assert.equal(citizen.data.aurellePlan.mint.currencyConfidence, c.expect, c.name);
        }
        void world;
      } finally { await r.close(); }
    }
  });
}

test('#1700 missing embargoes or goods_sanctions tables count 0 (including the Postgres 42P01 shape)', async () => {
  const r = await localRuntime();
  try {
    const { readCrownMint, readCrownConfidenceAt } = await r.importModule('lib/crown-debasement.ts');
    const missing = async (error, tables) => {
      const db = {
        prepare(sql) {
          const thrower = { bind() { return this; }, first: async () => { throw error; }, all: async () => { throw error; }, catch(fn) { return Promise.reject(error).catch(fn); } };
          if (tables.some((t) => new RegExp(t, 'i').test(sql))) return thrower;
          return { bind() { return this; }, first: async () => null, all: async () => ({ results: [] }) };
        },
      };
      assert.equal((await readCrownMint(db, 1_000, { sanctions: bothGates })).currencyConfidence, 100);
      assert.equal(await readCrownConfidenceAt(db, 1_000, { sanctions: bothGates }), 100);
    };
    for (const tables of [['embargoes'], ['goods_sanctions'], ['embargoes', 'goods_sanctions']]) {
      await missing(Object.assign(new Error('no such table: embargoes'), { code: 'SQLITE_ERROR' }), tables);
      await missing(Object.assign(new Error('relation "embargoes" does not exist'), { code: '42P01' }), tables);
    }
  } finally { await r.close(); }
});

test('#1700 mutants of the values, cap, overlap, gates, target side, as-of bounds and wiring are caught in a scratch tree', () => {
  const file = 'tests/crown-confidence-sanctions-1700.test.mjs';
  const rules = 'lib/crown-sanction-confidence-rules.ts';
  const reader = 'lib/crown-sanction-confidence.ts';
  const embargoGate = "flagOn(env, CROWN_SANCTION_CONFIDENCE_FLAG) && flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED') && flagOn(env, 'HARIMU_EMBARGO_ENABLED')";
  const sanctionGate = "flagOn(env, CROWN_SANCTION_CONFIDENCE_FLAG) && flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED') && flagOn(env, 'HARIMU_TARGETED_SANCTIONS_ENABLED')";
  const embargoSql = "SELECT actor_nation FROM embargoes WHERE target_nation='aurelle' AND imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)";
  const sanctionSql = "SELECT actor_nation FROM goods_sanctions WHERE target_nation='aurelle' AND imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)";
  const cases = [
    { file: rules, find: 'SANCTION_EMBARGO_CONFIDENCE_DROP = 5', replace: 'SANCTION_EMBARGO_CONFIDENCE_DROP = 4', pattern: '#1700 curve' },
    { file: rules, find: 'SANCTION_TARGETED_CONFIDENCE_DROP = 3', replace: 'SANCTION_TARGETED_CONFIDENCE_DROP = 2', pattern: '#1700 curve' },
    { file: rules, find: 'SANCTION_CONFIDENCE_CAP = 15', replace: 'SANCTION_CONFIDENCE_CAP = 16', pattern: '#1700 curve' },
    { file: rules, find: 'return Math.max(0, base + crownSanctionConfidencePoints(counts));', replace: 'return base + crownSanctionConfidencePoints(counts);', pattern: '#1700 curve' },
    { file: reader, find: 'sanctions: sanctionActors.filter((actor) => !covered.has(actor)).length', replace: 'sanctions: sanctionActors.length', pattern: '#1700 overlap: a sanction counts 0' },
    { file: reader, find: 'sanctions: sanctionActors.filter((actor) => !covered.has(actor)).length', replace: 'sanctions: sanctionActors.length - (covered.size > 0 ? sanctionActors.length : 0)', pattern: '#1700 same-imposer overlap' },
    { file: reader, find: 'gates.embargoes ? actors(db, embargoesSql, at)', replace: 'true ? actors(db, embargoesSql, at)', pattern: '#1700 each ANDed gate off' },
    { file: reader, find: 'gates.sanctions ? actors(db, sanctionsSql, at)', replace: 'true ? actors(db, sanctionsSql, at)', pattern: '#1700 each ANDed gate off' },
    { file: reader, find: embargoGate, replace: embargoGate.replace('flagOn(env, CROWN_SANCTION_CONFIDENCE_FLAG) && ', ''), pattern: '#1700 gates' },
    { file: reader, find: embargoGate, replace: embargoGate.replace("flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED') && ", ''), pattern: '#1700 gates' },
    { file: reader, find: embargoGate, replace: embargoGate.replace(" && flagOn(env, 'HARIMU_EMBARGO_ENABLED')", ''), pattern: '#1700 gates' },
    { file: reader, find: sanctionGate, replace: sanctionGate.replace('flagOn(env, CROWN_SANCTION_CONFIDENCE_FLAG) && ', ''), pattern: '#1700 gates' },
    { file: reader, find: sanctionGate, replace: sanctionGate.replace("flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED') && ", ''), pattern: '#1700 gates' },
    { file: reader, find: sanctionGate, replace: sanctionGate.replace(" && flagOn(env, 'HARIMU_TARGETED_SANCTIONS_ENABLED')", ''), pattern: '#1700 gates' },
    { file: reader, find: embargoSql, replace: embargoSql.replace("target_nation='aurelle'", "(target_nation='aurelle' OR actor_nation='aurelle')"), pattern: '#1700 only the target side counts' },
    { file: reader, find: sanctionSql, replace: sanctionSql.replace("target_nation='aurelle'", "(target_nation='aurelle' OR actor_nation='aurelle')"), pattern: '#1700 only the target side counts' },
    { file: reader, find: embargoSql, replace: embargoSql.replace('imposed_at<=?', 'imposed_at<?'), pattern: '#1700 as-of bounds' },
    { file: reader, find: embargoSql, replace: embargoSql.replace('lifted_at>?', 'lifted_at>=?'), pattern: '#1700 as-of bounds' },
    { file: reader, find: sanctionSql, replace: sanctionSql.replace('imposed_at<=?', 'imposed_at<?'), pattern: '#1700 as-of bounds' },
    { file: reader, find: sanctionSql, replace: sanctionSql.replace('lifted_at>?', 'lifted_at>=?'), pattern: '#1700 as-of bounds' },
    { file: 'lib/crown-debasement.ts', find: 'return sanctionCounts ? crownConfidenceWithSanctions(afterWar, sanctionCounts) : afterWar;', replace: 'return afterWar;', pattern: '#1700 as-of bounds' },
    { file: 'lib/crown-debasement.ts', find: 'currencyConfidence: sanctionCounts ? crownConfidenceWithSanctions(warLoss ? crownConfidenceWithWarLosses(stored, losses) : stored, sanctionCounts) :', replace: 'currencyConfidence:', pattern: '#1700 values: one embargo' },
    { file: 'lib/world-simulation.ts', find: ', sanctions: crownSanctionConfidenceGates(options.atlasEnv) })', replace: ' })', pattern: '#1700 Stability input' },
    { file: 'app/api/citizen/route.ts', find: ', sanctions: mintOn ? crownSanctionConfidenceGates(env) : undefined })', replace: ' })', pattern: '#1700 values: one embargo' },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find} -> ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
