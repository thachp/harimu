import { env } from 'cloudflare:workers';
import type { GameDatabase } from './database-contract';
import { isMissingRelation, tolerate } from './db-errors';
import { pendingRevertStatement, revertPeaceCaptures } from './war-peace-revert'; // #1054
import { activeNonAggressionPact } from './diplomacy'; // #402
import { borderIncidentCount, borderIncidentsEnabled } from './border-incidents'; // #1527
import { blockedDeclaration, endedNoticesFor, mobilizationStatus, noticesFor, WAR_NAME_MAX } from './war-copy';
import { kindleOutgoingPresidentIsCaretaker } from './kindle-caretaker';
import { cleanLabel, declarationBlock, declarationLimitBlock, declarationLimits, declarationNextAt, declarationNextDay, grievanceScore, defaultDefenseStartHours, defenseWindowChangeAllowed, defenseWindowConfig, defenseWindowNextChange, isDefenseStartHour, warNations, fillWarText, foundingPeriodEnd, isWarNation, mobilizationEnd, pairKey, peaceLockEnd, requestIdOk, warConfig, warNationNames, warStatus,
  type DeclarationBlock, type DeclarationLimitBlock, type GrievanceInputs, type WarEndKind, type WarNationId, type WarStatus } from './war-rules';
export * from './war-rules';

/** #309: formal war declarations behind HARIMU_WAR_ENABLED (default "false"). Canon: harimu-docs 15.3, 15.4, 13.2 (see lib/war-rules.ts).
 *  Declarations are written only by server code (the AI leadership path), never by a GET or a citizen action: there is no route for them.
 *  `mobilizing` -> `active` is derived from declared_at + 48 real hours, so reads never write. `ended` is set by endWar (test or admin path). */
