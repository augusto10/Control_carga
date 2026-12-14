import { useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { auditRequest } from '@/lib/conferencia-faturas/client';
import { CARRIERS, CARRIER_LABELS } from '@/lib/conferencia-faturas/types';
import type { Carrier } from '@/lib/conferencia-faturas/types';
import type { SswInvoice } from '@/lib/conferencia-faturas/ssw-data';
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
export default function SswDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const [carrier, setCarrier] = useState<Carrier | ''>(''), [payer, setPayer] = useState('28867081000140');
  const [start, setStart] = useState(() => today().slice(0,4)+'-01-01'), [end, setEnd] = useState(today);
  const [busy, setBusy] = useState(false), [messages, setMessages] = useState<string[]>([]), [progress, setProgress] = useState('');
  const cancel = useRef(false);
  async function sync() {
    setBusy(true); setMessages([]); cancel.current = false; let created = 0;
    const add = (message: string) => setMessages(old => [...old, message]);
    try {
      for (const c of (carrier ? [carrier] : [...CARRIERS])) {
        if (cancel.current) break;
        const label = CARRIER_LABELS[c], input = { carrier: c, payer: payer.replace(/\D/g,''), start, end };
        setProgress(`${label}: consultando faturas…`);
        try {
          const { invoices } = await auditRequest<{ invoices: SswInvoice[] }>('/ssw', input);
          if (!invoices.length) { add(`${label}: nenhuma fatura no período.`); continue; }
          for (let i = 0; i < invoices.length; i++) {
            if (cancel.current) break;
            const invoice = invoices[i]; setProgress(`${label}: fatura ${invoice.number} (${i+1}/${invoices.length})`);
            try {
              const result = await auditRequest<{ created: number; queued: number }>('/ssw', { ...input, invoice: invoice.number });
              add(label + ' / ' + invoice.number + ': notas pendentes serao processadas automaticamente no servidor.');
              created += result.created; add(`${label} / ${invoice.number}: ${result.created ? `${result.created} CTRCs importados` : 'já atualizada'}.`);
            } catch (e) { add(`${label} / ${invoice.number}: ${(e as Error).message}`); }
          }
        } catch (e) { add(`${label}: ${(e as Error).message}`); }
      }
      add(`${created} novos CTRCs gravados.${cancel.current ? ' Consulta interrompida; os dados já gravados foram preservados.' : ''}`);
    } finally { setBusy(false); setProgress(''); onImported(); }
  }
  return <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
    <DialogTitle>Buscar faturas no SSW</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt:1 }}>
      <Typography variant="body2">Consulta faturas emitidas no período, liquidadas e em aberto, e importa seus CTRCs. Conclua a entrada de cada transportadora no navegador SSW de integração quando solicitado.</Typography>
      <Typography variant="body2" color="text.secondary">Para receber novas faturas automaticamente, a transportadora precisa habilitar o envio pelo WebService SSW e cadastrar a URL de integração e as credenciais do sistema. Esta busca pelo portal depende da sessão autenticada.</Typography>
      <TextField select label="Transportadora" value={carrier} disabled={busy} onChange={e=>setCarrier(e.target.value as Carrier | '')}><MenuItem value="">Todas</MenuItem>{CARRIERS.map(c=><MenuItem key={c} value={c}>{CARRIER_LABELS[c]}</MenuItem>)}</TextField>
      <TextField label="CNPJ sacado (loja)" value={payer} disabled={busy} onChange={e=>setPayer(e.target.value)} inputProps={{ maxLength:18 }} />
      <Stack direction="row" spacing={2}><TextField fullWidth type="date" label="Emissão inicial da fatura" InputLabelProps={{shrink:true}} value={start} disabled={busy} onChange={e=>setStart(e.target.value)} /><TextField fullWidth type="date" label="Emissão final da fatura" InputLabelProps={{shrink:true}} value={end} disabled={busy} onChange={e=>setEnd(e.target.value)} /></Stack>
      {busy && <><LinearProgress aria-label="Consultando SSW" /><Typography role="status">{progress}</Typography></>}
      {!!messages.length && <Alert severity="info"><Stack spacing={1} sx={{maxHeight:260,overflow:'auto'}} aria-live="polite">{messages.map((m,i)=><Typography key={i} variant="body2">{m}</Typography>)}</Stack></Alert>}
    </Stack></DialogContent><DialogActions>{busy ? <Button onClick={()=>{cancel.current=true;}}>Interromper após esta fatura</Button> : <><Button onClick={onClose}>Fechar</Button><Button variant="contained" disabled={!start||!end||start>end||payer.replace(/\D/g,'').length!==14} onClick={sync}>Buscar e importar</Button></>}</DialogActions>
  </Dialog>;
}
