/** #738 battles slice (docs §15.3 Resolution: battles resolve server-side in rounds every 10 real minutes from strength, terrain/fortification,
 *  supply and morale, with AI commanders deciding retreat). ARC rulings: a battle starts when an attacking unit is staged next to the defender's
 *  capital; deterministic, from current strength (which includes the #897 supply loss); every number a named constant; the capital is never
 *  captured. ARC on #910: a finished battle is stored once by the world tick (migration 0096 mirrors armyBattleSchemas); GETs read the stored row and derive only a
 *  running battle. Behind HARIMU_ARMY_BATTLES_ENABLED (needs HARIMU_ARMY_SUPPLY_ENABLED and its flags). #1052: a running battle also applies the unit's
 *  squad-stance mix (counts only). A stored battle is read back as stored. #1061: a live response carries only the viewer's side;
 *  the mix is frozen on the stored row and both sides are visible once the battle has resolved. #1491: HARIMU_BATTLE_TERRAIN_ENABLED
 *  (needs army battles) adds the staging square's terrain to the defender's bonus on battles that are not stored yet. A stored battle is read back as stored, with no terrain fields.
 *  #1541: HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED (needs army battles) moves one frontier square through captureFrontierForBattle after a newly stored attacker win. Off: the stored rows are unchanged. */
import type { GameDatabase } from './database-contract';
import { armyUnits, unitForNation } from './army-rules';
import { marchArrivalAt, marchPace, readActiveWars, terrainMap, unitMarch, type ArmyWar } from './army-map';
import { applySupplyLoss, armySupplyEnabled, PERCENT, unitSupply } from './army-supply';
import { marchTimeFactor, type MarchPace } from './winter-march'; // #1038: battle start follows the slowed march
import { flagOn } from './flag-pack.mjs';
import { readUnitReadiness, readUnitStances, type StanceCounts } from './army';
import { woundedUntil } from './army-wounds';
import { captureFrontierForBattle } from './war-loss-cap';
/** #934: battle square transfers use the same weekly-cap guard as siege captures. #910 does not capture; call `transferBattleSquares` when a path gains transfers. */
export { transferBattleSquares } from './war-loss-cap';

export const armyBattlesEnabled = (env: unknown) => armySupplyEnabled(env) && flagOn(env, 'HARIMU_ARMY_BATTLES_ENABLED');
/** #1491: staging-square terrain adds to the defender's bonus. Off, or army battles off: resolveBattle's bonus stays 0 and responses gain no terrain keys. */
export const battleTerrainEnabled = (env: unknown) => armyBattlesEnabled(env) && flagOn(env, 'HARIMU_BATTLE_TERRAIN_ENABLED');
/** #1541: one frontier square after an attacker-won battle. Needs army battles. Unset or any parent flag off: the store is unchanged. */
export const battleFrontierCaptureEnabled = (env: unknown) => armyBattlesEnabled(env) && flagOn(env, 'HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED');
/** Docs §15.3: a round every 10 real minutes. */
export const BATTLE_ROUND_SECONDS = 600;
/** [ASSUMPTION] Tuning values (the docs give none). */
export const BATTLE_MAX_ROUNDS = 6;              // after this many rounds the side with more of its starting strength left wins
export const BATTLE_DAMAGE_PCT = 20;             // each round a side hits for this share of its morale-weighted strength
export const BATTLE_FORTIFICATION_BONUS_PCT = 25; // the defender fights from its fortified capital (terrain/fortification)
/** [ASSUMPTION] #1491 placeholders (docs §15.3 name terrain and give no figures). Unknown or missing terrain is 0.
 *  These points add to BATTLE_FORTIFICATION_BONUS_PCT, so the defender's bonus is at most 35. */
export const BATTLE_TERRAIN_BONUS_PCT: Readonly<Record<string, number>> = {
  plains: 0, city: 0, 'river edge': 5, forest: 5, wetland: 5, hills: 10, 'old-growth forest': 10, mountains: 10,
};
export const battleTerrainBonusPct = (terrain: string | undefined) => terrain ? BATTLE_TERRAIN_BONUS_PCT[terrain] ?? 0 : 0;
/** The attacker's staging square: the last point of the route, or the march origin when the route is empty. */
export const stagingSquare = (march: { home: { x: number; y: number }; route: readonly { x: number; y: number }[] }) =>
  march.route.length ? march.route[march.route.length - 1] : march.home;
