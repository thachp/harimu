/** #1728 ARC D1: build-time flag NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD (UI_PACK 86, "true" in preview, "false" in production) for the read-only page at /world.
 *  Only the exact string "true" enables it. Off: /world is the same 404 as today.
 *  #1727: the server component calls readWorldSnapshot directly (no HTTP self-fetch). The client still polls GET /api/world/snapshot. */
export function worldDashboardEnabled(value: string | undefined = process.env.NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD): boolean { return value === 'true'; }
export const worldDashboardRefreshMs = 60_000;
export const downloadCommand = 'npx harimu start';
/** #1727: plain line when GRAY 131 is off or the snapshot read throws. No new flag. */
export const worldDashboardUnavailable = 'World data is unavailable right now.';
