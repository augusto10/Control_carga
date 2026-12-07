import assert from 'node:assert/strict';
import { sign } from 'jsonwebtoken';
import { AuditError } from '../lib/conferencia-faturas/api';
process.env.JWT_SECRET='teste-ssw-financeiro';
let changed=false, calls=0, remoteError=false;
const preview={documents:[{amountCents:100}],hash:'h',filename:'SSW.json',warnings:[]};
function mock(path:string,exports:unknown){const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;}
mock('../lib/conferencia-faturas/ssw-browser',{readSsw:async(input:{invoice?:string})=>{calls++;if(remoteError)throw new AuditError(503,'ssw_manual_login_required','Conclua a entrada.');return input.invoice?{preview}:{invoices:[{number:'123'}]};}});
let saved=0;
mock('../lib/conferencia-faturas/repository',{inspectImport:async()=>({changed:changed?['x']:[],conflicts:[]}),commitImport:async(_p:unknown,actor:string,replace:boolean)=>{assert.equal(actor,'admin');assert.equal(replace,false);saved++;return {created:1};}});
const handler=require('../pages/api/conferencia-faturas/ssw').default;
async function request(body:unknown,role='ADMIN',method='POST'){
 const result:any={status:200};const res:any={setHeader(){},status(n:number){result.status=n;return res;},json(b:unknown){result.body=b;return res;}};
 await handler({method,body,headers:{},cookies:{auth_token:sign({id:'admin',tipo:role},process.env.JWT_SECRET!)}},res);return result;
}
(async()=>{
 const body={carrier:'ACCERT',payer:'28867081000140',start:'2026-08-01',end:'2026-11-27'};
 assert.equal((await request(body,'USUARIO')).status,403);assert.equal(calls,0);
 assert.equal((await request({...body,start:'2026-12-01'})).status,422);assert.equal(calls,0);
 assert.equal((await request(body,'ADMIN','GET')).status,405);
 assert.equal((await request(body)).body.data.invoices[0].number,'123');assert.equal(saved,0);
 assert.equal((await request({...body,invoice:'123'})).status,200);assert.equal(saved,1);
 changed=true;assert.equal((await request({...body,invoice:'123'})).status,409);assert.equal(saved,1);
 remoteError=true;assert.equal((await request(body)).status,503);
 console.log('SSW API: acesso, período, consulta, gravação, preservação de revisões e sessão pendente OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
