/** #501 slice b: wrangler.prod.jsonc is the inactive production Worker config. This drift guard keeps it in sync with wrangler.jsonc except for the intentional differences listed here,
 *  so a new preview flag or binding cannot be forgotten or default on in production. Nothing reads the file yet; the Hyperdrive id is a placeholder until Patrick creates the config. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { assertPostgresApplicationRole } from '../lib/storage-selection.ts';
import { bootstrapEmptyPostgres } from '../scripts/postgres-migrations.mjs';
import { hyperdriveIdProblem, productionWorker, readProductionConfigRaw, runtimeRoleGrantSql } from '../scripts/production-config.mjs';
import { expandFlagPacks, flagPackProblems, isFlagPackName } from '../lib/flag-pack.mjs';

const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const preview = strip(readFileSync('wrangler.jsonc', 'utf8')), prod = readProductionConfigRaw();
// Vars present in preview and deliberately absent in production.
const previewOnlyVars = ['NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'HARIMU_POSTGRES_TEMPORARY_ADMIN_APPROVED', 'HARIMU_QA_TEST_CITIZENS', 'HARIMU_POSTGRES_JOURNAL_RETENTION_APPROVED', 'HARIMU_KINDLE_CYCLE_START_AT', 'HARIMU_CHAT_BAN', 'HARIMU_KINDLE_VOID_VOTES', 'HARIMU_ACCOUNT_SUSPENSION', 'HARIMU_AURELLE_VOID_PLEDGES']; // #501c; #878: the cycle start is preview-only (unset in production: calendars held): no journal in production; #1517: chat bans are preview-only until ARC/Patrick add them to production (unset: bans nobody); #1532: vote voiding is preview-only (unset in production: voids nobody; the code default is empty); #1578: account suspension is preview-only too (unset in production: suspends nobody); #1601: Aurelle pledge voiding is preview-only too (unset in production: voids nobody)
// Top-level keys present in preview and deliberately absent in production (preview-only observability, Patrick approved via PM).
const previewOnlyTopLevelKeys = ['d1_databases', 'observability'];
// Vars production adds, with their required values.
const productionOnlyVars = { HARIMU_PRODUCTION_STORAGE: 'true' };
// Vars present in both whose value intentionally differs.
// Feature flags the preview turns on for QA (the preview-flags-on change). Production keeps every one "false". Adding a flag here is a deliberate preview-only decision.
// Build-time UI flags (baked into the client bundle at build): on in preview, always "false" in production. Exactly these four.
const previewOnUiFlags = ['NEXT_PUBLIC_HARIMU_REALTIME_PRESENCE', 'NEXT_PUBLIC_HARIMU_NATION_SYMBOLS', 'NEXT_PUBLIC_HARIMU_UI_V2_CREST', 'NEXT_PUBLIC_HARIMU_TOPBAR_EMBLEM', 'NEXT_PUBLIC_HARIMU_UI_V2_TOPBAR', 'NEXT_PUBLIC_HARIMU_UI_V2_PANEL', 'NEXT_PUBLIC_HARIMU_UI_V2_RAIL', 'NEXT_PUBLIC_HARIMU_UI_V2_WORLD', 'NEXT_PUBLIC_HARIMU_UI_V2_NATION', 'NEXT_PUBLIC_HARIMU_UI_V2_CITY', 'NEXT_PUBLIC_HARIMU_UI_V2_MOBILE', 'NEXT_PUBLIC_HARIMU_UI_V2_HOUSEHOLD', 'NEXT_PUBLIC_HARIMU_MOD_CONSOLE', 'NEXT_PUBLIC_HARIMU_NATION_SKIN', 'NEXT_PUBLIC_HARIMU_WIRE_BYLINES', 'NEXT_PUBLIC_HARIMU_RARE_MARKER', 'NEXT_PUBLIC_HARIMU_TOPBAR_COUNTDOWN', 'NEXT_PUBLIC_HARIMU_KORUND_RATION_BOOKLET', 'NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS', 'NEXT_PUBLIC_HARIMU_ZONE_LEGEND', 'NEXT_PUBLIC_HARIMU_SEASON_CLOCK', 'NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT', 'NEXT_PUBLIC_HARIMU_FESTIVAL_CALENDAR', 'NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP', 'NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP', 'NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY', 'NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE', 'NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS', 'NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND', 'NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS', 'NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH', 'NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET', 'NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS', 'NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME', 'NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER', 'NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT', 'NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES', 'NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS', 'NEXT_PUBLIC_HARIMU_CLOCK_ZOOM', 'NEXT_PUBLIC_HARIMU_NATION_OVERVIEW', 'NEXT_PUBLIC_HARIMU_GLOBE_RIM', 'NEXT_PUBLIC_HARIMU_CITY_PLACE_ROWS', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS', 'NEXT_PUBLIC_HARIMU_SELECTED_NATION_GLOW', 'NEXT_PUBLIC_HARIMU_RESOURCE_BAR', 'NEXT_PUBLIC_HARIMU_ZOOM_PATH', 'NEXT_PUBLIC_HARIMU_NATION_ACCENT', 'NEXT_PUBLIC_HARIMU_CITY_PALETTE', 'NEXT_PUBLIC_HARIMU_WORLD_EXPLORE', 'NEXT_PUBLIC_HARIMU_WORLD_CREST_STRIP', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_STATS', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_STATS', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS', 'NEXT_PUBLIC_HARIMU_CITY_IDENTITY', 'NEXT_PUBLIC_HARIMU_NATION_MOTTO', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_IDENTITY', 'NEXT_PUBLIC_HARIMU_CITY_OPEN_HOUSEHOLD', 'NEXT_PUBLIC_HARIMU_CITY_TAGLINE_BESIDE', 'NEXT_PUBLIC_HARIMU_CITY_HOUSEHOLD_ACCESSIBLE_NAME', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_ICONS', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_ICON_SCALE', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_EXPLORE_ICONS', 'NEXT_PUBLIC_HARIMU_NATION_ACTION_ICONS', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS_STACK', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS_NARROW_STACK', 'NEXT_PUBLIC_HARIMU_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_NATION_INSTITUTION_ROWS', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_WORD_WRAP', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_CHIP_CAP', 'NEXT_PUBLIC_HARIMU_ICON_SIZE_SCALE_GATE', 'NEXT_PUBLIC_HARIMU_CITY_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_WORD_WRAP', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_CITY_CAPITAL_ROW_DEDUPE', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_HYPHEN_KEEP', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_IDENTITY', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_FACT_ICONS', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_FACT_VALUE_ALIGN', 'NEXT_PUBLIC_HARIMU_CONCEPT_CHROME', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD', 'NEXT_PUBLIC_HARIMU_DESKTOP_GATE', 'NEXT_PUBLIC_HARIMU_MILITARY', 'NEXT_PUBLIC_HARIMU_ECONOMY', 'NEXT_PUBLIC_HARIMU_FAITH', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_TALK', 'NEXT_PUBLIC_HARIMU_CITY_DRIVE', 'NEXT_PUBLIC_HARIMU_TALK_MUTE', 'NEXT_PUBLIC_HARIMU_PLACE_NAV', 'NEXT_PUBLIC_HARIMU_NATION_CITIES_3D', 'NEXT_PUBLIC_HARIMU_PLACE_KITS', 'NEXT_PUBLIC_HARIMU_CITY_KITS', 'NEXT_PUBLIC_HARIMU_CITY_VEHICLE', 'NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY', 'NEXT_PUBLIC_HARIMU_CLIMATE_BIOME', 'NEXT_PUBLIC_HARIMU_SEA_LANES', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS', 'NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD'];
const previewOnFlags = [
  'HARIMU_KINDLE_ASSEMBLY_ENABLED', 'HARIMU_PRIMARIES_ENABLED', 'HARIMU_CANVASSING_ENABLED', 'HARIMU_TOWN_HALLS_ENABLED', 'HARIMU_DEBATE_ENABLED', 'HARIMU_CITY_FOUNDING_ENABLED', 'HARIMU_CITY_TIER_GROWTH_ENABLED', 'HARIMU_CITY_TIER_UNLOCKS_ENABLED', 'HARIMU_CITY_TIER_FESTIVAL_NOTE_ENABLED', 'HARIMU_CITY_SPECIALTY_NOTE_ENABLED', 'HARIMU_CITY_CAPTURE_NOTE_ENABLED', 'HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED', 'HARIMU_CITY_IMPORTS_NOTE_ENABLED', 'HARIMU_CITY_GOVERNOR_NOTE_ENABLED', 'HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED', 'HARIMU_CITY_CAPTURE_HISTORY_ENABLED', 'HARIMU_SPA_WC_BONUS_ENABLED', 'HARIMU_SEASON_SEA_LANES_ENABLED', 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED', 'HARIMU_REALTIME_PRESENCE', // preview-flags-on (politics, founding, presence, #979 unlocks, #984 festival note, #996 specialty, #1002 capture, #1006 civic unit, #1001 imports, #1007 governor, #1014 population band, #1028 capture history, #798 spa WC, #1285 festival host note)
  'HARIMU_TEST_FAUCET_ENABLED',
  'HARIMU_LABOR_BUREAU_ENABLED',
  'HARIMU_GRAY_MARKET_ENABLED',
  'HARIMU_GRAY_DAILY_CAP_ENABLED', // #736
  'HARIMU_GRAY_SUSPICION_ENABLED', // #749
  'HARIMU_GRAY_SEIZURE_ENABLED', // #797
  'HARIMU_GRAY_RATION_RISE_ENABLED', // #968
  'HARIMU_KORUND_MEDALS_ENABLED', // #737
  'HARIMU_KORUND_STANDING_ENABLED', // #994
  'HARIMU_KORUND_SHORTFALL_ENABLED', // #759
  'HARIMU_KORUND_PLAN_STATS_ENABLED', // #981
  'HARIMU_MARKET_FEE_ENABLED', // #777
  'HARIMU_HOME_CITY_MOVE_ENABLED', // #781
  'HARIMU_INTERNAL_PERMIT_ENABLED', // #992
  'HARIMU_VARKAND_ALERT_ENABLED', // #1081
  'HARIMU_ENROLL_HOME_CITY_ENABLED', // #965
  'HARIMU_SAVINGS_SHIELD_ENABLED', // #824
  'HARIMU_KINDLE_SALES_TAX_ENABLED', // #844
  'HARIMU_MVP_JOB_TYPES_ENABLED', // #886
  'HARIMU_WALLET_STREET_RATE_ENABLED', // #758
  'HARIMU_KORUND_TSR_VIEW_ENABLED', // #1000
  'HARIMU_KORUND_RATION_CUT_ENABLED', // #776
  'HARIMU_KORUND_RATION_STABILITY_ENABLED', // #967
  'HARIMU_KORUND_STABILITY_RECOVERY_ENABLED', // #983
  'HARIMU_FAVOR_DECAY_ENABLED',
  'HARIMU_KINDLE_INCOME_TAX_ENABLED',
  'HARIMU_ORDER_BOOK_ENABLED',
  'HARIMU_MARKET_TICKER_ENABLED', // #459
  'HARIMU_AURELLE_RISING_ENABLED',
  'HARIMU_AURELLE_COUP_ENABLED',
  'HARIMU_AURELLE_CHARTERS_ENABLED',
  'HARIMU_TRAVEL_ENABLED',
  'HARIMU_KORUND_PRESIDIUM_ENABLED',
  'HARIMU_FAITH_ENABLED',
  'HARIMU_DIPLOMATIC_HALL_ENABLED',
  'HARIMU_MAP_OVERLAYS_ENABLED', // #82
  'HARIMU_CIVIC_RANK_ENABLED', // #741
  'HARIMU_ARMIES_ENABLED', // #738
  'HARIMU_RELIGIOUS_HARMONY_ENABLED', // #842
  'HARIMU_ARMY_DRILLS_ENABLED', // #738 slice 2
  'HARIMU_ARMY_MAP_ENABLED', // #738 slice 4
  'HARIMU_ARMY_SUPPLY_ENABLED', // #738 slice 5
  'HARIMU_ARMY_BATTLES_ENABLED', // #738 battles
  'HARIMU_WINTER_MARCH_ENABLED', // #1038 winter marches
  'HARIMU_ARMY_QUARTERMASTER_ENABLED', // #1053 quartermaster shifts
  'HARIMU_I_VOTED_BADGE_ENABLED', // #782
  'HARIMU_KINDLE_POLLING_ENABLED', // #740
  'HARIMU_PLANK_VOTES_ENABLED', // #831
  'HARIMU_PARTY_DONATIONS_ENABLED', // #863
  'HARIMU_KINDLE_RALLIES_ENABLED', // #867
  'HARIMU_AI_RALLY_SPEECHES_ENABLED', // #876
  'HARIMU_CITY_CHAT_ENABLED', // #881
  'HARIMU_GLOBAL_CHAT_ENABLED', // #881 part 2
  'HARIMU_DM_CHAT_ENABLED', // #881 part 3
  'HARIMU_EMBASSY_CHAT_ENABLED', // #882
  'HARIMU_FOUNDING_PERIOD_ENABLED',
  'HARIMU_AURELLE_SUCCESSION_ENABLED',
  'HARIMU_WAR_ENABLED',
  'HARIMU_RELOCATION_SUPPORT_ENABLED',
  'HARIMU_LAND_TILES_ENABLED', // #467 slice 1: top-level, not in a pack
  'HARIMU_WAR_WEARINESS_ENABLED',
  'HARIMU_WAR_WEARINESS_LOSSES_ENABLED',
  'HARIMU_WAR_DECLARATION_LIMITS_ENABLED',
  'HARIMU_WAR_ASSEMBLY_ENABLED',
  'HARIMU_WAR_LOSS_CAP_ENABLED', // #912
  'HARIMU_WAR_ENDINGS_ENABLED',
  'HARIMU_WAR_PEACE_REVERT_ENABLED', // #1054 packed in HARIMU_ARMY_PACK
  'HARIMU_VARKAND_NATIONAL_SERVICE_ENABLED', // #1095 packed in HARIMU_ARMY_PACK
  'HARIMU_WAR_EVACUATION_ENABLED', // #1324 packed in HARIMU_ARMY_PACK (entry 10)
  'HARIMU_AI_REVIEW_QUEUE_ENABLED', // #753
  'HARIMU_REPORTS_ENABLED', // #743
  'HARIMU_DORMANCY_ENABLED', // #739
  'HARIMU_VOTE_BUYING_WATCH_ENABLED', // #825
  'HARIMU_RISK_SCORING_ENABLED', // #879
  'HARIMU_KILL_SWITCH_EVENTS_ENABLED', // #764
  'HARIMU_CLERK_RISK_SIGNALS_ENABLED', // #943
  'HARIMU_KINDLE_BUDGET_VIEW_ENABLED', // #789
  'HARIMU_KINDLE_POLICY_LEDGER_ENABLED', // #985
  'HARIMU_KINDLE_CERTIFICATION_ENABLED', // #1016
  'HARIMU_WORLD_AGES_ENABLED', // #1041 world Age on the HUD, inside HARIMU_UI_PACK
  'HARIMU_FAITH_FESTIVAL_HUD_ENABLED', // #1048 next faith festival on the HUD, inside HARIMU_UI_PACK
  'HARIMU_HOARVALE_ASSENT_ENABLED', // #1089 Hoarvale bill assent, inside HARIMU_UI_PACK
  'HARIMU_SEASON_FARMING_ENABLED', // #1033 packed in HARIMU_GRAY_PACK
  'HARIMU_SHIFT_SOFT_CAP_ENABLED', // #1047 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_DIRECTORATE_ENABLED', // #1085 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_PLEBISCITE_ENABLED', // #1094 packed in HARIMU_GRAY_PACK
  'HARIMU_HOARVALE_MOOT_ENABLED', // #1096 packed in HARIMU_GRAY_PACK
  'HARIMU_VELDWOOD_COUNCIL_ENABLED', // #1098 packed in HARIMU_GRAY_PACK
  'HARIMU_VELDWOOD_VOTE_DAY_ENABLED', // #1122 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_COUNCIL_ENABLED', // #1102 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_RESOLUTIONS_ENABLED', // #1130 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED', // #1150 packed in HARIMU_GRAY_PACK
  'HARIMU_KINDLE_MARKET_BELL_ENABLED', // #1164 packed in HARIMU_GRAY_PACK
  'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED', // #1175 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED', // #1184 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED', // #1196 packed in HARIMU_GRAY_PACK
  'HARIMU_HOARVALE_MOOT_OPENING_ENABLED', // #1208 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED', // #1107 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED', // #1137 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED', // #1139 packed in HARIMU_GRAY_PACK
  'HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED', // #1113 packed in HARIMU_GRAY_PACK
  'HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED', // #1114 packed in HARIMU_GRAY_PACK
  'HARIMU_MERIDIAN_EXAM_DAY_ENABLED', // #1133 packed in HARIMU_GRAY_PACK
  'HARIMU_KORUND_PLAN_CALENDAR_ENABLED', // #1116 packed in HARIMU_GRAY_PACK
  'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED', // #1147 packed in HARIMU_GRAY_PACK
  'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED', // #1170 packed in HARIMU_GRAY_PACK
  'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED', // #1183 packed in HARIMU_GRAY_PACK
  'HARIMU_AURELLE_CROWN_CALENDAR_ENABLED', // #1118 packed in HARIMU_GRAY_PACK
  'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED', // #1146 packed in HARIMU_GRAY_PACK
  'HARIMU_AURELLE_CHARTER_FAIR_ENABLED', // #1197 packed in HARIMU_GRAY_PACK
  'HARIMU_CONFLUENCE_ASSEMBLY_ELECTION_ENABLED', // #1123 packed in HARIMU_GRAY_PACK
  'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED', // #1117 packed in HARIMU_GRAY_PACK
  'HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED', // #1136 packed in HARIMU_GRAY_PACK
  'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED', // #1160 packed in HARIMU_GRAY_PACK
  'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED', // #1145 packed in HARIMU_GRAY_PACK
  'HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED', // #1159 packed in HARIMU_GRAY_PACK
  'HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED', // #1169 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_CHARTER_DAY_ENABLED', // #1179 packed in HARIMU_GRAY_PACK
  'HARIMU_AURELLE_CORONATION_DAY_ENABLED', // #1191 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_ROTATION_DAY_ENABLED', // #1207 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED', // #1220 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_MUSTER_DAY_ENABLED', // #1151 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_LANTERN_WATCH_ENABLED', // #1211 packed in HARIMU_GRAY_PACK
  'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED', // #1165 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_GRAND_REGATTA_ENABLED', // #1178 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED', // #1187 packed in HARIMU_GRAY_PACK
  'HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED', // #1189 packed in HARIMU_GRAY_PACK
  'HARIMU_WORLD_ATLAS_READS_ENABLED', // #1193 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED', // #1212 packed in HARIMU_GRAY_PACK
  'HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED', // #1219 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_CLEARING_ENABLED', // #1245 packed in HARIMU_GRAY_PACK
  'HARIMU_KINDLE_BRASSWELL_PORT_ENABLED', // #1241 packed in HARIMU_GRAY_PACK
  'HARIMU_AURELLE_KITE_FESTIVAL_ENABLED', // #1243 packed in HARIMU_GRAY_PACK
  'HARIMU_VELDWOOD_RING_MOOT_ENABLED', // #1244 packed in HARIMU_GRAY_PACK
  'HARIMU_AURELLE_DUNMORROW_ENABLED', // #1242 packed in HARIMU_GRAY_PACK
  'HARIMU_FULMARA_CORVEL_ISLES_ENABLED', // #1259 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_LONG_LIGHT_ENABLED', // #1260 packed in HARIMU_GRAY_PACK
  'HARIMU_HOARVALE_VAKK_HARBOR_ENABLED', // #1261 packed in HARIMU_GRAY_PACK
  'HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED', // #1270 packed in HARIMU_GRAY_PACK
  'HARIMU_ILMAR_THESSALY_WELLS_ENABLED', // #1271 packed in HARIMU_GRAY_PACK
  'HARIMU_VELDWOOD_MARROW_MILLS_ENABLED', // #1275 packed in HARIMU_GRAY_PACK
  'HARIMU_MERIDIAN_DAO_WORKS_ENABLED', // #1279 packed in HARIMU_GRAY_PACK
  'HARIMU_VARKAND_DUNKAR_PASS_ENABLED', // #1282 packed in HARIMU_GRAY_PACK
  'HARIMU_BETTER_AUTH_ENABLED', // #1318 packed in HARIMU_GRAY_PACK
  'HARIMU_SQUARE_POSTERS_ENABLED', // #1341 packed in HARIMU_GRAY_PACK, after the retired #469 placeholder (index 82)
  'HARIMU_CONGREGATION_DONATIONS_ENABLED', // #1340 packed in HARIMU_GRAY_PACK
  'HARIMU_CONGREGATION_CHAT_ENABLED', // #1342 packed in HARIMU_GRAY_PACK, after donations (index 85)
  'HARIMU_GRACE_ALL_POLITICAL_ACTIONS_ENABLED', // #1339 packed in HARIMU_GRAY_PACK, after chat (index 86)
  'HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED', // #1349 packed in HARIMU_GRAY_PACK, after grace (index 87)
  'HARIMU_PARTY_CHAT_ENABLED', // #1353 packed in HARIMU_GRAY_PACK, after anti-snowball (index 88)
  'HARIMU_CITY_EXPEDITION_ENABLED', // #1371 packed in HARIMU_GRAY_PACK, after party chat (index 89)
  'HARIMU_KORUND_MAP_FOG_ENABLED', // #1381 packed in HARIMU_GRAY_PACK, after expedition (index 90)
  'HARIMU_CITY_LOCAL_BOOKS_ENABLED', // #1392 packed in HARIMU_GRAY_PACK (index 91)
  'HARIMU_KINDLE_NEWSPAPERS_ENABLED', // #1453 packed in HARIMU_GRAY_PACK (index 92, GRAY 93)
  'HARIMU_AURELLE_RANKS_ENABLED', // #1359 packed in HARIMU_GRAY_PACK, after newspapers (index 93, GRAY 94)
  'HARIMU_AURELLE_BROADSHEETS_ENABLED', // #1475 packed in HARIMU_GRAY_PACK, after Korund writers (index 95, GRAY 96)
  'HARIMU_TRADE_RENEWAL_ENABLED', // #1490 packed in HARIMU_GRAY_PACK, after broadsheets (index 96, GRAY 97)
  'HARIMU_NAP_REPUTATION_GATE_ENABLED', // #1495 packed in HARIMU_GRAY_PACK (GRAY 99, index 97, after trade renewal). Needs HARIMU_DIPLOMACY_ENABLED.
  'HARIMU_BATTLE_TERRAIN_ENABLED', // #1491 packed in HARIMU_GRAY_PACK, after the NAP gate (index 98, GRAY 98)
  'HARIMU_REPUTATION_DEBASEMENT_ENABLED', // #1496 packed in HARIMU_GRAY_PACK, after battle terrain (index 99, GRAY 100)
  'HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED', // #1506 packed in HARIMU_GRAY_PACK, after reputation debasement (index 100). indexOf only; pack length is not pinned.
  'HARIMU_BORDER_INCIDENTS_ENABLED', // #1527 packed in HARIMU_GRAY_PACK (GRAY 105 at index 105, after #1505 AI treaty embargo). Grievance effect needs the war limits flags.
  'HARIMU_TREATY_BREAK_ENABLED', // #1507 packed in HARIMU_GRAY_PACK (GRAY 102; index 101 today, after Crown Confidence to Stability). Needs HARIMU_DIPLOMACY_ENABLED.
  'HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED', // #1515 packed in HARIMU_GRAY_PACK, after treaty-break (index 102). indexOf only; pack length is not pinned.
  'HARIMU_EMBARGO_STABILITY_ENABLED', // #1526 packed in HARIMU_GRAY_PACK, after war-loss (index 103). indexOf only; pack length is not pinned.
  'HARIMU_AI_TREATY_EMBARGO_ENABLED', // #1505 packed in HARIMU_GRAY_PACK at index 104, after embargo stability. indexOf only.
  'HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED', // #1537 packed in HARIMU_GRAY_PACK, after border incidents (index 106). indexOf only; pack length is not pinned.
  'HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED', // #1541 packed in HARIMU_GRAY_PACK at index 107 (GRAY 108 label), after expedition travel. indexOf only.
  'HARIMU_ACCOUNT_EXPORT_ENABLED', // #1538 packed in HARIMU_GRAY_PACK (GRAY 109 at index 108, after #1544). indexOf only; pack length is not pinned.
  'HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED', // #1577 packed in HARIMU_GRAY_PACK (GRAY 112, dense index assigned at squash). indexOf only.
  'HARIMU_KINDLE_VOTER_TENURE_ENABLED', // #1564 packed in HARIMU_GRAY_PACK (GRAY 110 at index 109, after #1538). indexOf only; pack length is not pinned.
  'HARIMU_SPARK_CONFIDENCE_ENABLED', // #1565 packed in HARIMU_GRAY_PACK (GRAY 111 at dense index 111, after #1577). indexOf only; pack length is not pinned.
  'HARIMU_CATCH_UP_ENABLED', // #1587 packed in HARIMU_GRAY_PACK (GRAY 113, appended last). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED', // #1592 packed in HARIMU_GRAY_PACK (GRAY 114 at dense index 113, after #1587/#1590 catch-up at index 112). indexOf only; pack length is not pinned.
  'HARIMU_KORUND_HIDDEN_RADIO_ENABLED', // #1598 packed in HARIMU_GRAY_PACK (GRAY 115 at dense index 114, after #1592 at index 113). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_LOCAL_ENABLED', // #1613 packed in HARIMU_GRAY_PACK (GRAY 118, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_RANK_BRAG_ENABLED', // #1600 packed in HARIMU_GRAY_PACK (GRAY 116, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_TERM_LIMIT_ENABLED', // #1612 packed in HARIMU_GRAY_PACK (GRAY 117, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_CYCLE_PHASE_ENABLED', // #1639 packed in HARIMU_GRAY_PACK_2 (GRAY 119, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', // #1644 packed in HARIMU_GRAY_PACK_2 (GRAY 120, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', // #1655 packed in HARIMU_GRAY_PACK_2 (GRAY 121, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED', // #1662 packed in HARIMU_GRAY_PACK_2 (GRAY 122, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED', // #1674 packed in HARIMU_GRAY_PACK_2 (GRAY 123, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED', // #1678 packed in HARIMU_GRAY_PACK_2 (GRAY 124, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED', // #1681 packed in HARIMU_GRAY_PACK_2 (GRAY 125, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KORUND_BRIEF_RATIONS_ENABLED', // #1713 packed in HARIMU_GRAY_PACK_2 (GRAY 129, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_WORLD_SNAPSHOT_ENABLED', // #1728 packed in HARIMU_GRAY_PACK_2 (GRAY 131, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_SCHEDULED_WORLD_TICK_ENABLED', // #1733 packed in HARIMU_GRAY_PACK_2 (GRAY 132, dense index 131, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_PROTOCOL_HEADER_ENABLED', // #1744 packed in HARIMU_GRAY_PACK_2 (GRAY 133, dense index 132, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_PROTOCOL_ENVELOPE_ENABLED', // #1727 build (a) packed in HARIMU_GRAY_PACK_2 (GRAY 134, dense index 133, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_CITY_ID_SUMMARY_ENABLED', // #1727 item (b) packed in HARIMU_GRAY_PACK_2 (GRAY 135, dense index 134, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED', // #1727 §8.1 packed in HARIMU_GRAY_PACK_2 (GRAY 136, dense index 135). Re-pins to GRAY 137 (index 136) if #1683 merges first. indexOf only; pack length is not pinned.
  'HARIMU_REALTIME_WORLD_ENABLED', // #1760 packed in HARIMU_GRAY_PACK_2 (GRAY 137, dense index 136). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED', // #1683 packed in HARIMU_GRAY_PACK_2 (GRAY 138, dense index 137, appended after #1760). indexOf only; pack length is not pinned.
  'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED', // #1727 item (c) packed in HARIMU_GRAY_PACK_2 (GRAY 139, dense index 138, appended at the tip after #1758). indexOf only; pack length is not pinned.
  'HARIMU_REALTIME_CITY_ENABLED', // #1727 slice 2 packed in HARIMU_GRAY_PACK_2 (GRAY 140, dense index 139). indexOf only; pack length is not pinned.
  'HARIMU_BEARER_ORIGIN_BYPASS_ENABLED', // #1727 A2 packed in HARIMU_GRAY_PACK_2 (GRAY 141, dense index 140). indexOf only; pack length is not pinned.
  'HARIMU_REALTIME_NATION_ENABLED', // #1727 A5 packed in HARIMU_GRAY_PACK_2 (GRAY 142, dense index 141). indexOf only; pack length is not pinned.
  'HARIMU_REALTIME_ERROR_TOPIC_ENABLED', // #1727 packed in HARIMU_GRAY_PACK_2 (GRAY 143, dense index 142). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED', // #1687 packed in HARIMU_GRAY_PACK_2 (GRAY 126, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED', // #1703 packed in HARIMU_GRAY_PACK_2 (GRAY 127, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED', // #1700 packed in HARIMU_GRAY_PACK_2 (GRAY 128, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED', // #1720 packed in HARIMU_GRAY_PACK_2 (GRAY 130, appended at the tip). indexOf only; pack length is not pinned.
  'HARIMU_HOARVALE_AUTO_ASSENT_ENABLED', // #1134 packed in HARIMU_GRAY_PACK
  'HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED', // #1469 packed in HARIMU_GRAY_PACK (index 94, GRAY 95)
  'HARIMU_DIPLOMACY_ENABLED',
  'HARIMU_EMBARGO_ENABLED',
  'HARIMU_TARGETED_SANCTIONS_ENABLED',
  'HARIMU_CROWN_DEBASEMENT_ENABLED',
  'HARIMU_AURELLE_TSR_VIEW_ENABLED', // #999
  'HARIMU_EMISSION_CAPS_ENABLED', // #885
  'HARIMU_SPARK_SUPPLY_ENABLED',
  'HARIMU_LEDGER_RECONCILIATION_ENABLED', 'HARIMU_AI_COST_DASHBOARD_ENABLED',
  'HARIMU_NATION_WORK_ENABLED', // #487
  'HARIMU_CONFLUENCE_ENABLED', // #487 (QA allowlist only)
  'HARIMU_NATION_READINESS_ENABLED', // #486
  // Workers AI flags (capped by HARIMU_AI_DAILY_BUDGET_MICRO, which stays at its current value).
  'HARIMU_AI_NEWS_ENABLED',
  'HARIMU_NOTABLES_ENABLED',
  'HARIMU_AI_CABINET_RESPONSES_ENABLED',
  'HARIMU_AI_TOWN_HALL_ANSWERS_ENABLED',
  'HARIMU_AI_DEBATE_ANSWERS_ENABLED',
  'HARIMU_AI_SECONDARY_PROVIDER_ENABLED', // #883
  ...previewOnUiFlags,
];
// Flags that stay "false" in preview on purpose: Decision 111 exchange, QA1's square-purchase objection, the unset-secret (fail-closed) flags, and the PoCs or scaffolding listed in the PR.
const previewOffFlags = ['HARIMU_TESSERA_EXCHANGE_ENABLED', 'HARIMU_SQUARE_PURCHASE_ENABLED', 'HARIMU_TESSERA_REWARDS_ENABLED', 'HARIMU_MERIDIAN_ENABLED', 'HARIMU_ILMAR_ENABLED', 'HARIMU_HOARVALE_ENABLED', 'HARIMU_VARKAND_ENABLED', 'HARIMU_VELDWOOD_ENABLED', 'HARIMU_FULMARA_ENABLED', 'HARIMU_REALTIME_CITY_CHAT_ENABLED']; // #1727 C1: city chat is off in preview until C3
const differingVars = { HARIMU_ACCOUNT_ELECTION_POC_ENABLED: ['true', 'false'], HARIMU_AI_GATEWAY_ID: ['harimu-preview', 'harimu-production'], ...Object.fromEntries(previewOnFlags.map(name => [name, ['true', 'false']])) };
// The only non-"false" values production may carry.
const nonFalse = { HARIMU_STORAGE_BACKEND: 'postgres', HARIMU_AI_GATEWAY_ID: 'harimu-production', HARIMU_POSTGRES_CUTOVER_READY: 'true', HARIMU_AI_DAILY_BUDGET_MICRO: preview.vars.HARIMU_AI_DAILY_BUDGET_MICRO, HARIMU_AI_TEMPLATES_ONLY: '', HARIMU_AI_MUTED_PERSONAS: '', HARIMU_CHAT_SHADOW_MUTE: '' /* #790 operator list, empty */, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: preview.vars.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, ...productionOnlyVars };

