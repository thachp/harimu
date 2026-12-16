/** #1727 ARC item (c), from #1747 item 6: numeric timestamps alongside display strings in the public world reads, behind
 *  HARIMU_WORLD_NUMERIC_FIELDS_ENABLED (GRAY 139, dense index 138). Adds `occurredAtUnix` next to `occurredAt` on snapshot `news[]` and on GET /api/world
 *  `worldEvents[]`, and (after #1760) the realtime `world.headline` data, which has the same shape as `news[]`. `world_events.occurred_at` is TEXT: game-written events store ISO-8601 UTC (`new Date(now * 1000).toISOString()`),
 *  the seed rows store display labels ("Today · 20:00", "Day 43 · 09:00") with no stored instant. occurredAtUnix is Unix seconds for a
 *  strict ISO value, otherwise null: no time is guessed for a label. Existing fields are never changed. Pure: no DB, no clock. */
import { flagOn } from './flag-pack.mjs';

export const WORLD_NUMERIC_FIELDS_FLAG = 'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED';
export const worldNumericFieldsEnabled = (env: unknown) => flagOn(env, WORLD_NUMERIC_FIELDS_FLAG);

const isoUtc = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

/** Unix seconds for a strict ISO-8601 UTC timestamp, else null. */
export function occurredAtUnix(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = isoUtc.exec(value);
  if (!m) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  // Reject impossible dates that Date.parse would roll over (e.g. 2026-02-30).
  const d = new Date(ms);
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() + 1 !== Number(m[2]) || d.getUTCDate() !== Number(m[3]) || d.getUTCHours() !== Number(m[4]) || d.getUTCMinutes() !== Number(m[5]) || d.getUTCSeconds() !== Number(m[6])) return null;
  return Math.floor(ms / 1000);
}

/** Flag on: each item gets occurredAtUnix after its occurredAt. Flag off: the same array, untouched. */
export function withOccurredAtUnix<T extends { occurredAt: unknown }>(items: T[], env: unknown): (T | (T & { occurredAtUnix: number | null }))[] {
  if (!worldNumericFieldsEnabled(env)) return items;
  return items.map(item => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(item)) { out[k] = v; if (k === 'occurredAt') out.occurredAtUnix = occurredAtUnix(v); }
    if (!('occurredAtUnix' in out)) out.occurredAtUnix = occurredAtUnix(item.occurredAt);
    return out as T & { occurredAtUnix: number | null };
  });
}
