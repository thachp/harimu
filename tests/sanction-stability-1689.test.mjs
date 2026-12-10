/** #1689: in-force targeted goods sanctions (#601) lower Stability on both sides (target −2, sanctioner −1, combined cap −4), a separate term from the #1526 embargo term.
 *  ARC on #1689, follow-up 7583478514: a sanction on a pair counts 0 only while the #1526 embargo term is charging that pair's embargo (HARIMU_EMBARGO_STABILITY_ENABLED and HARIMU_EMBARGO_ENABLED both on); the term itself needs HARIMU_TARGETED_SANCTIONS_ENABLED and HARIMU_EMBARGO_STABILITY_ENABLED. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { computeStability } from '../lib/stability.ts';
import {
  sanctionStabilityPoints, sanctionStabilityDetail,
  SANCTION_TARGET_STABILITY_DROP, SANCTION_SANCTIONER_STABILITY_DROP, SANCTION_STABILITY_CAP,
} from '../lib/sanction-stability-rules.ts';

const tickSeconds = 7200;
const nations = ['kindle', 'korund', 'aurelle'];
const sum = (terms) => terms.reduce((total, term) => total + term.points, 0);
const sanctionTerm = (row) => row.breakdown.stability.find((item) => item.input === 'sanctions');
const embargoTerm = (row) => row.breakdown.stability.find((item) => item.input === 'embargo');

test('#1689 curve: target −2, sanctioner −1, combined term capped at −4, never positive', () => {
  assert.equal(SANCTION_TARGET_STABILITY_DROP, 2);
  assert.equal(SANCTION_SANCTIONER_STABILITY_DROP, 1);
  assert.equal(SANCTION_STABILITY_CAP, 4);
  assert.equal(sanctionStabilityPoints({}), 0);
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: 1 }), -2, 'one sanction on the target');
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: 2 }), -4, 'two sanctions on the target reach the cap');
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: 3 }), -4, 'a third sanction on the target stays at −4');
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: 10 }), -4);
  assert.equal(sanctionStabilityPoints({ sanctionsWeImpose: 1 }), -1, 'the sanctioner pays −1');
  assert.equal(sanctionStabilityPoints({ sanctionsWeImpose: 2 }), -2);
  assert.equal(sanctionStabilityPoints({ sanctionsWeImpose: 4 }), -4, 'sanctioner cost reaches the cap at four');
  assert.equal(sanctionStabilityPoints({ sanctionsWeImpose: 5 }), -4, 'a fifth sanction we impose stays at −4');
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: 1, sanctionsWeImpose: 1 }), -3);
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: 2, sanctionsWeImpose: 1 }), -4, 'target and sanctioner cost share one cap');
  assert.equal(sanctionStabilityPoints({ sanctionsAgainstUs: -2, sanctionsWeImpose: 1.5 }), 0, 'invalid counts contribute 0');
  assert.ok(sanctionStabilityPoints({ sanctionsAgainstUs: 1 }) <= 0);
  assert.equal(sanctionStabilityDetail({ sanctionsAgainstUs: 1, sanctionsWeImpose: 1 }), 'Targeted sanctions: −2; Lost exports (our sanctions): −1');
  assert.equal(sanctionStabilityDetail({ sanctionsAgainstUs: 2, sanctionsWeImpose: 1 }), 'Targeted sanctions: −4; Lost exports (our sanctions): −1; capped at −4');
  assert.equal(sanctionStabilityDetail({}), '');
});

test('#1689 curve: a separate breakdown term with its own cap; the score stays in 0–100 and the breakdown sums exactly', () => {
  const score = computeStability({ sanctionsAgainstUs: 1, sanctionsWeImpose: 1 });
  assert.deepEqual(sanctionTerm(score), { input: 'sanctions', points: -3, detail: 'Targeted sanctions: −2; Lost exports (our sanctions): −1' });
  assert.equal(embargoTerm(score), undefined);
  assert.equal(score.stability, sum(score.breakdown.stability));
  assert.ok(!score.breakdown.unrest.some((item) => item.input === 'sanctions'), 'Stability only: no Unrest term');
  assert.equal(sanctionTerm(computeStability({})), undefined);
  const both = computeStability({ embargoesAgainstUs: 2, sanctionsAgainstUs: 3 });
  assert.equal(embargoTerm(both).points, -8, 'the embargo term and its −8 cap are unchanged');
  assert.equal(sanctionTerm(both).points, -4, 'the sanction term has its own −4 cap');
  assert.equal(both.stability, sum(both.breakdown.stability));
  // Clamp: with a base of 1 (3 ration cuts, 500 petitions), a −2 term is fitted to −1 so the score lands on 0, not below.
  const base = { citizens: 10, fed: 0, worked: 0, petitionBacklog: 500, rationCuts: 3 };
  assert.equal(computeStability(base).stability, 1);
  const floor = computeStability({ ...base, sanctionsAgainstUs: 1 });
  assert.equal(sanctionTerm(floor).points, -1);
  assert.equal(floor.stability, 0);
  assert.equal(floor.stability, sum(floor.breakdown.stability));
  const none = computeStability({ ...base, rationCuts: 4, sanctionsAgainstUs: 2 });
  assert.equal(none.stability, 0);
  assert.equal(sanctionTerm(none), undefined, 'no room left: no term');
  assert.equal(none.stability, sum(none.breakdown.stability));
  const exact = computeStability({ ...base, rationCuts: 2, sanctionsAgainstUs: 2 });
  assert.equal(exact.stability, 0);
  assert.equal(sanctionTerm(exact).points, -4);
  assert.equal(exact.stability, sum(exact.breakdown.stability));
  const stacked = computeStability({ ...base, rationCuts: 2, embargoesAgainstUs: 1, sanctionsAgainstUs: 1 });
  assert.equal(embargoTerm(stacked).points, -4);
  assert.equal(sanctionTerm(stacked), undefined, "the embargo term used up the room, so the sanction term fits to 0 and is omitted");
  assert.ok(stacked.stability >= 0 && stacked.stability === sum(stacked.breakdown.stability));
  for (const backlog of [0, 100, 500, 10_000]) for (const cuts of [0, 1, 2, 3, 4]) for (const against of [0, 1, 3]) for (const impose of [0, 2]) {
    const s = computeStability({ citizens: 10, fed: 0, worked: 0, petitionBacklog: backlog, rationCuts: cuts, embargoesAgainstUs: 1, sanctionsAgainstUs: against, sanctionsWeImpose: impose });
    assert.ok(s.stability >= 0 && s.stability <= 100);
    assert.equal(s.stability, sum(s.breakdown.stability));
  }
});

const setFlags = (r, { sanctions = true, stability = true, embargo = false } = {}) => {
  r.setFixtureEnv('HARIMU_TARGETED_SANCTIONS_ENABLED', sanctions ? 'true' : undefined);
  r.setFixtureEnv('HARIMU_EMBARGO_STABILITY_ENABLED', stability ? 'true' : undefined);
  r.setFixtureEnv('HARIMU_EMBARGO_ENABLED', embargo ? 'true' : undefined);
};

const insertSanction = async (r, { id, actor, target, at, status = 'in_force', liftedAt }) => {
  const pair = [actor, target].sort().join(':');
  const decided = status === 'proposed' ? null : at;
  const imposed = status === 'in_force' || status === 'lifted' ? at : null;
  const lifted = status === 'lifted' ? (liftedAt ?? at) : null;
  await r.db.prepare('INSERT INTO goods_sanctions (id,request_id,pair_key,actor_nation,target_nation,goods,proposed_by,proposed_at,status,decided_at,imposed_at,lifted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, `req-${id}`.padEnd(12, 'x'), pair, actor, target, ',wood,', 'AI', at, status, decided, imposed, lifted).run();
};
const insertEmbargo = async (r, { id, actor, target, at, status = 'in_force', liftedAt }) => {
  const pair = [actor, target].sort().join(':');
  const decided = status === 'proposed' ? null : at;
  const imposed = status === 'in_force' || status === 'lifted' ? at : null;
  const lifted = status === 'lifted' ? (liftedAt ?? at) : null;
  await r.db.prepare('INSERT INTO embargoes (id,request_id,pair_key,actor_nation,target_nation,proposed_by,proposed_at,status,decided_at,imposed_at,lifted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, `req-${id}`.padEnd(12, 'x'), pair, actor, target, 'AI', at, status, decided, imposed, lifted).run();
};

const nationRow = async (r, nationId, tick = 1) => {
  const row = await r.db.prepare('SELECT nation_id,tick,stability,unrest,inputs_json,breakdown_json FROM nation_stability_scores WHERE nation_id=? AND tick=?').bind(nationId, tick).first();
  return row && { ...row, inputs: JSON.parse(row.inputs_json), breakdown: JSON.parse(row.breakdown_json) };
};
const previewTick = async (r) => {
  const preview = await r.call('world', null);
  return { epoch: preview.data.simulation.clock.epochSeconds, tickAt: preview.data.simulation.clock.epochSeconds + tickSeconds };
};
const spySql = async (r, fn) => {
  const seen = [];
  const prepare = r.db.prepare.bind(r.db);
  r.db.prepare = (sql, ...rest) => { seen.push(String(sql)); return prepare(sql, ...rest); };
  try { return { value: await fn(), seen }; } finally { r.db.prepare = prepare; }
};
const scoreOf = (world, nationId) => world.data.simulation.stability.find((row) => row.nationId === nationId);
const runTick = async (r, setup) => {
  const { epoch, tickAt } = await previewTick(r);
  await setup({ epoch, tickAt });
  r.setNow((tickAt + 5) * 1000);
  return { tickAt, world: await r.call('world', null) };
};

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`#1689 flags on: a targeted sanction costs the target −2 and the sanctioner −1, Korund included; the third nation is unchanged (${backend})`, async () => {
    const base = await localRuntime({ backend });
    const on = await localRuntime({ backend });
    try {
      setFlags(base); setFlags(on);
      await runTick(base, async () => {});
      const baseline = Object.fromEntries(await Promise.all(nations.map(async (id) => [id, await nationRow(base, id)])));
      const { world } = await runTick(on, async ({ epoch }) => insertSanction(on, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 }));
      assert.equal(world.status, 200);
      const kindle = await nationRow(on, 'kindle');
      const korund = await nationRow(on, 'korund');
      const aurelle = await nationRow(on, 'aurelle');
      assert.equal(kindle.inputs.sanctionsWeImpose, 1);
      assert.equal(kindle.inputs.sanctionsAgainstUs, 0);
      assert.deepEqual(sanctionTerm(kindle), { input: 'sanctions', points: -1, detail: 'Lost exports (our sanctions): −1' });
      assert.equal(kindle.stability, baseline.kindle.stability - 1);
      assert.equal(scoreOf(world, 'kindle').stability, kindle.stability);
      assert.ok(scoreOf(world, 'kindle').breakdown.stability.some((item) => item.input === 'sanctions'));
      assert.equal(korund.inputs.sanctionsAgainstUs, 1);
      assert.equal(korund.inputs.sanctionsWeImpose, 0);
      assert.deepEqual(sanctionTerm(korund), { input: 'sanctions', points: -2, detail: 'Targeted sanctions: −2' });
      assert.equal(korund.stability, baseline.korund.stability - 2);
      assert.equal(aurelle.stability, baseline.aurelle.stability);
      assert.equal(aurelle.inputs.sanctionsAgainstUs, undefined);
      assert.equal(sanctionTerm(aurelle), undefined);
      for (const row of [kindle, korund, aurelle]) {
        assert.ok(!row.breakdown.unrest.some((item) => item.input === 'sanctions'));
        assert.equal(row.stability, sum(row.breakdown.stability));
        assert.equal(embargoTerm(row), undefined, 'the embargo term is not touched');
      }
    } finally { await base.close(); await on.close(); }
  });

  test(`#1689 sanctions on one target add up to the cap: 1 is −2, 2 is −4, and a sanctioner cost on top stays at −4 (${backend})`, async () => {
    const one = await localRuntime({ backend });
    const two = await localRuntime({ backend });
    const three = await localRuntime({ backend });
    try {
      for (const r of [one, two, three]) setFlags(r);
      await runTick(one, ({ epoch }) => insertSanction(one, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 }));
      assert.equal(sanctionTerm(await nationRow(one, 'korund')).points, -2);
      await runTick(two, async ({ epoch }) => {
        await insertSanction(two, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
        await insertSanction(two, { id: 'a-vs-o', actor: 'aurelle', target: 'korund', at: epoch + 1 });
      });
      assert.equal(sanctionTerm(await nationRow(two, 'korund')).points, -4);
      assert.equal(sanctionTerm(await nationRow(two, 'aurelle')).points, -1);
      await runTick(three, async ({ epoch }) => {
        await insertSanction(three, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
        await insertSanction(three, { id: 'a-vs-o', actor: 'aurelle', target: 'korund', at: epoch + 1 });
        await insertSanction(three, { id: 'o-vs-k', actor: 'korund', target: 'kindle', at: epoch + 1 });
      });
      const korund = await nationRow(three, 'korund');
      assert.equal(korund.inputs.sanctionsAgainstUs, 2);
      assert.equal(korund.inputs.sanctionsWeImpose, 1);
      assert.equal(sanctionTerm(korund).points, -4, 'raw −5 is capped at −4');
      assert.match(sanctionTerm(korund).detail, /capped at −4/);
      const kindle = await nationRow(three, 'kindle');
      assert.equal(sanctionTerm(kindle).points, -3, 'Kindle is the target of one (−2) and a sanctioner of one (−1)');
    } finally { await one.close(); await two.close(); await three.close(); }
  });

  test(`#1689 an in-force embargo on the same pair makes the sanction count 0; other pairs still count (${backend})`, async () => {
    const r = await localRuntime({ backend });
    const sameDirection = await localRuntime({ backend });
    const boundary = await localRuntime({ backend });
    try {
      for (const x of [r, sameDirection, boundary]) setFlags(x, { embargo: true });
      await runTick(r, async ({ epoch }) => {
        await insertSanction(r, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
        await insertEmbargo(r, { id: 'o-vs-k', actor: 'korund', target: 'kindle', at: epoch + 1 });
        await insertSanction(r, { id: 'a-vs-o', actor: 'aurelle', target: 'korund', at: epoch + 1 });
      });
      const korund = await nationRow(r, 'korund');
      const kindle = await nationRow(r, 'kindle');
      const aurelle = await nationRow(r, 'aurelle');
      assert.equal(korund.inputs.sanctionsAgainstUs, 1, 'only the Aurelle sanction counts');
      assert.equal(sanctionTerm(korund).points, -2);
      assert.equal(kindle.inputs.sanctionsWeImpose, undefined, 'the embargoed Kindle–Korund pair counts 0 for the sanctioner too');
      assert.equal(sanctionTerm(kindle), undefined);
      assert.equal(sanctionTerm(aurelle).points, -1);
      await runTick(sameDirection, async ({ epoch }) => {
        await insertSanction(sameDirection, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
        await insertEmbargo(sameDirection, { id: 'k-emb-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
      });
      assert.equal(sanctionTerm(await nationRow(sameDirection, 'korund')), undefined);
      assert.equal(sanctionTerm(await nationRow(sameDirection, 'kindle')), undefined);
      // An embargo that is lifted at the tick, not yet imposed, proposed or rejected does not cover the pair; one imposed at the tick or lifted after it does.
      await runTick(boundary, async ({ epoch, tickAt }) => {
        await insertSanction(boundary, { id: 's-ko', actor: 'kindle', target: 'korund', at: epoch + 1 });
        await insertSanction(boundary, { id: 's-ak', actor: 'aurelle', target: 'kindle', at: epoch + 1 });
        await insertSanction(boundary, { id: 's-oa', actor: 'korund', target: 'aurelle', at: epoch + 1 });
        await insertEmbargo(boundary, { id: 'e-ko-lifted-at', actor: 'korund', target: 'kindle', at: epoch + 1, status: 'lifted', liftedAt: tickAt });
        await insertEmbargo(boundary, { id: 'e-ak-future', actor: 'aurelle', target: 'kindle', at: tickAt + 1 });
        await insertEmbargo(boundary, { id: 'e-oa-lifted-after', actor: 'aurelle', target: 'korund', at: epoch + 1, status: 'lifted', liftedAt: tickAt + 1 });
      });
      const k = await nationRow(boundary, 'korund');
      const kn = await nationRow(boundary, 'kindle');
      const au = await nationRow(boundary, 'aurelle');
      assert.equal(k.inputs.sanctionsAgainstUs, 1, 'Kindle→Korund: its embargo was lifted at the tick, so it does not cover');
      assert.equal(k.inputs.sanctionsWeImpose, 0, 'Korund→Aurelle: an embargo lifted after the tick still covers');
      assert.equal(kn.inputs.sanctionsAgainstUs, 1, 'Aurelle→Kindle: its embargo starts after the tick, so it does not cover');
      assert.equal(kn.inputs.sanctionsWeImpose, 1);
      assert.equal(au.inputs.sanctionsWeImpose, 1);
      assert.equal(au.inputs.sanctionsAgainstUs, 0);
    } finally { await r.close(); await sameDirection.close(); await boundary.close(); }
  });

  test(`#1689 as-of imposed_at and lifted_at; proposed and rejected rows are ignored (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      await runTick(r, async ({ epoch, tickAt }) => {
        await insertSanction(r, { id: 'live', actor: 'kindle', target: 'korund', at: tickAt });
        await insertSanction(r, { id: 'future', actor: 'aurelle', target: 'korund', at: tickAt + 1 });
        await insertSanction(r, { id: 'lifted-after', actor: 'kindle', target: 'aurelle', at: epoch + 1, status: 'lifted', liftedAt: tickAt + 1 });
        await insertSanction(r, { id: 'lifted-at', actor: 'korund', target: 'aurelle', at: epoch + 1, status: 'lifted', liftedAt: tickAt });
        await insertSanction(r, { id: 'prop', actor: 'aurelle', target: 'kindle', at: epoch + 1, status: 'proposed' });
        await insertSanction(r, { id: 'rej', actor: 'korund', target: 'kindle', at: epoch + 1, status: 'rejected' });
      });
      const korund = await nationRow(r, 'korund');
      const aurelle = await nationRow(r, 'aurelle');
      const kindle = await nationRow(r, 'kindle');
      assert.equal(sanctionTerm(korund).points, -2, 'imposed_at at the tick counts; a later imposed_at and a lift at the tick do not');
      assert.equal(korund.inputs.sanctionsWeImpose, 0);
      assert.equal(sanctionTerm(aurelle).points, -2, 'a lift after the tick still counts; a later imposed_at does not');
      assert.equal(aurelle.inputs.sanctionsWeImpose, 0);
      assert.equal(sanctionTerm(kindle).points, -2, 'Kindle imposes the live row and the lift-after row; proposed and rejected rows add nothing');
      assert.equal(kindle.inputs.sanctionsWeImpose, 2);
      assert.equal(kindle.inputs.sanctionsAgainstUs, 0);
    } finally { await r.close(); }
  });

  const flagCases = [
    { name: 'both flags off', flags: { sanctions: false, stability: false } },
    { name: 'only HARIMU_TARGETED_SANCTIONS_ENABLED on', flags: { sanctions: true, stability: false } },
    { name: 'only HARIMU_EMBARGO_STABILITY_ENABLED on', flags: { sanctions: false, stability: true } },
  ];
  for (const flagCase of flagCases) {
    test(`#1689 flag off, ${flagCase.name}: Stability JSON is byte-identical to a world with no sanctions and neither table is read (${backend})`, async () => {
      const baseline = await localRuntime({ backend });
      const off = await localRuntime({ backend });
      try {
        setFlags(baseline, flagCase.flags);
        setFlags(off, flagCase.flags);
        const { world: baseWorld } = await runTick(baseline, async () => {});
        const { world, seen } = await (async () => {
          const { epoch, tickAt } = await previewTick(off);
          await insertSanction(off, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
          await insertSanction(off, { id: 'a-vs-o', actor: 'aurelle', target: 'korund', at: epoch + 1 });
          off.setNow((tickAt + 5) * 1000);
          const result = await spySql(off, () => off.call('world', null));
          return { world: result.value, seen: result.seen };
        })();
        assert.equal(world.status, 200);
        assert.deepEqual(world.data.simulation.stability, baseWorld.data.simulation.stability);
        assert.ok(!seen.some((sql) => /imposed_at<=\?/i.test(sql)), 'must not add the as-of sanction (or embargo) read');
        for (const nationId of nations) {
          const a = await nationRow(off, nationId), b = await nationRow(baseline, nationId);
          assert.equal(a.inputs_json, b.inputs_json);
          assert.equal(a.breakdown_json, b.breakdown_json);
          assert.deepEqual(a, b);
        }
      } finally { await baseline.close(); await off.close(); }
    });
  }

  test(`#1689 both flags on but no sanction rows: no input and no term, same as before (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r);
      await runTick(r, async () => {});
      for (const nationId of nations) {
        const row = await nationRow(r, nationId);
        assert.equal(row.inputs.sanctionsAgainstUs, undefined);
        assert.equal(row.inputs.sanctionsWeImpose, undefined);
        assert.equal(sanctionTerm(row), undefined);
      }
    } finally { await r.close(); }
  });

  test(`#1689 follow-up: an in-force embargo row while the embargo term is not charging (HARIMU_EMBARGO_ENABLED off) leaves the sanction at its full value (${backend})`, async () => {
    const r = await localRuntime({ backend });
    try {
      setFlags(r, { embargo: false });
      const { world } = await runTick(r, async ({ epoch }) => {
        await insertSanction(r, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
        await insertEmbargo(r, { id: 'o-vs-k', actor: 'korund', target: 'kindle', at: epoch + 1 });
      });
      assert.equal(world.status, 200);
      const korund = await nationRow(r, 'korund');
      const kindle = await nationRow(r, 'kindle');
      assert.equal(embargoTerm(korund), undefined, 'the #1526 embargo term is not charging');
      assert.equal(embargoTerm(kindle), undefined);
      assert.equal(korund.inputs.sanctionsAgainstUs, 1);
      assert.deepEqual(sanctionTerm(korund), { input: 'sanctions', points: -2, detail: 'Targeted sanctions: −2' }, 'target: full −2');
      assert.equal(kindle.inputs.sanctionsWeImpose, 1);
      assert.deepEqual(sanctionTerm(kindle), { input: 'sanctions', points: -1, detail: 'Lost exports (our sanctions): −1' }, 'sanctioner: full −1');
    } finally { await r.close(); }
  });

  // [ARC 7583478514 on #1689] For a pair that has both an in-force targeted sanction and an in-force embargo, across every combination of the three flags,
  // the pair is never charged by neither term; and the sanction counts 0 only when the embargo term charges.
  const combos = [];
  for (const sanctions of [false, true]) for (const stability of [false, true]) for (const embargo of [false, true]) combos.push({ sanctions, stability, embargo });
  for (const flags of combos) {
    const label = `TARGETED=${flags.sanctions ? 'on' : 'off'}, EMBARGO_STABILITY=${flags.stability ? 'on' : 'off'}, EMBARGO=${flags.embargo ? 'on' : 'off'}`;
    test(`#1689 follow-up: never charged by neither — in-force sanction plus in-force embargo on Kindle–Korund (${label}) (${backend})`, async () => {
      const r = await localRuntime({ backend });
      try {
        setFlags(r, flags);
        await runTick(r, async ({ epoch }) => {
          await insertSanction(r, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 });
          await insertEmbargo(r, { id: 'o-vs-k', actor: 'korund', target: 'kindle', at: epoch + 1 });
        });
        const korund = await nationRow(r, 'korund');
        const kindle = await nationRow(r, 'kindle');
        const { embargoStabilityTermCharging } = await import('../lib/embargo-stability-gate.ts');
        // Expected gates stated from ARC's rulings, not from the predicate; the last line checks the predicate agrees with them.
        const embargoTermOn = flags.stability && flags.embargo;
        const sanctionTermOn = flags.sanctions && flags.stability;
        assert.equal(embargoStabilityTermCharging({ HARIMU_EMBARGO_STABILITY_ENABLED: flags.stability ? 'true' : undefined, HARIMU_EMBARGO_ENABLED: flags.embargo ? 'true' : undefined }), embargoTermOn);
        const ks = sanctionTerm(korund)?.points ?? 0, ke = embargoTerm(korund)?.points ?? 0;
        const ss = sanctionTerm(kindle)?.points ?? 0, se = embargoTerm(kindle)?.points ?? 0;
        assert.equal(ke, embargoTermOn ? -1 : 0, 'Korund imposed the embargo: −1 under the embargo term\'s two gates');
        assert.equal(se, embargoTermOn ? -4 : 0, 'Kindle is the embargo target: −4 under the embargo term\'s two gates');
        if (sanctionTermOn) {
          assert.ok(ks + ke < 0, `Korund (target) must be charged by one term: sanctions ${ks}, embargo ${ke}`);
          assert.ok(ss + se < 0, `Kindle (sanctioner) must be charged by one term: sanctions ${ss}, embargo ${se}`);
          assert.equal(ks, embargoTermOn ? 0 : -2, 'the sanction counts 0 only when the embargo term charges');
          assert.equal(ss, embargoTermOn ? 0 : -1, 'the sanction counts 0 only when the embargo term charges');
        } else {
          assert.equal(ks, 0); assert.equal(ss, 0);
        }
      } finally { await r.close(); }
    });
  }
}

test('#1689 a missing goods_sanctions table adds no term and does not throw; a missing embargoes table covers no pair (sqlite)', async () => {
  const missingSanctions = await localRuntime({ backend: 'sqlite' });
  const missingEmbargoes = await localRuntime({ backend: 'sqlite' });
  try {
    setFlags(missingSanctions);
    await missingSanctions.db.prepare('DROP TABLE goods_sanctions').run();
    const { world } = await runTick(missingSanctions, async () => {});
    assert.equal(world.status, 200);
    const korund = await nationRow(missingSanctions, 'korund');
    assert.equal(sanctionTerm(korund), undefined);
    assert.equal(korund.inputs.sanctionsAgainstUs, undefined);

    setFlags(missingEmbargoes, { embargo: true });
    await missingEmbargoes.db.prepare('DROP TABLE embargoes').run();
    const { world: second } = await runTick(missingEmbargoes, ({ epoch }) => insertSanction(missingEmbargoes, { id: 'k-vs-o', actor: 'kindle', target: 'korund', at: epoch + 1 }));
    assert.equal(second.status, 200);
    assert.equal(sanctionTerm(await nationRow(missingEmbargoes, 'korund')).points, -2);
  } finally { await missingSanctions.close(); await missingEmbargoes.close(); }
});

test('#1689 readSanctionStabilityAt returns null on a missing goods_sanctions relation (including the Postgres 42P01 shape) and rethrows other errors', async () => {
  const r = await localRuntime({ backend: 'sqlite' });
  try {
    const { readSanctionStabilityAt } = await r.importModule('lib/sanction-stability.ts');
    const fake = (error, table) => ({
      prepare(sql) {
        if (new RegExp(table, 'i').test(sql)) return { bind() { return this; }, all: async () => { throw error; } };
        return { bind() { return this; }, all: async () => ({ results: [] }) };
      },
    });
    const sqliteMissing = Object.assign(new Error('no such table: goods_sanctions'), { code: 'SQLITE_ERROR' });
    const pgMissing = Object.assign(new Error('relation "goods_sanctions" does not exist'), { code: '42P01' });
    assert.equal(await readSanctionStabilityAt(fake(sqliteMissing, 'goods_sanctions'), 1_000), null);
    assert.equal(await readSanctionStabilityAt(fake(pgMissing, 'goods_sanctions'), 1_000), null);
    const embargoMissing = await readSanctionStabilityAt(fake(Object.assign(new Error('relation "embargoes" does not exist'), { code: '42P01' }), 'embargoes'), 1_000);
    assert.deepEqual(embargoMissing.kindle, { sanctionsAgainstUs: 0, sanctionsWeImpose: 0 });
    await assert.rejects(readSanctionStabilityAt(fake(new Error('boom'), 'goods_sanctions'), 1_000), /boom/);
    await assert.rejects(readSanctionStabilityAt(fake(new Error('boom'), 'embargoes'), 1_000, { embargoTermCharging: true }), /boom/);
  } finally { await r.close(); }
});

test('#1689 shared predicate: embargoStabilityTermCharging is on only while both HARIMU_EMBARGO_STABILITY_ENABLED and HARIMU_EMBARGO_ENABLED are on', async () => {
  const { embargoStabilityTermCharging } = await import('../lib/embargo-stability-gate.ts');
  assert.equal(embargoStabilityTermCharging({ HARIMU_EMBARGO_STABILITY_ENABLED: 'true', HARIMU_EMBARGO_ENABLED: 'true' }), true);
  assert.equal(embargoStabilityTermCharging({ HARIMU_EMBARGO_STABILITY_ENABLED: 'true' }), false);
  assert.equal(embargoStabilityTermCharging({ HARIMU_EMBARGO_ENABLED: 'true' }), false);
  assert.equal(embargoStabilityTermCharging({}), false);
  assert.equal(embargoStabilityTermCharging(undefined), false);
});

test('#1689 mutants of the target, sanctioner, cap, embargo overlap, as-of bounds and either flag gate are caught in a scratch tree', () => {
  const file = 'tests/sanction-stability-1689.test.mjs';
  const gate = "const sanctionStabilityOn = flagOn(options.atlasEnv, 'HARIMU_TARGETED_SANCTIONS_ENABLED') && flagOn(options.atlasEnv, 'HARIMU_EMBARGO_STABILITY_ENABLED');";
  const cases = [
    { file: 'lib/sanction-stability-rules.ts', find: 'SANCTION_TARGET_STABILITY_DROP = 2;', replace: 'SANCTION_TARGET_STABILITY_DROP = 1;', pattern: '#1689 curve: target' },
    { file: 'lib/sanction-stability-rules.ts', find: 'SANCTION_SANCTIONER_STABILITY_DROP = 1;', replace: 'SANCTION_SANCTIONER_STABILITY_DROP = 0;', pattern: '#1689 curve: target' },
    { file: 'lib/sanction-stability-rules.ts', find: 'SANCTION_STABILITY_CAP = 4;', replace: 'SANCTION_STABILITY_CAP = 5;', pattern: '#1689 curve: target' },
    { file: 'lib/sanction-stability-rules.ts', find: 'SANCTION_STABILITY_CAP = 4;', replace: 'SANCTION_STABILITY_CAP = 5;', pattern: '#1689 sanctions on one target' },
    { file: 'lib/sanction-stability.ts', find: 'if (covered.has(pairOf(row))) continue;', replace: '', pattern: '#1689 an in-force embargo on the same pair' },
    { file: 'lib/sanction-stability.ts', find: 'WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)\';\nconst embargoesSql', replace: 'WHERE imposed_at<? AND (lifted_at IS NULL OR lifted_at>?)\';\nconst embargoesSql', pattern: '#1689 as-of imposed_at' },
    { file: 'lib/sanction-stability.ts', find: 'WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)\';\nconst embargoesSql', replace: 'WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>=?)\';\nconst embargoesSql', pattern: '#1689 as-of imposed_at' },
    { file: 'lib/sanction-stability.ts', find: "FROM embargoes WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)';", replace: "FROM embargoes WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>=?)';", pattern: '#1689 an in-force embargo on the same pair' },
    { file: 'lib/world-simulation.ts', find: gate, replace: "const sanctionStabilityOn = flagOn(options.atlasEnv, 'HARIMU_EMBARGO_STABILITY_ENABLED');", pattern: '#1689 flag off, only HARIMU_EMBARGO_STABILITY_ENABLED on' },
    { file: 'lib/world-simulation.ts', find: gate, replace: "const sanctionStabilityOn = flagOn(options.atlasEnv, 'HARIMU_TARGETED_SANCTIONS_ENABLED');", pattern: '#1689 flag off, only HARIMU_TARGETED_SANCTIONS_ENABLED on' },
    { file: 'lib/world-simulation.ts', find: 'sanctionStabilityOn ? readSanctionStabilityAt(db, Number(row.scheduled_at), { embargoTermCharging: embargoStabilityOn }) : undefined', replace: 'undefined', pattern: '#1689 flags on: a targeted sanction' },
    // ARC 7583478514 on #1689: the shared predicate decides the overlap.
    { file: 'lib/world-simulation.ts', find: '{ embargoTermCharging: embargoStabilityOn }', replace: '{ embargoTermCharging: true }', pattern: '#1689 follow-up: an in-force embargo row while the embargo term is not charging' },
    { file: 'lib/world-simulation.ts', find: '{ embargoTermCharging: embargoStabilityOn }', replace: '{}', pattern: '#1689 an in-force embargo on the same pair' },
    { file: 'lib/world-simulation.ts', find: '{ embargoTermCharging: embargoStabilityOn }', replace: '{ embargoTermCharging: !embargoStabilityOn }', pattern: '#1689 follow-up: never charged by neither' },
    { file: 'lib/sanction-stability.ts', find: 'options.embargoTermCharging === true ? readEmbargoPairs(db, at) : Promise.resolve([] as PairRow[])', replace: 'readEmbargoPairs(db, at)', pattern: '#1689 follow-up: an in-force embargo row while the embargo term is not charging' },
    { file: 'lib/sanction-stability.ts', find: 'options.embargoTermCharging === true ? readEmbargoPairs(db, at) : Promise.resolve([] as PairRow[])', replace: 'Promise.resolve([] as PairRow[])', pattern: '#1689 an in-force embargo on the same pair' },
    { file: 'lib/embargo-stability-gate.ts', find: "flagOn(env, 'HARIMU_EMBARGO_STABILITY_ENABLED') && flagOn(env, 'HARIMU_EMBARGO_ENABLED')", replace: "flagOn(env, 'HARIMU_EMBARGO_STABILITY_ENABLED')", pattern: '#1689 follow-up: an in-force embargo row while the embargo term is not charging' },
    { file: 'lib/embargo-stability-gate.ts', find: "flagOn(env, 'HARIMU_EMBARGO_STABILITY_ENABLED') && flagOn(env, 'HARIMU_EMBARGO_ENABLED')", replace: "false", pattern: '#1689 an in-force embargo on the same pair' },
  ];
  const tree = mutantTree();
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find} -> ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