/** #1559 (docs §6.2 "Defense value"): what the defender's ground is worth at a unit's staging square, read before the battle starts. It is the same
 *  fortification and terrain points resolveBattle applies, from the same constants and terrain map: no new rule, no new number. */
export type StagingDefense = { x: number; y: number; terrain: string | null; terrainBonusPct: number; fortificationBonusPct: number; defenseBonusPct: number };
export function stagingDefenseAt(square: { x: number; y: number }, ground: ReadonlyMap<string, string> = terrainMap()): StagingDefense {
  const terrain = ground.get(`${square.x},${square.y}`) ?? null, terrainBonusPct = battleTerrainBonusPct(terrain ?? undefined);
  return { x: square.x, y: square.y, terrain, terrainBonusPct, fortificationBonusPct: BATTLE_FORTIFICATION_BONUS_PCT, defenseBonusPct: BATTLE_FORTIFICATION_BONUS_PCT + terrainBonusPct };
}
/** Pure, no database. A unit on a march (marching or staged) gets `staging`; a unit with no march is returned as it is, never a projection (ARC on #1559). */
export function withStagingDefense<T extends { nationId: string }>(units: readonly T[], wars: readonly ArmyWar[], now: number, ground: ReadonlyMap<string, string> = terrainMap()): (T & { staging?: StagingDefense })[] {
  return units.map(u => {
    const march = unitMarch(u.nationId, wars, now);
    return march ? { ...u, staging: stagingDefenseAt(stagingSquare(march), ground) } : u;
  });
}
/** #738 battle losses (ARC): a unit's last stored battle caps its strength at what it had left, recovering this share of its full strength per game
 *  day after the battle ended, until the cap reaches full strength. */
export const BATTLE_LOSS_RECOVERY_PCT_PER_GAME_DAY = 10;
export const BATTLE_LOSS_GAME_DAY_SECONDS = 7200; // one game day (two real hours), as in army-supply
export const BATTLE_RETREAT_BELOW_PCT = 50;      // an AI commander retreats when its unit falls below this share of its starting strength
/** [ASSUMPTION] #1052 (docs §15.3 name squad stances and give no figures). Unanimous advance raises damage dealt and taken by this many percent;
 *  unanimous fall_back lowers both by the same amount. Hold is zero. A mix is the member-weighted share, so one unit stays inside ±10. */
export const BATTLE_STANCE_ADVANCE_PCT = 10;
export const BATTLE_STANCE_FALL_BACK_PCT = -10;

export type Side = { strength: number; morale: number; stances?: StanceCounts };
export type BattleResult = { rounds: number; attackerStrength: number; defenderStrength: number; status: 'ongoing' | 'attacker_won' | 'defender_won'; retreated: 'attacker' | 'defender' | null };
const hit = (s: Side, bonusPct = 0) => Math.floor(s.strength * s.morale * BATTLE_DAMAGE_PCT * (PERCENT + bonusPct) / (PERCENT * PERCENT * PERCENT));
const broken = (now: number, start: number) => now === 0 || now * PERCENT < start * BATTLE_RETREAT_BELOW_PCT;
/** Signed percent from the mix. No members, or an omitted mix, is 0: the same hit as before stances counted. */
export function stanceShiftPct(counts?: StanceCounts): number {
  const advance = counts?.advance ?? 0, fall = counts?.fall_back ?? 0, members = (counts?.hold ?? 0) + advance + fall;
  if (members <= 0) return 0;
  return Math.trunc((advance * BATTLE_STANCE_ADVANCE_PCT + fall * BATTLE_STANCE_FALL_BACK_PCT) / members);
}
/** Scale `base` by the striker's shift (damage dealt) and then the target's (damage taken). A zero shift leaves `base` unchanged. */
const scaleBy = (base: number, pct: number) => base + Math.trunc(base * pct / PERCENT);
const withStance = (base: number, dealtPct: number, takenPct: number) => scaleBy(scaleBy(base, dealtPct), takenPct);
/** Pure and deterministic: plays `roundsElapsed` rounds (at most BATTLE_MAX_ROUNDS). Both sides hit at once each round. If both break in the same
 *  round the attacker retreats (ties go to the defender). The capital is never captured: an attacker win only costs the defender strength. */
