'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {resumeRoute,prepare,take,remember}=require('../work/app/update-workspace.cjs');
const history='https://softbillbooks.com/history';
const editor='https://softbillbooks.com/invoices/new';
function fixture(url,{confirm=true,saved=true,dirty=false,popup=false}={}){
  const events=[];
  const wc={getURL:()=>url,isDestroyed:()=>false,executeJavaScript:async code=>{
    assert.match(code,/Save as Draft/);events.push('save');return saved?{confirmed:true}:false;
  }};
  return {events,options:{contents:()=>wc,dirty:()=>dirty,popup:()=>popup,
    ask:async()=>{events.push('ask');return {response:confirm?1:0};},
    storage:{cookies:{flushStore:async()=>events.push('cookies')},flushStorageData:()=>events.push('storage')}}};
}
test('save confirmed before either quit mode can flush and remember the workspace',async()=>{
  for(const [url,route] of [[editor,'/history'],[editor+'?id=existing_123&token=sensitive','/invoices/new?id=existing_123']]){
    const f=fixture(url);assert.equal(await prepare(f.options),route);
    assert.deepEqual(f.events,['ask','save','cookies','storage']);
  }
});
test('cancel, rejected save, unfinished form and external payment window leave work open',async()=>{
  for(const [url,settings] of [[editor,{confirm:false}],[history,{dirty:true,confirm:false}]]){
    const f=fixture(url,settings);assert.equal(await prepare(f.options),null);assert.deepEqual(f.events,['ask']);
  }
  for(const [url,settings] of [[editor,{saved:false}],[history,{popup:true}],['https://checkout.stripe.com/',{}]]){
    const f=fixture(url,settings);await assert.rejects(prepare(f.options));assert.ok(!f.events.includes('storage'));
  }
});
test('restore only same-product allowed routes, for the version actually installed',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'softbill-route-'));
  try{
    assert.equal(resumeRoute(history+'?access_token=redacted'),'/history');
    for(const url of ['https://example.com/history','https://softbillbooks.com/auth?code=x','https://softbillbooks.com/auth/callback'])assert.equal(resumeRoute(url),'');
    remember(root,'/history','1.2.2');assert.equal(take(root,'1.2.1'),'');assert.equal(take(root,'1.2.2'),'/history');assert.equal(take(root,'1.2.2'),'');
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('require a signature bound to this manifest before trusting release metadata',()=>{
  const {verifyRelease}=require('../work/app/release-verify.cjs');
  const bytes=Buffer.from('{"version":"1.2.2"}');
  assert.throws(()=>verifyRelease('1.2.2',bytes,{dsseEnvelope:{}}),/over the release manifest/);
  assert.throws(()=>verifyRelease('1.2.2',bytes,{messageSignature:{messageDigest:{algorithm:'SHA2_256',digest:'wrong'}}}),/digest mismatch/);
});
