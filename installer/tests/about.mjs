import assert from 'node:assert/strict';
import fs from 'node:fs';
export async function checkAbout(shell) {
  const context = shell.context();
  const version = fs.readFileSync('version.txt','utf8').trim();
  for (const closeWith of ['Done','Escape']) {
    const opened = context.waitForEvent('page');
    await shell.getByRole('button',{name:'About SoftBill',exact:true}).click();
    const about = await opened;
    await about.waitForURL('**/about.html');
    await about.getByText('Version '+version,{exact:true}).waitFor();
    assert.match(await about.locator('.credits').innerText(),/Developed by Softbillbooks.com/);
    await about.bringToFront();
    console.log('Verified About version and publisher. Closing with',closeWith);
    await Promise.all([about.waitForEvent('close'), (async()=>{
    if (closeWith === 'Done') await about.getByRole('button',{name:'Done'}).click();
    else await about.keyboard.press('Escape');
    })()]);
  }
}
