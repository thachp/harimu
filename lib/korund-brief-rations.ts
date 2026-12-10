/** #1713 (docs §11.2: the Morning brief lists "notifications (bills, rations, ballots, petitions)"): HARIMU_KORUND_BRIEF_RATIONS_ENABLED (GRAY 129, HARIMU_GRAY_PACK_2).
 *  The flag only decides whether the Korund brief shows the ration counter notice; the notice itself is rationCounterNotice() in lib/civic-inbox.ts. */
import { flagOn } from './flag-pack.mjs';

export const KORUND_BRIEF_RATIONS_FLAG = 'HARIMU_KORUND_BRIEF_RATIONS_ENABLED';
export const korundBriefRationsEnabled = (env: unknown) => flagOn(env, KORUND_BRIEF_RATIONS_FLAG);