test('wrangler.prod.jsonc has only full-line // comments (the #633 rule) and parses', () => {
  const offenders = readFileSync('wrangler.prod.jsonc', 'utf8').split('\n').map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => !/^\s*\/\//.test(line)).filter(({ line }) => /\/\/|\/\*|\*\//.test(line.replace(/"(?:[^"\\]|\\.)*"/g, '""')))
    .map(({ line, number }) => `${number}: ${line.trim().slice(0, 80)}`);
  assert.deepEqual(offenders, [], 'move each comment to its own full line');
  assert.equal(prod.name, productionWorker);
});

test('identity and bindings: own Worker, same account and runtime shape, no D1, no route, no workers.dev', () => {
  assert.notEqual(prod.name, preview.name); assert.equal(prod.account_id, preview.account_id, 'same Cloudflare account (Patrick ruling 3)');
  for (const key of ['main', 'compatibility_date', 'compatibility_flags', 'placement', 'triggers', 'ai', 'durable_objects', 'migrations']) assert.deepEqual(prod[key], preview[key], key);
  for (const key of ['d1_databases', 'routes', 'route', 'kv_namespaces', 'r2_buckets', 'services', 'queues', 'tail_consumers', 'env']) assert.equal(prod[key], undefined, `${key} must not exist on production yet`);
  assert.equal(prod.workers_dev, false); assert.equal(prod.preview_urls, false);
  assert.deepEqual(Object.keys(prod).sort(), Object.keys(preview).filter(key => !previewOnlyTopLevelKeys.includes(key)).sort(), 'no top-level key beyond the preview set (minus the preview-only keys)');
});

