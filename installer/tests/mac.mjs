import {checkAbout} from './about.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,limit=45000){
  const deadline=Date.now()+limit;let last;
  do{try{const value=await fn();if(value)return value;}catch(e){last=e;}await sleep(280);}while(Date.now()<deadline);
  throw new Error('Timed out waiting for '+fn+': '+(last||''));
}
const bundle=path.resolve(process.argv[2]),name='SoftBill.app';
const dests=['/Applications',path.join(os.homedir(),'Applications')].map(dir=>path.join(dir,name));
const installed=()=>dests.find(d=>fs.existsSync(path.join(d,'Contents/MacOS/SoftBill')));
const receipt=path.join(os.homedir(),'Library/Application Support/SoftBill/desktop-setup.json');
const read=()=>{try{return JSON.parse(fs.readFileSync(receipt,'utf8'));}catch{return {};}};
let port=9449;
function start(app){
  port++;
  const args=['--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port];
  const p=spawn(path.join(app,'Contents/MacOS/SoftBill'),args,{stdio:['ignore','inherit','inherit']});
  p.on('error',e=>console.error(e));return p;
}
async function page(suffix){
  const browser=await until(async()=>chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:1500}));
  const current=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().endsWith(suffix)));
  current.on('pageerror',e=>console.error('SoftBill page error:',e.message));
  return current;
}
function stopCopies(){
  // Disposable CI user: limit signals to this product's main executable.
  for(const d of [bundle,...dests]){
    const escaped=path.join(d,'Contents/MacOS/SoftBill').replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
    try{execFileSync('pkill',['-TERM','-f','^'+escaped+'( |$)']);}catch{}
  }
}
assert.equal(process.arch,'arm64');
assert.equal(installed(),undefined);
assert.equal(read().acceptedAt,undefined);
let launch=start(bundle),p=await page('/setup.html');
await p.getByRole('button',{name:'Continue'}).click();
await p.getByRole('heading',{name:'Terms & Conditions'}).waitFor();
assert.equal(await p.locator('#agree').isChecked(),false);
assert.equal(await p.locator('#primary').isDisabled(),true);
await p.screenshot({path:'out/setup-mac-agreement.png'});
assert.match(await p.locator('#text').innerText(),/November 18, 2026/);
await p.locator('#cancel').click();
await until(()=>launch.exitCode!==null);
assert.equal(read().acceptedAt,undefined);assert.equal(installed(),undefined);
console.log('Canceled without accepting. No installation or acceptance receipt.');
launch=start(bundle);p=await page('/setup.html');
await p.locator('#primary').click();await p.locator('#agree').check();
await until(()=>p.locator('#primary').isEnabled());
await p.locator('#agree').uncheck();await until(()=>p.locator('#primary').isDisabled());
await p.locator('#agree').check();await p.locator('#primary').click();await p.locator('#back').click();
await p.locator('#primary').click();await p.getByRole('button',{name:'Install',exact:true}).click({noWaitAfter:true}).catch(()=>{});
const destination=await until(installed,100000);
await until(()=>read().stage==='moving');
console.log('Accepted terms and moved the app to '+destination);
await sleep(2200);
stopCopies();await sleep(1500);
start(destination);p=await page('/setup.html');
await p.getByRole('button',{name:'Open SoftBill'}).waitFor();
await p.screenshot({path:'out/setup-mac-finish.png'});
await p.getByRole('button',{name:'Open SoftBill'}).click({noWaitAfter:true}).catch(()=>{});
await until(()=>read().stage==='complete');
await sleep(2400);
const running=execFileSync('ps',['-axo','command'],{encoding:'utf8'});
assert.ok(running.split('\n').some(line=>line.startsWith(path.join(destination,'Contents/MacOS/SoftBill'))));
stopCopies();await sleep(1200);start(destination);
p=await page('/shell.html');await p.getByRole('button',{name:'Go to dashboard'}).waitFor({state:'visible'});
await checkAbout(p);
console.log('Verified Finish, Open SoftBill, and the real desktop window on subsequent launch.');
stopCopies();process.exit(0);
