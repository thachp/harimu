import {applyIdempotencyKey} from '@/lib/idempotency-key'; // #1727 §8.3
import {authenticatedUserId} from '@/lib/auth';
import {getDatabase} from '@/lib/db';
import {readTravel,startCityTravel} from '@/lib/travel';
import {isNationFoundedCity,nationFoundationTruceFields} from '@/lib/foundation-truce'; // #1547
import {env} from 'cloudflare:workers';
import {isSameOriginCommand,readCommandObject} from '@/lib/command-request';
import {bindBrasswellPortEnv,bindCorvelIslesEnv,bindDaoWorksEnv,bindDunkarPassEnv,bindDunmorrowEnv,bindMarrowMillsEnv,bindRuelWorksEnv,bindThessalyWellsEnv,bindVakkHarborEnv,CORVEL_ISLES_FLAG,CORVEL_ISLES_REGATTA_NOTE,DUNMORROW_FLAG,DUNMORROW_HEARTH_NOTE,LUME_MESA_PILGRIMAGE_NOTE,STONEHEARTH_BIRTHDAY_NOTE,STONEHEARTH_HOST_NOTE,STONEHEARTH_PLAN_NOTE,cityForNation,cityImportsFields,citySpecialtyFields,cityCaptureNote,cityCivicUnitNote,cityGovernorFields} from '@/lib/cities'; // #996 specialty, #1001 imports, #1002 capture, #1006 civic unit, #1007 governor, #1241 port, #1242 Dunmorrow, #1259 Corvel Isles, #1261 port, #1270 Ruel Works, #1271 Thessaly Wells, #1275 Marrow Mills, #1279 Dao Works, #1282 Dunkar Pass, #1373 Stonehearth host notes, #1437 Lume Mesa
import {aurelleNextCoronationDayAt} from '@/lib/aurelle-coronation-day'; // #1191 clock, read only
import {aurelleNextHearthNightAt} from '@/lib/aurelle-hearth-night'; // #1146 clock, read only
import {confluenceNextCanalFestivalAt} from '@/lib/confluence-canal-festival'; // #1165 clock, read only
import {confluenceNextCongressLanternsAt} from '@/lib/confluence-congress-lanterns'; // #1183 / #1390 clock, read only
import {fulmaraNextGrandRegattaAt} from '@/lib/fulmara-grand-regatta'; // #1178 clock, read only
import {fulmaraNextExchangeBellAt} from '@/lib/fulmara-exchange-bell'; // #1150 clock, read only
import {hoarvaleNextAuroraNightAt} from '@/lib/hoarvale-aurora-night'; // #1160 clock, read only
import {hoarvaleNextMootOpeningAt} from '@/lib/hoarvale-moot-opening'; // #1208 clock, read only
import {ilmarNextFeastOfFirstLightAt} from '@/lib/ilmar-feast-of-first-light'; // #1137 clock, read only
import {ilmarNextGreatPilgrimageAt} from '@/lib/ilmar-great-pilgrimage'; // #1196 clock, read only
import {meridianNextTurbineDayAt} from '@/lib/meridian-turbine-day'; // #1175 clock, read only
import {meridianNextCongressWeekAt} from '@/lib/meridian-congress-week'; // #1189 clock, read only
import {veldwoodNextVoteDayAt} from '@/lib/veldwood-vote-day'; // #1122 clock, read only
import {kindleCycleStartAt,type CalendarBindings} from '@/lib/election-calendars'; // #878 / #1117 cycle start
import {kindleElectionClock} from '@/lib/kindle-election'; // #1117 Ballot Night clock, read only
import {korundNextChairmanBirthdayAt} from '@/lib/korund-chairman-birthday'; // #1147 clock, read only
import {korundNextPlanDayAt} from '@/lib/korund-plan-calendar'; // #1116 clock, read only
import {spaWcBonusEnabled,spaWcNote} from '@/lib/spa-recovery'; // #798
import {cityCoResidents,cityPresence,readCityLocation} from '@/lib/city-location';
import {cityTierUnlockFields,cityTierFestivalNote,cityTierPopulationNote} from '@/lib/city-tier'; // #979 / #984 / #1014
import {cityTreatyReturn,latestCityCapture} from '@/lib/city-capture-history'; // #1028, #1078
import {peaceRevertEnabled} from '@/lib/war-peace-revert'; // #1078 same flag as #1054
import {flagOn} from '@/lib/flag-pack.mjs'; // #988 / #1003
import {readVarkandAlert} from '@/lib/varkand-alert'; // #1400: same stored Alert Level as #1220
import {cityVisitAllowed,visitPermitOpts} from '@/lib/home-move'; // #1444: reuse #992, do not consume
import {varkandFestivalHostFields} from '@/lib/varkand-red-alert-cancels'; // #1400: omit Varkand host note and date at Red
import {varkandNextLanternWatchAt} from '@/lib/varkand-lantern-watch'; // #1211 clock, read only
import {varkandNextMusterDayAt} from '@/lib/varkand-muster-day'; // #1151 clock, read only
import {varkandNextRotationDayAt} from '@/lib/varkand-rotation-day'; // #1207 clock, read only
import {seaLanesStormNote} from '@/lib/game-season'; // #1034
import {seasonAt} from '@/lib/season-yield'; // #1035 shared season: null without a clock
bindBrasswellPortEnv(env); // #1241: resident lookup reads the Worker env; flag off adds no city
bindCorvelIslesEnv(env); // #1259: resident lookup reads the Worker env; flag off adds no city
bindDunmorrowEnv(env); // #1242: resident lookup reads the Worker env; flag off adds no city
bindVakkHarborEnv(env); // #1261: same for Vakk Harbor. Flag off adds no city.
bindRuelWorksEnv(env); // #1270: resident lookup reads the Worker env; flag off adds no city
bindThessalyWellsEnv(env); // #1271: resident lookup reads the Worker env; flag off adds no city
bindMarrowMillsEnv(env); // #1275: resident lookup reads the Worker env; flag off adds no city
bindDaoWorksEnv(env); // #1279: same for Dao Works. Flag off adds no city.
bindDunkarPassEnv(env); // #1282: resident lookup reads the Worker env; flag off adds no city
export const dynamic='force-dynamic';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
async function context(request:Request){
 const userId=await authenticatedUserId(request);if(!userId)return null;
 const db=await getDatabase();const citizen=await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{nation_id:string|null}>();
 return {db,userId,nationId:citizen?.nation_id??null,now:Math.floor(Date.now()/1000)};
}

