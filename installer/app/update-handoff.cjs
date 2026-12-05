'use strict';
const {app}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
async function handoff(item,reopen,folder){
  const mac=process.platform==='darwin';
  const name=mac?'SoftBillUpdate':'SoftBillUpdate.exe';
  const target=mac?path.resolve(path.dirname(process.execPath),'../..'):process.execPath;
  const work=await fs.mkdtemp(path.join(folder,'handoff-'));
  const helper=path.join(work,name);
  await fs.copyFile(path.join(process.resourcesPath,name),helper);
  if(mac)await fs.chmod(helper,0o700);
  const args=[String(process.pid),item.file,item.hash,item.version,target,reopen?'restart':'quit',path.join(folder,'result.txt')];
  await new Promise((resolve,reject)=>{
    const child=spawn(helper,args,{detached:true,windowsHide:true,stdio:['ignore','pipe','ignore']});
    let line='',done=false;
    const timer=setTimeout(()=>finish(Error('The update helper did not start.')),45000);
    function finish(error){
      if(done)return;done=true;clearTimeout(timer);
      child.stdout.destroy();
      if(error){child.kill();reject(error);}else{child.unref();resolve();}
    }
    child.on('error',finish);
    child.stdout.setEncoding('utf8');child.stdout.on('data',part=>{
      line+=part;if(!line.includes('\n'))return;
      if(line.trim()==='READY')finish();else finish(Error(line.trim().slice(0,280)||'Installation folder unavailable.'));
    });
    child.once('exit',()=>finish(Error('The update helper could not prepare this installation.')));
  });
}
module.exports={handoff};