test('observability: on in preview only; production carries no observability block', () => {
  assert.deepEqual(preview.observability, { enabled: true, logs: { invocation_logs: false } }, 'invocation logs (which capture request headers, e.g. Cookie/Authorization) must stay off; console logs stay on');
  assert.strictEqual(preview.observability.logs.invocation_logs, false);
  assert.equal(prod.observability, undefined, 'production stays unchanged');
  assert.equal(previewOnlyTopLevelKeys.every(key => key in preview), true, 'every listed preview-only key exists in preview');
});

test('vars: same names as preview except the listed differences; every flag false; no preview-only or secret-looking var', () => {
  const previewNames = Object.keys(preview.vars), prodNames = Object.keys(prod.vars);
  assert.deepEqual(prodNames.filter(n => !previewNames.includes(n)).sort(), Object.keys(productionOnlyVars).sort());
  assert.deepEqual(previewNames.filter(n => !prodNames.includes(n)).sort(), [...previewOnlyVars].sort());
  for (const name of ['NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'HARIMU_QA_TEST_CITIZENS', 'HARIMU_QA_TEST_CITIZEN_IDS', 'HARIMU_POSTGRES_TEMPORARY_ADMIN_APPROVED', 'HARIMU_AI_PRICE_REVIEWED_UNTIL', 'HARIMU_POSTGRES_JOURNAL_RETENTION_APPROVED']) assert.equal(name in prod.vars, false, name);
  const flat = config => expandFlagPacks(config.vars);
  for (const [name, value] of Object.entries(prod.vars)) {
    if (isFlagPackName(name)) { assert.equal(flagPackProblems(name, value, { allFalse: true }), null, name); const pv = 'HARIMU_RETIRED_GRAY_83' in preview.vars[name] ? { ...preview.vars[name], HARIMU_RETIRED_GRAY_83: 'true' } : preview.vars[name]; // #469: the retired placeholder is "false" in preview too (ARC on #469), so it is exempt from the preview all-true rule
      const staged = 'HARIMU_REALTIME_CITY_CHAT_ENABLED' in preview.vars[name] ? { ...pv, HARIMU_REALTIME_CITY_CHAT_ENABLED: 'true' } : pv; // #1727 C1: city chat ships off in preview until C3; pinned false in previewOffFlags
      assert.equal(flagPackProblems(name, staged, { allTrue: true }), null, `${name} preview`); if ('HARIMU_RETIRED_GRAY_83' in preview.vars[name]) assert.equal(preview.vars[name].HARIMU_RETIRED_GRAY_83, 'false'); continue; }
    if (name in differingVars) assert.equal(value, differingVars[name][1], name);
    else if (name in productionOnlyVars) assert.equal(value, productionOnlyVars[name], name);
    else assert.equal(value, preview.vars[name], `${name} must equal preview unless listed in differingVars`);
    if (name in nonFalse) assert.equal(value, nonFalse[name], name); else assert.equal(value, 'false', `${name} must be "false" on production`);
    assert.ok(!/SECRET|TOKEN|PASSWORD|ADMIN_URL|PRIVATE/.test(name), `${name} looks like a secret name`);
    assert.ok(!/^(sk_|postgres(ql)?:\/\/)/.test(value), `${name} looks like a secret value`);
  }
  const flags = config => Object.keys(flat(config)).filter(n => /_ENABLED$/.test(n)).sort();
  assert.deepEqual(flags(prod), flags(preview), 'the *_ENABLED flag set equals preview, so a new flag cannot be forgotten');
  assert.ok(flags(prod).length > 40); for (const flag of flags(prod)) assert.equal(flat(prod)[flag], 'false', flag);
  assert.equal(prod.vars.HARIMU_STORAGE_MAINTENANCE, 'false');
  assert.strictEqual(prod.vars.HARIMU_PRODUCTION_STORAGE, 'true', 'exactly "true": TRUE, 1 or "" silently take the old (non-production) path in selectStorageBackend');
});

test('preview flags: exactly the previewOnFlags are "true", the deliberate exceptions stay "false", and production is "false" for every one', () => {
  const flat = config => expandFlagPacks(config.vars);
  const flags = config => Object.keys(flat(config)).filter(n => /_ENABLED$/.test(n) || previewOnUiFlags.includes(n) || previewOnFlags.includes(n));
  const previewTrue = flags(preview).filter(n => flat(preview)[n] === 'true').sort();
  assert.deepEqual(previewTrue, [...previewOnFlags, 'HARIMU_ACCOUNT_ELECTION_POC_ENABLED'].sort(), 'a new "true" preview flag must be added to previewOnFlags on purpose');
  for (const name of previewOffFlags) assert.equal(flat(preview)[name], 'false', `${name} must stay "false" in preview`);
  for (const name of [...previewOnFlags, ...previewOffFlags]) assert.equal(flat(prod)[name], 'false', `${name} must be "false" in production`);
  assert.equal(preview.vars.HARIMU_QA_TEST_CITIZENS, 'false'); assert.equal(preview.vars.HARIMU_QA_TEST_CITIZEN_IDS, undefined);
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW, 'true', 'the test faucet needs the preview marker too');
  for (const name of previewOnFlags) assert.ok(name in flat(preview), name);
  for (const name of previewOnUiFlags) { assert.equal(flat(preview)[name], 'true', `${name} preview`); assert.equal(flat(prod)[name], 'false', `${name} production`); } // the production allowlist (nonFalse) never lists them
});

test('flag comments copied into wrangler.prod.jsonc equal the preview comments (they cannot drift unnoticed)', () => {
  const commentsByVar = text => { const map = {}; let buffer = []; for (const line of text.split('\n')) { const t = line.trim(), name = /^"([A-Z0-9_]+)":/.exec(t)?.[1]; if (t.startsWith('//')) buffer.push(t); else { if (name) map[name] = buffer.join('\n'); buffer = []; } } return map; };
  const previewComments = commentsByVar(readFileSync('wrangler.jsonc', 'utf8')), prodComments = commentsByVar(readFileSync('wrangler.prod.jsonc', 'utf8'));
  const shared = Object.keys(prod.vars).filter(name => name in preview.vars && previewComments[name]);
  assert.ok(shared.length > 15, 'most flags carry a comment');
  for (const name of shared) assert.equal(prodComments[name], previewComments[name], `${name}: the comment above it differs from wrangler.jsonc; copy it again`);
});

test('Hyperdrive: one binding, id only (no connection string), checked-in id is a detected placeholder', () => {
  assert.equal(prod.hyperdrive.length, 1); assert.deepEqual(Object.keys(prod.hyperdrive[0]).sort(), ['binding', 'id']); assert.equal(prod.hyperdrive[0].binding, 'HYPERDRIVE');
  const previewId = preview.hyperdrive[0].id;
  assert.match(hyperdriveIdProblem(prod.hyperdrive[0].id), /placeholder/, 'slice c must refuse to deploy with this id');
  assert.match(prod.hyperdrive[0].id, /^PLACEHOLDER/);
  assert.equal(hyperdriveIdProblem('0123456789abcdef0123456789abcdef'), null, 'a real-looking id is accepted');
  assert.equal(hyperdriveIdProblem(previewId), null, 'Patrick Oct 15: production may share preview\'s Hyperdrive config for now (a config value only)');
  for (const bad of [undefined, null, '', 'PLACEHOLDER-production-hyperdrive-config-id', 'A1F662C88F3B485190C402D9548AE360', 'abc123', 'a1f662c88f3b485190c402d9548ae36', 'a1f662c88f3b485190c402d9548ae360 ', 42]) assert.match(hyperdriveIdProblem(bad), /placeholder or not a valid/, String(bad));
  assert.doesNotMatch(readFileSync('wrangler.prod.jsonc', 'utf8'), /postgres(ql)?:\/\/|connectionString|localConnectionString/i);
});

test('the preview config is untouched by production: it never gains the production switch or a production name', () => {
  assert.equal(preview.vars.HARIMU_PRODUCTION_STORAGE, undefined); assert.equal(preview.name, 'harimu-preview'); assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW, 'true');
});

