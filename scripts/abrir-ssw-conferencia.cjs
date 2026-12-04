/* Interactive login helper. Run on the same Windows host as the Next server. */
require('@next/env').loadEnvConfig(process.cwd());
const {spawn}=require('node:child_process');
const {existsSync}=require('node:fs');
const path=require('node:path');
const WS=require('next/dist/compiled/ws');
const base='http://127.0.0.1:9229';
async function version(){const r=await fetch(base+'/json/version',{signal:AbortSignal.timeout(1000)});return r.json();}
async function open(){
 let v;try{v=await version();}catch{
  const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  if(!chrome)throw Error('Google Chrome não encontrado.');
  const child=spawn(chrome,['--remote-debugging-port=9229','--remote-debugging-address=127.0.0.1',`--user-data-dir=${path.resolve('tmp/conferencia-ssw-browser')}`,'--no-first-run','--no-default-browser-check','about:blank'],{detached:true,stdio:'ignore'});child.unref();
  for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,500));try{v=await version();break;}catch{}}
 }
 if(!v)throw Error('Não foi possível abrir o navegador SSW.');
 const url=new URL(v.webSocketDebuggerUrl);if(url.hostname!=='127.0.0.1'||url.port!=='9229')throw Error('Endereço de integração inválido.');
 const ws=new WS(url.toString(),{handshakeTimeout:5000});await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j)});
 let seq=0;const pending=new Map();ws.on('error',()=>{});ws.on('message',b=>{const x=JSON.parse(b.toString());const p=pending.get(x.id);if(p){clearTimeout(p.timer);pending.delete(x.id);x.error?p.reject(Error('Falha ao abrir janela SSW.')):p.resolve(x.result);}});
 const call=(method,params)=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Tempo de abertura esgotado.'));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
 try{
  const carriers=process.argv.slice(2);const selected=carriers.length?carriers:['ACCERT','EXPRESSO_GOIAS','ZANUELLO'];
  for(const carrier of selected){
   if(!['ACCERT','EXPRESSO_GOIAS','ZANUELLO','DETAFRA'].includes(carrier))throw Error('Transportadora inválida.');
   if(!process.env[`SSW_${carrier}_DOMAIN`]){console.log(`${carrier}: conta não configurada.`);continue;}
   const ctx=await call('Target.createBrowserContext',{disposeOnDetach:false});
   await call('Target.createTarget',{url:'https://tms.ssw.inf.br/bin/ssw0422',browserContextId:ctx.browserContextId,newWindow:true});
   console.log(`${carrier}: entre na janela SSW com a conta desta transportadora e conclua SMS/verificação. Mantenha-a no Menu Principal.`);
  }
 }finally{ws.close();}
}
open().catch(e=>{console.error(e.message);process.exitCode=1;});
