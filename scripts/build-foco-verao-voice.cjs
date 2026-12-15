const fs=require('node:fs'),path=require('node:path');const esbuild=require('esbuild');const dir=path.resolve(__dirname,'../foco-verao-voice');require(path.join(dir,'test.cjs'));const output=path.resolve(__dirname,'../out/foco-verao/minha-voz');fs.mkdirSync(output,{recursive:true});esbuild.buildSync({entryPoints:[path.join(dir,'main.tsx')],bundle:true,minify:true,jsx:'automatic',target:['safari15','chrome99'],format:'iife',define:{'process.env.NODE_ENV':'"production"'},outfile:path.join(output,'voice.js')});const crypto=require('node:crypto');
const htmlPath=path.join(output,'index.html');
const html=fs.readFileSync(htmlPath,'utf8');
const revision=crypto.createHash('sha256').update(fs.readFileSync(path.join(output,'voice.js'))).digest('hex').slice(0,16);
const versioned=html.replace(/src="\.\/voice\.js(?:\?[^"]*)?"/,'src="./voice.js?v='+revision+'"');
if(!versioned.includes('voice.js?v='+revision))throw Error('FOCO VERÃO: script revision not applied');
fs.writeFileSync(htmlPath,versioned);
console.log('FOCO VERÃO: isolated voice player bundled successfully');
