import {foundingNewsItems,readFoundingEvents} from './founding-period'; // #612
import {editionHeadlines,newsEditions} from './news-editions'; // #1443
import {AURELLE_BROADSHEETS_FLAG,KINDLE_NEWSPAPERS_FLAG,readPlayerArticles} from './kindle-newspapers'; // #1453, #1475
import {KORUND_STATE_MEDIA_FLAG,readKorundStateMediaArticles} from './korund-state-media.ts'; // #1469
import type {GameDatabase} from './database-contract';
import type { GovernmentSnapshot } from './government';
import { publicGovernmentSnapshot, governmentDisclosure } from './government-disclosure';
import { presidiumRumors, readPresidium } from './korund-presidium';
import { readWars, warNewsItems } from './war'; // #309
import { radioTunedToday } from './korund-hidden-radio.ts'; // #1598
import {peaceRevertEnabled,peaceRevertNewsItems} from './war-peace-revert'; // #1054
import {flagOn} from './flag-pack.mjs'; // #988
import {cityFoundingNewsItems,readFoundedExpeditions} from './city-expedition-travel'; // #1537
import { readTreaties, treatyNewsItems } from './diplomacy'; // #308
import { embargoNewsItems, readEmbargoes } from './embargo'; // #363
import { BORDER_INCIDENTS_FLAG, borderIncidentNewsItems } from './border-incidents'; // #1527
import { goodsSanctionNewsItems, readGoodsSanctions } from './goods-sanctions'; // #601
import { undergroundNewsItems } from './korund-underground'; // #295
import { rallyNewsItems } from './rallies'; // #867
import { korundWeeklyQuotaFood } from './korund-coupons'; // #981 target, same constant as the quota bar
import { korundPlanStatLine, korundPlanWindow, planFulfilmentPercent } from './korund-plan-stats'; // #981
import { chairmanBirthdayNewsItems } from './korund-chairman-birthday-day.ts'; // #1626
import { productionDriveNewsItems } from './korund-production-drive.ts'; // #1608
import { planDayNewsItems } from './korund-plan-day.ts'; // #1616
import { peoplesCongressNewsItems } from './korund-peoples-congress-day.ts'; // #1623
import { aurelleCoronationDayNewsItems } from './aurelle-coronation-day-ceremony.ts'; // #1637
import { aurelleHearthNightNewsItems } from './aurelle-hearth-night-ceremony.ts'; // #1654
import { aurelleCharterFairNewsItems } from './aurelle-charter-fair-ceremony.ts'; // #1660
import { orderAurelleCeremonies } from './aurelle-ceremony-order.ts'; // #1677 explicit docs §7.5 order for same-instant Aurelle ceremonies
import { kindleBallotNightNewsItems } from './kindle-ballot-night-ceremony.ts'; // #1645
import { kindleFoundersForgeNewsItems } from './kindle-founders-forge-ceremony.ts'; // #1663
import { kindleMarketBellNewsItems } from './kindle-market-bell-ceremony.ts'; // #1671
import { aurelleCourtGazetteNewsItems } from './aurelle-court-gazette-edition.ts'; // #1674
import { kindleCycleStartAt } from './election-calendars.ts'; // #1645

export type NewsItem = {id:string;title:string;text:string;occurredAt:number;source:'system'|'deterministic'|'model'|'player';kind?:NewsItemKind;paperName?:string;authorName?:string;paragraphs?:string[];tag?:string};
/** record: system ledger fact; template: Korund State Media template built only from ledger figures; decree: Aurelle court gazette entry; article: model-written article; player-article: a bylined Kindle paper or Aurelle broadsheet. */
export type NewsItemKind='record'|'template'|'decree'|'article'|'player-article';
/** #981: one State Media line for the open week's food quota. Absent when the flag is off. `line` is the only text a citizen is shown. */
export type KorundPlanStat = { resource: 'food'; output: number; target: number; percent: number; line: string };
export type NationalNews = {nationId:string;title:string;style:'press'|'state'|'court';fetchedAt:number;statistics:{citizens:number;completedShifts:number;food:number};items:NewsItem[];templatesOnly?:boolean;personaMuted?:boolean;planStat?:KorundPlanStat;reportsEnabled?:boolean};
const editions={kindle:{title:'Kindle Press',style:'press'},korund:{title:'Korund State Media',style:'state'},aurelle:{title:'Aurelle Court Gazette',style:'court'}} as const;

