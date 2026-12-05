import {chromium} from 'playwright';
import {setTimeout as delay} from 'node:timers/promises';
import {checkAbout} from './about.mjs';
let browser;
for (let attempt=0;attempt<60;attempt++) {
  try { browser=await chromium.connectOverCDP('http://127.0.0.1:9449',{timeout:1000}); break; }
  catch(error) { if(attempt===59) throw error; await delay(500); }
}
try {
  const context=browser.contexts()[0];
  let shell;
  for(let i=0;i<60 && !shell;i++){
    shell=context.pages().find(p=>p.url().endsWith('/shell.html'));
    if(!shell) await delay(500);
  }
  if(!shell) throw Error('SoftBill workspace did not open');
  await checkAbout(shell);
} finally { await browser.close(); }
