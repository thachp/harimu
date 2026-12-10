/** #1645: Kindle Ballot Night ceremony on the #1117 election clock (docs §7.1: "Ballot Night: election results projected onto the Assembly dome").
 *  Derive on read from kindleElectionClock(), same real-UTC-day window as #1616 / #1623 / #1626 / #1637. No new clock, flag, table or copy.
 *  Wires the existing kindle-ballot-night Kindle Press template unchanged (source 'deterministic', no kind: ARC on #1645).
 *  A non-finite clock or instant emits nothing (#1643). Ballots, counts, certification, turnout and Stability stay unchanged. */
import { KINDLE_PRESIDENTIAL_TERM_MS, kindleElectionClock } from './kindle-election.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { pressPack } from './press-templates.ts';

/** The #1117 Ballot Night instant whose real UTC day contains `nowMs`, or null on any other day, a held cycle, or a non-finite clock. */
export function kindleBallotNightAt(cycleStartSeconds: number | null, nowMs: number): number | null {
  if (!Number.isFinite(nowMs)) return null;
  const now = Math.trunc(nowMs);
  const next = kindleElectionClock(cycleStartSeconds, now)?.nextBallotNightAt;
  if (next === undefined || !Number.isFinite(next)) return null;
  const day = utcDayStartMs(now);
  // The clock only names the next Ballot Night (strictly after now); the one before it is a real instant only if the clock itself says so.
  const last = next - KINDLE_PRESIDENTIAL_TERM_MS;
  if (kindleElectionClock(cycleStartSeconds, last - 1)?.nextBallotNightAt === last && utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

function ballotNightTemplate(): { title: string; text: string } {
  const row = pressPack('kindle')?.templates.find((item) => item.id === 'kindle-ballot-night');
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

/** One Kindle Press item for a Ballot Night instant. A non-finite instant emits nothing. */
export function kindleBallotNightItem(at: number | null) {
  if (at === null || !Number.isFinite(at)) return [];
  return [{ id: `kindle:ballot-night:${at}`, ...ballotNightTemplate(), occurredAt: at, source: 'deterministic' as const }];
}

/** One Kindle Press item on Ballot Night's UTC day, else none. */
export function kindleBallotNightNewsItems(cycleStartSeconds: number | null, nowMs: number) {
  return kindleBallotNightItem(kindleBallotNightAt(cycleStartSeconds, nowMs));
}