/** #1034: world clock seconds for #1035's seasonAt. No world_clock row: null, so no season and no storm note. */
async function worldClock(db:Awaited<ReturnType<typeof getDatabase>>){
 const row=await db.prepare("SELECT epoch_seconds FROM world_clock WHERE id='main'").first<{epoch_seconds:number}>().catch(()=>null);
 return row?{epochSeconds:Number(row.epoch_seconds),nowSeconds:Math.floor(Date.now()/1000)}:null;
}
async function withTierUnlocks(db:Awaited<ReturnType<typeof getDatabase>>,nationId:string,cityId:string,body:Record<string,unknown>){
 const unlocksOn=flagOn(env,'HARIMU_CITY_TIER_UNLOCKS_ENABLED');
 const noteOn=flagOn(env,'HARIMU_CITY_TIER_FESTIVAL_NOTE_ENABLED');
 const specialtyOn=flagOn(env,'HARIMU_CITY_SPECIALTY_NOTE_ENABLED'); // #996
 const captureOn=flagOn(env,'HARIMU_CITY_CAPTURE_NOTE_ENABLED'); // #1002
 const civicOn=flagOn(env,'HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED'); // #1006
 const importsOn=flagOn(env,'HARIMU_CITY_IMPORTS_NOTE_ENABLED'); // #1001 direct string still wins
 const populationOn=flagOn(env,'HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED'); // #1014
 const governorOn=flagOn(env,'HARIMU_CITY_GOVERNOR_NOTE_ENABLED'); // #1007
 const seaOn=flagOn(env,'HARIMU_SEASON_SEA_LANES_ENABLED'); // #1034
 if(!unlocksOn&&!noteOn&&!specialtyOn&&!captureOn&&!civicOn&&!importsOn&&!populationOn&&!governorOn&&!seaOn)return body;
 let tier=1;
 if(flagOn(env,'HARIMU_CITY_TIER_GROWTH_ENABLED')){
  const row=await db.prepare('SELECT tier FROM world_cities WHERE id=?').bind(cityId).first<{tier:number}>();
  if(row)tier=Number(row.tier);
 }
 let out:Record<string,unknown>={...body};
 if(unlocksOn)out={...out,...cityTierUnlockFields(tier)};
 if(noteOn)out={...out,festivalNote:cityTierFestivalNote(tier)}; // #984 read-only
 if(specialtyOn){const s=citySpecialtyFields(nationId,cityId);if(s)out={...out,...s};} // #996 catalog only
 if(captureOn){const n=cityCaptureNote(nationId,cityId);if(n)out={...out,captureNote:n};} // #1002
 if(civicOn){const n=cityCivicUnitNote(nationId);if(n)out={...out,civicUnitNote:n};} // #1006
 if(importsOn){const n=cityImportsFields(nationId,cityId);if(n)out={...out,...n};} // #1001 port / trade zone only
 if(populationOn)out={...out,populationNote:cityTierPopulationNote(tier)}; // #1014 read-only
 if(governorOn)out={...out,...cityGovernorFields(nationId,tier)}; // #1007
 if(seaOn&&/port/i.test(cityForNation(nationId,cityId)?.role??'')){const clock=await worldClock(db);const n=seasonAt(clock)==='winter'?seaLanesStormNote(clock!.epochSeconds*1000,clock!.nowSeconds*1000,true):null;if(n)out={...out,seaLanesNote:n};} // #1034 ports only (ARC #1037), winter only
 return out;
}

