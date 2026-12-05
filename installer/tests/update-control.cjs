'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Module=require('node:module');
test('restart/later are gated by a verified stage, draft readiness, and helper startup',async()=>{
  for(const [restart,guard,expectQuit] of [[true,true,true],[false,true,true],[true,false,false]]){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'softbill-updater-'));
    const calls=[];let has=false;const candidate={version:'1.2.3',name:'fixture'};
    const win={isDestroyed:()=>false,isVisible:()=>true};
    const electron={app:{getVersion:()=>'1.2.2',getPath:()=>root,quit:()=>calls.push('quit')},session:{fromPartition:()=>({webRequest:{onBeforeRequest(){}}})},
      dialog:{showMessageBox:async(_,o)=>({response:o.message.endsWith('is available')?1:o.message.endsWith('is ready')?Number(restart):0})}};
    const previous=Module._load;
    const id=require.resolve('../work/app/update-control.cjs');delete require.cache[id];
    Module._load=function(name,...args){return name==='electron'?electron:previous.call(this,name,...args);};
    let controller;
    try{
      const {createUpdater}=require(id);
      controller=createUpdater({getWindow:()=>win,changed(){},target:'win32-x64',getRelease:async()=>candidate,
        stageFile:async()=>{calls.push('download');has=true;},readPending:async()=>has?candidate:null,
        prepare:async()=>{calls.push('save');return guard?'/history':null;},startHelper:async(_i,reopen)=>calls.push(reopen?'restart':'later')});
      await controller.check(true);
      if(!restart){assert.deepEqual(calls,['download']);assert.equal(controller.waiting(),true);await controller.apply(false);}
      assert.deepEqual(calls,guard?['download','save',restart?'restart':'later','quit']:['download','save']);
      assert.equal(calls.includes('quit'),expectQuit);
    }finally{Module._load=previous;fs.rmSync(root,{recursive:true,force:true});}
  }
});
