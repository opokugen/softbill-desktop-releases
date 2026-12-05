'use strict';
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const path=require('node:path');
const {execFile}=require('node:child_process');
const run=require('node:util').promisify(execFile);
const known=new Map([
 ['1.2.0','ef0a5dd7ad9a3c9c59d8ba9a91e9d37fce7aa2cd6e28829dce41a21553d7b7c6'],
 ['1.2.1','49db7b6e8bb41b7c071f1c8c2265c2d2e1c939c2691600a2c839cb74f602a24b']
]);
async function verified(file){
  if(!/^SoftBill (?:[2-9]|[1-9][0-9]+)\.app$/.test(path.basename(file))||await fs.realpath(file)!==path.join(await fs.realpath(path.dirname(file)),path.basename(file)))return false;
  const plist=path.join(file,'Contents','Info.plist');
  const get=async key=>(await run('/usr/bin/plutil',['-extract',key,'raw','-o','-',plist])).stdout.trim();
  const version=await get('CFBundleShortVersionString');
  if(!known.has(version)||await get('CFBundleIdentifier')!=='com.softbillbooks.desktop')return false;
  await run('/usr/bin/codesign',['--verify','--deep','--strict',file]);
  const raw=process.versions.electron?require('original-fs'):require('node:fs');
  const hash=crypto.createHash('sha256');
  for await(const buf of raw.createReadStream(path.join(file,'Contents/Resources/app.asar')))hash.update(buf);
  return hash.digest('hex')===known.get(version);
}
async function reviewCopies({app,dialog,shell,win}){
  if(process.platform!=='darwin'||!win()||win().isDestroyed())return;
  const home=app.getPath('home');
  const active=path.resolve(path.dirname(process.execPath),'../..');
  if(![path.join(home,'Applications/SoftBill.app'),'/Applications/SoftBill.app'].includes(active))return;
  const prior=path.join(app.getPath('userData'),'reviewed-extra-copies.json');
  let kept=[];try{const data=JSON.parse(await fs.readFile(prior));if(Array.isArray(data))kept=data;}catch{}
  for(const directory of [path.dirname(active),...(path.dirname(active)==='/Applications'?[path.join(home,'Applications')]:['/Applications']),app.getPath('downloads')]){
    const entries=await fs.readdir(directory,{withFileTypes:true}).catch(()=>[]);
    for(const entry of entries){
      if(!entry.isDirectory()||!/^SoftBill (?:[2-9]|[1-9][0-9]+)\.app$/.test(entry.name))continue;
      const file=path.join(directory,entry.name);
      if(kept.includes(file)||!await verified(file).catch(()=>false)||!win()||win().isDestroyed())continue;
      const r=await dialog.showMessageBox(win(),{type:'question',message:'Keep this older copy of SoftBill?',
        detail:'You are using '+active+'. An earlier release is also installed at '+file+'. Your account and drafts are stored separately from the app.',
        buttons:['Keep both','Move older copy to Trash'],defaultId:0,cancelId:0});
      if(r.response===1&&await verified(file).catch(()=>false)){
        try{await shell.trashItem(file);}catch{shell.showItemInFolder(file);}
      }else{kept.push(file);await fs.writeFile(prior,JSON.stringify(kept),{mode:0o600});}
    }
  }
}
module.exports={reviewCopies,verified};