test('QA3 on #641: the CLI refuses --fresh-world without --bootstrap-empty before it connects; bootstrap re-checks emptiness after BEGIN', async () => {
  const run = args => spawnSync(process.execPath, ['scripts/apply-postgres-migrations.mjs', ...args], { env: { PATH: process.env.PATH, PREVIEW_DATABASE_ADMIN_URL: 'postgres://nobody@127.0.0.1:1/none' }, encoding: 'utf8', timeout: 20000 });
  for (const args of [['--fresh-world'], ['--fresh-world', '--dry-run']]) { const result = run(args); assert.equal(result.status, 1); assert.match(result.stderr, /--fresh-world only works with --bootstrap-empty/); assert.doesNotMatch(result.stderr, /connection/i); }
  const pg = new PGlite(); await pg.waitReady;
  const racing = { query: (t, p) => pg.query(t, p), exec: async t => { if (t === 'BEGIN') await pg.exec('CREATE TABLE late_stray(id int)'); return pg.exec(t); } }; // a table appears between the first check and BEGIN
  await assert.rejects(bootstrapEmptyPostgres(racing, { freshWorld: true }), /refuses: schema public already has 1 table/);
  assert.deepEqual((await pg.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map(r => r.tablename), ['late_stray'], 'nothing was bootstrapped over it');
  assert.equal((await pg.query('SELECT pg_try_advisory_lock(1191280) AS ok')).rows[0].ok, true, 'lock released'); await pg.close();
});

test('QA3 on #641: the runtime role grants, applied on a real Postgres (PGlite) after the fresh-world bootstrap, satisfy the startup role check and the Worker queries work', async () => {
  const pg = new PGlite(); await pg.waitReady; const db = { query: (t, p) => pg.query(t, p), exec: t => pg.exec(t) };
  await bootstrapEmptyPostgres(db, { freshWorld: true }); await pg.exec('CREATE ROLE harimu_runtime NOLOGIN; CREATE ROLE bad_runtime NOLOGIN');
  for (const sql of runtimeRoleGrantSql('harimu_runtime')) await pg.exec(sql);
  const check = async role => { await pg.exec(`SET ROLE ${role}`); try { return (await pg.query("SELECT has_schema_privilege(current_user,'public','CREATE')::int AS can_create_schema,has_any_column_privilege(current_user,'harimu_storage_migrations','UPDATE')::int AS can_change_marker,(SELECT rolsuper FROM pg_roles WHERE rolname=current_user)::int AS superuser")).rows[0]; } finally { await pg.exec('RESET ROLE'); } };
  const good = await check('harimu_runtime'); assert.deepEqual(good, { can_create_schema: 0, can_change_marker: 0, superuser: 0 });
  assertPostgresApplicationRole({ canCreateSchema: good.can_create_schema, canChangeMarker: good.can_change_marker, superuser: good.superuser });
  await pg.exec('GRANT ALL ON ALL TABLES IN SCHEMA public TO bad_runtime; GRANT CREATE ON SCHEMA public TO bad_runtime'); // what a blanket write role would allow
  const bad = await check('bad_runtime'); assert.throws(() => assertPostgresApplicationRole({ canCreateSchema: bad.can_create_schema, canChangeMarker: bad.can_change_marker, superuser: bad.superuser }));
  await pg.exec('SET ROLE harimu_runtime');
  try {
    assert.equal((await pg.query("SELECT id FROM harimu_storage_migrations WHERE id='fresh-world-v1'")).rows.length, 1);
    assert.equal((await pg.query("SELECT harimu_compat.json_valid('{}') AS ok")).rows[0].ok, true);
    await pg.exec('UPDATE citizens SET capacity=capacity WHERE false'); await pg.exec('DELETE FROM citizens WHERE false'); assert.equal((await pg.query('SELECT COUNT(*)::int AS n FROM citizens')).rows[0].n, 0); // read and write on the game tables
    await assert.rejects(pg.exec("UPDATE harimu_storage_migrations SET validated=0"), /permission denied/);
    await assert.rejects(pg.exec('CREATE TABLE runtime_made_this(id int)'), /permission denied/);
  } finally { await pg.exec('RESET ROLE'); }
  assert.throws(() => runtimeRoleGrantSql('Bad Role; DROP'), /lowercase role name/);
  await pg.close();
});

test('#742: the AI kill switch HARIMU_AI_TEMPLATES_ONLY is present and "" (off) in both files', () => {
  assert.equal(preview.vars.HARIMU_AI_TEMPLATES_ONLY, '');
  assert.equal(prod.vars.HARIMU_AI_TEMPLATES_ONLY, '');
});

test('#764: the per-persona mute HARIMU_AI_MUTED_PERSONAS is present and "" (off) in both files', () => {
  assert.equal(preview.vars.HARIMU_AI_MUTED_PERSONAS, '');
  assert.equal(prod.vars.HARIMU_AI_MUTED_PERSONAS, '');
});

test('#790: the production guard and the runtime parser share one HARIMU_CHAT_SHADOW_MUTE rule (id@mute[..unmute] entries, cap 90, D1 bound-parameter limit)', async () => {
  const { shadowMuteListProblem, parseShadowMute, SHADOW_MUTE_MAX_IDS } = await import('../lib/chat-shadow-mute.ts');
  assert.equal(SHADOW_MUTE_MAX_IDS, 90);
  assert.match(readFileSync('scripts/production-config.mjs', 'utf8'), /import \{ shadowMuteListProblem \} from '\.\.\/lib\/chat-shadow-mute\.ts'/);
  const list = n => Array.from({ length: n }, (_, i) => `user_${i}@2026-10-23T07:00:00Z`).join(',');
  const refused = ['all', 'ALL', 'true', 'false', 'alice', 'alice@bad', list(91), 'alice@2026-10-23T08:00:00Z..2026-10-23T07:00:00Z', 'alice@2026-10-23T07:00:00Z,alice@2026-10-23T08:00:00Z'];
  for (const value of [...refused, '', 'alice@2026-10-23T07:00:00Z', 'alice@2026-10-23T07:00:00Z..2026-10-23T08:00:00Z,alice@2026-10-23T09:00:00Z', list(90)]) {
    const isRefused = shadowMuteListProblem(value) !== null;
    assert.equal(isRefused, refused.includes(value), String(value).slice(0, 12));
    assert.equal(parseShadowMute(value, () => {}).size, isRefused || value === '' ? 0 : new Set(value.split(',').map(e => e.split('@')[0])).size, 'runtime agrees');
  }
  assert.equal(prod.vars.HARIMU_CHAT_SHADOW_MUTE, '', 'checked-in production value is empty');
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).engines.node, '>=22.18.0', 'scripts import lib .ts: Node with type stripping on by default');
});
