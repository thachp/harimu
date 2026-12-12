'use client';
import {NotableControl} from './notable-control';
import { fetchWithRetry } from '@/lib/fetch-retry';

import type { VerificationState } from '@/lib/verification';
import type { SimulationState } from '@/lib/world-simulation';

import { GuestDemo, type GuestDemoView } from './guest-demo';
import { FirstVisitGuide, type FirstVisitStage } from './first-visit-guide';
import { GlobeTour } from './globe-tour';
import { GameTimer } from './game-timer';
import { ActionButton } from './action-button';
import { firstActionReason, pendingActionReason } from '@/lib/action-reasons';
import { CountryScene } from './country-scene';
import { NationOverview } from './nation-overview';
import { WorldAtlas } from './world-atlas';
import { nationOverviewEnabled } from '@/lib/nation-overview';
import { HomeMoveCard } from './home-move-card'; // #781
import { bindBrasswellPortEnv, bindCorvelIslesEnv, bindDaoWorksEnv, bindDunkarPassEnv, bindDunmorrowEnv, bindMarrowMillsEnv, bindRuelWorksEnv, bindThessalyWellsEnv, bindVakkHarborEnv, BRASSWELL_PORT_FLAG, capitalCityForNation, citiesForNation, cityForNation, CORVEL_ISLES_FLAG, DAO_WORKS_FLAG, DUNKAR_PASS_FLAG, DUNMORROW_FLAG, MARROW_MILLS_FLAG, residentCitiesForNation, RUEL_WORKS_FLAG, THESSALY_WELLS_FLAG, VAKK_HARBOR_FLAG } from '@/lib/cities';
import type { CityLocation, CoResident } from '@/lib/city-location';
import { NationComparison } from './nation-comparison';
import { createGuestDemo, guestDemoAction, type GuestDemoAction } from '@/lib/guest-demo';
import { canReadSharedWorld } from '@/lib/guest-access';
import { readCitizenIntents, writeCitizenIntents } from '@/lib/citizen-session';
import { countryWord } from '@/lib/ui-v2-rail';
import { NationPanel } from './nation-panel-v2';
import { CitySummary, GovernmentSummary, HouseholdSummary, MarketSummary, NeighborhoodSummary, WorkSummary, WorldFacts, WorldInstitutionsButton, WorldSummary } from './scene-panels-v2';
import { economyEnabled } from '@/lib/economy-flag';
import { faithEnabled } from '@/lib/faith-flag';
import { militaryEnabled } from '@/lib/military';
import { neighborhoodEnabled } from '@/lib/neighborhood';
import { emptyResidents, neighborhoodWalkEnabled } from '@/lib/neighborhood-walk';
import { neighborhoodTalkEnabled } from '@/lib/neighborhood-talk';
import { desktopGateEnabled } from '@/lib/desktop-gate';
import { nationCities3dEnabled, pickNationCity, pickedNationCity, subscribeNationCity } from '@/lib/nation-cities-3d';
import { cityDriveEnabled, driveEntry } from '@/lib/city-drive';
import { levelDockTitle } from '@/lib/place-nav';
import { NeighborhoodWalk } from './neighborhood-walk';
import { CityDrive } from './city-drive';
import { previewOpenNations } from '@/lib/nation-discovery';
import { pioneerNote, populationBandLabel, type PopulationBand } from '@/lib/population-bands';
import { kioskClosed, kioskRefusal, spk, tsr } from '@/lib/kiosk-text';
import { FirstWeekTracker } from './first-week-tracker';
import { marketVisible } from '@/lib/market-visibility';
import { WelcomeBack, sendHeartbeat, type WelcomeBackData } from './welcome-back'; // #739
import { firstWeekTracker, newlyDone, serverFirstWeekProgressStore, stubFirstWeekProgressStore } from '@/lib/first-week-progress';
import { firstWeekDay, visibleGoals, withoutMarketGoals, type WeekDay } from '@/lib/first-week';
const visibleWeekDay = (day: WeekDay | null, marketOpen = true, rankLadder = false): WeekDay | null => withoutMarketGoals(day && {...day, goals: visibleGoals(day, rankLadder ? ['rank-ladder'] : [])}, marketOpen); // #741
import { cityDestinations } from '@/lib/city-destinations';
import { isForeignCivic, isGamePopstate, isSceneTraversal, normalizeSceneSearch, sceneHistoryState, sceneFromSearch, nationFromSearch, nationForNavigation, identityHold, identityHoldTimeoutMs, readSignedInHint, viewedNationHeld, sceneUrl, pushPlaceNav, isVisitorSession, guestDemoAllowed, viewedNationAfterLoad, type SceneView, type SignedInHint } from '@/lib/scene-navigation';
import { noteDistrictSlots, placeNavEnabled } from '@/lib/place-nav';
import { useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import {useDisplayTimestamp} from './display-preferences';
import {RankedBallot} from './ranked-ballot';
import {AssemblyBallot} from './assembly-ballot';
import {Canvassing} from './canvassing'; // #442
import {TownHalls} from './town-hall'; // #441
import {Debate} from './debate'; // #282
import {ReserveBoardLine} from './reserve-board-line'; // #431
import {PrimaryCard} from './primary-card';
import type {ElectionSnapshot} from '../lib/elections';
import {CollectivePetitionsPanel} from './collective-petitions';
import type {CollectivePetitions} from '../lib/collective-petitions';
import { CitizenDock } from './citizen-dock';
import { CitizenGameAgeLine, citizenGameAgeEnabled } from './citizen-game-age'; // #1042
import { householdStock, householdWalletMinor, itemCount } from '@/lib/ui-v2-household';
import type { HouseholdHonor } from '@/lib/household-honors';
import { SceneNews } from './world-scene';
import { noticeboardEvents } from '@/lib/noticeboard'; // #375
import { firstLoopStep } from '@/lib/first-loop';
import { starterCopyFor } from '@/lib/starter-copy';
import { CitizenshipDialog } from './citizenship-dialog';
import { GameShell } from './game-shell';
import { citizenHudResources, resourceBarEnabled } from '@/lib/resource-bar';
import { WalletPanel, type WalletRewards } from './wallet-panel';
import { ShiftQualityStep } from './shift-quality-step';
import { qualityWorkOrderId, harvestQuestions, type QualityInput, type QualityQuestion } from '@/lib/shift-quality';
import { AccountMenu } from './account-menu';
import { SupportPanel } from './support-panel'; // #1591
import { DailyLoop } from './daily-loop';
import { mobileTwoTapEnabled, twoTapCommand, type TwoTapId } from '@/lib/mobile-two-tap';
import { AurellePlanPanel, type AurellePlanView, type AurelleCommand, type AurelleAction } from './aurelle-plan-panel';
import { KorundPlanPanel, PriorNationShift, type KorundPlanView, type KorundCommand, type KorundAction, type GrayCommand } from './korund-plan-panel';
import { nationPlanPanelNation } from '@/lib/nation-panels';
import { GovernmentPanel } from './government-panel';
import { BallotStatus } from './veldwood-ballot-booklet'; // #1088
import { VarkandAlertBanner } from './varkand-dispatch';
import { FoundingBanner } from './founding-banner'; // #612
import { EconomyPanel } from './economy-panel';
import { FaithView } from './faith-view';
import { MilitaryPanel } from './military-panel';
import { SiegePanel } from './siege-panel'; // #620
import { EvacuationNotice } from './evacuation-notice'; // #1324
import { AurelleRisingPanel } from './aurelle-rising';
import { simulateGovernment, type GovernmentSnapshot, type PetitionTopic } from '@/lib/government';
import { PlayerMarket } from './player-market';
import { validPlayerCommand, type PlayerCommand, type PlayerMarketState } from '@/lib/player-market';
import { CitizenMarket } from './citizen-market';
import { marketSeeds, validMarketCommand, type MarketState, type MarketCommand } from '@/lib/market';
import { WorkShiftBoard } from './work-shift-board';
import { MarketBoard, useOrderBook } from './market-board';
import { FaithPanel, HolidayBanner, useFaith } from './faith-panel';
import { shiftRules, type WorkShift } from '@/lib/work-shifts';
import { workOrderDockStatus } from '@/lib/work-dock';
import { fetchIdempotent } from '@/lib/retry-fetch';
import { ConfluencePriceBoard } from './confluence-price-board';
import { KindleTradingNote } from './kindle-trading-note'; // #688
import type { PriceBoard } from '@/lib/confluence-price-band';
import { ConfluencePillars } from './confluence-pillars';
import { shiftDeadlineText, shiftDeadlineDelay, deadlineNeedsRefresh } from '@/lib/shift-deadline';
import { rewards, recoverySeconds, maximumCapacity, type Economy } from '@/lib/economy';
import {
  Show,
  SignInButton,
  useUser,
} from '@clerk/nextjs';
import { MORNING_BRIEF_TRIGGER_ID, MorningBrief } from './morning-brief';
import { Newspaper } from '@phosphor-icons/react';
import { briefDayKey, briefSectionsFor, claimDailyBrief, type MorningBriefHeadline } from '@/lib/morning-brief';
import { dropSignedBriefPetition, filterSignedBriefPetitions, type BriefAssemblySnapshot } from '@/lib/morning-brief-notifications'; // #1698, #1710, #1683
import { CityCoResidents } from './city-coresidents';
import { CivicRankCard } from './civic-rank-card';
import { KindleLocalLine } from './kindle-local-line'; // #1613
import { AurelleRankCard } from './aurelle-rank-card';
import { PollCard } from './poll-card'; // #740
import { PlankVotes } from './plank-votes'; // #831
import { PartyDonations } from './party-donations'; // #863
import { Rallies } from './rallies'; // #867
import { KindleBudgetCard, useKindleBudget } from './kindle-budget-card';
import { ArmyCard } from './army-card'; // #738
import { IVotedBadge } from './i-voted-badge'; // #782
import type { CivicRank } from '@/lib/civic-rank-rules';
import type { AurelleRank } from '@/lib/aurelle-rank';
import { WorldZones } from './world-zones';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { clerkConfigured } from './providers';
import { describeKindlePay, withholdIncomeTax } from '@/lib/income-tax';

type ViewMode = SceneView;
type PlanHorizon = 'today' | 'week' | 'season';

type Nation = {
  id: string;
  name: string;
  shortName: string;
  government: string;
  economy: string;
  currency: string;
  religion: string;
  capital: string;
  population: string;
  treasury: string;
  stability: number;
  color: string;
  softColor: string;
  motto: string;
  tradeStatus: string;
  position: { x: number; y: number };
  /** #81: band only (server never sends counts). Absent in the static fallback. */
  populationBand?: PopulationBand;
  /** #1082/#1081: Alert Level on the Varkand nation read from GET /api/world (stored level, flag HARIMU_VARKAND_ALERT_ENABLED). The static record does not carry one. */
  alertLevel?: 'green' | 'amber' | 'red';
};

type WorkOrder = {
  id: string;
  nationId?: string | null;
  name: string;
  detail: string;
  cost: number;
};

type PlanningTask = {
  id: string;
  title: string;
  detail: string;
  meta: string;
  effects: {
    capacity: number;
    influence: number;
    water: number;
    stability: number;
  };
  outcome: string;
  infrastructureId: string;
  householdMemberId: string;
};

type CitizenDecision = {
  decisionId: string;
  optionId: string;
  infrastructureId: string;
  householdMemberId: string;
  effects: PlanningTask['effects'];
  outcome: string;
  committedAt: string;
};

type CitizenshipStatus = {
  enrolledAt: string;
  graceEndsAt: string | null;
  changesRemaining: number;
  politicalActionTaken: boolean;
  canChange: boolean;
  lockedReason: 'political-action' | 'change-used' | 'grace-expired' | null;
};

type DecisionCommitInput = {
  optionId: string;
  infrastructureId: string;
  householdMemberId: string;
};

type WorldEvent = {
  id: number;
  kind: string;
  headline: string;
  detail: string;
  location: string | null;
  occurredAt: string;
};

const fallbackNations: Nation[] = [
  {
    id: 'kindle',
    name: 'Kindle Republic',
    shortName: 'Kindle',
    government: 'Liberal democracy',
    economy: 'Market capitalism',
    currency: 'Spark (SPK) · free float',
    religion: 'Secular pluralism',
    capital: 'Forgehaven',
    population: '1.42m',
    treasury: 'SPK 86.4m',
    stability: 78,
    color: '#cf4b32',
    softColor: '#edc1b8',
    motto: 'Anyone can rise - and anyone can fall.',
    tradeStatus: 'Open exchange',
    position: { x: 85, y: 67 },
  },
  {
    id: 'confluence',
    name: 'The Confluence',
    shortName: 'Confluence',
    government: 'Single-party socialist state',
    economy: 'Socialist-oriented market',
    currency: 'Current (CUR) · managed band',
    religion: 'Registered faiths',
    capital: 'Meetwater',
    population: '1.16m',
    treasury: 'CUR 61.8m',
    stability: 83,
    color: '#2776a6',
    softColor: '#b7d4e5',
    motto: 'Many rivers, one current.',
    tradeStatus: 'Managed band',
    position: { x: 50, y: 88 },
  },
  {
    id: 'meridian',
    name: 'Meridian',
    shortName: 'Meridian',
    government: 'Party-state',
    economy: 'State capitalism with SEZs',
    currency: 'Gauge (GAU) · crawling peg',
    religion: 'State-supervised associations',
    capital: 'Steamgate',
    population: '1.87m',
    treasury: 'GAU 103.1m',
    stability: 86,
    color: '#a1639c',
    softColor: '#dec7dc',
    motto: 'Order today, prosperity tomorrow.',
    tradeStatus: 'SEZ convertibility',
    position: { x: 72, y: 82 },
  },
  {
    id: 'korund',
    name: 'Korund',
    shortName: 'Korund',
    government: 'Full communism; leader for life',
    economy: 'Central planning',
    currency: 'Labor Note (LN) + ration coupons',
    religion: 'State atheism',
    capital: 'Stonehearth',
    population: '1.31m',
    treasury: 'LN 58.2m',
    stability: 68,
    color: '#75654e',
    softColor: '#d3cabd',
    motto: 'Nobody falls through the stone.',
    tradeStatus: 'State bureau only',
    position: { x: 14, y: 45 },
  },
  {
    id: 'aurelle',
    name: 'Aurelle',
    shortName: 'Aurelle',
    government: 'Absolute hereditary monarchy',
    economy: 'Royal charters and fiefs',
    currency: 'Crown (CRN) · gold-backed',
    religion: 'Kinward Rite state church',
    capital: 'Highspire',
    population: '924k',
    treasury: 'CRN 74.6m',
    stability: 72,
    color: '#94afbf',
    softColor: '#d9e2e8',
    motto: "Win the crown's favor - or take the crown.",
    tradeStatus: 'Royal charter',
    position: { x: 72, y: 28 },
  },
  {
    id: 'ilmar',
    name: 'Ilmar Sanctum',
    shortName: 'Ilmar',
    government: 'Theocracy',
    economy: 'Endowment economy',
    currency: 'Prism (PRM) · Canon rules',
    religion: 'Lumen Canon theocracy',
    capital: 'Mirrorhall',
    population: '778k',
    treasury: 'PRM 48.9m',
    stability: 75,
    color: '#d3a72f',
    softColor: '#efe1af',
    motto: 'Every duty is a step toward the light.',
    tradeStatus: 'Clear Measure',
    position: { x: 28, y: 82 },
  },
  {
    id: 'hoarvale',
    name: 'Hoarvale',
    shortName: 'Hoarvale',
    government: 'Constitutional monarchy',
    economy: 'Coordinated market',
    currency: 'Rime (RIM) · inflation band',
    religion: 'Ceremonial Kinward establishment',
    capital: 'Rimehall',
    population: '1.09m',
    treasury: 'RIM 79.3m',
    stability: 81,
    color: '#45a7b8',
    softColor: '#bee0e5',
    motto: 'The Crown endures; governments answer to you.',
    tradeStatus: 'Open exchange',
    position: { x: 50, y: 20 },
  },
  {
    id: 'varkand',
    name: 'Varkand',
    shortName: 'Varkand',
    government: 'Military junta',
    economy: 'Arsenal command economy',
    currency: 'Ward (WRD) · hard peg',
    religion: 'Regulated tolerance',
    capital: 'Watchfast',
    population: '846k',
    treasury: 'WRD 52.6m',
    stability: 70,
    color: '#526b68',
    softColor: '#c5d0ce',
    motto: 'Order first. Everything else after.',
    tradeStatus: 'Alert-dependent',
    position: { x: 28, y: 28 },
  },
  {
    id: 'veldwood',
    name: 'Veldwood',
    shortName: 'Veldwood',
    government: 'Federal direct democracy',
    economy: 'Social democracy',
    currency: 'Bough (BGH) · Citizen Dividend',
    religion: 'Secular pluralism',
    capital: 'Ringhall',
    population: '1.04m',
    treasury: 'BGH 76.2m',
    stability: 84,
    color: '#5b8d42',
    softColor: '#c9dcbf',
    motto: 'Every voice, every season.',
    tradeStatus: 'Open exchange',
    position: { x: 14, y: 65 },
  },
  {
    id: 'fulmara',
    name: 'Fulmara',
    shortName: 'Fulmara',
    government: 'Mercantile oligarchic republic',
    economy: 'Chartered-company capitalism',
    currency: 'Charge (CHG) · shareholder bank',
    religion: 'Chartered pluralism',
    capital: 'Arcport',
    population: '1.22m',
    treasury: 'CHG 91.7m',
    stability: 74,
    color: '#6440a0',
    softColor: '#cbbde1',
    motto: 'Fortune is the franchise.',
    tradeStatus: 'Open exchange',
    position: { x: 86, y: 46 },
  },
];

function graceDeadlineLabel(value: string,formatTime:(value:string)=>string) {
  return formatTime(value);
}

function citizenshipRuleLabel(status: CitizenshipStatus | null,formatTime:(value:string)=>string) {
  if (!status) return 'One citizen · one nation';
  if (status.canChange && status.graceEndsAt) return `One free change available until ${graceDeadlineLabel(status.graceEndsAt,formatTime)}`;
  if (status.lockedReason === 'political-action') return 'Locked by your first political action';
  if (status.lockedReason === 'change-used') return 'Your one free change has been used';
  if (status.lockedReason === 'grace-expired') return 'The 48-hour grace period has ended';
  return 'One citizen · one nation';
}

const fallbackWorkOrders: WorkOrder[] = [
  { id: 'harvest', nationId: 'kindle', name: 'Support the savanna harvest', detail: '+480 food · resolves in 2h real · 1 game day', cost: 4 },
  { id: 'freight', nationId: 'kindle', name: 'Move a foundry convoy', detail: '+210 materials · resolves in 4h real · 2 game days', cost: 6 },
  { id: 'archive', nationId: 'kindle', name: 'Catalogue the civic archive', detail: '+95 knowledge · resolves in 3h real · 1.5 game days', cost: 3 },
  { id: 'orchard', nationId: 'kindle', name: 'Pick the savanna orchards', detail: '+3 fruit · resolves in 2h real · 1 game day', cost: 4 },
  { id: 'herding', nationId: 'kindle', name: 'Drive the grassland herds', detail: '+2 meat · resolves in 3h real · 1.5 game days', cost: 5 },
  { id: 'logging', nationId: 'kindle', name: 'Cut timber for the city', detail: '+3 wood · resolves in 4h real · 2 game days', cost: 6 },
];

const fallbackPlanningItems: PlanningTask[] = [
  {
    id: 'capacity',
    title: 'Commit Work Capacity',
    detail: 'Reserve 6 WC for the Forgehaven East harvest crews.',
    meta: '6 WC · before 20:00',
    effects: { capacity: -6, influence: 20, water: 4, stability: 1 },
    outcome: 'Harvest crews reinforce the intake before the storm, protecting tomorrow’s reserve.',
    infrastructureId: 'waterworks',
    householdMemberId: 'citizen',
  },
  {
    id: 'forum',
    title: 'Attend the district forum',
    detail: 'Hear arguments on the eastern waterworks proposal.',
    meta: 'Civic · 21:30',
    effects: { capacity: -2, influence: 80, water: 3, stability: 3 },
    outcome: 'The household joins the forum and keeps emergency repair funding open.',
    infrastructureId: 'council',
    householdMemberId: 'partner',
  },
  {
    id: 'ballot',
    title: 'Review the trade ballot',
    detail: 'Compare the open-corridor and licensed-market measures.',
    meta: 'Vote closes in 2d',
    effects: { capacity: 0, influence: 50, water: 1, stability: 2 },
    outcome: 'The household completes the trade review, improving the route for replacement pump parts.',
    infrastructureId: 'depot',
    householdMemberId: 'apprentice',
  },
];

const fallbackWorldEvents: WorldEvent[] = [
  { id: 1, occurredAt: 'Today · 20:00', headline: 'Example: harvest sign-up deadline', kind: 'Work', detail: 'Sample story: workers reserve energy for tomorrow’s savanna harvest. This is not an active job deadline.', location: 'Forgehaven' },
  { id: 2, occurredAt: 'Day 43 · 09:00', headline: 'District assembly session', kind: 'Civic', detail: 'The eastern waterworks proposal enters public debate.', location: 'Forgehaven East' },
  { id: 3, occurredAt: 'Day 45 · 18:00', headline: 'Trade corridor vote', kind: 'Ballot', detail: 'Citizens decide the Kindle-Confluence corridor mandate.', location: 'Kindle Assembly' },
];

const fallbackNationIds = fallbackNations.map(nation => nation.id);

function subscribeToLocation(onStoreChange: () => void) {
  const pathname = window.location.pathname;
  // These query-only entries belong to the game, not the framework's RSC router.
  // Restoring an RSC snapshot here remounts the citizen session and the viewport.
  if (!isSceneTraversal(window.history.state, pathname)) {
    window.history.replaceState(sceneHistoryState(window.history.state, pathname), '');
  }
  const onPopState = (event: PopStateEvent) => {
    if (isGamePopstate(pathname, window.location.pathname)) {
      event.stopImmediatePropagation();
      if (!isSceneTraversal(window.history.state, pathname)) window.history.replaceState(sceneHistoryState(window.history.state, pathname), '');
      window.dispatchEvent(new Event('harimu-scenechange'));
    } else onStoreChange();
  };
  window.addEventListener('popstate', onPopState, true);
  window.addEventListener('harimu-scenechange', onStoreChange);
  return () => { window.removeEventListener('popstate', onPopState, true); window.removeEventListener('harimu-scenechange', onStoreChange); };
}

function getLocationSearch() {
  return window.location.search;
}

function ClerkAccountControl({ accountExport = false }: { accountExport?: boolean }) {
  if (!clerkConfigured) return <span className="account-demo-label">Local demo</span>;

  return (
    <div className="account-control">
      <Show when="signed-out">
        <SignInButton mode="modal">
          <button className="account-sign-in" type="button">Sign in</button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <AccountMenu exportEnabled={accountExport} />
        <SupportPanel />
      </Show>
    </div>
  );
}

type CitizenSnapshot = {
  /** #872: present only when a flag-opened nation is playable for this account (nationPlayable). */
  openNations?: string[];
  flags?: { accountExport?: boolean; briefNotifications?: boolean; briefAssemblyBallot?: boolean; korundBriefRations?: boolean; market?: boolean; diplomaticHall?: boolean; mapOverlays?: boolean; armyMap?: boolean; civicRank?: boolean; kindleBudget?: boolean; enrollHomeCity?: boolean; brasswellPort?: boolean; dunmorrow?: boolean; corvelIsles?: boolean; vakkHarbor?: boolean; ruelWorks?: boolean; thessalyWells?: boolean; marrowMills?: boolean; daoWorks?: boolean; dunkarPass?: boolean; kindleNewspapers?: boolean; aurelleBroadsheets?: boolean; aurelleRanks?: boolean };
  civicRank?: CivicRank;
  rankBrag?: string; // #1600
  kindleLocal?: true; // #1613
  aurelleRank?: AurelleRank;
  householdHonors?: HouseholdHonor[]; // #1721: absent while the flag is off or the list is empty
  firstWeek?: { completed: string[] } | null;
  profile: {
    nationId: string | null;
    displayName: string | null;
    capacity: number;
    influence: number;
    standing: string;
    waterSecurity: number;
    wardStability: number;
    citizenship: CitizenshipStatus;
  } | null;
  plan: { horizon: PlanHorizon; note: string; completedIds: string[] } | null;
  decision: CitizenDecision | null;
  shifts: WorkShift[];
  /** #1047: productive shifts started in the current real day. Absent while the cap flag is off. */
  shiftDay?: { started: number; cap: number; resetsAt: string } | null;
  economy?: Economy;
  market?: MarketState;
  playerMarket?: PlayerMarketState;
  government?: GovernmentSnapshot | null;
  collectivePetitions?:CollectivePetitions|null;
  briefPetitions?: { id: string; title: string }[] | null; // #1694
  election?:ElectionSnapshot|null;
  assembly?: BriefAssemblySnapshot | null; // #1683: omitted while HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED is off
  /** #969: Kindle cycle start (epoch seconds). Present only while the top-bar countdown flag is on and the calendar is set. */
  cycleStartAt?: number;
  verification?: VerificationState;
  simulation?: SimulationState;
  aurellePlan?: AurellePlanView | null;
  korundPlan?: KorundPlanView | null;
  /** #490: Confluence Current. Absent when that wage ledger is off or this nation has none. */
  nationWorkPlan?: { walletMinor: number; currency: { code: string; name: string } } | null;
  confluencePriceBoard?: PriceBoard | null; // #487; absent = flag off or not allowlisted
  demoGovernment?: { period: number; counts: Record<string, number> };
  demoReceipts?: string[];
  demoStarterGranted?: boolean;
  /** #1324: #421 evacuation lines. Absent unless both war flags are on and this citizen was moved. */
  evacuation?: { lines: string[] } | null;
};

type EnrollmentReview = { nationId: string; expectedNationId: string | null };
const enrollmentReviewKey = (userId: string | null) => `harimu-enrollment-review-v1:${userId ?? 'anonymous'}`;
function readEnrollmentReview(userId: string | null): EnrollmentReview | null {
  try {
    const raw = window.sessionStorage.getItem(enrollmentReviewKey(userId));
    const review = raw ? JSON.parse(raw) : null;
    const known = (id: unknown) => typeof id === 'string' && fallbackNations.some(nation => nation.id === id);
    return review && known(review.nationId) && (review.expectedNationId === null || known(review.expectedNationId))
      ? { nationId: review.nationId, expectedNationId: review.expectedNationId } : null;
  } catch { return null; }
}
function writeEnrollmentReview(userId: string | null, review: EnrollmentReview | null) {
  try {
    const key = enrollmentReviewKey(userId);
    if (review) window.sessionStorage.setItem(key, JSON.stringify(review));
    else window.sessionStorage.removeItem(key);
  } catch { /* A review can still be completed with storage disabled. */ }
}

type CitizenSessionStatus = 'loading' | 'anonymous' | 'ready' | 'error';

// #533: Clerk's __client_uat cookie says whether a session exists before Clerk loads. The server snapshot is 'unknown', so hydration matches the server render.
const subscribeNever = () => () => {};
const readCookieHint = (): SignedInHint => readSignedInHint(() => document.cookie);
const serverSignedInHint = (): SignedInHint => 'unknown';

function ClerkCitizenSession({
  onHydrate,
  onStatus,
  onIdentity,
  onWelcomeBack,
  retryKey,
}: {
  onHydrate: (snapshot: CitizenSnapshot, requestedAtMs?: number) => void;
  onStatus: (status: CitizenSessionStatus) => void;
  onIdentity: (userId: string | null) => void;
  onWelcomeBack: (data: WelcomeBackData) => void;
  retryKey: number;
}) {
  const { isLoaded, user } = useUser();
  const userId = user?.id;

  useLayoutEffect(() => {
    if (!isLoaded) {
      onStatus('loading');
      return;
    }
    onIdentity(userId ?? null);
    if (!userId) {
      onStatus('anonymous');
      return;
    }
    const controller = new AbortController();
    onStatus('loading');

    async function loadCitizen() {
      try {
        const requestedAt = Date.now(); // #596: when this snapshot's request started
        const response = await fetchWithRetry('/api/citizen', { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          onStatus('error');
          return;
        }
        const snapshot = await response.json() as CitizenSnapshot;
        if (controller.signal.aborted) return;
        onHydrate(snapshot, requestedAt);
        onStatus('ready');
        void sendHeartbeat(controller.signal).then(data => { if (data && !controller.signal.aborted) onWelcomeBack(data); }); // #739: once per load; GET stays pure
      } catch (error) {
        if (!controller.signal.aborted && (error as Error).name !== 'AbortError') onStatus('error');
      }
    }

    void loadCitizen();
    return () => controller.abort();
  }, [isLoaded, onHydrate, onStatus, onIdentity, onWelcomeBack, userId, retryKey]);

  return null;
}

export default function Home() {
  const formatTime=useDisplayTimestamp();
  const [simulation, setSimulation] = useState<SimulationState | null>(null);
  const [evacuation, setEvacuation] = useState<readonly string[] | null>(null); // #1324
  const [worldAges, setWorldAges] = useState(false); // #1041: GET /api/world worldAges, from flagOn(HARIMU_UI_PACK)
  const [faithFestivalHud, setFaithFestivalHud] = useState(false); // #1048: GET /api/world faithFestivalHud, from flagOn(HARIMU_UI_PACK)
  const [walletOpen, setWalletOpen] = useState(false);
  const [neighborhoodList, setNeighborhoodList] = useState(false); // #1445: the old Neighborhood summary, only while talk is on
  // #252: the step for the next quality shift; ticket/questions come from the server (null ticket = local demo).
  const [qualityOrder, setQualityOrder] = useState<{ order: WorkOrder; ticket: string | null; questions: readonly QualityQuestion[] } | null>(null);
  const [aurellePlan, setAurellePlan] = useState<AurellePlanView | null>(null);
  const [aurelleCommand, setAurelleCommand] = useState<AurelleCommand | null>(null);
  const aurelleIntent = useRef<AurelleCommand | null>(null);
  const [korundPlan, setKorundPlan] = useState<KorundPlanView | null>(null);
  const [nationWorkPlan, setNationWorkPlan] = useState<CitizenSnapshot['nationWorkPlan']>(null);
  const [priceBoard, setPriceBoard] = useState<PriceBoard | null | undefined>(undefined); // #487: undefined renders nothing
  const [korundCommand, setKorundCommand] = useState<KorundCommand | null>(null);
  const korundIntent = useRef<KorundCommand | null>(null);
  const [worldNations, setWorldNations] = useState<Nation[]>(fallbackNations);
  const [openNations, setOpenNations] = useState<readonly string[] | undefined>(); // #872: from GET /api/citizen, only when a flag-opened nation is playable for this account
  const [availableWorkOrders, setAvailableWorkOrders] = useState<WorkOrder[]>(fallbackWorkOrders);
  const [availablePlanningItems, setAvailablePlanningItems] = useState<PlanningTask[]>(fallbackPlanningItems);
  const [worldEvents, setWorldEvents] = useState<WorldEvent[]>(fallbackWorldEvents);
  // Vinext supplies the request query during SSR and the matching hydration snapshot.
  // Our own store still owns query-only scene history after hydration.
  const frameworkSearch = useSearchParams()?.toString() ?? '';
  const getInitialSearch = useCallback(() => frameworkSearch ? `?${frameworkSearch}` : '', [frameworkSearch]);
  const rawLocationSearch = useSyncExternalStore(subscribeToLocation, getLocationSearch, getInitialSearch);
  // Old or hand-edited links may carry unknown or mismatched params (#90): render the cleaned scene.
  const locationSearch = normalizeSceneSearch(rawLocationSearch, fallbackNationIds, (nationId, cityId) => Boolean(cityForNation(nationId, cityId)));
  useEffect(() => {
    if (locationSearch === rawLocationSearch || window.location.search !== rawLocationSearch) return;
    window.history.replaceState(sceneHistoryState(window.history.state, window.location.pathname), '', `${window.location.pathname}${locationSearch}${window.location.hash}`);
    window.dispatchEvent(new Event('harimu-scenechange'));
  }, [locationSearch, rawLocationSearch]);
  const viewMode = sceneFromSearch(locationSearch);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('.enrollment-dialog')) return;
      const heading = document.getElementById('game-panel-title') ?? document.querySelector<HTMLElement>('main h1');
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [locationSearch]);
  const [selectedId, setSelectedId] = useState(() => nationFromSearch(locationSearch, fallbackNations.map(nation => nation.id), 'kindle'));
  const [nationFocusRevision, setNationFocusRevision] = useState(0);
  const [guestMode, setGuestMode] = useState(false);
  const [guestState, setGuestState] = useState(createGuestDemo);
  const [citizenNationId, setCitizenNationId] = useState<string | null>(null);
  const seededNationId = useRef<string | null>(null); // #411: the citizen nation the viewed nation was last seeded from
  const [citizenshipStatus, setCitizenshipStatus] = useState<CitizenshipStatus | null>(null);
  const [enrollmentExpectedNation, setEnrollmentExpectedNation] = useState<string | null>(null);
  const enrollmentLock = useRef(false);
  const [sessionRetry, setSessionRetry] = useState(0);
  const [reviewStorageKey, setReviewStorageKey] = useState(() => enrollmentReviewKey(null));
  const [firstVisitGuideOpen, setFirstVisitGuideOpen] = useState(true);
  const [firstVisitStage, setFirstVisitStage] = useState<FirstVisitStage>('arrival');
  const [shortlistIds, setShortlistIds] = useState<string[]>([]);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourFocusNation, setTourFocusNation] = useState<string | null>(null);
  const stopTour = useCallback(() => { setTourOpen(false); setTourFocusNation(null); }, []);
  const finishTour = useCallback(() => { setTourOpen(false); setTourFocusNation(null); setFirstVisitStage('government'); }, []);
  useEffect(() => {
    if (!tourOpen || viewMode === 'world') return;
    const frame = requestAnimationFrame(stopTour);
    return () => cancelAnimationFrame(frame);
  }, [tourOpen, viewMode, stopTour]);
  const [guideNow, setGuideNow] = useState(0);
  // First-week progress (#134): STUB store in this browser until server-side tracking (#135).
  const [weekDone, setWeekDone] = useState<{key:string;ids:string[]}>({key:'',ids:[]});
  const [serverWeekIds, setServerWeekIds] = useState<string[] | null>(null);
  const [welcomeBack, setWelcomeBack] = useState<WelcomeBackData | null>(null); // #739
  // #344: the server's market flag (HARIMU_ORDER_BOOK_ENABLED). Fails closed until the citizen snapshot says otherwise.
  const [marketFlag, setMarketFlag] = useState(false);
  const [hallFlag, setHallFlag] = useState(false); // #599
  const [accountExportFlag, setAccountExportFlag] = useState(false); // #1538
  const [briefNotificationsFlag, setBriefNotificationsFlag] = useState(false); // #1681
  const [briefAssemblyBallotFlag, setBriefAssemblyBallotFlag] = useState(false); // #1683
  const [korundBriefRationsFlag, setKorundBriefRationsFlag] = useState(false); // #1713
  const [briefPetitions, setBriefPetitions] = useState<{ id: string; title: string }[] | null>(null); // #1694
  const signedBriefPetitionIds = useRef(new Set<string>()); // #1710: ids signed this session, so a GET that started before a sign cannot restore them
  const [overlaysFlag, setOverlaysFlag] = useState(false); // #82
  const [armyMapFlag, setArmyMapFlag] = useState(false); // #738 slice 4: flags.armyMap
  const [civicRank, setCivicRank] = useState<CivicRank | null>(null); // #741
  const [rankBrag, setRankBrag] = useState<string | null>(null); // #1600
  const [kindleLocal, setKindleLocal] = useState(false); // #1613
  const [aurelleRank, setAurelleRank] = useState<AurelleRank | null>(null); // #1359
  const [householdHonors, setHouseholdHonors] = useState<HouseholdHonor[] | null>(null); // #1721
  const [budgetFlag, setBudgetFlag] = useState(false); // #811: HARIMU_KINDLE_BUDGET_VIEW_ENABLED, from the citizen snapshot
  const [kindleNewspapersFlag, setKindleNewspapersFlag] = useState(false); // #1465: HARIMU_KINDLE_NEWSPAPERS_ENABLED, from the citizen snapshot
  const [aurelleBroadsheetsFlag, setAurelleBroadsheetsFlag] = useState(false); // #1475: HARIMU_AURELLE_BROADSHEETS_ENABLED, from the citizen snapshot
  const [enrollHomeCity, setEnrollHomeCity] = useState(false); // #965: HARIMU_ENROLL_HOME_CITY_ENABLED, from the citizen snapshot
  const [pendingEnrollment, setPendingEnrollment] = useState<string | null>(null);
  const [enrollmentPending, setEnrollmentPending] = useState(false);
  const [enrollmentError, setEnrollmentError] = useState<string | null>(null);
  const [capacity, setCapacity] = useState(18);
  const [morningBriefOpen, setMorningBriefOpen] = useState(false);
  const [verification, setVerification] = useState<VerificationState | null>(null);
  const [election,setElection]=useState<ElectionSnapshot|null>(null);
  const [assembly, setAssembly] = useState<BriefAssemblySnapshot | null>(null); // #1683
  const [cycleStartAt, setCycleStartAt] = useState<number | null>(null); // #969
  const [collectivePetitions,setCollectivePetitions]=useState<CollectivePetitions|null>(null);
  const [governmentSnapshot, setGovernment] = useState<GovernmentSnapshot | null>(null);
  const [governmentError, setGovernmentError] = useState<string | null>(null);
  const [governmentPending, setGovernmentPending] = useState(false);
  const governmentIntent = useRef<{ topic: PetitionTopic; requestId: string } | null>(null);
  const [demoGovernment, setDemoGovernment] = useState({ period: 0, counts: {} as Record<string, number> });
  const [playerMarket, setPlayerMarket] = useState<PlayerMarketState | null>(null);
  const [playerCommand, setPlayerCommand] = useState<PlayerCommand | null>(null);
  const playerIntent = useRef<PlayerCommand | null>(null);
  const [market, setMarket] = useState<MarketState | null>(null);
  const marketIntent = useRef<MarketCommand | null>(null);
  const [marketCommand, setMarketCommand] = useState<MarketCommand | null>(null);
  const [demoReceipts, setDemoReceipts] = useState<string[]>([]);
  const [demoStarterGranted, setDemoStarterGranted] = useState(false);
  const [economy, setEconomy] = useState<Economy | null>(null);
  // #210, #626: the Clearing House kiosk opens with HARIMU_TESSERA_EXCHANGE_ENABLED (the registry reports it as kiosk.open), not with square purchases.
  const [kioskOpen, setKioskOpen] = useState(false);
  const kioskRules = useRef({ minTesseraMinor: 100, maxTesseraMinor: 10000, sparkPerTessera: 4 }); // replaced by the server's kiosk block

  useEffect(() => {
    if (!walletOpen) return;
    let live = true;
    fetch('/api/world/registry').then(r => r.ok ? r.json() as Promise<{ open?: boolean; kiosk?: { open?: boolean; sparkPerTessera: number; minTesseraMinor: number; maxTesseraMinor: number } } | null> : null).then((data) => { if (data?.kiosk) kioskRules.current = data.kiosk; if (live) setKioskOpen(data?.kiosk?.open === true); }).catch(() => { if (live) setKioskOpen(false); });
    return () => { live = false; };
  }, [walletOpen]);
  // #631: preview-only Tessera TEST faucet; the server reports it only when HARIMU_TEST_FAUCET_ENABLED and the preview marker are both on (production answers 404, so nothing shows).
  const [testFaucet, setTestFaucet] = useState<{ grantMinor: number; granted: boolean } | null>(null);
  useEffect(() => {
    if (!walletOpen) return;
    let live = true;
    fetch('/api/test-faucet').then(r => r.ok ? r.json() as Promise<{ available?: boolean; grantMinor: number; granted: boolean } | null> : null).then(data => { if (live) setTestFaucet(data?.available === true ? { grantMinor: data.grantMinor, granted: data.granted } : null); }).catch(() => { if (live) setTestFaucet(null); });
    return () => { live = false; };
  }, [walletOpen]);
  // #466: earned-Tessera reward kiosk; HARIMU_TESSERA_REWARDS_ENABLED off is a 404 on the route, so nothing shows (earn-only: no purchase or exchange UI).
  const [rewardsView, setRewardsView] = useState<Omit<WalletRewards, 'claim'> | null>(null);
  const fetchRewards = async () => { try { const response = await fetch('/api/tessera/rewards'); return response.ok ? await response.json() as Omit<WalletRewards, 'claim'> : null; } catch { return null; } };
  useEffect(() => {
    if (!walletOpen) return;
    let live = true;
    fetchRewards().then(view => { if (live) setRewardsView(view); });
    return () => { live = false; };
  }, [walletOpen]);
  const claimReward = async (entryId: string): Promise<string | null> => {
    try {
      const response = await fetch('/api/tessera/rewards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'claim', entryId, requestId: crypto.randomUUID() }) });
      const data = await response.json() as { error?: string; replay?: true; amountMinor?: number };
      if (!response.ok) return data.error ?? 'The reward could not be claimed right now. Try again.';
      if (!data.replay) setEconomy(current => current && { ...current, tesseraMinor: (current.tesseraMinor ?? 0) + (data.amountMinor ?? 0) });
      const view = await fetchRewards(); if (view) setRewardsView(view); // a failed refetch keeps the previous view
      return null;
    } catch { return 'The reward could not be claimed right now. Try again.'; }
  };
  const claimTestFaucet = async (): Promise<string | null> => {
    try {
      const response = await fetch('/api/test-faucet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'claim' }) });
      const data = await response.json() as { error?: string; tesseraMinor?: number };
      if (!response.ok) return data.error ?? 'The test faucet is not available.';
      setEconomy(current => current && { ...current, tesseraMinor: data.tesseraMinor ?? current.tesseraMinor });
      setTestFaucet(current => current && { ...current, granted: true });
      return null;
    } catch { return 'The test faucet is not available.'; }
  };
  const buyTessera = async (tesseraMinor: number): Promise<string | null> => {
    try {
      const response = await fetchIdempotent(fetch, '/api/world/registry', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'buy-tessera', tesseraMinor, requestId: crypto.randomUUID() }) });
      const data = await response.json() as { error?: string; reason?: string; sparkMinor?: number; tesseraMinor?: number };
      if (!response.ok) {
        // #210 follow-up: Content's #325 refusal copy, values pre-formatted with units; the server message stays the fallback.
        const rules = kioskRules.current;
        return kioskRefusal(data.reason, { amount: tsr(tesseraMinor), cost: spk(Math.ceil(tesseraMinor * rules.sparkPerTessera)), min: tsr(rules.minTesseraMinor), max: tsr(rules.maxTesseraMinor) }) ?? data.error ?? kioskClosed;
      }
      setEconomy(current => current && { ...current, walletMinor: data.sparkMinor ?? current.walletMinor, tesseraMinor: data.tesseraMinor ?? current.tesseraMinor });
      return null;
    } catch { return kioskClosed; }
  };
  const [workShifts, setWorkShifts] = useState<WorkShift[]>([]);
  const [shiftDay, setShiftDay] = useState<{ started: number; cap: number; resetsAt: string } | null>(null); // #1047
  const [workPending, setWorkPending] = useState(false);
  const [workError, setWorkError] = useState<string | null>(null);
  const workLock = useRef(false);
  const [demoLoaded, setDemoLoaded] = useState(false);
  const hasActiveShift = workShifts.some((shift) => !shift.claimedAt);
  const [dockNow, setDockNow] = useState(() => Date.now());
  const activeCompletesAt = workShifts.find((shift) => !shift.claimedAt)?.completesAt;
  // Re-render the jobs dock when the active shift reaches its deadline (#54).
  useEffect(() => {
    if (!activeCompletesAt) return;
    const wait = Date.parse(activeCompletesAt) - Date.now();
    const timer = window.setTimeout(() => setDockNow(Date.now()), Math.min(Math.max(0, wait + 250), 2147483647));
    return () => window.clearTimeout(timer);
  }, [activeCompletesAt]);
  const dockStatus = (order: { id: string; name: string; cost: number }) => { const status = workOrderDockStatus(order, workShifts, capacity, dockNow); return status ? ` · ${status}` : ''; };
  const [deadlineConfirmedId, setDeadlineConfirmedId] = useState<string | null>(null);
  const [snapshotRequestedAt, setSnapshotRequestedAt] = useState<number | null>(null); // #596: when the request behind the shift list started
  const runWorkRef = useRef<((action: 'refresh-work') => Promise<void>) | null>(null);
  const [influence, setInfluence] = useState(1240);
  const [waterSecurity, setWaterSecurity] = useState(71);
  const [wardStability, setWardStability] = useState(86);
  const [recentAction, setRecentAction] = useState<string | null>(null);
  // Success notices only surface if the player is still in the view where the action began.
  const announce = (origin: string, text: string) => setRecentAction(typeof window === 'undefined' || !window.location || sceneFromSearch(window.location.search) === origin ? text : null);
  const [horizon, setHorizon] = useState<PlanHorizon>('week');
  const [completedPlanIds, setCompletedPlanIds] = useState<string[]>(['capacity']);
  const [planSaved, setPlanSaved] = useState(false);
  const [planNote, setPlanNote] = useState('Ask the forum how the eastern waterworks will affect Forgehaven East.');
  const [committedDecision, setCommittedDecision] = useState<CitizenDecision | null>(null);
  const [decisionPending, setDecisionPending] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [citizenSessionStatus, setCitizenSessionStatus] = useState<CitizenSessionStatus>(
    clerkConfigured ? 'loading' : 'anonymous',
  );

  // #533: what the browser knows about a signed-in session before Clerk loads (Clerk's __client_uat cookie), and a timeout so a stalled Clerk or /api/citizen never holds the top bar forever.
  const citizenIdentity = useRef<string | null>(null);
  const citizenEpoch = useRef(0);
  const [citizenSessionKey, setCitizenSessionKey] = useState(0);
  const signedHint = useSyncExternalStore(subscribeNever, readCookieHint, serverSignedInHint);
  const [holdExpiredFor, setHoldExpiredFor] = useState<string | null>(null);
  const sessionLoading = clerkConfigured && citizenSessionStatus === 'loading';
  const holdEpisode = `${citizenSessionKey}:${sessionRetry}`;
  const holdExpired = holdExpiredFor === holdEpisode;
  useEffect(() => {
    if (!sessionLoading) return;
    const timer = window.setTimeout(() => setHoldExpiredFor(holdEpisode), identityHoldTimeoutMs);
    return () => window.clearTimeout(timer);
  }, [sessionLoading, holdEpisode]);
  const [cityAccount, setCityAccount] = useState<{key:number;value:CityLocation & {presence:{cityId:string;present:number}[];coResidents?:CoResident[];tierName?:string;districtSlots?:number;unlocks?:string[];festivalNote?:string;populationNote?:string;specialtyRole?:string;specialtyNote?:string;captureNote?:string;civicUnitNote?:string;importsNote?:string;seaLanesNote?:string;governorNote?:string;governorAi?:boolean;spaWcNote?:string;hearthNightNote?:string;hearthNightNextAt?:number;grandRegattaNote?:string;grandRegattaNextAt?:number;festivalHostNote?:string;festivalHostNextAt?:number;foundationTruce?:{label:string;notice:string;endsAt:number;proposal?:true};captureHistory?:{heldBy:string;capturedFrom:string;capturedAt:number;treatyReturn?:{returnedTo:string;returnedAt:number}}}} | null>(null);
  const [cityError, setCityError] = useState('');
  const [cityRetry, setCityRetry] = useState(0);
  const [cityTravelPending, setCityTravelPending] = useState(false);
  const cityTravelLock = useRef(false);
  useEffect(() => {
    if (!clerkConfigured || citizenSessionStatus !== 'ready' || !citizenNationId) return;
    const controller = new AbortController();
    const epoch = citizenEpoch.current;
    const loadCity = async () => {
      try {
        const response = await fetch('/api/city', {cache:'no-store',signal:controller.signal});
        const value = await response.json() as CityLocation & {presence:{cityId:string;present:number}[];coResidents?:CoResident[];tierName?:string;districtSlots?:number;unlocks?:string[];festivalNote?:string;populationNote?:string;specialtyRole?:string;specialtyNote?:string;captureNote?:string;civicUnitNote?:string;importsNote?:string;seaLanesNote?:string;governorNote?:string;governorAi?:boolean;spaWcNote?:string;hearthNightNote?:string;hearthNightNextAt?:number;grandRegattaNote?:string;grandRegattaNextAt?:number;festivalHostNote?:string;festivalHostNextAt?:number;foundationTruce?:{label:string;notice:string;endsAt:number;proposal?:true};captureHistory?:{heldBy:string;capturedFrom:string;capturedAt:number;treatyReturn?:{returnedTo:string;returnedAt:number}};error?:string};
        if (controller.signal.aborted || epoch !== citizenEpoch.current) return;
        if (!response.ok || value.nationId !== citizenNationId || !cityForNation(value.nationId,value.currentCityId)) throw Error(value.error ?? 'City account unavailable.');
        setCityAccount({key:citizenSessionKey,value}); setCityError('');
      } catch (error) { if (!controller.signal.aborted && epoch === citizenEpoch.current) setCityError(error instanceof Error ? error.message : 'City account unavailable.'); }
    };
    void loadCity();
    const timer = viewMode === 'country' ? setInterval(() => { if (!document.hidden) void loadCity(); },15000) : undefined;
    return () => { controller.abort(); if (timer) clearInterval(timer); };
  }, [citizenSessionStatus,citizenNationId,citizenSessionKey,cityRetry,viewMode]);
  const currentCityAccount = cityAccount?.key === citizenSessionKey && cityAccount.value.nationId === citizenNationId ? cityAccount.value : null;
  useEffect(() => { noteDistrictSlots(currentCityAccount?.currentCityId, currentCityAccount?.districtSlots); if (placeNavEnabled()) window.dispatchEvent(new Event('harimu-scenechange')); }, [currentCityAccount?.currentCityId, currentCityAccount?.districtSlots]);
  const persistIntents = useCallback(() => {
    if (!clerkConfigured || !citizenIdentity.current) return;
    try { writeCitizenIntents(window.sessionStorage, citizenIdentity.current, {
      market: marketIntent.current, player: playerIntent.current, government: governmentIntent.current,
    }); } catch { /* Storage may be disabled; preserve in-memory retry. */ }
  }, []);
  const changeCitizenIdentity = useCallback((userId: string | null) => {
    if (citizenIdentity.current === userId) return;
    const previousUserId = citizenIdentity.current;
    const review = userId ? readEnrollmentReview(userId) ?? (previousUserId === null ? readEnrollmentReview(null) : null) : null;
    writeEnrollmentReview(null, null);
    if (userId && review) writeEnrollmentReview(userId, review);
    citizenIdentity.current = userId;
    setReviewStorageKey(enrollmentReviewKey(userId));
    setGuestMode(false);
    setGuestState(createGuestDemo());
    citizenEpoch.current++;
    setCitizenSessionKey(value => value + 1);
    cityTravelLock.current = false; setCityTravelPending(false); setCityAccount(null); setCityError('');
    workLock.current = false; enrollmentLock.current = false; setEnrollmentExpectedNation(review?.expectedNationId ?? null);
    setCitizenNationId(null); seededNationId.current = null; setCitizenshipStatus(null); setPendingEnrollment(review?.nationId ?? null); setEvacuation(null);
    setCapacity(0); setInfluence(0); setWaterSecurity(0); setWardStability(0);
    setEconomy(null); setRewardsView(null); setMarket(null); setPlayerMarket(null); setGovernment(null); setCollectivePetitions(null);setBriefPetitions(null);signedBriefPetitionIds.current.clear();setElection(null); setAssembly(null); setCycleStartAt(null); setVerification(null); setWorkShifts([]); setShiftDay(null);
    setAurellePlan(null); aurelleIntent.current = null; setAurelleCommand(null);
    setKorundPlan(null); korundIntent.current = null; setKorundCommand(null); setNationWorkPlan(null); setHouseholdHonors(null);
    setPlanNote(''); setCompletedPlanIds([]); setPlanSaved(false); setHorizon('week'); setCommittedDecision(null);
    setRecentAction(null); setWorkError(null); setGovernmentError(null); setDecisionError(null); setEnrollmentError(null);
    setWorkPending(false); setGovernmentPending(false); setDecisionPending(false); setEnrollmentPending(false);
    let saved: ReturnType<typeof readCitizenIntents> = null;
    try { saved = userId ? readCitizenIntents(window.sessionStorage, userId) : null; } catch { /* Disabled session storage. */ }
    marketIntent.current = saved?.market ?? null; playerIntent.current = saved?.player ?? null;
    governmentIntent.current = saved?.government ?? null;
    setMarketCommand(marketIntent.current); setPlayerCommand(playerIntent.current);
    try {
      const raw = userId ? window.sessionStorage.getItem(`harimu-korund-intent-v1:${userId}`) : null;
      const command = raw ? JSON.parse(raw) : null;
      if (command && ['korund-start-work', 'korund-claim-work', 'korund-redeem-ration', 'korund-household-meal','korund-join-ration-queue','korund-cancel-ration-queue','korund-redeem-coupon'].includes(command.action)
        && typeof command.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(command.requestId)
        && (command.action !== 'korund-cancel-ration-queue' || typeof command.queueId === 'string') && (command.action !== 'korund-redeem-coupon' || command.coupon === 'clothing' || command.coupon === 'goods') && (command.action !== 'korund-claim-work' || typeof command.shiftId === 'string')) {
        korundIntent.current = command; setKorundCommand(command);
      }
    } catch { /* Storage recovery is best-effort. */ }
    try {
      const raw = userId ? window.sessionStorage.getItem(`harimu-aurelle-intent-v1:${userId}`) : null;
      const command = raw ? JSON.parse(raw) : null;
      if (command && ['aurelle-start-work', 'aurelle-claim-work', 'aurelle-buy-food', 'aurelle-household-meal'].includes(command.action)
        && typeof command.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(command.requestId)
        && (command.action !== 'aurelle-claim-work' || typeof command.shiftId === 'string')) {
        aurelleIntent.current = command; setAurelleCommand(command);
      }
    } catch { /* Storage recovery is best-effort. */ }
  }, []);

  useEffect(() => {
    if (citizenIdentity.current) return;
    const review = readEnrollmentReview(null);
    if (review) queueMicrotask(() => {
      if (citizenIdentity.current) return;
      setPendingEnrollment(review.nationId);
      setEnrollmentExpectedNation(review.expectedNationId);
    });
  }, []);

  function closeEnrollmentReview() {
    writeEnrollmentReview(citizenIdentity.current, null);
    setPendingEnrollment(null);
  }

  const selected = useMemo(
    () => worldNations.find(nation => nation.id === nationFromSearch(locationSearch, worldNations.map(item => item.id), selectedId)) ?? worldNations[0],
    [locationSearch, selectedId, worldNations],
  );
  const citizenNation = worldNations.find((nation) => nation.id === citizenNationId);
  const kindleBudget = useKindleBudget(clerkConfigured && budgetFlag && citizenNation?.id === 'kindle'); // #811: ledger treasury for the card and the Nation panel
  const identityHoldNow = identityHold(locationSearch, fallbackNationIds, sessionLoading, Boolean(citizenNation), signedHint, holdExpired);
  const weekStoreKey = citizenNationId && citizenshipStatus?.enrolledAt ? `${citizenNationId}:${citizenshipStatus.enrolledAt}` : '';
  // Load progress when the citizen key changes (adjust-state-during-render). Signed-in citizens use server progress (#135); the local demo keeps the browser stub.
  const weekProgressStore = clerkConfigured ? serverFirstWeekProgressStore(serverWeekIds) : stubFirstWeekProgressStore();
  if (weekStoreKey && weekDone.key !== weekStoreKey) setWeekDone({key:weekStoreKey,ids:weekProgressStore.load(weekStoreKey)});
  const demoGovernmentSnapshot = useMemo(() => citizenNation ? simulateGovernment({
    nationId: citizenNation.id, availableBudgetMinor: 100000,
    foodSecurity: (economy?.inventory.find((entry) => entry.item === 'food')?.quantity ?? 0) >= 2 ? 100 : 0,
    petitionCounts: demoGovernment.counts,
  }) : null, [citizenNation, economy, demoGovernment]);
  const government = clerkConfigured ? governmentSnapshot : demoGovernmentSnapshot;
  const pendingNation = worldNations.find((nation) => nation.id === pendingEnrollment);
  useEffect(() => {
    if (!canReadSharedWorld(clerkConfigured, citizenSessionStatus)) return;
    const controller = new AbortController();

    async function loadWorld() {
      const response = await fetch('/api/world', { signal: controller.signal });
      if (!response.ok) return;
      const data = await response.json() as {
        nations: Nation[];
        workOrders: WorkOrder[];
        planningTasks: PlanningTask[];
        worldEvents: WorldEvent[];
        simulation?: SimulationState;
        worldAges?: boolean;
        faithFestivalHud?: boolean;
      };
      if (data.nations.length) setWorldNations(data.nations);
      if (data.workOrders.length) setAvailableWorkOrders(data.workOrders);
      if (data.planningTasks.length) setAvailablePlanningItems(data.planningTasks);
      if (data.worldEvents.length) setWorldEvents(data.worldEvents);
      if (data.simulation) setSimulation(data.simulation);
      setWorldAges(data.worldAges === true);
      setFaithFestivalHud(data.faithFestivalHud === true);
    }

    void loadWorld().catch(() => { /* Keep the existing public snapshot when unavailable. */ });
    return () => controller.abort();
  }, [citizenSessionStatus]);

  /** #487: collect a generic-ledger (lib/nation-work.ts) shift, e.g. Confluence's CUR job. Idempotent per shift, so a dropped request is retried as-is. */
  async function claimNationShift(shiftId: string) {
    if (workLock.current || !clerkConfigured) return;
    workLock.current = true; setWorkPending(true); setWorkError(null);
    try {
      const response = await fetchIdempotent(fetch, '/api/citizen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'nation-claim-work', shiftId }) });
      const result = await response.json() as { error?: string; shifts?: WorkShift[]; capacity?: number; nationWorkPlan?: CitizenSnapshot['nationWorkPlan'] };
      if (result.shifts) setWorkShifts(result.shifts);
      if ('nationWorkPlan' in result) setNationWorkPlan(result.nationWorkPlan ?? null);
      if (typeof result.capacity === 'number') setCapacity(result.capacity);
      if (!response.ok) setWorkError(result.error ?? 'Your shift could not be collected. Try again.');
    } catch { setWorkError('Your shift could not be collected. Try again.'); }
    finally { workLock.current = false; setWorkPending(false); }
  }
  async function runWork(action: 'commit-work' | 'claim-work' | 'refresh-work', order?: WorkOrder, shiftId?: string, quality?: QualityInput) {
    if (enrollmentLock.current) return;
    if (clerkConfigured && citizenSessionStatus !== 'ready') return;
    const epoch = citizenEpoch.current;
    if (workLock.current || !citizenNation) return;
    if (action === 'commit-work' && citizenNation.id !== 'kindle') return;
    if (action !== 'refresh-work' && (korundIntent.current || aurelleIntent.current || marketIntent.current || playerIntent.current)) return;
    if (action === 'commit-work' && (!order || hasActiveShift || capacity < order.cost)) return;
    workLock.current = true;
    setWorkPending(true);
    setWorkError(null);
    try {
      if (clerkConfigured) {
        const init: RequestInit = {
          method: action === 'refresh-work' ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' },
          body: action === 'refresh-work' ? undefined : JSON.stringify({ action, workOrderId: order?.id, shiftId, quality }),
        };
        const requestedAt = Date.now();
        // Claims and refreshes are idempotent, so a dropped or slow request is retried as-is (#53).
        // Starting a shift has no request id, so it is never retried automatically.
        const response = action === 'commit-work' ? await fetch('/api/citizen', init) : await fetchIdempotent(fetch, '/api/citizen', init);
        const result = await response.json() as { error?: string; shifts?: WorkShift[]; shiftDay?: { started: number; cap: number; resetsAt: string } | null; capacity?: number; economy?: Economy; market?: MarketState; playerMarket?: PlayerMarketState; government?: GovernmentSnapshot | null; simulation?: SimulationState; korundPlan?: KorundPlanView | null; aurellePlan?: AurellePlanView | null; nationWorkPlan?: CitizenSnapshot['nationWorkPlan']; profile?: CitizenSnapshot['profile'] };
      if (epoch !== citizenEpoch.current) return;
        if (result.simulation) setSimulation(result.simulation);
        if ('korundPlan' in result) setKorundPlan(result.korundPlan ?? null);
        if ('aurellePlan' in result) setAurellePlan(result.aurellePlan ?? null);
        if ('nationWorkPlan' in result) setNationWorkPlan(result.nationWorkPlan ?? null);
        if (result.shifts) { setWorkShifts(result.shifts); setSnapshotRequestedAt(requestedAt); }
        if ('shiftDay' in result) setShiftDay(result.shiftDay ?? null);
        if (result.economy) setEconomy(result.economy);
        if (result.market) setMarket(result.market);
        if (result.playerMarket) setPlayerMarket(result.playerMarket);
        if ('government' in result) setGovernment(result.government ?? null);
        if (result.profile) setCapacity(result.profile.capacity);
        if (typeof result.capacity === 'number') setCapacity(result.capacity);
        if (!response.ok) {
          setWorkError(result.error ?? 'Your shift could not be recorded. Try again to recover its saved state.');
          return;
        }
      } else {
        // Local demo only; authenticated play is persisted by the server.
        if (action === 'refresh-work') {
          const refreshedAt = new Date().getTime();
          if (economy && refreshedAt >= Date.parse(economy.nextRecoveryAt)) {
            const periods = 1 + Math.floor((refreshedAt - Date.parse(economy.nextRecoveryAt)) / (recoverySeconds * 1000));
            setCapacity((current) => Math.min(maximumCapacity, current + periods * maximumCapacity));
            setEconomy({ ...economy, nextRecoveryAt: new Date(Date.parse(economy.nextRecoveryAt) + periods * recoverySeconds * 1000).toISOString() });
          }
        } else if (action === 'commit-work' && order) {
          const rule = shiftRules[order.id];
          if (!rule) throw new Error('Work order unavailable.');
          const startedAt = new Date().toISOString();
          // Local demo has no server and no answer key, so it never grades: every demo shift pays the base reward.
          void quality;
          const demoReward = rewards[order.id];
          setWorkShifts((current) => [{ id: crypto.randomUUID(), workOrderId: order.id, orderName: order.name,
            output: rule.output, capacitySpent: order.cost, startedAt,
            wageMinor: demoReward?.wageMinor, rewardItem: demoReward?.item, rewardQuantity: demoReward?.quantity,
            completesAt: new Date(Date.now() + rule.hours * 3600000).toISOString(), claimedAt: null }, ...current]);
          setCapacity((current) => current - order.cost);
        } else {
          const eligible = workShifts.find((shift) => shift.id === shiftId && !shift.claimedAt && Date.parse(shift.completesAt) <= Date.now());
          if (eligible && economy) {
            const item = eligible.rewardItem;
            const inventory = economy.inventory.filter((entry) => entry.item !== item);
            if (item) inventory.push({ item, quantity: (economy.inventory.find((entry) => entry.item === item)?.quantity ?? 0) + (eligible.rewardQuantity ?? 0) });
            setEconomy({ ...economy, walletMinor: economy.walletMinor + withholdIncomeTax(eligible.wageMinor ?? 0, economy.incomeTaxPercent ?? 0).netMinor, inventory });
          }
          setWorkShifts((current) => current.map((shift) => shift.id === shiftId
            && !shift.claimedAt && Date.parse(shift.completesAt) <= Date.now()
            ? { ...shift, claimedAt: new Date().toISOString() } : shift));
        }
      }
      announce(viewMode, action === 'commit-work'
        ? `Shift started: ${order?.name}. Work continues while you are away.`
        : action === 'refresh-work' ? 'Citizen account refreshed.' : 'Shift settled: wages and goods recorded in your citizen account.');
    } catch {
      if (epoch !== citizenEpoch.current) return;
      setWorkError('Connection interrupted. Retry to recover your saved shift.');
    } finally {
      if (epoch !== citizenEpoch.current) return;
      workLock.current = false;
      setWorkPending(false);
    }
  }

  useEffect(() => { runWorkRef.current = (action) => runWork(action); });

  async function runMarket(command: MarketCommand) {
    if (clerkConfigured && citizenSessionStatus !== 'ready') return;
    const epoch = citizenEpoch.current;
    if (workLock.current || korundIntent.current || aurelleIntent.current || citizenNation?.id !== 'kindle' || !economy || !market) return;
    if (playerIntent.current || !validMarketCommand(command) || (marketIntent.current && marketIntent.current.requestId !== command.requestId)) return;
    marketIntent.current = command; persistIntents();
    workLock.current = true;
    setWorkPending(true);
    setWorkError(null);
    setMarketCommand(command);
    try {
      if (clerkConfigured) {
        const response = await fetch('/api/citizen', { method: 'POST',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
        const result = await response.json() as { error?: string; economy?: Economy; market?: MarketState; playerMarket?: PlayerMarketState; capacity?: number };
      if (epoch !== citizenEpoch.current) return;
        if (response.status >= 500) throw new Error('Server response needs confirmation.');
        if (response.ok && (!result.economy || !result.market || typeof result.capacity !== 'number')) throw new Error('Incomplete transaction response.');
        if (result.economy) setEconomy(result.economy);
        if (result.market) setMarket(result.market);
        if (result.playerMarket) setPlayerMarket(result.playerMarket);
        if (typeof result.capacity === 'number') setCapacity(result.capacity);
        if (!response.ok) {
          setWorkError(result.error ?? 'Transaction refused. Refresh your account and check balances.');
          marketIntent.current = null; persistIntents(); setMarketCommand(null);
          return;
        }
      } else if (!demoReceipts.includes(command.requestId)) {
        const item = command.action === 'household-meal' ? 'food' : command.item!;
        const owned = economy.inventory.find((entry) => entry.item === item)?.quantity ?? 0;
        const next = { ...economy, inventory: economy.inventory.filter((entry) => entry.item !== item) };
        if (command.action === 'household-meal') {
          const now = new Date().getTime();
          if (owned < 2 || capacity >= 24 || (market.mealReadyAt && Date.parse(market.mealReadyAt) > now)) {
            setWorkError('Check food, capacity and the household meal timer.'); marketIntent.current = null; persistIntents(); setMarketCommand(null); return;
          }
          next.inventory.push({ item, quantity: owned - 2 });
          setCapacity((current) => Math.min(24, current + 4));
          setMarket({ ...market, mealReadyAt: new Date(now + recoverySeconds * 1000).toISOString() });
        } else {
          const quote = market.quotes.find((entry) => entry.item === item);
          const quantity = command.quantity!;
          if (!quote || (command.side === 'buy' ? economy.walletMinor < quote.buyMinor * quantity || quote.stock < quantity
            : owned < quantity || market.merchantCashMinor < quote.sellMinor * quantity)) {
            setWorkError('Not enough funds or goods for this trade.'); marketIntent.current = null; persistIntents(); setMarketCommand(null); return;
          }
          const cash = command.side === 'buy' ? -quote.buyMinor * quantity : quote.sellMinor * quantity;
          const goods = command.side === 'buy' ? quantity : -quantity;
          next.walletMinor += cash;
          next.inventory.push({ item, quantity: owned + goods });
          setMarket({ ...market, merchantCashMinor: market.merchantCashMinor - cash,
            quotes: market.quotes.map((entry) => entry.item === item ? { ...entry, stock: entry.stock - goods } : entry) });
        }
        setEconomy(next);
        setDemoReceipts((current) => [...current, command.requestId]);
      }
      marketIntent.current = null; persistIntents(); setMarketCommand(null);
      announce(viewMode, command.action === 'household-meal'
        ? 'Household fed: 2 food consumed, up to 4 Work Capacity restored.' : `Market ${command.side}: ${command.quantity} ${command.item} settled.`);
    } catch {
      if (epoch !== citizenEpoch.current) return;
      setWorkError(command.action === 'household-meal'
        ? 'Connection interrupted. Retry the household meal to confirm its saved result.'
        : 'Connection interrupted. Retry the previous transaction to confirm its saved result.');
    } finally {
      if (epoch !== citizenEpoch.current) return;
      workLock.current = false;
      setWorkPending(false);
    }
  }

  async function runPlayerCommand(command: PlayerCommand) {
    if (korundIntent.current || aurelleIntent.current) return;
    if (citizenNation?.id !== 'kindle') return;
    if (clerkConfigured && citizenSessionStatus !== 'ready') return;
    const epoch = citizenEpoch.current;
    if (!clerkConfigured || workLock.current || !citizenNation || !validPlayerCommand(command)
      || (playerIntent.current && playerIntent.current.requestId !== command.requestId) || marketIntent.current) return;
    playerIntent.current = command; persistIntents();
    workLock.current = true;
    setWorkPending(true); setWorkError(null); setPlayerCommand(command);
    try {
      const response = await fetch('/api/citizen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
      const result = await response.json() as { error?: string; economy?: Economy; playerMarket?: PlayerMarketState };
      if (epoch !== citizenEpoch.current) return;
      if (response.status >= 500 || (response.ok && (!result.economy || !result.playerMarket))) throw new Error('Response needs confirmation.');
      if (result.economy) setEconomy(result.economy);
      if (result.playerMarket) setPlayerMarket(result.playerMarket);
      playerIntent.current = null; persistIntents(); setPlayerCommand(null);
      if (!response.ok) { setWorkError(result.error ?? 'Listing action refused. Refresh your account.'); return; }
      announce(viewMode, command.action === 'create-listing' ? 'Citizen listing created: goods reserved.'
        : command.action === 'buy-listing' ? 'Citizen purchase settled: payment and goods transferred.' : 'Listing cancelled: reserved goods returned.');
    } catch {
      if (epoch !== citizenEpoch.current) return;
      setWorkError('Connection interrupted. Retry the previous listing action to confirm its saved result.');
    } finally {
      if (epoch !== citizenEpoch.current) return; workLock.current = false; setWorkPending(false); }
  }

  async function petitionGovernment(topic: PetitionTopic) {
    if (clerkConfigured && !verification?.countedActionsEligible) { setGovernmentError(verification?.reason ?? 'Checking civic eligibility.'); return; }
    if (clerkConfigured && citizenSessionStatus !== 'ready') return;
    const epoch = citizenEpoch.current;
    if (workLock.current || !citizenNation || !government || marketIntent.current || playerIntent.current || korundIntent.current || aurelleIntent.current) return;
    if (governmentIntent.current && governmentIntent.current.topic !== topic) {
      setGovernmentError(`Retry the previous ${governmentIntent.current.topic} petition before choosing another topic.`); return;
    }
    const intent = governmentIntent.current ?? { topic, requestId: crypto.randomUUID() };
    governmentIntent.current = intent; persistIntents();
    workLock.current = true; setGovernmentPending(true); setGovernmentError(null);
    try {
      if (clerkConfigured) {
        const response = await fetch('/api/citizen', { method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ action:'government-petition', ...intent }) });
        const result = await response.json() as { error?:string; government?:GovernmentSnapshot|null; citizenship?:CitizenshipStatus; verification?:VerificationState };
      if (epoch !== citizenEpoch.current) return;
        if (response.status >= 500 || (response.ok && !result.citizenship)) throw new Error('Petition response needs confirmation.');
        governmentIntent.current = null; persistIntents();
        if (result.verification) setVerification(result.verification);
        if (!response.ok) { setGovernmentError(result.error ?? 'Petition refused.'); return; }
        setGovernment(result.government ?? null);
        if (result.citizenship) setCitizenshipStatus(result.citizenship);
      } else {
        const period = Math.floor(new Date().getTime()/86400000)*86400;
        if (demoGovernment.period === period) { governmentIntent.current=null; persistIntents(); setGovernmentError('One petition per citizen per UTC day.'); return; }
        setDemoGovernment({ period, counts: { ...demoGovernment.counts, [topic]: (demoGovernment.counts[topic] ?? 0)+1 } });
        setCitizenshipStatus((current) => current ? { ...current, politicalActionTaken:true, canChange:false, lockedReason:'political-action' } : current);
        governmentIntent.current=null; persistIntents();
      }
      announce(viewMode, 'Citizen petition recorded; the rule-bound government proposal reflects public priorities.');
    } catch {
      if (epoch !== citizenEpoch.current) return; setGovernmentError('Connection interrupted. Retry the same petition topic to confirm its saved result.'); }
    finally {
      if (epoch !== citizenEpoch.current) return; workLock.current=false; setGovernmentPending(false); }
  }

  // #40: the quality job opens the quality step first; WC is only spent when the player starts from it.
  async function commitWork(order: WorkOrder) {
    if (order.id !== qualityWorkOrderId || !rewards[order.id]) return runWork('commit-work', order);
    if (!clerkConfigured) { setQualityOrder({ order, ticket: null, questions: harvestQuestions }); return; }
    // #252: the server shuffles this shift's options and signs a ticket; the answer key never leaves the server.
    // If the step is unavailable, the shift starts for the base reward exactly as before.
    try {
      const response = await fetch('/api/citizen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'quality-ticket', workOrderId: order.id }) });
      const result = await response.json() as { ticket?: unknown; questions?: unknown };
      if (response.ok && typeof result.ticket === 'string' && Array.isArray(result.questions) && result.questions.length === harvestQuestions.length) {
        setQualityOrder({ order, ticket: result.ticket, questions: result.questions as QualityQuestion[] }); return;
      }
    } catch { /* fall through to the base-reward start */ }
    return runWork('commit-work', order);
  }

  async function runKorundCommand(command: KorundCommand) {
    const confirmingKorundIntent=korundIntent.current?.requestId===command.requestId;
    const originalKorundClaim = command.action === 'korund-claim-work' && workShifts.some(shift => shift.id === command.shiftId && shift.currency === 'LN');
    if (marketIntent.current || playerIntent.current || aurelleIntent.current) return;
    if (!clerkConfigured || citizenSessionStatus !== 'ready' || (citizenNation?.id !== 'korund' && !originalKorundClaim && !confirmingKorundIntent) || workLock.current) return;
    if (korundIntent.current && korundIntent.current.requestId !== command.requestId) return;
    const epoch = citizenEpoch.current;
    const userId = citizenIdentity.current;
    workLock.current = true; setWorkPending(true); setWorkError(null);
    korundIntent.current = command; setKorundCommand(command);
    const persist = (value: KorundCommand | null) => {
      if (!userId) return;
      try {
        const key = `harimu-korund-intent-v1:${userId}`;
        if (value) window.sessionStorage.setItem(key, JSON.stringify(value));
        else window.sessionStorage.removeItem(key);
      } catch { /* Preserve same-request recovery in memory. */ }
    };
    persist(command);
    try {
      const response = await fetch('/api/citizen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
      const result = await response.json() as { error?: string; ok?: boolean; replayed?:boolean; korundPlan?: KorundPlanView; capacity?: number; shifts?: WorkShift[]; shiftDay?: { started: number; cap: number; resetsAt: string } | null };
      if (epoch !== citizenEpoch.current) return;
      if (response.status >= 500 || (response.ok && (!result.korundPlan || typeof result.capacity !== 'number'))) throw new Error('Action needs confirmation.');
      if (result.korundPlan) setKorundPlan(result.korundPlan);
      if (result.shifts) setWorkShifts(result.shifts);
      if ('shiftDay' in result) setShiftDay(result.shiftDay ?? null);
      if (typeof result.capacity === 'number') setCapacity(result.capacity);
      korundIntent.current = null; setKorundCommand(null); persist(null);
      if (!response.ok) { setWorkError(result.error ?? 'Korund action refused; refresh your assignment and ration book.'); return; }
      announce(viewMode, result.replayed?'Previous Korund action confirmed. Check the current ration book and queue.':command.action==='korund-tune-radio'?'The hidden radio is on for the rest of today.':command.action==='korund-join-ration-queue'?'Ration request joined the national FIFO queue.':command.action==='korund-cancel-ration-queue'?'Ration request cancelled; unused coupons retained.':command.action === 'korund-start-work' ? 'Assigned shift started; work continues while you are away.'
        : command.action === 'korund-claim-work' ? 'Assigned-shift wages collected in Labor Notes; output added to the state food pool.'
          : command.action === 'korund-redeem-ration' ? 'Ration coupons redeemed for household food.' : command.action === 'korund-redeem-coupon' ? `${command.coupon === 'goods' ? 'Goods' : 'Clothing'} coupon redeemed at the fixed Labor Note price.` : 'Household ration meal recorded; capacity updated.');
    } catch {
      if (epoch === citizenEpoch.current) setWorkError('Connection interrupted. Confirm the previous Korund action to recover its saved result.');
    } finally {
      if (epoch === citizenEpoch.current) { workLock.current = false; setWorkPending(false); }
    }
  }

  const startGrayAction = (command: GrayCommand) => void runKorundCommand({ ...command, requestId: crypto.randomUUID() });
  const startKorundAction = (action: KorundAction, shiftId?: string, preferences?: string[]) => void runKorundCommand(action === 'korund-set-preferences' ? { action, preferences, requestId: crypto.randomUUID() } : action === 'korund-request-assignment' || action === 'korund-tune-radio' ? { action, requestId: crypto.randomUUID() } : action === 'korund-redeem-coupon' ? { action, coupon: shiftId === 'goods' ? 'goods' : 'clothing', gameWeek: korundPlan?.gameWeek, requestId: crypto.randomUUID() } : { action, shiftId:action==='korund-cancel-ration-queue'?undefined:shiftId,queueId:action==='korund-cancel-ration-queue'?shiftId:undefined, requestId: crypto.randomUUID() });
  async function runAurelleCommand(command: AurelleCommand) {
    const originalAurelleClaim = command.action === 'aurelle-claim-work' && workShifts.some(shift => shift.id === command.shiftId && shift.currency === 'CRN');
    if (marketIntent.current || playerIntent.current || korundIntent.current) return;
    if (!clerkConfigured || citizenSessionStatus !== 'ready' || (citizenNation?.id !== 'aurelle' && !originalAurelleClaim) || workLock.current) return;
    if (aurelleIntent.current && aurelleIntent.current.requestId !== command.requestId) return;
    const epoch = citizenEpoch.current;
    const userId = citizenIdentity.current;
    workLock.current = true; setWorkPending(true); setWorkError(null);
    aurelleIntent.current = command; setAurelleCommand(command);
    const persist = (value: AurelleCommand | null) => {
      if (!userId) return;
      try {
        const key = `harimu-aurelle-intent-v1:${userId}`;
        if (value) window.sessionStorage.setItem(key, JSON.stringify(value));
        else window.sessionStorage.removeItem(key);
      } catch { /* Preserve same-request recovery in memory. */ }
    };
    persist(command);
    try {
      const response = await fetch('/api/citizen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
      const result = await response.json() as { error?: string; ok?: boolean; aurellePlan?: AurellePlanView; capacity?: number; shifts?: WorkShift[]; shiftDay?: { started: number; cap: number; resetsAt: string } | null };
      if (epoch !== citizenEpoch.current) return;
      if (response.status >= 500 || (response.ok && (!result.aurellePlan || typeof result.capacity !== 'number'))) throw new Error('Action needs confirmation.');
      if (result.aurellePlan) setAurellePlan(result.aurellePlan);
      if (result.shifts) setWorkShifts(result.shifts);
      if ('shiftDay' in result) setShiftDay(result.shiftDay ?? null);
      if (typeof result.capacity === 'number') setCapacity(result.capacity);
      aurelleIntent.current = null; setAurelleCommand(null); persist(null);
      if (!response.ok) { setWorkError(result.error ?? 'Aurelle action refused; refresh your charter account.'); return; }
      announce(viewMode, command.action === 'aurelle-start-work' ? 'Chartered service started; work continues while you are away.'
        : command.action === 'aurelle-claim-work' ? 'Crown wages and Favor collected; estate food recorded.'
          : command.action === 'aurelle-buy-food' ? 'Chartered food purchased.' : 'Household meal recorded; capacity updated.');
    } catch {
      if (epoch === citizenEpoch.current) setWorkError('Connection interrupted. Confirm the previous Aurelle action to recover its saved result.');
    } finally {
      if (epoch === citizenEpoch.current) { workLock.current = false; setWorkPending(false); }
    }
  }

  const startAurelleAction = (action: AurelleAction, shiftId?: string, quantity?: 1 | 2) => void runAurelleCommand({ action, shiftId, quantity, requestId: crypto.randomUUID() });
  function changeView(requestedView: ViewMode) {
    // #344: with the market flag off, nothing navigates to the Market scene (it falls back to the city square).
    const nextView: ViewMode = (requestedView === 'military' && !militaryEnabled()) || (requestedView === 'faith' && !faithEnabled()) || (requestedView === 'economy' && !economyEnabled()) ? 'nation' : (requestedView === 'market' && !marketShown) || (requestedView === 'neighborhood' && !neighborhoodEnabled() && !neighborhoodWalkEnabled()) ? 'square' : requestedView;
    if (nextView !== 'world') stopTour();
    const nextNation = nationForNavigation(nextView, viewMode, selected.id, citizenNation?.id); // #527
    setSelectedId(nextNation);
    const visitingCity = new URLSearchParams(window.location.search).get('city');
    // #455: before the city account has loaded, a citizen's URL still names their capital (what the scene shows meanwhile), so every nation's links carry nation and city.
    const cityId = citizenNation?.id === nextNation ? currentCityAccount?.currentCityId ?? capitalCityForNation(nextNation)?.id : visitingCity && cityForNation(nextNation,visitingCity) ? visitingCity : undefined;
    // Civic keeps the nation being viewed (#91); a foreign nation renders read-only.
    // #376: a guest or signed-out visitor previews one nation; keep it in every scene's URL. Not while the session is still loading (a citizen's own nation must not be pinned to the default, #411).
    const visitor = isVisitorSession(Boolean(citizenNation), clerkConfigured, citizenSessionStatus);
    pushPlaceNav(window, viewMode, nextView, nextNation, cityId ?? undefined, nextNation !== citizenNation?.id, visitor);
    window.dispatchEvent(new Event('harimu-scenechange'));
  }

  function selectNation(nationId: string) {
    if (!worldNations.some(nation => nation.id === nationId)) return;
    stopTour();
    setSelectedId(nationId);
    setNationFocusRevision(value => value + 1);
    if (!['nation','world','country'].includes(viewMode)) return;
    const currentCity = new URLSearchParams(window.location.search).get('city');
    const href = sceneUrl(window.location.href, viewMode, nationId, currentCity && cityForNation(nationId, currentCity) ? currentCity : undefined);
    if (href !== window.location.href) window.history.pushState(sceneHistoryState(window.history.state, window.location.pathname), '', href);
    window.dispatchEvent(new Event('harimu-scenechange'));
  }

  async function travelCity(cityId:string) {
    if (cityTravelLock.current || !cityForNation(selected.id,cityId)) return;
    if (!clerkConfigured || (!citizenNation && citizenSessionStatus === 'anonymous')) {
      const href=sceneUrl(window.location.href,'square',selected.id,cityId);
      window.history.pushState(sceneHistoryState(window.history.state,window.location.pathname),'',href);
      window.dispatchEvent(new Event('harimu-scenechange')); return;
    }
    if (citizenSessionStatus !== 'ready' || citizenNation?.id !== selected.id || !currentCityAccount) return;
    const epoch=citizenEpoch.current;
    cityTravelLock.current=true;setCityTravelPending(true);setCityError('');
    try {
      const response=await fetch('/api/city',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'travel',cityId})});
      const value=await response.json() as CityLocation & {presence:{cityId:string;present:number}[];coResidents?:CoResident[];tierName?:string;districtSlots?:number;unlocks?:string[];festivalNote?:string;populationNote?:string;specialtyRole?:string;specialtyNote?:string;captureNote?:string;civicUnitNote?:string;importsNote?:string;seaLanesNote?:string;governorNote?:string;governorAi?:boolean;spaWcNote?:string;hearthNightNote?:string;hearthNightNextAt?:number;grandRegattaNote?:string;grandRegattaNextAt?:number;festivalHostNote?:string;festivalHostNextAt?:number;foundationTruce?:{label:string;notice:string;endsAt:number;proposal?:true};captureHistory?:{heldBy:string;capturedFrom:string;capturedAt:number;treatyReturn?:{returnedTo:string;returnedAt:number}};error?:string};
      if(epoch!==citizenEpoch.current)return;
      if(!response.ok || value.nationId!==citizenNation.id || value.currentCityId!==cityId)throw Error(value.error ?? 'Travel could not be confirmed. Refresh your city account before retrying.');
      setCityAccount({key:citizenSessionKey,value});
      const href=sceneUrl(window.location.href,'square',citizenNation.id,value.currentCityId);
      window.history.pushState(sceneHistoryState(window.history.state,window.location.pathname),'',href);
      window.dispatchEvent(new Event('harimu-scenechange'));
    } catch(error){if(epoch===citizenEpoch.current)setCityError(error instanceof Error?error.message:'Travel could not be confirmed.');}
    finally{if(epoch===citizenEpoch.current){cityTravelLock.current=false;setCityTravelPending(false);}}
  }

  function togglePlan(id: string) {
    if (decisionPending || citizenNation?.id !== 'kindle') return;
    setCompletedPlanIds((current) => (current.includes(id) ? [] : [id]));
    setPlanSaved(false);
    setDecisionError(null);
  }

  async function saveHouseholdPlan() {
    if (decisionPending || (clerkConfigured && citizenSessionStatus !== 'ready')) return;
    if (!clerkConfigured) { setPlanSaved(true); return; }
    const epoch = citizenEpoch.current;
    setDecisionPending(true); setDecisionError(null);
    try {
      const response = await fetch('/api/citizen', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save-plan', horizon, note: planNote, completedIds: completedPlanIds }) });
      const result = await response.json() as { error?: string; ok?: boolean };
      if (epoch !== citizenEpoch.current) return;
      if (!response.ok || !result.ok) { setDecisionError(result.error ?? 'Household draft could not be saved.'); return; }
      setPlanSaved(true);
    } catch { if (epoch === citizenEpoch.current) setDecisionError('Connection interrupted. Your draft is still here; try saving again.'); }
    finally { if (epoch === citizenEpoch.current) setDecisionPending(false); }
  }

  const hydrateCitizen = useCallback((snapshot: CitizenSnapshot, requestedAtMs?: number) => {
    setSnapshotRequestedAt(requestedAtMs ?? null);
    setKorundPlan(snapshot.korundPlan ?? null);
    setHouseholdHonors(snapshot.householdHonors ?? null); // #1721: omitted while the flag is off, so the row stays hidden
    setPriceBoard(snapshot.confluencePriceBoard);
    setAurellePlan(snapshot.aurellePlan ?? null);
    setNationWorkPlan(snapshot.nationWorkPlan ?? null);
    if (snapshot.simulation) setSimulation(snapshot.simulation);
    setEvacuation(snapshot.evacuation?.lines ?? null); // #1324: flag off omits the key, so the notice clears
    setVerification(snapshot.verification ?? null);
    setWorkShifts(snapshot.shifts ?? []);
    setShiftDay(snapshot.shiftDay ?? null); // #1047: absent while the cap flag is off
    if (snapshot.market) setMarket(snapshot.market);
    if (snapshot.playerMarket) setPlayerMarket(snapshot.playerMarket);
    if ('election' in snapshot)setElection(snapshot.election??null);
    if ('assembly' in snapshot) setAssembly(snapshot.assembly ?? null); // #1683
    if ('cycleStartAt' in snapshot) setCycleStartAt(typeof snapshot.cycleStartAt === 'number' ? snapshot.cycleStartAt : null); // #969
    if ('collectivePetitions' in snapshot)setCollectivePetitions(snapshot.collectivePetitions??null);
    if ('government' in snapshot) setGovernment(snapshot.government ?? null);
    setAccountExportFlag(snapshot.flags?.accountExport === true); // #1538
    setBriefNotificationsFlag(snapshot.flags?.briefNotifications === true); // #1681
    setBriefAssemblyBallotFlag(snapshot.flags?.briefAssemblyBallot === true); // #1683
    setKorundBriefRationsFlag(snapshot.flags?.korundBriefRations === true); // #1713
    if ('briefPetitions' in snapshot) setBriefPetitions(filterSignedBriefPetitions(snapshot.briefPetitions ?? null, signedBriefPetitionIds.current)); // #1694, #1710
    if (snapshot.flags) { bindBrasswellPortEnv({ [BRASSWELL_PORT_FLAG]: snapshot.flags.brasswellPort === true ? 'true' : 'false' }); bindDunmorrowEnv({ [DUNMORROW_FLAG]: snapshot.flags.dunmorrow === true ? 'true' : 'false' }); bindCorvelIslesEnv({ [CORVEL_ISLES_FLAG]: snapshot.flags.corvelIsles === true ? 'true' : 'false' }); bindVakkHarborEnv({ [VAKK_HARBOR_FLAG]: snapshot.flags.vakkHarbor === true ? 'true' : 'false' }); bindRuelWorksEnv({ [RUEL_WORKS_FLAG]: snapshot.flags.ruelWorks === true ? 'true' : 'false' }); bindThessalyWellsEnv({ [THESSALY_WELLS_FLAG]: snapshot.flags.thessalyWells === true ? 'true' : 'false' }); bindMarrowMillsEnv({ [MARROW_MILLS_FLAG]: snapshot.flags.marrowMills === true ? 'true' : 'false' }); bindDaoWorksEnv({ [DAO_WORKS_FLAG]: snapshot.flags.daoWorks === true ? 'true' : 'false' }); bindDunkarPassEnv({ [DUNKAR_PASS_FLAG]: snapshot.flags.dunkarPass === true ? 'true' : 'false' }); setBudgetFlag(snapshot.flags.kindleBudget === true); setMarketFlag(snapshot.flags.market === true); setHallFlag(snapshot.flags.diplomaticHall === true); setOverlaysFlag(snapshot.flags.mapOverlays === true); setArmyMapFlag(snapshot.flags.armyMap === true); setEnrollHomeCity(snapshot.flags.enrollHomeCity === true); setKindleNewspapersFlag(snapshot.flags.kindleNewspapers === true); setAurelleBroadsheetsFlag(snapshot.flags.aurelleBroadsheets === true); setCivicRank(snapshot.civicRank ?? null); setRankBrag(snapshot.rankBrag ?? null); setKindleLocal(snapshot.kindleLocal === true); setAurelleRank(snapshot.aurelleRank ?? null); } // #741: civicRank rides with the full GET; absent with the flag off or outside Kindle. #1241, #1242, #1259, #1261, #1270, #1271, #1275, #1279, and #1282: each resident list follows its own flag; absent while off
    if ('firstWeek' in snapshot) setServerWeekIds(snapshot.firstWeek?.completed ?? null);
    if (snapshot.demoGovernment) setDemoGovernment(snapshot.demoGovernment);
    setDemoReceipts(snapshot.demoReceipts ?? []);
    setDemoStarterGranted(snapshot.demoStarterGranted ?? false);
    if (snapshot.economy) setEconomy(snapshot.economy);
    else if (!clerkConfigured) setEconomy({ walletMinor: 0, inventory: [], nextRecoveryAt: new Date(new Date().getTime() + recoverySeconds * 1000).toISOString() });
    if (!clerkConfigured && snapshot.profile?.nationId === 'kindle' && !snapshot.market) {
      setMarket({ available: true, merchantCashMinor: 100000, mealReadyAt: null, mealFood: 2, mealCapacity: 4, mealIntervalSeconds: recoverySeconds,
        quotes: marketSeeds.map(([item, label, buyMinor, sellMinor, stock]) => ({ item, label, buyMinor, sellMinor, stock })) });
      if (!snapshot.demoStarterGranted) {
        setDemoStarterGranted(true);
        setEconomy((current) => current ? { ...current, inventory: [{ item: 'food', quantity: (current.inventory.find((entry) => entry.item === 'food')?.quantity ?? 0) + 2 }, ...current.inventory.filter((entry) => entry.item !== 'food')] } : current);
      }
    }
    setOpenNations(snapshot.openNations ?? []); // #872; #875: [] marks "loaded, none flag-opened" so the Preview badge can show
    if (snapshot.profile) {
      setCitizenNationId(snapshot.profile.nationId);
      // #411: an existing citizen's own nation is the viewed nation unless the URL names one (once per citizen nation, so a later visit elsewhere is kept).
      if (seededNationId.current !== snapshot.profile.nationId) { seededNationId.current = snapshot.profile.nationId; setSelectedId(current => viewedNationAfterLoad(window.location.search, fallbackNations.map(nation => nation.id), snapshot.profile!.nationId, current)); }
      setCitizenshipStatus(snapshot.profile.citizenship);
      setCapacity(snapshot.profile.capacity);
      setInfluence(snapshot.profile.influence);
      setWaterSecurity(snapshot.profile.waterSecurity);
      setWardStability(snapshot.profile.wardStability);
    }
    if (snapshot.plan) {
      setHorizon(snapshot.plan.horizon);
      setCompletedPlanIds(snapshot.plan.completedIds);
      setPlanNote(snapshot.plan.note);
      setPlanSaved(true);
    }
    if (snapshot.decision) {
      setCommittedDecision(snapshot.decision);
      setCompletedPlanIds([snapshot.decision.optionId]);
      setRecentAction(`World record · ${snapshot.decision.outcome}`);
    }
  }, []);

  useEffect(() => {
    if (clerkConfigured) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const saved = window.localStorage.getItem('harimu-citizen-demo-v1');
        if (saved) hydrateCitizen(JSON.parse(saved) as CitizenSnapshot);
      } catch {
        setWorkError('Local demo storage could not be restored.');
      }
      setDemoLoaded(true);
    });
    return () => { cancelled = true; };
  }, [hydrateCitizen]);

  useEffect(() => {
    if (clerkConfigured || !demoLoaded) return;
    try {
      window.localStorage.setItem('harimu-citizen-demo-v1', JSON.stringify({
        shifts: workShifts, economy, market, demoReceipts, demoStarterGranted, demoGovernment,
        profile: citizenshipStatus ? { nationId: citizenNationId, capacity, influence,
          waterSecurity, wardStability, citizenship: citizenshipStatus } : null,
        plan: { horizon, note: planNote, completedIds: completedPlanIds },
        decision: committedDecision,
      }));
    } catch {
      queueMicrotask(() => setWorkError('Local demo storage is unavailable; this session will not survive a refresh.'));
    }
  }, [demoLoaded, workShifts, economy, market, demoReceipts, demoStarterGranted, demoGovernment, citizenshipStatus, citizenNationId, capacity, influence,
    waterSecurity, wardStability, horizon, planNote, completedPlanIds, committedDecision]);

  async function commitDecision(input: DecisionCommitInput) {
    if (decisionPending || citizenNation?.id !== 'kindle') return;
    if (clerkConfigured && citizenSessionStatus !== 'ready') return;
    const epoch = citizenEpoch.current;
    const selectedOption = availablePlanningItems.find((item) => item.id === input.optionId);
    if (!selectedOption || committedDecision) return;
    if (capacity + selectedOption.effects.capacity < 0) { setDecisionError('Not enough Work Capacity for this commitment.'); return; }
    setDecisionPending(true);
    setDecisionError(null);

    if (!clerkConfigured) {
      const localDecision: CitizenDecision = {
        decisionId: 'eastern-waterworks-day-42',
        optionId: selectedOption.id,
        infrastructureId: input.infrastructureId,
        householdMemberId: input.householdMemberId,
        effects: selectedOption.effects,
        outcome: selectedOption.outcome,
        committedAt: new Date().toISOString(),
      };
      setCapacity((current) => current + selectedOption.effects.capacity);
      setInfluence((current) => current + selectedOption.effects.influence);
      setWaterSecurity((current) => Math.min(100, current + selectedOption.effects.water));
      setWardStability((current) => Math.min(100, current + selectedOption.effects.stability));
      setCommittedDecision(localDecision);
      setCitizenshipStatus((current) => current ? {
        ...current,
        canChange: false,
        politicalActionTaken: true,
        lockedReason: 'political-action',
      } : current);
      setPlanSaved(true);
      setRecentAction(`World record · ${localDecision.outcome}`);
      setDecisionPending(false);
      return;
    }

    try {
      const response = await fetch('/api/citizen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'commit-decision',
          optionId: input.optionId,
          infrastructureId: input.infrastructureId,
          householdMemberId: input.householdMemberId,
          horizon,
          note: planNote,
        }),
      });
      const result = await response.json() as {
        error?: string;
        profile?: CitizenSnapshot['profile'];
        decision?: CitizenDecision;
      };
      if (epoch !== citizenEpoch.current) return;
      if (!response.ok || !result.profile || !result.decision) {
        setDecisionError(result.error ?? 'The world record could not save this decision yet.');
        return;
      }

      setCapacity(result.profile.capacity);
      setInfluence(result.profile.influence);
      setWaterSecurity(result.profile.waterSecurity);
      setWardStability(result.profile.wardStability);
      setCommittedDecision(result.decision);
      setCitizenshipStatus(result.profile.citizenship);
      setCompletedPlanIds([result.decision.optionId]);
      setPlanSaved(true);
      setRecentAction(`World record · ${result.decision.outcome}`);
    } catch {
      if (epoch !== citizenEpoch.current) return;
      setDecisionError('The world record could not save this decision yet.');
    } finally {
      if (epoch !== citizenEpoch.current) return;
      setDecisionPending(false);
    }
  }

  async function confirmEnrollment(nation: Nation, homeCityId?: string) {
    if (enrollmentLock.current) return;
    if (clerkConfigured && citizenSessionStatus !== 'ready') return;
    if (workLock.current || marketIntent.current || playerIntent.current || korundIntent.current || aurelleIntent.current) { setEnrollmentError('Confirm your pending economic action before changing citizenship.'); return; }
    const epoch = citizenEpoch.current;
    enrollmentLock.current = true;
    setEnrollmentPending(true);
    setEnrollmentError(null);

    if (!clerkConfigured) {
      const changing = Boolean(citizenNation && citizenNation.id !== nation.id);
      if ((citizenNation?.id ?? null) !== enrollmentExpectedNation || (changing && (!citizenshipStatus?.canChange
        || !citizenshipStatus.graceEndsAt || Date.now() >= Date.parse(citizenshipStatus.graceEndsAt)))) {
        setEnrollmentError('Citizenship has changed or the grace period is closed. Keep exploring and review your current citizen.');
        setEnrollmentPending(false); enrollmentLock.current = false;
        return;
      }
      if (citizenNation?.id === nation.id) {
        closeEnrollmentReview(); setEnrollmentPending(false); enrollmentLock.current = false; return;
      }
      if (!economy) setEconomy({ walletMinor: 0, inventory: [], nextRecoveryAt: new Date(Date.now() + recoverySeconds * 1000).toISOString() });
      setMarket((current) => current ? { ...current, available: nation.id === 'kindle' } : {
        available: nation.id === 'kindle', merchantCashMinor: 100000, mealReadyAt: null, mealFood: 2, mealCapacity: 4, mealIntervalSeconds: recoverySeconds,
        quotes: marketSeeds.map(([item, label, buyMinor, sellMinor, stock]) => ({ item, label, buyMinor, sellMinor, stock })),
      });
      if (nation.id === 'kindle' && !demoStarterGranted) {
        setDemoStarterGranted(true);
        setEconomy((current) => ({ walletMinor: current?.walletMinor ?? 0,
          nextRecoveryAt: current?.nextRecoveryAt ?? new Date(new Date().getTime() + recoverySeconds * 1000).toISOString(),
          inventory: [{ item: 'food', quantity: (current?.inventory.find((entry) => entry.item === 'food')?.quantity ?? 0) + 2 },
            ...(current?.inventory.filter((entry) => entry.item !== 'food') ?? [])] }));
      }
      const changingNation = Boolean(citizenNation && citizenNation.id !== nation.id);
      const now = Date.now();
      setCitizenNationId(nation.id);
      setSelectedId(nation.id); setHouseholdHonors(null);
      setCitizenshipStatus(changingNation ? {
        enrolledAt: citizenshipStatus?.enrolledAt ?? new Date(now).toISOString(),
        graceEndsAt: citizenshipStatus?.graceEndsAt ?? new Date(now + 48 * 60 * 60 * 1000).toISOString(),
        changesRemaining: 0,
        politicalActionTaken: false,
        canChange: false,
        lockedReason: 'change-used',
      } : {
        enrolledAt: new Date(now).toISOString(),
        graceEndsAt: new Date(now + 48 * 60 * 60 * 1000).toISOString(),
        changesRemaining: 1,
        politicalActionTaken: false,
        canChange: true,
        lockedReason: null,
      });
      closeEnrollmentReview();
      setEnrollmentPending(false); enrollmentLock.current = false;
      changeView('workplace');
      return;
    }

    try {
      const response = await fetch('/api/citizen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enroll', nationId: nation.id, expectedNationId: enrollmentExpectedNation, ...(homeCityId ? { cityId: homeCityId } : {}) }),
      });
      const result = await response.json() as {
        error?: string;
        nationId?: string;
        capacity?: number | null;
        government?: GovernmentSnapshot | null;
  collectivePetitions?:CollectivePetitions|null;
  election?:ElectionSnapshot|null;
        verification?: VerificationState;
        simulation?: SimulationState;
        citizenship?: CitizenshipStatus | null;
        economy?: Economy;
        market?: MarketState;
        playerMarket?: PlayerMarketState;
        aurellePlan?: AurellePlanView | null;
  korundPlan?: KorundPlanView | null;
      };
      if (epoch !== citizenEpoch.current) return;
      if (!response.ok || !result.nationId) {
        if (result.citizenship) setCitizenshipStatus(result.citizenship);
        setEnrollmentError(result.error ?? 'Citizenship could not be recorded yet.');
        return;
      }

      if (typeof result.capacity !== 'number' || !Number.isFinite(result.capacity)) {
        setEnrollmentError('Citizenship recorded, but Work Capacity could not be loaded. Refresh your citizen account before starting work.');
        return;
      }
      setCapacity(result.capacity);
      if ('government' in result) setGovernment(result.government ?? null);
      if (result.verification) setVerification(result.verification);
      if (result.simulation) setSimulation(result.simulation);
      setCitizenNationId(result.nationId);
      setSelectedId(result.nationId);
      setKorundPlan(result.korundPlan ?? null);
      setAurellePlan(result.aurellePlan ?? null); setHouseholdHonors(null);
      if (result.citizenship) setCitizenshipStatus(result.citizenship);
      if (result.economy) setEconomy(result.economy);
      if (result.market) setMarket(result.market);
      if (result.playerMarket) setPlayerMarket(result.playerMarket);
      closeEnrollmentReview();
      changeView('workplace');
    } catch {
      if (epoch !== citizenEpoch.current) return;
      setEnrollmentError('Citizenship could not be recorded yet. Please try again.');
    } finally {
      if (epoch !== citizenEpoch.current) return;
      setEnrollmentPending(false); enrollmentLock.current = false;
    }
  }

  function beginEnrollment(nationId: string) {
    if (enrollmentLock.current) return;
    if (!worldNations.some(nation => nation.id === nationId)) return;
    setFirstVisitGuideOpen(false);
    stopTour();
    writeEnrollmentReview(citizenIdentity.current, { nationId, expectedNationId: citizenNation?.id ?? null });
    setEnrollmentExpectedNation(citizenNation?.id ?? null);
    setEnrollmentError(null);
    setPendingEnrollment(nationId);
  }

  const priorNationShift = workShifts.find(shift => !shift.claimedAt && ((shift.currency ?? 'SPK') !== (citizenNation?.id === 'korund' ? 'LN' : citizenNation?.id === 'aurelle' ? 'CRN' : citizenNation?.id === 'confluence' ? 'CUR' : 'SPK')));
  const priorShiftPanel = priorNationShift && <PriorNationShift shift={priorNationShift}
    currency={priorNationShift.currency ?? 'SPK'} pending={workPending} uncertain={Boolean(korundCommand || aurelleCommand || marketCommand || playerCommand)}
    onRetry={() => { if (korundIntent.current) void runKorundCommand(korundIntent.current);
      else if (aurelleIntent.current) void runAurelleCommand(aurelleIntent.current); else if (marketIntent.current) void runMarket(marketIntent.current); else if (playerIntent.current) void runPlayerCommand(playerIntent.current); }}
    onClaim={() => { if (priorNationShift.currency === 'LN') startKorundAction('korund-claim-work', priorNationShift.id);
      else if (priorNationShift.currency === 'CRN') startAurelleAction('aurelle-claim-work', priorNationShift.id);
      else if (priorNationShift.currency === 'CUR') void claimNationShift(priorNationShift.id); // #487: generic wage ledger
      else void runWork('claim-work', undefined, priorNationShift.id); }} />;
  const korundPanel = <KorundPlanPanel plan={korundPlan} scene={viewMode} capacity={capacity} pending={workPending} otherShiftActive={Boolean(priorNationShift)} shiftDay={shiftDay}
    uncertain={Boolean(korundCommand)} localDemo={!clerkConfigured} error={workError} onNavigate={changeView}
    onCommand={startKorundAction} onGray={startGrayAction} onRetry={() => { if (korundIntent.current) void runKorundCommand(korundIntent.current); }}
    onRefresh={() => void runWork('refresh-work')} />;
  const aurellePanel = <AurellePlanPanel plan={aurellePlan} scene={viewMode} capacity={capacity} pending={workPending} otherShiftActive={Boolean(priorNationShift)} shiftDay={shiftDay}
    uncertain={Boolean(aurelleCommand || korundCommand || marketCommand || playerCommand)} localDemo={!clerkConfigured} error={workError} onNavigate={changeView}
    onCommand={startAurelleAction} onRetry={() => { if (aurelleIntent.current) void runAurelleCommand(aurelleIntent.current); }} onRefresh={() => void runWork('refresh-work')} />;
  // #344: Korund's State store and Aurelle's royal store are not the flagged market. The local demo and guest sandbox have no server flag.
  const marketShown = marketVisible(citizenNation?.id, marketFlag || !clerkConfigured || (guestDemoAllowed(Boolean(citizenNation), clerkConfigured, citizenSessionStatus) && guestMode));
  const dailyLoop = citizenNation?.id === 'aurelle' ? <>{priorShiftPanel}{aurellePanel}</> : citizenNation?.id === 'korund' ? <>{priorShiftPanel}{korundPanel}</> : priorNationShift ? priorShiftPanel : citizenNation && <DailyLoop nationName={citizenNation.shortName} supported={citizenNation.id === 'kindle'}
    localDemo={!clerkConfigured} view={viewMode} economy={economy} market={market} shifts={workShifts} capacity={capacity}
    jobs={availableWorkOrders.filter(order => !order.nationId || order.nationId === citizenNation.id)}
    busy={workPending || Boolean(playerCommand) || Boolean(korundCommand)} uncertain={Boolean(marketCommand)} marketOpen={marketShown} onNavigate={changeView}
    onStart={id => { const order = availableWorkOrders.find(item => item.id === id); if (order) void commitWork(order); }}
    onClaim={id => void runWork('claim-work', undefined, id)} onRefresh={() => void runWork('refresh-work')}
    onBuyFood={quantity => void runMarket({ requestId: crypto.randomUUID(), action: 'market-trade', side: 'buy', item: 'food', quantity })}
    onMeal={() => void runMarket({ requestId: crypto.randomUUID(), action: 'household-meal' })} />;

  useEffect(() => {const tick=()=>setGuideNow(Date.now());tick();const timer=setInterval(tick,60000);return()=>clearInterval(timer);},[citizenNationId]);
  useEffect(() => {
    if (!citizenNationId) return;
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch {}
    if (!claimDailyBrief(storage, `harimu:morning-brief:${citizenNationId}`, Date.now())) return;
    let active = true;
    queueMicrotask(() => { if (active) setMorningBriefOpen(true); });
    return () => { active = false; };
  }, [citizenNationId]);
  const goods = (item:string)=>economy?.inventory.find(entry=>entry.item===item)?.quantity ?? 0;
  const firstLoop = citizenNation && firstLoopStep({nationId:citizenNation.id,copy:starterCopyFor(citizenNation.id,{marketOpen:marketShown}),marketOpen:marketShown,enrolledAt:citizenshipStatus?.enrolledAt,now:guideNow,
    shifts:workShifts,food:citizenNation.id==='aurelle' ? aurellePlan?.foodQuantity ?? 0 : citizenNation.id==='korund' ? korundPlan?.foodQuantity ?? 0 : goods('food'),
    mealReadyAt:citizenNation.id==='aurelle' ? aurellePlan?.mealReadyAt : citizenNation.id==='korund' ? korundPlan?.mealReadyAt : market?.mealReadyAt});
  const weekKey = citizenNation ? weekStoreKey : '';
  const weekDayInfo = weekKey && citizenNation ? visibleWeekDay(firstWeekDay({nationId:citizenNation.id,enrolledAt:citizenshipStatus?.enrolledAt,now:guideNow,firstLoopActive:Boolean(firstLoop)}), marketShown, Boolean(civicRank)) : null;
  const weekDayStart = weekDayInfo ? Date.parse(citizenshipStatus?.enrolledAt ?? '') + (weekDayInfo.day - 1) * 86400000 : 0;
  const weekStored = weekDone.key===weekKey ? [...new Set([...weekDone.ids, ...(clerkConfigured ? serverWeekIds ?? [] : [])])] : [];
  const weekTrack = !firstLoop && weekDayInfo ? firstWeekTracker({day:weekDayInfo,done:weekStored,signals:{shifts:[...workShifts,...(korundPlan?.shifts??[]),...(aurellePlan?.shifts??[])],dayStart:weekDayStart,
    mealReadyAt:citizenNation?.id==='aurelle' ? aurellePlan?.mealReadyAt : citizenNation?.id==='korund' ? korundPlan?.mealReadyAt : market?.mealReadyAt}}) : null;
  const weekNew = newlyDone(weekTrack, weekStored);
  // Latch detected completions (server progress for signed-in citizens, #135).
  if (weekNew.length) { const ids = [...weekStored, ...weekNew]; setWeekDone({key:weekKey,ids}); weekProgressStore.save(weekKey, ids); }
  const weekTracker = weekTrack && <FirstWeekTracker tracker={weekTrack} onNavigate={screen=>navigateGame(screen)} />;
  const firstLoopHint = firstLoop && <p className="game-first-loop" role="status">{firstLoop.welcome && <span className="game-first-loop-welcome">{firstLoop.welcome} </span>}Getting started · {firstLoop.step}/3 · {firstLoop.label}</p>;
  const guestAllowed = guestDemoAllowed(Boolean(citizenNation), clerkConfigured, citizenSessionStatus); // #379: a signed-in account with no citizen yet is a visitor too
  const guestActive = guestAllowed && guestMode;
  const orderBookApi = useOrderBook(viewMode === 'market' && citizenNation?.id === 'kindle' && clerkConfigured && !guestActive); // #200: renders nothing while HARIMU_ORDER_BOOK_ENABLED is off
  const faithApi = useFaith(Boolean(citizenNation) && !guestActive); // #280: renders nothing while HARIMU_FAITH_ENABLED is off
  useEffect(() => {
    if (!tourOpen || guestAllowed) return;
    const frame = requestAnimationFrame(stopTour);
    return () => cancelAnimationFrame(frame);
  }, [tourOpen, guestAllowed, stopTour]);
  function startGuestDemo() {
    if (!guestAllowed) return;
    setFirstVisitGuideOpen(false);
    stopTour();
    setGuestState(createGuestDemo()); setGuestMode(true); closeEnrollmentReview(); changeView('workplace');
  }
  function leaveGuestDemo() { setGuestMode(false); setGuestState(createGuestDemo()); changeView('world'); }
  function navigateGame(view: SceneView) {
    stopTour();
    if (guestActive && !['household','workplace','market','neighborhood'].includes(view)) {
      setGuestMode(false); setGuestState(createGuestDemo());
    }
    changeView(view);
  }
  function actInGuestDemo(action: GuestDemoAction) { setGuestState(current => guestDemoAction(current, action)); }
  const guestEntry = guestAllowed && <button type="button" className="primary-action" onClick={startGuestDemo}>Try a day in the life</button>;
  const citizenScene = <section className={`citizen-scene scene-${viewMode}`} aria-label="Citizen location actions">
    {!citizenNation ? <div className="scene-access">{guestEntry}<p>{sessionLoading && signedHint === 'signed-in' && !holdExpired ? 'Loading your citizen…' : 'Explore a nation, then choose citizenship to begin.'}</p>
      {citizenSessionStatus==='error' ? <button type="button" onClick={()=>setSessionRetry(value=>value+1)}>Retry loading citizen</button> : <button type="button" onClick={() => changeView('world')}>Explore nations</button>}
      {clerkConfigured && citizenSessionStatus === 'anonymous' && <SignInButton mode="modal"><button type="button">Sign in</button></SignInButton>}
    </div> : <>
      {evacuation && <EvacuationNotice lines={evacuation} />}
      {citizenNation.id !== 'aurelle' && aurelleCommand && <div role="alert"><p>A previous Aurelle action needs confirmation.</p><ActionButton type="button" reason={pendingActionReason(workPending)} onClick={() => { if (!workPending && aurelleIntent.current) void runAurelleCommand(aurelleIntent.current); }}>Confirm previous Aurelle action</ActionButton></div>}
      {citizenNation.id !== 'korund' && korundCommand && <div role="alert"><p>A previous Korund action needs confirmation. Its original currency and ledger are preserved.</p><ActionButton type="button" reason={pendingActionReason(workPending)} onClick={() => { if (!workPending && korundIntent.current) void runKorundCommand(korundIntent.current); }}>Confirm previous Korund action</ActionButton></div>}
      {nationPlanPanelNation(citizenNation.id, viewMode) && dailyLoop}
      {(viewMode === 'household' || viewMode === 'workplace') && <HolidayBanner faith={faithApi.faith} busy={faithApi.busy} onJoin={faithApi.joinFestival} />}
      {viewMode === 'household' && <>
        <HouseholdSummary nation={citizenNation} walletMinor={householdWalletMinor(citizenNation.id, economy?.walletMinor, aurellePlan?.walletMinor, korundPlan?.walletMinor)} {...householdStock(citizenNation.id, economy?.inventory, aurellePlan?.foodQuantity, korundPlan?.foodQuantity)} residence={(currentCityAccount?.homeCityId ? cityForNation(citizenNation.id, currentCityAccount.homeCityId) : capitalCityForNation(citizenNation.id))?.name} honors={householdHonors} />
        <FaithPanel api={faithApi} />
        {economy?.nextRecoveryAt && capacity < 24 && <GameTimer endsAt={economy.nextRecoveryAt} epochMs={simulation?.clock ? simulation.clock.epochSeconds * 1000 : undefined} label="Capacity recovery" />}
        {!['korund','aurelle'].includes(citizenNation.id) && <>
        <section className="scene-belongings"><h2>Belongings and recovery</h2><p>{capacity} / 24 WC · {((economy?.walletMinor ?? 0) / 100).toFixed(2)} SPK</p>
          <ul>{economy?.inventory.map((entry) => <li key={entry.item}>{entry.item}: {entry.quantity} available</li>)}</ul>
          <p>Listed goods remain reserved at the market. Capacity recovers while you are away.</p>
        </section>
        <CitizenMarket showTrading={false} market={market} economy={economy} capacity={capacity} busy={workPending || Boolean(playerCommand) || Boolean(korundCommand)} uncertain={Boolean(marketCommand) && !workPending} pendingAction={marketCommand?.action}
          onTrade={(side, item, quantity) => void runMarket({ requestId: crypto.randomUUID(), action: 'market-trade', side, item, quantity })}
          onMeal={() => void runMarket({ requestId: crypto.randomUUID(), action: 'household-meal' })} onRetry={() => { if (marketCommand) void runMarket(marketCommand); }} />
        {!market?.available && <p>Household meals are currently supported for Kindle citizens. Other national economies are planned.</p>}
        </>}
        <details className="household-planning"><summary>Household notes and commitments</summary>
          <p>Keep a private draft for household choices. Recording a personal prototype commitment applies its effects and ends the citizenship grace period. These choices do not count as votes, petition signatures or policy input.</p>
          <label htmlFor="household-horizon">Planning horizon</label>
          <select id="household-horizon" disabled={decisionPending} aria-describedby={decisionPending ? "household-draft-reason" : undefined} value={horizon} onChange={event => { if (decisionPending) return; setHorizon(event.target.value as PlanHorizon); setPlanSaved(false); }}>
            <option value="today">Today</option><option value="week">This week</option><option value="season">This season</option>
          </select>
          <label htmlFor="household-note">Private household note</label>
          <textarea id="household-note" disabled={decisionPending} aria-describedby={decisionPending ? "household-draft-reason" : undefined} rows={3} maxLength={2000} value={planNote} onChange={event => { if (decisionPending) return; setPlanNote(event.target.value); setPlanSaved(false); }} />
          <ActionButton type="button" reason={pendingActionReason(decisionPending)} onClick={() => void saveHouseholdPlan()}>{decisionPending ? 'Saving…' : planSaved ? 'Draft saved' : 'Save household draft'}</ActionButton>
          {decisionPending && <small id="household-draft-reason">Your household choice is being saved. Please wait before editing the draft.</small>}
          {committedDecision ? <p>Recorded commitment: {committedDecision.outcome} · {new Date(committedDecision.committedAt).toLocaleDateString()}</p> : <>
            <p>Prototype civic choices · distinct from paid workplace shifts; these legacy choices are currently available only in Kindle.</p>
            {citizenNation.id === 'kindle' && availablePlanningItems.map(task => <ActionButton key={task.id} type="button" reason={pendingActionReason(decisionPending)} aria-pressed={completedPlanIds.includes(task.id)} onClick={() => togglePlan(task.id)}>
              <strong>{task.title}</strong><span>{task.detail} · Capacity {task.effects.capacity >= 0 ? '+' : ''}{task.effects.capacity} · Influence +{task.effects.influence}</span>
            </ActionButton>)}
            <ActionButton type="button" reason={pendingActionReason(decisionPending) ?? firstActionReason([citizenNation.id !== 'kindle', 'Personal commitments are currently supported only in Kindle.'], [!completedPlanIds.length, 'Select a personal commitment above before recording it.'], [capacity + (availablePlanningItems.find(item => completedPlanIds.includes(item.id))?.effects.capacity ?? 0) < 0, 'You need more Work Capacity for this commitment. Prepare a meal or wait for recovery.'])} onClick={() => {
              if (decisionPending || citizenNation.id !== 'kindle' || !completedPlanIds.length) return;
              const task = availablePlanningItems.find(item => completedPlanIds.includes(item.id));
              if (task) void commitDecision({ optionId: task.id, infrastructureId: task.infrastructureId, householdMemberId: task.householdMemberId });
            }}>Record personal commitment</ActionButton>
          </>}
          {decisionError && <p role="alert">{decisionError}</p>}
        </details>
      </>}
      {viewMode === 'workplace' && !['korund','aurelle'].includes(citizenNation.id) && <>
        <WorkSummary capacity={capacity} contributions={availableWorkOrders.filter((order) => !order.nationId || order.nationId === citizenNation.id).length} onMarket={marketShown ? () => changeView('market') : undefined} />
        <WorkShiftBoard onNavigate={changeView} epochMs={simulation?.clock ? simulation.clock.epochSeconds * 1000 : undefined} shifts={workShifts.filter(shift => !shift.currency || shift.currency === 'SPK')} shiftDay={shiftDay} pending={workPending} error={workError} localDemo={!clerkConfigured} economy={economy}
          onRefresh={() => void runWork('refresh-work')} onClaim={(id) => void runWork('claim-work', undefined, id)} />
        <section className="scene-work-orders"><h2>Available contributions</h2>
          {availableWorkOrders.filter((order) => !order.nationId || order.nationId === citizenNation.id).map((order) => <ActionButton key={order.id} type="button"
            reason={pendingActionReason(workPending, Boolean(korundCommand || aurelleCommand || marketCommand || playerCommand)) ?? firstActionReason([hasActiveShift, 'Finish and collect your active shift first.'], [capacity < order.cost, `You need ${order.cost} WC. Prepare a meal or wait for recovery.`])} onClick={() => void commitWork(order)}>
            <strong>{order.name}</strong><span>{order.detail} · {order.cost} WC{rewards[order.id] ? ` · ${describeKindlePay(rewards[order.id].wageMinor, economy?.incomeTaxPercent ?? 0)} + ${rewards[order.id].quantity} ${rewards[order.id].item}` : ''}</span></ActionButton>)}
        {availableWorkOrders.filter((order) => !order.nationId || order.nationId === citizenNation.id).length === 0 && <p>No shifts are available for this nation yet. Kindle has the first supported work and wage programme; other national workplaces are planned.</p>}
        </section>{marketShown && <button type="button" onClick={() => changeView('market')}>Take your earnings to market</button>}
      </>}
      {viewMode === 'market' && !marketShown && <section className="scene-market-closed"><h2>Market</h2><p>The market is not open yet. Work a shift and check back soon.</p></section>}
      {viewMode === 'market' && marketShown && !['korund','aurelle'].includes(citizenNation.id) && <>
        <MarketSummary nation={citizenNation} walletMinor={householdWalletMinor(citizenNation.id, economy?.walletMinor)} food={citizenNation.id === 'kindle' && economy ? itemCount(economy.inventory, 'food') : null} board={Boolean(orderBookApi.book)}
          listings={citizenNation.id !== 'confluence' && (!orderBookApi.book || Boolean(playerMarket?.listings.some((lot) => lot.mine && lot.status === 'open')))} onHousehold={() => changeView('household')} importsNote={currentCityAccount?.importsNote ?? null} seaLanesNote={currentCityAccount?.seaLanesNote ?? null} />
        <CitizenMarket showMeal={false} market={market} economy={economy} capacity={capacity} busy={workPending || Boolean(playerCommand) || Boolean(korundCommand)} uncertain={Boolean(marketCommand) && !workPending} pendingAction={marketCommand?.action}
          onTrade={(side, item, quantity) => void runMarket({ requestId: crypto.randomUUID(), action: 'market-trade', side, item, quantity })}
          onMeal={() => void runMarket({ requestId: crypto.randomUUID(), action: 'household-meal' })} onRetry={() => { if (marketCommand) void runMarket(marketCommand); }} />
        <MarketBoard api={orderBookApi} economy={economy} />
        {citizenNation.id === 'confluence' && <ConfluencePriceBoard board={priceBoard} />}{/* #688: nothing unless enabled and allowlisted; null = empty state */}
        {citizenNation.id !== 'confluence' && /* #688 (QA2): no Kindle listings form for Confluence citizens */ (!orderBookApi.book || playerMarket?.listings.some((lot) => lot.mine && lot.status === 'open')) && /* the board replaces fixed-lot listings once it is open; open lots stay cancellable */ <PlayerMarket state={playerMarket} economy={economy} demo={!clerkConfigured} busy={workPending || Boolean(marketCommand) || Boolean(korundCommand)} uncertain={Boolean(playerCommand)}
          onCommand={(command) => void runPlayerCommand({ ...command, requestId: crypto.randomUUID() })} onRetry={() => { if (playerCommand) void runPlayerCommand(playerCommand); }} />}
        <KindleTradingNote nationId={citizenNation.id} available={market?.available} />
        <button type="button" onClick={() => changeView('household')}>Return to household</button>
      </>}
      {viewMode === 'government' && <>
        <GovernmentSummary nation={citizenNation} account={clerkConfigured} />{/* #871 S11 */}
        <h2>{citizenNation.government}</h2><p>{citizenNation.name} follows its own institutions. Computer-controlled leaders hold every government office in this release. AI/SI means artificial or simulated intelligence; today, fixed game rules choose their actions, with no live AI model connected.</p>
        {citizenNation.id === 'confluence' && <ConfluencePillars />}{/* #487: read-only Four Pillars */}
        {simulation?.sieges && <SiegePanel sieges={simulation.sieges} nationId={citizenNation.id} />}
        <FoundingBanner founding={government?.founding} nationId={citizenNation.id} />
        <GovernmentPanel nationId={citizenNation.id} alertLevel={citizenNation.alertLevel} onRetry={() => setSessionRetry(value => value + 1)} simulation={simulation ?? undefined} verification={verification} snapshot={government} localDemo={!clerkConfigured} pending={governmentPending} error={governmentError} onPetition={(topic) => void petitionGovernment(topic)} />
        <ArmyCard key={`army:${citizenSessionKey}`}/>{/* QA2 preview report: remount after sign-in like the other session cards; mounted once with no key it kept the signed-out null forever */}
        {citizenNation.id==='kindle'&&clerkConfigured&&<PrimaryCard key={`primary:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<RankedBallot key={`ranked:${citizenSessionKey}`} onSnapshot={setElection}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<AssemblyBallot key={`assembly:${citizenSessionKey}`} onSnapshot={setAssembly}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<Canvassing key={`canvassing:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<TownHalls key={`town-hall:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<PollCard key={`poll:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<PlankVotes key={`planks:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<PartyDonations key={`donations:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<Rallies key={`rallies:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&clerkConfigured&&<Debate key={`debate:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&simulation?.reserve&&<ReserveBoardLine reserve={simulation.reserve}/>}
        {citizenNation.id==='aurelle'&&clerkConfigured&&<AurelleRisingPanel key={`aurelle-rising:${citizenSessionKey}`}/>}
        {citizenNation.id==='kindle'&&(clerkConfigured?<CollectivePetitionsPanel key={`petitions:${citizenSessionKey}`} onSnapshot={setCollectivePetitions} onSigned={(petitionId)=>{signedBriefPetitionIds.current.add(petitionId);setBriefPetitions(current=>dropSignedBriefPetition(current,petitionId));}}/>:<p>Collective petitions require a connected Kindle citizen account. Local samples never count.</p>)}
        <BallotStatus nationId={citizenNation.id} kindleAccount={clerkConfigured} />
      </>}
    </>}
  </section>;

  const populationFact = selected.populationBand && !(selected.populationBand === 'coming-soon' && openNations?.includes(selected.id)) ? <dd className="population-band" data-band={selected.populationBand}>{populationBandLabel[selected.populationBand]}</dd> : null;
  const worldPanel = <section className="game-national-context" aria-label="Nation exploration and citizenship">
    <WorldAtlas nations={worldNations} nation={selected} clock={guestActive ? null : simulation?.clock ?? null} disputes={simulation ? { wars: simulation.wars, embargoes: simulation.embargoes, warProposals: simulation.warProposals } : null} onView={changeView} />
    {guestAllowed && (firstVisitGuideOpen
      ? tourOpen ? <GlobeTour onFocus={setTourFocusNation} onClose={finishTour} /> : <FirstVisitGuide stage={firstVisitStage} onStageChange={setFirstVisitStage} onShortlist={setShortlistIds} onStartTour={() => setTourOpen(true)} onTryGuest={startGuestDemo} onDismiss={() => { stopTour(); setFirstVisitGuideOpen(false); }} />
      : <button type="button" className="secondary-action" onClick={() => { setFirstVisitStage('arrival'); setShortlistIds([]); setFirstVisitGuideOpen(true); }}>Restart first-visit guide</button>)}
    <WorldSummary nation={selected} population={populationFact} onView={changeView} />
    <p className="eyebrow">Exploring · {selected.shortName}</p>
    {guestEntry}
    <NationComparison nations={worldNations} openNations={openNations} />
    <WorldFacts nation={selected} population={populationFact} />
    {selected.populationBand === 'needs-citizens' && <details className="pioneer-note"><summary>Pioneer nation · bonuses planned</summary><p>{pioneerNote}</p></details>}
    {citizenSessionStatus==='error' && <p role="alert">Citizen record unavailable. <button type="button" onClick={()=>setSessionRetry(value=>value+1)}>Retry loading citizen</button></p>}
    <p>{selected.id === 'kindle' ? 'Work · Trade · Household meals' : selected.id === 'korund' ? 'Assigned work · Rations · Household meals' : selected.id === 'aurelle' ? 'Chartered service · Crowns · Favor' : 'Unfinished nation · Chat available; work, markets and government previews are not built yet'}</p>
    <details><summary>Rules and limits</summary><p>Each nation keeps its own rules. Computer-controlled leaders (AI/SI) follow fixed game rules: the same situation produces the same decision. No live AI model is connected. Petitions require a verified phone number to count, but phone verification has not been set up yet, so petition submission is unavailable. Territory ownership and foreign trade are not built yet.</p></details>
    {citizenNation ? <><p>Your citizen: {citizenNation.name}. {citizenshipRuleLabel(citizenshipStatus,formatTime)}</p>
      {citizenNation.id==='kindle' && !guestActive && <KindleLocalLine local={kindleLocal} />}
      {citizenGameAgeEnabled() && !guestActive && <CitizenGameAgeLine clock={simulation?.clock} enrolledAt={citizenshipStatus?.enrolledAt} />}
      {citizenNation.id!==selected.id && citizenshipStatus?.canChange && <button type="button" onClick={()=>beginEnrollment(selected.id)}>Change citizenship to {selected.shortName}</button>}</> : <ActionButton type="button" reason={firstActionReason([clerkConfigured && citizenSessionStatus === 'loading', 'Your citizen account is loading. Please wait before choosing citizenship.'], [clerkConfigured && citizenSessionStatus === 'error', 'Your citizen account could not load. Retry loading it before choosing citizenship.'])} onClick={()=>{if (!clerkConfigured || !['loading','error'].includes(citizenSessionStatus)) beginEnrollment(selected.id);}}>Choose citizenship · {selected.shortName}</ActionButton>}
    <WorldInstitutionsButton onView={changeView} />
  </section>;
  const viewedNationParam = new URLSearchParams(locationSearch).get('nation');
  const foreignCivic = isForeignCivic(viewMode, viewedNationParam, selected.id, citizenNation?.id);
  const foreignCivicPanel = <section className="game-national-context" aria-label={`${selected.name} government, read-only`}>
    <p className="eyebrow">Civic · {selected.shortName} · read-only</p>
    {selected.id === 'varkand' && <VarkandAlertBanner alertLevel={selected} />}
    <h2>{selected.government}</h2>
    <p>{selected.name} follows its own institutions. Computer-controlled leaders hold every government office in this release, following fixed game rules.</p>
    <dl><dt>Capital</dt><dd>{selected.capital}</dd><dt>Government</dt><dd>{selected.government}</dd><dt>Economy</dt><dd>{selected.economy}</dd></dl>
    <p role="note">You are viewing {selected.name} as a visitor. Petitions and ballots are only available to its citizens{citizenNation ? `; you are a citizen of ${citizenNation.name}` : ''}.</p>
    <button type="button" onClick={()=>changeView('nation')}>Inspect national institutions</button>
  </section>;
  const countryNation = selected;
  const requestedPreviewCity = new URLSearchParams(locationSearch).get('city');
  const previewCity = requestedPreviewCity ? cityForNation(selected.id,requestedPreviewCity) : undefined;
  const activeCity = clerkConfigured && citizenNation ? currentCityAccount ? cityForNation(citizenNation.id,currentCityAccount.currentCityId) : capitalCityForNation(citizenNation.id) : previewCity ?? capitalCityForNation(selected.id);
  const countryOwnNation = clerkConfigured && citizenNation?.id === countryNation.id;
  const countryCityId = countryOwnNation ? currentCityAccount?.currentCityId ?? null : clerkConfigured && citizenNation ? null : previewCity?.id ?? capitalCityForNation(countryNation.id)?.id ?? null;
  const countryHomeId = countryOwnNation ? currentCityAccount?.homeCityId ?? null : clerkConfigured && citizenNation ? null : capitalCityForNation(countryNation.id)?.id ?? null;
  const canCityTravel = !clerkConfigured || citizenSessionStatus === 'anonymous' || Boolean(countryOwnNation && currentCityAccount && citizenSessionStatus === 'ready');
  const overviewOn = nationOverviewEnabled();
  const openCapital = () => { const capital = capitalCityForNation(countryNation.id); if (capital && countryCityId !== capital.id && canCityTravel) { void travelCity(capital.id); return; } changeView('square'); };
  const pickedCityId = useSyncExternalStore(subscribeNationCity, pickedNationCity, () => null);
  const countryMap = <><CountryScene key={`${citizenSessionKey}:${countryNation.id}`} nationId={countryNation.id} currentCityId={countryCityId} homeCityId={countryHomeId} onTravel={cityId=>void travelCity(cityId)} pending={cityTravelPending} travelEnabled={canCityTravel} preview={!clerkConfigured || !countryOwnNation} presence={countryOwnNation ? currentCityAccount?.presence : undefined} bleed={overviewOn} /><WorldZones nationNames={Object.fromEntries(worldNations.map(n => [n.id, n.name]))} />{countryOwnNation ? <HomeMoveCard nationId={countryNation.id} currentCityId={countryCityId} homeCityId={countryHomeId} /> : null}</>;
  const countryPanel = overviewOn ? <><NationOverview nation={countryNation} government={government?.nationId === countryNation.id ? government : null} onExplore={openCapital} onCivic={() => changeView('government')} onInstitutions={() => changeView('nation')} onMilitary={() => changeView('military')} onEconomy={() => changeView('economy')} onFaith={() => changeView('faith')} />{nationCities3dEnabled() && desktopGateEnabled() ? <ul aria-label={`${countryWord()} travel`}>{citiesForNation(countryNation.id).map(city => <li key={city.id}><button type="button" aria-pressed={pickedCityId === city.id} onClick={() => pickNationCity(city.id)}>{city.name}</button>{pickedCityId === city.id ? <p>{city.description}</p> : null}</li>)}</ul> : null}{cityError && <p role="alert">{cityError}</p>}{citizenNation && !currentCityAccount && <button type="button" onClick={()=>setCityRetry(value=>value+1)}>Refresh city account</button>}</> : <section aria-label={`${countryWord()} travel`}><p>{countryNation.name} · three cities from the official lore.</p><p>Free, instant travel. Home stays in the capital. Jobs and markets are shared across these cities in this preview.</p>{cityError && <p role="alert">{cityError}</p>}{citizenNation && !currentCityAccount && <button type="button" onClick={()=>setCityRetry(value=>value+1)}>Refresh city account</button>}<button type="button" onClick={()=>changeView('square')}>Open City</button></section>;
  const gamePanel = viewMode==='world' ? worldPanel : viewMode==='country' ? countryPanel : foreignCivic ? foreignCivicPanel : viewMode==='military' ? <MilitaryPanel nation={selected} citizenNationId={citizenNation?.id ?? null} wars={simulation?.wars ?? null} sieges={simulation?.sieges ?? null} /> : viewMode==='economy' ? <EconomyPanel nation={selected} citizenNationId={citizenNation?.id ?? null} plan={korundPlan} shifts={workShifts} orders={availableWorkOrders} /> : viewMode==='faith' ? <FaithView nation={selected} citizenNationId={citizenNation?.id ?? null} /> : viewMode==='neighborhood' ? (neighborhoodWalkEnabled() && desktopGateEnabled() && !(neighborhoodTalkEnabled() && neighborhoodList) ? <NeighborhoodWalk nationId={(citizenNation ?? selected).id} cityName={activeCity?.name ?? (citizenNation ?? selected).capital} slots={currentCityAccount?.districtSlots ?? null} residents={currentCityAccount?.coResidents ?? emptyResidents} search={locationSearch} onCity={() => changeView('square')} onHousehold={placeNavEnabled() ? () => changeView('household') : undefined} onSummary={() => setNeighborhoodList(true)} /> : <NeighborhoodSummary cityName={activeCity?.name ?? (citizenNation ?? selected).capital} nation={citizenNation ?? selected} destinations={cityDestinations((citizenNation ?? selected).id, marketVisible((citizenNation ?? selected).id, marketShown))} residents={currentCityAccount?.coResidents} onView={changeView} slots={currentCityAccount?.districtSlots ?? null} onWalk={neighborhoodTalkEnabled() && neighborhoodWalkEnabled() && desktopGateEnabled() ? () => setNeighborhoodList(false) : undefined} />) : viewMode==='square' ? <>
    {cityDriveEnabled() && desktopGateEnabled() ? <CityDrive nationId={(citizenNation ?? selected).id} cityName={activeCity?.name ?? (citizenNation ?? selected).capital} slots={currentCityAccount?.districtSlots ?? null} onEnter={() => driveEntry(neighborhoodTalkEnabled(), () => setNeighborhoodList(false), () => changeView('neighborhood'))} /> : null}
    <CitySummary cityName={activeCity?.name ?? (citizenNation ?? selected).capital} city={activeCity} nation={citizenNation ?? selected} driveSlots={currentCityAccount?.districtSlots ?? null} visitor={isVisitorSession(Boolean(citizenNation), clerkConfigured, citizenSessionStatus)} destinations={cityDestinations((citizenNation ?? selected).id, marketVisible((citizenNation ?? selected).id, marketShown))} onView={changeView} tierUnlocks={currentCityAccount?.tierName && currentCityAccount.districtSlots != null && currentCityAccount.unlocks ? { tierName: currentCityAccount.tierName, districtSlots: currentCityAccount.districtSlots, unlocks: currentCityAccount.unlocks } : null} festivalNote={currentCityAccount?.festivalNote ?? null} populationNote={currentCityAccount?.populationNote ?? null} specialtyRole={currentCityAccount?.specialtyRole ?? null} specialtyNote={currentCityAccount?.specialtyNote ?? null} captureNote={currentCityAccount?.captureNote ?? null} civicUnitNote={currentCityAccount?.civicUnitNote ?? null} governorNote={currentCityAccount?.governorNote ?? null} governorAi={currentCityAccount?.governorAi ?? false} spaWcNote={currentCityAccount?.spaWcNote ?? null} hearthNightNote={currentCityAccount?.hearthNightNote ?? null} hearthNightNextAt={currentCityAccount?.hearthNightNextAt ?? null} grandRegattaNote={currentCityAccount?.grandRegattaNote ?? null} grandRegattaNextAt={currentCityAccount?.grandRegattaNextAt ?? null} festivalHostNote={currentCityAccount?.festivalHostNote ?? null} festivalHostNextAt={currentCityAccount?.festivalHostNextAt ?? null} foundationTruce={currentCityAccount?.foundationTruce ?? null} captureHistory={currentCityAccount?.captureHistory ?? null} onNeighborhoodList={() => setNeighborhoodList(true)} onNeighborhoodWalk={() => setNeighborhoodList(false)} />
    {guestAllowed && <button type="button" onClick={() => { stopTour(); setFirstVisitStage('arrival'); setShortlistIds([]); setFirstVisitGuideOpen(true); changeView('world'); }}>Start first-visit guide</button>}
    {welcomeBack && <WelcomeBack nationId={citizenNation?.id} data={welcomeBack} now={Date.now()} onClose={() => setWelcomeBack(null)} />}{firstLoopHint}{weekTracker}{dailyLoop}
    {clerkConfigured && citizenSessionStatus==='ready' && citizenNation && <NotableControl key={citizenSessionKey+citizenNation.id} nationId={citizenNation.id} />}
    <p>{activeCity?.name ?? citizenNation?.capital ?? 'The city'} · A citizen’s daily life runs through home, work, market and civic institutions.</p>
    {clerkConfigured && citizenNation?.id === 'kindle' && <CivicRankCard civicRank={civicRank} rankBrag={rankBrag} />}
    {clerkConfigured && citizenNation?.id === 'aurelle' && <AurelleRankCard aurelleRank={aurelleRank} />}
    {clerkConfigured && citizenNation?.id === 'kindle' && <KindleBudgetCard budget={kindleBudget} />}
    {clerkConfigured && citizenNation?.id === 'kindle' && <IVotedBadge />}
    {clerkConfigured && citizenNation && <CityCoResidents residents={currentCityAccount?.coResidents} cityName={activeCity?.name ?? citizenNation.capital} />}

    {(!clerkConfigured || !citizenNationId) && <div id="city-noticeboard"><SceneNews events={noticeboardEvents(worldEvents, selected.id)} title="City noticeboard" /></div>}
  </> : ['household','workplace','market','government'].includes(viewMode) ? citizenScene : viewMode==='nation' ?
    <NationPanel onNationMap={() => changeView('country')} treasuryPublished={budgetFlag} treasuryMinor={kindleBudget?.treasuryMinor ?? null} incomeTaxPercent={economy?.incomeTaxPercent ?? 0} nation={selected} nations={worldNations} citizenNation={citizenNation} capacity={capacity}
      workPending={workPending || hasActiveShift || Boolean(korundCommand || aurelleCommand || marketCommand || playerCommand)}
      onSelectNation={selectNation} onWorldView={() => changeView('world')} onHousehold={() => changeView('household')}
      onWorkplace={() => changeView('workplace')} onCommitWork={commitWork}
      workOrders={availableWorkOrders.filter(order => order.nationId !== 'korund')} /> : citizenScene;
  const deadlineShift = [...workShifts, ...(korundPlan?.shifts ?? []), ...(aurellePlan?.shifts ?? [])].find(shift => !shift.claimedAt);
  const deadlineShiftId = deadlineShift?.id, deadlineShiftEnds = deadlineShift?.completesAt;
  // One-time deadline timer: when the active shift's deadline passes, refresh the citizen snapshot
  // automatically so the banner stops asking the player to refresh (client-side only; same GET as Refresh).
  useEffect(() => {
    if (!deadlineShiftId || !deadlineShiftEnds || !deadlineNeedsRefresh(deadlineShiftEnds, snapshotRequestedAt)) return;
    const delay = shiftDeadlineDelay(deadlineShiftEnds, Date.now());
    if (delay === null) return;
    const timer = window.setTimeout(() => { void runWorkRef.current?.('refresh-work').finally(() => setDeadlineConfirmedId(deadlineShiftId)); }, delay);
    return () => window.clearTimeout(timer);
  }, [deadlineShiftId, deadlineShiftEnds, snapshotRequestedAt]);
  const activeShift = priorNationShift ?? (citizenNation?.id === 'aurelle' ? aurellePlan?.shifts ?? [] : citizenNation?.id === 'korund' ? korundPlan?.shifts ?? [] : workShifts).find(shift=>!shift.claimedAt);
  const twoTap = mobileTwoTapEnabled() && citizenNation && !guestActive ? (id: TwoTapId) => {
    const cmd = twoTapCommand(citizenNation.id, id, activeShift ? { id: activeShift.id, ready: Date.parse(activeShift.completesAt) <= Date.now() } : null);
    if (cmd.kind === 'inbox') { ([...document.querySelectorAll('.citizen-dock>button')].find(el => el.textContent?.includes('Civic inbox')) as HTMLButtonElement | undefined)?.click(); return; }
    if (cmd.kind === 'open-work') { changeView('workplace'); return; }
    if (cmd.kind === 'korund') { startKorundAction(cmd.action, 'shiftId' in cmd ? cmd.shiftId : undefined); return; }
    if (cmd.kind === 'aurelle') { startAurelleAction(cmd.action, 'shiftId' in cmd ? cmd.shiftId : undefined); return; }
    if (cmd.kind === 'start') { const order = availableWorkOrders.find(item => (!item.nationId || item.nationId === citizenNation.id) && item.cost <= capacity); if (order) void commitWork(order); return; }
    if (cmd.kind !== 'claim') return;
    if (activeShift?.currency === 'LN') startKorundAction('korund-claim-work', cmd.shiftId);
    else if (activeShift?.currency === 'CRN') startAurelleAction('aurelle-claim-work', cmd.shiftId);
    else if (activeShift?.currency === 'CUR') void claimNationShift(cmd.shiftId);
    else void runWork('claim-work', undefined, cmd.shiftId);
  } : undefined;
  const nextDeadlineCandidates = [
    activeShift ? {label:'Work',endsAt:activeShift.completesAt} : null,
    citizenNation?.id === 'aurelle' ? aurellePlan?.mealReadyAt ? {label:'Meal',endsAt:aurellePlan.mealReadyAt} : null
      : citizenNation?.id === 'korund' ? korundPlan?.mealReadyAt ? {label:'Meal',endsAt:korundPlan.mealReadyAt} : null
      : market?.mealReadyAt ? {label:'Meal',endsAt:market.mealReadyAt} : null,
    capacity < 24 && economy?.nextRecoveryAt ? {label:'Recovery',endsAt:economy.nextRecoveryAt} : null,
  ].filter((event):event is {label:string;endsAt:string} => Boolean(event && Number.isFinite(Date.parse(event.endsAt))));
  const shiftExpiredText = activeShift ? shiftDeadlineText(activeShift.id, deadlineConfirmedId ?? (deadlineNeedsRefresh(activeShift.completesAt, snapshotRequestedAt) ? null : activeShift.id)) : undefined;
  const nextDeadline = activeShift ? {label:'Work',endsAt:activeShift.completesAt,expiredText:shiftExpiredText} : nextDeadlineCandidates.filter(event=>Date.parse(event.endsAt)>guideNow).sort((a,b)=>Date.parse(a.endsAt)-Date.parse(b.endsAt))[0];
  const contextItems: { id: string; label: string; detail: string; selected?: boolean; onSelect?: () => void }[] =
    viewMode === 'country' ? [{id:'current-city',label:'Open City',detail:countryOwnNation ? activeCity?.name ?? 'Loading your city' : cityForNation(selected.id,countryCityId ?? '')?.name ?? 'City preview',onSelect:()=>changeView('square')}] : citizenNation?.id === 'aurelle' && ['household','workplace','market'].includes(viewMode) ? [
      {id:'aurelle-service',label:'Chartered service',detail:'4 WC · 8 CRN · 2 Favor',onSelect:()=>changeView('workplace')},
      {id:'aurelle-food',label:'Chartered food',detail:`${aurellePlan?.publicFoodRemaining ?? 0} at estate · 1.50 CRN each`,onSelect:()=>changeView('market')},
      {id:'aurelle-household',label:'Household',detail:`${aurellePlan?.foodQuantity ?? 0} food · ${aurellePlan?.favor ?? 0} Favor`,onSelect:()=>changeView('household')},
    ] : citizenNation?.id === 'korund' && ['household', 'workplace', 'market'].includes(viewMode) ? [
      { id: 'korund-assignment', label: korundPlan?.assignment.name ?? 'Assigned work', detail: korundPlan ? `${korundPlan.assignment.capacityCost} WC · ${(korundPlan.assignment.wageMinor / 100).toFixed(2)} LN · ${korundPlan.assignment.hours} real hours · ${korundPlan.assignment.hours * 12} game hours` : 'Refresh to load your assignment', onSelect: () => changeView('workplace') },
      { id: 'korund-coupons', label: 'Ration book', detail: korundPlan ? `Game week ${korundPlan.gameWeek} · ${korundPlan.couponFoodRemaining} food coupons` : 'Refresh to load your ration book', onSelect: () => changeView('market') },
      { id: 'korund-food', label: 'Household rations', detail: `${korundPlan?.foodQuantity ?? 0} food`, onSelect: () => changeView('household') },
    ] :
    viewMode === 'household' ? (economy?.inventory ?? []).map(entry => ({
      id: entry.item, label: entry.item[0].toUpperCase() + entry.item.slice(1), detail: `${entry.quantity} available`,
    })) : viewMode === 'workplace' ? availableWorkOrders
      .filter(order => Boolean(citizenNation) && (!order.nationId || order.nationId === citizenNation?.id))
      .map(order => ({ id: order.id, label: order.name,
        detail: `${order.cost} WC · ${order.detail}${rewards[order.id] ? ` · ${describeKindlePay(rewards[order.id].wageMinor, economy?.incomeTaxPercent ?? 0)} + ${rewards[order.id].quantity} ${rewards[order.id].item}` : ''}${dockStatus(order)}`,
      })) : viewMode === 'market' ? [
        ...(market?.quotes ?? []).map(quote => ({ id: quote.item, label: quote.label,
          detail: `Buy ${(quote.buyMinor / 100).toFixed(2)} · Sell ${(quote.sellMinor / 100).toFixed(2)} SPK · ${quote.stock} in stock`,
        })),
        ...(citizenNation?.id === 'confluence' ? [] : [{ id: 'listings', label: 'Citizen listings', detail: `${playerMarket?.listings.filter(lot => lot.status === 'open').length ?? 0} open listings${playerMarket?.available ? '' : ' · Trading unavailable'}` }]), // #688 (QA2): hidden for Confluence citizens
      ] : viewMode === 'government' ? (government?.roles ?? []).map(role => ({
        id: role.name, label: role.name, detail: role.controller,
      })) : viewMode === 'world' || viewMode === 'nation' ? worldNations.map(nation => ({
        id: nation.id, label: nation.shortName, selected: nation.id === selected.id, badge: nation.populationBand && !(nation.populationBand === 'coming-soon' && openNations?.includes(nation.id)) ? populationBandLabel[nation.populationBand] : undefined /* #872 */, detail: `${nation.capital} · Stability ${nation.stability}`, onSelect: () => selectNation(nation.id),
      })) : viewMode === 'square' ? cityDestinations((citizenNation ?? selected).id, marketVisible((citizenNation ?? selected).id, marketShown)).map(card => ({ ...card, onSelect: () => changeView(card.id) })) : [];
  const briefInventory = citizenNation?.id === 'aurelle' ? aurellePlan?.foodQuantity : citizenNation?.id === 'korund' ? korundPlan?.foodQuantity : economy ? goods('food') : undefined;
  const briefStorageKey = citizenNation ? `harimu:morning-brief:${citizenNation.id}` : null;
  // #73: headlines come from the same /api/news edition as the News panel, fetched only while the brief is open.
  const [briefHeadlines, setBriefHeadlines] = useState<{ nationId: string; items: MorningBriefHeadline[] } | null>(null);
  useEffect(() => {
    if (!morningBriefOpen || !citizenNationId || guestActive || !clerkConfigured || citizenSessionStatus !== 'ready') return;
    const controller = new AbortController();
    void fetch('/api/news', { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data = await response.json() as { nationId?: string; items?: MorningBriefHeadline[] };
      if (response.ok && data.nationId === citizenNationId && Array.isArray(data.items)) setBriefHeadlines({ nationId: data.nationId, items: data.items.slice(0, 3).map(item => ({ id: item.id, title: item.title, source: item.source, kind: item.kind })) });
    }).catch(() => {});
    return () => controller.abort();
  }, [morningBriefOpen, citizenNationId, guestActive, citizenSessionStatus]); // clerkConfigured is a module-level constant (build-time env), so it is not a dependency.
  const briefSections = citizenNation && !guestActive ? briefSectionsFor({ food: briefInventory, capacity, now: guideNow, nationId: citizenNation.id, marketOpen: marketShown,
    shift: activeShift ? { title: activeShift.orderName, endsAt: Date.parse(activeShift.completesAt) / 1000 } : null,
    leaderOrder: government ? { title: government.decision.title, reason: government.decision.reason } : null,
    headlines: briefHeadlines?.nationId === citizenNationId ? briefHeadlines.items : [],
  }, { enabled: briefNotificationsFlag, nationId: citizenNationId, petitions: collectivePetitions, briefPetitions, election, assemblyEnabled: briefAssemblyBallotFlag, assembly }, { enabled: korundBriefRationsFlag, nationId: citizenNationId, korundPlan, now: guideNow }) : [];
  const closeMorningBrief = () => { setMorningBriefOpen(false); if (briefStorageKey) try { window.localStorage.setItem(briefStorageKey, briefDayKey(Date.now())); } catch {} };
  const contextTitle = citizenNation?.id === 'korund' && viewMode === 'market' ? 'State rations' : citizenNation?.id === 'korund' && viewMode === 'workplace' ? 'Assigned work' : viewMode === 'household' ? 'Belongings' : viewMode === 'workplace' ? 'Available jobs'
    : viewMode === 'market' ? 'Goods and listings' : viewMode === 'government' ? 'Government offices'
      : viewMode === 'world' || viewMode === 'nation' ? 'Nations' : viewMode === 'military' ? 'Military' : viewMode === 'economy' ? 'Economy' : viewMode === 'faith' ? 'Faith' : viewMode === 'square' ? 'City destinations' : viewMode === 'country' ? `${countryWord()} travel` : levelDockTitle(viewMode) ?? 'Household';
  return <>
    {clerkConfigured && <ClerkCitizenSession retryKey={sessionRetry} onHydrate={hydrateCitizen} onStatus={setCitizenSessionStatus} onIdentity={changeCitizenIdentity} onWelcomeBack={setWelcomeBack} />}
    <GameShell visitorSession={isVisitorSession(Boolean(citizenNation), clerkConfigured, citizenSessionStatus)} openNations={previewOpenNations(openNations, clerkConfigured, citizenSessionStatus)} marketOpen={marketShown} mapOverlays={overlaysFlag} armyMap={armyMapFlag} wcNote={currentCityAccount?.spaWcNote} countdown={guestActive || !citizenNation ? undefined : { nationId: citizenNation.id, cycleStartAt, election, wars: simulation?.wars ?? null }} nextDeadline={guestActive ? undefined : nextDeadline} guestDemo={guestActive} nationFocusRevision={nationFocusRevision} cameraTourNationId={tourOpen && guestAllowed ? tourFocusNation : null} onUserCamera={stopTour} shortlistIds={shortlistIds} worldAges={worldAges} faithFestivalHud={faithFestivalHud} worldClock={guestActive ? undefined : simulation?.clock} holidayName={faithApi.faith?.holiday?.name ?? null} view={viewMode} citizenNation={citizenNation} identityHold={identityHoldNow} viewedNationHeld={viewedNationHeld(identityHoldNow, locationSearch, fallbackNationIds)} nation={viewMode === 'world' || viewMode === 'nation' || viewMode === 'country' || viewMode === 'military' || viewMode === 'economy' || viewMode === 'faith' || foreignCivic ? selected : citizenNation ?? selected} nations={worldNations} capacity={capacity}
      {...citizenHudResources({ nationId: citizenNation?.id, economy, aurellePlan, korundPlan, nationWorkPlan }, resourceBarEnabled())} crownMint={citizenNation?.id === 'aurelle' ? aurellePlan?.mint : undefined} korundCoupons={citizenNation?.id === 'korund' && korundPlan ? { couponFoodRemaining: korundPlan.couponFoodRemaining, couponExpiresAt: korundPlan.couponExpiresAt } : undefined}
      shiftSummary={activeShift ? {title:activeShift.orderName,endsAt:Date.parse(activeShift.completesAt)/1000,expiredText:shiftExpiredText} : undefined}
      localDemo={!clerkConfigured} noticeKind={workError || governmentError ? 'error' : 'success'} notice={guestActive ? undefined : workError ?? governmentError ?? recentAction ?? undefined} countryMap={countryMap} currentCityName={viewMode === 'nation' || viewMode === 'military' || viewMode === 'economy' || viewMode === 'faith' ? selected.capital : activeCity?.name} panel={guestActive ? <GuestDemo nationId={selected.id} view={viewMode as GuestDemoView} state={guestState} onAction={actInGuestDemo} onView={changeView} onExit={leaveGuestDemo} /> : gamePanel}
      contextItems={guestActive ? [] : contextItems} contextTitle={guestActive ? 'Guest examples' : contextTitle}
      onOpenWallet={clerkConfigured && !guestActive && citizenNation?.id === 'kindle' ? () => setWalletOpen(true) : undefined}
      onNavigate={navigateGame} onSelectNation={selectNation} onDailyLoop={twoTap}
      socialDock={<CitizenDock diplomaticHall={hallFlag} radioTuned={korundPlan?.hiddenRadio?.tuned===true} kindleNewspapers={kindleNewspapersFlag} aurelleBroadsheets={aurelleBroadsheetsFlag} key={`${citizenSessionKey}:${citizenNationId}:${citizenSessionStatus}`} nationId={citizenNationId} session={citizenSessionStatus} configured={clerkConfigured && !guestActive} cityId={currentCityAccount?.currentCityId} cityVisible={viewMode==='square'&&Boolean(currentCityAccount)} shifts={[...workShifts,...(korundPlan?.shifts??[]),...(aurellePlan?.shifts??[])]} government={government} collectivePetitions={collectivePetitions} election={election} korund={korundPlan} onNavigate={navigateGame} />}
      accountControls={<>{citizenNation && !guestActive && <button id={MORNING_BRIEF_TRIGGER_ID} type="button" className="game-glossary" onClick={() => setMorningBriefOpen(true)} aria-label="Open morning brief" aria-haspopup="dialog" aria-expanded={morningBriefOpen} aria-controls={morningBriefOpen ? 'morning-brief' : undefined}><Newspaper size={17} aria-hidden="true" /><span>Brief</span></button>}<ClerkAccountControl accountExport={accountExportFlag} /></>} />
      {morningBriefOpen && citizenNation && !guestActive && <MorningBrief nationName={citizenNation.name} sections={briefSections} onNavigate={navigateGame} onClose={closeMorningBrief} />}
      {walletOpen && clerkConfigured && citizenNation?.id === 'kindle' && !guestActive && <WalletPanel sparkMinor={economy?.walletMinor} tesseraMinor={economy?.tesseraMinor} transactions={economy?.transactions} onBuyTessera={kioskOpen ? buyTessera : undefined} testFaucet={testFaucet ? { ...testFaucet, claim: claimTestFaucet } : undefined} rewards={rewardsView ? { ...rewardsView, claim: claimReward } : undefined} onClose={() => { setWalletOpen(false); requestAnimationFrame(() => (document.querySelector('.game-wallet-button') as HTMLElement | null)?.focus()); }} />}
      {qualityOrder && rewards[qualityOrder.order.id] && <ShiftQualityStep orderName={qualityOrder.order.name} cost={qualityOrder.order.cost} base={rewards[qualityOrder.order.id]} questions={qualityOrder.questions}
        onCancel={() => setQualityOrder(null)} onStart={(choice) => { const { order, ticket } = qualityOrder; setQualityOrder(null);
          const quality: QualityInput | undefined = 'skip' in choice ? choice : ticket ? { answers: choice.answers, ticket } : undefined;
          void runWork('commit-work', order, undefined, quality); }} />}
      {pendingNation && <CitizenshipDialog key={`${citizenSessionKey}:${pendingNation.id}`} nation={pendingNation} reviewStorageKey={reviewStorageKey} currentNationName={citizenNation?.name} expectedNationId={enrollmentExpectedNation}
        homeCities={enrollHomeCity ? residentCitiesForNation(pendingNation.id) : undefined}
        session={clerkConfigured ? citizenSessionStatus : 'ready'} pending={enrollmentPending} error={enrollmentError}
        onRetrySession={() => setSessionRetry(value=>value+1)} onClose={() => { if (!enrollmentLock.current) closeEnrollmentReview(); }}
        onConfirm={cityId => void confirmEnrollment(pendingNation, cityId)}
        signInControl={<><SignInButton mode="modal"><button type="button">Sign in to continue</button></SignInButton>{guestEntry}</>} />}

  </>;
}
