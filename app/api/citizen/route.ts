import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { accountExportEnabled } from '@/lib/account-export'; // #1538
import { briefAssemblyBallotEnabled, briefNotificationsEnabled, readBriefPetitions } from '@/lib/morning-brief-notifications'; // #1681, #1694, #1683
import { korundBriefRationsEnabled } from '@/lib/korund-brief-rations'; // #1713
import { confluencePriceBoard } from '@/lib/confluence-price-band'; // #487
import { isFoundingNation, readFoundingState } from '@/lib/founding-period'; // #612
import { publicSuccession, readSuccession } from '@/lib/aurelle-succession'; // #613
import {accountElectionEnabled,accountElectionDatabase,accountIdFor} from '@/lib/preview-election';
import { wearinessEnabled, wearinessLossesEnabled, type WearinessBindings } from '@/lib/war-weariness'; // #423
import { peaceRevertEnabled } from '@/lib/war-peace-revert'; // #1054
import { publicGovernmentSnapshot } from '@/lib/government-disclosure';
import { withPolicyLedger } from '@/lib/policy-ledger'; // #985
import { withPresidentialTerms } from '@/lib/kindle-term-limit'; // #1612
import { withCyclePhase } from '@/lib/kindle-cycle-phase'; // #1639
import { withAssemblyDeadline } from '@/lib/kindle-assembly-deadline'; // #1662
import { withPresidentialDeadline } from '@/lib/kindle-presidential-deadline'; // #1678
import { withPledgeTracker } from '@/lib/kindle-pledge-tracker'; // #1687
import { withPartyPlankRanking } from '@/lib/kindle-party-plank-ranking'; // #1703
import { withCycleCalendar } from '@/lib/kindle-cycle-calendar'; // #1720
import { hoarvaleAssentEnabled, withHoarvaleBills } from '@/lib/hoarvale-assent'; // #1089
import { validEnrollmentExpectation, citizenshipStatus, enrollmentInitialSql, enrollmentFirstSql, graceAllPoliticalActionsFlag, gracePoliticalActionTaken, runGraceEnrollmentChange } from '@/lib/citizenship';
import { recordEnrollHome, resolveEnrollHomeCity } from '@/lib/city-location'; // #965
import { seaFreightQuantity } from '@/lib/game-season'; // #1034
import { jobTypeOf } from '@/lib/mvp-job-types'; // #1034
import { bindBrasswellPortEnv, bindCorvelIslesEnv, bindDaoWorksEnv, bindDunkarPassEnv, bindDunmorrowEnv, bindMarrowMillsEnv, bindRuelWorksEnv, bindThessalyWellsEnv, bindVakkHarborEnv, cityForNation, CORVEL_ISLES_FLAG, DAO_WORKS_FLAG, DUNKAR_PASS_FLAG, DUNMORROW_FLAG, MARROW_MILLS_FLAG, RUEL_WORKS_FLAG, THESSALY_WELLS_FLAG } from '@/lib/cities'; // #1034, #1241, #1242, #1259, #1261, #1270, #1271, #1275, #1279, #1282
import { readAurelle, validAurelleCommand, executeAurelle } from '@/lib/aurelle';
import { charterMealSeconds } from '@/lib/aurelle-charters'; // #531
import { readCrownMint } from '@/lib/crown-debasement';
import { crownSanctionConfidenceGates } from '@/lib/crown-sanction-confidence'; // #1700
import { readKorund, validKorundCommand, executeKorund } from '@/lib/korund';
import { korundRationStabilityEnabled, korundStabilityRecoveryEnabled } from '@/lib/korund-coupons'; // #967, #983
import { korundStandingEnabled } from '@/lib/korund-standing-rules'; // #994
import { flagOn } from '@/lib/flag-pack.mjs'; // #988
import { AURELLE_BROADSHEETS_FLAG, KINDLE_NEWSPAPERS_FLAG } from '@/lib/kindle-newspapers'; // #1465, #1475
import { evacuationEnabled, readEvacuationNotice } from '@/lib/war-evacuation'; // #1324
import { varkandRecruitTerm } from '@/lib/varkand-recruit-term'; // #1095
import { readNationWork, validNationWorkCommand, executeNationWork } from '@/lib/nation-work'; // #490
import { advanceWorld, readWorldSimulation } from '@/lib/world-simulation';
import { hiddenRadioEnabled, presentWorldForCitizen } from '@/lib/korund-hidden-radio.ts'; // #1598
import { readVerification } from '@/lib/verification';
import { petitionSql, petitionEligibilitySql, readGovernment, latchGovernmentReviews } from '@/lib/government-state';
import { kindleSalesTaxEnabled, playerFillSalesTaxSql } from '@/lib/kindle-sales-tax'; // #844 follow-up
import { executePlayerCommand, validPlayerCommand, readPlayerMarket } from '@/lib/player-market';
import { executeMarketCommand, validMarketCommand, readMarket } from '@/lib/market';
import { applyQuality, validQualityInput, harvestQuestions, qualityWorkOrderId, type QualityInput } from '@/lib/shift-quality';
import { gradeShift, shiftQualitySecret, issueQualityTicket, redeemQualityTicket, shiftAnswerKey } from '@/lib/shift-quality-key';
import { marketFlagOn } from '@/lib/market-visibility';
import { rewards, recoverCapacity, readEconomy, readCapacityProjection, pendingStarterFood, recoveryInterval, settleSql, withholdIncomeTaxSql, settledContributionSql, finishSettledShiftSql } from '@/lib/economy';
import { recordSettledWage } from '@/lib/spark-origin'; // #465
import { recoveryIntervalForHome, spaWcBonusEnabled } from '@/lib/spa-recovery'; // #798
import { shiftRules, readShifts, startShiftSql, debitShiftSql } from '@/lib/work-shifts';
import {readElection,openPreviewElection,electionIdFor} from '@/lib/elections';
import {readCollectivePetitions,recordVerifiedHumanVisit} from '@/lib/collective-petitions';
import { authenticatedUserId } from '@/lib/auth';
import { refreshClerkRiskSignal } from '@/lib/clerk-risk-signals'; // #943
import { readCivicRank } from '@/lib/civic-rank';
import { civicRankFlagOn } from '@/lib/civic-rank-rules';
import { kindleLocalApplies } from '@/lib/kindle-local'; // #1613
import { rankBragEnabled, rankBragLine } from '@/lib/rank-brag'; // #1600
import { readAurelleRank } from '@/lib/aurelle-rank'; // #1359
import { AURELLE_RANKS_FLAG } from '@/lib/aurelle-rank-rules'; // #1359
import { HOUSEHOLD_HONORS_FLAG } from '@/lib/household-honors'; // #1721
import { readHouseholdHonors } from '@/lib/read-household-honors'; // #1721
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { env } from 'cloudflare:workers';
import { armyMapEnabled } from '@/lib/army-map'; // #738 slice 4
import { getDatabase } from '@/lib/db';
import { travelBlock } from '@/lib/travel';
import { availableWith, checkFirstWeekGoal, completeFirstWeekGoal, latchAfterWrite, latchFirstWeekGoals, readFirstWeekProgress } from '@/lib/first-week-server';
import { qaTestCitizenAllowed, qaTestNationSql } from '@/lib/qa-tools';
import { liveNations, nationPlayable, playableNationIds } from '@/lib/nation-openings'; // #485, #489, #872
import { mvpJobTypesEnabled } from '@/lib/mvp-job-types'; // #886 (b)
import { farmingShiftYield, isFarmingShift, seasonAt, seasonFarmingEnabled } from '@/lib/season-yield'; // #1033
import { readShiftDay, shiftCapRefusal, shiftSoftCapEnabled } from '@/lib/shift-soft-cap'; // #1047
import { emissionCapsEnabled } from '@/lib/emission-caps-rules'; // #885
import { activeIncomeTaxPercent } from '@/lib/income-tax';
import { assemblyScope, assemblyTickConfig, assemblyTiming, readAssembly, type AssemblyBindings } from '@/lib/assembly';
import { primaryTickConfig, type PrimaryBindings } from '@/lib/primaries';
import { kindleCycleStartAt, presidentialCycle, presidentialWindow, type CalendarBindings } from '@/lib/election-calendars'; // #918, #936, #969
bindBrasswellPortEnv(env); // #1241: enroll and port freight see the Worker flag. Flag off: the city is absent.
bindCorvelIslesEnv(env); // #1259: enroll and port freight see the Worker flag. Flag off: the city is absent.
bindDunmorrowEnv(env); // #1242: enroll sees the Worker flag. Flag off: the city is absent.
bindVakkHarborEnv(env); // #1261: enroll and port freight see the Worker flag. Flag off: the city is absent.
bindRuelWorksEnv(env); // #1270: enroll sees the Worker flag. Flag off: the city is absent.
bindThessalyWellsEnv(env); // #1271: enroll sees the Worker flag. Flag off: the city is absent.
bindMarrowMillsEnv(env); // #1275: enroll sees the Worker flag. Flag off: the city is absent.
bindDaoWorksEnv(env); // #1279: enroll sees the Worker flag. Flag off: the city is absent.
bindDunkarPassEnv(env); // #1282: enroll sees the Worker flag. Flag off: the city is absent.
const governmentReadOptions = (readOnly = false) => ({ ...(readOnly ? { readOnly: true } : {}), korundPresidium: (env as unknown as { HARIMU_KORUND_PRESIDIUM_ENABLED?: string }).HARIMU_KORUND_PRESIDIUM_ENABLED === 'true', hoarvaleAssent: hoarvaleAssentEnabled(env), varkandDirectorate: flagOn(env, 'HARIMU_VARKAND_DIRECTORATE_ENABLED'), varkandPlebiscite: flagOn(env, 'HARIMU_VARKAND_PLEBISCITE_ENABLED'), hoarvaleMoot: flagOn(env, 'HARIMU_HOARVALE_MOOT_ENABLED'), hoarvaleHonorsListDay: flagOn(env, 'HARIMU_HOARVALE_HONORS_LIST_DAY_ENABLED'), hoarvaleAuroraNight: flagOn(env, 'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED'), hoarvaleMootOpening: flagOn(env, 'HARIMU_HOARVALE_MOOT_OPENING_ENABLED'), hoarvaleElectionNight: flagOn(env, 'HARIMU_HOARVALE_ELECTION_NIGHT_ENABLED'), veldwoodCouncil: flagOn(env, 'HARIMU_VELDWOOD_COUNCIL_ENABLED'), veldwoodVoteDay: flagOn(env, 'HARIMU_VELDWOOD_VOTE_DAY_ENABLED'), veldwoodDividendDay: flagOn(env, 'HARIMU_VELDWOOD_DIVIDEND_DAY_ENABLED'), veldwoodRingMoot: flagOn(env, 'HARIMU_VELDWOOD_RING_MOOT_ENABLED'), fulmaraCouncil: flagOn(env, 'HARIMU_FULMARA_COUNCIL_ENABLED'), fulmaraResolutions: flagOn(env, 'HARIMU_FULMARA_RESOLUTIONS_ENABLED'), fulmaraExchangeBell: flagOn(env, 'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED'), ilmarSanctum: flagOn(env, 'HARIMU_ILMAR_SANCTUM_CALENDAR_ENABLED'), ilmarFeastOfFirstLight: flagOn(env, 'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED'), ilmarGreatPilgrimage: flagOn(env, 'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED'), ilmarAssemblyElectionDay: flagOn(env, 'HARIMU_ILMAR_ASSEMBLY_ELECTION_DAY_ENABLED'), ilmarClearing: flagOn(env, 'HARIMU_ILMAR_CLEARING_ENABLED'), ilmarLongLight: flagOn(env, 'HARIMU_ILMAR_LONG_LIGHT_ENABLED'), ilmarPrismContracts: flagOn(env, 'HARIMU_ILMAR_PRISM_CONTRACTS_ENABLED'), confluenceParty: flagOn(env, 'HARIMU_CONFLUENCE_PARTY_SCHEDULE_ENABLED'), confluenceAssemblyElection: flagOn(env, 'HARIMU_CONFLUENCE_ASSEMBLY_ELECTION_ENABLED'), meridianPartySchedule: flagOn(env, 'HARIMU_MERIDIAN_PARTY_SCHEDULE_ENABLED'), meridianExamDay: flagOn(env, 'HARIMU_MERIDIAN_EXAM_DAY_ENABLED'), meridianTurbineDay: flagOn(env, 'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED'), meridianCongressWeek: flagOn(env, 'HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED'), fulmaraGrandRegatta: flagOn(env, 'HARIMU_FULMARA_GRAND_REGATTA_ENABLED'), fulmaraCharterDay: flagOn(env, 'HARIMU_FULMARA_CHARTER_DAY_ENABLED'), fulmaraFairWindBlessing: flagOn(env, 'HARIMU_FULMARA_FAIR_WIND_BLESSING_ENABLED'), fulmaraDockStrikeRemembrance: flagOn(env, 'HARIMU_FULMARA_DOCK_STRIKE_REMEMBRANCE_ENABLED'), korundPlanCalendar: flagOn(env, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED'), korundChairmanBirthday: flagOn(env, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED'), korundPeoplesCongress: flagOn(env, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED'), aurelleCrownCalendar: flagOn(env, 'HARIMU_AURELLE_CROWN_CALENDAR_ENABLED'), aurelleHearthNight: flagOn(env, 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED'), aurelleCoronationDay: flagOn(env, 'HARIMU_AURELLE_CORONATION_DAY_ENABLED'), aurelleCharterFair: flagOn(env, 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED'), aurelleKiteFestival: flagOn(env, 'HARIMU_AURELLE_KITE_FESTIVAL_ENABLED'), kindleElectionClock: flagOn(env, 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED'), kindleFoundersForgeDay: flagOn(env, 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED'), kindleMarketBell: flagOn(env, 'HARIMU_KINDLE_MARKET_BELL_ENABLED'), varkandMusterDay: flagOn(env, 'HARIMU_VARKAND_MUSTER_DAY_ENABLED'), varkandRotationDay: flagOn(env, 'HARIMU_VARKAND_ROTATION_DAY_ENABLED'), varkandAlert: flagOn(env, 'HARIMU_VARKAND_ALERT_ENABLED'), varkandRedAlertCancels: flagOn(env, 'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED'), varkandLanternWatch: flagOn(env, 'HARIMU_VARKAND_LANTERN_WATCH_ENABLED'), confluenceCanalFestival: flagOn(env, 'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED'), confluenceQuotaDay: flagOn(env, 'HARIMU_CONFLUENCE_QUOTA_DAY_ENABLED'), confluenceCongressLanterns: flagOn(env, 'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED'), kindleCycleStartAt: kindleCycleStartAt(env as unknown as CalendarBindings) }); // #1089 assent in HARIMU_UI_PACK; #1096 Moot, #1085 directorate, #1094 plebiscite, #1098 Veldwood, #1122 Vote Day, #1159 Veldwood Dividend Day, #1244 Veldwood Ring Moot, #1102 Fulmara, #1130 Fulmara resolutions, #1150 Exchange Bell, #1107 Ilmar, #1137 Feast of First Light, #1196 Great Pilgrimage, #1212 Assembly Election day, #1245 Clearing, #1260 Long Light, #1139 Ilmar Prism contracts, #1113 Confluence, #1123 Confluence assembly election, #1114 Meridian, #1133 Exam Day, #1175 Turbine Day, #1189 Congress Week, #1116 Korund plan calendar, #1147 Korund Chairman's Birthday, #1170 Korund People's Congress, #1118 Aurelle crown calendar, #1146 Aurelle Hearth Night, #1191 Aurelle Coronation Day, #1197 Aurelle Charter Fair, #1243 Aurelle Kite Festival, #1117 Kindle election clock, #1136 Hoarvale Honors List Day, #1160 Hoarvale Aurora Night, #1208 Hoarvale Opening of the Moot, #1219 Hoarvale Election Night, #1145 Kindle Founders' Forge Day, #1164 Kindle Market Bell, #1151 Varkand Muster Day, #1207 Varkand Rotation Day, #1220 Varkand red-alert cancels, #1211 Varkand Lantern Watch, #1165 Confluence Canal Festival, #1169 Confluence Quota Day, #1178 Fulmara Grand Regatta, #1179 Fulmara Charter Day, #1184 Fulmara Fair-Wind Blessing, #1183 Confluence Congress Lanterns, #1187 Fulmara Dock Strike remembrance, #1189 Meridian Congress Week in HARIMU_GRAY_PACK
/** #86: the Kindle income tax rate in force (0 while HARIMU_KINDLE_INCOME_TAX_ENABLED is off, the shipped default). */
/** #235: Korund Labor Bureau (job preferences, AI assignment, 30-day reassignment). Ships off. */
const crownMintOn = () => flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED'); // #362
/** #999: Crown balance quoted in TSR at the official rate. Off: no crownRateMilli and no extra mint read. */
const aurelleTsrViewOn = () => flagOn(env, 'HARIMU_AURELLE_TSR_VIEW_ENABLED');
const aurelleRisingOn = () => flagOn(env, 'HARIMU_AURELLE_RISING_ENABLED');
const aurelleCoupOn = () => flagOn(env, 'HARIMU_AURELLE_COUP_ENABLED');
const successionOn = () => flagOn(env, 'HARIMU_AURELLE_SUCCESSION_ENABLED'); // #613
/** #362: the Aurelle plan plus, while HARIMU_CROWN_DEBASEMENT_ENABLED is on, the read-only Royal Mint strip. Flag off: exactly readAurelle.
 *  #999: while HARIMU_AURELLE_TSR_VIEW_ENABLED is on, crownRateMilli is that strip's official rate (baseline parity when the mint flag is off). */
const chartersOn = () => flagOn(env, 'HARIMU_AURELLE_CHARTERS_ENABLED'); // #531
async function readAurelleView(database: Awaited<ReturnType<typeof getDatabase>>, userId: string) {
  // #529: Royal Favor decay is evaluated at the current time only while HARIMU_FAVOR_DECAY_ENABLED is on (off: the flat rule, as before).
  const decayOn = (env as unknown as { HARIMU_FAVOR_DECAY_ENABLED?: string }).HARIMU_FAVOR_DECAY_ENABLED === 'true';
  const mealSeconds = await charterMealSeconds(database, userId, Math.floor(Date.now() / 1000), chartersOn()); // #531: undefined unless HARIMU_AURELLE_CHARTERS_ENABLED and an active charter
  const plan = await readAurelle(database, userId, { ...(decayOn ? { favorDecayAt: Math.floor(Date.now() / 1000) } : {}), ...(mealSeconds === undefined ? {} : { mealSeconds }) });
  const mintOn = crownMintOn(), tsrOn = aurelleTsrViewOn();
  if (!plan.available || (!mintOn && !tsrOn)) return plan;
  const mint = await readCrownMint(database, Math.floor(Date.now() / 1000), { warLoss: mintOn && flagOn(env, 'HARIMU_CROWN_CONFIDENCE_WAR_LOSS_ENABLED') && flagOn(env, 'HARIMU_WAR_ENDINGS_ENABLED'), sanctions: mintOn ? crownSanctionConfidenceGates(env) : undefined }); // #1700
  return { ...plan, ...(mintOn ? { mint } : {}), ...(tsrOn ? { crownRateMilli: mint.officialRate.tesseraMilliPerCrown } : {}) };
}
/** #490: the generic nation wage plan, only while HARIMU_NATION_WORK_ENABLED is on and the citizen's nation has a wage ledger and is playable for the account. Otherwise no key at all. */
async function nationWorkPlanPart(database: Awaited<ReturnType<typeof getDatabase>>, userId: string) {
  const options = nationWorkOptions();
  if (!options.enabled) return {};
  const plan = await readNationWork(database, userId, options);
  return plan ? { nationWorkPlan: plan } : {};
}
const laborBureauOn = () => flagOn(env, 'HARIMU_LABOR_BUREAU_ENABLED');
// #43: the Korund gray market ships off (HARIMU_GRAY_MARKET_ENABLED).
const grayMarketOn = () => flagOn(env, 'HARIMU_GRAY_MARKET_ENABLED');
// #968: a #776 ration cut adds one shortage line on the rumored street rate (HARIMU_GRAY_RATION_RISE_ENABLED). Off: no line. Read model only.
const grayRationRiseOn = () => flagOn(env, 'HARIMU_GRAY_RATION_RISE_ENABLED');
// #490: the generic per-nation wage ledger and work commands ship off (HARIMU_NATION_WORK_ENABLED).
const nationWorkOptions = () => ({ enabled: (env as unknown as { HARIMU_NATION_WORK_ENABLED?: string }).HARIMU_NATION_WORK_ENABLED === 'true', bindings: env as never, shiftSoftCap: shiftSoftCapEnabled(env) });
// #736: per-citizen daily gray-market volume cap (HARIMU_GRAY_DAILY_CAP_ENABLED); off = today's behaviour.
const grayDailyCapOn = () => flagOn(env, 'HARIMU_GRAY_DAILY_CAP_ENABLED');
// #749: completed gray-market trades add private Suspicion (HARIMU_GRAY_SUSPICION_ENABLED); off = no read, view unchanged.
const graySuspicionOn = () => flagOn(env, 'HARIMU_GRAY_SUSPICION_ENABLED');
// #737: Plan medals for weekly quota over-fulfilment (HARIMU_KORUND_MEDALS_ENABLED); off = no medal read, panel unchanged.
const korundMedalsOn = () => flagOn(env, 'HARIMU_KORUND_MEDALS_ENABLED');
// #994: displayed Standing from the #737 medal total (HARIMU_KORUND_STANDING_ENABLED). Also needs the medals flag. Off: no planStanding. citizens.standing is not written.
const korundStandingOn = () => korundStandingEnabled(env);
// #759: weekly quota shortfall inspection notice and zero-bonus ledger line (HARIMU_KORUND_SHORTFALL_ENABLED); off = no shortfall read, panel unchanged.
const korundShortfallOn = () => flagOn(env, 'HARIMU_KORUND_SHORTFALL_ENABLED');
// #758: rumored LN street rate in the Korund wallet (HARIMU_WALLET_STREET_RATE_ENABLED); off = no read, wallet unchanged.
const walletStreetRateOn = () => flagOn(env, 'HARIMU_WALLET_STREET_RATE_ENABLED');
// #1000: LN balance quoted in TSR at the Bureau rate. Read only. Off: no bureauTsr key, wallet line unchanged.
const korundTsrViewOn = () => flagOn(env, 'HARIMU_KORUND_TSR_VIEW_ENABLED');
// #776: a closed-week plan shortfall withdraws ration coupons from this week's book (HARIMU_KORUND_RATION_CUT_ENABLED); off = coupons unchanged.
const korundRationCutOn = () => flagOn(env, 'HARIMU_KORUND_RATION_CUT_ENABLED');
// #967: a #776 ration cut also lowers Korund Stability. Needs the cut flag too; off leaves the score and the notice unchanged.
const korundRationStabilityOn = () => korundRationStabilityEnabled(env as unknown as { HARIMU_KORUND_RATION_CUT_ENABLED?: string; HARIMU_KORUND_RATION_STABILITY_ENABLED?: string });
// #983: one Stability step back up the met week after that cut. Needs the #967 flags too; off leaves the score, the notice and the read unchanged.
const korundStabilityRecoveryOn = () => korundStabilityRecoveryEnabled(env as unknown as { HARIMU_KORUND_RATION_CUT_ENABLED?: string; HARIMU_KORUND_RATION_STABILITY_ENABLED?: string; HARIMU_KORUND_STABILITY_RECOVERY_ENABLED?: string });
// #797: gray-market checkpoint seizure of cash bundles, destroyed as a sink (HARIMU_GRAY_SEIZURE_ENABLED); off = no roll, no write, no read.
const graySeizureOn = () => flagOn(env, 'HARIMU_GRAY_SEIZURE_ENABLED');
const korundOptions = () => ({ mvpJobTypes: mvpJobTypesEnabled(env as never), emissionCaps: emissionCapsEnabled(env as never), laborBureau: laborBureauOn(), grayMarket: grayMarketOn(), grayDailyCap: grayDailyCapOn(), graySuspicion: graySuspicionOn(), graySeizure: graySeizureOn(), medals: korundMedalsOn(), shortfall: korundShortfallOn(), streetRate: walletStreetRateOn(), rationCut: korundRationCutOn(), rationStability: korundRationStabilityOn(), rationRecovery: korundStabilityRecoveryOn(), seasonFarming: seasonFarmingEnabled(env), shiftSoftCap: shiftSoftCapEnabled(env), hiddenRadio: hiddenRadioEnabled(env) });
const incomeTaxPercentNow = () => activeIncomeTaxPercent((env as unknown as { HARIMU_KINDLE_INCOME_TAX_ENABLED?: string }).HARIMU_KINDLE_INCOME_TAX_ENABLED);
const enrollHomeOn = () => (env as unknown as { HARIMU_ENROLL_HOME_CITY_ENABLED?: string }).HARIMU_ENROLL_HOME_CITY_ENABLED === 'true'; // #965
const korundReadOptions = () => ({ ...korundOptions(), grayRationRise: grayRationRiseOn(), standing: korundStandingOn(), bureauTsr: korundTsrViewOn(), chairmanBirthday: flagOn(env, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED'), productionDrive: flagOn(env, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED'), planDay: flagOn(env, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED'), peoplesCongress: flagOn(env, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED') }); // #968: reads only. Trades stay on korundOptions(), so the cap is unchanged. #994 standing and #1000 Bureau quote are read-only too. #1608 and #1616 ride the #1116 calendar flag. #1623 rides the #1170 Congress flag.

export const dynamic = 'force-dynamic';
const locationBoundActions = new Set(['commit-work', 'market-trade', 'household-meal', 'create-listing', 'buy-listing', 'korund-start-work', 'korund-join-ration-queue', 'korund-redeem-coupon', 'korund-redeem-ration', 'aurelle-start-work', 'cancel-listing', 'aurelle-buy-food', 'aurelle-household-meal', 'korund-household-meal']);
const privateJson = (data: unknown, init?: ResponseInit) => Response.json(data, { ...init, headers: { ...init?.headers, 'Cache-Control': 'private, no-store' } });

const allowedHorizons = new Set(['today', 'week', 'season']);
const activeDecisionId = 'eastern-waterworks-day-42';
const baseWaterSecurity = 71;
const baseWardStability = 86;
const allowedInfrastructureIds = new Set([
  'council', 'cooperative', 'market', 'clinic', 'school', 'waterworks', 'depot',
]);
const allowedHouseholdMemberIds = new Set(['citizen', 'partner', 'apprentice', 'child']);

type CitizenProfileRow = {
  clerk_user_id: string;
  nation_id: string | null;
  nation_changes: number;
  display_name: string | null;
  capacity: number;
  influence: number;
  standing: string;
  created_at: string;
};

type CitizenDecisionRow = {
  decision_id: string;
  task_id: string;
  infrastructure_id: string;
  household_member_id: string;
  capacity_delta: number;
  influence_delta: number;
  water_delta: number;
  stability_delta: number;
  outcome: string;
  committed_at: string;
};

function boundedPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}

const serializeCitizenship = citizenshipStatus;

function serializeDecision(decision: CitizenDecisionRow | null) {
  return decision ? {
    counted: false,
    decisionId: decision.decision_id,
    optionId: decision.task_id,
    infrastructureId: decision.infrastructure_id,
    householdMemberId: decision.household_member_id,
    effects: {
      capacity: decision.capacity_delta,
      influence: decision.influence_delta,
      water: decision.water_delta,
      stability: decision.stability_delta,
    },
    outcome: decision.outcome,
    committedAt: decision.committed_at,
  } : null;
}

function serializeProfile(
  profile: CitizenProfileRow,
  decision: CitizenDecisionRow | null,
  politicalActionTaken: boolean,
) {
  return {
    nationId: profile.nation_id,
    displayName: profile.display_name,
    capacity: profile.capacity,
    influence: profile.influence,
    standing: profile.standing,
    waterSecurity: boundedPercent(baseWaterSecurity + (decision?.water_delta ?? 0)),
    wardStability: boundedPercent(baseWardStability + (decision?.stability_delta ?? 0)),
    citizenship: serializeCitizenship(profile, politicalActionTaken),
  };
}

async function shiftDayFields(database: Awaited<ReturnType<typeof getDatabase>>, userId: string, nowSeconds: number) {
  const shiftDay = await readShiftDay(database, env, userId, nowSeconds);
  return shiftDay ? { shiftDay } : {};
}

export async function GET(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, { status: 401 });

  // #205: GET is read-only. World ticks, capacity recovery, the starter food grant, the preview election and the
  // verified-human visit are written by the write paths (POST); here they are projected so players see the same values.
  const database = await getDatabase();
  const readNow = Math.floor(Date.now() / 1000);
  const interval = recoveryInterval((env as unknown as { HARIMU_CAPACITY_RECOVERY_SECONDS?: string }).HARIMU_CAPACITY_RECOVERY_SECONDS);
  const wcInterval = await recoveryIntervalForHome(database, userId, interval, spaWcBonusEnabled(env)); // #798: meals keep `interval`
  const foundingOn = (env as unknown as { HARIMU_FOUNDING_PERIOD_ENABLED?: string }).HARIMU_FOUNDING_PERIOD_ENABLED === 'true';
  const accountLevel=accountElectionEnabled(env as unknown as {NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW?:string;HARIMU_ACCOUNT_ELECTION_POC_ENABLED?:string});
  const electionDatabase=accountLevel?accountElectionDatabase(database):database;
  // #596: every read below is read-only and independent of the others, so they run together: one wave of round trips instead of about twenty in a row (each is a network hop on preview).
  // Only the reads that need the profile or the verification (election, collective petitions, first week, government) wait for them, in the second wave.
  const [simulation, capacity, starterFood, [profile, plan, itemResult, decision, politicalActionTaken], verification, market, aurellePlan, korundPlan, nationWork, economy, playerMarket, shifts, founding, succession] = await Promise.all([
    readWorldSimulation(database, readNow, { atlasEnv: env, reserve: (env as unknown as { HARIMU_SPARK_SUPPLY_ENABLED?: string }).HARIMU_SPARK_SUPPLY_ENABLED === 'true', reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED'), war: (env as unknown as { HARIMU_WAR_ENABLED?: string }).HARIMU_WAR_ENABLED === 'true', warAssembly: (env as unknown as { HARIMU_WAR_ASSEMBLY_ENABLED?: string }).HARIMU_WAR_ASSEMBLY_ENABLED === 'true', warEndings: (env as unknown as { HARIMU_WAR_ENDINGS_ENABLED?: string }).HARIMU_WAR_ENDINGS_ENABLED === 'true', warWeariness: wearinessEnabled(env as unknown as WearinessBindings), warWearinessLosses: wearinessLossesEnabled(env as unknown as WearinessBindings), diplomacy: (env as unknown as { HARIMU_DIPLOMACY_ENABLED?: string }).HARIMU_DIPLOMACY_ENABLED === 'true', napReputationGate: flagOn(env, 'HARIMU_NAP_REPUTATION_GATE_ENABLED'), embargo: (env as unknown as { HARIMU_EMBARGO_ENABLED?: string }).HARIMU_EMBARGO_ENABLED === 'true' }),
    readCapacityProjection(database, userId, readNow, wcInterval),
    pendingStarterFood(database, userId),
    Promise.all([
    database.prepare(`SELECT clerk_user_id, nation_id, nation_changes, display_name, capacity,
      influence, standing, created_at
      FROM citizens WHERE clerk_user_id = ?`).bind(userId).first<CitizenProfileRow>(),
    database.prepare(`SELECT horizon, private_note, saved_at
      FROM citizen_plans WHERE clerk_user_id = ?`).bind(userId).first<{
      horizon: string;
      private_note: string;
      saved_at: string;
    }>(),
    database.prepare(`SELECT task_id FROM citizen_plan_items
      WHERE clerk_user_id = ? AND completed = 1`).bind(userId).all<{ task_id: string }>(),
    database.prepare(`SELECT decision_id, task_id, infrastructure_id, household_member_id,
      capacity_delta, influence_delta, water_delta, stability_delta, outcome, committed_at
      FROM citizen_decisions WHERE clerk_user_id = ? AND decision_id = ?`)
      .bind(userId, activeDecisionId)
      .first<CitizenDecisionRow>(),
    gracePoliticalActionTaken(database, userId, flagOn(env, graceAllPoliticalActionsFlag)), // #1339
  ]),
    readVerification(userId),
    readMarket(database, userId, interval),
    readAurelleView(database,userId),
    readKorund(database,userId,Math.floor(Date.now()/1000),korundReadOptions()),
    nationWorkPlanPart(database,userId),
    readEconomy(database, userId, wcInterval, { readOnly: true, now: readNow, incomeTaxPercent: incomeTaxPercentNow() }),
    readPlayerMarket(database, userId, env),
    readShifts(database, userId),
    foundingOn ? readFoundingState(database, readNow) : null, // #612: read-only, flag off: not read
    successionOn() ? readSuccession(database) : null, // #613: read-only, flag off: not read
  ]);
  const civicNow=Math.floor(Date.now()/1000);
  // #969: one additive field, and only while the top-bar countdown flag is on. Unset cycle start stays omitted (calendars held, no invented date).
  const cycleStartAt = (env as unknown as { NEXT_PUBLIC_HARIMU_TOPBAR_COUNTDOWN?: string }).NEXT_PUBLIC_HARIMU_TOPBAR_COUNTDOWN === 'true' ? kindleCycleStartAt(env as unknown as CalendarBindings) : null;
  const civicRankOn = civicRankFlagOn(env); // #741
  const aurelleRanksOn = flagOn(env, AURELLE_RANKS_FLAG); // #1359
  const assemblyBriefOn = briefAssemblyBallotEnabled(env) && profile?.nation_id === 'kindle'; // #1683: Kindle only, and only while the flag is on. Off, or any other nation: this read does not run.
  const [election, collectivePetitions, firstWeek, governmentRead, civicRank, aurelleRank, householdHonors, assemblyRead] = await Promise.all([
    profile?.nation_id==='kindle'?readElection(electionDatabase,userId,civicNow,accountLevel||undefined,accountLevel||verification.countedActionsEligible,true,undefined,false,presidentialWindow(env as unknown as CalendarBindings,civicNow),electionIdFor(presidentialCycle(env as unknown as CalendarBindings,civicNow))):null,
    profile?.nation_id==='kindle'?readCollectivePetitions(database,userId,civicNow,verification.countedActionsEligible):null,
    profile ? readFirstWeekProgress(database,userId) : null,
    profile?.nation_id ? readGovernment(database, profile.nation_id, Math.floor(Date.now()/1000), userId, governmentReadOptions(true)) : null,
    civicRankOn && profile?.nation_id === 'kindle' ? readCivicRank(database, userId, profile.nation_id) : null, // #741: one aggregate, in the second wave (no extra serial round trip)
    aurelleRanksOn && profile?.nation_id === 'aurelle' ? readAurelleRank(database, userId, profile.nation_id) : null, // #1359: one aggregate, flag off: not read
    flagOn(env, HOUSEHOLD_HONORS_FLAG) && profile?.nation_id ? readHouseholdHonors(database, userId, profile.nation_id, env, readNow) : null, // #1721: flag off: not called, no extra read
    assemblyBriefOn ? readAssembly(database, userId, civicNow, assemblyScope(env as unknown as AssemblyBindings), assemblyTiming(env as unknown as AssemblyBindings)) : null, // #1683: the Assembly panel's read-only read. No write. Flag off: not called.
  ]);
  if (profile && capacity) profile.capacity = capacity.capacity;
  if (starterFood && market.householdRecord) market.householdRecord = { ...market.householdRecord, starterFoodGranted: starterFood };
  // #872 (ARC ruling): nations this account may play here beyond the live three (nationPlayable, never a flag alone). Absent when none: production and the public unchanged.
  const playable = playableNationIds(env as never, userId), flagPlayable = playable.some(id => !(liveNations as readonly string[]).includes(id));
  const shiftDay = await shiftDayFields(database, userId, readNow);
  // #1095: flag off, or any nation but Varkand, adds no key. created_at is already on the profile row.
  const nationalService = profile && flagOn(env, 'HARIMU_VARKAND_NATIONAL_SERVICE_ENABLED') ? varkandRecruitTerm(profile, Date.now()) : null;
  const evacuation = profile && evacuationEnabled(env) ? await readEvacuationNotice(database, userId) : null; // #1324: absent unless both flags are on and this citizen was moved
  return privateJson({ ...(flagPlayable ? { openNations: playable } : {}), ...(cycleStartAt != null ? { cycleStartAt } : {}), ...shiftDay,
    aurellePlan,
    election:profile?.nation_id==='kindle'?{...election,...(accountLevel?{id:accountIdFor(election!.id)}:{})}:null,
    collectivePetitions,
    ...(briefNotificationsEnabled(env) && profile?.nation_id === 'kindle' ? { briefPetitions: await readBriefPetitions(database, userId, civicNow) } : {}), // #1694: read-only, Kindle only, flag on only: one query for the newest 3 unsigned collecting petitions
    ...(assemblyRead ? { assembly: { id: assemblyRead.id, status: assemblyRead.status, privacyReady: assemblyRead.privacyReady, voted: assemblyRead.voted } } : {}), // #1683: omitted when the flag is off or the citizen is not Kindle
    korundPlan,
    ...nationWork,
    ...(() => { const board = confluencePriceBoard(profile?.nation_id, userId, env as never); return board ? { confluencePriceBoard: board } : {}; })(), // #487: pure, no query
    firstWeek,
    ...(civicRank ? { civicRank } : {}), // #741: Kindle only, flag on only
    ...(profile && kindleLocalApplies(env, profile.nation_id, profile.created_at, civicNow) ? { kindleLocal: true } : {}), // #1613: Kindle only, flag on only, 120 real days since created_at; no extra read
    ...(civicRank && rankBragEnabled(env) && rankBragLine(civicRank.rank) ? { rankBrag: rankBragLine(civicRank.rank) } : {}), // #1600: the exact line the share button would post; absent unless all three flags are on and the rank is above Resident
    ...(aurelleRank ? { aurelleRank } : {}), // #1359: Aurelle only, flag on only
    ...(householdHonors?.length ? { householdHonors } : {}), // #1721: omitted while off or empty, so the JSON stays today's
    flags: { ...(accountExportEnabled(env) ? { accountExport: true } : {}), /* #1538: only when on, so flag-off JSON is unchanged */ ...(briefNotificationsEnabled(env) && profile?.nation_id === 'kindle' ? { briefNotifications: true } : {}), /* #1681: only when on, for Kindle */ ...(assemblyBriefOn ? { briefAssemblyBallot: true } : {}), /* #1683: only when on, for Kindle */ ...(korundBriefRationsEnabled(env) && profile?.nation_id === 'korund' ? { korundBriefRations: true } : {}), /* #1713: only when on, for Korund */ market: marketFlagOn((env as unknown as { HARIMU_ORDER_BOOK_ENABLED?: string }).HARIMU_ORDER_BOOK_ENABLED), diplomaticHall: (env as unknown as { HARIMU_DIPLOMATIC_HALL_ENABLED?: string }).HARIMU_DIPLOMATIC_HALL_ENABLED === 'true', mapOverlays: (env as unknown as { HARIMU_MAP_OVERLAYS_ENABLED?: string }).HARIMU_MAP_OVERLAYS_ENABLED === 'true', ...(armyMapEnabled(env) ? { armyMap: true } : {}), /* #738 slice 4: only when on, like civicRank */ ...(civicRankOn ? { civicRank: true } : {}), ...((env as unknown as { HARIMU_KINDLE_BUDGET_VIEW_ENABLED?: string }).HARIMU_KINDLE_BUDGET_VIEW_ENABLED === 'true' ? { kindleBudget: true } : {}), ...(flagOn(env, KINDLE_NEWSPAPERS_FLAG) ? { kindleNewspapers: true } : {}), ...(flagOn(env, AURELLE_BROADSHEETS_FLAG) ? { aurelleBroadsheets: true } : {}), ...(flagOn(env, AURELLE_RANKS_FLAG) ? { aurelleRanks: true } : {}), ...(enrollHomeOn() ? { enrollHomeCity: true } : {}), ...(flagOn(env, 'HARIMU_KINDLE_BRASSWELL_PORT_ENABLED') ? { brasswellPort: true } : {}), ...(flagOn(env, DUNMORROW_FLAG) ? { dunmorrow: true } : {}), ...(flagOn(env, CORVEL_ISLES_FLAG) ? { corvelIsles: true } : {}), ...(flagOn(env, 'HARIMU_HOARVALE_VAKK_HARBOR_ENABLED') ? { vakkHarbor: true } : {}), ...(flagOn(env, RUEL_WORKS_FLAG) ? { ruelWorks: true } : {}), ...(flagOn(env, THESSALY_WELLS_FLAG) ? { thessalyWells: true } : {}), ...(flagOn(env, MARROW_MILLS_FLAG) ? { marrowMills: true } : {}), ...(flagOn(env, DAO_WORKS_FLAG) ? { daoWorks: true } : {}), ...(flagOn(env, DUNKAR_PASS_FLAG) ? { dunkarPass: true } : {}) }, // #965: absent while off; #1241, #1242, #1259, #1261, #1270, #1271, #1275, #1279: absent while off; #1282: absent while off // #811: flag off adds nothing // #82: the Overlays group renders only while this is true; // #599: the hall tab shows only while this is true; // #344: the UI hides Market entry points while this is false
    simulation: await presentWorldForCitizen(env, database, userId, profile?.nation_id, simulation, readNow), // #1434, #1598
    verification,
    economy,
    market,
    playerMarket,
    government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(withAssemblyDeadline(withCyclePhase(await withPresidentialTerms(database, await withHoarvaleBills(database, await withPolicyLedger(database, governmentRead ? { ...publicGovernmentSnapshot(governmentRead)!, ...(founding && isFoundingNation(profile?.nation_id) ? { founding } : {}), ...(succession && profile?.nation_id === 'aurelle' ? (({ succession: s, crown }) => ({ succession: s, ...(crown ? { crown } : {}) }))(publicSuccession(succession)) : {}) } : null, env), env, civicNow, profile?.nation_id), env), env, civicNow), env, civicNow), env, civicNow), env), env), env, civicNow), // #612 founding/succession; #985 ledger; #1089 bills; #1612 term count; #1639 cycle phase; #1662 assembly deadline; #1678 presidential deadline; #1687 platform pledges; #1720 cycle calendar
    shifts,
    ...(nationalService ? { nationalService } : {}),
    ...(evacuation ? { evacuation: { lines: evacuation } } : {}), // #1324
    profile: profile
      ? serializeProfile(profile, decision ?? null, politicalActionTaken)
      : null,
    plan: plan ? {
      horizon: plan.horizon,
      note: plan.private_note,
      savedAt: plan.saved_at,
      completedIds: itemResult.results.map((item) => item.task_id),
    } : null,
    decision: serializeDecision(decision ?? null),
  });
}

