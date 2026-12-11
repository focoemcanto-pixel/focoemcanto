const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const esbuild=require('esbuild');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'fv-voice-'));const target=path.join(tmp,'tests.cjs');
esbuild.buildSync({entryPoints:[path.resolve(__dirname,'test-engine.ts')],bundle:true,platform:'node',format:'cjs',outfile:target});require(target);fs.rmSync(tmp,{recursive:true,force:true});