/** #1547: when travel is on, attach the truce only if the arrived place is a founded city of the viewer's nation, not a catalog city. */
async function viewingFoundedCityId(db:Awaited<ReturnType<typeof getDatabase>>,userId:string,nationId:string,now:number){
 if((env as unknown as {HARIMU_TRAVEL_ENABLED?:string}).HARIMU_TRAVEL_ENABLED!=='true')return null;
 const travel=await readTravel(db,userId,now,true);
 const id=travel.location?.cityId;
 if(id&&await isNationFoundedCity(db,nationId,id))return id;
 return null;
}
async function withFoundationTruce(db:Awaited<ReturnType<typeof getDatabase>>,userId:string,nationId:string,now:number,body:Record<string,unknown>){
 return {...body,...(await nationFoundationTruceFields(db,nationId,await viewingFoundedCityId(db,userId,nationId,now),now))};
}
export async function GET(request:Request){
 const ctx=await context(request);if(!ctx)return json({error:'Sign in required.'},401);if(!ctx.nationId)return json({error:'Enroll in a nation first.'},403);
 const location=await readCityLocation(ctx.db,ctx.userId,ctx.nationId,ctx.now);
 const reads=await cityReads(ctx.db,ctx.userId,ctx.nationId,location.currentCityId,ctx.now);
 return json(await withFoundationTruce(ctx.db,ctx.userId,ctx.nationId,ctx.now,await withTierUnlocks(ctx.db,ctx.nationId,location.currentCityId,{...location,...spaField(ctx.nationId,location.homeCityId,location.currentCityId),...reads,...hearthHost(ctx.nationId,location.currentCityId,ctx.now),...regattaHost(ctx.nationId,location.currentCityId,ctx.now),...await festivalHost(ctx.db,ctx.nationId,location.currentCityId,ctx.now)})));
}
export async function POST(request:Request){
 if(!isSameOriginCommand(request))return json({error:'Same-origin request required.'},403);
 const ctx=await context(request);if(!ctx)return json({error:'Sign in required.'},401);if(!ctx.nationId)return json({error:'Enroll in a nation first.'},403);
 let body:Record<string,unknown>;try{body=await readCommandObject(request);}catch{return json({error:'Invalid request.'},400);}
 const idem=applyIdempotencyKey(request,body);if(idem.refusal)return idem.refusal;body=idem.body; // #1727 §8.3: Idempotency-Key fills an absent requestId, GRAY 133
 // #123 (ARC ruling on #264): with HARIMU_TRAVEL_ENABLED on, city travel is a timed journey; the instant #19 path below is unreachable.
 if((env as unknown as {HARIMU_TRAVEL_ENABLED?:string}).HARIMU_TRAVEL_ENABLED==='true'){
  if(body.action!=='travel'||typeof body.cityId!=='string')return json({error:'Choose a city in your current nation.'},400);
  const requestId=typeof body.requestId==='string'&&/^[A-Za-z0-9-]{8,64}$/.test(body.requestId)?body.requestId:crypto.randomUUID();
  const result=await startCityTravel(ctx.db,ctx.userId,body.cityId,requestId,ctx.now,await visitPermitOpts(ctx.db,ctx.nationId,env));
  return result.ok?json({...result,timed:true}):json({error:result.error,reason:result.reason},result.status);
 }
 if(body.action!=='travel'||typeof body.cityId!=='string'||!cityForNation(ctx.nationId,body.cityId))return json({error:'Choose a city in your current nation.'},400);
 const permit=await visitPermitOpts(ctx.db,ctx.nationId,env);
 if(permit.enabled){
  const before=await readCityLocation(ctx.db,ctx.userId,ctx.nationId,ctx.now);
  if(!await cityVisitAllowed(ctx.db,ctx.userId,ctx.nationId,body.cityId,before.currentCityId,ctx.now,permit))return json({error:'permit_required',reason:'permit_required'},403);
 }
 const location=await readCityLocation(ctx.db,ctx.userId,ctx.nationId,ctx.now);
 const results=await ctx.db.batch([
 ctx.db.prepare(`DELETE FROM square_presence WHERE user_id=? AND EXISTS(SELECT 1 FROM citizens WHERE clerk_user_id=? AND nation_id=?) AND EXISTS(SELECT 1 FROM citizen_city_locations WHERE user_id=? AND nation_id=? AND current_city_id!=?)`).bind(ctx.userId,ctx.userId,ctx.nationId,ctx.userId,ctx.nationId,body.cityId),
 ctx.db.prepare(`UPDATE citizen_city_locations SET current_city_id=?,updated_at=? WHERE user_id=? AND nation_id=? AND EXISTS(SELECT 1 FROM citizens WHERE clerk_user_id=? AND nation_id=?)`).bind(body.cityId,ctx.now,ctx.userId,ctx.nationId,ctx.userId,ctx.nationId),
 ]);
 if(!results[1].meta.changes)return json({error:'Citizenship changed. Refresh your citizen before traveling.'},409);
 const current=await readCityLocation(ctx.db,ctx.userId,ctx.nationId,ctx.now);
 const reads=await cityReads(ctx.db,ctx.userId,ctx.nationId,current.currentCityId,ctx.now);
 return json(await withTierUnlocks(ctx.db,ctx.nationId,current.currentCityId,{...current,homeCityId:location.homeCityId,...spaField(ctx.nationId,location.homeCityId,current.currentCityId),...reads,...hearthHost(ctx.nationId,current.currentCityId,ctx.now),...regattaHost(ctx.nationId,current.currentCityId,ctx.now),...await festivalHost(ctx.db,ctx.nationId,current.currentCityId,ctx.now)}));
}
const spaField=(nationId:string,homeCityId:string,currentCityId:string)=>spaWcBonusEnabled(env)&&cityForNation(nationId,homeCityId)?.spa&&currentCityId===homeCityId?{spaWcNote}:{};
/** #1259: one read-only line on Corvel Isles. Both flags on, else no keys. The date is the #1178 clock (same nextAt as the government read). */
const regattaHost=(nationId:string,cityId:string,nowSeconds:number)=>nationId==='fulmara'&&cityId==='corvel-isles'&&flagOn(env,CORVEL_ISLES_FLAG)&&flagOn(env,'HARIMU_FULMARA_GRAND_REGATTA_ENABLED')?{grandRegattaNote:CORVEL_ISLES_REGATTA_NOTE,grandRegattaNextAt:fulmaraNextGrandRegattaAt(nowSeconds*1000)}:{};
/** #1242: one read-only line on Dunmorrow. Both flags on, else no keys. The date is the #1146 clock (same nextAt as the government read). */
const hearthHost=(nationId:string,cityId:string,nowSeconds:number)=>nationId==='aurelle'&&cityId==='dunmorrow'&&flagOn(env,DUNMORROW_FLAG)&&flagOn(env,'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED')?{hearthNightNote:DUNMORROW_HEARTH_NOTE,hearthNightNextAt:aurelleNextHearthNightAt(nowSeconds*1000)}:{};
/** #1285 / #1377 / #1384 / #1386 / #1393 / #1398 / #1403 / #1413: catalog cities that already host a festival, including Ringhall Vote Days, Steamgate Congress Week, Arcport Exchange Bell, Meetwater Congress Lanterns, Rimehall Opening of the Moot, Voren Light Lantern Watch, Highspire Coronation Day, and Mirrorhall Feast of First Light. Watchfast's two events use a Stonehearth-style helper, not a second catalog row. No new city flag. Both HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED and that festival's flag, else no keys. The date is that festival's clock (same nextAt as the government read). */
const festivalHosts=[
 {nationId:'hoarvale',cityId:'isling-springs',festivalFlag:'HARIMU_HOARVALE_AURORA_NIGHT_ENABLED',note:'Hosts Aurora Night',nextAt:hoarvaleNextAuroraNightAt},
 {nationId:'meridian',cityId:'shen-springs',festivalFlag:'HARIMU_MERIDIAN_TURBINE_DAY_ENABLED',note:'Hosts Turbine Day',nextAt:meridianNextTurbineDayAt},
 {nationId:'confluence',cityId:'lanu-terraces',festivalFlag:'HARIMU_CONFLUENCE_CANAL_FESTIVAL_ENABLED',note:'Hosts the Canal Festival',nextAt:confluenceNextCanalFestivalAt},
 {nationId:'veldwood',cityId:'ringhall',festivalFlag:'HARIMU_VELDWOOD_VOTE_DAY_ENABLED',note:'Hosts Vote Days',nextAt:veldwoodNextVoteDayAt}, // #1377
 {nationId:'meridian',cityId:'steamgate',festivalFlag:'HARIMU_MERIDIAN_CONGRESS_WEEK_ENABLED',note:'Hosts Congress Week',nextAt:meridianNextCongressWeekAt}, // #1384
 {nationId:'fulmara',cityId:'arcport',festivalFlag:'HARIMU_FULMARA_EXCHANGE_BELL_ENABLED',note:'Hosts the Exchange Bell',nextAt:fulmaraNextExchangeBellAt}, // #1386
 {nationId:'confluence',cityId:'meetwater',festivalFlag:'HARIMU_CONFLUENCE_CONGRESS_LANTERNS_ENABLED',note:'Hosts Congress Lanterns',nextAt:confluenceNextCongressLanternsAt}, // #1393
 {nationId:'hoarvale',cityId:'rimehall',festivalFlag:'HARIMU_HOARVALE_MOOT_OPENING_ENABLED',note:'Hosts the Opening of the Moot',nextAt:hoarvaleNextMootOpeningAt}, // #1398
 {nationId:'varkand',cityId:'voren-light',festivalFlag:'HARIMU_VARKAND_LANTERN_WATCH_ENABLED',note:'Hosts Lantern Watch',nextAt:varkandNextLanternWatchAt}, // #1403
 {nationId:'aurelle',cityId:'highspire',festivalFlag:'HARIMU_AURELLE_CORONATION_DAY_ENABLED',note:'Hosts Coronation Day',nextAt:aurelleNextCoronationDayAt}, // #1413
 {nationId:'ilmar',cityId:'mirrorhall',festivalFlag:'HARIMU_ILMAR_FEAST_OF_FIRST_LIGHT_ENABLED',note:'Hosts the Feast of First Light',nextAt:ilmarNextFeastOfFirstLightAt}, // #1413
 {nationId:'ilmar',cityId:'lume-mesa',festivalFlag:'HARIMU_ILMAR_GREAT_PILGRIMAGE_ENABLED',note:LUME_MESA_PILGRIMAGE_NOTE,nextAt:ilmarNextGreatPilgrimageAt}, // #1437
] as const;
const FORGEHAVEN_BALLOT_NOTE='Hosts Ballot Night';
/** #1375: Forgehaven hosts Ballot Night. Reuses #1285 keys. No new flag.
 *  The date is the #1117 clock at the same now. Held or unset cycle: no keys, no invented date. */
