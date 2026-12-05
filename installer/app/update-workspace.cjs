'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {modules}=require('./modules.cjs');
const {isSite}=require('./navigation.cjs');
const sections=new Set([...modules.map(item=>item.path),'/admin','/staff','/expert-workspace','/my-bookings','/projects','/planner','/settings','/profile','/contracts','/services','/products','/messages']);
sections.delete('/auth');
function resumeRoute(raw){
  if(!raw||!isSite(raw))return '';
  const url=new URL(raw),route=url.pathname;
  if(!sections.has(route))return '';
  const id=url.searchParams.get('id');
  if(route==='/invoices/new'&&id&&/^[\w-]{1,80}$/.test(id))return route+'?id='+id;
  return route;
}
function receipt(root){return path.join(root,'desktop-update-workspace.json');}
function remember(root,route,version){
  const tmp=receipt(root)+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify({route,version}),{flag:'wx',mode:0o600});fs.renameSync(tmp,receipt(root));}
  finally{fs.rmSync(tmp,{force:true});}
}
function take(root,version){
  try{
    const data=JSON.parse(fs.readFileSync(receipt(root),'utf8'));
    if(data.version!==version)return '';
    fs.unlinkSync(receipt(root));
    const url='https://softbillbooks.com'+data.route;
    return resumeRoute(url)===data.route?data.route:'';
  }catch{return '';}
}
// Runs in the signed-in editor. Wait for its own successful save and navigation.
// No invoice fields, payment details, or session credentials leave the page.
function saveOpenInvoice(){
  return new Promise(resolve=>{
    const buttons=[...document.querySelectorAll('button[data-validate-fields]')].filter(el=>el.textContent.trim()==='Save as Draft');
    if(buttons.length!==1||buttons[0].disabled){resolve(false);return;}
    const previous=new Set(document.querySelectorAll('[data-sonner-toast]'));
    let confirmed=false;
    const inspect=()=>{
      if([...document.querySelectorAll('[data-sonner-toast]')].some(el=>!previous.has(el)&&el.textContent.trim().includes('Invoice saved.')))confirmed=true;
      if(confirmed&&location.pathname==='/history'){finish(true);}
    };
    const observer=new MutationObserver(inspect);
    const interval=setInterval(inspect,100);
    const timeout=setTimeout(()=>finish(false),15000);
    function finish(ok){observer.disconnect();clearInterval(interval);clearTimeout(timeout);resolve(ok);}
    observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true});
    buttons[0].click();
  });
}
async function prepare({contents,popup,dirty,ask,storage}){
  if(popup())throw Error('Close the other SoftBill window when you finish there, then try the update again.');
  const wc=contents();let route='';
  if(wc&&!wc.isDestroyed()){
    const before=wc.getURL();
    if(before&&before!=='about:blank'&&!isSite(before))throw Error('Finish signing in or checking out before updating.');
    route=resumeRoute(before);
    if(route.split('?')[0]==='/invoices/new'){
      const answer=await ask({type:'question',message:'Save this invoice before updating?',detail:'SoftBill will save it as a draft. You can continue editing if the save does not finish.',buttons:['Keep editing','Save draft and update'],defaultId:0,cancelId:0});
      if(answer.response!==1)return null;
      const saved=await wc.executeJavaScript('('+saveOpenInvoice.toString()+')()').catch(()=>false);
      if(!saved)throw Error('SoftBill could not confirm the invoice was saved. Your workspace is open. Check the invoice and your connection, then try again.');
      route=route.includes('?id=')?route:'/history';
    }else if(dirty()){
      const response=await ask({type:'question',message:'Have you saved your changes?',detail:'Finish saving this page before restarting SoftBill.',buttons:['Return to my work','I’ve saved my work'],defaultId:0,cancelId:0});
      if(response.response!==1)return null;
    }
  }
  await storage.cookies.flushStore();
  await storage.flushStorageData();
  return route;
}
module.exports={resumeRoute,remember,take,prepare,saveOpenInvoice};
