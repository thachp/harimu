/** #384: flag-off invariant audit. Every HARIMU_*_ENABLED flag in wrangler.jsonc and wrangler.prod.jsonc is registered here with the test file that pins
 *  its flag-off path, and a guard fails when a flag is added, read in code or dropped without registering it. A sample of flags is spied directly:
 *  flag off makes no writes (and the Aurelle Rising GET adds no keys and opens no DB), each with a flag-on baseline that shows the same spy sees calls.
 *  The scheduled Worker opens the database only for jobs whose flags are on (lib/cron-gates.ts). Default values are pinned by wrangler-prod-501b. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { cronJobFlags, cronJobsOn } from '../lib/cron-gates.ts';
import { selectStorageBackend } from '../lib/storage-selection.ts';
import { expandFlagPacks } from '../lib/flag-pack.mjs';

const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const configs = { 'wrangler.jsonc': strip(readFileSync('wrangler.jsonc', 'utf8')), 'wrangler.prod.jsonc': strip(readFileSync('wrangler.prod.jsonc', 'utf8')) };
const declared = config => Object.keys(expandFlagPacks(config.vars)).filter(name => /^HARIMU_[A-Z0-9_]+_ENABLED$/.test(name)).sort();

// Flag -> the test file that pins its flag-off path (no writes / inert). Register every new flag here.
const flagOffPins = {
  HARIMU_ACCOUNT_ELECTION_POC_ENABLED: 'account-election.test.mjs',
  HARIMU_AI_NEWS_ENABLED: 'ai-news-gateway-140.test.mjs',
  HARIMU_AI_SECONDARY_PROVIDER_ENABLED: 'ai-failover-883.test.mjs', // #883 flag off: secondary is never called
  HARIMU_NOTABLES_ENABLED: 'ai-captured-drafts.test.mjs',
  HARIMU_AI_CABINET_RESPONSES_ENABLED: 'cabinet-response-ai.test.mjs',
  HARIMU_CITY_FOUNDING_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_CITY_EXPEDITION_ENABLED: 'city-expedition-1371.test.mjs', // #1371 flag off: founding SQL has no citizen count
  HARIMU_KORUND_MAP_FOG_ENABLED: 'korund-map-fog-1381.test.mjs', // #1381 flag off: map reads stay full
  HARIMU_CITY_LOCAL_BOOKS_ENABLED: 'city-local-books-1392.test.mjs', // #1392 flag off: orders stay on kindle
  HARIMU_KINDLE_NEWSPAPERS_ENABLED: 'kindle-newspapers-1453.test.mjs', // #1453 flag off: actions refused, no kindle_articles query
  HARIMU_AURELLE_RANKS_ENABLED: 'aurelle-ranks-1359.test.mjs', // #1359 flag off: no aurelleRank payload and no card
  HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED: 'korund-state-media-1469.test.mjs', // #1469 flag off: action refused, no korund_state_media_articles query
  HARIMU_AURELLE_BROADSHEETS_ENABLED: 'aurelle-broadsheets-1475.test.mjs', // #1475 flag off: Aurelle POST refused, no kindle_articles query
  HARIMU_TRADE_RENEWAL_ENABLED: 'trade-renewal-1490.test.mjs', // #1490 flag off: world tick with diplomacy on writes no renewal
  HARIMU_NAP_REPUTATION_GATE_ENABLED: 'nap-reputation-gate-1495.test.mjs', // #1495 flag off: ratification matches current dev (no low-reputation refusal)
  HARIMU_BATTLE_TERRAIN_ENABLED: 'battle-terrain-1491.test.mjs', // #1491 flag off: readBattles, the battles API, and the card line add no terrain keys
  HARIMU_REPUTATION_DEBASEMENT_ENABLED: 'reputation-debasement-1496.test.mjs', // #1496 flag off: Reputation is unchanged and crown_decrees is not read
  HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED: 'confidence-stability-1506.test.mjs', // #1506 flag off: Stability JSON is unchanged and crown_decrees is not read
  HARIMU_BORDER_INCIDENTS_ENABLED: 'border-incidents-1527.test.mjs', // #1527 flag off: purchase/founding batches and declareWar never touch border_incidents
  HARIMU_TREATY_BREAK_ENABLED: 'treaty-breaks-1507.test.mjs', // #1507 flag off: world tick with diplomacy on writes no break
  HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED: 'war-loss-confidence-1515.test.mjs', // #1515 flag off: Confidence is decree-only and war_end_terms is not read
  HARIMU_EMBARGO_STABILITY_ENABLED: 'embargo-stability-1526.test.mjs', // #1526 flag off: Stability JSON is unchanged and embargoes is not read
  HARIMU_AI_TREATY_EMBARGO_ENABLED: 'ai-treaty-embargo-1505.test.mjs', // #1505 flag off: no proposal, no lift, and the cron does not break a NAP
  HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED: 'city-expedition-travel-1537.test.mjs', // #1537 flag off: founding SQL and 200 response are unchanged and city_expeditions is not read (index 106)
  HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED: 'battle-frontier-capture-1541.test.mjs', // #1541 flag off: a stored attacker win writes no transfer, refusal, or square change
  HARIMU_ACCOUNT_EXPORT_ENABLED: 'account-export-1538.test.mjs', // #1538 flag off: the export route is 404 before auth or any read, and /api/citizen flags has no accountExport (index 108)
  HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED: 'newcomer-transfer-cap-1577.test.mjs', // #1577 flag off: fillListingSql unchanged, no created_at read, no newcomerCap key (GRAY 112)
  HARIMU_SPARK_CONFIDENCE_ENABLED: 'spark-confidence-1565.test.mjs', // #1565 flag off: the Reserve Board payload has no confidence key and the card has no confidence row (GRAY 111, index 111)
  HARIMU_CATCH_UP_ENABLED: 'catch-up-1587.test.mjs', // #1587 flag off: the heartbeat response has no catchUp key and is identical to today's (GRAY 113)
  HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED: 'assembly-turnout-1592.test.mjs', // #1592 flag off: closed Assembly midterm has no turnout key and does not scan citizens (GRAY 114, index 113)
  HARIMU_KORUND_HIDDEN_RADIO_ENABLED: 'hidden-radio-1598.test.mjs', // #1598 flag off: Korund reads have no hiddenRadio key, stay byte-identical, and do not read korund_radio_listens (GRAY 115, index 114)
  HARIMU_RANK_BRAG_ENABLED: 'rank-brag-1600.test.mjs', // #1600 flag off (or civic rank or city chat off): POST /api/citizen/civic-rank is 404 before auth or any read, /api/citizen has no rankBrag key and the card has no button (GRAY 116)
  HARIMU_KINDLE_TERM_LIMIT_ENABLED: 'term-limit-1612.test.mjs', // #1612 flag off: the Kindle government read has no presidentialTerms key, civic_elections is not read for it, and the leader panel has no term line (GRAY 117)
  HARIMU_KINDLE_LOCAL_ENABLED: 'kindle-local-1613.test.mjs', // #1613 flag off (or not Kindle): /api/citizen has no kindleLocal key, created_at is not parsed and the card has no Local line (GRAY 118)
  HARIMU_KINDLE_CYCLE_PHASE_ENABLED: 'cycle-phase-1639.test.mjs', // #1639 flag off: the Kindle government read has no cyclePhase key and the leader panel has no phase line (GRAY 119)
  HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED: 'assembly-next-open-1644.test.mjs', // #1644 flag off: GET /api/assembly has no nextOpen key and the Assembly panel has no next-election line (GRAY 120)
  HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED: 'presidential-next-open-1655.test.mjs', // #1655 flag off: GET /api/election has no nextOpen key and the presidential ballot has no next-vote line (GRAY 121)
  HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: 'assembly-deadline-1662.test.mjs', // #1662 flag off: the Kindle government read has no assemblyDeadline key and the deadlines list has no Mid-term Assembly election row (GRAY 122)
  HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED: 'aurelle-court-gazette-edition-1674.test.mjs', // #1674 flag off: the Aurelle edition is byte-identical and makes no extra query (GRAY 123)
  HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED: 'presidential-deadline-1678.test.mjs', // #1678 flag off: the Kindle government read has no presidentialDeadline key and the deadlines list has no Presidential vote row (GRAY 124)
  HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED: 'morning-brief-notifications-1681.test.mjs', // #1681 flag off: the citizen snapshot has no flags.briefNotifications and the brief passes no petitions or ballots (GRAY 125)
  HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED: 'morning-brief-assembly-ballot-1683.test.mjs', // #1683 flag off: the citizen snapshot has no assembly key and no extra read, and the brief lists no Assembly ballot (GRAY 138, dense index 137)
  HARIMU_KORUND_BRIEF_RATIONS_ENABLED: 'korund-brief-rations-1713.test.mjs', // #1713 flag off: the citizen snapshot has no flags.korundBriefRations and the Korund brief is byte-identical, no ration notice (GRAY 129)
  HARIMU_WORLD_SNAPSHOT_ENABLED: 'world-snapshot-1728.test.mjs', // #1728 flag off: GET /api/world/snapshot is a 404 before any read, byte-identical unset vs "false" (GRAY 131)
  HARIMU_SCHEDULED_WORLD_TICK_ENABLED: 'scheduled-world-tick-1733.test.mjs', // #1733 flag off: GET /api/world and POST /api/market/orders still call advanceWorld; the cron branch is not taken and getDatabase() is not called (GRAY 132, index 131)
  HARIMU_PROTOCOL_HEADER_ENABLED: 'protocol-header-1744.test.mjs', // #1744 flag off: every /api/* response is byte-identical to today, with or without a Harimu-Protocol request header, and /api/version stays {sha, builtAt} (GRAY 133, index 132)
  HARIMU_PROTOCOL_ENVELOPE_ENABLED: 'protocol-envelope-1727.test.mjs', // #1727 build (a) flag off: nothing imports lib/protocol-envelope.ts from worker/ or app/, so every response is unchanged (GRAY 134, index 133)
  HARIMU_CITY_ID_SUMMARY_ENABLED: 'city-id-summary-1727.test.mjs', // #1727 item (b) flag off: GET /api/world and GET /api/world/snapshot byte-identical, GET /api/cities/summary is a 404 before any read (GRAY 135, index 134)
  HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'http-error-envelope-1727.test.mjs', // #1727 §8.1 flag off: every /api/* response is byte-identical (no X-Request-Id, no code, no retryAfter) (GRAY 136, dense index 135; re-pins to 137 if #1683 merges first)
  HARIMU_REALTIME_WORLD_ENABLED: 'realtime-world-1727.test.mjs', // #1727 flag off: GET /api/realtime is the same 404 vinext gives a missing route, before any read (GRAY 137, dense index 136)
  HARIMU_WORLD_NUMERIC_FIELDS_ENABLED: 'world-numeric-1727.test.mjs', // #1727 item (c) flag off: GET /api/world and GET /api/world/snapshot byte-identical, no occurredAtUnix (GRAY 139, index 138, after #1758)
  HARIMU_REALTIME_CITY_ENABLED: 'realtime-city-1727.test.mjs', // #1727 slice 2 flag off: subscribe city:<slug> is the same Unknown topic error with no read, and CityPresence makes no push (GRAY 140, dense index 139)
  HARIMU_BEARER_ORIGIN_BYPASS_ENABLED: 'bearer-origin-bypass-1727.test.mjs', // #1727 A2 flag off: every same-origin check is unchanged, even for Bearer without a cookie (GRAY 141, dense index 140)
  HARIMU_REALTIME_NATION_ENABLED: 'realtime-nation-1727.test.mjs', // #1727 A5 flag off: nation:<slug> is the same Unknown topic error with no read (GRAY 142, dense index 141)
  HARIMU_REALTIME_ERROR_TOPIC_ENABLED: 'realtime-error-topic-1727.test.mjs', // #1727 flag off: /api/realtime error frames omit topic, byte-identical (GRAY 143, dense index 142)
  HARIMU_REALTIME_CITY_CHAT_ENABLED: 'realtime-city-chat-schemas-1727.test.mjs', // #1727 flag off: no city chat fan-out; schemas only until C2 (GRAY 144, dense index 143)
  HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED: 'pledge-tracker-1687.test.mjs', // #1687 flag off: the Kindle government read has no pledgeTracker key, no civic_elections read for it and the leader panel has no Platform pledges section (GRAY 126)
  HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED: 'party-plank-ranking-1703.test.mjs', // #1703 flag off (or plank votes off): the Kindle government read has no partyPlankRanking key, no plank read and the leader panel has no Party plank up-votes section (GRAY 127)
  HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED: 'crown-confidence-sanctions-1700.test.mjs', // #1700 flag off: Crown Confidence is byte-identical on the plan panel and the #1506 Stability input, and embargoes and goods_sanctions are not read (GRAY 128)
  HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED: 'cycle-calendar-1720.test.mjs', // #1720 flag off: the Kindle government read has no cycleCalendar key and the deadlines list has no Candidacy, Primaries or Campaign row (display only, no read)
  HARIMU_KINDLE_VOTER_TENURE_ENABLED: 'kindle-voter-tenure-1564.test.mjs', // #1564 flag off: the three vote routes never read citizens.created_at and their payloads carry no tenure key (index 109)
  HARIMU_CITY_TIER_GROWTH_ENABLED: 'city-tier-growth-952.test.mjs',
  HARIMU_CITY_TIER_UNLOCKS_ENABLED: 'city-tier-unlocks-979.test.mjs',
  HARIMU_CITY_TIER_FESTIVAL_NOTE_ENABLED: 'city-tier-festival-note-984.test.mjs',
  HARIMU_CITY_SPECIALTY_NOTE_ENABLED: 'city-specialty-note-996.test.mjs',
  HARIMU_SPA_WC_BONUS_ENABLED: 'spa-wc-recovery-798.test.mjs', // #798 flag off: the same recovery interval
  HARIMU_CITY_CAPTURE_NOTE_ENABLED: 'city-capture-note-1002.test.mjs',
  HARIMU_CITY_CAPTURE_HISTORY_ENABLED: 'city-capture-history-1028.test.mjs', // #1028 flag off: no capture read, no field
  HARIMU_CITY_IMPORTS_NOTE_ENABLED: 'city-imports-note-1001.test.mjs',
  HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED: 'city-civic-unit-note-1006.test.mjs',
  HARIMU_CITY_GOVERNOR_NOTE_ENABLED: 'city-governor-note-1007.test.mjs',
  HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED: 'city-tier-population-note-1014.test.mjs',
  HARIMU_SEASON_SEA_LANES_ENABLED: 'season-sea-lanes-1034.test.mjs', // #1034 flag off: freight and city panel unchanged
  HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED: 'city-festival-host-note-1285.test.mjs', // #1285 flag off: no festivalHostNote key, panel unchanged
  HARIMU_SQUARE_PURCHASE_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_SQUARE_POSTERS_ENABLED: 'square-posters-1341.test.mjs', // #1341 flag off: no poster read or write
  HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED: 'square-price-anti-snowball-1349.test.mjs', // #1349 flag off: listed and charged price stay 2500; purchase SQL is the #122 path
  HARIMU_TESSERA_EXCHANGE_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_TEST_FAUCET_ENABLED: 'test-faucet-631.test.mjs',
  HARIMU_LABOR_BUREAU_ENABLED: 'labor-bureau-235.test.mjs',
  HARIMU_CONFLUENCE_ENABLED: 'nation-playable.test.mjs',
  HARIMU_MERIDIAN_ENABLED: 'nation-openings.test.mjs',
  HARIMU_ILMAR_ENABLED: 'nation-openings.test.mjs',
  HARIMU_HOARVALE_ENABLED: 'nation-openings.test.mjs',
  HARIMU_VARKAND_ENABLED: 'nation-openings.test.mjs',
  HARIMU_VARKAND_NATIONAL_SERVICE_ENABLED: 'varkand-recruit-term-1095.test.mjs',
  HARIMU_WAR_EVACUATION_ENABLED: 'war-evacuation-1324.test.mjs', // #1324 flag off: capture moves no one and shows no notice
  HARIMU_VELDWOOD_ENABLED: 'nation-openings.test.mjs',
  HARIMU_FULMARA_ENABLED: 'nation-openings.test.mjs',
  HARIMU_GRAY_MARKET_ENABLED: 'gray-market-43.test.mjs',
  HARIMU_GRAY_DAILY_CAP_ENABLED: 'gray-daily-cap-736.test.mjs',
  HARIMU_GRAY_SUSPICION_ENABLED: 'gray-suspicion-749.test.mjs',
  HARIMU_GRAY_SEIZURE_ENABLED: 'gray-seizure-797.test.mjs',
  HARIMU_GRAY_RATION_RISE_ENABLED: 'gray-ration-rise-968.test.mjs', // #968
  HARIMU_KORUND_MEDALS_ENABLED: 'korund-medals-737.test.mjs',
  HARIMU_KORUND_STANDING_ENABLED: 'korund-standing-994.test.mjs',
  HARIMU_KORUND_SHORTFALL_ENABLED: 'korund-shortfall-759.test.mjs',
  HARIMU_KORUND_PLAN_STATS_ENABLED: 'korund-plan-stats-981.test.mjs', // #981 flag off: no plan stat, no quota read
  HARIMU_MARKET_FEE_ENABLED: 'market-fee-777.test.mjs',
  HARIMU_HOME_CITY_MOVE_ENABLED: 'home-city-move-781.test.mjs',
  HARIMU_INTERNAL_PERMIT_ENABLED: 'internal-residence-permit-992.test.mjs',
  HARIMU_VARKAND_ALERT_ENABLED: 'varkand-alert-1081.test.mjs',
  HARIMU_ENROLL_HOME_CITY_ENABLED: 'enroll-home-city-965.test.mjs',
  HARIMU_SAVINGS_SHIELD_ENABLED: 'savings-shield-824.test.mjs',
  HARIMU_KINDLE_SALES_TAX_ENABLED: 'kindle-sales-tax-844.test.mjs',
  HARIMU_MVP_JOB_TYPES_ENABLED: 'mvp-job-types-886.test.mjs',
  HARIMU_WALLET_STREET_RATE_ENABLED: 'wallet-street-rate-758.test.mjs',
  HARIMU_KORUND_TSR_VIEW_ENABLED: 'korund-tsr-view-1000.test.mjs',
  HARIMU_KORUND_RATION_CUT_ENABLED: 'korund-ration-cut-776.test.mjs',
  HARIMU_KORUND_RATION_STABILITY_ENABLED: 'korund-ration-stability-967.test.mjs',
  HARIMU_KORUND_STABILITY_RECOVERY_ENABLED: 'korund-stability-recovery-983.test.mjs',
  HARIMU_NATION_WORK_ENABLED: 'nation-work-490.test.mjs',
  HARIMU_NATION_READINESS_ENABLED: 'nation-readiness-486.test.mjs',
  HARIMU_FAVOR_DECAY_ENABLED: 'favor-decay-529.test.mjs',
  HARIMU_KINDLE_INCOME_TAX_ENABLED: 'kindle-income-tax-86.test.mjs',
  HARIMU_ORDER_BOOK_ENABLED: 'market-flag-off-344.test.mjs',
  HARIMU_MARKET_TICKER_ENABLED: 'market-ticker-459.test.mjs',
  HARIMU_AURELLE_RISING_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_AURELLE_COUP_ENABLED: 'aurelle-coup.test.mjs',
  HARIMU_AURELLE_CHARTERS_ENABLED: 'aurelle-charters-531.test.mjs',
  HARIMU_TESSERA_REWARDS_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_KINDLE_ASSEMBLY_ENABLED: 'assembly.test.mjs',
  HARIMU_PRIMARIES_ENABLED: 'primaries.test.mjs',
  HARIMU_TRAVEL_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_KORUND_PRESIDIUM_ENABLED: 'korund-presidium.test.mjs',
  HARIMU_FAITH_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_DIPLOMATIC_HALL_ENABLED: 'diplomatic-hall-599.test.mjs',
  HARIMU_MAP_OVERLAYS_ENABLED: 'map-overlays-82.test.mjs',
  HARIMU_CIVIC_RANK_ENABLED: 'civic-rank-741.test.mjs',
  HARIMU_ARMIES_ENABLED: 'army-units-738.test.mjs',
  HARIMU_RELIGIOUS_HARMONY_ENABLED: 'religious-harmony-842.test.mjs',
  HARIMU_ARMY_DRILLS_ENABLED: 'army-drills-738.test.mjs',
  HARIMU_ARMY_MAP_ENABLED: 'army-map-738.test.mjs',
  HARIMU_ARMY_SUPPLY_ENABLED: 'army-supply-738.test.mjs',
  HARIMU_ARMY_BATTLES_ENABLED: 'army-battles-738.test.mjs',
  HARIMU_WINTER_MARCH_ENABLED: 'winter-march-1038.test.mjs',
  HARIMU_ARMY_QUARTERMASTER_ENABLED: 'army-quartermaster-1053.test.mjs',
  HARIMU_I_VOTED_BADGE_ENABLED: 'i-voted-782.test.mjs',
  HARIMU_KINDLE_POLLING_ENABLED: 'kindle-polling-740.test.mjs',
  HARIMU_PLANK_VOTES_ENABLED: 'plank-votes-831.test.mjs',
  HARIMU_PARTY_DONATIONS_ENABLED: 'party-donations-863.test.mjs',
  HARIMU_KINDLE_RALLIES_ENABLED: 'rallies-867.test.mjs',
  HARIMU_AI_RALLY_SPEECHES_ENABLED: 'rally-speeches-876.test.mjs',
  HARIMU_CITY_CHAT_ENABLED: 'city-chat-881.test.mjs',
  HARIMU_GLOBAL_CHAT_ENABLED: 'global-chat-881.test.mjs',
  HARIMU_DM_CHAT_ENABLED: 'dm-chat-881.test.mjs',
  HARIMU_EMBASSY_CHAT_ENABLED: 'embassy-chat-882.test.mjs',
  HARIMU_CONGREGATION_CHAT_ENABLED: 'congregation-chat-1342.test.mjs',
  HARIMU_PARTY_CHAT_ENABLED: 'party-chat-1353.test.mjs',
  HARIMU_FOUNDING_PERIOD_ENABLED: 'founding-period-612.test.mjs',
  HARIMU_AURELLE_SUCCESSION_ENABLED: 'aurelle-succession-613.test.mjs',
  HARIMU_AURELLE_TSR_VIEW_ENABLED: 'aurelle-tsr-view-999.test.mjs', // #999 flag off: no crownRateMilli, no line
  HARIMU_RELOCATION_SUPPORT_ENABLED: 'relocation-support-470.test.mjs',
  HARIMU_LAND_TILES_ENABLED: 'land-tiles-467.test.mjs', // #467 flag off (and on): tables only, square purchase and capture() unchanged
  HARIMU_TARGETED_SANCTIONS_ENABLED: 'goods-sanctions-601.test.mjs',
  HARIMU_WAR_ENABLED: 'war-actions.test.mjs',
  HARIMU_WAR_WEARINESS_ENABLED: 'war-weariness.test.mjs',
  HARIMU_WAR_WEARINESS_LOSSES_ENABLED: 'war-weariness-losses-495.test.mjs',
  HARIMU_WAR_DECLARATION_LIMITS_ENABLED: 'war-limits.test.mjs',
  HARIMU_WAR_ASSEMBLY_ENABLED: 'war-assembly-427.test.mjs',
  HARIMU_WAR_LOSS_CAP_ENABLED: 'war-loss-cap-912.test.mjs',
  HARIMU_WAR_ENDINGS_ENABLED: 'war-endings-427.test.mjs',
  HARIMU_WAR_PEACE_REVERT_ENABLED: 'war-peace-revert-1054.test.mjs',
  HARIMU_DIPLOMACY_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_EMBARGO_ENABLED: 'embargo.test.mjs',
  HARIMU_CROWN_DEBASEMENT_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_CANVASSING_ENABLED: 'canvassing.test.mjs',
  HARIMU_TOWN_HALLS_ENABLED: 'town-hall.test.mjs',
  HARIMU_AI_TOWN_HALL_ANSWERS_ENABLED: 'town-hall.test.mjs',
  HARIMU_DEBATE_ENABLED: 'debate.test.mjs',
  HARIMU_AI_DEBATE_ANSWERS_ENABLED: 'debate.test.mjs',
  HARIMU_EMISSION_CAPS_ENABLED: 'emission-caps-885.test.mjs',
  HARIMU_SPARK_SUPPLY_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_LEDGER_RECONCILIATION_ENABLED: 'flag-off-audit-384.test.mjs',
  HARIMU_AI_COST_DASHBOARD_ENABLED: 'ai-costs-614.test.mjs',
  HARIMU_AI_REVIEW_QUEUE_ENABLED: 'ai-review-queue-753.test.mjs',
  HARIMU_REPORTS_ENABLED: 'reports-743.test.mjs',
  HARIMU_DORMANCY_ENABLED: 'dormancy-739.test.mjs',
  HARIMU_VOTE_BUYING_WATCH_ENABLED: 'vote-buying-watch-825.test.mjs',
  HARIMU_RISK_SCORING_ENABLED: 'risk-scoring-879.test.mjs',
  HARIMU_KILL_SWITCH_EVENTS_ENABLED: 'kill-switch-events-764.test.mjs',
  HARIMU_CLERK_RISK_SIGNALS_ENABLED: 'clerk-risk-signals-943.test.mjs',
  HARIMU_KINDLE_BUDGET_VIEW_ENABLED: 'kindle-budget-789.test.mjs',
  HARIMU_KINDLE_POLICY_LEDGER_ENABLED: 'policy-ledger-985.test.mjs',
  HARIMU_HOARVALE_ASSENT_ENABLED: 'hoarvale-assent-1089.test.mjs', // #1089 flag off: no bill read or write
  HARIMU_KINDLE_CERTIFICATION_ENABLED: 'kindle-certification-1016.test.mjs',
  HARIMU_WORLD_AGES_ENABLED: 'world-ages-1041.test.mjs', // #1041 flag off: no Age line
  HARIMU_FAITH_FESTIVAL_HUD_ENABLED: 'faith-festival-hud-1048.test.mjs', // #1048 flag off: the clock renders no faith-festival line
  HARIMU_SEASON_FARMING_ENABLED: 'season-farming-1033.test.mjs',
  HARIMU_SHIFT_SOFT_CAP_ENABLED: 'shift-soft-cap-1047.test.mjs', // #1047 flag off: no count, no refusal, no extra query
  HARIMU_VARKAND_DIRECTORATE_ENABLED: 'zzz-varkand-directorate-1085.test.mjs', // #1085 flag off: no directorate key
  HARIMU_VARKAND_PLEBISCITE_ENABLED: 'zzzz-varkand-plebiscite-1094.test.mjs', // #1094 flag off: no mandatePlebiscite key
  HARIMU_HOARVALE_MOOT_ENABLED: 'moot-term-1096.test.mjs', // #1096 flag off: no moot key
  HARIMU_VELDWOOD_COUNCIL_ENABLED: 'zzzz-veldwood-council-1098.test.mjs', // #1098 flag off: no federalCouncil key
  HARIMU_VELDWOOD_VOTE_DAY_ENABLED: 'zzzzzzz-veldwood-vote-day-1122.test.mjs', // #1122 flag off: no voteDayCalendar key
  HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED: 'zzzzzzzzzzz-veldwood-dividend-day-1159.test.mjs', // #1159 flag off: no dividendDay key
  HARIMU_FULMARA_COUNCIL_ENABLED: 'zzzzz-fulmara-council-1102.test.mjs', // #1102 flag off: no grandCouncil key
  HARIMU_FULMARA_RESOLUTIONS_ENABLED: 'zzzzzzzz-fulmara-resolutions-1130.test.mjs', // #1130 flag off: no resolutions key
  HARIMU_FULMARA_EXCHANGE_BELL_ENABLED: 'zzzzzzzzzz-fulmara-exchange-bell-1150.test.mjs', // #1150 flag off: no exchangeBell key
  HARIMU_FULMARA_CHARTER_DAY_ENABLED: 'zzzzzzzzzzzzz-fulmara-charter-day-1179.test.mjs', // #1179 flag off: no charterDay key
  HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED: 'zzzzzzzzzzzzz-fulmara-fair-wind-blessing-1184.test.mjs', // #1184 flag off: no fairWindBlessing key
  HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED: 'zzzzz-ilmar-sanctum-1107.test.mjs', // #1107 flag off: no sanctum key
  HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED: 'zzzzzzzzz-ilmar-feast-first-light-1137.test.mjs', // #1137 flag off: no feastOfFirstLight key
  HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED: 'zzzzzzzzzzzzz-ilmar-great-pilgrimage-1196.test.mjs', // #1196 flag off: no greatPilgrimage key
  HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED: 'zzzzzzzzz-ilmar-prism-contracts-1139.test.mjs', // #1139 flag off: no contracts key
  HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED: 'zzzzzz-confluence-party-1113.test.mjs', // #1113 flag off: no party key
  HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED: 'zzzzz-meridian-party-1114.test.mjs', // #1114 flag off: no partyState key
  HARIMU_MERIDIAN_EXAM_DAY_ENABLED: 'zzzzzzzz-meridian-exam-day-1133.test.mjs', // #1133 flag off: no examDay key
  HARIMU_MERIDIAN_TURBINE_DAY_ENABLED: 'zzzzzzzzzzzz-meridian-turbine-day-1175.test.mjs', // #1175 flag off: no turbineDay key
  HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED: 'zzzzzzzzzzzzz-meridian-congress-week-1189.test.mjs', // #1189 flag off: no congressWeek key
  HARIMU_WORLD_ATLAS_READS_ENABLED: 'zzzzzzzzzzzzz-world-atlas-reads-1193.test.mjs', // #1193 flag off: no nextFestival key
  HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED: 'zzzzzzzzzzzzzzz-ilmar-assembly-election-day-1212.test.mjs', // #1212 flag off: no assemblyElectionDay key
  HARIMU_ILMAR_CLEARING_ENABLED: 'zzzzzzzzzzzzzzz-ilmar-clearing-1245.test.mjs', // #1245 flag off: no clearing key
  HARIMU_KORUND_PLAN_CALENDAR_ENABLED: 'zzzzz-korund-plan-calendar-1116.test.mjs', // #1116 flag off: no planCalendar key
  HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED: 'zzzzzzzzzz-korund-chairman-birthday-1147.test.mjs', // #1147 flag off: no chairmanBirthday key
  HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED: 'zzzzzzzzzz-korund-peoples-congress-1170.test.mjs', // #1170 flag off: no peoplesCongress key
  HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED: 'zzzzzzzzzzzzz-confluence-congress-lanterns-1183.test.mjs', // #1183 flag off: no congressLanterns key
  HARIMU_AURELLE_CROWN_CALENDAR_ENABLED: 'zzzzzzz-aurelle-crown-1118.test.mjs', // #1118 flag off: no crownCalendar key
  HARIMU_AURELLE_HEARTH_NIGHT_ENABLED: 'zzzzzzzzzz-aurelle-hearth-night-1146.test.mjs', // #1146 flag off: no hearthNight key
  HARIMU_AURELLE_CORONATION_DAY_ENABLED: 'zzzzzzzzzzzzzz-aurelle-coronation-day-1191.test.mjs', // #1191 flag off: no coronationDay key
  HARIMU_AURELLE_CHARTER_FAIR_ENABLED: 'zzzzzzzzzzzzzz-aurelle-charter-fair-1197.test.mjs', // #1197 flag off: no charterFair key
  HARIMU_AURELLE_KITE_FESTIVAL_ENABLED: 'zzzzzzzzzzzzzzzz-aurelle-kite-festival-1243.test.mjs', // #1243 flag off: no kiteFestival key
  HARIMU_VARKAND_ROTATION_DAY_ENABLED: 'zzzzzzzzzzzzzzz-varkand-rotation-day-1207.test.mjs', // #1207 flag off: no rotationDay key
  HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED: 'zzzzzzzzzzzzzzzz-varkand-red-alert-cancels-1220.test.mjs', // #1220 flag off: the government read is unchanged
  HARIMU_CONFLUENCE_ASSEMBLY_ELECTION_ENABLED: 'zzzzzz-confluence-assembly-election-1123.test.mjs', // #1123 flag off: no assemblyElection key
  HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED: 'zzzzzzzzzzzz-confluence-quota-day-1169.test.mjs', // #1169 flag off: no quotaDay key
  HARIMU_KINDLE_ELECTION_CLOCK_ENABLED: 'zzzzzzz-kindle-election-1117.test.mjs', // #1117 flag off: no electionClock key
  HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED: 'zzzzzzzzz-kindle-founders-forge-1145.test.mjs', // #1145 flag off: no foundersForgeDay key
  HARIMU_KINDLE_MARKET_BELL_ENABLED: 'zzzzzzzzzzz-kindle-market-bell-1164.test.mjs', // #1164 flag off: no marketBell key
  HARIMU_KINDLE_BRASSWELL_PORT_ENABLED: 'kindle-brasswell-port-1241.test.mjs', // #1241 flag off: no resident city
  HARIMU_AURELLE_DUNMORROW_ENABLED: 'aurelle-dunmorrow-1242.test.mjs', // #1242 flag off: no resident city, no panel line
  HARIMU_HOARVALE_VAKK_HARBOR_ENABLED: 'hoarvale-vakk-harbor-1261.test.mjs', // #1261 flag off: no resident city
  HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED: 'confluence-ruel-works-1270.test.mjs', // #1270 flag off: no resident city
  HARIMU_MERIDIAN_DAO_WORKS_ENABLED: 'meridian-dao-works-1279.test.mjs', // #1279 flag off: no resident city
  HARIMU_VARKAND_DUNKAR_PASS_ENABLED: 'varkand-dunkar-pass-1282.test.mjs', // #1282 flag off: no resident city
  HARIMU_BETTER_AUTH_ENABLED: 'better-auth-1318.test.mjs', // #1318 flag off: /api/auth is 404 and the database stays closed
  HARIMU_GRACE_ALL_POLITICAL_ACTIONS_ENABLED: 'grace-political-actions-1339.test.mjs', // #1339 flag off: the five newer sources do not lock a nation change
  HARIMU_CONGREGATION_DONATIONS_ENABLED: 'congregation-donations-1340.test.mjs', // #1340 flag off: POST 404 with no DB, GET has no donations key and never reads the table
  HARIMU_VARKAND_MUSTER_DAY_ENABLED: 'zzzzzzzzz-varkand-muster-day-1151.test.mjs', // #1151 flag off: no musterDay key
  HARIMU_VARKAND_LANTERN_WATCH_ENABLED: 'zzzzzzzzzzzzzzz-varkand-lantern-watch-1211.test.mjs', // #1211 flag off: no lanternWatch key
  HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED: 'zzzzzzzzz-confluence-canal-festival-1165.test.mjs', // #1165 flag off: no canalFestival key
  HARIMU_FULMARA_GRAND_REGATTA_ENABLED: 'zzzzzzzzzzz-fulmara-grand-regatta-1178.test.mjs', // #1178 flag off: no grandRegatta key
  HARIMU_FULMARA_CORVEL_ISLES_ENABLED: 'fulmara-corvel-isles-1259.test.mjs', // #1259 flag off: no resident city, no panel line
  HARIMU_ILMAR_THESSALY_WELLS_ENABLED: 'ilmar-thessaly-wells-1271.test.mjs', // #1271 flag off: no resident city, panel unchanged
  HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED: 'zzzzzzzzzzzz-fulmara-dock-strike-remembrance-1187.test.mjs', // #1187 flag off: no dockStrikeRemembrance key
  HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED: 'zzzzzzz-hoarvale-honors-1136.test.mjs', // #1136 flag off: no honorsListDay key
  HARIMU_HOARVALE_AURORA_NIGHT_ENABLED: 'zzzzzzzzzz-hoarvale-aurora-night-1160.test.mjs', // #1160 flag off: no auroraNight key
  HARIMU_HOARVALE_MOOT_OPENING_ENABLED: 'zzzzzzzzzzzzzzz-hoarvale-moot-opening-1208.test.mjs', // #1208 flag off: no mootOpening key
  HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED: 'zzzzzzzzzzzzzzz-hoarvale-election-night-1219.test.mjs', // #1219 flag off: no electionNight key
  HARIMU_VELDWOOD_RING_MOOT_ENABLED: 'zzzzzzzzzzzzzzzz-veldwood-ring-moot-1244.test.mjs', // #1244 flag off: no ringMoot key
  HARIMU_ILMAR_LONG_LIGHT_ENABLED: 'zzzzzzzzzzzzzzzzzz-ilmar-long-light-1260.test.mjs', // #1260 flag off: no longLight key
  HARIMU_VELDWOOD_MARROW_MILLS_ENABLED: 'veldwood-marrow-mills-1275.test.mjs', // #1275 flag off: no resident city
  HARIMU_HOARVALE_AUTO_ASSENT_ENABLED: 'zzzzzzzz-hoarvale-auto-assent-1134.test.mjs', // #1134 flag off: pending bills stay pending
};

// #384: boolean switches that are not *_ENABLED. Each one pins its off path in the named test; the rest are deliberate config, pinned by wrangler-prod-501b.
const switchOffPins = {
  HARIMU_REALTIME_PRESENCE: 'city-presence.test.mjs',
  NEXT_PUBLIC_HARIMU_REALTIME_PRESENCE: 'flag-off-ui-384.test.mjs',
  HARIMU_QA_TEST_CITIZENS: 'flag-off-audit-384.test.mjs',
  HARIMU_STORAGE_MAINTENANCE: 'flag-off-audit-384.test.mjs',
  NEXT_PUBLIC_HARIMU_SEASON_CLOCK: 'season-clock-1023.test.mjs',
  NEXT_PUBLIC_HARIMU_FESTIVAL_CALENDAR: 'festival-calendar-1029.test.mjs',
};
// preview-flags-on: switches turned on in preview only (production keeps them "false", pinned by wrangler-prod-501b). Their off path is still pinned above.
const previewOnSwitches = ['HARIMU_REALTIME_PRESENCE', 'NEXT_PUBLIC_HARIMU_REALTIME_PRESENCE', 'NEXT_PUBLIC_HARIMU_SEASON_CLOCK', 'NEXT_PUBLIC_HARIMU_FESTIVAL_CALENDAR'];
const notSwitches = ['NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'HARIMU_PRODUCTION_STORAGE', 'HARIMU_POSTGRES_CUTOVER_READY', 'HARIMU_POSTGRES_JOURNAL_RETENTION_APPROVED', 'HARIMU_POSTGRES_TEMPORARY_ADMIN_APPROVED',
  'NEXT_PUBLIC_HARIMU_NATION_SYMBOLS', 'NEXT_PUBLIC_HARIMU_UI_V2_CREST', 'NEXT_PUBLIC_HARIMU_TOPBAR_EMBLEM', 'NEXT_PUBLIC_HARIMU_UI_V2_TOPBAR', 'NEXT_PUBLIC_HARIMU_UI_V2_PANEL', 'NEXT_PUBLIC_HARIMU_UI_V2_RAIL', 'NEXT_PUBLIC_HARIMU_UI_V2_WORLD', 'NEXT_PUBLIC_HARIMU_UI_V2_NATION', 'NEXT_PUBLIC_HARIMU_UI_V2_CITY', 'NEXT_PUBLIC_HARIMU_UI_V2_MOBILE', 'NEXT_PUBLIC_HARIMU_UI_V2_HOUSEHOLD', 'NEXT_PUBLIC_HARIMU_MOD_CONSOLE', 'NEXT_PUBLIC_HARIMU_NATION_SKIN', 'NEXT_PUBLIC_HARIMU_WIRE_BYLINES', 'NEXT_PUBLIC_HARIMU_RARE_MARKER', 'NEXT_PUBLIC_HARIMU_TOPBAR_COUNTDOWN', 'NEXT_PUBLIC_HARIMU_KORUND_RATION_BOOKLET', 'NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS', 'NEXT_PUBLIC_HARIMU_ZONE_LEGEND', 'NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT', 'NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP', 'NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP', 'NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY', 'NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE', 'NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS', 'NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND', 'NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS', 'NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH', 'NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET', 'NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS', 'NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME', 'NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER', 'NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT', 'NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES', 'NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS', 'NEXT_PUBLIC_HARIMU_CLOCK_ZOOM', 'NEXT_PUBLIC_HARIMU_NATION_OVERVIEW', 'NEXT_PUBLIC_HARIMU_GLOBE_RIM', 'NEXT_PUBLIC_HARIMU_CITY_PLACE_ROWS',   'NEXT_PUBLIC_HARIMU_WORLD_ATLAS', 'NEXT_PUBLIC_HARIMU_SELECTED_NATION_GLOW', 'NEXT_PUBLIC_HARIMU_RESOURCE_BAR', 'NEXT_PUBLIC_HARIMU_ZOOM_PATH', 'NEXT_PUBLIC_HARIMU_NATION_ACCENT', 'NEXT_PUBLIC_HARIMU_CITY_PALETTE', 'NEXT_PUBLIC_HARIMU_WORLD_EXPLORE', 'NEXT_PUBLIC_HARIMU_WORLD_CREST_STRIP', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_STATS', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_STATS', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS', 'NEXT_PUBLIC_HARIMU_CITY_IDENTITY', 'NEXT_PUBLIC_HARIMU_NATION_MOTTO', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_IDENTITY', 'NEXT_PUBLIC_HARIMU_CITY_OPEN_HOUSEHOLD', 'NEXT_PUBLIC_HARIMU_CITY_TAGLINE_BESIDE', 'NEXT_PUBLIC_HARIMU_CITY_HOUSEHOLD_ACCESSIBLE_NAME', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_ICONS', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_ICON_SCALE', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_EXPLORE_ICONS', 'NEXT_PUBLIC_HARIMU_NATION_ACTION_ICONS', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS_STACK', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS_NARROW_STACK', 'NEXT_PUBLIC_HARIMU_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_NATION_INSTITUTION_ROWS', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_WORD_WRAP', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_CHIP_CAP', 'NEXT_PUBLIC_HARIMU_ICON_SIZE_SCALE_GATE', 'NEXT_PUBLIC_HARIMU_CITY_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_WORD_WRAP', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_CITY_CAPITAL_ROW_DEDUPE', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_HYPHEN_KEEP', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_IDENTITY', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_FACT_ICONS', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_FACT_VALUE_ALIGN', 'NEXT_PUBLIC_HARIMU_CONCEPT_CHROME', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD', 'NEXT_PUBLIC_HARIMU_DESKTOP_GATE', 'NEXT_PUBLIC_HARIMU_MILITARY', 'NEXT_PUBLIC_HARIMU_ECONOMY', 'NEXT_PUBLIC_HARIMU_FAITH', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_TALK', 'NEXT_PUBLIC_HARIMU_CITY_DRIVE', 'NEXT_PUBLIC_HARIMU_TALK_MUTE', 'NEXT_PUBLIC_HARIMU_PLACE_NAV', 'NEXT_PUBLIC_HARIMU_NATION_CITIES_3D', 'NEXT_PUBLIC_HARIMU_PLACE_KITS', 'NEXT_PUBLIC_HARIMU_CITY_KITS', 'NEXT_PUBLIC_HARIMU_CITY_VEHICLE', 'NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY', 'NEXT_PUBLIC_HARIMU_CLIMATE_BIOME', 'NEXT_PUBLIC_HARIMU_SEA_LANES', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS', 'NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD'];

test('every boolean wrangler var that is not *_ENABLED is a registered switch (off in both configs) or a listed config value', () => {
  for (const [file, config] of Object.entries(configs)) {
    const booleans = Object.entries(config.vars).filter(([name, value]) => !/_ENABLED$/.test(name) && /^(true|false)$/.test(value)).map(([name]) => name);
    const unknown = booleans.filter(name => !(name in switchOffPins) && !notSwitches.includes(name));
    assert.deepEqual(unknown, [], `${file}: register each new boolean switch in switchOffPins (or notSwitches)`);
    for (const name of Object.keys(switchOffPins)) if (name in config.vars) assert.equal(config.vars[name], file === 'wrangler.jsonc' && previewOnSwitches.includes(name) ? 'true' : 'false', `${file}: ${name} ships its pinned value`);
  }
  for (const [name, file] of Object.entries(switchOffPins)) assert.ok(readFileSync(join('tests', file), 'utf8').includes(name), `${name}: ${file} never names it`);
});

test('HARIMU_STORAGE_MAINTENANCE off: storage selection proceeds; baseline "true" pauses storage', () => {
  const base = { hyperdriveConfigured: false };
  assert.equal(selectStorageBackend({ ...base, maintenance: 'false' }), 'd1');
  assert.equal(selectStorageBackend(base), 'd1', 'unset is off');
  assert.throws(() => selectStorageBackend({ ...base, maintenance: 'true' }), /paused/);
});

function sourceFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out); else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test('every HARIMU_*_ENABLED flag in both wrangler configs is registered, and the two configs declare the same flags', () => {
  const preview = declared(configs['wrangler.jsonc']), prod = declared(configs['wrangler.prod.jsonc']);
  assert.ok(preview.length >= 40, `found ${preview.length} flags`);
  assert.deepEqual(prod, preview, 'wrangler.prod.jsonc and wrangler.jsonc declare different flags');
  assert.deepEqual(Object.keys(flagOffPins).sort(), preview, 'register each new flag in flagOffPins with the test that pins its flag-off path (and drop removed ones)');
});

test('every flag read in app/, lib/ or worker/ is declared in wrangler vars (a new flag cannot ship undeclared or unregistered)', () => {
  const read = new Set();
  for (const file of ['app', 'lib', 'worker'].flatMap(dir => sourceFiles(dir))) for (const [name] of readFileSync(file, 'utf8').matchAll(/HARIMU_[A-Z0-9_]+_ENABLED/g)) read.add(name);
  const missing = [...read].filter(name => !(name in flagOffPins)).sort();
  assert.deepEqual(missing, [], 'declare each flag in both wrangler configs and register it in flagOffPins');
});

test('each registered pin file exists and names its flag (or its fixture setter) next to a flag-off case', () => {
  for (const [flag, file] of Object.entries(flagOffPins)) {
    const path = join('tests', file);
    assert.ok(existsSync(path), `${flag}: ${path} is missing`);
    const text = readFileSync(path, 'utf8'), short = flag.replace(/^HARIMU_|_ENABLED$/g, '').toLowerCase();
    const names = text.includes(flag) || /openingFlag/.test(text) || new RegExp(`setFixtureAiFlags\\([^)]*${short.split('_').pop()}`).test(text);
    assert.ok(names, `${flag}: ${file} never names the flag`);
    assert.match(text, /flag[- ]?off|flag is off|while off|off flag|disabled|=== ?'true'|: ?false/i, `${flag}: ${file} has no flag-off case`);
  }
});

// QA3 on #684: the job-to-flags map is pinned here, so dropping (or adding) a flag in lib/cron-gates.ts fails.
const expectedCronJobFlags = {
  cabinet: ['HARIMU_AI_CABINET_RESPONSES_ENABLED'],
  diplomacy: ['HARIMU_DIPLOMACY_ENABLED'],
  crown: ['HARIMU_CROWN_DEBASEMENT_ENABLED'],
  townHall: ['HARIMU_TOWN_HALLS_ENABLED', 'HARIMU_AI_TOWN_HALL_ANSWERS_ENABLED'],
  debate: ['HARIMU_DEBATE_ENABLED', 'HARIMU_AI_DEBATE_ANSWERS_ENABLED'],
  spark: ['HARIMU_SPARK_SUPPLY_ENABLED'],
  ledger: ['HARIMU_LEDGER_RECONCILIATION_ENABLED'],
  tesseraRewards: ['HARIMU_TESSERA_REWARDS_ENABLED'],
  rallies: ['HARIMU_KINDLE_RALLIES_ENABLED'],
  cityTier: ['HARIMU_CITY_TIER_GROWTH_ENABLED'],
  worldTick: ['HARIMU_SCHEDULED_WORLD_TICK_ENABLED'],
};
test('cron gates: lib/cron-gates.ts matches the pinned job-to-flags map, and each job turns on only with every pinned flag', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(cronJobFlags)), expectedCronJobFlags);
  for (const [job, flags] of Object.entries(expectedCronJobFlags)) {
    const all = Object.fromEntries(flags.map(flag => [flag, 'true']));
    assert.equal(cronJobsOn(all)[job], true, job);
    for (const flag of flags) assert.equal(cronJobsOn({ ...all, [flag]: 'false' })[job], false, `${job} without ${flag}`);
  }
});

test('cron gates: with every flag off no scheduled job runs; each job needs exactly its own flags', () => {
  const off = Object.fromEntries(declared(configs['wrangler.prod.jsonc']).map(name => [name, 'false']));
  assert.deepEqual(Object.values(cronJobsOn(off)), Object.values(cronJobFlags).map(() => false));
  assert.ok(Object.values(cronJobsOn(configs['wrangler.prod.jsonc'].vars)).every(on => !on), 'production config starts no cron job');
  for (const [job, flags] of Object.entries(cronJobFlags)) {
    const on = Object.fromEntries(flags.map(flag => [flag, 'true']));
    assert.equal(cronJobsOn(on)[job], true, `${job} baseline: on with its flags`);
    for (const flag of flags) assert.equal(cronJobsOn({ ...on, [flag]: 'false' })[job], false, `${job} stays off without ${flag}`);
    for (const flag of flags) assert.ok(flag in flagOffPins, `${flag} is registered`);
  }
});

test('worker scheduled(): every getDatabase() call sits behind its job\'s cron gate', () => {
  const source = readFileSync('worker/entry.ts', 'utf8'), scheduled = source.slice(source.indexOf('async scheduled('));
  const opens = scheduled.split('\n').filter(line => line.includes('getDatabase()'));
  assert.equal(opens.length, Object.keys(cronJobFlags).length, 'one database open per job');
  for (const line of opens) assert.match(line, /^\s*if \(on\.(\w+)\) ctx\.waitUntil/, `ungated database open: ${line.trim().slice(0, 80)}`);
  assert.deepEqual(opens.map(line => line.match(/on\.(\w+)/)[1]).sort(), Object.keys(cronJobFlags).sort());
});

// Spies: count every prepare/batch call and every write statement. `fn` runs with the spy installed.
async function spy(r, fn) {
  const prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db), seen = { calls: 0, writes: [] };
  r.db.prepare = sql => { seen.calls++; if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)) seen.writes.push(sql.trim().slice(0, 60)); return prepare(sql); };
  r.db.batch = statements => { seen.calls++; seen.writes.push('batch'); return batch(statements); };
  try { seen.result = await fn(); } finally { r.db.prepare = prepare; r.db.batch = batch; }
  return seen;
}
async function runtime(t) {
  const r = await localRuntime(); t.after(() => r.close());
  await r.call('citizen', 'alice');
  r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
  return r;
}

test('HARIMU_AURELLE_RISING_ENABLED off: GET carries only enabled, crown and the coup window (no counts, unrest or pledge) and writes nothing; POST writes nothing; flag-on baseline', async t => {
  const r = await runtime(t);
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='alice'").run();
  r.setFixtureEnv('HARIMU_AURELLE_RISING_ENABLED', 'false');
  const pledge = () => r.call('aurelle/rising', 'alice', { action: 'aurelle-pledge', requestId: randomUUID(), claimantId: 'vaelcourt' });
  for (const coup of [undefined, 'true']) {
    r.setFixtureEnv('HARIMU_AURELLE_COUP_ENABLED', coup);
    const get = await spy(r, () => r.call('aurelle/rising', 'alice'));
    assert.equal(get.result.status, 200); assert.deepEqual(get.writes, []);
    assert.deepEqual(Object.keys(get.result.data).sort(), coup ? ['coup', 'crown', 'enabled'] : ['crown', 'enabled'], 'no new keys while off');
    assert.equal(get.result.data.enabled, false);
  }
  const anonymous = await spy(r, () => r.call('aurelle/rising', null));
  assert.equal(anonymous.result.status, 401); assert.equal(anonymous.calls, 0);
  const post = await spy(r, pledge);
  assert.equal(post.result.status, 403); assert.deepEqual(post.writes, []);
  r.setFixtureEnv('HARIMU_AURELLE_RISING_ENABLED', 'true');
  const on = await spy(r, () => r.call('aurelle/rising', 'alice'));
  assert.ok(on.calls > 0, 'baseline: the spy sees the flag-on reads');
  for (const key of ['claimants', 'weeklyHumans', 'unrest', 'myPledge', 'coup']) assert.ok(key in on.result.data, `flag-on GET has ${key}`);
  const onPost = await spy(r, pledge);
  assert.equal(onPost.result.status, 200, JSON.stringify(onPost.result.data)); assert.ok(onPost.writes.length > 0, 'baseline: the flag-on pledge writes');
});

test('HARIMU_TRAVEL_ENABLED off: start-travel writes nothing; flag-on baseline writes', async t => {
  const r = await runtime(t);
  const go = () => r.call('travel', 'alice', { action: 'start-travel', x: 8, y: 7, requestId: randomUUID() });
  r.setTravel(false);
  const off = await spy(r, go);
  assert.notEqual(off.result.status, 200); assert.deepEqual(off.writes, []);
  assert.equal((await r.db.prepare("SELECT COUNT(*) AS n FROM citizen_travel").first()).n, 0);
  r.setTravel(true);
  const on = await spy(r, go);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: the spy sees the flag-on write');
});

test('HARIMU_FAITH_ENABLED off: choose-faith and attend-worship write nothing; flag-on baseline writes', async t => {
  const r = await runtime(t);
  const choose = () => r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() });
  const worship = () => r.call('faith', 'alice', { action: 'attend-worship', requestId: randomUUID() });
  r.setFaith(false);
  const off = await spy(r, async () => [await choose(), await worship()]);
  for (const res of off.result) assert.notEqual(res.status, 200);
  assert.deepEqual(off.writes, []);
  r.setFaith(true);
  const on = await spy(r, choose);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: the spy sees the flag-on write');
});

// #384 M3: flag off, each command writes nothing and the GET keeps the same keys; flag-on baselines show the same spy sees the writes.
const offKeys = (res, keys) => assert.deepEqual(Object.keys(res.data).sort(), [...keys].sort(), 'no new keys while off');

test('HARIMU_FAITH_ENABLED off: attend-worship by a citizen who already has a faith writes nothing; flag-on baseline worship writes (QA3 on #684)', async t => {
  const r = await runtime(t);
  r.setFaith(true);
  assert.equal((await r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() })).status, 200);
  const worship = () => r.call('faith', 'alice', { action: 'attend-worship', requestId: randomUUID() });
  r.setFaith(false);
  const off = await spy(r, worship);
  assert.notEqual(off.result.status, 200); assert.deepEqual(off.writes, []);
  r.setFaith(true);
  const on = await spy(r, worship);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: flag-on worship writes');
});

test('HARIMU_FAITH_ENABLED off: join-congregation and leave-congregation write nothing, GET keeps its keys; flag-on baseline join writes', async t => {
  const r = await runtime(t);
  r.setFaith(true);
  assert.equal((await r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() })).status, 200);
  const cmd = action => r.call('congregations', 'alice', { action, requestId: randomUUID() });
  const keys = Object.keys((await r.call('congregations', 'alice')).data);
  r.setFaith(false);
  const off = await spy(r, async () => [await cmd('join-congregation'), await cmd('leave-congregation'), await r.call('congregations', 'alice')]);
  for (const res of off.result.slice(0, 2)) assert.equal(res.data.reason, 'disabled');
  assert.deepEqual(off.writes, []); offKeys(off.result[2], keys); assert.equal(off.result[2].data.enabled, false);
  r.setFaith(true);
  const on = await spy(r, () => cmd('join-congregation'));
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: flag-on join writes');
});

const fundTessera = (r, user, tesseraMinor) => r.db.prepare("INSERT INTO citizen_tessera_exchanges(request_id,clerk_user_id,nation_id,spark_minor,tessera_minor,occurred_at) VALUES (?,?,'kindle',?,?,0)")
  .bind(randomUUID(), user, tesseraMinor * 4, tesseraMinor).run();
const registryKeys = ['currency', 'kiosk', 'open', 'priceMinor', 'tesseraMinor'];

test('HARIMU_SQUARE_PURCHASE_ENABLED off: buy-square writes nothing (world_squares and Tessera unchanged), GET keeps its keys with open:false; flag-on baseline writes', async t => {
  const r = await runtime(t); await fundTessera(r, 'alice', 5000);
  const buy = () => r.call('world/registry', 'alice', { action: 'buy-square', x: 9, y: 8, requestId: randomUUID() });
  const square = () => r.db.prepare('SELECT owner,zone FROM world_squares WHERE x=9 AND y=8').first();
  const before = { ...(await square()) };
  r.setSquarePurchase(false);
  const off = await spy(r, async () => [await buy(), await r.call('world/registry', 'alice')]);
  assert.equal(off.result[0].data.reason, 'disabled'); assert.deepEqual(off.writes, []);
  offKeys(off.result[1], registryKeys); assert.equal(off.result[1].data.open, false); assert.equal(off.result[1].data.tesseraMinor, 5000);
  assert.deepEqual({ ...(await square()) }, before);
  r.setSquarePurchase(true);
  const on = await spy(r, buy);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: flag-on buy writes');
});

test('HARIMU_TESSERA_EXCHANGE_ENABLED off: the kiosk buy-tessera writes nothing (wallet and ledger unchanged), GET keeps its keys; flag-on baseline writes', async t => {
  const r = await runtime(t); r.setSquarePurchase(true);
  await r.call('citizen', 'alice', { action: 'commit-work', workOrderId: 'harvest' });
  const shift = (await r.call('citizen', 'alice')).data.shifts.find(s => !s.claimedAt); r.setNow(Date.parse(shift.completesAt));
  assert.equal((await r.call('citizen', 'alice', { action: 'claim-work', shiftId: shift.id })).status, 200);
  const wallet = async () => (await r.call('citizen', 'alice')).data.economy.walletMinor, spark = await wallet();
  const kiosk = () => r.call('world/registry', 'alice', { action: 'buy-tessera', tesseraMinor: 100, requestId: randomUUID() });
  r.setTesseraExchange(false);
  const off = await spy(r, async () => [await kiosk(), await r.call('world/registry', 'alice')]);
  assert.equal(off.result[0].data.reason, 'disabled'); assert.deepEqual(off.writes, []);
  offKeys(off.result[1], registryKeys); assert.equal(off.result[1].data.tesseraMinor, 0);
  assert.equal(await wallet(), spark);
  r.setTesseraExchange(true);
  const on = await spy(r, kiosk);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: flag-on kiosk writes');
});

test('HARIMU_CITY_FOUNDING_ENABLED off: found-city writes nothing (no city, world_squares owner and zone unchanged); flag-on baseline writes', async t => {
  const r = await runtime(t);
  const found = () => r.call('world/found-city', 'alice', { action: 'kindle-charter', x: 21, y: 13, name: 'Emberford', requestId: `found-${randomUUID().slice(0, 8)}` });
  const block = async () => (await r.db.prepare('SELECT x,y,owner,zone FROM world_squares WHERE x BETWEEN 19 AND 23 AND y BETWEEN 11 AND 15 ORDER BY y,x').all()).results.map(s => ({ ...s }));
  const before = await block();
  r.setCityFounding(false);
  const off = await spy(r, found);
  assert.notEqual(off.result.status, 200); assert.deepEqual(off.writes, []);
  assert.deepEqual(Object.keys(off.result.data).sort(), ['error', 'reason']);
  assert.equal(Number((await r.db.prepare('SELECT COUNT(*) AS n FROM world_cities').first()).n), 0); assert.deepEqual(await block(), before);
  r.setCityFounding(true);
  const on = await spy(r, found);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.length > 0, 'baseline: flag-on founding writes');
});

// #384 L4: the QA nation switch with its flags off writes nothing and leaves the nation; flag-on baseline switches and writes.
test('HARIMU_QA_TEST_CITIZENS off: qa-test-nation is 404, citizens.nation_id unchanged, no writes; flag-on baseline writes', async t => {
  const r = await runtime(t);
  const nation = async () => (await r.db.prepare('SELECT nation_id,nation_changes FROM citizens WHERE clerk_user_id=?').bind('alice').first()).nation_id;
  const qa = () => r.call('citizen', 'alice', { action: 'qa-test-nation', nationId: 'korund' });
  r.setFixtureEnv('HARIMU_QA_TEST_CITIZEN_IDS', 'alice'); r.setFixtureEnv('NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'true'); r.setFixtureEnv('HARIMU_QA_TEST_CITIZENS', 'false');
  const off = await spy(r, qa);
  // Other POST side effects (the preview election close) are not the switch's; the switch must never write citizens.nation_id.
  assert.equal(off.result.status, 404); assert.deepEqual(off.writes.filter(sql => /UPDATE citizens SET nation_id/.test(sql)), []); assert.equal(await nation(), 'kindle');
  r.setFixtureEnv('HARIMU_QA_TEST_CITIZENS', 'true');
  const on = await spy(r, qa);
  assert.equal(on.result.status, 200, JSON.stringify(on.result.data)); assert.ok(on.writes.some(sql => /UPDATE citizens SET nation_id/.test(sql)), 'baseline: the switch writes citizens.nation_id'); assert.equal(await nation(), 'korund');
});

// #384 L1: with travel on (so the travel read would run) and the feature flag off, each POST answers before any DB statement.
test('L1: flag-off POSTs make zero prepare/batch calls (faith, congregations, registry, kiosk, found-city, market orders, travel); baselines make calls', async t => {
  const r = await runtime(t);
  const off = { HARIMU_FAITH_ENABLED: 'false', HARIMU_SQUARE_PURCHASE_ENABLED: 'false', HARIMU_TESSERA_EXCHANGE_ENABLED: 'false', HARIMU_CITY_FOUNDING_ENABLED: 'false', HARIMU_ORDER_BOOK_ENABLED: 'false', HARIMU_TRAVEL_ENABLED: 'false' };
  const cases = [
    ['HARIMU_FAITH_ENABLED', 'faith', () => ({ action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() })],
    ['HARIMU_FAITH_ENABLED', 'congregations', () => ({ action: 'join-congregation', requestId: randomUUID() })],
    ['HARIMU_SQUARE_PURCHASE_ENABLED', 'world/registry', () => ({ action: 'buy-square', x: 9, y: 8, requestId: randomUUID() })],
    ['HARIMU_TESSERA_EXCHANGE_ENABLED', 'world/registry', () => ({ action: 'buy-tessera', tesseraMinor: 100, requestId: randomUUID() })],
    ['HARIMU_CITY_FOUNDING_ENABLED', 'world/found-city', () => ({ action: 'kindle-charter', x: 21, y: 13, name: 'Emberford', requestId: `found-${randomUUID().slice(0, 8)}` })],
    ['HARIMU_ORDER_BOOK_ENABLED', 'market/orders', () => ({ requestId: randomUUID(), side: 'buy', item: 'wood', qty: 1, limitMinor: 10 })],
    ['HARIMU_TRAVEL_ENABLED', 'travel', () => ({ action: 'start-travel', x: 8, y: 7, requestId: randomUUID() })],
  ];
  for (const [flag, endpoint, body] of cases) {
    for (const [name, value] of Object.entries(off)) r.setFixtureEnv(name, value);
    if (flag !== 'HARIMU_TRAVEL_ENABLED') r.setFixtureEnv('HARIMU_TRAVEL_ENABLED', 'true');
    if (flag === 'HARIMU_TESSERA_EXCHANGE_ENABLED') r.setFixtureEnv('HARIMU_SQUARE_PURCHASE_ENABLED', 'true');
    const quiet = await spy(r, () => r.call(endpoint, 'alice', body()));
    assert.equal(quiet.result.status, 403, `${flag} ${endpoint}: ${JSON.stringify(quiet.result.data)}`);
    assert.equal(quiet.calls, 0, `${flag} ${endpoint}: flag off must answer before any DB statement`);
    r.setFixtureEnv(flag, 'true');
    const busy = await spy(r, () => r.call(endpoint, 'alice', body()));
    assert.ok(busy.calls > 0, `${flag} ${endpoint}: baseline makes DB calls (${busy.result.status})`);
  }
});

// L1 exception: the Notables POST reads the citizen before the AI flags so a foreign Notable stays 403 (#151); flag off it must still write nothing.
test('L1: HARIMU_NOTABLES_ENABLED / HARIMU_AI_NEWS_ENABLED off: a Notables question writes nothing (503 for an own-nation Notable)', async t => {
  const r = await runtime(t);
  r.setFixtureAiFlags({ news: false, notables: false });
  const profile = (await r.call('notables', 'alice')).data.profile;
  const off = await spy(r, () => r.call('notables', 'alice', { requestId: randomUUID(), notableId: profile.id, topic: 'news' }));
  assert.equal(off.result.status, 503, JSON.stringify(off.result.data)); assert.deepEqual(off.writes, []); assert.ok(off.calls > 0, 'the authorization read runs (documented exception)');
});