const forgehavenHost=(nowSeconds:number)=>{
 if(!flagOn(env,'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED')||!flagOn(env,'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED'))return {};
 const nextAt=kindleElectionClock(kindleCycleStartAt(env as unknown as CalendarBindings),nowSeconds*1000)?.nextBallotNightAt;
 if(!Number.isSafeInteger(nextAt)||!nextAt)return {};
 return {festivalHostNote:FORGEHAVEN_BALLOT_NOTE,festivalHostNextAt:nextAt};
};
/** #1373: Stonehearth hosts Plan Day and the Chairman's Birthday. Reuses #1285 keys. No new flag.
 *  Dates are the #1116 / #1147 clocks at the same now. Never 0 or a stand-in. Combined note uses the sooner clock. */
const stonehearthHost=(nowSeconds:number)=>{
 if(!flagOn(env,'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED'))return {};
 const plan=flagOn(env,'HARIMU_KORUND_PLAN_CALENDAR_ENABLED');
 const birthday=flagOn(env,'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED');
 if(!plan&&!birthday)return {};
 const nowMs=nowSeconds*1000;
 if(plan&&birthday){
  const planAt=korundNextPlanDayAt(nowMs);
  const birthAt=korundNextChairmanBirthdayAt(nowMs);
  return {festivalHostNote:STONEHEARTH_HOST_NOTE,festivalHostNextAt:Math.min(planAt,birthAt)};
 }
 if(plan)return {festivalHostNote:STONEHEARTH_PLAN_NOTE,festivalHostNextAt:korundNextPlanDayAt(nowMs)};
 return {festivalHostNote:STONEHEARTH_BIRTHDAY_NOTE,festivalHostNextAt:korundNextChairmanBirthdayAt(nowMs)};
};
const WATCHFAST_HOST_NOTE='Hosts Muster Day and Rotation Day';
const WATCHFAST_MUSTER_NOTE='Hosts Muster Day';
const WATCHFAST_ROTATION_NOTE='Hosts Rotation Day';
/** #1403: Watchfast hosts Muster Day and Rotation Day. Reuses #1285 keys and the #1373 Stonehearth two-event helper. No new flag.
 *  Dates are the #1151 / #1207 clocks at the same now. Never 0 or a stand-in. Combined note uses the sooner clock. */
