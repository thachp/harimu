import {env} from 'cloudflare:workers';
import {authenticatedUserId} from '@/lib/auth';
import {getDatabase} from '@/lib/db';
import {accountExportEnabled,accountExportFilename,readAccountExport,releaseAccountExportSlot,takeAccountExportSlot} from '@/lib/account-export';
export const dynamic='force-dynamic';
const noStore={'Cache-Control':'private, no-store'};
/** #1538: GET only. The flag is checked before auth or any database access; nothing is written. */
export async function GET(request:Request){
 if(!accountExportEnabled(env))return Response.json({error:'Not found.'},{status:404,headers:noStore});
 const userId=await authenticatedUserId(request);if(!userId)return Response.json({error:'Sign in required.'},{status:401,headers:noStore});
 const now=Date.now();
 const wait=takeAccountExportSlot(userId,now);
 if(wait>0)return Response.json({error:'You can export your data once every 10 minutes.',reason:'rate_limited'},{status:429,headers:{...noStore,'Retry-After':String(wait)}});
 let body;try{body=await readAccountExport(await getDatabase(),userId,now);}catch(error){releaseAccountExportSlot(userId);throw error;}
 return new Response(JSON.stringify(body,null,2),{status:200,headers:{...noStore,'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="${accountExportFilename(now)}"`}});
}