export function resolveBattle(attacker: Side, defender: Side, roundsElapsed: number, terrainBonusPct = 0): BattleResult {
  let a = attacker.strength, d = defender.strength;
  const done = (rounds: number, status: BattleResult['status'], retreated: BattleResult['retreated']) => ({ rounds, attackerStrength: a, defenderStrength: d, status, retreated });
  if (broken(a, attacker.strength)) return done(0, 'defender_won', 'attacker');
  if (broken(d, defender.strength)) return done(0, 'attacker_won', 'defender');
  const rounds = Math.max(0, Math.min(BATTLE_MAX_ROUNDS, Math.floor(roundsElapsed)));
  const aShift = stanceShiftPct(attacker.stances), dShift = stanceShiftPct(defender.stances);
  for (let r = 1; r <= rounds; r++) {
    const toDefender = withStance(hit({ strength: a, morale: attacker.morale }), aShift, dShift), toAttacker = withStance(hit({ strength: d, morale: defender.morale }, BATTLE_FORTIFICATION_BONUS_PCT + terrainBonusPct), dShift, aShift);
    a = Math.max(0, a - toAttacker); d = Math.max(0, d - toDefender);
    if (broken(a, attacker.strength)) return done(r, 'defender_won', 'attacker');
    if (broken(d, defender.strength)) return done(r, 'attacker_won', 'defender');
  }
  if (rounds < BATTLE_MAX_ROUNDS) return done(rounds, 'ongoing', null);
  return done(rounds, a * defender.strength > d * attacker.strength ? 'attacker_won' : 'defender_won', null);
}
/** Rounds played by `now`: the first round resolves BATTLE_ROUND_SECONDS after the unit is staged. */
export const roundsAt = (stagedAt: number, now: number) => Math.max(0, Math.floor((now - stagedAt) / BATTLE_ROUND_SECONDS));

export const armyBattleSchemas = [
  `CREATE TABLE IF NOT EXISTS army_battles (
 battle_key TEXT PRIMARY KEY,
 war_id TEXT NOT NULL,
 attacker_unit TEXT NOT NULL,
 defender_unit TEXT NOT NULL,
 started_at INTEGER NOT NULL,
 rounds INTEGER NOT NULL CHECK(rounds >= 0),
 status TEXT NOT NULL CHECK(status IN ('attacker_won','defender_won')),
 retreated TEXT CHECK(retreated IN ('attacker','defender')),
 attacker_strength INTEGER NOT NULL CHECK(attacker_strength >= 0),
 defender_strength INTEGER NOT NULL CHECK(defender_strength >= 0),
 recorded_at INTEGER NOT NULL,
 attacker_hold INTEGER, attacker_advance INTEGER, attacker_fall_back INTEGER,
 defender_hold INTEGER, defender_advance INTEGER, defender_fall_back INTEGER
)`,
];
/** #1061 (migration 0115): a local database created before the columns existed gets them once. Null means the mix was not stored. */
export const battleStanceColumns = [
  'ALTER TABLE army_battles ADD COLUMN attacker_hold INTEGER',
  'ALTER TABLE army_battles ADD COLUMN attacker_advance INTEGER',
  'ALTER TABLE army_battles ADD COLUMN attacker_fall_back INTEGER',
  'ALTER TABLE army_battles ADD COLUMN defender_hold INTEGER',
  'ALTER TABLE army_battles ADD COLUMN defender_advance INTEGER',
  'ALTER TABLE army_battles ADD COLUMN defender_fall_back INTEGER',
];
/** One battle per war, attacking unit and staging arrival (ARC on #910). */
export const battleKey = (warId: string, attackerUnit: string, startedAt: number) => `${warId}:${attackerUnit}:${startedAt}`;
export type StancePair = { attacker: StanceCounts; defender: StanceCounts };
export type Battle = BattleResult & { attackerNationId: string; defenderNationId: string; startedAt: number; stored: boolean; stances?: StancePair; terrain?: string | null; terrainBonusPct?: number };
type StoredRow = { battle_key: string; rounds: number; status: 'attacker_won' | 'defender_won'; retreated: 'attacker' | 'defender' | null; attacker_strength: number; defender_strength: number; attacker_hold: number | null; attacker_advance: number | null; attacker_fall_back: number | null; defender_hold: number | null; defender_advance: number | null; defender_fall_back: number | null };
/** Null on any column means a row stored before #1061: no mix to show. Zero is a real count. */
export function stancesFromRow(row: Pick<StoredRow, 'attacker_hold' | 'attacker_advance' | 'attacker_fall_back' | 'defender_hold' | 'defender_advance' | 'defender_fall_back'>): StancePair | undefined {
  const n = [row.attacker_hold, row.attacker_advance, row.attacker_fall_back, row.defender_hold, row.defender_advance, row.defender_fall_back];
  if (n.some(v => v === null || v === undefined)) return undefined;
  const [ah, aa, af, dh, da, df] = n.map(v => Number(v));
  return { attacker: { hold: ah, advance: aa, fall_back: af }, defender: { hold: dh, advance: da, fall_back: df } };
}
/** #1061: while the battle is live, only the viewer's nation gets its own counts. After it resolves, both sides are visible.
 *  Anyone else (no nation, or a nation that is not in the battle) gets none until then. The other side's key is omitted. */
