import fs from 'node:fs';
import path from 'node:path';
import {extractAll} from '@electron/asar';
import {packager} from '@electron/packager';
import {flipFuses,FuseVersion,FuseV1Options} from '@electron/fuses';
const target=process.argv[2]||process.platform;
if(!['darwin','win32'].includes(target))throw new Error('Pass darwin or win32.');
const mac=target==='darwin';
const appDir=path.resolve('work/app');
fs.mkdirSync(appDir,{recursive:true});
extractAll(path.resolve('work/original.asar'),appDir);
fs.cpSync('app',appDir,{recursive:true});
fs.copyFileSync('terms.txt',path.join(appDir,'setup-terms.txt'));
const infoFile=path.join(appDir,'package.json');
const info=JSON.parse(fs.readFileSync(infoFile,'utf8'));
if(info.version!=='1.2.0'||info.main!=='main.cjs')throw new Error('Unexpected source package.');
info.version=fs.readFileSync('version.txt','utf8').trim();info.main='setup-entry.cjs';
fs.writeFileSync(infoFile,JSON.stringify(info,null,2)+'\n');
// Pin the public Sigstore trust material in the released application for offline verification.
const {getTrustedRoot}=await import('@sigstore/tuf');
const {TrustedRoot}=await import('@sigstore/protobuf-specs');
const {build}=await import('esbuild');
fs.writeFileSync('work/trust-root.json',JSON.stringify(TrustedRoot.toJSON(await getTrustedRoot())));
await build({entryPoints:['trust/verify.cjs'],outfile:path.join(appDir,'release-verify.cjs'),platform:'node',target:'node22',bundle:true,legalComments:'eof'});
const siteFile=path.join(appDir,'site-events.cjs');
const site=fs.readFileSync(siteFile,'utf8');
const emitLine="const emit=(name,value)=>ipcRenderer.send('softbill:site-event',name,value);";
if(!site.includes(emitLine))throw Error('Desktop input listener changed.');
fs.writeFileSync(siteFile,site.replace(emitLine,emitLine+"\n  document.addEventListener('input', e=>{if(e.isTrusted)emit('edited');},true);"));
const shellFile=path.join(appDir,'shell.js');
fs.writeFileSync(shellFile,fs.readFileSync(shellFile,'utf8').replace("u.stage==='available'?'Update available'", "u.stage==='installing'?'Preparing update…':u.stage==='available'?'Update available'"));
const copyright='Copyright © 2026 Softbillbooks.com. All rights reserved.';
const [stage]=await packager({
  dir:appDir,out:path.resolve('stage'),name:'SoftBill',executableName:'SoftBill',
  platform:target,arch:mac?'arm64':'x64',electronVersion:'45.6.1',
  ...(process.env.SOFTBILL_ELECTRON_ZIPS?{electronZipDir:process.env.SOFTBILL_ELECTRON_ZIPS}:{}),
  appVersion:info.version,buildVersion:info.version,appCopyright:copyright,
  appBundleId:'com.softbillbooks.desktop',appCategoryType:'public.app-category.business',
  icon:path.resolve(mac?'work/SoftBill.icns':'windows/SoftBill.ico'),
  overwrite:true,asar:true,prune:false,
  extraResource:[path.resolve(mac?'work/SoftBillUpdate':'work/SoftBillUpdate.exe'),...(mac?[path.resolve('work/Credits.rtf')]:[])],
  ...(mac?{extendInfo:{
    CFBundleDisplayName:'SoftBill',LSMinimumSystemVersion:'13.0',NSHumanReadableCopyright:copyright,
    NSLocationUsageDescription:'Use your location when you choose nearby services in SoftBill.',
    NSLocationWhenInUseUsageDescription:'Use your location when you choose nearby services in SoftBill.',
    NSCameraUsageDescription:'Use your camera when you choose to photograph a receipt in SoftBill.',
    NSMicrophoneUsageDescription:'Use your microphone when you choose a SoftBill feature that requests audio.'
  }}:{win32metadata:{CompanyName:'Softbillbooks.com',ProductName:'SoftBill',FileDescription:'SoftBill',InternalName:'SoftBill',OriginalFilename:'SoftBill.exe'}})
});
await flipFuses(path.join(stage,mac?'SoftBill.app':'SoftBill.exe'),{
  version:FuseVersion.V1,[FuseV1Options.RunAsNode]:false,[FuseV1Options.EnableNodeOptionsEnvironmentVariable]:false,
  [FuseV1Options.EnableNodeCliInspectArguments]:false,[FuseV1Options.OnlyLoadAppFromAsar]:true,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]:true
});
console.log('Packaged SoftBill Desktop '+info.version+' at '+stage);