/** The same flag set the news route passes to readNationalNews, so a report sees the edition the citizen can already read. */
export function newsEditionOptions(raw: object, userId: string) {
 const env = raw as { HARIMU_KORUND_PRESIDIUM_ENABLED?: string; HARIMU_WAR_ENABLED?: string; HARIMU_DIPLOMACY_ENABLED?: string; HARIMU_EMBARGO_ENABLED?: string; HARIMU_TARGETED_SANCTIONS_ENABLED?: string; HARIMU_FAITH_ENABLED?: string; HARIMU_FOUNDING_PERIOD_ENABLED?: string; HARIMU_KINDLE_RALLIES_ENABLED?: string; HARIMU_CHAT_SHADOW_MUTE?: string };
 const on = (key: keyof typeof env) => env[key] === 'true';
 return { korundPresidium: on('HARIMU_KORUND_PRESIDIUM_ENABLED'), war: on('HARIMU_WAR_ENABLED'), diplomacy: on('HARIMU_DIPLOMACY_ENABLED'), embargo: on('HARIMU_EMBARGO_ENABLED'), targetedSanctions: on('HARIMU_TARGETED_SANCTIONS_ENABLED'), faith: on('HARIMU_FAITH_ENABLED'), foundingPeriod: on('HARIMU_FOUNDING_PERIOD_ENABLED'), expeditionTravel: flagOn(raw, 'HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED'), rallies: on('HARIMU_KINDLE_RALLIES_ENABLED'), planStats: flagOn(raw, 'HARIMU_KORUND_PLAN_STATS_ENABLED'), peaceRevert: peaceRevertEnabled(raw), confluence: flagOn(raw, 'HARIMU_CONFLUENCE_ENABLED'), ...(flagOn(raw, BORDER_INCIDENTS_FLAG) ? { borderIncidents: true } : {}), ...(flagOn(raw, KINDLE_NEWSPAPERS_FLAG) ? { kindleNewspapers: true, readerId: userId, shadowMute: env.HARIMU_CHAT_SHADOW_MUTE } : {}), ...(flagOn(raw, AURELLE_BROADSHEETS_FLAG) ? { aurelleBroadsheets: true, readerId: userId, shadowMute: env.HARIMU_CHAT_SHADOW_MUTE } : {}), ...(flagOn(raw, KORUND_STATE_MEDIA_FLAG) ? { korundStateMedia: true, readerId: userId, shadowMute: env.HARIMU_CHAT_SHADOW_MUTE } : {}), ...(flagOn(raw, 'HARIMU_KORUND_HIDDEN_RADIO_ENABLED') ? { radioListen: true, readerId: userId } : {}), ...(flagOn(raw, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED') ? { chairmanBirthday: true } : {}), ...(flagOn(raw, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED') ? { productionDrive: true, planDay: true } : {}), ...(flagOn(raw, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED') ? { peoplesCongress: true } : {}), ...(flagOn(raw, 'HARIMU_AURELLE_CORONATION_DAY_ENABLED') ? { coronationDay: true } : {}), ...(flagOn(raw, 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED') ? { hearthNight: true } : {}), ...(flagOn(raw, 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED') ? { charterFair: true } : {}), ...(flagOn(raw, 'HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED') ? { courtGazette: true } : {}), ...(flagOn(raw, 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED') ? { ballotNight: { cycleStartSeconds: kindleCycleStartAt(raw as { HARIMU_KINDLE_CYCLE_START_AT?: string }) } } : {}), ...(flagOn(raw, 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED') ? { foundersForgeDay: true } : {}), ...(flagOn(raw, 'HARIMU_KINDLE_MARKET_BELL_ENABLED') ? { marketBell: true } : {}) };
}

/** Derived from durable records; this reader never publishes or changes a game event. */
export async function readNationalNews(db:GameDatabase,nationId:string,now:number,options:{korundPresidium?:boolean;war?:boolean;peaceRevert?:boolean;faith?:boolean;diplomacy?:boolean;embargo?:boolean;targetedSanctions?:boolean;foundingPeriod?:boolean;expeditionTravel?:boolean;rallies?:boolean;planStats?:boolean;confluence?:boolean;kindleNewspapers?:boolean;aurelleBroadsheets?:boolean;korundStateMedia?:boolean;borderIncidents?:boolean;readerId?:string;shadowMute?:unknown;radioListen?:boolean;chairmanBirthday?:boolean;productionDrive?:boolean;planDay?:boolean;peoplesCongress?:boolean;coronationDay?:boolean;hearthNight?:boolean;charterFair?:boolean;ballotNight?:{cycleStartSeconds:number|null};foundersForgeDay?:boolean;marketBell?:boolean;courtGazette?:boolean}={}):Promise<NationalNews|null> {
 if(nationId==='confluence')return options.confluence?readConfluenceCurrentDaily(db,now):null; // #1443 existing opening flag; no new flag
 if(!Object.hasOwn(editions,nationId))return null;
 const edition=editions[nationId as keyof typeof editions];
 if(!edition)return null;
 const ledger=nationId==='kindle'?`SELECT CAST(strftime('%s',s.settled_at) AS INTEGER) AS occurred_at,s.quantity AS food FROM shift_settlements s JOIN work_shifts w ON w.id=s.shift_id WHERE w.work_order_id='harvest'`
  :nationId==='korund'?'SELECT settled_at AS occurred_at,food_output AS food FROM korund_settlements':'SELECT settled_at AS occurred_at,food_output AS food FROM aurelle_settlements';
 const allLedger=nationId==='kindle'?`SELECT CAST(strftime('%s',s.settled_at) AS INTEGER) AS occurred_at,CASE WHEN s.item='food' THEN s.quantity ELSE 0 END AS food FROM shift_settlements s JOIN work_shifts w ON w.id=s.shift_id WHERE w.work_order_id IN ('harvest','freight','archive')`:ledger;
 const [register,totals,receipts,tick,accessions,trades]=await Promise.all([
  db.prepare('SELECT COUNT(*) AS citizens FROM citizens WHERE nation_id=?').bind(nationId).first<{citizens:number}>(),
  db.prepare(`SELECT COUNT(*) AS shifts,COALESCE(SUM(food),0) AS food FROM (${allLedger})`).first<{shifts:number;food:number}>(),
  db.prepare(`SELECT occurred_at,COUNT(*) AS shifts,SUM(food) AS food FROM (${allLedger}) GROUP BY occurred_at ORDER BY occurred_at DESC LIMIT 12`).all<{occurred_at:number;shifts:number;food:number}>(),
  db.prepare('SELECT tick,processed_at,proposals_json FROM world_ticks ORDER BY tick DESC LIMIT 1').first<{tick:number;processed_at:number;proposals_json:string}>(),
  db.prepare("SELECT CAST(strftime('%s',created_at) AS INTEGER) AS occurred_at,COUNT(*) AS citizens FROM citizens WHERE nation_id=? AND nation_changes=0 GROUP BY occurred_at ORDER BY occurred_at DESC LIMIT 6").bind(nationId).all<{occurred_at:number;citizens:number}>(),
  nationId==='kindle'?db.prepare("SELECT occurred_at,COUNT(*) AS trades,SUM(ABS(quantity_delta)) AS quantity FROM citizen_economy_events WHERE kind IN ('buy','sell') GROUP BY occurred_at ORDER BY occurred_at DESC LIMIT 6").all<{occurred_at:number;trades:number;quantity:number}>():nationId==='aurelle'?db.prepare("SELECT r.occurred_at,COUNT(*) AS trades,SUM(p.quantity) AS quantity FROM aurelle_purchases p JOIN aurelle_receipts r ON r.id=p.id GROUP BY r.occurred_at ORDER BY r.occurred_at DESC LIMIT 6").all<{occurred_at:number;trades:number;quantity:number}>():db.prepare("SELECT occurred_at,COUNT(*) AS trades,SUM(quantity) AS quantity FROM korund_rations GROUP BY occurred_at ORDER BY occurred_at DESC LIMIT 6").all<{occurred_at:number;trades:number;quantity:number}>(),
 ]);
 const items:NewsItem[]=receipts.results.map(row=>({id:`${nationId}:work:${row.occurred_at}`,title:nationId==='korund'?'Production brigade report':nationId==='aurelle'?'Royal estate service recorded':'Workplace settlement recorded',text:`${row.shifts} completed shift${row.shifts===1?'':'s'} recorded. ${row.food} food ${nationId==='kindle'?'earned by citizens':'contributed to the public food supply'}.`,occurredAt:row.occurred_at*1000,source:'system'}));
 for(const row of accessions.results)items.push({id:`${nationId}:register:${row.occurred_at}`,title:'Citizenship recorded',text:`${row.citizens} citizen${row.citizens===1?'':'s'} joined the national register. Names and account identities are not published in this feed.`,occurredAt:row.occurred_at*1000,source:'system'});
 for(const row of trades.results)items.push({id:`${nationId}:market:${row.occurred_at}`,title:nationId==='korund'?'Ration distribution recorded':nationId==='aurelle'?'Royal store transactions recorded':'Merchant trades recorded',text:`${row.trades} ${nationId==='korund'?'ration issuance':'transaction'}${row.trades===1?'':'s'} recorded · ${row.quantity} goods transferred. No private wallets or household balances are published.`,occurredAt:row.occurred_at*1000,source:'system'});
 for(const item of items)item.kind='record';
 if(nationId==='korund')for(const row of receipts.results)items.push({id:`korund:template:${row.occurred_at}`,title:korundTemplateHeadline(row.food),text:`The brigades of Korund report ${row.shifts} completed shift${row.shifts===1?'':'s'} and ${row.food} food delivered to the common store. Every worker strengthens the plan. (State Media template · the figures are copied from the system ledger and cannot be edited.)`,occurredAt:row.occurred_at*1000,source:'deterministic',kind:'template'});
 if(nationId==='aurelle')for(const row of accessions.results)items.push({id:`aurelle:decree:register:${row.occurred_at}`,title:'By order of the Crown: new subjects received',text:`Hear ye. The Herald proclaims that ${row.citizens} new subject${row.citizens===1?' has':'s have'} sworn the oath and been entered in the royal register. This gazette entry records a fact; it grants no charter, fief or title.`,occurredAt:row.occurred_at*1000,source:'deterministic',kind:'decree'});
 if(nationId==='korund'&&options.korundPresidium)for(const r of presidiumRumors(await readPresidium(db)))items.push({...r,source:'deterministic',kind:'template'}); // #70 State Media rumors
 if(nationId==='korund'&&options.faith)items.push(...await undergroundNewsItems(db,Math.floor(now/1000))); // #295 State Media inspection rumors, derived on read (no faith, shrine or person named)
 if(options.war){const revealForeign=options.radioListen===true&&nationId==='korund'&&Boolean(options.readerId)&&await radioTunedToday(db,options.readerId!,Math.floor(now/1000));items.push(...warNewsItems((await readWars(db,Math.floor(now/1000))).wars,nationId,{revealForeign}));} // #309, #1598 radio can reveal omitted foreign headlines
 if(options.peaceRevert)items.push(...await peaceRevertNewsItems(db,nationId)); // #1054 one line naming how many squares returned
 if(options.diplomacy)items.push(...treatyNewsItems((await readTreaties(db,Math.floor(now/1000))).treaties,nationId)); // #308 ratification and broken-pact lines, derived on read
 if(options.rallies&&nationId==='kindle')for(const r of await rallyNewsItems(db))items.push({id:r.id,title:r.title,text:r.text,occurredAt:r.occurredAt,source:'deterministic',kind:'template'}); // #867 AI-labeled rally clips
 if(options.foundingPeriod)items.push(...foundingNewsItems(await readFoundingEvents(db),nationId)); // #612 day-30 event line, derived on read
 if(options.expeditionTravel)items.push(...cityFoundingNewsItems(await readFoundedExpeditions(db,nationId),nationId)); // #1537 founded land-copy news on arrival, derived on read
 if(options.targetedSanctions)items.push(...goodsSanctionNewsItems((await readGoodsSanctions(db)).sanctions,nationId)); // #601 impose and lift lines, derived on read
 if(options.embargo)items.push(...embargoNewsItems((await readEmbargoes(db)).embargoes,nationId)); // #363 impose and lift lines, derived on read
 if(options.borderIncidents)items.push(...await borderIncidentNewsItems(db,nationId)); // #1527 one wire line per incident naming this nation, derived on read
 if(nationId==='korund'&&options.chairmanBirthday)items.push(...chairmanBirthdayNewsItems(now)); // #1626 title-only Birthday on the #1147 Birthday UTC day
 if(nationId==='korund'&&options.productionDrive)items.push(...productionDriveNewsItems(now)); // #1608 open/close templates on the Rally UTC day, derived from #1116 instants
 if(nationId==='korund'&&options.planDay)items.push(...planDayNewsItems(now)); // #1616 Plan Day template on the #1116 Plan Day UTC day
 if(nationId==='korund'&&options.peoplesCongress)items.push(...peoplesCongressNewsItems(now)); // #1623 Congress template on the #1170 Congress UTC day
 if(nationId==='aurelle'&&options.coronationDay)items.push(...aurelleCoronationDayNewsItems(now)); // #1637 aurelle-coronation Gazette template on the #1191 Coronation Day UTC day
 if(nationId==='aurelle'&&options.hearthNight)items.push(...aurelleHearthNightNewsItems(now)); // #1654 aurelle-hearth-night Gazette template on the #1146 Hearth Night UTC day, after Coronation Day
 if(nationId==='aurelle'&&options.charterFair)items.push(...aurelleCharterFairNewsItems(now)); // #1660 aurelle-charter-fair Gazette template on the #1197 Charter Fair UTC day, after Hearth Night
 if(nationId==='kindle'&&options.ballotNight)items.push(...kindleBallotNightNewsItems(options.ballotNight.cycleStartSeconds,now)); // #1645 kindle-ballot-night Press template on the #1117 Ballot Night UTC day
 if(nationId==='kindle'&&options.foundersForgeDay)items.push(...kindleFoundersForgeNewsItems(now)); // #1663 #209 founders-forge-day festival entry on the #1145 Founders' Forge Day UTC day, after Ballot Night
 if(nationId==='kindle'&&options.marketBell)items.push(...kindleMarketBellNewsItems(now)); // #1671 #209 market-bell festival entry on the #1164 Market Bell UTC day, after Founders' Forge Day
 if(nationId==='aurelle'&&options.courtGazette)items.push(...await aurelleCourtGazetteNewsItems(db)); // #1674 newest 6 stored court-gazette rows as decree items; flag off never queries
 if(tick){
  const proposals=JSON.parse(tick.proposals_json) as (GovernmentSnapshot|null)[];
  const snapshot=publicGovernmentSnapshot(proposals.find(proposal=>proposal?.nationId===nationId)??null);
  if(snapshot){const disclosure=governmentDisclosure(snapshot);items.push({id:`${nationId}:policy:${tick.tick}`,title:nationId==='aurelle'?`By order of the Crown: ${disclosure.title}`:disclosure.title,text:nationId==='aurelle'?`The Herald proclaims: ${disclosure.text}`:disclosure.text,occurredAt:tick.processed_at*1000,source:'deterministic',kind:nationId==='aurelle'?'decree':'record'});}
 }
 const planStat = nationId === 'korund' && options.planStats ? await readKorundPlanStat(db, now) : undefined;
 if(nationId==='kindle'&&options.kindleNewspapers&&options.readerId)items.push(...await readPlayerArticles(db,'kindle',options.readerId,options.shadowMute)); // #1453 flag off never queries
 if(nationId==='aurelle'&&options.aurelleBroadsheets&&options.readerId)items.push(...await readPlayerArticles(db,'aurelle',options.readerId,options.shadowMute)); // #1475 flag off never queries
 if(nationId==='korund'&&options.korundStateMedia&&options.readerId)items.push(...await readKorundStateMediaArticles(db,options.readerId,now,options.shadowMute)); // #1469 flag off never queries
 return {nationId,...edition,fetchedAt:now,statistics:{citizens:register?.citizens??0,completedShifts:totals?.shifts??0,food:totals?.food??0},...(planStat ? {planStat} : {}),items:orderAurelleCeremonies(items.sort((a,b)=>b.occurredAt-a.occurredAt)).slice(0,12)};
}


/** #1443: Confluence's official paper, The Current Daily (§18.2). Shift counts come only from
 *  nation_wage_settlements (#490). Food, trades and market quantity stay 0 this slice — no invented basket. */
async function readConfluenceCurrentDaily(db:GameDatabase,now:number):Promise<NationalNews>{
 const edition=newsEditions.confluence;
 const [register,totals]=await Promise.all([
  db.prepare('SELECT COUNT(*) AS citizens FROM citizens WHERE nation_id=?').bind('confluence').first<{citizens:number}>(),
  db.prepare('SELECT COUNT(*) AS shifts FROM nation_wage_settlements WHERE nation_id=?').bind('confluence').first<{shifts:number}>(),
 ]);
 const citizens=Number(register?.citizens??0),shifts=Number(totals?.shifts??0);
 const items=editionHeadlines('confluence',{shifts,food:0,trades:0,quantity:0,citizens}).map((h,i)=>({id:`confluence:template:${i}`,title:h.title,text:h.text,occurredAt:now,source:'deterministic' as const,kind:'template' as const}));
 return {nationId:'confluence',title:edition.outlet,style:'state',fetchedAt:now,statistics:{citizens,completedShifts:shifts,food:0},items};
}

/** #981: open-week food summed from korund_settlements, percent against the weekly quota. Read-only; flag off never calls it.
 *  #1388: a week with no settlement rows has no measured fulfilment — omit the widget rather than publish a COALESCE 0% stand-in (§18.2, same rule as #1367 poster fills). A week that settled 0 food is still a real figure. */
async function readKorundPlanStat(db:GameDatabase,nowMs:number):Promise<KorundPlanStat|undefined> {
 const now = Math.floor(nowMs / 1000);
 const clock = await db.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first<{epoch_seconds:number}>();
 const epoch = clock ? Number(clock.epoch_seconds) : Math.floor(now / 7200) * 7200;
 const span = korundPlanWindow(epoch, now);
 const row = await db.prepare('SELECT COUNT(*) AS settled, COALESCE(SUM(food_output),0) AS plan_food FROM korund_settlements WHERE settled_at>=? AND settled_at<?').bind(span.start, span.end).first<{settled:number;plan_food:number}>();
 if (Number(row?.settled ?? 0) === 0) return undefined;
 const output = Number(row?.plan_food ?? 0), target = korundWeeklyQuotaFood, percent = planFulfilmentPercent(output, target), line = korundPlanStatLine(output, target);
 return line && percent !== null ? { resource: 'food', output, target, percent, line } : undefined;
}

/** State Media spin lives only in the words; numbers always come from the ledger row. */
export function korundTemplateHeadline(food:number):string{
 return food>0?'Brigades deliver for the common store!':'Brigades stand ready for the next plan period!';
}
