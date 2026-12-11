/** #1732: POST /api/news enforces the same same-origin guard as the other player writes (isSameOriginCommand from
 *  lib/command-request.ts): a cross-origin or missing Origin gets 403 {error:'Same-origin request required.'}.
 *  The check runs after the sign-in check and before the body is read. GET /api/news is unchanged.
 *  The mutant (removing the guard) runs in a mutantTree() copy only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {localRuntime} from './helpers/local-runtime.mjs';
import {mutantTree} from './helpers/mutant-tree.mjs';

const KINDLE_FLAG='HARIMU_KINDLE_NEWSPAPERS_ENABLED';
const STATE_MEDIA_FLAG='HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED';
const ORIGIN_ERROR={error:'Same-origin request required.'};
const fixture='https://fixture.invalid';
const evil='https://evil.invalid';

async function setup(t){
  const r=await localRuntime();t.after(()=>r.close());
  r.setFixtureEnv(KINDLE_FLAG,'true');
  r.setFixtureEnv(STATE_MEDIA_FLAG,'true');
  const route=await r.importModule('app/api/news/route.ts');
  const {identify}=await r.importModule('lib/auth.ts');
  /** Direct POST so the Origin header can be left out entirely. */
  const direct=async(method,user,body,origin)=>{
    const headers={'Content-Type':'application/json'};
    if(origin!==undefined)headers.Origin=origin;
    const request=new Request(`${fixture}/api/news`,method==='GET'?{headers}:{method:'POST',headers,body:JSON.stringify(body)});
    if(user)identify(request,user);
    const response=await route[method](request);
    return {status:response.status,cache:response.headers.get('Cache-Control'),data:await response.json()};
  };
  return {r,direct};
}
const found=()=>({action:'found-paper',requestId:randomUUID(),name:'Harbor Ledger'});
const papers=async r=>(await r.db.prepare('SELECT COUNT(*) AS n FROM kindle_newspapers').first()).n;

test('#1732 a cross-origin POST /api/news is rejected with 403 and writes nothing',async t=>{
  const {r}=await setup(t);
  const cross=await r.call('news','alice',found(),evil);
  assert.equal(cross.status,403);
  assert.deepEqual(cross.data,ORIGIN_ERROR);
  assert.equal(cross.cache,'private, no-store');
  assert.equal(await papers(r),0);
  // Same mismatch on the Korund State Media action.
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run();
  const stateMedia=await r.call('news','bob',{action:'file-state-media',requestId:randomUUID(),entryId:'ksm-city'},evil);
  assert.equal(stateMedia.status,403);
  assert.deepEqual(stateMedia.data,ORIGIN_ERROR);
});

test('#1732 a POST with no Origin is rejected like a cross-origin POST',async t=>{
  const {r,direct}=await setup(t);
  const missing=await direct('POST','alice',found(),undefined);
  assert.equal(missing.status,403);
  assert.deepEqual(missing.data,ORIGIN_ERROR);
  assert.equal(missing.cache,'private, no-store');
  const cross=await direct('POST','alice',found(),evil);
  assert.equal(cross.status,missing.status);
  assert.deepEqual(cross.data,missing.data);
  assert.equal(await papers(r),0);
});

test('#1732 a same-origin POST /api/news still works',async t=>{
  const {r,direct}=await setup(t);
  const ok=await r.call('news','alice',found());
  assert.equal(ok.status,200,ok.data.error);
  assert.equal(await papers(r),1);
  const directOk=await direct('POST','bob',found(),fixture);
  assert.equal(directOk.status,200,directOk.data.error);
  assert.equal(await papers(r),2);
});

test('#1732 the origin check runs after the sign-in check and before the body is read',async t=>{
  const {direct}=await setup(t);
  assert.equal((await direct('POST',null,found(),evil)).status,401);
  const badBody=await direct('POST','alice','not an object',evil);
  assert.equal(badBody.status,403);
  assert.deepEqual(badBody.data,ORIGIN_ERROR);
});

test('#1732 GET /api/news is unaffected by Origin',async t=>{
  const {r,direct}=await setup(t);
  const base=await r.call('news','alice');
  assert.equal(base.status,200);
  for(const origin of [undefined,fixture,evil]){
    const got=await direct('GET','alice',undefined,origin);
    assert.equal(got.status,200,String(origin));
    assert.deepEqual(got.data,base.data,String(origin));
  }
});

test('#1732 mutant: removing the same-origin guard from POST /api/news fails the cross-origin test (mutantTree copy only)',()=>{
  const unit='tests/news-same-origin-1732.test.mjs';
  const pattern='#1732 a cross-origin POST';
  const line=" if(!isSameOriginCommand(request))return privateJson({error:'Same-origin request required.'},403); // #1732: same guard as the other player writes\n";
  const tree=mutantTree();
  try{
    const base=tree.run([unit],pattern);
    assert.equal(base.status,0,`baseline must pass:\n${base.stdout}\n${base.stderr}`);
    assert.match(base.stdout,/^(?:ℹ|#) pass [1-9]/m,'baseline must run at least one test');
    const restore=tree.mutate('app/api/news/route.ts',line,'');
    try{
      const result=tree.run([unit],pattern);
      assert.notEqual(result.status,0,`mutant survived:\n${result.stdout}\n${result.stderr}`);
    }finally{restore();}
  }finally{tree.close();}
});