export const warSchemas = [
  `CREATE TABLE IF NOT EXISTS wars (
 id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 pair_key TEXT NOT NULL,
 attacker_nation TEXT NOT NULL CHECK(attacker_nation IN ('kindle','korund','aurelle')),
 defender_nation TEXT NOT NULL CHECK(defender_nation IN ('kindle','korund','aurelle')),
 casus_belli TEXT NOT NULL DEFAULT '' CHECK(length(casus_belli)<=40),
 declared_by TEXT NOT NULL CHECK(length(declared_by) BETWEEN 1 AND 60),
 declared_at INTEGER NOT NULL,
 mobilization_ends_at INTEGER NOT NULL,
 ended_at INTEGER,
 end_kind TEXT CHECK(end_kind IN ('treaty','other')),
 CHECK(attacker_nation<>defender_nation),
 CHECK(mobilization_ends_at=declared_at+172800),
 CHECK((ended_at IS NULL)=(end_kind IS NULL))
)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_wars_one_open_per_pair ON wars(pair_key) WHERE ended_at IS NULL',
  'CREATE INDEX IF NOT EXISTS idx_wars_declared ON wars(declared_at)',
  // #310: a nation's saved defense window (start hour, UTC). No row = the seed window (defaultDefenseStartHours). Written only by setDefenseWindow.
  `CREATE TABLE IF NOT EXISTS war_defense_windows (
 nation_id TEXT PRIMARY KEY CHECK(nation_id IN ('kindle','korund','aurelle')),
 start_hour_utc INTEGER NOT NULL CHECK(start_hour_utc BETWEEN 0 AND 23),
 set_by TEXT NOT NULL CHECK(length(set_by) BETWEEN 1 AND 60),
 changed_at INTEGER NOT NULL
)`,
  // #350: who acted and under which authority (declaration, proposal to end, acceptance). Append-only, written only by lib/war-actions.ts (server-only caller).
  `CREATE TABLE IF NOT EXISTS war_actions (
 id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 war_id TEXT NOT NULL REFERENCES wars(id) ON DELETE CASCADE,
 action TEXT NOT NULL CHECK(action IN ('declare','propose-end','accept-end')),
 nation TEXT NOT NULL CHECK(nation IN ('kindle','korund','aurelle')),
 role TEXT NOT NULL CHECK(length(role) BETWEEN 1 AND 40),
 authority TEXT NOT NULL CHECK(authority IN ('proposal','decree')),
 ratifier TEXT NOT NULL CHECK(length(ratifier) BETWEEN 1 AND 60),
 end_kind TEXT CHECK(end_kind IN ('ceasefire','peace')),
 acted_at INTEGER NOT NULL,
 CHECK((action='propose-end')=(end_kind IS NOT NULL))
)`,
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_war_actions_one_per_kind ON war_actions(war_id,action)",
];

type Row = { id: string; attacker_nation: WarNationId; defender_nation: WarNationId; casus_belli: string; declared_by: string; declared_at: number; mobilization_ends_at: number; ended_at: number | null; end_kind: WarEndKind | null };
export type PublicWar = { id: string; attacker: WarNationId; defender: WarNationId; casusBelli: string; declaredBy: string; declaredAt: number; mobilizationEndsAt: number;
  status: WarStatus; endedAt: number | null; endKind: WarEndKind | null; peaceLockEndsAt: number | null };
export type DefenseWindowState = { startHourUtc: number; changedAt: number | null; nextChangeAt: number | null };
export type WarState = { wars: PublicWar[]; foundingPeriodEndsAt: number | null; defenseWindows: Record<WarNationId, DefenseWindowState> };
/** #1434 / #1439 / #1441 / #1451 / #1474 / #1473 / #1480: a Korund viewer of the citizen or world simulation does not receive wars, sieges, treaties, embargoes, war proposals, or war endings Korund is not in, and keeps only Korund's own war-weariness level, World Reputation entry (including its broken-treaty record), and defense window. Other nations and a missing nation are unchanged. This is the news half (like #1379), not the map-fog flag. */
export function presentKorundWorldSimulation<T extends {
  wars?: WarState;
  sieges?: readonly { warId: string; attacker: string; defender: string }[];
  treaties?: { treaties: readonly { proposer: string; other: string }[] };
  embargoes?: { embargoes: readonly { actor: string; target: string }[] };
  warProposals?: readonly { defender: string; warId?: string | null }[];
  warEndings?: readonly { warId: string; proposer: string; other: string }[];
  weariness?: Partial<Record<string, string>>;
  reputation?: Partial<Record<string, { score: number; brokenPacts: number; record?: { other: string; kind: string; brokenAt: number; brokenGameDay: number; penalty: number }[]; earlierBreaks?: number; legitimacy?: number; debasements?: number }>>;
  napReputationRefusals?: readonly { proposer: string; other: string }[];
}>(simulation: T, nationId: string | null | undefined): T {
  if (nationId !== 'korund') return simulation;
  if (!simulation.wars && !simulation.sieges && !simulation.treaties && !simulation.embargoes && !simulation.warProposals && !simulation.warEndings && !simulation.weariness && !simulation.reputation && !simulation.napReputationRefusals) return simulation;
  const involves = (a: string, b: string) => a === 'korund' || b === 'korund';
  const wars = (simulation.wars?.wars ?? []).filter(war => involves(war.attacker, war.defender));
  const ids = new Set(wars.map(war => war.id));
  const defenseWindows = simulation.wars?.defenseWindows;
  return {
    ...simulation,
    ...(simulation.wars ? { wars: { ...simulation.wars, wars, ...(defenseWindows ? { defenseWindows: (defenseWindows.korund !== undefined ? { korund: defenseWindows.korund } : {}) as typeof defenseWindows } : {}) } } : {}),
    ...(simulation.sieges ? { sieges: simulation.sieges.filter(siege => involves(siege.attacker, siege.defender) || ids.has(siege.warId)) } : {}),
    ...(simulation.treaties ? { treaties: { ...simulation.treaties, treaties: simulation.treaties.treaties.filter(treaty => involves(treaty.proposer, treaty.other)) } } : {}),
    ...(simulation.embargoes ? { embargoes: { ...simulation.embargoes, embargoes: simulation.embargoes.embargoes.filter(embargo => involves(embargo.actor, embargo.target)) } } : {}),
    ...(simulation.warProposals ? { warProposals: simulation.warProposals.filter(proposal => proposal.defender === 'korund' || (proposal.warId != null && ids.has(proposal.warId))) } : {}),
    ...(simulation.warEndings ? { warEndings: simulation.warEndings.filter(ending => involves(ending.proposer, ending.other) || ids.has(ending.warId)) } : {}),
    ...(simulation.weariness ? { weariness: simulation.weariness.korund !== undefined ? { korund: simulation.weariness.korund } : {} } : {}),
    ...(simulation.reputation ? { reputation: simulation.reputation.korund !== undefined ? { korund: simulation.reputation.korund } : {} } : {}),
    ...(simulation.napReputationRefusals ? { napReputationRefusals: simulation.napReputationRefusals.filter(item => involves(item.proposer, item.other)) } : {}),
  };
}
const columns = 'id,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind';
const publicWar = (row: Row, now: number): PublicWar => {
  const times = { declaredAt: Number(row.declared_at), mobilizationEndsAt: Number(row.mobilization_ends_at), endedAt: row.ended_at === null ? null : Number(row.ended_at) };
  return { id: row.id, attacker: row.attacker_nation, defender: row.defender_nation, casusBelli: row.casus_belli, declaredBy: row.declared_by, declaredAt: times.declaredAt,
    mobilizationEndsAt: times.mobilizationEndsAt, status: warStatus(times, now), endedAt: times.endedAt, endKind: row.end_kind,
    peaceLockEndsAt: times.endedAt !== null && row.end_kind === 'treaty' ? peaceLockEnd(times.endedAt) : null };
};

/** When the shard started: HARIMU_SHARD_STARTED_AT (epoch seconds or an ISO date) if set and valid, else the world clock's first epoch. null = unknown (fails closed). [ASSUMPTION] */
export async function shardStartedAt(db: GameDatabase, configured: string | undefined = (env as unknown as { HARIMU_SHARD_STARTED_AT?: string }).HARIMU_SHARD_STARTED_AT): Promise<number | null> {
  const text = configured?.trim();
  if (text) { const seconds = /^\d{9,11}$/.test(text) ? Number(text) : Math.floor(Date.parse(text) / 1000); if (Number.isSafeInteger(seconds) && seconds > 0) return seconds; }
  const clock = await db.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first<{ epoch_seconds: number }>().catch(tolerate(isMissingRelation, null));
  return clock ? Number(clock.epoch_seconds) : null;
}

/** Non-aggression pact between the two nations (docs 13.2: a pact bars declarations between its signatories). #402: wired to the treaty store from #308
 *  (`activeNonAggressionPact`: an in-force pact whose term has not ended; proposed, rejected, expired and broken pacts do not count). Read-only.
 *  A database without the treaties table (migration 0037) reads as no pact, so it still fails open there. [ASSUMPTION] The treaties flag is not re-checked:
 *  treaties are only ever written while HARIMU_DIPLOMACY_ENABLED is on, and a pact in force binds the declaration whatever the flag is now (fail closed). */
export const nonAggressionInForce = (db: GameDatabase, a: WarNationId, b: WarNationId, now: number) => activeNonAggressionPact(db, a, b, now);
async function pactInForce(check: NonNullable<DeclareWarOptions['nonAggression']>, db: GameDatabase, a: WarNationId, b: WarNationId, now: number): Promise<boolean> {
  try { return (await check(db, a, b, now)) === true; } catch (error) { if (isMissingRelation(error)) return false; throw error; }
}

/** #426: the grievance inputs the stores can answer today, read-only. A database without a table reads as 0 for that input (fail closed: nothing invented).
 *  #1527: border incidents count only with HARIMU_BORDER_INCIDENTS_ENABLED on (off: no read, 0): the defender's incidents against the attacker in the last 30 real days.
 *  Commons disputes have no store yet, so they are always false. A pact or trade treaty counts when the TARGET broke it (treaties.broken_by);
 *  an embargo counts while the target's embargo against the attacker is in force. [ASSUMPTION] Broken treaties carry no age limit (ARC gave a window only for border incidents).
 *  The ruling's "(or vice-versa while we still hold a grievance)" for the pact is not scored: it is ambiguous, so only the target's break counts (question on the PR). */
export async function readGrievanceInputs(db: GameDatabase, attacker: WarNationId, defender: WarNationId, now = Math.floor(Date.now() / 1000), incidents = borderIncidentsEnabled(env)): Promise<GrievanceInputs> {
  const broken = async (kind: 'non-aggression' | 'trade') => Boolean(await db.prepare("SELECT 1 AS found FROM treaties WHERE pair_key=? AND kind=? AND status='broken' AND broken_by=? LIMIT 1")
    .bind(pairKey(attacker, defender), kind, defender).first().catch(tolerate(isMissingRelation, null)));
  const embargo = Boolean(await db.prepare("SELECT 1 AS found FROM embargoes WHERE actor_nation=? AND target_nation=? AND status='in_force' LIMIT 1")
    .bind(defender, attacker).first().catch(tolerate(isMissingRelation, null)));
  return { napBrokenByTarget: await broken('non-aggression'), embargoAgainstUs: embargo, tradeTreatyBrokenByTarget: await broken('trade'),
    borderIncidents: incidents ? await borderIncidentCount(db, defender, attacker, now) : 0, openCommonsDispute: false };
}
/** #426: player-facing refusal lines. Same sentences as the proposed second variants in Content's declaration refusal copy module (it is deliberately kept unwired, so it is
 *  not imported here); Content can move these into the copy module and wire them later. Only the docs' figures: 2 active offensive wars; the interval appears as a date. */
const limitLines: Record<DeclarationLimitBlock, string> = {
  rate_limit_declarations: 'The declaration was not made. This nation declared a war recently. It can declare again on {nextAt}.',
  rate_limit_active_wars: 'The declaration was not made. This nation already has 2 active offensive wars. An active war has to end first.',
  casus_belli_insufficient: 'The declaration was not made. A declaration is offered only when real grievances warrant it.',
};
const limitText = (block: DeclarationLimitBlock, lastDeclaredAt: number | null) =>
  fillWarText(limitLines[block], { nextAt: lastDeclaredAt === null ? '' : new Date(declarationNextDay(lastDeclaredAt) * 1000).toISOString().slice(0, 10) });
/** #426: the declaration rate limits and the casus belli gate. Read-only; null when the declaration may go ahead. */
async function declarationLimit(db: GameDatabase, attacker: WarNationId, defender: WarNationId, now: number) {
  const last = await db.prepare('SELECT MAX(declared_at) AS last FROM wars WHERE attacker_nation=?').bind(attacker).first<{ last: number | null }>();
  const open = await db.prepare('SELECT COUNT(*) AS n FROM wars WHERE attacker_nation=? AND ended_at IS NULL').bind(attacker).first<{ n: number }>();
  const lastDeclaredAt = last?.last == null ? null : Number(last.last);
  const block = declarationLimitBlock({ now, lastDeclaredAt, activeOffensiveWars: Number(open?.n ?? 0), grievance: grievanceScore(await readGrievanceInputs(db, attacker, defender, now)) });
  return block ? fail(409, block, limitText(block, lastDeclaredAt)) : null;
}

export type DeclareWarCommand = { attacker: string; defender: string; casusBelli?: string; declaredBy: string; requestId: string };
export type DeclareWarOptions = { enabled: boolean; limits?: boolean; shardStartedAt?: number | null; nonAggression?: (db: GameDatabase, a: WarNationId, b: WarNationId, now: number) => Promise<boolean> | boolean };
const fail = (status: 400 | 403 | 409, reason: string, error: string) => ({ ok: false as const, status, reason, error });
const blockedText: Record<DeclarationBlock, (defender: string) => string> = {
  founding_period: () => blockedDeclaration.foundingPeriod.text,
  non_aggression: defender => blockedDeclaration.nonAggression.text.replace('{defender}', defender.slice(0, WAR_NAME_MAX)),
  peace_lock: defender => blockedDeclaration.peaceLock.text.replace('{defender}', defender.slice(0, WAR_NAME_MAX)),
  caretaker: () => blockedDeclaration.caretaker.text,
};

/** #1363: true while Kindle's outgoing President is a caretaker. Same helper as a presidential treasury spend (`kindleOutgoingPresidentIsCaretaker`). */
export async function kindleDeclarationCaretaker(db: GameDatabase, now: number): Promise<boolean> {
  return kindleOutgoingPresidentIsCaretaker(db, now);
}

/** Server-side only (the AI leadership path calls this; no route does). Rejects during the Founding Period, under a non-aggression pact,
 *  within 10 real days after a ceasefire or peace treaty, and (#1363) during Kindle's certified transition week. Idempotent per requestId. Writes one `wars` row; mobilization ends 48 real hours later. */
export async function declareWar(db: GameDatabase, command: DeclareWarCommand, now: number, options: DeclareWarOptions) {
  if (!options.enabled) return fail(403, 'disabled', 'War declarations are not open yet.');
  if (!Number.isSafeInteger(now) || now < 0) throw new Error('Invalid authoritative world time.');
  if (!requestIdOk(command.requestId)) return fail(400, 'bad_request', 'A request id is required.');
  if (!isWarNation(command.attacker) || !isWarNation(command.defender) || command.attacker === command.defender) return fail(400, 'bad_nations', 'A war needs two different nations (Kindle, Korund or Aurelle).');
  const declaredBy = cleanLabel(command.declaredBy, warConfig.actorMax);
  if (!declaredBy) return fail(400, 'bad_request', 'The declaring AI leader must be named.');
  const casusBelli = cleanLabel(command.casusBelli ?? '', warConfig.casusBelliMax);
  const prior = await db.prepare(`SELECT ${columns} FROM wars WHERE request_id=?`).bind(command.requestId).first<Row>();
  if (prior) return prior.attacker_nation === command.attacker && prior.defender_nation === command.defender
    ? { ok: true as const, replay: true as const, war: publicWar(prior, now) } : fail(409, 'request_reused', 'That request id was already used for a different declaration.');
  const pair = pairKey(command.attacker, command.defender);
  const started = options.shardStartedAt !== undefined ? options.shardStartedAt : await shardStartedAt(db);
  const nonAggression = await pactInForce(options.nonAggression ?? nonAggressionInForce, db, command.attacker, command.defender, now);
  const lastPeace = await db.prepare("SELECT MAX(ended_at) AS ended_at FROM wars WHERE pair_key=? AND end_kind='treaty'").bind(pair).first<{ ended_at: number | null }>();
  const caretaker = command.attacker === 'kindle' && await kindleDeclarationCaretaker(db, now);
  const block = declarationBlock({ now, shardStartedAt: started, nonAggression, lastTreatyEndedAt: lastPeace?.ended_at == null ? null : Number(lastPeace.ended_at), caretaker });
  if (block) return fail(409, block, blockedText[block](warNationNames[command.defender]));
  if (options.limits) { const limited = await declarationLimit(db, command.attacker, command.defender, now); if (limited) return limited; }
  const id = `war-${command.requestId}`;
  // The unique open-war-per-pair index and the request id make concurrent declarations safe: only one insert can land.
  // #426/#575 RACE SAFETY: the per-nation limit clauses below (one declaration per interval, at most 2 open offensive wars) are NOT atomic on their own: a bare guarded
  // INSERT ... SELECT ... WHERE NOT EXISTS lets two sessions both pass the guard under READ COMMITTED (measured on real Postgres: both landed in 58 of 60 rounds). They are
  // safe here because this statement goes through the database adapter, whose every write transaction takes `pg_advisory_xact_lock(<writer lock>)` right after BEGIN
  // (lib/postgres/database.ts), before this INSERT takes its snapshot, and holds it to COMMIT; SQLite/D1 has one writer. That lock is global, so it also covers a per-nation
  // key. Do NOT run this INSERT on a raw connection, and do not remove that lock without a per-nation replacement: tests/war-limits-postgres.test.mjs pins the lock order
  // (always runs) and proves exactly-once on real multi-connection Postgres (needs HARIMU_TEST_POSTGRES_URL; CI runs both against its postgres:17 service).
  await db.prepare(`INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM wars WHERE pair_key=? AND ended_at IS NULL)${options.limits
      ? ' AND NOT EXISTS (SELECT 1 FROM wars WHERE attacker_nation=? AND declared_at>?) AND (SELECT COUNT(*) FROM wars WHERE attacker_nation=? AND ended_at IS NULL)<?' : ''} ON CONFLICT DO NOTHING`)
    .bind(id, command.requestId, pair, command.attacker, command.defender, casusBelli, declaredBy, now, mobilizationEnd(now), pair,
      ...(options.limits ? [command.attacker, now - declarationLimits.intervalSeconds, command.attacker, declarationLimits.activeOffensiveMax] : [])).run();
  const saved = await db.prepare(`SELECT ${columns} FROM wars WHERE request_id=?`).bind(command.requestId).first<Row>();
  if (saved) return { ok: true as const, war: publicWar(saved, now) };
  // A concurrent declaration may have used the allowance between the check and the insert: say which limit it was.
  if (options.limits) { const limited = await declarationLimit(db, command.attacker, command.defender, now); if (limited) return limited; }
  return fail(409, 'war_exists', 'These nations are already at war.');
}

/** Test or admin path: ends an unfinished war. `treaty` (ceasefire or peace) starts the 10-day declaration lock; `other` does not [ASSUMPTION].
 *  #1054: `peaceRevert` (HARIMU_WAR_PEACE_REVERT_ENABLED and HARIMU_WAR_ENABLED) returns unceded captures. Off, this is the same write as before. */
export async function endWar(db: GameDatabase, warId: string, kind: WarEndKind, now: number, enabled: boolean, peaceRevert = false) {
  if (!enabled) return fail(403, 'disabled', 'War is not open yet.');
  const end = db.prepare('UPDATE wars SET ended_at=?,end_kind=? WHERE id=? AND ended_at IS NULL').bind(now, kind, warId);
  // #1054: the pending marker is in this same transaction, and only if this statement is what ended the war (ended_at = now). The square moves follow; if they do not, the world tick finishes that pending row. A treaty with no row is never touched.
  if (peaceRevert && kind === 'treaty') {
    const pending = pendingRevertStatement(db, warId, now, { gate: "EXISTS (SELECT 1 FROM wars WHERE id=? AND end_kind='treaty' AND ended_at=?)", gateBinds: [warId, now] });
    await db.batch([end, pending]);
    await revertPeaceCaptures(db, warId, now);
  } else await end.run();
  const row = await db.prepare(`SELECT ${columns} FROM wars WHERE id=?`).bind(warId).first<Row>();
  return row ? { ok: true as const, war: publicWar(row, now) } : fail(409, 'not_found', 'No such war.');
}

/** Read-only. With the flag off the caller does not call this; a database without migration 0031 reads as no wars. */
export async function readWars(db: GameDatabase, now: number): Promise<WarState> {
  // #679: the three reads are independent and read-only, so they share one round trip instead of three in a row.
  const [{ results: rows }, started, defenseWindows] = await Promise.all([
    db.prepare(`SELECT ${columns} FROM wars ORDER BY declared_at DESC, id LIMIT 20`).all<Row>().catch(tolerate(isMissingRelation, { results: [] as Row[] })),
    shardStartedAt(db), readDefenseWindows(db)]);
  return { wars: rows.map(row => publicWar(row, now)), foundingPeriodEndsAt: started === null ? null : foundingPeriodEnd(started), defenseWindows };
}

type WindowRow = { nation_id: WarNationId; start_hour_utc: number; changed_at: number };
const windowState = (nation: WarNationId, row: WindowRow | null | undefined): DefenseWindowState => row
  ? { startHourUtc: Number(row.start_hour_utc), changedAt: Number(row.changed_at), nextChangeAt: defenseWindowNextChange(Number(row.changed_at)) }
  : { startHourUtc: defaultDefenseStartHours[nation], changedAt: null, nextChangeAt: null };
/** #310: every nation's saved window, or its seed window when none was saved (read-only; a database without migration 0033 reads as all seeds). */
export async function readDefenseWindows(db: GameDatabase): Promise<Record<WarNationId, DefenseWindowState>> {
  const rows = (await db.prepare('SELECT nation_id,start_hour_utc,changed_at FROM war_defense_windows').all<WindowRow>().catch(tolerate(isMissingRelation, { results: [] as WindowRow[] }))).results;
  return Object.fromEntries(warNations.map(nation => [nation, windowState(nation, rows.find(row => row.nation_id === nation))])) as Record<WarNationId, DefenseWindowState>;
}
/** Start hours only, in the shape canResolveCityAssault takes. */
export const defenseStartHours = (windows: Record<WarNationId, DefenseWindowState>) => Object.fromEntries(warNations.map(nation => [nation, windows[nation].startHourUtc])) as Record<WarNationId, number>;

export type SetDefenseWindowCommand = { nation: string; startHourUtc: number; setBy: string };
/** Server-side only (the AI leader's path would call it; no route does). Saves a nation's daily defense window. The first pick is free; after that a window
 *  can change at most once per 7 real days [ASSUMPTION, defenseWindowConfig.changeCooldownSeconds]. One atomic upsert, so concurrent changes cannot both land.
 *  Asking for the hour a nation already has changes nothing and does not start the cooldown. */
export async function setDefenseWindow(db: GameDatabase, command: SetDefenseWindowCommand, now: number, enabled: boolean) {
  if (!enabled) return fail(403, 'disabled', 'War is not open yet.');
  if (!Number.isSafeInteger(now) || now < 0) throw new Error('Invalid authoritative world time.');
  if (!isWarNation(command.nation)) return fail(400, 'bad_nations', 'A defense window belongs to Kindle, Korund or Aurelle.');
  if (!isDefenseStartHour(command.startHourUtc)) return fail(400, 'bad_hour', 'The window start must be a whole UTC hour from 0 to 23.');
  const setBy = cleanLabel(command.setBy, warConfig.actorMax);
  if (!setBy) return fail(400, 'bad_request', 'The AI leader setting the window must be named.');
  const current = windowState(command.nation, await db.prepare('SELECT nation_id,start_hour_utc,changed_at FROM war_defense_windows WHERE nation_id=?').bind(command.nation).first<WindowRow>());
  if (current.startHourUtc === command.startHourUtc) return { ok: true as const, unchanged: true as const, window: current };
  if (!defenseWindowChangeAllowed(current.changedAt, now)) return fail(409, 'window_cooldown', 'This nation changed its defense window recently. It can change again after the cooldown.');
  await db.prepare(`INSERT INTO war_defense_windows (nation_id,start_hour_utc,set_by,changed_at) VALUES (?,?,?,?)
    ON CONFLICT(nation_id) DO UPDATE SET start_hour_utc=excluded.start_hour_utc,set_by=excluded.set_by,changed_at=excluded.changed_at WHERE war_defense_windows.changed_at<=?`)
    .bind(command.nation, command.startHourUtc, setBy, now, now - defenseWindowConfig.changeCooldownSeconds).run();
  const saved = windowState(command.nation, await db.prepare('SELECT nation_id,start_hour_utc,changed_at FROM war_defense_windows WHERE nation_id=?').bind(command.nation).first<WindowRow>());
  return saved.startHourUtc === command.startHourUtc ? { ok: true as const, unchanged: false as const, window: saved }
    : fail(409, 'window_cooldown', 'This nation changed its defense window recently. It can change again after the cooldown.');
}

export type WarNewsItem = { id: string; title: string; text: string; occurredAt: number; source: 'deterministic'; kind: 'template' | 'decree' };
const fill = fillWarText;
/** National news lines for one reader's nation, derived from the war records (read-only, never published as a game event): the declaration in that
 *  nation's voice (ours / against us / the world), the end of mobilization, and the end of the war. Occurred-at values are milliseconds.
 *  #1379: Korund State Media omits `world` (foreign-war) items — docs §11.5 information fog, §8.6, Korund Freedoms. Kindle and Aurelle are unchanged. */
export function warNewsItems(wars: PublicWar[], readerNation: string, options: { revealForeign?: boolean } = {}): WarNewsItem[] {
  if (!isWarNation(readerNation)) return [];
  const notices = noticesFor(readerNation);
  if (!notices) return [];
  const kind = readerNation === 'aurelle' ? 'decree' as const : 'template' as const;
  const items: WarNewsItem[] = [];
  for (const war of wars) {
    const names = { attacker: warNationNames[war.attacker], defender: warNationNames[war.defender], casusBelli: war.casusBelli };
    const side = war.attacker === readerNation ? 'ours' as const : war.defender === readerNation ? 'against-us' as const : 'world' as const;
    if (side === 'world' && readerNation === 'korund' && !options.revealForeign) continue; // #1379: foreign headlines stay off the official feed; #1598 radio can reveal them
    const notice = notices.notices[side];
    items.push({ id: `war:${war.id}:declared`, title: fill(notice.headline, names), text: fill(war.casusBelli ? notice.body : notice.bodyNoGrievance, names), occurredAt: war.declaredAt * 1000, source: 'deterministic', kind });
    if (war.endedAt === null || war.endedAt >= war.mobilizationEndsAt) {
      if (war.status !== 'mobilizing') {
        const over = endedNoticesFor(readerNation)!.notices[side];
        items.push({ id: `war:${war.id}:mobilized`, title: fill(over.headline, names), text: fill(over.body, names), occurredAt: war.mobilizationEndsAt * 1000, source: 'deterministic', kind: over.aiBadge && readerNation === 'aurelle' ? 'decree' : 'template' });
      }
    }
    if (war.endedAt !== null) {
      const lockEnds = war.peaceLockEndsAt === null ? '' : new Date(war.peaceLockEndsAt * 1000).toISOString().slice(0, 10);
      items.push({ id: `war:${war.id}:ended`, title: 'The war has ended', text: fill(war.endKind === 'treaty' ? mobilizationStatus.ended.treaty.text : mobilizationStatus.ended.other.text, { peaceLockEnds: lockEnds }), occurredAt: war.endedAt * 1000, source: 'deterministic', kind });
    }
  }
  return items;
}
