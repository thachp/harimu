/** #1728 ARC D1: build-time flag NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD (UI_PACK, "true" in preview, "false" in production) for the read-only page at /world.
 *  Only the exact string "true" enables it. Off: /world is the same 404 as today. The page reads only GET /api/world/snapshot. */
export function worldDashboardEnabled(value: string | undefined = process.env.NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD): boolean { return value === 'true'; }
export const worldDashboardRefreshMs = 60_000;
export const downloadCommand = 'npx harimu start';
