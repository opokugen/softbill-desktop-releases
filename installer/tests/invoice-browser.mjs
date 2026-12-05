import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {saveOpenInvoice}=require('../work/app/update-workspace.cjs');
const browser=await chromium.launch({executablePath:process.argv[2],headless:true});
try{
  const page=await browser.newPage();
  await page.route('https://softbillbooks.com/**',r=>r.fulfill({contentType:'text/html',body:
    '<label><span>Invoice #</span><input value="SAMPLE-001"></label><textarea>Partial invoice</textarea><button data-validate-fields>Save as Draft</button><button data-validate-fields>Send Invoice</button>'}));
  await page.goto('https://softbillbooks.com/invoices/new');
  await page.evaluate(()=>{
    window.sent=0;document.querySelectorAll('button')[1].onclick=()=>{window.sent++};
    document.querySelector('button').onclick=()=>{
      const toast=document.createElement('div');toast.setAttribute('data-sonner-toast','');toast.textContent='Invoice saved.';
      document.body.appendChild(toast);history.replaceState({},'', '/history');
      const edit=document.createElement('a');edit.href='/invoices/new?id=demo-001';edit.setAttribute('aria-label','Edit SAMPLE-001');document.body.appendChild(edit);
    };
  });
  assert.deepEqual(await page.evaluate(saveOpenInvoice),{confirmed:true,id:'demo-001'});
  assert.equal(await page.evaluate(()=>window.sent),0);
  await page.goto('https://softbillbooks.com/invoices/new');
  await page.locator('button').first().evaluate(el=>el.disabled=true);
  assert.equal(await page.evaluate(saveOpenInvoice),false);
  console.log('Browser confirmed a saved draft, refused a disabled save, and never selected Send Invoice.');
}finally{await browser.close();}
