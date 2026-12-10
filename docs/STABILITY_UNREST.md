# Stability and Unrest score (#69)

Per-nation **Stability** (0–100) and **Unrest** (0–100) for Kindle, Korund and Aurelle, recalculated once per game day. This is the input contract for #70 (Korund purge) and #71 (Aurelle Rising). Source: `lib/stability.ts`. No AI is involved; scores are deterministic rules.

## Update cadence

- One score per nation per **world tick** (`tickSeconds = 7200`, one game day = two real hours).
- Written by `advanceWorld` (`lib/world-simulation.ts`) in the same batch as the tick row. That is the existing request-driven job: any `/api/world` or `/api/citizen` visit processes up to three overdue ticks.
- Idempotent: primary key `(nation_id, tick)` with `INSERT OR IGNORE`. A retried or concurrent tick never rewrites a recorded day.
- Inputs are read as of the tick's `scheduled_at` (catch-up ticks read current records, same as government proposals).

## Factors

Scores are deterministic rules over records the game already keeps. Exact weights and formulas live in `lib/stability.ts` only and are intentionally not published here.

- **Food:** how many of the nation's citizens ate recently. Better coverage raises Stability and lowers Unrest.
- **Work:** how many citizens took a shift recently. Higher turnout raises Stability and lowers Unrest.
- **Promise-keeping:** how often the government accepted, rather than deferred, reviewed petitions over the past week. No reviews is neutral.
- **Petition backlog:** petitions still awaiting review, relative to population. A larger backlog lowers Stability and raises Unrest.
- **Festival holiday (#291, only while `HARIMU_FAITH_ENABLED` is on):** on the game day of an endorsed festival (today Aurelle's Night of Names and Oath Day) the nation gets a small Stability bonus, and a work-turnout shortfall is not counted against it ("one fewer shift", GDD 14.4). The bonus size is an [ASSUMPTION]. The `festival` term appears in the breakdown only on those days.

- **War weariness (#423, only while `HARIMU_WAR_ENABLED` and `HARIMU_WAR_WEARINESS_ENABLED` are on):** each full game week a nation's war has been active adds Unrest (more in Kindle, less in Korund). The `war` term appears in the Unrest breakdown only while a war adds something, and it is clamped to what is left under 100 (the other Unrest terms can already reach 100). Nothing is stored for it beyond the daily score: it is derived from the `wars` table at the tick's time. With `HARIMU_WAR_WEARINESS_LOSSES_ENABLED` also on (#495), the frontier squares a nation has lost to city captures in its active wars (`city_captures.squares_transferred`) during the rolling game week before the tick add capped Unrest too, netted against the squares that nation truly recaptured in the same week (squares an earlier capture had taken from it, per `city_capture_squares.from_nation`), floored at 0 (squares a holder privately kept are not lost) add capped Unrest too. Casualties still read zero because nothing records them. Numbers are [ASSUMPTION]s in `lib/war-rules.ts`.

- **Currency Confidence (#1506, only while `HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED` and `HARIMU_CROWN_DEBASEMENT_ENABLED` are on):** docs §10.1 lists Currency Confidence among the daily Stability inputs; §12.4 says Currency Confidence (0–100) "feeds Stability". Aurelle only; no Unrest term. The Stability step reuses the stored `crown_decrees.confidence_after` as of the tick's `scheduled_at` (latest decree with `decreed_at` at or before that instant; baseline 100 when there is no such decree). While `HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED` is also on with `HARIMU_WAR_ENDINGS_ENABLED` (#1515, docs §12.4 "lost wars"), that input is the stored decree Confidence minus a war-loss term: −10 per enacted Aurelle surrender or ceding concession as of the tick's `scheduled_at` by `decided_at`, the term capped at −30, Confidence floored at 0, never positive; a missing `war_end_terms` table leaves the decree-only value. While `HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED` (GRAY 128) is also on (#1700, docs §12.4 "Currency Confidence … falls with … sanctions"), the same Confidence (here and on the Aurelle plan panel's `mint.currencyConfidence`, as of now) is lowered by a second, separate term after the war-loss term: −5 per in-force embargo (#363) imposed on Aurelle and −3 per in-force targeted goods sanction (#601) imposed on Aurelle, the combined term capped at −15 (separate from the −30 lost-war cap), as of the tick's `scheduled_at` by `imposed_at`/`lifted_at` (`imposed_at ≤ at` and `lifted_at` null or `> at`), no decay, Confidence clamped to 0–100 and never raised. Only measures against Aurelle count; measures Aurelle imposes do not. Each measure counts only while its own flag is on too (`HARIMU_EMBARGO_ENABLED`, `HARIMU_TARGETED_SANCTIONS_ENABLED`) with `HARIMU_CROWN_DEBASEMENT_ENABLED`. Overlap (ARC on #1700, option B, mirroring #1689): a targeted sanction counts 0 when an embargo this term is counting covers the same pair, and in full when it is not. **Accepted double hit (ARC on #1700, option A):** an embargo against Aurelle can lower Aurelle's Stability twice, once directly through the #1526 `embargo` term and once through the Confidence → #1506 `currency` input. Stability and Confidence are separate channels, and the −15 cap bounds the knock-on effect through #1506. Confidence only: nothing on World Reputation, Unrest, parity or rates. Missing `embargoes` or `goods_sanctions` tables count 0. Flag off: Confidence is byte-identical and neither table is read. [ASSUMPTION, ARC on #1506]: 0 Stability points at Confidence ≥ 90, then −1 per 5 below 90, capped at −10; the term never raises Stability. The `currency` term appears in the breakdown whenever the input is present (including a 0-point term at baseline 100). A missing `crown_decrees` table adds no term. Flag off: inputs and breakdown are unchanged and `crown_decrees` is not read.

- **Embargoes (#1526, only while `HARIMU_EMBARGO_STABILITY_ENABLED` and `HARIMU_EMBARGO_ENABLED` are on):** a bilateral stand-in for docs §13.3, which names Stability under multilateral sanctions (“the target's prices and Stability are hit in proportion to how much trade it loses”) and says sanctions also hurt the sanctioning economy (lost exports). Kindle, Korund and Aurelle. Stability only; no Unrest term. An in-force embargo as of the tick's `scheduled_at` (`imposed_at` at or before that instant, and `lifted_at` null or after it) costs the target −4 and the sanctioner −1; the combined term is capped at −8 and never positive. [ASSUMPTION, ARC on #1526]. The `embargo` term appears in the breakdown only when the points are non-zero, as one combined line. A missing `embargoes` table adds no term. Flag off: inputs and breakdown are unchanged and `embargoes` is not read.

- **Targeted goods sanctions (#1689, only while `HARIMU_TARGETED_SANCTIONS_ENABLED` and `HARIMU_EMBARGO_STABILITY_ENABLED` are both on):** the same bilateral stand-in as the embargo term, for docs §13.3 Feedback (“sanctions also hurt the sanctioning economy (lost exports), so they are a real choice, not a free punishment”). Kindle, Korund and Aurelle. Stability only; no Unrest term. A targeted goods sanction (#601) in force as of the tick's `scheduled_at` (`imposed_at` at or before that instant, and `lifted_at` null or after it) costs the target −2 and the sanctioner −1; each sanction counts once whatever goods it lists; the combined term is capped at −4 and never positive. [ASSUMPTION, ARC on #1689]. A sanction counts 0 when the #1526 embargo term is charging an in-force embargo on the same pair at that instant (ARC 7583478514 on #1689); both terms read the same gate predicate `embargoStabilityTermCharging` (`HARIMU_EMBARGO_STABILITY_ENABLED` and `HARIMU_EMBARGO_ENABLED`), so a pair is never charged by neither term. If an embargo row exists but its term is off (for example `HARIMU_EMBARGO_ENABLED` off), the sanction counts in full. It is a separate `sanctions` breakdown term, shown only when the points are non-zero, and the embargo term and its −8 cap are unchanged. A missing `goods_sanctions` table adds no term; a missing `embargoes` table means no pair is covered. Either flag off: inputs and breakdown are unchanged and neither table is read for this term.

Each factor has a bounded contribution, so both scores always stay within 0–100 without clamping, and **the stored breakdown always sums exactly to the score**.

## Storage

`nation_stability_scores(nation_id, tick, scheduled_at, computed_at, stability, unrest, inputs_json, breakdown_json)`, PK `(nation_id, tick)`, index `(nation_id, scheduled_at)`. Migrations: `drizzle/0012_nation_stability.sql`, `db/postgres/0012_nation_stability.sql`.

## Server API (for #70 / #71)

```ts
import {latestStability, stabilityHistory, unrestAtOrAbove} from '@/lib/stability';

type StabilityRecord = {
  nationId: 'kindle'|'korund'|'aurelle'; tick: number; scheduledAt: number; // unix seconds
  stability: number; unrest: number;                                         // integers 0..100, raw truth
  inputs: {citizens; fed; worked; promisesKept; promisesBroken; petitionBacklog}; // counts
  breakdown: {stability: ScoreTerm[]; unrest: ScoreTerm[]};                 // ScoreTerm = {input, points, detail}
};

latestStability(db, nationId): Promise<StabilityRecord | null>
stabilityHistory(db, nationId, nowSeconds, sinceSeconds = 7*86400): Promise<StabilityRecord[]> // oldest first, (now−since, now]
unrestAtOrAbove(db, nationId, threshold, nowSeconds, days = 7):
  Promise<{days: number; recordedDays: number; sustainedSeconds: number}>
computeStability(inputs): {stability, unrest, breakdown}   // pure
```

- `days`: distinct real UTC days in the window where **every** recorded score had Unrest ≥ threshold. #70: `days >= 7` with `days = 7`.
- `sustainedSeconds`: real time covered by the current unbroken run of scores ≥ threshold ending at the latest score. Each qualifying score counts as one full tick (2 h; 24 consecutive = 48 h). The run only continues across consecutive ticks: a missing or never-processed tick breaks it, so gaps never count as Unrest (#142). #71: `sustainedSeconds >= 48*3600` at threshold 60.
- **`sustainedSeconds` undercounts, never overcounts.** Ticks are processed only when someone visits (at most three overdue ticks per visit). Ticks that are never processed have no score, and a missing tick ends the run. So after quiet periods or skipped catch-up the value can be lower than the real time Unrest stayed high. Callers should treat it as a conservative lower bound, and #71 should not expect it to be exact.
- Server code reads the raw truth for every nation, including Korund.

## Citizen-facing view

`SimulationState.stability: PublicStability[]` on `/api/world` and `/api/citizen` (the `simulation` field), rendered by `app/stability-panel.tsx` in the Government panel.

- Kindle / Aurelle: `{kind: 'measured', nationId, tick, scheduledAt, stability, unrest, breakdown}`.
- Korund (GDD 8.6, architect decision on #95): `{kind: 'state-approved', nationId, tick, scheduledAt, approvedStability, systemStats: {citizensApprox, foodSupply, workTurnout}}`. `approvedStability` is a constant (92). The system stats are truthful but coarse: `citizensApprox` is the true count rounded to the nearest 10, and `foodSupply` / `workTurnout` are the true rates as `'Low' | 'Mid' | 'High'` bands. Raw Stability, Unrest, the breakdown and exact inputs are never sent to clients, so the true score cannot be reconstructed. True values stay server-side (`latestStability` etc.).

## Out of scope

Grievance/repression, war score, inequality, Unrest events and Crisis. Add new inputs as extra `ScoreTerm`s, keeping the ranges so the sum stays within 0..100.

- **Catch-up reads that day's records (#142).** Every input is windowed on the tick's scheduled time, including petition backlog: a petition resolved after that time still counts as backlog for the earlier tick.

## Score writes and repair (#159)

Scores are written after each tick commits, so a missing `nation_stability_scores` table (migration 0012 not applied) cannot abort a tick. Every world pass rewrites the scores of any recent tick that lacks them (the catch-up window plus 12 ticks, i.e. one real day). That way a transient write failure is repaired on the next request and does not leave a gap that breaks the sustained-Unrest run. Writes use `INSERT OR IGNORE`, so repeated passes add nothing.