const watchfastHost=(nowSeconds:number)=>{
 if(!flagOn(env,'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED'))return {};
 const muster=flagOn(env,'HARIMU_VARKAND_MUSTER_DAY_ENABLED');
 const rotation=flagOn(env,'HARIMU_VARKAND_ROTATION_DAY_ENABLED');
 if(!muster&&!rotation)return {};
 const nowMs=nowSeconds*1000;
 if(muster&&rotation){
  const musterAt=varkandNextMusterDayAt(nowMs);
  const rotationAt=varkandNextRotationDayAt(nowMs);
  return {festivalHostNote:WATCHFAST_HOST_NOTE,festivalHostNextAt:Math.min(musterAt,rotationAt)};
 }
 if(muster)return {festivalHostNote:WATCHFAST_MUSTER_NOTE,festivalHostNextAt:varkandNextMusterDayAt(nowMs)};
 return {festivalHostNote:WATCHFAST_ROTATION_NOTE,festivalHostNextAt:varkandNextRotationDayAt(nowMs)};
};
const festivalHost=async(db:Awaited<ReturnType<typeof getDatabase>>,nationId:string,cityId:string,nowSeconds:number)=>{
 const fields=nationId==='kindle'&&cityId==='forgehaven'?forgehavenHost(nowSeconds):nationId==='korund'&&cityId==='stonehearth'?stonehearthHost(nowSeconds):nationId==='varkand'&&cityId==='watchfast'?watchfastHost(nowSeconds):(()=>{
  const row=festivalHosts.find(host=>host.nationId===nationId&&host.cityId===cityId);
  return row&&flagOn(env,'HARIMU_CITY_FESTIVAL_HOST_NOTE_ENABLED')&&flagOn(env,row.festivalFlag)?{festivalHostNote:row.note,festivalHostNextAt:row.nextAt(nowSeconds*1000)}:{};
 })();
 if(nationId!=='varkand'||!('festivalHostNote' in fields)||!flagOn(env,'HARIMU_VARKAND_RED_ALERT_CANCELS_ENABLED')||!flagOn(env,'HARIMU_VARKAND_ALERT_ENABLED'))return fields;
 return varkandFestivalHostFields(nationId,fields,(await readVarkandAlert(db)).level,true,true); // #1401: same #1220 gate hides Watchfast and Voren Light at Red
};
/** #1028: flag off keeps the two existing reads, in order, and does not touch city_captures. Flag on overlaps one indexed capture read with those reads.
 *  #1078: HARIMU_WAR_PEACE_REVERT_ENABLED off does not read city_treaty_returns, so the history object stays the capture alone. */
async function cityReads(db:Awaited<ReturnType<typeof getDatabase>>,userId:string,nationId:string,cityId:string,now:number){
 const includeResidentIds=flagOn(env,'HARIMU_REPORTS_ENABLED');
 const residents=()=>cityCoResidents(db,userId,nationId,cityId,now,{includeResidentIds});
 const pack=<T extends {coResidents:unknown}>(reads:T)=>includeResidentIds?{...reads,reportsEnabled:true}:reads;
 if(!flagOn(env,'HARIMU_CITY_CAPTURE_HISTORY_ENABLED'))return pack({presence:await cityPresence(db,nationId,now),coResidents:await residents()});
 const [presence,coResidents,captureHistory]=await Promise.all([cityPresence(db,nationId,now),residents(),latestCityCapture(db,nationId,cityId)]);
 if(!captureHistory||!peaceRevertEnabled(env))return pack({presence,coResidents,...(captureHistory?{captureHistory}:{})});
 const treatyReturn=await cityTreatyReturn(db,nationId,cityId);
 return pack({presence,coResidents,captureHistory:treatyReturn?{...captureHistory,treatyReturn}:captureHistory});
}