// #194: first-week ledger goals latch on the write paths, not on GET. A trade also latches the seller.
export async function POST(request: Request) {
  const response = await handlePost(request);
  if (!response.ok) return response;
  const userId = await authenticatedUserId(request);
  if (!userId) return response;
  const database = await getDatabase();
  const nowSec = Math.floor(Date.now() / 1000);
  // #205: side effects GET used to perform now happen on the write path (after enrolment too).
  try { await recordCivicPresence(database, userId, nowSec); } catch (error) { console.warn('civic presence latch failed', error instanceof Error ? error.name : 'unknown'); /* best effort; never fails the write */ }
  const sellers = (await database.prepare('SELECT DISTINCT seller_id FROM player_fills WHERE buyer_id=? AND filled_at>=?').bind(userId, nowSec - 300).all<{ seller_id: string }>().catch(() => ({ results: [] as { seller_id: string }[] }))).results ?? [];
  return latchAfterWrite(database, response, [userId, ...sellers.map(r => r.seller_id)], nowSec, availableWith(civicRankFlagOn(env)));
}

/** #205: the preview-election opening, verified-human visit and starter grant/capacity clock that GET used to write. */
async function recordCivicPresence(database: Awaited<ReturnType<typeof getDatabase>>, userId: string, now: number) {
  const interval = recoveryInterval((env as unknown as { HARIMU_CAPACITY_RECOVERY_SECONDS?: string }).HARIMU_CAPACITY_RECOVERY_SECONDS);
  await recoverCapacity(database, userId, new Date(now * 1000).toISOString(), await recoveryIntervalForHome(database, userId, interval, spaWcBonusEnabled(env)));
  const citizen = await database.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>();
  // The completed-day petition review latch that GET used to write (QA1 on #217); the world tick also latches it.
  if (citizen?.nation_id) await latchGovernmentReviews(database, citizen.nation_id, now);
  if (citizen?.nation_id !== 'kindle') return;
  const accountLevel = accountElectionEnabled(env as unknown as { NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW?: string; HARIMU_ACCOUNT_ELECTION_POC_ENABLED?: string });
  if (accountLevel) await openPreviewElection(accountElectionDatabase(database), userId, now, true, undefined, presidentialWindow(env as unknown as CalendarBindings, now)?.opensAt ?? null, electionIdFor(presidentialCycle(env as unknown as CalendarBindings, now))); // #918, #936: held unless the calendar window is open
  if ((await readVerification(userId)).countedActionsEligible) { await recordVerifiedHumanVisit(database, userId, now, { aurelleRising: aurelleRisingOn() }); await openPreviewElection(database, userId, now, undefined, undefined, presidentialWindow(env as unknown as CalendarBindings, now)?.opensAt ?? null, electionIdFor(presidentialCycle(env as unknown as CalendarBindings, now))); } // #936: Tier-1 is calendar-gated too
}

