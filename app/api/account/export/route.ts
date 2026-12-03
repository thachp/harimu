import {env} from 'cloudflare:workers';
import {authenticatedUserId} from '@/lib/auth';
import {getDatabase} from '@/lib/db';
import {accountExportEnabled,accountExportFilename,claimAccountExport,readAccountExport,releaseAccountExport} from '@/lib/account-export';
export const dynamic='force-dynamic';
const noStore={'Cache-Control':'private, no-store'};
/** #1538: GET only. The flag is checked before auth or any database access. #1553: the only write is the per-user claim row in account_export_log. */
export async function GET(request:Request){
 if(!accountExportEnabled(env))return Response.json({error:'Not found.'},{status:404,headers:noStore});
 const userId=await authenticatedUserId(request);if(!userId)return Response.json({error:'Sign in required.'},{status:401,headers:noStore});
 const now=Date.now(),db=await getDatabase();
 const claim=await claimAccountExport(db,userId,now);
 if(claim.wait>0)return Response.json({error:'You can export your data once every 10 minutes.',reason:'rate_limited'},{status:429,headers:{...noStore,'Retry-After':String(claim.wait)}});
 let body;try{body=await readAccountExport(db,userId,now);}catch(error){await releaseAccountExport(db,userId,claim).catch(()=>{});throw error;}
 return new Response(JSON.stringify(body,null,2),{status:200,headers:{...noStore,'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="${accountExportFilename(now)}"`}});
}
