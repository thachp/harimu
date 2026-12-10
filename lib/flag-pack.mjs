/** #988: related boolean flags share one JSON binding so the Worker stays under Cloudflare's 128 text-binding limit
 *  (error 10055: secrets + plain text). A direct env.HARIMU_* string still wins, so tests and a leftover binding keep working.
 *  The pack is read only when that name is absent. A bad pack fails closed (the flag is off). */
export const FLAG_PACKS = {
  HARIMU_GRAY_PACK: [
    'HARIMU_GRAY_MARKET_ENABLED', 'HARIMU_GRAY_DAILY_CAP_ENABLED', 'HARIMU_GRAY_SUSPICION_ENABLED', 'HARIMU_GRAY_SEIZURE_ENABLED', 'HARIMU_GRAY_RATION_RISE_ENABLED',
    'HARIMU_KORUND_MEDALS_ENABLED', 'HARIMU_KORUND_STANDING_ENABLED', 'HARIMU_KORUND_SHORTFALL_ENABLED', 'HARIMU_KORUND_PLAN_STATS_ENABLED', 'HARIMU_WALLET_STREET_RATE_ENABLED', 'HARIMU_KORUND_TSR_VIEW_ENABLED', 'HARIMU_KORUND_RATION_CUT_ENABLED', 'HARIMU_KORUND_RATION_STABILITY_ENABLED', 'HARIMU_KORUND_STABILITY_RECOVERY_ENABLED',
    'HARIMU_LABOR_BUREAU_ENABLED', 'HARIMU_INTERNAL_PERMIT_ENABLED', 'HARIMU_SAVINGS_SHIELD_ENABLED', 'HARIMU_KINDLE_CERTIFICATION_ENABLED', 'HARIMU_SEASON_FARMING_ENABLED', 'HARIMU_SHIFT_SOFT_CAP_ENABLED', 'HARIMU_VARKAND_DIRECTORATE_ENABLED', 'HARIMU_VARKAND_ALERT_ENABLED', 'HARIMU_VARKAND_PLEBISCITE_ENABLED', 'HARIMU_VELDWOOD_COUNCIL_ENABLED', 'HARIMU_HOARVALE_MOOT_ENABLED', 'HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED', 'HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED', 'HARIMU_CONFLUENCE_ASSEMBLY_ELECTION_ENABLED', 'HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED', 'HARIMU_FULMARA_COUNCIL_ENABLED', 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED', 'HARIMU_VELDWOOD_VOTE_DAY_ENABLED', 'HARIMU_AURELLE_CROWN_CALENDAR_ENABLED', 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED', 'HARIMU_MERIDIAN_EXAM_DAY_ENABLED', 'HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED', 'HARIMU_FULMARA_RESOLUTIONS_ENABLED', 'HARIMU_HOARVALE_AUTO_ASSENT_ENABLED', 'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED', 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED', 'HARIMU_VARKAND_MUSTER_DAY_ENABLED', 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED', 'HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED', 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED', 'HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED', 'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED', 'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED', 'HARIMU_KINDLE_MARKET_BELL_ENABLED', 'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED', 'HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED', 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED', 'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED', 'HARIMU_FULMARA_GRAND_REGATTA_ENABLED', 'HARIMU_FULMARA_CHARTER_DAY_ENABLED', 'HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED', 'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED', 'HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED', 'HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED', 'HARIMU_AURELLE_CORONATION_DAY_ENABLED', 'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED', 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED', 'HARIMU_WORLD_ATLAS_READS_ENABLED', 'HARIMU_VARKAND_ROTATION_DAY_ENABLED', 'HARIMU_HOARVALE_MOOT_OPENING_ENABLED', 'HARIMU_VARKAND_LANTERN_WATCH_ENABLED', 'HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED', 'HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED', 'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED', 'HARIMU_KINDLE_BRASSWELL_PORT_ENABLED', 'HARIMU_AURELLE_KITE_FESTIVAL_ENABLED', 'HARIMU_VELDWOOD_RING_MOOT_ENABLED', 'HARIMU_ILMAR_CLEARING_ENABLED', 'HARIMU_AURELLE_DUNMORROW_ENABLED', 'HARIMU_FULMARA_CORVEL_ISLES_ENABLED', 'HARIMU_ILMAR_LONG_LIGHT_ENABLED', 'HARIMU_HOARVALE_VAKK_HARBOR_ENABLED', 'HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED', 'HARIMU_ILMAR_THESSALY_WELLS_ENABLED', 'HARIMU_VELDWOOD_MARROW_MILLS_ENABLED', 'HARIMU_MERIDIAN_DAO_WORKS_ENABLED', 'HARIMU_VARKAND_DUNKAR_PASS_ENABLED', 'HARIMU_BETTER_AUTH_ENABLED', 'HARIMU_WORLD_ID_ENABLED', 'HARIMU_SQUARE_POSTERS_ENABLED', 'HARIMU_CONGREGATION_DONATIONS_ENABLED', 'HARIMU_CONGREGATION_CHAT_ENABLED', 'HARIMU_GRACE_ALL_POLITICAL_ACTIONS_ENABLED', 'HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED', 'HARIMU_PARTY_CHAT_ENABLED', 'HARIMU_CITY_EXPEDITION_ENABLED', 'HARIMU_KORUND_MAP_FOG_ENABLED', 'HARIMU_CITY_LOCAL_BOOKS_ENABLED', 'HARIMU_KINDLE_NEWSPAPERS_ENABLED', 'HARIMU_AURELLE_RANKS_ENABLED', 'HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED', 'HARIMU_AURELLE_BROADSHEETS_ENABLED', 'HARIMU_TRADE_RENEWAL_ENABLED', 'HARIMU_NAP_REPUTATION_GATE_ENABLED', 'HARIMU_BATTLE_TERRAIN_ENABLED', 'HARIMU_REPUTATION_DEBASEMENT_ENABLED', 'HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED', 'HARIMU_TREATY_BREAK_ENABLED', 'HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED', 'HARIMU_EMBARGO_STABILITY_ENABLED', 'HARIMU_AI_TREATY_EMBARGO_ENABLED', 'HARIMU_BORDER_INCIDENTS_ENABLED', 'HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED', 'HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED', 'HARIMU_ACCOUNT_EXPORT_ENABLED', 'HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED', 'HARIMU_SPARK_CONFIDENCE_ENABLED', 'HARIMU_CATCH_UP_ENABLED', 'HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED', 'HARIMU_KORUND_HIDDEN_RADIO_ENABLED', 'HARIMU_RANK_BRAG_ENABLED', 'HARIMU_KINDLE_TERM_LIMIT_ENABLED', 'HARIMU_KINDLE_LOCAL_ENABLED', 'HARIMU_KINDLE_CYCLE_PHASE_ENABLED', 'HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED', 'HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED', 'HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED', // #1613 is GRAY 118 (see the wrangler vars), appended at the tip. indexOf only. Pack length is not pinned except in text-bindings-988. #1598 is GRAY 115 at dense index 114, after #1592 assembly turnout (GRAY 114, index 113). indexOf only. Pack length is not pinned. #1592 is GRAY 114 at dense index 113, after #1587/#1590 catch-up (GRAY 113, index 112). indexOf only. Pack length is not pinned. #1587 "Since you were away" catch-up is GRAY 113 at dense index 112, after #1565. indexOf only. #1565 is GRAY 111 at dense index 111, after #1577 newcomer cap (GRAY 112, index 110). indexOf only. #1577 is GRAY 112, dense index assigned at squash (110 on dev 5ef83623). indexOf only. #1564 is GRAY 110 at dense index 109, after #1538 (index 108). indexOf only. #1538 is GRAY 109 at dense index 108, after #1544 frontier capture (index 107). indexOf only. #1541 is GRAY 108 at dense index 107, after #1537 (index 106). indexOf only.  #1537 follows border incidents at index 106. Pack length is not pinned. #1527 border incidents is GRAY 105 at index 105, after #1505 (index 104). #1505 is index 104, after #1526 (index 103). #1526 follows war-loss at index 103. Pack length is not pinned. #1515 follows treaty-break at index 102. Pack length is not pinned. #1507 is GRAY 102 (index 101 today, after Crown Confidence to Stability). #1506 follows reputation debasement at index 100. Pack length is not pinned. #1496 follows battle terrain at index 99 (GRAY 100). #1491 battle terrain is GRAY 98 at index 98, after #1495 NAP reputation gate (index 97, GRAY 99). #1490 trade renewal is index 96 (GRAY 97), after broadsheets (#1475, index 95, GRAY 96).  #1136 honors, #1130 resolutions, #1134 auto assent, #1137 feast, #1145 founders forge, #1151 muster, #1146 hearth night, #1139 prism contracts, #1147 chairman birthday, #1159 dividend day, #1150 exchange bell, #1160 aurora night, #1164 market bell, #1165 canal festival, #1169 quota day, #1170 peoples congress, #1175 turbine day, #1178 grand regatta, #1179 charter day, #1184 fair-wind blessing, #1183 congress lanterns, #1187 dock strike remembrance, #1189 congress week, #1191 coronation day, #1196 great pilgrimage, #1197 charter fair, #1193 world atlas reads, #1207 rotation day, #1208 moot opening, #1211 lantern watch, #1212 Ilmar Assembly Election day, #1219 election night, #1220 red alert cancels, #1241 Brasswell Port, #1243 Kite Festival, #1244 Ring Moot, #1245 Clearing (GRAY 72), #1242 Dunmorrow (GRAY 73), #1266 Vakk Harbor (GRAY 76), #1270 Ruel Works (GRAY 77), #1271 Thessaly Wells (GRAY 78), #1275 Marrow Mills (GRAY 79), #1279 Dao Works is 80; #1282 Dunkar Pass is 81; #1318 Better Auth is 82; #469 World ID stays at index 82 (GRAY 83). #1341 square posters is GRAY 84 (indexOf 83); #1340 congregation donations is GRAY 85 (indexOf 84); #1342 congregation chat is index 85 (GRAY 86); #1339 grace is index 86; #1349 square price anti-snowball is index 87. #1353 party chat is index 88. #1371 city expedition is index 89. #1381 Korund map fog is index 90. #1392 city local books is index 91. #1453 Kindle newspapers is last (index 92, GRAY 93). Pack length is not pinned.


  ],
  HARIMU_ARMY_PACK: ['HARIMU_ARMIES_ENABLED', 'HARIMU_ARMY_DRILLS_ENABLED', 'HARIMU_ARMY_MAP_ENABLED', 'HARIMU_ARMY_SUPPLY_ENABLED', 'HARIMU_ARMY_BATTLES_ENABLED', 'HARIMU_WINTER_MARCH_ENABLED', 'HARIMU_ARMY_QUARTERMASTER_ENABLED', 'HARIMU_WAR_PEACE_REVERT_ENABLED', 'HARIMU_VARKAND_NATIONAL_SERVICE_ENABLED', 'HARIMU_WAR_EVACUATION_ENABLED'], // #1053 quartermaster, #1054 peace revert, #1095 recruit term, #1324 evacuation (entry 10)
  // #798: spa WC bonus sits with dev's city-pack keys. Founding stays its own var.
  HARIMU_CITY_PACK: [
    'HARIMU_CITY_TIER_GROWTH_ENABLED', 'HARIMU_CITY_TIER_UNLOCKS_ENABLED', 'HARIMU_CITY_TIER_FESTIVAL_NOTE_ENABLED',
    'HARIMU_CITY_SPECIALTY_NOTE_ENABLED', 'HARIMU_CITY_CAPTURE_NOTE_ENABLED', 'HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED', 'HARIMU_CITY_IMPORTS_NOTE_ENABLED', 'HARIMU_CITY_GOVERNOR_NOTE_ENABLED',
    'HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED', 'HARIMU_CITY_CAPTURE_HISTORY_ENABLED', 'HARIMU_SPA_WC_BONUS_ENABLED', 'HARIMU_SEASON_SEA_LANES_ENABLED', 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED', // #1034 sea lanes, #1285 festival host note is last
  ],
  HARIMU_AURELLE_PACK: [
    'HARIMU_AURELLE_RISING_ENABLED',
    'HARIMU_AURELLE_COUP_ENABLED',
    'HARIMU_AURELLE_CHARTERS_ENABLED',
    'HARIMU_AURELLE_SUCCESSION_ENABLED',
    'HARIMU_CROWN_DEBASEMENT_ENABLED',
    'HARIMU_AURELLE_TSR_VIEW_ENABLED',
  ],
  // #1008/#1009/#1039/#1040/#1041/#1042/#1048/#1050/#1055/#1063/#1076/#1082/#1088/#1089/#1091/#1100/#1104/#1064/#1124/#1152/#1158/#1166/#1174/#392/#1584/#1591/#1617/#1632: client UI flags. NEXT_PUBLIC_* names are inlined at build. HARIMU_WORLD_AGES_ENABLED, HARIMU_FAITH_FESTIVAL_HUD_ENABLED and HARIMU_HOARVALE_ASSENT_ENABLED are not: the server reads them with flagOn. The pack is one Worker binding.
  HARIMU_UI_PACK: ['NEXT_PUBLIC_HARIMU_NATION_SKIN', 'NEXT_PUBLIC_HARIMU_WIRE_BYLINES', 'NEXT_PUBLIC_HARIMU_RARE_MARKER', 'NEXT_PUBLIC_HARIMU_KORUND_RATION_BOOKLET', 'NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS', 'NEXT_PUBLIC_HARIMU_ZONE_LEGEND', 'NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT', 'NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP', 'NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP', 'NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY', 'NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS', 'NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND', 'HARIMU_WORLD_AGES_ENABLED', 'NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE', 'HARIMU_FAITH_FESTIVAL_HUD_ENABLED', 'NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS', 'NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH', 'NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET', 'NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS', 'HARIMU_HOARVALE_ASSENT_ENABLED', 'NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME', 'NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER', 'NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT', 'NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES', 'NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS', 'NEXT_PUBLIC_HARIMU_CLOCK_ZOOM', 'NEXT_PUBLIC_HARIMU_NATION_OVERVIEW', 'NEXT_PUBLIC_HARIMU_GLOBE_RIM', 'NEXT_PUBLIC_HARIMU_CITY_PLACE_ROWS', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS', 'NEXT_PUBLIC_HARIMU_SELECTED_NATION_GLOW', 'NEXT_PUBLIC_HARIMU_RESOURCE_BAR', 'NEXT_PUBLIC_HARIMU_ZOOM_PATH', 'NEXT_PUBLIC_HARIMU_NATION_ACCENT', 'NEXT_PUBLIC_HARIMU_CITY_PALETTE', 'NEXT_PUBLIC_HARIMU_WORLD_EXPLORE', 'NEXT_PUBLIC_HARIMU_WORLD_CREST_STRIP', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_STATS', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_STATS', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS', 'NEXT_PUBLIC_HARIMU_CITY_IDENTITY', 'NEXT_PUBLIC_HARIMU_NATION_MOTTO', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_IDENTITY', 'NEXT_PUBLIC_HARIMU_CITY_OPEN_HOUSEHOLD', 'NEXT_PUBLIC_HARIMU_CITY_TAGLINE_BESIDE', 'NEXT_PUBLIC_HARIMU_CITY_HOUSEHOLD_ACCESSIBLE_NAME', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_ICONS', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_ICON_SCALE', 'NEXT_PUBLIC_HARIMU_WORLD_ATLAS_EXPLORE_ICONS', 'NEXT_PUBLIC_HARIMU_NATION_ACTION_ICONS', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS_STACK', 'NEXT_PUBLIC_HARIMU_NATION_ACTIONS_NARROW_STACK', 'NEXT_PUBLIC_HARIMU_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_NATION_INSTITUTION_ROWS', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_WORD_WRAP', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_CHIP_CAP', 'NEXT_PUBLIC_HARIMU_ICON_SIZE_SCALE_GATE', 'NEXT_PUBLIC_HARIMU_CITY_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_WORD_WRAP', 'NEXT_PUBLIC_HARIMU_NATION_HEADER_ICON_SIZE_SYNC', 'NEXT_PUBLIC_HARIMU_CITY_CAPITAL_ROW_DEDUPE', 'NEXT_PUBLIC_HARIMU_CITY_HEADER_HYPHEN_KEEP', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_IDENTITY', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_FACT_ICONS', 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_FACT_VALUE_ALIGN', 'NEXT_PUBLIC_HARIMU_CONCEPT_CHROME', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD', 'NEXT_PUBLIC_HARIMU_DESKTOP_GATE', 'NEXT_PUBLIC_HARIMU_MILITARY', 'NEXT_PUBLIC_HARIMU_ECONOMY', 'NEXT_PUBLIC_HARIMU_FAITH', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK', 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_TALK', 'NEXT_PUBLIC_HARIMU_CITY_DRIVE', 'NEXT_PUBLIC_HARIMU_TALK_MUTE', 'NEXT_PUBLIC_HARIMU_PLACE_NAV', 'NEXT_PUBLIC_HARIMU_NATION_CITIES_3D', 'NEXT_PUBLIC_HARIMU_PLACE_KITS', 'NEXT_PUBLIC_HARIMU_CITY_KITS', 'NEXT_PUBLIC_HARIMU_CITY_VEHICLE', 'NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS', 'NEXT_PUBLIC_HARIMU_SUPPORT_PANEL', 'NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY', 'NEXT_PUBLIC_HARIMU_CLIMATE_BIOME', 'NEXT_PUBLIC_HARIMU_SEA_LANES'], // #1675 sea lanes is index 84 (indexOf only)

};
/** #1634: Cloudflare caps one text binding at 5 KiB (error 10054) and the GRAY pack outgrew it. FLAG_PACKS.HARIMU_GRAY_PACK stays the ONE ordered GRAY registry (append a new GRAY flag at its end; the indexOf and length pins read it).
 *  It ships as two bindings: GRAY entries before GRAY_PACK_SPLIT in HARIMU_GRAY_PACK (frozen), the rest in HARIMU_GRAY_PACK_2. A new GRAY flag goes at the end of the registry and of HARIMU_GRAY_PACK_2 in both wrangler files. Never change the split: it would move a flag between bindings. */