export function stanceCountsForViewer(battle: { status: string; attackerNationId: string; defenderNationId: string; stances?: StancePair }, viewerNationId: string | null): { attacker?: StanceCounts; defender?: StanceCounts } | undefined {
  const counts = battle.stances;
  if (!counts) return undefined;
  if (battle.status !== 'ongoing') return { attacker: counts.attacker, defender: counts.defender };
  if (viewerNationId === battle.attackerNationId) return { attacker: counts.attacker };
  if (viewerNationId === battle.defenderNationId) return { defender: counts.defender };
  return undefined;
}
/** API shape for GET /api/army/battles. Drops the full mix before adding back only what this viewer may see. */
export function presentBattle<T extends { status: string; attackerNationId: string; defenderNationId: string; stances?: StancePair }>(battle: T, viewerNationId: string | null) {
  const stances = stanceCountsForViewer(battle, viewerNationId);
  const copy = { ...battle };
  delete copy.stances;
  return stances ? { ...copy, stances } : copy;
}
/** Army card: `stances` is the viewer's unit. `opponentStances` is added only after the battle resolves. */
export function cardStanceCounts(battle: { status: string; attackerNationId: string; defenderNationId: string; stances?: StancePair }, nationId: string): { stances?: StanceCounts; opponentStances?: StanceCounts } {
  const pair = battle.stances;
  if (!pair) return {};
  const own = nationId === battle.attackerNationId ? pair.attacker : nationId === battle.defenderNationId ? pair.defender : undefined;
  const other = nationId === battle.attackerNationId ? pair.defender : nationId === battle.defenderNationId ? pair.attacker : undefined;
  if (battle.status === 'ongoing') return own ? { stances: own } : {};
  return { ...(own ? { stances: own } : {}), ...(other ? { opponentStances: other } : {}) };
}
/** The battles at `now` for every staged attacking unit: the stored result once decided (never changes), else derived from current strength and morale.
 *  One read for stored rows; current strength is read only for battles not yet stored. Never writes. */
