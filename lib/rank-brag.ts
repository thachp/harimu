/** #1600 (docs world/nations/kindle-republic "Gameplay hooks": "human citizens can publicly brag about income and rank", §11.6 Kindle ladder): one voluntary
 *  city chat line naming only the citizen's own civic rank. Pure and import-free: the server derives the rank, composes the line, and posts it; the client never sends text.
 *  Rank only (no income, wallet, shift or time figure). The lowest step has nothing to share. All wording is new: proposal.
 *  Active only when HARIMU_RANK_BRAG_ENABLED, HARIMU_CIVIC_RANK_ENABLED and HARIMU_CITY_CHAT_ENABLED are all "true" (GRAY 116). */
import { flagOn } from './flag-pack.mjs';

export const RANK_BRAG_FLAG = 'HARIMU_RANK_BRAG_ENABLED';
export const RANK_BRAG_LOWEST_RANK = 'Resident';
export const rankBragEnabled = (env: unknown) => flagOn(env, RANK_BRAG_FLAG)
  && (env as { HARIMU_CIVIC_RANK_ENABLED?: string })?.HARIMU_CIVIC_RANK_ENABLED === 'true'
  && (env as { HARIMU_CITY_CHAT_ENABLED?: string })?.HARIMU_CITY_CHAT_ENABLED === 'true';
export const rankBragLine = (rank: string | null | undefined): string | null =>
  typeof rank === 'string' && rank.trim() && rank !== RANK_BRAG_LOWEST_RANK ? `I hold the civic rank of ${rank} in the Kindle Republic.` : null; // proposal: true
export const rankBragLineProposal = true;
