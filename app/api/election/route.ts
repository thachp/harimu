import {applyIdempotencyKey} from '@/lib/idempotency-key'; // #1727 §8.3
import {env} from 'cloudflare:workers';
import {accountElectionEnabled,accountElectionDatabase,accountIdFor} from '@/lib/preview-election';
import type {GameDatabase} from '@/lib/database-contract';
import {authenticatedUserId} from '@/lib/auth';
import {getDatabase} from '@/lib/db';
import {readVerification} from '@/lib/verification';
import {kindleEligibility} from '@/lib/kindle-eligibility';
import {readVoterActivity,readVoterTenure,type VoterActivityBindings} from '@/lib/kindle-voter-tenure';
import {latchAfterWrite} from '@/lib/first-week-server';
import {isSameOriginCommand,readCommandObject} from '@/lib/command-request';
import {validPetitionId} from '@/lib/collective-petitions';
import {validRanking} from '@/lib/instant-runoff';
import {trustedBallotPrivacyReady,ballotPrivacyReason} from '@/lib/ballot-privacy';
import {generalElectionSlate,type PrimaryBindings} from '@/lib/primaries';
import {presidentialCycle,presidentialWindow,type CalendarBindings} from '@/lib/election-calendars';
import {candidateIds,electionIdFor,openPreviewElection,readElection,voteReceiptStatement,anonymousBallotSql,markBallotWrittenSql,type ElectionSnapshot} from '@/lib/elections';
import {kindleVoidVoteRefusal} from '@/lib/kindle-void-votes';
import {kindleCertification,kindleCertificationEnabled} from '@/lib/kindle-certification-rules';
import {withPresidentialNextOpen} from '@/lib/kindle-presidential-next-open'; // #1655
import {presidentialTurnoutDenominator,turnoutShare,type TurnoutBindings} from '@/lib/kindle-presidential-turnout';
export const dynamic='force-dynamic';
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const preview=()=>accountElectionEnabled(env as unknown as {NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW?:string;HARIMU_ACCOUNT_ELECTION_POC_ENABLED?:string});
// #936: the election row of the latest opened window (one row per cycle); held or before day 30: the original id.
const cycleId=(now:number)=>electionIdFor(presidentialCycle(env as unknown as CalendarBindings,now));
const kindle=async(db:GameDatabase,userId:string)=>(await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{nation_id:string|null}>())?.nation_id==='kindle';
// #1016: flag off returns the snapshot unchanged (no certification key). A closed count with no confirmed result stays unchanged too.
// #1025: a certified count inside the transition week also carries certification.transition. Same object, no extra write.
// #1576: flag off returns the snapshot unchanged (no turnout key, no citizen scan). Flag on: closed results gain a derived turnout share on read; stored result_json is unchanged. Open ballots stay byte-identical (result stays null).
// #1655: flag off returns the snapshot from publishedBase unchanged (same object, no nextOpen key). Flag on: a waiting or closed ballot with no vote window running gains nextOpen; GET and the POST responses share this helper.
const published=async(snapshot:ElectionSnapshot,now:number,db:GameDatabase)=>withPresidentialNextOpen(await publishedBase(snapshot,now,db),env,now);
async function publishedBase(snapshot:ElectionSnapshot,now:number,db:GameDatabase){
 if(!kindleCertificationEnabled(env))return snapshot;
 const winnerId=snapshot.result?.winner??null;
 const winnerName=winnerId?snapshot.candidates.find(candidate=>candidate.id===winnerId)?.name??null:null;
 const certification=kindleCertification({status:snapshot.status,closesAt:snapshot.closesAt,now,confirmed:snapshot.result!==null,winnerName});
 const certified=certification?{...snapshot,certification}:snapshot;
 if(!certified.result)return certified;
 const turnout=turnoutShare(certified.result.humanBallots,await presidentialTurnoutDenominator(db,env as unknown as TurnoutBindings,now));
 return {...certified,result:{...certified.result,turnout}};
}
// #1564 / #1574 (docs §9.2): flag off or the preview exception: exactly the old {eligible,scope,reason}. Tenure flag on, Tier-1 path: also 14 real days of tenure; dormancy also on: a login in the last 14 real days.
async function voterEligibility(db:GameDatabase,userId:string,accountLevel:boolean,verification:Awaited<ReturnType<typeof readVerification>>){
 const bindings=env as unknown as VoterActivityBindings;
 const e=kindleEligibility(verification,{on:accountLevel,reason:'Signed-in Kindle citizens may vote once in this preview PoC.'},accountLevel?null:await readVoterTenure(db,bindings,userId),accountLevel?null:await readVoterActivity(db,bindings,userId));
 return {ok:e.eligible,view:{eligible:e.eligible,scope:e.scope,reason:e.reason,...(e.tenure?{tenure:e.tenure}:{}),...(e.activity?{activity:e.activity}:{})}};
}
export async function GET(request:Request){
 const userId=await authenticatedUserId(request);if(!userId)return json({error:'Sign in required.'},401);
 const accountLevel=preview(),raw=await getDatabase(),db=accountLevel?accountElectionDatabase(raw):raw;if(!await kindle(db,userId))return json({error:'This preview election is for Kindle citizens only.'},403);
 const verification=await readVerification(userId),now=Math.floor(Date.now()/1000),cid=cycleId(now),el=await voterEligibility(db,userId,accountLevel,verification);
 // #221: read-only. The election opens on POST (and citizen POSTs); a due close/count is recorded by POST and the world tick.
 // #307: with HARIMU_PRIMARIES_ENABLED off this reads nothing and returns today's candidates.
 const general=await generalElectionSlate(raw,env as unknown as PrimaryBindings,now);
 return json({...await published(await readElection(db,userId,now,accountLevel||trustedBallotPrivacyReady(),el.ok,true,general.slate,general.blocked,presidentialWindow(env as unknown as CalendarBindings,now),cid),now,db),id:accountLevel?accountIdFor(cid):cid,electionEligibility:el.view,verification});
}
// #194: a written ballot can complete a first-week goal; latch after a successful vote.
export async function POST(request:Request){
 const response=await handleVote(request);if(!response.ok)return response;
 const userId=await authenticatedUserId(request);if(!userId)return response;
 return latchAfterWrite(await getDatabase(),response,[userId],Math.floor(Date.now()/1000));
}
async function handleVote(request:Request){
 if(!isSameOriginCommand(request))return json({error:'Same-origin request required.'},403);
 // While privacy is unreviewed, refuse before authenticating or parsing a ranking.
 if(!preview()&&!trustedBallotPrivacyReady())return json({error:ballotPrivacyReason,privacyReady:false},403);
 const userId=await authenticatedUserId(request);if(!userId)return json({error:'Sign in required.'},401);
 const accountLevel=preview(),raw=await getDatabase(),db=accountLevel?accountElectionDatabase(raw):raw;if(!await kindle(db,userId))return json({error:'This preview election is for Kindle citizens only.'},403);
 const verification=await readVerification(userId),el=await voterEligibility(db,userId,accountLevel,verification);if(!el.ok)return json({error:el.view.reason,verification},403);
 let body:Record<string,unknown>;try{body=await readCommandObject(request,2048);}catch{return json({error:'Expected a bounded ranked-ballot command.'},400);}
 const idem=applyIdempotencyKey(request,body);if(idem.refusal)return idem.refusal;body=idem.body; // #1727 §8.3: Idempotency-Key fills an absent requestId, GRAY 133
 const cid=cycleId(Math.floor(Date.now()/1000)),pub=accountLevel?accountIdFor(cid):cid;
 if(body.action!=='vote'||body.electionId!==pub||!validPetitionId(body.requestId)||!validRanking(body.ranking,candidateIds))return json({error:'Rank all three candidates exactly once and use a valid ballot receipt.'},400);
 const now=Math.floor(Date.now()/1000),requestId=body.requestId;
 const general=await generalElectionSlate(raw,env as unknown as PrimaryBindings,now);
 if(general.blocked)return json({error:'The party primary has not closed. The general ballot opens with one nominee per party.'},409);
 const receipt=()=>db.prepare('SELECT election_id,clerk_user_id,ballot_written FROM civic_voter_receipts WHERE request_id=?').bind(requestId).first<{election_id:string;clerk_user_id:string;ballot_written:number}>();
 const prior=await receipt();if(prior){
  if(prior.election_id!==pub||prior.clerk_user_id!==userId||prior.ballot_written!==1)return json({error:'Ballot receipt already used.'},409);
  return json({ok:true,alreadyRecorded:true,message:'Your original ballot remains recorded. This retry does not edit its ranking.',...await published(await readElection(db,userId,now,accountLevel||trustedBallotPrivacyReady(),false,false,general.slate,false,undefined,cid),now,db),id:pub,electionEligibility:el.view,verification});
 }
 const refused=kindleVoidVoteRefusal((env as unknown as {HARIMU_KINDLE_VOID_VOTES?:string}).HARIMU_KINDLE_VOID_VOTES,userId);if(refused)return json(refused,403);
 // #918: the vote opens only inside the calendar window (day 30 + k*120, 72 h); held when HARIMU_KINDLE_CYCLE_START_AT is unset or malformed.
 await openPreviewElection(db,userId,now,accountLevel||trustedBallotPrivacyReady(),general.slate,presidentialWindow(env as unknown as CalendarBindings,now)?.opensAt??null,cid);
 await db.batch([await voteReceiptStatement(db,requestId,userId,cid,now),db.prepare(anonymousBallotSql).bind(crypto.randomUUID(),JSON.stringify(body.ranking),requestId,userId,cid),db.prepare(markBallotWrittenSql).bind(requestId,userId,cid)]);
 const saved=await receipt();if(!saved||saved.clerk_user_id!==userId||saved.election_id!==pub||saved.ballot_written!==1)return json({error:'Already voted, voting closed, or citizenship changed. Refresh your ballot status.'},409);
 return json({ok:true,...await published(await readElection(db,userId,now,accountLevel||trustedBallotPrivacyReady(),false,false,general.slate,false,undefined,cid),now,db),id:pub,electionEligibility:el.view,verification});
}