export async function readBattles(db: GameDatabase, wars: readonly ArmyWar[], now: number, pace: MarchPace | null = null, options?: { terrain?: boolean }): Promise<(Battle & { key: string; attackerUnit: string; defenderUnit: string; warId: string })[]> {
  const staged = armyUnits.flatMap(unit => {
    const march = unitMarch(unit.nationId, wars, now), defender = march ? unitForNation(march.war.defender_nation) : null;
    if (!march || !defender || !march.war.id) return [];
    const startedAt = marchArrivalAt(march, undefined, pace ? marchTimeFactor(pace.epochSeconds, march.war.mobilization_ends_at, true) : 1);
    return now < startedAt ? [] : [{ unit, defender, startedAt, warId: march.war.id, key: battleKey(march.war.id, unit.id, startedAt), march }];
  });
  if (!staged.length) return [];
  const ground = options?.terrain === true ? terrainMap() : null;
  const stored = new Map(((await db.prepare(`SELECT battle_key, rounds, status, retreated, attacker_strength, defender_strength, attacker_hold, attacker_advance, attacker_fall_back, defender_hold, defender_advance, defender_fall_back FROM army_battles WHERE battle_key IN (${staged.map(() => '?').join(',')})`)
    .bind(...staged.map(s => s.key)).all<StoredRow>()).results ?? []).map(r => [r.battle_key, r]));
  return Promise.all(staged.map(async s => {
    const base = { attackerNationId: s.unit.nationId, defenderNationId: s.defender.nationId, startedAt: s.startedAt, key: s.key, attackerUnit: s.unit.id, defenderUnit: s.defender.id, warId: s.warId };
    const row = stored.get(s.key);
    if (row) {
      const stances = stancesFromRow(row);
      return { ...base, stored: true, rounds: Number(row.rounds), status: row.status, retreated: row.retreated ?? null, attackerStrength: Number(row.attacker_strength), defenderStrength: Number(row.defender_strength), ...(stances ? { stances } : {}) };
    }
    // #679: readiness, carried losses and #1052 stance counts do not depend on each other. They share one round trip.
    // A stored battle never starts these reads.
    const [att, def, attLoss, defLoss, attStances, defStances] = await Promise.all([
      readUnitReadiness(db, s.unit.id, now), readUnitReadiness(db, s.defender.id, now),
      lossRow(db, s.unit.id, now), lossRow(db, s.defender.id, now),
      readUnitStances(db, s.unit.id), readUnitStances(db, s.defender.id)]);
    // #738 battle losses: both sides start from the strength their last stored battle left them (recovering per game day).
    const attFull = applyCarriedLoss(s.unit.id, att.strength, attLoss, now), defFull = applyCarriedLoss(s.defender.id, def.strength, defLoss, now);
    const attacker = { strength: applySupplyLoss(attFull, unitSupply(s.unit.nationId, wars, now, undefined, pace).strengthLossPct), morale: att.morale, stances: attStances }, defender = { strength: defFull, morale: def.morale, stances: defStances };
    const square = ground ? stagingSquare(s.march) : null, terrain = ground && square ? ground.get(`${square.x},${square.y}`) ?? null : null, terrainBonusPct = ground ? battleTerrainBonusPct(terrain ?? undefined) : 0;
    const resolved = resolveBattle(attacker, defender, roundsAt(s.startedAt, now), terrainBonusPct);
    // Keep the mix on a finished derived battle too, so the tick can freeze it. The API still strips the other side while status is ongoing.
    // #1491: terrain is attached only while the battle is derived. A stored row above is returned without these keys.
    return { ...base, stored: false, ...resolved, stances: { attacker: attStances, defender: defStances }, ...(ground ? { terrain, terrainBonusPct } : {}) };
  }));
}
/** Pure: strength after carried losses. `left` is what the unit had at the end of its last stored battle; it recovers by
 *  BATTLE_LOSS_RECOVERY_PCT_PER_GAME_DAY of `full` per whole game day since `endedAt`, and never exceeds `full`. */
export function carriedStrength(full: number, left: number, endedAt: number, now: number) {
  const days = Math.max(0, Math.floor((now - endedAt) / BATTLE_LOSS_GAME_DAY_SECONDS));
  return Math.min(full, left + Math.floor(full * BATTLE_LOSS_RECOVERY_PCT_PER_GAME_DAY * days / PERCENT));
}
type LossRow = { attacker_unit: string; attacker_strength: number; defender_strength: number; started_at: number; rounds: number };
const lossRow = (db: GameDatabase, unitId: string, now: number) => db.prepare('SELECT attacker_unit, attacker_strength, defender_strength, started_at, rounds FROM army_battles WHERE (attacker_unit = ? OR defender_unit = ?) AND started_at <= ? ORDER BY started_at DESC LIMIT 1')
  .bind(unitId, unitId, now).first<LossRow>();
