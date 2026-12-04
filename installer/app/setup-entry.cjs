'use strict';
const {app, BrowserWindow, dialog, ipcMain, shell} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {pathToFileURL} = require('node:url');

function startMacSetup() {
  app.setName('SoftBill');
  const terms = fs.readFileSync(path.join(__dirname, 'setup-terms.txt'), 'utf8');
  const digest = crypto.createHash('sha256').update(terms).digest('hex');
  const receipt = path.join(app.getPath('userData'), 'desktop-setup.json');
  let record;
  try { record = JSON.parse(fs.readFileSync(receipt, 'utf8')); } catch {}
  const matches = record?.terms === digest && typeof record.acceptedAt === 'string';
  const inApplications = () => {
    const userApps = path.join(app.getPath('home'), 'Applications') + path.sep;
    return app.isInApplicationsFolder() || process.execPath.startsWith(userApps);
  };
  // Normal launches use the original desktop startup and single-instance handling.
  if (inApplications() && matches && record.stage === 'complete') {
    require('./main.cjs');
    return;
  }
  if (!app.requestSingleInstanceLock()) {
    app.whenReady().then(async()=>{
      await dialog.showMessageBox({type:'info',message:'SoftBill is already open.',detail:'To install this copy, quit the running SoftBill from its application menu, then open this copy again.',buttons:['OK']});
      app.quit();
    });
    return;
  }
  const page = path.join(__dirname, 'setup.html');
  let window, busy = false;
  let step = inApplications() && matches && record.stage === 'moving' ? 'finish' : 'welcome';
  let agreed = step === 'finish', error = '';
  const state = () => ({step, agreed, busy, error, terms, installed: inApplications()});
  const sync = () => {
    if (window && !window.isDestroyed()) window.webContents.send('setup:state', state());
  };
  function save(stage) {
    fs.mkdirSync(path.dirname(receipt), {recursive:true});
    const next = {stage, terms:digest, acceptedAt:record?.terms===digest && record.acceptedAt || new Date().toISOString(), version:app.getVersion()};
    const tmp = receipt+'.'+crypto.randomUUID()+'.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(next), {mode:0o600,flag:'wx'});
      fs.renameSync(tmp,receipt);
      record=next;
    } finally { fs.rmSync(tmp,{force:true}); }
  }
  async function install() {
    if (!agreed || step !== 'review' || busy) return;
    busy = true; error = ''; sync();
    await new Promise(r=>setTimeout(r,80));
    try {
      if (!inApplications()) {
        save('moving');
        let conflict = '';
        const moved = app.moveToApplicationsFolder({conflictHandler(type) {
          conflict=type;
          if (type === 'existsAndRunning') return false;
          return dialog.showMessageBoxSync(window,{type:'question',message:'Replace the existing SoftBill in Applications?',
            detail:'Your SoftBill account and saved sign-in are kept.',buttons:['Cancel','Replace SoftBill'],defaultId:0,cancelId:0}) === 1;
        }});
        if (!moved) {
          error = conflict === 'existsAndRunning' ? 'Quit the copy of SoftBill in Applications, then click Install again.' : 'The move was canceled. Click Install to try again.';
          return;
        }
        // Electron relaunches the copied bundle. Its saved state opens the Finish screen.
        return;
      }
      save('moving');
      step='finish';
    } catch(e) { error='Setup couldn’t finish. '+e.message; }
    finally {busy=false;sync();}
  }
  function trusted(e) {
    return window && !window.isDestroyed() && e.sender===window.webContents &&
      e.senderFrame===window.webContents.mainFrame && e.senderFrame.url===pathToFileURL(page).href;
  }
  app.on('second-instance',()=>{if(window&&!window.isDestroyed()){window.show();window.focus();}});
  app.on('window-all-closed',()=>app.quit());
  app.whenReady().then(()=>{
    ipcMain.handle('setup:get',e=>trusted(e)?state():null);
    ipcMain.handle('setup:action',async(e,action,value)=>{
      if (!trusted(e)||busy) return;
      if (action==='cancel' && step!=='finish') {app.quit();return;}
      if (action==='online') {await shell.openExternal('https://www.softbillbooks.com/terms');return;}
      if (action==='next' && step==='welcome') step='terms';
      else if (action==='agree' && step==='terms') agreed=value===true;
      else if (action==='next' && step==='terms' && agreed) step='review';
      else if (action==='back' && step==='review') step='terms';
      else if (action==='back' && step==='terms') step='welcome';
      else if (action==='install') {await install();return;}
      else if (action==='open' && step==='finish' && agreed && inApplications()) {
        try {save('complete');app.relaunch();app.exit(0);} catch(e){error='Couldn’t finish setup. '+e.message;}
      }
      sync();
    });
    window=new BrowserWindow({title:'SoftBill Setup',width:710,height:590,minWidth:560,minHeight:475,show:true,
      backgroundColor:'#fcfbff',webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,preload:path.join(__dirname,'setup-preload.cjs')}});
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',e=>e.preventDefault());
    return window.loadFile(page);
  }).catch(e=>{dialog.showErrorBox('SoftBill Setup',e.message);app.quit();});
}
if (process.platform==='darwin') startMacSetup(); else require('./main.cjs');
