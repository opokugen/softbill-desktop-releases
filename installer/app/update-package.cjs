'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {REPO,tuple,newer,download,matches}=require('./updates.cjs');
const {verifyRelease}=require('./release-verify.cjs');
const root='https://github.com/'+REPO+'/releases/download/v';
const asset=(v,name)=>root+v+'/'+name;
const githubCDN=(u)=>['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(u.origin)&&!u.username&&!u.password;
function filename(v,target){
  if(!tuple(v))throw Error('Invalid version');
  if(target==='darwin-arm64')return 'SoftBill-'+v+'-Mac-Update.zip';
  if(target==='win32-x64')return 'SoftBill-'+v+'-Windows-x64.msi';
  throw Error('Unsupported platform');
}
function allow(url,v,target){
  if(!tuple(v))return false;
  const u=new URL(url);
  return githubCDN(u)||[filename(v,target),'desktop-update.json','desktop-update.sigstore.json'].some(name=>u.href===asset(v,name));
}
async function small(fetch,url,signal){
  const res=await fetch(url,{credentials:'omit',cache:'no-store',signal,redirect:'follow'});
  if(!res.ok||!res.body||!(res.url===url||githubCDN(new URL(res.url))))throw Error('Release information unavailable');
  const chunks=[];let size=0;
  for await(const part of res.body){size+=part.length;if(size>256*1024)throw Error('Release information too large');chunks.push(Buffer.from(part));}
  return Buffer.concat(chunks);
}
function authenticate(v,target,manifest,proof){
  if(!tuple(v))throw Error('Invalid version');
  verifyRelease(v,manifest,JSON.parse(proof));
  const data=JSON.parse(manifest),name=filename(v,target),item=data.files?.[name];
  if(data.schema!==1||data.version!==v||!item||!Number.isSafeInteger(item.bytes)||item.bytes<=0||item.bytes>512*1024*1024||!/^([a-f0-9]{64})$/.test(item.sha256))throw Error('Invalid signed release');
  return {version:v,name,bytes:item.bytes,hash:item.sha256,primary:asset(v,name),backing:asset(v,name)};
}
async function stage({fetch,v,target,folder,signal,onProgress}){
  const [manifest,proof]=await Promise.all(['desktop-update.json','desktop-update.sigstore.json'].map(name=>small(fetch,asset(v,name),signal)));
  const item=authenticate(v,target,manifest,proof);
  const dir=path.join(folder,v);
  const file=await download({fetch,release:item,folder:dir,signal,onProgress});
  await fs.writeFile(path.join(dir,'manifest.json'),manifest,{mode:0o600});
  await fs.writeFile(path.join(dir,'proof.json'),proof,{mode:0o600});
  const tmp=path.join(folder,'pending-'+require('node:crypto').randomUUID()+'.tmp');
  await fs.writeFile(tmp,v,{flag:'wx',mode:0o600});
  await fs.rename(tmp,path.join(folder,'pending'));
  return file;
}
async function pending(folder,target,current){
  const v=(await fs.readFile(path.join(folder,'pending'),'utf8')).trim();
  if(!tuple(v)||!newer(v,current))return null;
  const dir=path.join(folder,v);
  const item=authenticate(v,target,await fs.readFile(path.join(dir,'manifest.json')),await fs.readFile(path.join(dir,'proof.json'),'utf8'));
  const file=path.join(dir,item.name);
  if(!await matches(file,item))throw Error('Downloaded update changed');
  return {...item,file};
}
module.exports={allow,stage,pending,filename};
