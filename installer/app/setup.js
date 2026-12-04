'use strict';
const el=id=>document.getElementById(id);
const stages=['welcome','terms','review','finish'];
let last='',model;
function paint(s){
  if(!s)return;
  model=s;
  const names={welcome:'Welcome to SoftBill',terms:'Terms & Conditions',review:'Ready to install',finish:'SoftBill is installed'};
  const copy={welcome:'Set up SoftBill Desktop on this Mac using your existing SoftBill account.',terms:'Review the terms and select the checkbox to continue.',review:s.installed?'SoftBill is already in Applications. Click Install to finish setup for this Mac user.':'Setup will move SoftBill into Applications and reopen it to finish.',finish:'Open SoftBill now to sign in. You can find it again in Applications.'};
  el('count').textContent='Step '+(stages.indexOf(s.step)+1)+' of 4';
  el('heading').textContent=names[s.step];el('description').textContent=copy[s.step];
  el('terms').hidden=s.step!=='terms';if(el('text').textContent!==s.terms)el('text').textContent=s.terms;
  el('agree').checked=s.agreed;el('cancel').hidden=s.step==='finish';el('back').hidden=!['terms','review'].includes(s.step);
  el('primary').textContent=s.busy?'Installing…':s.step==='review'?'Install':s.step==='finish'?'Open SoftBill':'Continue';
  el('primary').disabled=s.busy||(s.step==='terms'&&!s.agreed);el('back').disabled=el('cancel').disabled=s.busy;
  el('progress').hidden=!s.busy;el('error').textContent=s.error||'';
  if(last!==s.step){el('heading').focus();last=s.step;}
}
el('agree').addEventListener('change',()=>window.setup.act('agree',el('agree').checked));
for(const action of ['online','cancel','back'])el(action).onclick=()=>window.setup.act(action);
el('primary').onclick=()=>window.setup.act(model.step==='review'?'install':model.step==='finish'?'open':'next');
window.setup.subscribe(paint);window.setup.get().then(paint);
