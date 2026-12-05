'use strict';
const {app,session,dialog,shell}=require('electron');
const fs=require('node:fs/promises');
const packages=require('./update-package.cjs');
const recovery=require('./update-workspace.cjs');
const {handoff}=require('./update-handoff.cjs');
const {lookup,newer,MANIFEST,MIRROR}=require('./updates.cjs');
const path=require('node:path');
function createUpdater({getWindow,changed,prepare,target=process.platform+'-'+process.arch,
  getRelease=lookup,stageFile=packages.stage,readPending=packages.pending,startHelper=handoff}) {
  let stage='idle',release=null,percent=0,lastPrompt='',job=null,controller=null,interactive=false;
  const current=()=>app.getVersion();
  const folder=path.join(app.getPath('userData'),'updates');
  let working=false,allowQuit=false,armed=false;
  const initialization=restore();
  async function restore(){
    try{
      const item=await readPending(folder,target,current());
      if(item){release=item;stage='downloaded';armed=true;changed();}
    }catch{}
    try{
      const result=await fs.readFile(path.join(folder,'result.txt'),'utf8');
      await fs.unlink(path.join(folder,'result.txt'));
      if(result.startsWith('error: ')){
        armed=false;
        await message({type:'warning',message:'The last update could not finish',detail:result.slice(7,360),buttons:['OK']});
      }else if(result==='ok'){
        const v=(await fs.readFile(path.join(folder,'pending'),'utf8')).trim();
        if(require('./updates.cjs').tuple(v)&&!newer(v,current())){
          await fs.unlink(path.join(folder,'pending'));await fs.rm(path.join(folder,v),{recursive:true,force:true});
        }
      }
    }catch{}
  }
  const transport=session.fromPartition('softbill-release-check');
  transport.webRequest.onBeforeRequest((details,reply)=>{
    let permitted=details.url===MANIFEST || details.url===MIRROR;
    if(!permitted && release)try{permitted=packages.allow(details.url,release.version,target);}catch{}
    reply({cancel:!permitted});
  });
  const fetch=(url,opts)=>transport.fetch(url,opts);
  const window=()=>{const w=getWindow();return w&&!w.isDestroyed()?w:null;};
  const message=(opts)=>window()?dialog.showMessageBox(window(),opts):Promise.resolve({response:0});
  const state=()=>({stage,version:release?.version||'',percent});
  async function offer(){
    if(!release||!window())return;
    lastPrompt=release.version;
    const r=await message({type:'info',title:'SoftBill update',message:'SoftBill '+release.version+' is available',detail:
      'You have version '+current()+'.'+(release.notes?'\n\n'+release.notes:''),buttons:['Later','Download update'],defaultId:1,cancelId:0});
    if(r.response===1)await obtain();
  }
  async function check(manual=false){
    await initialization;
    if(manual)interactive=true;
    if(stage==='downloading'){interactive=false;return;}
    if(stage==='downloaded'){interactive=false;if(manual)await install();return;}
    if(job)return job;
    stage='checking';changed();
    job=(async()=>{
      try{
        const next=await getRelease(fetch,target);
        const asked=interactive;interactive=false;
        if(!newer(next.version,current())){
          release=null;stage='current';changed();
          if(asked)await message({type:'info',message:'SoftBill is up to date',detail:'Version '+current()+' is installed.',buttons:['OK']});
          return;
        }
        release=next;stage='available';changed();
        if(asked||lastPrompt!==next.version)await offer();
      }catch{
        const asked=interactive;interactive=false;stage=release?'available':'unavailable';changed();
        if(asked)await message({type:'info',message:'Couldn’t check for updates',detail:'Check your internet connection and try again from Help.',buttons:['OK']});
      }
    })().finally(()=>{job=null;interactive=false;});
    return job;
  }
  async function apply(reopen){
    if(working||!release)return;
    working=true;
    try{
      const item=await readPending(folder,target,current());
      if(!item||item.version!==release.version)throw Error('Download the update again from Help.');
      if(window()&&!window().isVisible())window().show();
      const route=await prepare(message);
      if(route===null)return;
      const view=window();
      view?.setEnabled?.(false);
      stage='installing';changed();
      recovery.remember(app.getPath('userData'),route,item.version);
      try{await startHelper(item,reopen,folder);}
      catch(e){await fs.rm(path.join(app.getPath('userData'),'desktop-update-workspace.json'),{force:true});throw e;}
      allowQuit=true;app.quit();
    }catch(error){
      // Keep the current window alive if saving, verification, or installer startup fails.
      window()?.setEnabled?.(true);armed=false;stage='downloaded';changed();
      const repaired=await readPending(folder,target,current()).catch(()=>null);
      if(!repaired){stage='available';await fs.rm(path.join(folder,'pending'),{force:true}).catch(()=>{});changed();}
      const guidance=/Applications folder|from Applications|installed Start menu/.test(error.message);
      const r=await message({type:'warning',message:'SoftBill is still open',detail:error.message,buttons:guidance?['Keep working','Open download portal']:['OK'],cancelId:0});
      if(guidance&&r.response===1)await shell.openExternal('https://downloads.softbillbooks.com/');
    }finally{working=false;}
  }
  async function install(){
    if(!release||!window()||working)return;
    const r=await message({type:'info',title:'SoftBill update',message:'SoftBill '+release.version+' is ready',
      detail:'Restart to use the new version now, or keep working and install it the next time you quit SoftBill.',
      buttons:['Later','Restart and update'],defaultId:1,cancelId:0});
    armed=true;
    if(r.response===1)await apply(true);
  }
  async function obtain(){
    if(stage==='downloaded'){await install();return;}
    if(!release||stage==='downloading')return;
    const candidate=release;
    controller=new AbortController();percent=0;stage='downloading';changed();
    try{
      await stageFile({fetch,v:candidate.version,target,folder,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15*60*1000)]),onProgress:n=>{if(n!==percent){percent=n;changed();}}});
      stage='downloaded';changed();await install();
    }catch{
      const cancelled=controller.signal.aborted;stage='available';changed();
      if(!cancelled)await message({type:'warning',message:'The update could not be downloaded and verified.',detail:'Your current version is still installed. You can retry from Help.',buttons:['OK']});
    }finally{controller=null;}
  }
  return {state,check,obtain,apply,waiting:()=>armed&&!allowQuit,cancel:()=>controller?.abort(),action:()=>stage==='downloaded'?install():stage==='available'?offer():stage==='downloading'?Promise.resolve():check(true)};
}
module.exports={createUpdater};