export const GRAY_PACK_SPLIT = 90;
export const FLAG_PACK_BINDINGS = {
  ...FLAG_PACKS,
  HARIMU_GRAY_PACK: FLAG_PACKS.HARIMU_GRAY_PACK.slice(0, GRAY_PACK_SPLIT),
  HARIMU_GRAY_PACK_2: FLAG_PACKS.HARIMU_GRAY_PACK.slice(GRAY_PACK_SPLIT),
};
export const isFlagPackName = name => Object.prototype.hasOwnProperty.call(FLAG_PACK_BINDINGS, name);
/** The whole GRAY pack as one object, in registry order, from either the deployed bindings (vars or env). Used by tests that read a GRAY flag out of a wrangler file. */
export const grayPackOf = vars => Object.assign({}, ...['HARIMU_GRAY_PACK', 'HARIMU_GRAY_PACK_2'].map(name => packRecord(vars?.[name]) ?? {}));

function packRecord(raw) {
  const value = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
}
/** Direct string first, then the first pack that names the flag. */
export function flagValue(env, name) {
  if (!env || typeof env !== 'object') return undefined;
  if (typeof env[name] === 'string') return env[name];
  for (const packName of Object.keys(FLAG_PACK_BINDINGS)) {
    const packed = packRecord(env[packName]);
    if (packed && typeof packed[name] === 'string') return packed[name];
  }
  return undefined;
}
export const flagOn = (env, name) => flagValue(env, name) === 'true';

