const {ipcRenderer,contextBridge}=require('electron');
contextBridge.exposeInMainWorld('setup',{
  get:()=>ipcRenderer.invoke('setup:get'),
  act:(name,value)=>ipcRenderer.invoke('setup:action',name,value),
  subscribe:fn=>ipcRenderer.on('setup:state',(_e,state)=>fn(state))
});
