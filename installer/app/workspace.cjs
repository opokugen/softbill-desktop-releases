'use strict';
const {SITE,byId,moduleFor}=require('./modules.cjs');
const {isSite}=require('./navigation.cjs');

const homes={owner:'/dashboard',client:'/my-bookings',expert:'/expert-workspace',staff:'/staff',admin:'/admin'};
const entryPaths=new Set(['/','/auth','/login','/signup','/reset-password','/onboarding','/expert-application']);
function routeOf(raw) {
  if(!isSite(raw))return '';
  const u=new URL(raw);
  return u.pathname+u.search+u.hash;
}
function pathname(route) {return route.split(/[?#]/,1)[0].replace(/\/$/,'')||'/';}
function safeRoute(to) {
  if(typeof to!=='string'||!to.startsWith('/')||to.length>500)return false;
  try{return new URL(to,SITE).origin===SITE && !/[\x00-\x1f\\]/.test(to);}catch{return false;}
}
function createWorkspace(wc,render) {
  let phase='loading',busy=false,slow=false,reason='',requested='Sign in';
  let role='',items=[],mounted=false,queuedButton='',target='/auth',targetLabel='Sign in';
  let routerBusy=false,sequence=0,slowTimer,stallTimer;
  const warmed=new Set();
  const live=()=>!wc.isDestroyed();
  const current=()=>live()?routeOf(wc.getURL()):'';
  const draw=()=>{if(live())render();};
  function clearTimers(){clearTimeout(slowTimer);clearTimeout(stallTimer);}
  function resetMenu(){role='';items=[];mounted=false;queuedButton='';}
  function fail(kind){clearTimers();phase='error';reason=kind;busy=false;slow=false;draw();}
  function begin(label) {
    clearTimers();busy=true;slow=false;reason='';requested=label;
    if(phase!=='ready')phase='loading';
    const generation=++sequence;
    slowTimer=setTimeout(()=>{if(generation===sequence){slow=true;draw();}},7000);
    stallTimer=setTimeout(()=>{if(generation===sequence&&busy)fail('stalled');},26000);
    draw();return generation;
  }
  function finish(){clearTimers();busy=false;slow=false;reason='';requested='';phase='ready';draw();}
  function canRetry(){return safeRoute(target);}
  function entries(){
    const route=current() || (phase==='error'?target:'');
    return role && route && !entryPaths.has(pathname(route))?items:[];
  }
  function selected(list,route) {
    const exact=list.find(e=>!e.locked && e.to && e.to===route);
    const indicated=mounted && list.find(e=>e.current && !e.locked);
    if(indicated && !indicated.to)return indicated;
    return exact || indicated || list.find(e=>!e.locked && e.to && e.to===pathname(route));
  }
  function labelFor(to){
    return items.find(x=>!x.locked && x.to===to)?.label || moduleFor(pathname(to))?.label || 'workspace';
  }
  function load(to,gen,bypass=false){
    if(!live()||gen!==sequence||!safeRoute(to))return;
    wc.loadURL(new URL(to,SITE).href,bypass?{extraHeaders:'Cache-Control: no-cache\r\n'}:undefined).catch(e=>{
      if(gen===sequence && e.code!=='ERR_ABORTED' && e.errno!==-3)fail('connection');
    });
  }
  function navigate(to,label,{reload=false}={}){
    if(!live()||!safeRoute(to))return;
    target=to;targetLabel=label;
    if(!reload && phase==='ready' && !wc.isCrashed() && current()===to){wc.focus();return;}
    const useRouter=!reload && !!current() && !wc.isCrashed() && phase==='ready';
    const gen=begin(label);
    if(!useRouter){load(to,gen,reload);return;}
    const code='(async()=>{const u=new URL('+JSON.stringify(to)+',location.origin);if(u.origin!==location.origin)return false;'+
      'const r=window.__TSR_ROUTER__;if(typeof r?.navigate==="function" && (r.routesByPath?.[u.pathname]||r.routesByPath?.[u.pathname+"/"])){'+
      'await r.navigate({to:u.pathname,search:Object.fromEntries(u.searchParams),hash:u.hash.slice(1)});return true;}'+
      'const a=Array.from(document.links).find(a=>a.href===u.href && (!a.target||a.target==="_self")&&!a.hasAttribute("download"));if(!a)return false;a.click();return true;})()';
    wc.executeJavaScript(code).then(hit=>{if(!hit)load(to,gen);}).catch(()=>load(to,gen));
  }
  function address(raw) {
    const route=routeOf(raw);
    if(!route){mounted=false;return;}
    if(entryPaths.has(pathname(route)))resetMenu();
    // An explicit sign-out lands on the website's marketing root. OAuth callbacks
    // can also use that path and must finish before the app changes screens.
    if(route==='/'){
      queueMicrotask(()=>{if(live()&&current()==='/')navigate('/auth','Sign in');});
      return;
    }
    if(phase!=='error'){target=route;targetLabel=labelFor(route);}
  }
  function setMenu(data){
    if(!live() || !current() || !data || !Array.isArray(data.items))return;
    if(!Object.hasOwn(homes,data.role)||!data.items.length){mounted=false;draw();return;}
    if(entryPaths.has(pathname(current())))return;
    const seen=new Set(),next=[];
    for(const e of data.items.slice(0,160)){
      if(typeof e?.key!=='string' || !e.key.startsWith(data.role+':') || e.key.length>110 ||
         typeof e.label!=='string' || !e.label.trim() || e.label.length>85 || seen.has(e.key))continue;
      if(e.to && !safeRoute(e.to))continue;
      seen.add(e.key);next.push({key:e.key,label:e.label,to:e.to||'',locked:e.locked===true,current:e.current===true,disabled:e.disabled===true});
    }
    if(!next.length)return;
    if(role && role!==data.role)queuedButton='';
    role=data.role;items=next;mounted=true;
    if(queuedButton){
      const queued=items.find(i=>i.key===queuedButton&&!i.disabled&&!i.to);queuedButton='';
      if(queued)wc.send('softbill:menu-click',queued.key);
    }
    draw();
  }
  function choose(key) {
    const item=entries().find(i=>i.key===key);
    queuedButton='';
    if(!item||item.disabled)return;
    if(item.to){navigate(item.to,item.label);return;}
    if(mounted)wc.send('softbill:menu-click',item.key);
    else {queuedButton=item.key;navigate(homes[role],'Dashboard');}
  }
  function home(){
    queuedButton='';
    const list=entries();
    const item=list.find(e=>!e.locked && (e.to===homes[role] || e.label==='Dashboard'));
    if(item)choose(item.key);
    else navigate(homes[role]||'/auth',role?'Dashboard':'Sign in');
  }
  function hint(key){
    const item=entries().find(i=>i.key===key);
    if(!item?.to||item.disabled||phase!=='ready'||!current()||warmed.has(item.to))return;
    const to=item.to,path=pathname(to);warmed.add(to);
    const js='(async()=>{if(navigator.connection?.saveData)return false;const r=window.__TSR_ROUTER__,p='+JSON.stringify(path)+';'+
      'const dest=r?.routesByPath?.[p]||r?.routesByPath?.[p+"/"];if(!dest||!r.loadRouteChunk)return false;await r.loadRouteChunk(dest);return true;})()';
    wc.executeJavaScript(js).then(ok=>{if(!ok)warmed.delete(to);}).catch(()=>warmed.delete(to));
  }
  function retry(bypass=false){
    if(!live())return;
    const raw=wc.getURL();
    if(!isSite(raw) && /^https:/.test(raw) && !wc.isCrashed()){wc.reload();return;}
    if(canRetry())navigate(target,targetLabel,{reload:true});else home();
  }
  function webIntent(to){
    if(!safeRoute(to)||!current())return;
    target=to;targetLabel=labelFor(to);if(busy&&requested===targetLabel)return;
    begin(targetLabel);
  }
  wc.on('did-start-navigation',(e,raw,inPlace,mainFrame)=>{
    const url=typeof raw==='string'?raw:e.url;
    if((e.isMainFrame??mainFrame)===false||(e.isSameDocument??inPlace)||!url)return;
    mounted=false;routerBusy=false;
    if(!busy)begin(isSite(url)?labelFor(routeOf(url)):'secure page');
  });
  wc.on('did-navigate',(_e,url,status)=>{
    warmed.clear();
    if(status>=400){fail(status===404?'missing':status===401||status===403?'access':'server');return;}
    if(!url||url==='about:blank')return;
    address(url);if(phase!=='error'){phase='ready';draw();}
  });
  wc.on('dom-ready',()=>{
    if(!live()||phase==='error'||!wc.getURL()||wc.getURL()==='about:blank')return;
    address(wc.getURL());finish();
    if(isSite(wc.getURL())){
      void wc.executeJavaScript('(()=>{let n=0;function init(){const r=window.__TSR_ROUTER__;if(typeof r?.subscribe!=="function"){if(++n<30)setTimeout(init,200);return;}if(window.__softbillDesktopRouteWatch)return;window.__softbillDesktopRouteWatch=true;const emit=(n)=>document.dispatchEvent(new Event("softbill-desktop-"+n));r.subscribe("onBeforeLoad",()=>emit("pending"));r.subscribe("onResolved",()=>emit("resolved"));}init();})()').catch(()=>{});
    }
  });
  wc.on('did-navigate-in-page',(_e,url,mainFrame)=>{
    if(mainFrame===false||!live())return;address(url);if(!routerBusy)finish();else draw();
  });
  wc.on('did-fail-load',(_e,code,_desc,url,mainFrame)=>{
    if(!mainFrame||code===-3)return;
    if(routeOf(url)){target=routeOf(url);targetLabel=labelFor(target);}
    fail('connection');
  });
  wc.on('render-process-gone',()=>{if(live())fail('crash');});
  wc.on('unresponsive',()=>{if(live()){slow=true;draw();}});
  wc.on('responsive',()=>{if(live()){slow=false;draw();}});
  wc.once('destroyed',clearTimers);
  function routerEvent(name){
    if(name==='pending'){routerBusy=true;if(!busy)begin(targetLabel);}
    else if(name==='resolved'){routerBusy=false;if(phase!=='error'||reason==='stalled'){address(wc.getURL());finish();}}
  }
  function state(){
    const route=current(),list=entries(),active=selected(list,route);
    return {phase,busy,slow,reason,requested,showSite:phase==='ready',canRetry:canRetry(),role:list.length?role:'',
      items:list,activeKey:active?.key||'',back:live()&&wc.navigationHistory.canGoBack(),
      forward:live()&&wc.navigationHistory.canGoForward()};
  }
  return {state,setMenu,choose,home,hint,webIntent,routerEvent,retry,
    boot:(resume)=>navigate(resume || byId.signin.path,resume?'workspace':'Sign in'),
    move(forward){if(!live())return;const h=wc.navigationHistory;if(forward && h.canGoForward())h.goForward();if(!forward && h.canGoBack())h.goBack();},
    chunk(){if(current())fail('chunk');},dispose:clearTimers};
}
module.exports={createWorkspace};