/** Pure: `full` after the latest stored battle, or `full` when that battle is missing. */
function applyCarriedLoss(unitId: string, full: number, last: LossRow | null, now: number) {
  if (!last) return full;
  const left = Number(last.attacker_unit === unitId ? last.attacker_strength : last.defender_strength);
  return carriedStrength(full, left, Number(last.started_at) + Number(last.rounds) * BATTLE_ROUND_SECONDS, now);
}
/** The unit's strength with losses from its latest stored battle (as attacker or defender) carried in. One read, never writes. */
export async function withBattleLosses(db: GameDatabase, unitId: string, full: number, now: number) {
  return applyCarriedLoss(unitId, full, await lossRow(db, unitId, now), now);
}
/** #911 (ARC on #944): the unit destroyed in a finished battle is the side that retreated broken; none after a round-limit decision. */
export const destroyedUnit = (b: { retreated: 'attacker' | 'defender' | null; attackerUnit: string; defenderUnit: string }) =>
  b.retreated === 'attacker' ? b.attackerUnit : b.retreated === 'defender' ? b.defenderUnit : null;
/** World tick (write path, behind the flag): store every finished, not yet stored battle once. INSERT ... ON CONFLICT DO NOTHING on the battle key, so
 *  concurrent ticks store exactly one row and a later strength change never alters it. */
export async function recordFinishedBattles(db: GameDatabase, now: number, winter = false, terrain = false, capture = false) {
  const done = (await readBattles(db, await readActiveWars(db), now, await marchPace(db, winter), terrain ? { terrain: true } : undefined)).filter(b => !b.stored && b.status !== 'ongoing');
  if (!done.length) return;
  // #911 (ARC on #944): only a unit that retreated broken is destroyed; its members are wounded (never killed), in the same batch; conditional too,
  // so a replay keeps the first times. A round-limit loss (retreated null) wounds no one.
  const losers = done.map(destroyedUnit), hit = losers.filter((u): u is string => !!u);
  const members = hit.length ? (await db.prepare(`SELECT clerk_user_id, unit_id FROM army_members WHERE unit_id IN (${hit.map(() => '?').join(',')})`).bind(...hit).all<{ clerk_user_id: string; unit_id: string }>()).results ?? [] : [];
  const wounds = done.flatMap((b, i) => members.filter(m => losers[i] && m.unit_id === losers[i]).map(m => db.prepare('INSERT INTO army_wounds (battle_key, clerk_user_id, wounded_until) VALUES (?,?,?) ON CONFLICT (battle_key, clerk_user_id) DO NOTHING')
    .bind(b.key, m.clerk_user_id, woundedUntil(b.key, m.clerk_user_id, b.startedAt + b.rounds * BATTLE_ROUND_SECONDS))));
  await db.batch([...done.map(b => {
    const a = b.stances?.attacker, d = b.stances?.defender;
    return db.prepare(`INSERT INTO army_battles (battle_key, war_id, attacker_unit, defender_unit, started_at, rounds, status, retreated, attacker_strength, defender_strength, recorded_at, attacker_hold, attacker_advance, attacker_fall_back, defender_hold, defender_advance, defender_fall_back)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (battle_key) DO NOTHING`).bind(b.key, b.warId, b.attackerUnit, b.defenderUnit, b.startedAt, b.rounds, b.status, b.retreated, b.attackerStrength, b.defenderStrength, now, a?.hold ?? null, a?.advance ?? null, a?.fall_back ?? null, d?.hold ?? null, d?.advance ?? null, d?.fall_back ?? null);
  }), ...wounds]);
  // #1541: only a battle this tick stored as an attacker win. A later tick sees it stored and does not enter here.
  // A throw after that store is not retried: the win moves nothing and the request fails. Fails closed.
  if (capture) for (const b of done) if (b.status === 'attacker_won') await captureFrontierForBattle(db, { warId: b.warId, battleKey: b.key, attacker: b.attackerNationId, defender: b.defenderNationId, now });
}