async function handlePost(request: Request) {
  if (!isSameOriginCommand(request)) return privateJson({ error: 'Same-origin request required.' }, { status: 403 });
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, { status: 401 });

  const database = await getDatabase();
  // #943: mirror Clerk email signals for this citizen when both risk scoring and clerk-signal flags are on (read-only Clerk getUser; existing secret only).
  if ((env as unknown as { HARIMU_RISK_SCORING_ENABLED?: string }).HARIMU_RISK_SCORING_ENABLED === 'true'
    && (env as unknown as { HARIMU_CLERK_RISK_SIGNALS_ENABLED?: string }).HARIMU_CLERK_RISK_SIGNALS_ENABLED === 'true') {
    await refreshClerkRiskSignal(database, userId, env as unknown as { HARIMU_CLERK_RISK_SIGNALS_ENABLED?: string; CLERK_SECRET_KEY?: string; NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?: string }, Math.floor(Date.now() / 1000)).catch(() => null);
  }
  const simulation = await advanceWorld(database, undefined, { atlasEnv: env, ...((env as unknown as { HARIMU_VOTE_BUYING_WATCH_ENABLED?: string }).HARIMU_VOTE_BUYING_WATCH_ENABLED === 'true' ? { voteBuyingWatch: true } : {}), ...((env as unknown as { HARIMU_RISK_SCORING_ENABLED?: string }).HARIMU_RISK_SCORING_ENABLED === 'true' ? { riskScoring: true } : {}), dormancy: (env as unknown as { HARIMU_DORMANCY_ENABLED?: string }).HARIMU_DORMANCY_ENABLED === 'true', reserve: (env as unknown as { HARIMU_SPARK_SUPPLY_ENABLED?: string }).HARIMU_SPARK_SUPPLY_ENABLED === 'true', reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED'), npcSupply: (env as unknown as { HARIMU_ORDER_BOOK_ENABLED?: string }).HARIMU_ORDER_BOOK_ENABLED === 'true', aurelleRising: aurelleRisingOn(), aurelleVoidPledges: (env as unknown as { HARIMU_AURELLE_VOID_PLEDGES?: string }).HARIMU_AURELLE_VOID_PLEDGES, aurelleCoup: aurelleCoupOn(), favorDecay: (env as unknown as { HARIMU_FAVOR_DECAY_ENABLED?: string }).HARIMU_FAVOR_DECAY_ENABLED === 'true', kindleAssembly: assemblyTickConfig(env as unknown as AssemblyBindings), primaries: primaryTickConfig(env as unknown as PrimaryBindings), korundPresidium: (env as unknown as { HARIMU_KORUND_PRESIDIUM_ENABLED?: string }).HARIMU_KORUND_PRESIDIUM_ENABLED === 'true', faithFestivals: (env as unknown as { HARIMU_FAITH_ENABLED?: string }).HARIMU_FAITH_ENABLED === 'true', war: (env as unknown as { HARIMU_WAR_ENABLED?: string }).HARIMU_WAR_ENABLED === 'true', warLimits: (env as unknown as { HARIMU_WAR_DECLARATION_LIMITS_ENABLED?: string }).HARIMU_WAR_DECLARATION_LIMITS_ENABLED === 'true', warAssembly: (env as unknown as { HARIMU_WAR_ASSEMBLY_ENABLED?: string }).HARIMU_WAR_ASSEMBLY_ENABLED === 'true', warEndings: (env as unknown as { HARIMU_WAR_ENDINGS_ENABLED?: string }).HARIMU_WAR_ENDINGS_ENABLED === 'true', peaceRevert: peaceRevertEnabled(env), warWeariness: wearinessEnabled(env as unknown as WearinessBindings), warWearinessLosses: wearinessLossesEnabled(env as unknown as WearinessBindings), diplomacy: (env as unknown as { HARIMU_DIPLOMACY_ENABLED?: string }).HARIMU_DIPLOMACY_ENABLED === 'true', napReputationGate: flagOn(env, 'HARIMU_NAP_REPUTATION_GATE_ENABLED'), embargo: (env as unknown as { HARIMU_EMBARGO_ENABLED?: string }).HARIMU_EMBARGO_ENABLED === 'true', targetedSanctions: (env as unknown as { HARIMU_TARGETED_SANCTIONS_ENABLED?: string }).HARIMU_TARGETED_SANCTIONS_ENABLED === 'true', foundingPeriod: (env as unknown as { HARIMU_FOUNDING_PERIOD_ENABLED?: string }).HARIMU_FOUNDING_PERIOD_ENABLED === 'true' , religiousHarmony: (env as unknown as { HARIMU_RELIGIOUS_HARMONY_ENABLED?: string }).HARIMU_RELIGIOUS_HARMONY_ENABLED === 'true' }); // #842 harmony after dormancy (dormancy-739 pin)
  const interval = recoveryInterval((env as unknown as { HARIMU_CAPACITY_RECOVERY_SECONDS?: string }).HARIMU_CAPACITY_RECOVERY_SECONDS);
  const wcInterval = await recoveryIntervalForHome(database, userId, interval, spaWcBonusEnabled(env)); // #798
  await recoverCapacity(database, userId, new Date().toISOString(), wcInterval);
  let body: Record<string, unknown>;
  try {
    body = await readCommandObject(request);
  } catch {
    return privateJson({ error: 'Expected valid JSON.' }, { status: 400 });
  }
  if (body.action === 'first-week-complete' || body.action === 'government-petition' || body.action === 'create-listing' || body.action === 'buy-listing' || body.action === 'cancel-listing' || body.action === 'market-trade' || body.action === 'household-meal' || body.action === 'nation-start-work' || body.action === 'nation-claim-work' || (typeof body.action === 'string' && (body.action.startsWith('aurelle-') || body.action.startsWith('korund-')))) { const idem = applyIdempotencyKey(request, body); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: Idempotency-Key fills an absent requestId, GRAY 133
  const now = new Date().toISOString();
  // #123: while travelling, location-bound actions wait for arrival (only when HARIMU_TRAVEL_ENABLED=true).
  // #490: nation-start-work is location-bound only while its flag is on, so flag off stays a plain 404 below.
  if (typeof body.action === 'string' && (locationBoundActions.has(body.action) || (body.action === 'nation-start-work' && nationWorkOptions().enabled))) {
    const blocked = await travelBlock(database, userId, Math.floor(Date.parse(now) / 1000), (env as unknown as { HARIMU_TRAVEL_ENABLED?: string }).HARIMU_TRAVEL_ENABLED === 'true');
    if (blocked) return privateJson({ error: blocked, reason: 'traveling' }, { status: 409 });
  }

  // #135: record a first-week goal (view-backed or client-detected). Idempotent; guidance only.
  if (body.action === 'first-week-complete') {
    if (typeof body.requestId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(body.requestId)) return privateJson({ error: 'Use a valid request identifier.' }, { status: 400 });
    const citizen = await database.prepare('SELECT nation_id, created_at FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null; created_at: string }>();
    const nowSec = Math.floor(Date.parse(now) / 1000);
    const check = checkFirstWeekGoal(citizen?.nation_id ?? null, citizen?.created_at ?? '', body.goalId, nowSec, availableWith(civicRankFlagOn(env)));
    if (!check.ok) return privateJson({ error: check.error }, { status: check.status });
    await completeFirstWeekGoal(database, userId, body.goalId as string, nowSec);
    await latchFirstWeekGoals(database, userId, nowSec, availableWith(civicRankFlagOn(env)));
    return privateJson({ ok: true, firstWeek: await readFirstWeekProgress(database, userId) });
  }
  if (typeof body.action === 'string' && body.action.startsWith('aurelle-')) {
    if (!validAurelleCommand(body)) return privateJson({error:'Use a valid request identifier, shift identifier and food quantity of 1 or 2.'},{status:400});
    const seconds=Math.floor(Date.parse(now)/1000);
    const result=await executeAurelle(database,userId,body,seconds,await charterMealSeconds(database,userId,seconds,chartersOn()),{mvpJobTypes:mvpJobTypesEnabled(env as never),emissionCaps:emissionCapsEnabled(env as never),seasonFarming:seasonFarmingEnabled(env),shiftSoftCap:shiftSoftCapEnabled(env)}); // #531, #886 (c), #885, #1033, #1047
    const citizen=await database.prepare('SELECT capacity FROM citizens WHERE clerk_user_id=?').bind(userId).first<{capacity:number}>();
    return privateJson({...result,ok:result.status===200,...await shiftDayFields(database,userId,seconds),aurellePlan:await readAurelleView(database,userId),korundPlan:await readKorund(database,userId,seconds,korundReadOptions()),shifts:await readShifts(database,userId),capacity:citizen?.capacity??0},{status:result.status});
  }

  if (body.action === 'nation-start-work' || body.action === 'nation-claim-work') {
    // #490: flag off (the shipped default) is 404 before anything else, validation included.
    const options = nationWorkOptions();
    if (!options.enabled) return privateJson({ error: 'Not found.', reason: 'disabled' }, { status: 404 });
    if (!validNationWorkCommand(body)) return privateJson({ error: 'Use a valid request or shift identifier and a job id.' }, { status: 400 });
    const seconds = Math.floor(Date.parse(now) / 1000);
    const result = await executeNationWork(database, userId, body, seconds, options);
    const citizen = await database.prepare('SELECT capacity FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ capacity: number }>();
    return privateJson({ ...result, ok: result.status === 200, ...await shiftDayFields(database, userId, seconds), ...await nationWorkPlanPart(database, userId), shifts: await readShifts(database, userId), capacity: citizen?.capacity ?? 0 }, { status: result.status });
  }

  if (typeof body.action === 'string' && body.action.startsWith('korund-')) {
    if (!validKorundCommand(body)) return privateJson({error:'Use a valid work or request identifier.'},{status:400});
    const seconds=Math.floor(Date.parse(now)/1000);
    const result=await executeKorund(database,userId,body,seconds,korundOptions());
    const citizen=await database.prepare('SELECT capacity FROM citizens WHERE clerk_user_id=?').bind(userId).first<{capacity:number}>();
    return privateJson({...result,ok:result.status===200,...await shiftDayFields(database,userId,seconds),shifts:await readShifts(database,userId),aurellePlan:await readAurelleView(database,userId),korundPlan:await readKorund(database,userId,seconds,korundReadOptions()),capacity:citizen?.capacity??0},{status:result.status});
  }

  if (body.action === 'government-petition') {
    const requestId = typeof body.requestId === 'string' ? body.requestId.toLowerCase() : '';
    const topic = typeof body.topic === 'string' ? body.topic : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId) || !['food','infrastructure','work'].includes(topic)) {
      return privateJson({ error: 'Unknown petition topic or request identifier.' }, { status: 400 });
    }
    const verification = await readVerification(userId);
    if (!verification.countedActionsEligible) return privateJson({ error: verification.reason, verification }, { status: 403 });
    const seconds = Math.floor(Date.parse(now)/1000);
    const period = Math.floor(seconds/86400)*86400;
    const receipt = () => database.prepare('SELECT clerk_user_id, nation_id, topic FROM government_petitions WHERE request_id=?')
      .bind(requestId).first<{ clerk_user_id: string; nation_id: string; topic: string }>();
    let recorded = await receipt();
    if (!recorded) {
      await database.batch([
        database.prepare(petitionSql).bind(requestId, topic, period, seconds, userId, requestId, userId, period),
        database.prepare(petitionEligibilitySql).bind(seconds, requestId, userId),
      ]);
      recorded = await receipt();
    }
    const eligibility = await database.prepare('SELECT request_id FROM government_petition_eligibility WHERE request_id=? AND clerk_user_id=?').bind(requestId,userId).first();
    if (!eligibility || !recorded || recorded.clerk_user_id !== userId || recorded.topic !== topic) {
      return privateJson({ error: 'Petition refused: one petition per citizen per UTC day; MVP citizenship and ownership required.' }, { status: 409 });
    }
    const citizen = await database.prepare(`SELECT clerk_user_id,nation_id,nation_changes,display_name,capacity,influence,standing,created_at FROM citizens WHERE clerk_user_id=?`)
      .bind(userId).first<CitizenProfileRow>();
    return privateJson({ ok:true, government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(withAssemblyDeadline(withCyclePhase(await withPresidentialTerms(database, await withHoarvaleBills(database, await withPolicyLedger(database, publicGovernmentSnapshot(await readGovernment(database, recorded.nation_id, seconds, userId, governmentReadOptions())), env), env, seconds, recorded.nation_id), env), env, seconds), env, seconds), env, seconds), env), env), env, seconds),
      citizenship: citizen ? serializeCitizenship(citizen,true) : null });
  }

  if (body.action === 'create-listing' || body.action === 'buy-listing' || body.action === 'cancel-listing') {
    if (!validPlayerCommand(body)) return privateJson({ error: 'Use valid request/listing identifiers, 1–10 goods and an integer price from 1 to 1000 Spark cents.' }, { status: 400 });
    const command = { ...body, requestId: body.requestId.toLowerCase(), listingId: typeof body.listingId === 'string' ? body.listingId.toLowerCase() : undefined };
    const result = await executePlayerCommand(database, userId, command, Math.floor(Date.parse(now) / 1000), { ...(kindleSalesTaxEnabled(env as never) ? { salesTaxSql: playerFillSalesTaxSql } : {}), env }); // #844 follow-up, #1428 city
    return privateJson({ ...result, aurellePlan:await readAurelleView(database,userId), economy: await readEconomy(database, userId, wcInterval, { incomeTaxPercent: incomeTaxPercentNow() }),
      playerMarket: await readPlayerMarket(database, userId, env) }, { status: result.status });
  }

  if (body.action === 'market-trade' || body.action === 'household-meal') {
    if (!validMarketCommand(body)) return privateJson({ error: 'Use a valid request id, good, side and integer quantity from 1 to 10.' }, { status: 400 });
    const command = { ...body, requestId: body.requestId.toLowerCase() };
    const result = await executeMarketCommand(database, userId, command, Math.floor(Date.parse(now) / 1000), interval);
    const citizen = await database.prepare('SELECT capacity FROM citizens WHERE clerk_user_id = ?').bind(userId).first<{ capacity: number }>();
    return privateJson({ ...result, aurellePlan:await readAurelleView(database,userId), economy: await readEconomy(database, userId, wcInterval, { incomeTaxPercent: incomeTaxPercentNow() }),
      market: await readMarket(database, userId, interval), playerMarket: await readPlayerMarket(database, userId, env), capacity: citizen?.capacity ?? 0 }, { status: result.status });
  }

  // #138: preview-only QA nation switch for allowlisted accounts; 404 everywhere else.
  if (body.action === 'qa-test-nation') {
    if (!qaTestCitizenAllowed(env as never, userId)) return privateJson({ error: 'Not found.' }, { status: 404 });
    const nationId = typeof body.nationId === 'string' ? body.nationId : '';
    if (!nationPlayable(nationId, env as never, userId)) return privateJson({ error: 'Choose a nation that is open to you.' }, { status: 400 });
    const result = await database.prepare(qaTestNationSql).bind(nationId, now, userId).run();
    if (!result.meta.changes) return privateJson({ error: 'Enroll in any nation first.' }, { status: 409 });
    return privateJson({ ok: true, nationId, qa: true });
  }
  if (body.action === 'enroll') {
    if (!validEnrollmentExpectation(body)) return privateJson({error:'Confirm the current citizenship with expectedNationId (a nation identifier or null for first enrollment).'}, {status:400});
    const nationId = typeof body.nationId === 'string' ? body.nationId : '';
    const nation = await database.prepare('SELECT id FROM nations WHERE id = ?').bind(nationId).first();
    if (!nation) return privateJson({ error: 'Unknown nation.' }, { status: 400 });
    const readCurrent=()=>database.prepare(`SELECT clerk_user_id,nation_id,nation_changes,display_name,capacity,influence,standing,created_at
      FROM citizens WHERE clerk_user_id=?`).bind(userId).first<CitizenProfileRow>();
    const graceOn=flagOn(env, graceAllPoliticalActionsFlag); // #1339
    const readPolitical=()=>gracePoliticalActionTaken(database, userId, graceOn);
    const response=async(profile:CitizenProfileRow|null,ok:boolean,error?:string)=>privateJson({ok,error,nationId:profile?.nation_id??null,capacity:profile?.capacity??null,
      simulation: await presentWorldForCitizen(env, database, userId, profile?.nation_id, simulation, Math.floor(Date.parse(now)/1000)), verification:await readVerification(userId), // #1449, #1598
      government:withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(withAssemblyDeadline(withCyclePhase(await withPresidentialTerms(database, await withHoarvaleBills(database, await withPolicyLedger(database, profile?.nation_id?publicGovernmentSnapshot(await readGovernment(database,profile.nation_id,Math.floor(Date.parse(now)/1000),userId,governmentReadOptions())):null, env), env, Math.floor(Date.parse(now)/1000), profile?.nation_id), env), env, Math.floor(Date.parse(now)/1000)), env, Math.floor(Date.parse(now)/1000)), env, Math.floor(Date.parse(now)/1000)), env), env), env, Math.floor(Date.parse(now)/1000)),
      citizenship:profile?serializeCitizenship(profile,await readPolitical()):null,
      aurellePlan:await readAurelleView(database,userId),korundPlan:await readKorund(database,userId,Math.floor(Date.parse(now)/1000),korundReadOptions()),
      economy:await readEconomy(database, userId, wcInterval, { incomeTaxPercent: incomeTaxPercentNow() }),market:await readMarket(database,userId,interval),playerMarket:await readPlayerMarket(database, userId, env),
    },{status:ok?200:409});
    const current=await readCurrent();
    // A repeated choice has no further effect, including after an uncertain response.
    if (current?.nation_id===nationId) return response(current,true);
    // #485: only playable nations can be enrolled in. A direct POST used to enroll a citizen in any seeded nation (the Coming soon gate was client-side only). Refused before any write.
    // #489: the same helper as the QA switch; a flag-on nation is open only to a QA-allowlisted account.
    if (!nationPlayable(nationId, env as never, userId)) return privateJson({ error: 'That nation is not open yet.', reason: 'not_playable' }, { status: 403 });
    if ((current?.nation_id??null)!==body.expectedNationId) return response(current,false,'Citizenship changed since this form was opened. Refresh and review your current nation before confirming another choice.');
    // #965: optional city. Flag off ignores cityId (home stays the capital). A city outside this nation is refused before any write.
    let enrollHome: string | null = null;
    if (enrollHomeOn()) {
      const chosen = resolveEnrollHomeCity(nationId, Object.hasOwn(body, 'cityId') ? body.cityId : null);
      if (!chosen.ok) return privateJson({ error: 'Choose a city in this nation.', reason: 'not_in_nation' }, { status: 403 });
      enrollHome = chosen.cityId;
    }
    if (!current?.nation_id) {
      await database.batch([
        database.prepare(enrollmentInitialSql).bind(userId,nationId,now,now),
        database.prepare(enrollmentFirstSql).bind(nationId,now,now,userId),
      ]);
    } else {
      await runGraceEnrollmentChange(database, graceOn, nationId, now, userId, body.expectedNationId);
    }
    const updated=await readCurrent();
    if (updated?.nation_id===nationId) {
      if (enrollHome) await recordEnrollHome(database, userId, nationId, enrollHome, Math.floor(Date.parse(now) / 1000)); // no home_city_moves row
      return response(updated,true);
    }
    const status=updated?serializeCitizenship(updated,await readPolitical()):null;
    const error=status?.lockedReason==='political-action'?'Citizenship locked when you took your first political action.'
      :status?.lockedReason==='change-used'?'Your one free citizenship change has already been used.'
        :status?.lockedReason==='grace-expired'?'The 48-hour citizenship grace period has ended.'
          :'Another enrollment won. Refresh and review your current nation; no additional change was made.';
    return response(updated,false,error);
  }

  if (body.action === 'commit-decision') {
    const optionId = typeof body.optionId === 'string' ? body.optionId : '';
    const requestedInfrastructureId = typeof body.infrastructureId === 'string' ? body.infrastructureId : '';
    const requestedHouseholdMemberId = typeof body.householdMemberId === 'string' ? body.householdMemberId : '';
    const infrastructureId = allowedInfrastructureIds.has(requestedInfrastructureId)
      ? requestedInfrastructureId
      : 'waterworks';
    const householdMemberId = allowedHouseholdMemberIds.has(requestedHouseholdMemberId)
      ? requestedHouseholdMemberId
      : 'citizen';
    const horizon = typeof body.horizon === 'string' && allowedHorizons.has(body.horizon)
      ? body.horizon
      : 'week';
    const note = typeof body.note === 'string' ? body.note.slice(0, 2000) : '';
    const effect = await database.prepare(`SELECT task_id, capacity_delta, influence_delta,
      water_delta, stability_delta, outcome, infrastructure_id, household_member_id
      FROM planning_task_effects WHERE task_id = ?`).bind(optionId).first<{
        task_id: string;
        capacity_delta: number;
        influence_delta: number;
        water_delta: number;
        stability_delta: number;
        outcome: string;
        infrastructure_id: string;
        household_member_id: string;
      }>();
    if (!effect) return privateJson({ error: 'Unknown civic plan.' }, { status: 400 });

    const [profile, existingDecision] = await Promise.all([
      database.prepare(`SELECT clerk_user_id, nation_id, nation_changes, display_name, capacity,
        influence, standing, created_at
        FROM citizens WHERE clerk_user_id = ?`).bind(userId).first<CitizenProfileRow>(),
      database.prepare(`SELECT decision_id, task_id, infrastructure_id, household_member_id,
        capacity_delta, influence_delta, water_delta, stability_delta, outcome, committed_at
        FROM citizen_decisions WHERE clerk_user_id = ? AND decision_id = ?`)
        .bind(userId, activeDecisionId)
        .first<CitizenDecisionRow>(),
    ]);
    if (!profile?.nation_id) {
      return privateJson({ error: 'Choose citizenship before committing a civic decision.' }, { status: 409 });
    }
    if (existingDecision) {
      return privateJson({
        ok: true,
        alreadyCommitted: true,
        profile: serializeProfile(profile, existingDecision, true),
        decision: serializeDecision(existingDecision),
      });
    }
    if (profile.nation_id !== 'kindle') return privateJson({ error: 'Personal commitments are currently supported only in Kindle.' }, { status: 409 });
    if (profile.capacity + effect.capacity_delta < 0) {
      return privateJson({ error: 'Not enough Work Capacity for this decision.' }, { status: 409 });
    }

    const decisionRow: CitizenDecisionRow = {
      decision_id: activeDecisionId,
      task_id: effect.task_id,
      infrastructure_id: infrastructureId || effect.infrastructure_id,
      household_member_id: householdMemberId || effect.household_member_id,
      capacity_delta: effect.capacity_delta,
      influence_delta: effect.influence_delta,
      water_delta: effect.water_delta,
      stability_delta: effect.stability_delta,
      outcome: effect.outcome,
      committed_at: now,
    };

    // Insert the immutable receipt only while nation and capacity still qualify.
    // The immediately following UPDATE applies only this transaction's new row.
    const committed = await database.batch([
      database.prepare(`INSERT OR IGNORE INTO citizen_decisions (
        clerk_user_id, decision_id, task_id, infrastructure_id, household_member_id,
        capacity_delta, influence_delta, water_delta, stability_delta, outcome, committed_at
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM citizens
        WHERE clerk_user_id=? AND nation_id='kindle' AND capacity+?>=0`).bind(
        userId, decisionRow.decision_id, decisionRow.task_id, decisionRow.infrastructure_id,
        decisionRow.household_member_id, decisionRow.capacity_delta, decisionRow.influence_delta,
        decisionRow.water_delta, decisionRow.stability_delta, decisionRow.outcome, decisionRow.committed_at,
        userId, effect.capacity_delta,
      ),
      database.prepare(`UPDATE citizens SET capacity=capacity+?, influence=influence+?, updated_at=?
        WHERE clerk_user_id=? AND changes()=1`).bind(effect.capacity_delta,effect.influence_delta,now,userId),
      database.prepare(`INSERT INTO citizen_plans (clerk_user_id, horizon, private_note, saved_at)
        SELECT ?, ?, ?, ? WHERE changes()=1
        ON CONFLICT(clerk_user_id) DO UPDATE SET
          horizon = excluded.horizon,
          private_note = excluded.private_note,
          saved_at = excluded.saved_at`)
        .bind(userId, horizon, note, now),
      database.prepare(`INSERT INTO citizen_plan_items (
        clerk_user_id, task_id, completed, updated_at
      ) SELECT ?, ?, 1, ? WHERE changes()=1
        ON CONFLICT(clerk_user_id,task_id) DO UPDATE SET completed=1,updated_at=excluded.updated_at`).bind(userId, optionId, now),
      // Delete other selections only when the saved decision and its selected
      // draft item match. A losing concurrent retry cannot replace that draft.
      database.prepare(`DELETE FROM citizen_plan_items WHERE clerk_user_id=? AND task_id!=?
        AND EXISTS(SELECT 1 FROM citizen_decisions WHERE clerk_user_id=? AND decision_id=? AND task_id=? AND committed_at=?)
        AND EXISTS(SELECT 1 FROM citizen_plan_items WHERE clerk_user_id=? AND task_id=? AND updated_at=?)`)
        .bind(userId,optionId,userId,activeDecisionId,optionId,now,userId,optionId,now),
    ]);
    const savedDecision=await database.prepare(`SELECT decision_id,task_id,infrastructure_id,household_member_id,
      capacity_delta,influence_delta,water_delta,stability_delta,outcome,committed_at
      FROM citizen_decisions WHERE clerk_user_id=? AND decision_id=?`).bind(userId,activeDecisionId).first<CitizenDecisionRow>();
    if(!savedDecision)return privateJson({error:'Commitment unavailable: citizenship or Work Capacity changed. Refresh your citizen.'},{status:409});

    const updatedProfile = await database.prepare(`SELECT clerk_user_id, nation_id, nation_changes,
      display_name, capacity, influence, standing, created_at FROM citizens WHERE clerk_user_id = ?`)
      .bind(userId)
      .first<CitizenProfileRow>();

    return privateJson({
      ok: true,
      alreadyCommitted: !committed[0].meta.changes,
      profile: updatedProfile ? serializeProfile(updatedProfile, savedDecision, true) : null,
      decision: serializeDecision(savedDecision),
    });
  }

  if (body.action === 'save-plan') {
    const horizon = typeof body.horizon === 'string' && allowedHorizons.has(body.horizon)
      ? body.horizon
      : 'week';
    const note = typeof body.note === 'string' ? body.note.slice(0, 2000) : '';
    const requestedIds = Array.isArray(body.completedIds)
      ? body.completedIds.filter((item): item is string => typeof item === 'string')
      : [];
    const taskResult = await database.prepare('SELECT id FROM planning_tasks').all<{ id: string }>();
    const allowedTaskIds = new Set(taskResult.results.map((task) => task.id));
    const completedIds = [...new Set(requestedIds.filter((id) => allowedTaskIds.has(id)))];

    await database.batch([
      database.prepare(`INSERT INTO citizens (
        clerk_user_id, nation_id, capacity, influence, standing, created_at, updated_at
      ) VALUES (?, NULL, 18, 1240, 'Good standing', ?, ?)
      ON CONFLICT(clerk_user_id) DO UPDATE SET updated_at = excluded.updated_at`)
        .bind(userId, now, now),
      database.prepare(`INSERT INTO citizen_plans (clerk_user_id, horizon, private_note, saved_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(clerk_user_id) DO UPDATE SET
          horizon = excluded.horizon,
          private_note = excluded.private_note,
          saved_at = excluded.saved_at`)
        .bind(userId, horizon, note, now),
      database.prepare('DELETE FROM citizen_plan_items WHERE clerk_user_id = ?').bind(userId),
      ...completedIds.map((taskId) => database.prepare(`INSERT INTO citizen_plan_items (
        clerk_user_id, task_id, completed, updated_at
      ) VALUES (?, ?, 1, ?)`)
        .bind(userId, taskId, now)),
    ]);

    return privateJson({ ok: true, savedAt: now });
  }

  // #252: issue the quality step for the citizen's next shift. Nothing is written and no WC is spent; the ticket
  // carries the future shift id (signed for this user) and the questions in that shift's server-seeded option order.
  if (body.action === 'quality-ticket') {
    if (body.workOrderId !== qualityWorkOrderId) return privateJson({ error: 'This job has no quality step.' }, { status: 404 });
    const secret = shiftQualitySecret(env as unknown as { HARIMU_SHIFT_QUALITY_SECRET?: string });
    if (!secret) return privateJson({ error: 'The quality step is unavailable. You can start the shift for the base reward.' }, { status: 503 });
    return privateJson({ ok: true, ...(await issueQualityTicket(secret, userId, harvestQuestions)) });
  }

  if (body.action === 'commit-work') {
    const workOrderId = typeof body.workOrderId === 'string' ? body.workOrderId : '';
    const rule = shiftRules[workOrderId];
    const order = await database.prepare(`SELECT id, name, nation_id, capacity_cost
      FROM work_orders WHERE id = ? AND status = 'open'`).bind(workOrderId).first<{
        id: string; name: string; nation_id: string | null; capacity_cost: number;
      }>();
    if (!order || !rule || order.capacity_cost <= 0) {
      return privateJson({ error: 'Work order unavailable.' }, { status: 404 });
    }
    const base = rewards[workOrderId];
    if (!base) return privateJson({ error: 'Shift reward unavailable.' }, { status: 409 });
    if (body.quality !== undefined && !validQualityInput(body.quality)) return privateJson({ error: 'Answer all three quality questions or skip the step.' }, { status: 400 });
    // Graded exactly once, here at shift start; the result is stored with the shift (shift_id PK) and a repeat
    // commit-work is refused by the one-active-shift rule, so it cannot re-grade (QA1 #125 review).
    // This route serves signed-in human citizens only; AI/background actors never reach it, and gradeShift
    // returns the base reward for any non-human actor.
    // #252: answers are graded against this shift's own key, derived from the server secret and the shift id the
    // ticket was issued for. The ticket's shift id becomes the shift's id, so a ticket can start at most one shift.
    const input = body.quality as QualityInput | undefined;
    let id: string = crypto.randomUUID();
    let key: number[] | undefined;
    if (input && 'answers' in input) {
      const secret = shiftQualitySecret(env as unknown as { HARIMU_SHIFT_QUALITY_SECRET?: string });
      if (!secret) return privateJson({ error: 'The quality step is unavailable. You can start the shift for the base reward.' }, { status: 503 });
      const ticketShift = await redeemQualityTicket(secret, userId, input.ticket);
      if (!ticketShift) return privateJson({ error: 'This quality step has expired. Open it again.' }, { status: 400 });
      if (await database.prepare('SELECT 1 AS used FROM work_shifts WHERE id = ?').bind(ticketShift).first()) return privateJson({ error: 'This quality step was already used. Open it again.' }, { status: 409 });
      id = ticketShift; key = await shiftAnswerKey(secret, ticketShift, harvestQuestions);
    }
    const quality = gradeShift(workOrderId, input, 'human', key);
    // #1033 [ASSUMPTION]: season scales the base food units (floor, never below 1) before the quality multiplier. Wages are not seasonal.
    // #1034 [ASSUMPTION]: winter storms scale port freight's base units (floor(q*80/100), min 1), also before quality. Ports only (ARC #1037).
    // One world-clock read and one #1035 seasonAt for both effects; no clock means null, so neither effect applies. Flags off: no reads.
    const farming = seasonFarmingEnabled(env) && isFarmingShift(workOrderId);
    const seaFreight = flagOn(env, 'HARIMU_SEASON_SEA_LANES_ENABLED') && jobTypeOf(workOrderId) === 'freight' && Boolean(order.nation_id);
    const clockRow = farming || seaFreight
      ? await database.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first<{ epoch_seconds: number }>() : null;
    const season = seasonAt(clockRow ? { epochSeconds: Number(clockRow.epoch_seconds), nowSeconds: Math.floor(Date.parse(now) / 1000) } : null);
    const scaled = farming ? farmingShiftYield(rule.output, base.quantity, season) : null;
    let payBase = scaled ? { ...base, quantity: scaled.units } : base;
    if (seaFreight && season === 'winter') {
      const where = await database.prepare('SELECT current_city_id FROM citizen_city_locations WHERE user_id = ? AND nation_id = ?').bind(userId, order.nation_id).first<{ current_city_id: string }>().catch(() => null);
      const port = /port/i.test(where ? cityForNation(order.nation_id!, where.current_city_id)?.role ?? '' : '');
      payBase = { ...payBase, quantity: seaFreightQuantity(payBase.quantity, season, port) };
    }
    const reward = { ...payBase, ...applyQuality(payBase, quality.multiplierPct) };
    const completesAt = new Date(Date.parse(now) + rule.hours * 60 * 60 * 1000).toISOString();
    const shiftSeconds = Math.floor(Date.parse(now) / 1000);
    const day = await readShiftDay(database, env, userId, shiftSeconds);
    if (day && day.started >= day.cap) return privateJson({ error: shiftCapRefusal, shiftDay: day }, { status: 409 });
    // D1 batch is transactional: scheduling and debiting succeed together.
    const [scheduled] = await database.batch([
      database.prepare(startShiftSql).bind(id, order.id, order.name, scaled?.output ?? rule.output,
        order.capacity_cost, now, completesAt, userId, order.capacity_cost,
        order.nation_id, order.nation_id, userId),
      database.prepare(debitShiftSql).bind(order.capacity_cost, now, userId, id, userId),
      database.prepare(`INSERT INTO shift_rewards (shift_id, wage_minor, item, quantity)
        SELECT id, ?, ?, ? FROM work_shifts WHERE id = ? AND clerk_user_id = ?`)
        .bind(reward.wageMinor, reward.item, reward.quantity, id, userId),
      database.prepare(`INSERT INTO shift_quality (shift_id, grade, multiplier_pct, correct)
        SELECT id, ?, ?, ? FROM work_shifts WHERE id = ? AND clerk_user_id = ?`)
        .bind(quality.grade, quality.multiplierPct, quality.correct, id, userId),
    ]);
    const shifts = await readShifts(database, userId);
    const profile = await database.prepare('SELECT capacity FROM citizens WHERE clerk_user_id = ?')
      .bind(userId).first<{ capacity: number }>();
    const shiftDay = day ? { shiftDay: { ...day, started: day.started + (scheduled.meta.changes ? 1 : 0) } } : {};
    if (!scheduled.meta.changes) {
      return privateJson({ error: 'Finish your active shift, check your citizenship and available capacity.',
        shifts, capacity: profile?.capacity ?? 0, ...shiftDay }, { status: 409 });
    }
    return privateJson({ ok: true, aurellePlan:await readAurelleView(database,userId), ...shiftDay, shifts, capacity: profile?.capacity ?? 0, economy: await readEconomy(database, userId, wcInterval, { incomeTaxPercent: incomeTaxPercentNow() }), market: await readMarket(database, userId, interval), playerMarket: await readPlayerMarket(database, userId, env) });
  }

  if (body.action === 'claim-work') {
    const shiftId = typeof body.shiftId === 'string' ? body.shiftId : '';
    const shift = await database.prepare('SELECT claimed_at, completes_at, work_order_id FROM work_shifts WHERE id = ? AND clerk_user_id = ?')
      .bind(shiftId, userId).first<{ claimed_at: string | null; completes_at: string; work_order_id: string }>();
    if (!shift) return privateJson({ error: 'Shift unavailable.' }, { status: 404 });
    if (shift.work_order_id.startsWith('confluence-')) return privateJson({ error: 'Collect this cooperative shift with nation-claim-work; the reward stays in Current.' }, { status:409 }); // #487
    if (shift.work_order_id === 'aurelle-food-estate') return privateJson({ error: 'Collect this charter shift with aurelle-claim-work; the reward stays in Crowns.', aurellePlan:await readAurelleView(database,userId) }, { status:409 });
    if (shift.completes_at > now) {
      return privateJson({ error: 'Your shift is still underway.' }, { status: 409 });
    }
    const taxPercent = incomeTaxPercentNow();
    // One ledger transfer carries both wages and inventory; every write rolls back together.
    // Budget guard is in the insert itself, so concurrent settlements cannot overdraw the pool.
    const written = await database.batch([
      database.prepare(settleSql).bind(now, shiftId, userId, now),
      // #86: Kindle income tax is withheld from this settlement in the same transaction (only while the flag is on).
      ...(taxPercent > 0 ? [database.prepare(withholdIncomeTaxSql).bind(taxPercent, taxPercent, shiftId, userId, now)] : []),
      database.prepare(settledContributionSql)
        .bind(now, shiftId, userId, now),
      database.prepare(finishSettledShiftSql)
        .bind(now, shiftId, userId, now),
    ]);
    const settled = await database.prepare('SELECT shift_id FROM shift_settlements WHERE shift_id = ? AND clerk_user_id = ?')
      .bind(shiftId, userId).first();
    if (!settled && !shift.claimed_at) return privateJson({ error: 'Employer funds unavailable. Your finished shift is retained; retry later.' }, { status: 409 });
    if ((written[0]?.meta?.changes ?? 0) > 0) await recordSettledWage(database, userId, shiftId, Math.floor(Date.parse(now) / 1000)); // #465: this insert only; legacy wages stay unknown
    return privateJson({ ok: true, ...await shiftDayFields(database, userId, Math.floor(Date.parse(now) / 1000)), aurellePlan:await readAurelleView(database,userId), shifts: await readShifts(database, userId), economy: await readEconomy(database, userId, wcInterval, { incomeTaxPercent: incomeTaxPercentNow() }), market: await readMarket(database, userId, interval), playerMarket: await readPlayerMarket(database, userId, env) });
  }

  return privateJson({ error: 'Unknown action.' }, { status: 400 });
}
