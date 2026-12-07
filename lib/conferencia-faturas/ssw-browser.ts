import type WebSocketType from 'ws';
import { AuditError } from './api';
import { buildSswPreview, parseInvoiceRows } from './ssw-data';
import type { SswDetails } from './ssw-data';
import type { Carrier } from './types';
// Use the WebSocket implementation bundled with the application's pinned Next version.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const WebSocket: typeof WebSocketType = require('next/dist/compiled/ws');
const DEBUG = 'http://127.0.0.1:9229';
type RemoteResult = { result?: { value?: unknown }; exceptionDetails?: unknown };
type Target = { url: string; webSocketDebuggerUrl: string };
let queue: Promise<unknown> = Promise.resolve();

async function connect(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'ws:' || parsed.hostname !== '127.0.0.1' || parsed.port !== '9229') throw new AuditError(503, 'ssw_browser_required', 'Endereço do navegador SSW inválido.');
  const ws = new WebSocket(url, { handshakeTimeout: 5000 });
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  let seq = 0;
  const pending = new Map<number, { resolve: (r: RemoteResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  ws.on('error', () => {});
  ws.on('message', bytes => {
    const r = JSON.parse(bytes.toString()); const p = pending.get(r.id); if (!p) return;
    pending.delete(r.id); clearTimeout(p.timer);
    if (r.error) p.reject(new Error('Falha na consulta do navegador SSW.')); else p.resolve(r.result);
  });
  const close = () => { ws.close(); for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('Conexão SSW encerrada.')); } pending.clear(); };
  return { close, evaluate: async (expression: string) => {
    const result = await new Promise<RemoteResult>((resolve, reject) => {
      const id = ++seq, timer = setTimeout(() => { pending.delete(id); reject(new AuditError(504, 'ssw_timeout', 'O SSW demorou para responder. Tente novamente.')); }, 45000);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    });
    if (result.exceptionDetails) throw new AuditError(502, 'ssw_invalid_response', 'Não foi possível ler a resposta do SSW.');
    return result.result?.value;
  } };
}

/** All authenticated requests stay inside the user's browser. No session material leaves it. */
function expression(input: { domain: string; payer: string; start: string; end: string; invoice?: string }) {
  return `(async()=>{
    const input=${JSON.stringify(input)};
    const parse=html=>new DOMParser().parseFromString(html,'text/html');
    const text=d=>(d.body?.textContent||'').replace(/\\u00a0/g,' ');
    const domain=d=>text(d).match(/Domínio:\\s*([A-Z0-9]+)/i)?.[1]?.toUpperCase();
    const rows=d=>Array.from(d.querySelectorAll('r')).map(r=>Array.from(r.children).map(c=>c.textContent.trim()));
    const form=d=>{const p=new URLSearchParams();for(const i of d.querySelectorAll('input[name]'))p.set(i.name,i.value);return p;};
    const post=async p=>{
      const response=await fetch('/bin/ssw0183',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-Requested-With':'XMLHttpRequest'},body:p.toString(),signal:AbortSignal.timeout(18000)});
      const d=parse(await response.text());
      if(!response.ok||d.querySelector('input[type=password]')||domain(d)!==input.domain)throw Error('session');
      return d;
    };
    try {
      if(location.origin!=='https://tms.ssw.inf.br'||document.querySelector('input[type=password]')||domain(document)!==input.domain)return {error:'session'};
      if(!input.invoice){
        const d=await post(new URLSearchParams({sequencia:'104'}));const p=form(d);
        if(!d.querySelector('input[name=t_cnpj_sacado]'))return {error:'format'};
        const date=s=>s.slice(8,10)+s.slice(5,7)+s.slice(2,4);
        p.set('act','PE1');p.set('sequencia','104');p.set('t_cnpj_sacado',input.payer);p.set('t_data_emi_ini1',date(input.start));p.set('t_data_emi_fin1',date(input.end));p.set('t_nao_liqui1','X');p.set('t_liqui1','X');
        const list=await post(p); const data=rows(list);
        if(!data.length&&!/nenhum|não (?:há|exist|encontr)|nao (?:ha|exist|encontr)|0 registro/i.test(text(list)))return {error:'format'};
        return {rows:data};
      }
      const d=await post(new URLSearchParams({act:'NRO',sequencia:'104',t_nro_fatura:input.invoice}));const t=text(d);
      const lines=t.split(/\\r?\\n/).map(s=>s.trim());
      const field=label=>{const i=lines.indexOf(label+':');return i<0?'':lines[i+1]||'';};
      const payer=field('Sacado').replace(/\\D/g,'');
      if(payer!==input.payer)return {error:'payer'};
      const invoice=field('Número da fatura');if(invoice.split('-')[0].replace(/^0+(?=\\d)/,'')!==input.invoice.replace(/^0+(?=\\d)/,''))return {error:'format'};
      const detail={invoice:input.invoice,payer,dueDate:field('Data de vencimento'),emissionDate:field('Emissão'),amount:field('Valor dos CTRCS da fatura')};
      const p=form(d);p.set('act','CTR'); const result=await post(p);
      return {...detail,rows:rows(result)};
    }catch(e){return {error:e.message==='session'?'session':'unavailable'};}
  })()`;
}

async function read(input: { carrier: Carrier; payer: string; start: string; end: string; invoice?: string }): Promise<unknown> {
  const domain = process.env[`SSW_${input.carrier}_DOMAIN`]?.trim().toUpperCase();
  if (!domain || !/^[A-Z0-9]{1,12}$/.test(domain)) throw new AuditError(503, 'ssw_account_missing', 'A conta SSW desta transportadora não está configurada.');
  let targets: Target[];
  try { const r = await fetch(`${DEBUG}/json/list`, { signal: AbortSignal.timeout(5000) }); targets = await r.json(); }
  catch { throw new AuditError(503, 'ssw_browser_required', 'Abra o navegador de integração SSW no servidor e conclua a entrada da transportadora.'); }
  for (const target of targets.filter(t => t.url.startsWith('https://tms.ssw.inf.br/bin/menu01'))) {
    const browser = await connect(target.webSocketDebuggerUrl);
    try {
      const result = await browser.evaluate(expression({ ...input, domain })) as { error?: string };
      if (result?.error === 'session') continue;
      if (result?.error === 'payer') throw new AuditError(422, 'ssw_payer_mismatch', 'O sacado da fatura SSW difere do CNPJ informado.');
      if (!result || result.error) throw new AuditError(502, 'ssw_invalid_response', 'O SSW não retornou o relatório esperado. Confira o acesso à opção 104 e o período informado.');
      return result;
    } finally { browser.close(); }
  }
  throw new AuditError(503, 'ssw_manual_login_required', 'Conclua a entrada desta transportadora no navegador SSW do servidor (Menu Principal), incluindo SMS ou verificação solicitados.');
}
export function readSsw(input: { carrier: Carrier; payer: string; start: string; end: string; invoice?: string }) {
  const run = queue.catch(() => {}).then(async () => {
    const result = await read(input);
    try { return input.invoice ? { preview: buildSswPreview(input.carrier, result as SswDetails) } : { invoices: parseInvoiceRows((result as { rows: string[][] }).rows) }; }
    catch (e) { throw new AuditError(422, 'ssw_invalid_data', (e as Error).message); }
  });
  queue = run; return run;
}
