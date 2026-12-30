/** #988: Cloudflare error 10055 counts secrets + plain-text vars, limit 128 (Workers Paid). Hyperdrive, AI, D1 and Durable Objects are not text bindings.
 *  Run 40757731540 printed 123 plain-text vars and the API counted 129. The 6 not in that upload were the 4 dashboard-managed names
 *  (3 of those are in wrangler.jsonc, stripped, then present again) plus 2 secret_text bindings. A JSON pack is one binding.
 *  The ceiling is 127 so a few new flags still fit under 128. The #1001 imports note is a key of HARIMU_CITY_PACK. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { expandFlagPacks, FLAG_PACKS, flagOn, flagValue, grayPackOf, varsForProcessEnv } from '../lib/flag-pack.mjs';
import { armiesEnabled } from '../lib/army-rules.ts';
import { dashboardManagedVars } from '../scripts/wrangler-pin.mjs';

const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const preview = strip(readFileSync('wrangler.jsonc', 'utf8')), prod = strip(readFileSync('wrangler.prod.jsonc', 'utf8'));
const TEXT_BINDING_CEILING = 127, KEPT_SECRET_TEXT_BINDINGS = 2;
const count = (vars, outside) => Object.keys(vars).length + outside.length + KEPT_SECRET_TEXT_BINDINGS;

test('preview and prod stay at or under 127 text bindings, counting known injects', () => {
  const outsidePreview = dashboardManagedVars.filter(name => !(name in preview.vars));
  const previewTotal = count(preview.vars, outsidePreview), prodTotal = count(prod.vars, []);
  assert.deepEqual(outsidePreview, ['HARIMU_QA_TEST_CITIZEN_IDS'], 'the only dashboard name missing from the file');
  assert.ok(previewTotal <= TEXT_BINDING_CEILING, `preview ${previewTotal} = ${Object.keys(preview.vars).length} file vars + ${outsidePreview.length} dashboard name not in the file + ${KEPT_SECRET_TEXT_BINDINGS} secrets`);
  assert.ok(prodTotal <= TEXT_BINDING_CEILING, `production ${prodTotal} = ${Object.keys(prod.vars).length} file vars + ${KEPT_SECRET_TEXT_BINDINGS} secrets`);
  assert.ok(TEXT_BINDING_CEILING - previewTotal >= 3, `preview headroom ${TEXT_BINDING_CEILING - previewTotal} is under 3`);
  assert.deepEqual([preview.vars.HARIMU_LAND_TILES_ENABLED, prod.vars.HARIMU_LAND_TILES_ENABLED], ['true', 'false'], '#467: one accepted top-level binding (Architect on #1334), not in a pack'); // preview headroom 11 -> 10, production 16 -> 15
});

test('flag packs still answer env.HARIMU_* and a direct string wins', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_RETIRED_GRAY_83'), 82); // #469 is index 82 (GRAY 83). Length is not pinned. #1318 Better Auth is index 81. #1095 recruit term stays in HARIMU_ARMY_PACK
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BETTER_AUTH_ENABLED'), 81);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_SQUARE_POSTERS_ENABLED'), 83); // #1341 follows the retired #469 placeholder (GRAY 84). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CONGREGATION_DONATIONS_ENABLED'), 84); // #1340 follows posters (GRAY 85)
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CONGREGATION_CHAT_ENABLED'), 85); // #1342 follows donations (GRAY 86). indexOf pins only, no at(-1)
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_GRACE_ALL_POLITICAL_ACTIONS_ENABLED'), 86); // #1339 follows chat. Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED'), 87); // #1349 follows grace. Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_PARTY_CHAT_ENABLED'), 88); // #1353 follows anti-snowball (GRAY 89). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CITY_EXPEDITION_ENABLED'), 89); // #1371 follows party chat. Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_MAP_FOG_ENABLED'), 90); // #1381 follows city expedition. Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CITY_LOCAL_BOOKS_ENABLED'), 91); // #1392 follows Korund map fog. Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_NEWSPAPERS_ENABLED'), 92); // #1453 follows city local books (GRAY 93). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_RANKS_ENABLED'), 93); // #1359 follows newspapers (GRAY 94). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED'), 94); // #1469 follows Aurelle ranks (GRAY 95). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_BROADSHEETS_ENABLED'), 95); // #1475 follows Korund writers (GRAY 96). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_TRADE_RENEWAL_ENABLED'), 96); // #1490 follows broadsheets (GRAY 97). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_NAP_REPUTATION_GATE_ENABLED'), 97); // #1495 is GRAY 99 at index 97, after trade renewal. indexOf only, no at(-1).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BATTLE_TERRAIN_ENABLED'), 98); // #1491 follows the NAP gate (GRAY 98 at index 98). Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REPUTATION_DEBASEMENT_ENABLED'), 99); // #1496 follows battle terrain at index 99 (GRAY 100). indexOf only, no length pin.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED'), 100); // #1506 follows reputation debasement at index 100. indexOf only, no length pin.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_TREATY_BREAK_ENABLED'), 101); // #1507 is GRAY 102 at index 101, after Crown Confidence to Stability. indexOf only, no at(-1).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED'), 102); // #1515 follows treaty-break at index 102. indexOf only, no length pin.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_EMBARGO_STABILITY_ENABLED'), 103); // #1526 follows war-loss at index 103. indexOf only, no length pin.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AI_TREATY_EMBARGO_ENABLED'), 104); // #1505 is index 104, after embargo stability. indexOf only, no at(-1).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BORDER_INCIDENTS_ENABLED'), 105); // #1527 is GRAY 105 at index 105, after #1505. indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED'), 106); // #1537 follows border incidents at index 106. indexOf only, no length pin.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED'), 107); // #1541 is GRAY 108 at dense index 107, after expedition travel. indexOf only, no at(-1).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_ACCOUNT_EXPORT_ENABLED'), 108); // #1538 is GRAY 109 at index 108, after #1544. indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_VOTER_TENURE_ENABLED'), 109); // #1564 is GRAY 110 at index 109, after #1538. indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED'), 110); // #1577 is GRAY 112; dense index set at squash (111 if #1575 lands first). indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_SPARK_CONFIDENCE_ENABLED'), 111); // #1565 is GRAY 111 at dense index 111, after #1577 (index 110). indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CATCH_UP_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_SPARK_CONFIDENCE_ENABLED')); // #1587 is GRAY 113 at dense index 112, after #1565. indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CATCH_UP_ENABLED'), 112);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED'), 113); // #1592 is GRAY 114 at dense index 113, after #1587/#1590 catch-up. indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_HIDDEN_RADIO_ENABLED'), 114); // #1598 is GRAY 115 at dense index 114, after #1592. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_RANK_BRAG_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_HIDDEN_RADIO_ENABLED')); // #1600 is GRAY 116, appended at the tip after #1598 (GRAY 115). indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_TERM_LIMIT_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_RANK_BRAG_ENABLED')); // #1612 is GRAY 117, appended at the tip after #1600 (GRAY 116). indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_LOCAL_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_RANK_BRAG_ENABLED')); // #1613 is GRAY 118, appended at the tip. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_CYCLE_PHASE_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_LOCAL_ENABLED')); // #1639 is GRAY 119, appended at the tip after #1613 (GRAY 118) in HARIMU_GRAY_PACK_2. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_CYCLE_PHASE_ENABLED')); // #1644 is GRAY 120, appended at the tip after #1639 (GRAY 119) in HARIMU_GRAY_PACK_2. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED')); // #1655 is GRAY 121, appended at the tip after #1644 (GRAY 120) in HARIMU_GRAY_PACK_2. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED')); // #1662 is GRAY 122, appended at the tip after #1655 (GRAY 121) in HARIMU_GRAY_PACK_2. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED')); // #1674 is GRAY 123, appended at the tip after #1662 (GRAY 122) in HARIMU_GRAY_PACK_2, not in the frozen first binding
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED')); // #1678 is GRAY 124, appended at the tip after #1674 (GRAY 123). indexOf only. The real length is 124 (#1674 is GRAY 123).
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED')); // #1681 is GRAY 125, appended at the tip after #1678 (GRAY 124) in HARIMU_GRAY_PACK_2. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED')); // #1687 is GRAY 126, appended at the tip after #1678 (GRAY 124). indexOf('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED') is 125, after #1686 (GRAY 125, dense index 124), which landed on dev as 0f09ea3a.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED')); // #1703 is GRAY 127, appended at the tip after #1687 (GRAY 126). indexOf only. #1700 (GRAY 128, dense index 127) has since landed on dev as e4b3f761, after it. indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED')); // #1700 is GRAY 128, dense index 127, appended at the tip after #1703 (dense index 126) in HARIMU_GRAY_PACK_2. indexOf only. The real length is 128.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_BRIEF_RATIONS_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED')); // #1713 is GRAY 129, appended at the tip after #1700 (GRAY 127, landed as e4b3f761). indexOf only. The dense index is 128 and the real length is 129 here.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_BRIEF_RATIONS_ENABLED')); // #1720 is GRAY 130, dense index 129, appended at the tip after #1713 (GRAY 129, dense index 128, landed as 0e518045). indexOf only. The real length is 130.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_WORLD_SNAPSHOT_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED')); // #1728 is GRAY 131, dense index 130, appended at the tip after #1724 (#1720, GRAY 130, dense index 129, landed as bbbe527e) in HARIMU_GRAY_PACK_2. indexOf only. The real length is 131.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_SCHEDULED_WORLD_TICK_ENABLED'), 131); // #1733 is GRAY 132, dense index 131, appended at the tip after #1728 (GRAY 131). #1683 (GRAY 132) had not merged on dev ab88c288. Length pin is here only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_PROTOCOL_HEADER_ENABLED'), 132); // #1744 is GRAY 133, dense index 132, appended at the tip after #1733 (GRAY 132). #1683 had no PR on dev 14844846.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_PROTOCOL_ENVELOPE_ENABLED'), 133); // #1727 build (a) is GRAY 134, dense index 133, appended at the tip after #1744 (GRAY 133).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CITY_ID_SUMMARY_ENABLED'), 134); // #1727 item (b) is GRAY 135, dense index 134, appended at the tip after #1727 build (a) (GRAY 134).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_HTTP_ERROR_ENVELOPE_ENABLED'), 135); // #1757 / #1727 §8.1 is GRAY 136, dense index 135, after #1753 (GRAY 135).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REALTIME_WORLD_ENABLED'), 136); // #1760 is GRAY 137, dense index 136. indexOf only.
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED'), 137); // #1683 is GRAY 138, dense index 137, appended after #1760 (GRAY 137). indexOf only.
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED') > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REALTIME_WORLD_ENABLED'));
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_WORLD_NUMERIC_FIELDS_ENABLED'), 138); // #1727 item (c) is GRAY 139, dense index 138, appended at the tip after #1758 (GRAY 138, index 137).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REALTIME_CITY_ENABLED'), 139); // #1727 slice 2 is GRAY 140, dense index 139, appended at the tip after #1764 (GRAY 139, index 138).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BEARER_ORIGIN_BYPASS_ENABLED'), 140); // #1727 A2 is GRAY 141, dense index 140, appended at the tip after #1770 (GRAY 140, index 139).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REALTIME_NATION_ENABLED'), 141); // #1727 A5 is GRAY 142, dense index 141, appended at the tip after A2 (GRAY 141, index 140).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REALTIME_ERROR_TOPIC_ENABLED'), 142); // #1727 error topic is GRAY 143, dense index 142, appended at the tip after A5 (GRAY 142, index 141).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_REALTIME_CITY_CHAT_ENABLED'), 143); // #1727 city chat is GRAY 144, dense index 143, appended after the error topic (GRAY 143, index 142).
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.length, 144);
  assert.equal(FLAG_PACKS.HARIMU_ARMY_PACK.at(-1), 'HARIMU_WAR_EVACUATION_ENABLED'); // #1324 entry 10, after national service. Pack length is not pinned.
  assert.equal(FLAG_PACKS.HARIMU_ARMY_PACK.at(-2), 'HARIMU_VARKAND_NATIONAL_SERVICE_ENABLED'); // #1095 stays entry 9
  assert.equal(FLAG_PACKS.HARIMU_CITY_PACK.length, 13); // #1034 sea lanes and #1028 capture history stay inside the pack. #1285 festival host note is last
  assert.equal(FLAG_PACKS.HARIMU_AURELLE_PACK.length, 6);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 87); // #1039 phone map, #1040 two-tap, #1041 world Age, #1042 citizen game age, #1048 faith festival HUD, #1050 Aurelle mint parity, #1055 Korund wallet rations, #1063 Veldwood dividend countdown, #1076 nation fact rows, #1082 Varkand dispatch, #1088 Veldwood ballot booklet, #1089 Hoarvale assent, #1091 Ilmar glass edicts, #1100 Fulmara share ticker, #1104 countdown dual time, #1064 Hoarvale seal, #1124 Ilmar prism shares, #1152 Meridian party congress, #1158 clock chip and zoom controls, #1166 nation overview, #1174 globe rim, #392 city place rows, #392 world atlas, #392 selected nation glow, #392 resource bar, #392 zoom path, #392 nation accent, #392 city palette, #392 world explore, #392 crest strip, #392 city header stats, #392 nation header stats, #392 nation actions, #392 city identity, #392 nation motto, #392 world atlas identity, #392 city open household, #392 city tagline beside, #392 city household accessible name, #392 world atlas icons, #392 world atlas icon scale, #392 world atlas explore icons, #392 nation action icons, #392 nation actions stack, #392 nation actions narrow stack, #392 icon size sync, #392 nation institution rows, #392 nation header word wrap, #392 nation header chip cap, #392 icon size scale gate, #392 city icon size sync, #392 city header word wrap, #392 nation header icon size sync, #392 city capital row dedupe, #392 city header hyphen keep, #392 household identity, #392 household fact icons, #392 household fact value align, #1317 concept chrome and #1315 neighborhood stay inside the pack. #1315 desktop gate is in the pack (NEXT_PUBLIC_HARIMU_DESKTOP_GATE). #1315 military is in the pack (NEXT_PUBLIC_HARIMU_MILITARY). #1315 economy is in the pack (NEXT_PUBLIC_HARIMU_ECONOMY). #1329 faith is in the pack (NEXT_PUBLIC_HARIMU_FAITH). #1445 neighborhood walk is index 71 (NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK). #1445 neighborhood talk is index 72 (NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_TALK). #1445 city drive is index 73 (NEXT_PUBLIC_HARIMU_CITY_DRIVE). #1445 talk mute is index 74 (NEXT_PUBLIC_HARIMU_TALK_MUTE) #1445 place nav is index 75 (NEXT_PUBLIC_HARIMU_PLACE_NAV). #1445 nation cities is index 76 (NEXT_PUBLIC_HARIMU_NATION_CITIES_3D). #1445 place kits is index 77 (NEXT_PUBLIC_HARIMU_PLACE_KITS). #1445 city kits is index 78 (NEXT_PUBLIC_HARIMU_CITY_KITS). #1445 city vehicle is index 79 (NEXT_PUBLIC_HARIMU_CITY_VEHICLE). #1584 wellbeing reminders is index 80 (NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS). #1591 support panel is index 81 (NEXT_PUBLIC_HARIMU_SUPPORT_PANEL). #1617 population capacity is index 82 (NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY). #1632 climate / biome is index 83 (NEXT_PUBLIC_HARIMU_CLIMATE_BIOME). #1675 sea lanes is index 84 (NEXT_PUBLIC_HARIMU_SEA_LANES). #1721 household honors is index 85 (NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS).

  const on = { HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ARMY_PACK: preview.vars.HARIMU_ARMY_PACK, HARIMU_CITY_PACK: preview.vars.HARIMU_CITY_PACK, HARIMU_AURELLE_PACK: preview.vars.HARIMU_AURELLE_PACK };
  assert.equal(flagOn(on, 'HARIMU_GRAY_MARKET_ENABLED'), true);
  assert.equal(flagOn(on, 'HARIMU_SPA_WC_BONUS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_CITY_PACK: prod.vars.HARIMU_CITY_PACK }, 'HARIMU_SPA_WC_BONUS_ENABLED'), false);
  assert.equal(flagOn(on, 'HARIMU_GRAY_RATION_RISE_ENABLED'), true);
  assert.equal(flagOn({ ...on, HARIMU_GRAY_MARKET_ENABLED: 'false' }, 'HARIMU_GRAY_MARKET_ENABLED'), false, 'a direct binding wins over the pack');
  assert.equal(flagValue({ HARIMU_GRAY_PACK: '{' }, 'HARIMU_GRAY_MARKET_ENABLED'), undefined, 'a bad pack is off');
  assert.equal(armiesEnabled({ ...on, HARIMU_WAR_ENABLED: 'true' }), true);
  assert.equal(armiesEnabled({ HARIMU_ARMY_PACK: prod.vars.HARIMU_ARMY_PACK, HARIMU_WAR_ENABLED: 'true' }), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ARMY_BATTLES_ENABLED, 'true');
  assert.equal(flagOn(on, 'HARIMU_WINTER_MARCH_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_ARMY_PACK: prod.vars.HARIMU_ARMY_PACK }, 'HARIMU_WINTER_MARCH_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_WINTER_MARCH_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_WINTER_MARCH_ENABLED, 'false');
  assert.equal(flagOn(on, 'HARIMU_CITY_CAPTURE_NOTE_ENABLED'), true);
  assert.equal(flagOn(on, 'HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED'), true);
  assert.equal(flagOn(on, 'HARIMU_CITY_IMPORTS_NOTE_ENABLED'), true);
  assert.equal(flagOn(on, 'HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED'), true);
  assert.equal(preview.vars.HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED, undefined, 'the festival host note is not its own binding');
  assert.equal(prod.vars.HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED, undefined);
  assert.equal(preview.vars.HARIMU_CITY_PACK.HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED, 'true');
  assert.equal(prod.vars.HARIMU_CITY_PACK.HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_CITY_PACK: preview.vars.HARIMU_CITY_PACK }, 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_CITY_PACK: prod.vars.HARIMU_CITY_PACK }, 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_CITY_PACK: preview.vars.HARIMU_CITY_PACK, HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED: 'false' }, 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_CITY_PACK.at(-1), 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED');
  assert.equal(Object.keys(preview.vars.HARIMU_CITY_PACK).at(-1), 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED');
  assert.equal(Object.keys(prod.vars.HARIMU_CITY_PACK).at(-1), 'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED');
  assert.equal(FLAG_PACKS.HARIMU_CITY_PACK.at(-2), 'HARIMU_SEASON_SEA_LANES_ENABLED');
  assert.equal(flagOn(on, 'HARIMU_CITY_CAPTURE_HISTORY_ENABLED'), true);
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CITY_CAPTURE_HISTORY_ENABLED, 'false');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED, 'false');
  assert.equal(flagOn({ ...on, HARIMU_CITY_IMPORTS_NOTE_ENABLED: 'false' }, 'HARIMU_CITY_IMPORTS_NOTE_ENABLED'), false, 'a direct binding wins over the pack');
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CITY_IMPORTS_NOTE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CITY_IMPORTS_NOTE_ENABLED, 'false');
  assert.equal(flagOn(on, 'HARIMU_CITY_GOVERNOR_NOTE_ENABLED'), true);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CITY_TIER_GROWTH_ENABLED, 'true');
  assert.equal('HARIMU_GRAY_PACK' in expandFlagPacks(preview.vars), false);
  assert.equal('HARIMU_CITY_PACK' in expandFlagPacks(preview.vars), false);
  assert.equal('HARIMU_AURELLE_PACK' in expandFlagPacks(preview.vars), false);
  assert.equal(flagOn(on, 'HARIMU_AURELLE_TSR_VIEW_ENABLED'), true);
  assert.equal(flagOn(on, 'HARIMU_CROWN_DEBASEMENT_ENABLED'), true);
  assert.equal(flagOn({ ...on, HARIMU_AURELLE_TSR_VIEW_ENABLED: 'false' }, 'HARIMU_AURELLE_TSR_VIEW_ENABLED'), false, 'a direct binding wins over the Aurelle pack');
  assert.equal(flagOn({ HARIMU_AURELLE_PACK: prod.vars.HARIMU_AURELLE_PACK }, 'HARIMU_AURELLE_RISING_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_TSR_VIEW_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_TSR_VIEW_ENABLED, 'false');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS, undefined, 'the sealed-scroll flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_AURELLE_SEALED_SCROLLS, 'true', 'the client build still inlines the packed flag');
  assert.equal(varsForProcessEnv(prod.vars).NEXT_PUBLIC_HARIMU_NATION_SKIN, 'false');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_NATION_SKIN: 'false' }).NEXT_PUBLIC_HARIMU_NATION_SKIN, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT, undefined, 'the civic-ballot flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT, 'true', 'the client build still inlines the packed flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT: 'false' }).NEXT_PUBLIC_HARIMU_KINDLE_CIVIC_BALLOT, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_ZONE_LEGEND, undefined, 'the zone legend is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_ZONE_LEGEND, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_ZONE_LEGEND, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_ZONE_LEGEND, 'true', 'the client build still inlines the packed zone legend');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY, undefined, 'population capacity is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY, 'true', 'the client build still inlines the packed population capacity flag');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY'), 82); // indexOf only, after support panel
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_CLIMATE_BIOME, undefined, 'climate / biome is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_CLIMATE_BIOME, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_CLIMATE_BIOME, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_CLIMATE_BIOME, 'true', 'the client build still inlines the packed climate / biome flag');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_CLIMATE_BIOME'), 83); // indexOf only, after population capacity
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_SEA_LANES, undefined, 'sea lanes is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_SEA_LANES, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_SEA_LANES, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_SEA_LANES, 'true', 'the client build still inlines the packed sea lanes flag');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_SEA_LANES'), 84); // indexOf only, after climate / biome
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS, undefined, 'household honors is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS, 'true', 'the client build still inlines the packed household honors flag');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS'), 85); // indexOf only, after sea lanes
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD, 'true'); assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD, 'false');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_WORLD_DASHBOARD'), 86); // #1728 indexOf only, after household honors
  assert.equal(preview.vars.HARIMU_WORLD_AGES_ENABLED, undefined, 'the world-age flag is not its own binding');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_WORLD_AGES_ENABLED, undefined, 'the client alias is not a text binding');
  assert.equal(flagOn({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK }, 'HARIMU_WORLD_AGES_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_UI_PACK: prod.vars.HARIMU_UI_PACK }, 'HARIMU_WORLD_AGES_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_WORLD_AGES_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_WORLD_AGES_ENABLED, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_WORLD_AGES_ENABLED, undefined, 'the client build does not inline the packed age flag');
  assert.equal(varsForProcessEnv(prod.vars).HARIMU_WORLD_AGES_ENABLED, undefined);
  assert.equal(flagOn({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, HARIMU_WORLD_AGES_ENABLED: 'false' }, 'HARIMU_WORLD_AGES_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_SHIFT_SOFT_CAP_ENABLED, undefined, 'the shift soft cap is not its own binding');
  assert.equal(prod.vars.HARIMU_SHIFT_SOFT_CAP_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_SHIFT_SOFT_CAP_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_SHIFT_SOFT_CAP_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_SHIFT_SOFT_CAP_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_SHIFT_SOFT_CAP_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_SHIFT_SOFT_CAP_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_SHIFT_SOFT_CAP_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_SHIFT_SOFT_CAP_ENABLED: 'false' }, 'HARIMU_SHIFT_SOFT_CAP_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_VARKAND_DIRECTORATE_ENABLED, undefined, 'the Varkand Directorate is not its own binding');
  assert.equal(prod.vars.HARIMU_VARKAND_DIRECTORATE_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_DIRECTORATE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_DIRECTORATE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_DIRECTORATE_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_DIRECTORATE_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_DIRECTORATE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_DIRECTORATE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_DIRECTORATE_ENABLED: 'false' }, 'HARIMU_VARKAND_DIRECTORATE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_VARKAND_PLEBISCITE_ENABLED, undefined, 'the Mandate Plebiscite is not its own binding');
  assert.equal(prod.vars.HARIMU_VARKAND_PLEBISCITE_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_PLEBISCITE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_PLEBISCITE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_PLEBISCITE_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_PLEBISCITE_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_PLEBISCITE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_PLEBISCITE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_PLEBISCITE_ENABLED: 'false' }, 'HARIMU_VARKAND_PLEBISCITE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_VELDWOOD_COUNCIL_ENABLED, undefined, 'the Veldwood Council is not its own binding');
  assert.equal(prod.vars.HARIMU_VELDWOOD_COUNCIL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VELDWOOD_COUNCIL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VELDWOOD_COUNCIL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VELDWOOD_COUNCIL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VELDWOOD_COUNCIL_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VELDWOOD_COUNCIL_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VELDWOOD_COUNCIL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VELDWOOD_COUNCIL_ENABLED: 'false' }, 'HARIMU_VELDWOOD_COUNCIL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_VELDWOOD_VOTE_DAY_ENABLED, undefined, 'the Veldwood Vote Day is not its own binding');
  assert.equal(prod.vars.HARIMU_VELDWOOD_VOTE_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VELDWOOD_VOTE_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VELDWOOD_VOTE_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VELDWOOD_VOTE_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VELDWOOD_VOTE_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VELDWOOD_VOTE_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VELDWOOD_VOTE_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VELDWOOD_VOTE_DAY_ENABLED: 'false' }, 'HARIMU_VELDWOOD_VOTE_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_FULMARA_COUNCIL_ENABLED, undefined, 'the Fulmara Council is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_COUNCIL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_COUNCIL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_COUNCIL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_COUNCIL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_COUNCIL_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_COUNCIL_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_COUNCIL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_COUNCIL_ENABLED: 'false' }, 'HARIMU_FULMARA_COUNCIL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_FULMARA_RESOLUTIONS_ENABLED, undefined, 'the Fulmara resolutions list is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_RESOLUTIONS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_RESOLUTIONS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_RESOLUTIONS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_RESOLUTIONS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_RESOLUTIONS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_RESOLUTIONS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_RESOLUTIONS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_RESOLUTIONS_ENABLED: 'false' }, 'HARIMU_FULMARA_RESOLUTIONS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED, undefined, 'the Ilmar sanctum calendar is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED: 'false' }, 'HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED, undefined, 'the Ilmar Prism contracts list is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED: 'false' }, 'HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_FULMARA_EXCHANGE_BELL_ENABLED, undefined, 'the Fulmara Exchange Bell is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_EXCHANGE_BELL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_EXCHANGE_BELL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_EXCHANGE_BELL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_EXCHANGE_BELL_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_EXCHANGE_BELL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_EXCHANGE_BELL_ENABLED: 'false' }, 'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_KINDLE_MARKET_BELL_ENABLED, undefined, 'the Kindle Market Bell is not its own binding');
  assert.equal(prod.vars.HARIMU_KINDLE_MARKET_BELL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_MARKET_BELL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_MARKET_BELL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KINDLE_MARKET_BELL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KINDLE_MARKET_BELL_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KINDLE_MARKET_BELL_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KINDLE_MARKET_BELL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KINDLE_MARKET_BELL_ENABLED: 'false' }, 'HARIMU_KINDLE_MARKET_BELL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_MERIDIAN_TURBINE_DAY_ENABLED, undefined, 'the Meridian Turbine Day is not its own binding');
  assert.equal(prod.vars.HARIMU_MERIDIAN_TURBINE_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_MERIDIAN_TURBINE_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_MERIDIAN_TURBINE_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_MERIDIAN_TURBINE_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_MERIDIAN_TURBINE_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_MERIDIAN_TURBINE_DAY_ENABLED: 'false' }, 'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_MERIDIAN_TURBINE_DAY_ENABLED'), 51);
  assert.equal(preview.vars.HARIMU_FULMARA_GRAND_REGATTA_ENABLED, undefined, 'the Fulmara Grand Regatta is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_GRAND_REGATTA_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_GRAND_REGATTA_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_GRAND_REGATTA_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_GRAND_REGATTA_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_GRAND_REGATTA_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_GRAND_REGATTA_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_GRAND_REGATTA_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_GRAND_REGATTA_ENABLED: 'false' }, 'HARIMU_FULMARA_GRAND_REGATTA_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_FULMARA_GRAND_REGATTA_ENABLED'), 52);
  assert.equal(preview.vars.HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED, undefined, 'the Fulmara Fair-Wind Blessing is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED: 'false' }, 'HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED'), 54);
  assert.equal(preview.vars.HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED, undefined, 'the Fulmara Dock Strike remembrance is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED: 'false' }, 'HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED'), 56);
  assert.equal(preview.vars.HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED, undefined, 'the Meridian Congress Week is not its own binding');
  assert.equal(prod.vars.HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED: 'false' }, 'HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED'), 57);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_CORONATION_DAY_ENABLED'), 58);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED'), 59);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_CHARTER_FAIR_ENABLED'), 60);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_HOARVALE_MOOT_OPENING_ENABLED'), 63);
  assert.equal(preview.vars.HARIMU_AURELLE_CORONATION_DAY_ENABLED, undefined, 'the Aurelle Coronation Day is not its own binding');
  assert.equal(prod.vars.HARIMU_AURELLE_CORONATION_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_CORONATION_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_CORONATION_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_AURELLE_CORONATION_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_AURELLE_CORONATION_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_CORONATION_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_CORONATION_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_AURELLE_CORONATION_DAY_ENABLED: 'false' }, 'HARIMU_AURELLE_CORONATION_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED, undefined, 'the Ilmar Great Pilgrimage is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED: 'false' }, 'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_HOARVALE_MOOT_OPENING_ENABLED, undefined, 'the Hoarvale Opening of the Moot is not its own binding');
  assert.equal(prod.vars.HARIMU_HOARVALE_MOOT_OPENING_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_HOARVALE_MOOT_OPENING_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_HOARVALE_MOOT_OPENING_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_HOARVALE_MOOT_OPENING_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_HOARVALE_MOOT_OPENING_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_HOARVALE_MOOT_OPENING_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_HOARVALE_MOOT_OPENING_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_HOARVALE_MOOT_OPENING_ENABLED: 'false' }, 'HARIMU_HOARVALE_MOOT_OPENING_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_AURELLE_CHARTER_FAIR_ENABLED, undefined, 'the Aurelle Charter Fair is not its own binding');
  assert.equal(prod.vars.HARIMU_AURELLE_CHARTER_FAIR_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_CHARTER_FAIR_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_CHARTER_FAIR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_CHARTER_FAIR_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_CHARTER_FAIR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_AURELLE_CHARTER_FAIR_ENABLED: 'false' }, 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_WORLD_ATLAS_READS_ENABLED, undefined, 'the world atlas reads flag is not its own binding');
  assert.equal(prod.vars.HARIMU_WORLD_ATLAS_READS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_WORLD_ATLAS_READS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_WORLD_ATLAS_READS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_WORLD_ATLAS_READS_ENABLED: 'false' }, 'HARIMU_WORLD_ATLAS_READS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_WORLD_ATLAS_READS_ENABLED'), 61);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VARKAND_ROTATION_DAY_ENABLED'), 62);
  assert.equal(preview.vars.HARIMU_VARKAND_ROTATION_DAY_ENABLED, undefined, 'the Varkand Rotation Day is not its own binding');
  assert.equal(prod.vars.HARIMU_VARKAND_ROTATION_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_ROTATION_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_ROTATION_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_ROTATION_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_ROTATION_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_ROTATION_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_ROTATION_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_ROTATION_DAY_ENABLED: 'false' }, 'HARIMU_VARKAND_ROTATION_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_VARKAND_LANTERN_WATCH_ENABLED, undefined, 'the Varkand Lantern Watch is not its own binding');
  assert.equal(prod.vars.HARIMU_VARKAND_LANTERN_WATCH_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_LANTERN_WATCH_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_LANTERN_WATCH_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_LANTERN_WATCH_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_LANTERN_WATCH_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_LANTERN_WATCH_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_LANTERN_WATCH_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_LANTERN_WATCH_ENABLED: 'false' }, 'HARIMU_VARKAND_LANTERN_WATCH_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VARKAND_LANTERN_WATCH_ENABLED'), 64);
  assert.equal(preview.vars.HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED, undefined, 'the Ilmar Assembly Election day is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED: 'false' }, 'HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED'), 65);
  assert.equal(preview.vars.HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED, undefined, 'the Hoarvale Election Night is not its own binding');
  assert.equal(prod.vars.HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED: 'false' }, 'HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED'), 66);
  assert.equal(preview.vars.HARIMU_ILMAR_CLEARING_ENABLED, undefined, 'the Ilmar Clearing is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_CLEARING_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_CLEARING_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_CLEARING_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_CLEARING_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_CLEARING_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_CLEARING_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_CLEARING_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_CLEARING_ENABLED: 'false' }, 'HARIMU_ILMAR_CLEARING_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_ILMAR_CLEARING_ENABLED'), 71);
  assert.equal(preview.vars.HARIMU_AURELLE_DUNMORROW_ENABLED, undefined, 'Dunmorrow is not its own binding');
  assert.equal(prod.vars.HARIMU_AURELLE_DUNMORROW_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_DUNMORROW_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_DUNMORROW_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_AURELLE_DUNMORROW_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_AURELLE_DUNMORROW_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_DUNMORROW_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_DUNMORROW_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_AURELLE_DUNMORROW_ENABLED: 'false' }, 'HARIMU_AURELLE_DUNMORROW_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_DUNMORROW_ENABLED'), 72);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_AURELLE_DUNMORROW_ENABLED'), 72);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_AURELLE_DUNMORROW_ENABLED'), 72);
  assert.equal(preview.vars.HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED, undefined, 'Ruel Works is not its own binding');
  assert.equal(prod.vars.HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED: 'false' }, 'HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED'), 76);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED'), 76);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CONFLUENCE_RUEL_WORKS_ENABLED'), 76);
  assert.equal(preview.vars.HARIMU_ILMAR_THESSALY_WELLS_ENABLED, undefined, 'Thessaly Wells is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_THESSALY_WELLS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_THESSALY_WELLS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_THESSALY_WELLS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_THESSALY_WELLS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_THESSALY_WELLS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_THESSALY_WELLS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_THESSALY_WELLS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_THESSALY_WELLS_ENABLED: 'false' }, 'HARIMU_ILMAR_THESSALY_WELLS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_ILMAR_THESSALY_WELLS_ENABLED'), 77);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_ILMAR_THESSALY_WELLS_ENABLED'), 77);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_ILMAR_THESSALY_WELLS_ENABLED'), 77);
  assert.equal(preview.vars.HARIMU_VELDWOOD_MARROW_MILLS_ENABLED, undefined, 'Marrow Mills is not its own binding');
  assert.equal(prod.vars.HARIMU_VELDWOOD_MARROW_MILLS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VELDWOOD_MARROW_MILLS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VELDWOOD_MARROW_MILLS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VELDWOOD_MARROW_MILLS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VELDWOOD_MARROW_MILLS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VELDWOOD_MARROW_MILLS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VELDWOOD_MARROW_MILLS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VELDWOOD_MARROW_MILLS_ENABLED: 'false' }, 'HARIMU_VELDWOOD_MARROW_MILLS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VELDWOOD_MARROW_MILLS_ENABLED'), 78);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_MERIDIAN_DAO_WORKS_ENABLED'), 79);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_VELDWOOD_MARROW_MILLS_ENABLED'), 78);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_VELDWOOD_MARROW_MILLS_ENABLED'), 78);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_MERIDIAN_DAO_WORKS_ENABLED'), 79);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_MERIDIAN_DAO_WORKS_ENABLED'), 79);
  assert.equal(preview.vars.HARIMU_VARKAND_DUNKAR_PASS_ENABLED, undefined, 'Dunkar Pass is not its own binding');
  assert.equal(prod.vars.HARIMU_VARKAND_DUNKAR_PASS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_DUNKAR_PASS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_DUNKAR_PASS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_DUNKAR_PASS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_DUNKAR_PASS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_DUNKAR_PASS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_DUNKAR_PASS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_DUNKAR_PASS_ENABLED: 'false' }, 'HARIMU_VARKAND_DUNKAR_PASS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VARKAND_DUNKAR_PASS_ENABLED'), 80);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_VARKAND_DUNKAR_PASS_ENABLED'), 80);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_VARKAND_DUNKAR_PASS_ENABLED'), 80);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_BETTER_AUTH_ENABLED'), 81);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_BETTER_AUTH_ENABLED'), 81);
  assert.equal(preview.vars.HARIMU_BETTER_AUTH_ENABLED, undefined, 'Better Auth is not its own binding');
  assert.equal(prod.vars.HARIMU_BETTER_AUTH_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_BETTER_AUTH_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_BETTER_AUTH_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_BETTER_AUTH_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_BETTER_AUTH_ENABLED'), false);
  assert.equal(preview.vars.HARIMU_WORLD_ID_ENABLED, undefined, 'World ID is removed (#469)');
  assert.equal(prod.vars.HARIMU_WORLD_ID_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_WORLD_ID_ENABLED, undefined);
  assert.equal(grayPackOf(prod.vars).HARIMU_WORLD_ID_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_RETIRED_GRAY_83, 'false', '#469 retired placeholder at index 82 is false in preview');
  assert.equal(grayPackOf(prod.vars).HARIMU_RETIRED_GRAY_83, 'false', '#469 retired placeholder at index 82 is false in production');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_RETIRED_GRAY_83'), false);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_RETIRED_GRAY_83'), 82);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_RETIRED_GRAY_83'), 82);
  assert.equal(preview.vars.HARIMU_SQUARE_POSTERS_ENABLED, undefined, 'square posters are not their own binding');
  assert.equal(prod.vars.HARIMU_SQUARE_POSTERS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_SQUARE_POSTERS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_SQUARE_POSTERS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_SQUARE_POSTERS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_SQUARE_POSTERS_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_SQUARE_POSTERS_ENABLED: 'false' }, 'HARIMU_SQUARE_POSTERS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_SQUARE_POSTERS_ENABLED'), 83);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_SQUARE_POSTERS_ENABLED'), 83);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CONGREGATION_DONATIONS_ENABLED'), 84);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CONGREGATION_DONATIONS_ENABLED'), 84);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CONGREGATION_CHAT_ENABLED'), 85);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CONGREGATION_CHAT_ENABLED'), 85);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_GRACE_ALL_POLITICAL_ACTIONS_ENABLED'), 86);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_GRACE_ALL_POLITICAL_ACTIONS_ENABLED'), 86);
  assert.equal(preview.vars.HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED, undefined, 'square price anti-snowball is not its own binding');
  assert.equal(prod.vars.HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED: 'false' }, 'HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED'), 87);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_SQUARE_PRICE_ANTI_SNOWBALL_ENABLED'), 87);
  assert.equal(preview.vars.HARIMU_PARTY_CHAT_ENABLED, undefined, 'party chat is not its own binding');
  assert.equal(prod.vars.HARIMU_PARTY_CHAT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_PARTY_CHAT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_PARTY_CHAT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_PARTY_CHAT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_PARTY_CHAT_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_PARTY_CHAT_ENABLED: 'false' }, 'HARIMU_PARTY_CHAT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_PARTY_CHAT_ENABLED'), 88);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_PARTY_CHAT_ENABLED'), 88);
  assert.equal(preview.vars.HARIMU_CITY_EXPEDITION_ENABLED, undefined, 'city expedition is not its own binding');
  assert.equal(prod.vars.HARIMU_CITY_EXPEDITION_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CITY_EXPEDITION_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CITY_EXPEDITION_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CITY_EXPEDITION_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CITY_EXPEDITION_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CITY_EXPEDITION_ENABLED: 'false' }, 'HARIMU_CITY_EXPEDITION_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CITY_EXPEDITION_ENABLED'), 89);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CITY_EXPEDITION_ENABLED'), 89);
  assert.equal(preview.vars.HARIMU_KORUND_MAP_FOG_ENABLED, undefined, 'Korund map fog is not its own binding');
  assert.equal(prod.vars.HARIMU_KORUND_MAP_FOG_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KORUND_MAP_FOG_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KORUND_MAP_FOG_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KORUND_MAP_FOG_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KORUND_MAP_FOG_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KORUND_MAP_FOG_ENABLED: 'false' }, 'HARIMU_KORUND_MAP_FOG_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KORUND_MAP_FOG_ENABLED'), 90);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KORUND_MAP_FOG_ENABLED'), 90);
  assert.equal(preview.vars.HARIMU_CITY_LOCAL_BOOKS_ENABLED, undefined, 'city local books is not its own binding');
  assert.equal(prod.vars.HARIMU_CITY_LOCAL_BOOKS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CITY_LOCAL_BOOKS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CITY_LOCAL_BOOKS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CITY_LOCAL_BOOKS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CITY_LOCAL_BOOKS_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CITY_LOCAL_BOOKS_ENABLED: 'false' }, 'HARIMU_CITY_LOCAL_BOOKS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CITY_LOCAL_BOOKS_ENABLED'), 91);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CITY_LOCAL_BOOKS_ENABLED'), 91);
  assert.equal(preview.vars.HARIMU_KINDLE_NEWSPAPERS_ENABLED, undefined, 'Kindle newspapers is not its own binding');
  assert.equal(prod.vars.HARIMU_KINDLE_NEWSPAPERS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_NEWSPAPERS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_NEWSPAPERS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KINDLE_NEWSPAPERS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KINDLE_NEWSPAPERS_ENABLED'), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KINDLE_NEWSPAPERS_ENABLED: 'false' }, 'HARIMU_KINDLE_NEWSPAPERS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KINDLE_NEWSPAPERS_ENABLED'), 92);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KINDLE_NEWSPAPERS_ENABLED'), 92);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_AURELLE_RANKS_ENABLED'), 93);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_AURELLE_RANKS_ENABLED'), 93);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED'), 94);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED'), 94);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_AURELLE_BROADSHEETS_ENABLED'), 95);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_AURELLE_BROADSHEETS_ENABLED'), 95);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_BROADSHEETS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_BROADSHEETS_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_TRADE_RENEWAL_ENABLED'), 96);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_TRADE_RENEWAL_ENABLED'), 96);
  assert.equal(grayPackOf(preview.vars).HARIMU_TRADE_RENEWAL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_TRADE_RENEWAL_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_NAP_REPUTATION_GATE_ENABLED'), 97);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_NAP_REPUTATION_GATE_ENABLED'), 97);
  assert.equal(grayPackOf(preview.vars).HARIMU_NAP_REPUTATION_GATE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_NAP_REPUTATION_GATE_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_BATTLE_TERRAIN_ENABLED'), 98);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_BATTLE_TERRAIN_ENABLED'), 98);
  assert.equal(grayPackOf(preview.vars).HARIMU_BATTLE_TERRAIN_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_BATTLE_TERRAIN_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_REPUTATION_DEBASEMENT_ENABLED'), 99);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_REPUTATION_DEBASEMENT_ENABLED'), 99);
  assert.equal(grayPackOf(preview.vars).HARIMU_REPUTATION_DEBASEMENT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_REPUTATION_DEBASEMENT_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED'), 100);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED'), 100);
  assert.equal(grayPackOf(preview.vars).HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CROWN_CONFIDENCE_STABILITY_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_TREATY_BREAK_ENABLED'), 101);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_TREATY_BREAK_ENABLED'), 101);
  assert.equal(grayPackOf(preview.vars).HARIMU_TREATY_BREAK_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_TREATY_BREAK_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED'), 102);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED'), 102);
  assert.equal(grayPackOf(preview.vars).HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_EMBARGO_STABILITY_ENABLED'), 103);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_EMBARGO_STABILITY_ENABLED'), 103);
  assert.equal(grayPackOf(preview.vars).HARIMU_EMBARGO_STABILITY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_EMBARGO_STABILITY_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_AI_TREATY_EMBARGO_ENABLED'), 104);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_AI_TREATY_EMBARGO_ENABLED'), 104);
  assert.equal(grayPackOf(preview.vars).HARIMU_AI_TREATY_EMBARGO_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AI_TREATY_EMBARGO_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_BORDER_INCIDENTS_ENABLED'), 105);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_BORDER_INCIDENTS_ENABLED'), 105);
  assert.equal(grayPackOf(preview.vars).HARIMU_BORDER_INCIDENTS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_BORDER_INCIDENTS_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED'), 106);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED'), 106);
  assert.equal(grayPackOf(preview.vars).HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED'), 107);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED'), 107);
  assert.equal(grayPackOf(preview.vars).HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_ACCOUNT_EXPORT_ENABLED'), 108);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_ACCOUNT_EXPORT_ENABLED'), 108);
  assert.equal(grayPackOf(preview.vars).HARIMU_ACCOUNT_EXPORT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ACCOUNT_EXPORT_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KINDLE_VOTER_TENURE_ENABLED'), 109);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KINDLE_VOTER_TENURE_ENABLED'), 109);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_VOTER_TENURE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_VOTER_TENURE_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED'), 110); // #1577 (GRAY 112)
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED'), 110);
  assert.equal(grayPackOf(preview.vars).HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_SPARK_CONFIDENCE_ENABLED'), 111);
  assert.equal(grayPackOf(preview.vars).HARIMU_SPARK_CONFIDENCE_ENABLED, 'true');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CATCH_UP_ENABLED'), 112);
  assert.equal(grayPackOf(preview.vars).HARIMU_CATCH_UP_ENABLED, 'true'); // #1587
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED'), 113);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED, 'true');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KORUND_HIDDEN_RADIO_ENABLED'), 114);
  assert.equal(grayPackOf(preview.vars).HARIMU_KORUND_HIDDEN_RADIO_ENABLED, 'true');
  assert.equal(grayPackOf(preview.vars).HARIMU_RANK_BRAG_ENABLED, 'true'); // #1600
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_TERM_LIMIT_ENABLED, 'true'); // #1612
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_LOCAL_ENABLED, 'true'); // #1613
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_CYCLE_PHASE_ENABLED, 'true'); // #1639
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED, 'true'); // #1644
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED, 'true'); // #1655
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED, 'true'); // #1662
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED, 'true'); // #1674
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED, 'true'); // #1678
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED, 'true'); // #1681
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED, 'true'); // #1687
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED, 'true'); // #1703
  assert.equal(grayPackOf(preview.vars).HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED, 'true'); // #1700
  assert.equal(grayPackOf(preview.vars).HARIMU_KORUND_BRIEF_RATIONS_ENABLED, 'true'); // #1713
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED, 'true'); // #1720
  assert.equal(grayPackOf(preview.vars).HARIMU_WORLD_SNAPSHOT_ENABLED, 'true'); // #1728
  assert.equal(grayPackOf(preview.vars).HARIMU_SCHEDULED_WORLD_TICK_ENABLED, 'true'); // #1733
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_SCHEDULED_WORLD_TICK_ENABLED'), 131);
  assert.equal(grayPackOf(preview.vars).HARIMU_PROTOCOL_HEADER_ENABLED, 'true'); // #1744
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_PROTOCOL_HEADER_ENABLED'), 132);
  assert.equal(grayPackOf(preview.vars).HARIMU_PROTOCOL_ENVELOPE_ENABLED, 'true'); // #1727 build (a)
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_PROTOCOL_ENVELOPE_ENABLED'), 133);
  assert.equal(grayPackOf(preview.vars).HARIMU_CITY_ID_SUMMARY_ENABLED, 'true'); // #1727 item (b)
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_CITY_ID_SUMMARY_ENABLED'), 134);
  assert.equal(grayPackOf(preview.vars).HARIMU_HTTP_ERROR_ENVELOPE_ENABLED, 'true'); // #1757
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_HTTP_ERROR_ENVELOPE_ENABLED'), 135);
  assert.equal(grayPackOf(preview.vars).HARIMU_REALTIME_WORLD_ENABLED, 'true'); // #1760
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_REALTIME_WORLD_ENABLED'), 136);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED'), 137); // #1683
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED, 'true'); // #1683
  assert.equal(Object.keys(grayPackOf(preview.vars)).length, 144);
  assert.equal(grayPackOf(preview.vars).HARIMU_REALTIME_ERROR_TOPIC_ENABLED, 'true'); // #1727 error topic
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_REALTIME_ERROR_TOPIC_ENABLED'), 142);
  assert.equal(grayPackOf(preview.vars).HARIMU_REALTIME_CITY_CHAT_ENABLED, 'false'); // #1727 city chat: off until C3 in preview, off in production
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_REALTIME_CITY_CHAT_ENABLED'), 143);
  assert.equal(grayPackOf(preview.vars).HARIMU_REALTIME_NATION_ENABLED, 'true'); // #1727 A5
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_REALTIME_NATION_ENABLED'), 141);
  assert.equal(grayPackOf(preview.vars).HARIMU_BEARER_ORIGIN_BYPASS_ENABLED, 'true'); // #1727 A2
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_BEARER_ORIGIN_BYPASS_ENABLED'), 140);
  assert.equal(grayPackOf(preview.vars).HARIMU_REALTIME_CITY_ENABLED, 'true'); // #1727 slice 2
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_REALTIME_CITY_ENABLED'), 139);
  assert.equal(grayPackOf(preview.vars).HARIMU_WORLD_NUMERIC_FIELDS_ENABLED, 'true'); // #1727 item (c)
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_WORLD_NUMERIC_FIELDS_ENABLED'), 138);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_SPARK_CONFIDENCE_ENABLED'), 111);
  assert.equal(grayPackOf(prod.vars).HARIMU_SPARK_CONFIDENCE_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CATCH_UP_ENABLED'), 112);
  assert.equal(grayPackOf(prod.vars).HARIMU_CATCH_UP_ENABLED, 'false'); // #1587
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED'), 113);
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_ASSEMBLY_TURNOUT_ENABLED, 'false');
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KORUND_HIDDEN_RADIO_ENABLED'), 114);
  assert.equal(grayPackOf(prod.vars).HARIMU_KORUND_HIDDEN_RADIO_ENABLED, 'false');
  assert.equal(grayPackOf(prod.vars).HARIMU_RANK_BRAG_ENABLED, 'false'); // #1600
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_TERM_LIMIT_ENABLED, 'false'); // #1612
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_LOCAL_ENABLED, 'false'); // #1613
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_CYCLE_PHASE_ENABLED, 'false'); // #1639
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED, 'false'); // #1644
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED, 'false'); // #1655
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED, 'false'); // #1662
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED, 'false'); // #1674
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED, 'false'); // #1678
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED, 'false'); // #1681
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED, 'false'); // #1687
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED, 'false'); // #1703
  assert.equal(grayPackOf(prod.vars).HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED, 'false'); // #1700
  assert.equal(grayPackOf(prod.vars).HARIMU_KORUND_BRIEF_RATIONS_ENABLED, 'false'); // #1713
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED, 'false'); // #1720
  assert.equal(grayPackOf(prod.vars).HARIMU_WORLD_SNAPSHOT_ENABLED, 'false'); // #1728
  assert.equal(grayPackOf(prod.vars).HARIMU_SCHEDULED_WORLD_TICK_ENABLED, 'false'); // #1733
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_SCHEDULED_WORLD_TICK_ENABLED'), 131);
  assert.equal(grayPackOf(prod.vars).HARIMU_PROTOCOL_HEADER_ENABLED, 'false'); // #1744
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_PROTOCOL_HEADER_ENABLED'), 132);
  assert.equal(grayPackOf(prod.vars).HARIMU_PROTOCOL_ENVELOPE_ENABLED, 'false'); // #1727 build (a)
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_PROTOCOL_ENVELOPE_ENABLED'), 133);
  assert.equal(grayPackOf(prod.vars).HARIMU_CITY_ID_SUMMARY_ENABLED, 'false'); // #1727 item (b)
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_CITY_ID_SUMMARY_ENABLED'), 134);
  assert.equal(grayPackOf(prod.vars).HARIMU_HTTP_ERROR_ENVELOPE_ENABLED, 'false'); // #1757
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_HTTP_ERROR_ENVELOPE_ENABLED'), 135);
  assert.equal(grayPackOf(prod.vars).HARIMU_REALTIME_WORLD_ENABLED, 'false'); // #1760
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_REALTIME_WORLD_ENABLED'), 136);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED'), 137); // #1683
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED, 'false'); // #1683
  assert.equal(Object.keys(grayPackOf(prod.vars)).length, 144);
  assert.equal(grayPackOf(prod.vars).HARIMU_REALTIME_ERROR_TOPIC_ENABLED, 'false'); // #1727 error topic
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_REALTIME_ERROR_TOPIC_ENABLED'), 142);
  assert.equal(grayPackOf(prod.vars).HARIMU_REALTIME_CITY_CHAT_ENABLED, 'false'); // #1727 city chat: off until C3 in preview, off in production
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_REALTIME_CITY_CHAT_ENABLED'), 143);
  assert.equal(grayPackOf(prod.vars).HARIMU_REALTIME_NATION_ENABLED, 'false'); // #1727 A5
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_REALTIME_NATION_ENABLED'), 141);
  assert.equal(grayPackOf(prod.vars).HARIMU_BEARER_ORIGIN_BYPASS_ENABLED, 'false'); // #1727 A2
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_BEARER_ORIGIN_BYPASS_ENABLED'), 140);
  assert.equal(grayPackOf(prod.vars).HARIMU_REALTIME_CITY_ENABLED, 'false'); // #1727 slice 2
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_REALTIME_CITY_ENABLED'), 139);
  assert.equal(grayPackOf(prod.vars).HARIMU_WORLD_NUMERIC_FIELDS_ENABLED, 'false'); // #1727 item (c)
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_WORLD_NUMERIC_FIELDS_ENABLED'), 138);
  assert.equal(preview.vars.HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED, undefined, 'Varkand red-alert cancels is not its own binding');
  assert.equal(prod.vars.HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED: 'false' }, 'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED'), 67);
  assert.equal(preview.vars.HARIMU_KINDLE_BRASSWELL_PORT_ENABLED, undefined, 'Brasswell Port is not its own binding');
  assert.equal(prod.vars.HARIMU_KINDLE_BRASSWELL_PORT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_BRASSWELL_PORT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_BRASSWELL_PORT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KINDLE_BRASSWELL_PORT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KINDLE_BRASSWELL_PORT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KINDLE_BRASSWELL_PORT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KINDLE_BRASSWELL_PORT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KINDLE_BRASSWELL_PORT_ENABLED: 'false' }, 'HARIMU_KINDLE_BRASSWELL_PORT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KINDLE_BRASSWELL_PORT_ENABLED'), 68);
  assert.equal(preview.vars.HARIMU_AURELLE_KITE_FESTIVAL_ENABLED, undefined, 'the Aurelle Kite Festival is not its own binding');
  assert.equal(prod.vars.HARIMU_AURELLE_KITE_FESTIVAL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_KITE_FESTIVAL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_KITE_FESTIVAL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_AURELLE_KITE_FESTIVAL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_AURELLE_KITE_FESTIVAL_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_KITE_FESTIVAL_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_KITE_FESTIVAL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_AURELLE_KITE_FESTIVAL_ENABLED: 'false' }, 'HARIMU_AURELLE_KITE_FESTIVAL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AURELLE_KITE_FESTIVAL_ENABLED'), 69);
  assert.equal(preview.vars.HARIMU_VELDWOOD_RING_MOOT_ENABLED, undefined, 'the Veldwood Ring Moot is not its own binding');
  assert.equal(prod.vars.HARIMU_VELDWOOD_RING_MOOT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VELDWOOD_RING_MOOT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VELDWOOD_RING_MOOT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VELDWOOD_RING_MOOT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VELDWOOD_RING_MOOT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VELDWOOD_RING_MOOT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VELDWOOD_RING_MOOT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VELDWOOD_RING_MOOT_ENABLED: 'false' }, 'HARIMU_VELDWOOD_RING_MOOT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_VELDWOOD_RING_MOOT_ENABLED'), 70);
  assert.equal(preview.vars.HARIMU_FULMARA_CORVEL_ISLES_ENABLED, undefined, 'Corvel Isles is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_CORVEL_ISLES_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_CORVEL_ISLES_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_CORVEL_ISLES_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_CORVEL_ISLES_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_CORVEL_ISLES_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_CORVEL_ISLES_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_CORVEL_ISLES_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_CORVEL_ISLES_ENABLED: 'false' }, 'HARIMU_FULMARA_CORVEL_ISLES_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_FULMARA_CORVEL_ISLES_ENABLED'), 73);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_FULMARA_CORVEL_ISLES_ENABLED'), 73);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_FULMARA_CORVEL_ISLES_ENABLED'), 73);
  assert.equal(preview.vars.HARIMU_ILMAR_LONG_LIGHT_ENABLED, undefined, 'the Ilmar Long Light is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_LONG_LIGHT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_LONG_LIGHT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_LONG_LIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_LONG_LIGHT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_LONG_LIGHT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_LONG_LIGHT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_LONG_LIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_LONG_LIGHT_ENABLED: 'false' }, 'HARIMU_ILMAR_LONG_LIGHT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_ILMAR_LONG_LIGHT_ENABLED'), 74);
  assert.equal(preview.vars.HARIMU_HOARVALE_VAKK_HARBOR_ENABLED, undefined, 'Vakk Harbor is not its own binding');
  assert.equal(prod.vars.HARIMU_HOARVALE_VAKK_HARBOR_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_HOARVALE_VAKK_HARBOR_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_HOARVALE_VAKK_HARBOR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_HOARVALE_VAKK_HARBOR_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_HOARVALE_VAKK_HARBOR_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_HOARVALE_VAKK_HARBOR_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_HOARVALE_VAKK_HARBOR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_HOARVALE_VAKK_HARBOR_ENABLED: 'false' }, 'HARIMU_HOARVALE_VAKK_HARBOR_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_HOARVALE_VAKK_HARBOR_ENABLED'), 75);
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf('HARIMU_HOARVALE_VAKK_HARBOR_ENABLED'), 75);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf('HARIMU_HOARVALE_VAKK_HARBOR_ENABLED'), 75);
  assert.equal(preview.vars.HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED, undefined, 'the Confluence Canal Festival is not its own binding');
  assert.equal(prod.vars.HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED: 'false' }, 'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED'), 48);
  assert.equal(preview.vars.HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED, undefined, 'the Confluence Party Congress is not its own binding');
  assert.equal(prod.vars.HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED: 'false' }, 'HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED, undefined, 'the Meridian party schedule is not its own binding');
  assert.equal(prod.vars.HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED: 'false' }, 'HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_MERIDIAN_EXAM_DAY_ENABLED, undefined, 'the Meridian Exam Day is not its own binding');
  assert.equal(prod.vars.HARIMU_MERIDIAN_EXAM_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_MERIDIAN_EXAM_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_MERIDIAN_EXAM_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_MERIDIAN_EXAM_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_MERIDIAN_EXAM_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_MERIDIAN_EXAM_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_MERIDIAN_EXAM_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_MERIDIAN_EXAM_DAY_ENABLED: 'false' }, 'HARIMU_MERIDIAN_EXAM_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED, undefined, 'the Ilmar Feast of First Light is not its own binding');
  assert.equal(prod.vars.HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED: 'false' }, 'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED, undefined, 'the Korund Chairman\'s Birthday is not its own binding');
  assert.equal(prod.vars.HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED: 'false' }, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_HOARVALE_AURORA_NIGHT_ENABLED, undefined, 'the Hoarvale Aurora Night is not its own binding');
  assert.equal(prod.vars.HARIMU_HOARVALE_AURORA_NIGHT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_HOARVALE_AURORA_NIGHT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_HOARVALE_AURORA_NIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_HOARVALE_AURORA_NIGHT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_HOARVALE_AURORA_NIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_HOARVALE_AURORA_NIGHT_ENABLED: 'false' }, 'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED, undefined, 'the Korund People\'s Congress is not its own binding');
  assert.equal(prod.vars.HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED: 'false' }, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED'), 50);
  assert.equal(preview.vars.HARIMU_AURELLE_HEARTH_NIGHT_ENABLED, undefined, 'the Aurelle Hearth Night is not its own binding');
  assert.equal(prod.vars.HARIMU_AURELLE_HEARTH_NIGHT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_HEARTH_NIGHT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_HEARTH_NIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_HEARTH_NIGHT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_HEARTH_NIGHT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_AURELLE_HEARTH_NIGHT_ENABLED: 'false' }, 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED, undefined, "Kindle Founders' Forge Day is not its own binding");
  assert.equal(prod.vars.HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED: 'false' }, 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED, undefined, 'the Veldwood Dividend Day is not its own binding');
  assert.equal(prod.vars.HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED: 'false' }, 'HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED, undefined, 'the Confluence Quota Day is not its own binding');
  assert.equal(prod.vars.HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED: 'false' }, 'HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED'), 49);
  assert.equal(preview.vars.HARIMU_FULMARA_CHARTER_DAY_ENABLED, undefined, 'the Fulmara Charter Day is not its own binding');
  assert.equal(prod.vars.HARIMU_FULMARA_CHARTER_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_FULMARA_CHARTER_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_FULMARA_CHARTER_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_FULMARA_CHARTER_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_FULMARA_CHARTER_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_FULMARA_CHARTER_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_FULMARA_CHARTER_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_FULMARA_CHARTER_DAY_ENABLED: 'false' }, 'HARIMU_FULMARA_CHARTER_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_FULMARA_CHARTER_DAY_ENABLED'), 53);
  assert.equal(preview.vars.HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED, undefined, 'the Confluence Congress Lanterns is not its own binding');
  assert.equal(prod.vars.HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED: 'false' }, 'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED'), 55);
  assert.equal(preview.vars.HARIMU_VARKAND_MUSTER_DAY_ENABLED, undefined, "Varkand Muster Day is not its own binding");
  assert.equal(prod.vars.HARIMU_VARKAND_MUSTER_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_VARKAND_MUSTER_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_VARKAND_MUSTER_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_VARKAND_MUSTER_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_VARKAND_MUSTER_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_VARKAND_MUSTER_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_VARKAND_MUSTER_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_VARKAND_MUSTER_DAY_ENABLED: 'false' }, 'HARIMU_VARKAND_MUSTER_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_KORUND_PLAN_CALENDAR_ENABLED, undefined, 'the Korund plan calendar is not its own binding');
  assert.equal(prod.vars.HARIMU_KORUND_PLAN_CALENDAR_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KORUND_PLAN_CALENDAR_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KORUND_PLAN_CALENDAR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KORUND_PLAN_CALENDAR_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KORUND_PLAN_CALENDAR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KORUND_PLAN_CALENDAR_ENABLED: 'false' }, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_AURELLE_CROWN_CALENDAR_ENABLED, undefined, 'the Aurelle crown calendar is not its own binding');
  assert.equal(prod.vars.HARIMU_AURELLE_CROWN_CALENDAR_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_AURELLE_CROWN_CALENDAR_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_AURELLE_CROWN_CALENDAR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_AURELLE_CROWN_CALENDAR_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_AURELLE_CROWN_CALENDAR_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_AURELLE_CROWN_CALENDAR_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_AURELLE_CROWN_CALENDAR_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_AURELLE_CROWN_CALENDAR_ENABLED: 'false' }, 'HARIMU_AURELLE_CROWN_CALENDAR_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_KINDLE_ELECTION_CLOCK_ENABLED, undefined, 'the Kindle election clock is not its own binding');
  assert.equal(prod.vars.HARIMU_KINDLE_ELECTION_CLOCK_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_KINDLE_ELECTION_CLOCK_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_KINDLE_ELECTION_CLOCK_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_KINDLE_ELECTION_CLOCK_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_KINDLE_ELECTION_CLOCK_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_KINDLE_ELECTION_CLOCK_ENABLED: 'false' }, 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED, undefined, 'the Hoarvale Honors List Day is not its own binding');
  assert.equal(prod.vars.HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED: 'false' }, 'HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.HARIMU_HOARVALE_AUTO_ASSENT_ENABLED, undefined, 'the Hoarvale auto assent flag is not its own binding');
  assert.equal(prod.vars.HARIMU_HOARVALE_AUTO_ASSENT_ENABLED, undefined);
  assert.equal(grayPackOf(preview.vars).HARIMU_HOARVALE_AUTO_ASSENT_ENABLED, 'true');
  assert.equal(grayPackOf(prod.vars).HARIMU_HOARVALE_AUTO_ASSENT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars) }, 'HARIMU_HOARVALE_AUTO_ASSENT_ENABLED'), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(prod.vars) }, 'HARIMU_HOARVALE_AUTO_ASSENT_ENABLED'), false);
  assert.equal(expandFlagPacks(preview.vars).HARIMU_HOARVALE_AUTO_ASSENT_ENABLED, 'true');
  assert.equal(expandFlagPacks(prod.vars).HARIMU_HOARVALE_AUTO_ASSENT_ENABLED, 'false');
  assert.equal(flagOn({ HARIMU_GRAY_PACK: grayPackOf(preview.vars), HARIMU_HOARVALE_AUTO_ASSENT_ENABLED: 'false' }, 'HARIMU_HOARVALE_AUTO_ASSENT_ENABLED'), false, 'a direct string wins over the pack');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP, undefined, 'the phone top-down map is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_MOBILE_TOPDOWN_MAP, 'true', 'the client build still inlines the packed phone map flag');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP, undefined, 'the two-tap flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP, 'true', 'the client build still inlines the packed two-tap flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP: 'false' }).NEXT_PUBLIC_HARIMU_MOBILE_TWO_TAP, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY, undefined, 'the Aurelle wallet parity flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY, 'true', 'the client build still inlines the packed parity flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY: 'false' }).NEXT_PUBLIC_HARIMU_AURELLE_WALLET_PARITY, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE, undefined, 'the citizen game age is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE, 'true', 'the client build still inlines the packed citizen age flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE: 'false' }).NEXT_PUBLIC_HARIMU_CITIZEN_GAME_AGE, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS, undefined, 'the Korund wallet rations flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS, 'true', 'the client build still inlines the packed rations flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS: 'false' }).NEXT_PUBLIC_HARIMU_KORUND_WALLET_RATIONS, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND, undefined, 'the Veldwood dividend flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND, 'true', 'the client build still inlines the packed dividend flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND: 'false' }).NEXT_PUBLIC_HARIMU_VELDWOOD_WALLET_DIVIDEND, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS, undefined, 'the nation fact rows flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS, 'true', 'the client build still inlines the packed fact-rows flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS: 'false' }).NEXT_PUBLIC_HARIMU_NATION_FACT_ROWS, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH, undefined, 'the Varkand dispatch flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH, 'true', 'the client build still inlines the packed dispatch flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH: 'false' }).NEXT_PUBLIC_HARIMU_VARKAND_DISPATCH, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET, undefined, 'the Veldwood ballot booklet flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET, 'true', 'the client build still inlines the packed booklet flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET: 'false' }).NEXT_PUBLIC_HARIMU_VELDWOOD_BALLOT_BOOKLET, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS, undefined, 'the Ilmar glass edicts flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS, 'true', 'the client build still inlines the packed glass-edicts flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS: 'false' }).NEXT_PUBLIC_HARIMU_ILMAR_GLASS_EDICTS, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME, undefined, 'the countdown dual-time flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME, 'true', 'the client build still inlines the packed dual-time flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME: 'false' }).NEXT_PUBLIC_HARIMU_COUNTDOWN_DUAL_TIME, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER, undefined, 'the Fulmara share ticker flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER, 'true', 'the client build still inlines the packed share-ticker flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER: 'false' }).NEXT_PUBLIC_HARIMU_FULMARA_SHARE_TICKER, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT, undefined, 'the Hoarvale royal assent flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT, 'true', 'the client build still inlines the packed royal-assent flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT: 'false' }).NEXT_PUBLIC_HARIMU_HOARVALE_ROYAL_ASSENT, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES, undefined, 'the Ilmar prism shares flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES, 'true', 'the client build still inlines the packed prism-shares flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES: 'false' }).NEXT_PUBLIC_HARIMU_ILMAR_PRISM_SHARES, 'false', 'a direct string wins');
  assert.equal(preview.vars.NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS, undefined, 'the Meridian party congress flag is not its own binding');
  assert.equal(expandFlagPacks(preview.vars).NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS, 'true');
  assert.equal(expandFlagPacks(prod.vars).NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS, 'false');
  assert.equal(varsForProcessEnv(preview.vars).NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS, 'true', 'the client build still inlines the packed party-congress flag');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS: 'false' }).NEXT_PUBLIC_HARIMU_MERIDIAN_PARTY_CONGRESS, 'false', 'a direct string wins');
  assert.ok(TEXT_BINDING_CEILING - count(preview.vars, ['HARIMU_QA_TEST_CITIZEN_IDS']) >= 3, 'preview headroom stays at least 3 under 127');
});