/** Flat string vars: pack keys are expanded and the pack binding itself is not a flag. */
export function expandFlagPacks(vars) {
  const out = {};
  for (const [name, value] of Object.entries(vars ?? {})) {
    if (isFlagPackName(name)) { const packed = packRecord(value); if (packed) for (const [flag, flagVal] of Object.entries(packed)) if (typeof flagVal === 'string') out[flag] = flagVal; }
    else if (typeof value === 'string') out[name] = value;
  }
  return out;
}
/** null when the pack is exactly the registered flags, each "true" or "false". */
export function flagPackProblems(name, value, rule = {}) {
  if (!isFlagPackName(name)) return 'is not a flag pack';
  const packed = packRecord(value);
  if (!packed) return 'must be a JSON object of "true"/"false" flags';
  const expected = [...FLAG_PACK_BINDINGS[name]].sort(), found = Object.keys(packed).sort();
  if (expected.join() !== found.join()) return `flags must be exactly ${expected.join(', ')}`;
  for (const flag of expected) {
    const flagValue = packed[flag];
    if (flagValue !== 'true' && flagValue !== 'false') return `${flag} must be "true" or "false"`;
    if (rule.allFalse && flagValue !== 'false') return `${flag} must be "false" on production`;
    if (rule.allTrue && flagValue !== 'true') return `${flag} must be "true" in preview`;
  }
  return null;
}
/** Spawn env values must be strings. A JSON pack is passed through as text for the build; the Worker still receives the binding.
 *  NEXT_PUBLIC_* names inside a pack are also copied out so the client bundle inlines them. A direct string binding wins.
 *  HARIMU_WORLD_AGES_ENABLED stays in the pack: the client does not inline it. */
export function varsForProcessEnv(vars) {
  const out = Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, typeof value === 'string' ? value : JSON.stringify(value)]));
  for (const [name, value] of Object.entries(expandFlagPacks(vars))) if (name.startsWith('NEXT_PUBLIC_') && out[name] === undefined) out[name] = value;
  return out;
}
