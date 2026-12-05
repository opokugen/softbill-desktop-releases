'use strict';
const {app, BrowserWindow, WebContentsView, Menu, ipcMain, session, shell, dialog, systemPreferences} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {HOME, isSite, isHttps, pageMayLoad, popupTarget, hostLabel} = require('./navigation.cjs');
const MAC = process.platform === 'darwin';
const WINDOWS = process.platform === 'win32';
const PARTITION = 'persist:softbill';
const CHROME = 48;
const TABS = 44;
const {modules,SITE}=require('./modules.cjs');
const {createWorkspace}=require('./workspace.cjs');
const {createUpdater}=require('./update-control.cjs');
const SHELL = path.join(__dirname, 'shell.html');
const ABOUT = path.join(__dirname, 'about.html');
const ICON = path.join(__dirname, 'assets', 'app.png');
const preload = path.join(__dirname, 'preload.cjs');
const copyright = 'Copyright © 2026 Softbillbooks.com. All rights reserved.';
const sandboxed = {sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, webSecurity: true, webviewTag: false, navigateOnDragDrop: false};
const remotePreferences = {...sandboxed, partition: PARTITION, plugins:true, scrollBounce:MAC};
let main = null, site = null, about = null, workspace = null, updater = null;
const recovery=require('./update-workspace.cjs');
let edited=false;
let menuSignature=null;
const waitingForUser = new Set();
function alive(window) { return window && !window.isDestroyed(); }
function model() {
  return {...(workspace?.state() || {phase:'loading',items:[]}),
    platform:process.platform,version:app.getVersion(),software:updater?.state()||{stage:'idle'}};
}
function stripHeight(s) {return s.showSite && s.slow ? 32 : 0;}
function layout() {
  if (!alive(main) || !site || !workspace) return;
  const state=workspace.state(), top=CHROME+(state.items.length?TABS:0)+stripHeight(state);
  const [width,height]=main.getContentSize();
  site.setBounds({x:0,y:top,width,height:Math.max(0,height-top)});
  site.setVisible(state.showSite);
}
function update() {
  layout();
  menu();
  if (alive(main) && main.webContents.getURL()===pathToFileURL(SHELL).href) main.webContents.send('softbill:update',model());
}
function openBrowser(url) {
  if (!isHttps(url) && !/^(mailto|tel):[^ \r\n]+$/i.test(url)) return;
  void shell.openExternal(url).catch(() => {
    if (alive(main)) void dialog.showMessageBox(main, {type: 'info', message: 'Your browser could not open this link.', detail: 'Check your default browser in system settings.'});
  });
}
function focusWorkspace() { if(site && workspace?.state().showSite)site.webContents.focus(); }
function makeAbout() {
  if (!alive(main)) return;
  if (alive(about)) { about.focus(); return; }
  about = new BrowserWindow({parent: main, modal: true, width: 442, height: 464, minWidth: 442, minHeight: 464, useContentSize: true, resizable: false,
    minimizable: false, maximizable: false, fullscreenable: false, show: false, autoHideMenuBar: true,
    backgroundColor: '#faf9ff', title: 'About SoftBill', icon: ICON,
    webPreferences: {...sandboxed, preload}});
  const w = about;
  w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); w.close(); }
  });
  w.once('ready-to-show', () => w.show());
  w.on('close', e=>{
    if(!updater?.waiting())return;
    e.preventDefault();
    if(MAC)w.hide();
    else app.quit();
  });
  wc.on('did-navigate',()=>{edited=false;});
  w.once('closed', () => { about = null; focusWorkspace(); });
  void w.loadFile(ABOUT);
}
function printPage(wc) {
  if (!wc || wc.isDestroyed()) return;
  wc.print({printBackground:true}, (success, reason) => {
    if (!success && alive(main) && reason && !/cancel/i.test(reason)) {
      void dialog.showMessageBox(main,{type:'info',message:'Printing could not start.',detail:'Check your printer or choose Save as PDF in the print dialog.'});
    }
  });
}
function action(name) {
  if (!alive(main) || !site) return;
  const wc=site.webContents;
  if(typeof name!=='string')return;
  if(name.startsWith('hint:')){workspace.hint(name.slice(5));return;}
  if(name.startsWith('nav:')){workspace.choose(name.slice(4));return;}
  switch(name) {
    case 'back': workspace.move(false); break;
    case 'forward': workspace.move(true); break;
    case 'reload': workspace.retry(workspace.state().reason==='chunk'); break;
    case 'home': workspace.home(); break;
    case 'about': makeAbout(); break;
    case 'browser': {
      const raw=wc.getURL(); const destination=isSite(raw)?new URL(raw).pathname:'';
      const module=modules.find(m=>m.path===destination);
      openBrowser(module?.url || HOME); break;
    }
    case 'updates': void updater.action();break;
    case 'cancelUpdate': updater.cancel();break;
    case 'print': if(workspace.state().showSite)printPage(wc); break;
    case 'zoomIn': wc.setZoomLevel(Math.min(4, wc.getZoomLevel() + 0.5)); break;
    case 'zoomOut': wc.setZoomLevel(Math.max(-3, wc.getZoomLevel() - 0.5)); break;
    case 'zoomReset': wc.setZoomLevel(0); break;
  }
}
function tabItem(entry,accelerator){
  return {label:entry.label+(entry.locked?' (upgrade)':''),enabled:!entry.disabled,accelerator,
    click:()=>workspace?.choose(entry.key)};
}
function overflow(event,keys,x,y) {
  if(!fromLocal(event,main,SHELL)||!workspace||!Array.isArray(keys)||!Number.isFinite(x)||!Number.isFinite(y))return;
  const allowed=new Set(keys.slice(0,160));
  const remaining=workspace.state().items.filter(i=>allowed.has(i.key));
  if(!remaining.length)return;
  const [width,height]=main.getContentSize();
  return new Promise(resolve=>Menu.buildFromTemplate(remaining.map(i=>tabItem(i))).popup({
    window:main,x:Math.max(0,Math.min(width-1,Math.round(x))),y:Math.max(0,Math.min(height-1,Math.round(y))),callback:resolve
  }));
}
function menu() {
  const entries=workspace?.state().items||[];
  const signature=JSON.stringify(entries.map(i=>[i.key,i.label,i.locked,i.disabled]));
  if(signature===menuSignature)return;menuSignature=signature;
  const item = (label, name, accelerator) => ({label, accelerator, click: () => action(name)});
  const aboutItem = item('About SoftBill', 'about');
  const template = [
    ...(MAC ? [{label:'SoftBill', submenu:[aboutItem,{type:'separator'},{role:'services'},{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'},{type:'separator'},{role:'quit'}]}] : []),
    {label:'File',submenu:[item('Dashboard', 'home','CmdOrCtrl+Shift+H'), item('Open SoftBill in browser','browser'),{type:'separator'},
      {label:'Print…',accelerator:'CmdOrCtrl+P',click:() => {
        const w = BrowserWindow.getFocusedWindow(); if (w === main) action('print'); else if (w && w !== about) printPage(w.webContents);
      }}, {type:'separator'},MAC ? {role:'close'} : {role:'quit'}]},
    {role:'editMenu'},
    {label:'Workspace',submenu:entries.length?
      entries.map((entry,i)=>tabItem(entry,i<9?'CmdOrCtrl+'+(i+1):undefined)):
      [item('Sign in','home','CmdOrCtrl+1')]},
    {label:'View',submenu:[item('Back','back','Alt+Left'),item('Forward','forward','Alt+Right'),item('Reload','reload','CmdOrCtrl+R'),
      {type:'separator'},item('Zoom in','zoomIn','CmdOrCtrl+='),item('Zoom out','zoomOut','CmdOrCtrl+-'),item('Actual size','zoomReset','CmdOrCtrl+0'),{role:'togglefullscreen'}]},
    {role:'windowMenu'},{label:'Help',submenu:[item('Check for software updates…','updates'),aboutItem,item('Open SoftBill in browser','browser')]}];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
function configureRemote(wc, isAuxiliary) {
  wc.on('will-attach-webview', e => e.preventDefault());
  function guard(e, raw) {
    const target = typeof raw === 'string' ? raw : raw?.url || e.url;
    if (pageMayLoad(target, isAuxiliary)) return;
    e.preventDefault();
    if (isSite(wc.getURL()) && /^(mailto:|tel:)/i.test(target)) openBrowser(target);
  }
  wc.on('will-navigate', guard);
  wc.on('will-redirect', (event, raw, _inPlace, mainFrame) => {
    if (mainFrame !== false && event.isMainFrame !== false) guard(event, raw);
  });
  wc.setWindowOpenHandler(({url}) => {
    if (isSite(wc.getURL()) && /^(mailto:|tel:)/i.test(url)) { openBrowser(url); return {action:'deny'}; }
    const stripeParent=isHttps(wc.getURL()) && /(^|\.)stripe\.com$/.test(new URL(wc.getURL()).hostname);
    const mode = stripeParent && isHttps(url) ? 'window' : popupTarget(url);
    if (mode === 'browser') openBrowser(url);
    if (mode !== 'window') return {action:'deny'};
    return {action:'allow',overrideBrowserWindowOptions:{
      parent:main, width:935, height:780, minWidth:350, minHeight:320, autoHideMenuBar:true,
      title:'SoftBill',icon:ICON,webPreferences:{...remotePreferences, preload:undefined}}};
  });
  wc.on('did-create-window', (popup) => {
    const child = popup.webContents;
    configureRemote(child,true);
    const label = () => { if (alive(popup)) popup.setTitle(isSite(child.getURL()) || child.getURL().startsWith('blob:') ? 'SoftBill document' : (hostLabel(child.getURL()) || 'Document') + ' — SoftBill'); };
    child.on('page-title-updated', e => { e.preventDefault(); label(); });
    child.on('did-navigate', label); child.on('did-navigate-in-page',label); label();
  });
}
function installSession() {
  const s = session.fromPartition(PARTITION);
  s.preconnect({url:SITE,numSockets:2});
  // Stripe returns to the www alias. Keep billing on the same origin as the signed-in workspace.
  s.webRequest.onBeforeRequest({urls:['https://www.softbillbooks.com/billing/success*','https://www.softbillbooks.com/upgrade*']},(d,done)=>{
    const u=new URL(d.url);
    if(d.resourceType==='mainFrame' && d.method==='GET' && ['/billing/success','/upgrade'].includes(u.pathname)){
      u.hostname='softbillbooks.com';done({redirectURL:u.href});
    }else done({});
  });
  const granted = new Set();
  const standard = new Set(['clipboard-sanitized-write','fullscreen']);
  const prompts = {
    notifications:'show notifications', geolocation:'use your location', 'clipboard-read':'read your clipboard'
  };
  const key = (origin, permission) => new URL(origin).origin + '|' + permission;
  s.setPermissionCheckHandler((wc, permission, origin, details) => {
    if (!isSite(origin) || (wc && (wc.isDestroyed() || !isSite(wc.getURL())))) return false;
    if (!wc && permission !== 'notifications') return false;
    if (standard.has(permission)) return true;
    const name = permission === 'media' ? details?.mediaType : permission;
    return granted.has(key(origin,name));
  });
  s.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    const origin = details.requestingUrl || (wc && !wc.isDestroyed() && wc.getURL());
    if (!alive(main) || !wc || wc.isDestroyed() || !isSite(origin) || !isSite(wc.getURL())) { callback(false); return; }
    if (standard.has(permission)) { callback(true); return; }
    const devices = permission === 'media' ? (details.mediaTypes || []) : [];
    const media = devices.length > 0 && devices.every(t => t === 'audio' || t === 'video');
    if ((!media && !Object.hasOwn(prompts, permission)) || waitingForUser.has(wc.id)) { callback(false); return; }
    const choices = media ? devices : [permission];
    if (choices.every(name => granted.has(key(origin,name)))) { callback(true); return; }
    const phrase = media ? 'use your ' + devices.map(t => t === 'video' ? 'camera' : 'microphone').join(' and ') : prompts[permission];
    const id = wc.id; waitingForUser.add(id);
    try {
      const result = await dialog.showMessageBox(main,{type:'question',title:'SoftBill',message:'Allow SoftBill to ' + phrase + '?',
        detail:'Softbillbooks.com requested access.',buttons:['Cancel','Allow'],defaultId:0,cancelId:0});
      let allowed = result.response === 1 && !wc.isDestroyed() && isSite(wc.getURL());
      if (allowed && MAC) for (const t of devices) {
        if (!await systemPreferences.askForMediaAccess(t === 'audio' ? 'microphone' : 'camera')) allowed = false;
      }
      if (allowed && permission !== 'clipboard-read') for (const name of choices) granted.add(key(origin,name));
      callback(allowed);
    } catch { callback(false); }
    finally { waitingForUser.delete(id); }
  });
  s.on('will-download', (_event, download) => {
    const filename = download.getFilename().split(/[\\/]/).pop()?.replace(/[<>:"|?*\x00-\x1f]/g,'_') || 'SoftBill download';
    download.setSaveDialogOptions({title:'Save from SoftBill',defaultPath:path.join(app.getPath('downloads'),filename)});
  });
}
function createMain() {
  if (alive(main)) { main.show(); main.focus(); return; }
  const extra = MAC ? {titleBarStyle:'hiddenInset',trafficLightPosition:{x:15,y:17}} : {};
  main=new BrowserWindow({width:1350,height:900,minWidth:610,minHeight:460,show:false,backgroundColor:'#f7f7fc',
    title:'SoftBill',icon:ICON,autoHideMenuBar:false,webPreferences:{...sandboxed,preload},...extra});
  const w = main;
  w.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  w.webContents.on('will-navigate', e => e.preventDefault());
  site=new WebContentsView({webPreferences:{...remotePreferences,preload:path.join(__dirname,'site-events.cjs')}});
  site.setBackgroundColor('#ffffff');
  const wc=site.webContents;
  configureRemote(wc,false);
  w.contentView.addChildView(site);site.setVisible(false);
  workspace=createWorkspace(wc,update);layout();
  const resized = () => { layout(); update(); };
  w.on('resize',resized); w.on('enter-full-screen',resized); w.on('leave-full-screen',resized);
  w.once('ready-to-show', () => w.show());
  w.on('close', e=>{
    if(!updater?.waiting())return;
    e.preventDefault();
    if(MAC)w.hide();
    else app.quit();
  });
  wc.on('did-navigate',()=>{edited=false;});
  w.once('closed', () => {
    workspace?.dispose();workspace=null;main=null;site=null;menu();
    if (!wc.isDestroyed()) wc.close();
  });
  void w.loadFile(SHELL).then(()=>{if(alive(w)&&main===w)update();});
  workspace.boot(recovery.take(app.getPath('userData'),app.getVersion()));

}
function fromLocal(event, w, file) {
  return alive(w) && event.sender === w.webContents && event.senderFrame === w.webContents.mainFrame &&
    event.senderFrame.url === pathToFileURL(file).href;
}
app.setName('SoftBill');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance',() => { if (alive(main)) { if (main.isMinimized()) main.restore(); main.show(); main.focus(); } });
  app.on('window-all-closed',() => { if (!MAC) app.quit(); });
  app.whenReady().then(() => {
    if (WINDOWS) app.setAppUserModelId('com.softbillbooks.desktop');
    app.setAboutPanelOptions({applicationName:'SoftBill',applicationVersion:app.getVersion(),copyright});
    installSession();menu();
    updater=createUpdater({getWindow:()=>main,changed:update,prepare:ask=>recovery.prepare({
      contents:()=>site?.webContents,dirty:()=>edited,ask,storage:session.fromPartition(PARTITION),
      popup:()=>BrowserWindow.getAllWindows().some(w=>w!==main&&w!==about&&!w.isDestroyed())
    })});
    app.on('before-quit',e=>{if(updater.waiting()){e.preventDefault();void updater.apply(false);}});
    ipcMain.on('softbill:site-event',(e,name,route)=>{
      if(!site||e.sender!==site.webContents||e.senderFrame!==site.webContents.mainFrame||!isSite(e.senderFrame.url))return;
      if(name==='edited')edited=true;
      if(name==='menu')workspace.setMenu(route);
      if(name==='route'&&typeof route==='string'&&route.length<500)workspace.webIntent(route);
      if(name==='chunk')workspace.chunk();
      if(name==='pending'||name==='resolved')workspace.routerEvent(name);
    });
    ipcMain.handle('softbill:overflow',overflow);
    ipcMain.handle('softbill:state', event => {
      if (fromLocal(event,main,SHELL) || fromLocal(event,about,ABOUT)) return model();
      return null;
    });
    ipcMain.handle('softbill:action',(event,name) => {
      if (fromLocal(event,about,ABOUT)) {
        if (name === 'close') about.close();
        if (name === 'website') openBrowser('https://softbillbooks.com/');
      } else if (fromLocal(event,main,SHELL)) action(name);
    });
    createMain();
    if(MAC)setTimeout(()=>{void require('./previous-copies.cjs').reviewCopies({app,dialog,shell,win:()=>main}).catch(()=>{});},1800).unref();
    setTimeout(()=>{if(alive(main))void updater.check(false);},900).unref();
    app.on('activate',createMain);
  });
}
