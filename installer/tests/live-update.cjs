const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path');
const assert=require('node:assert/strict');
const {createReleaseFetch}=require('../work/app/update-fetch.cjs');
const {stage,pending}=require('../work/app/update-package.cjs');
(async()=>{
  const target=process.platform+'-'+process.arch, v='1.2.3';
  const fetch=createReleaseFetch(()=>({version:v}),target);
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'softbill-update-'));
  try{
    const file=await stage({fetch,v,target,folder,signal:AbortSignal.timeout(300000),onProgress(){}});
    assert.equal((await pending(folder,target,'1.2.2')).file,file);
    await assert.rejects(fetch('https://example.org/'),/Unexpected release destination/);
  }finally{await fs.rm(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
