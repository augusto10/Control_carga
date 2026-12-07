import { useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { auditRequest, currency } from '@/lib/conferencia-faturas/client';
import { CARRIERS, CARRIER_LABELS } from '@/lib/conferencia-faturas/types';
import { singleLineTableSx } from './table-styles';
import HorizontalTableScroll from './HorizontalTableScroll';
type SantriSyncPlan = { groups: string[][]; withoutReferences: number; overLimit: number; unverifiable: number; conflictsExcluded: number };
type SantriSyncPlans = { onlyNew: SantriSyncPlan; replace: SantriSyncPlan };
const emptySantriSyncPlan: SantriSyncPlan = { groups: [], withoutReferences: 0, overLimit: 0, unverifiable: 0, conflictsExcluded: 0 };
export default function ImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: (range: { start?: string; end?: string }, santriSync: SantriSyncPlan) => void }) {
  const [files, setFiles] = useState<File[]>([]), [carrier, setCarrier] = useState(''), [invoice, setInvoice] = useState('');
  const [preview, setPreview] = useState<any>(null), [content, setContent] = useState<{ filename: string; content: string }[]>([]), [replace, setReplace] = useState(false), [onlyNew, setOnlyNew] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  function resetPreview() { setPreview(null); setReplace(false); setOnlyNew(true); setError(''); }
  async function inspect() {
    if (!files.length) return; setBusy(true); setError('');
    try {
      if (files.length > 10) throw new Error('Selecione no máximo 10 arquivos por lote.');
      if (files.some(file => file.size > 8 * 1024 * 1024) || files.reduce((total, file) => total + file.size, 0) > 8 * 1024 * 1024) throw new Error('O tamanho total dos arquivos deve ser de até 8 MB.');
      const encodedFiles = [];
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer()); let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...Array.from(bytes.slice(i, i + 8192)));
        encodedFiles.push({ filename: file.name, content: btoa(binary) });
      }
      setContent(encodedFiles);
      const request = encodedFiles.length === 1
        ? { ...encodedFiles[0], ...(carrier ? { carrier } : {}), ...(invoice.trim() ? { invoice: invoice.trim() } : {}) }
        : { files: encodedFiles };
      setPreview(await auditRequest('/importar', request));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!files.length || !preview) return; setBusy(true); setError('');
    try {
      const request = content.length === 1
        ? { ...content[0], ...(carrier ? { carrier } : {}), ...(invoice.trim() ? { invoice: invoice.trim() } : {}) }
        : { files: content };
      const result = await auditRequest<{ santriSync?: SantriSyncPlans }>('/importar', { ...request, confirm: true, replace, onlyNew, expectedVersions: preview.versions });
      onImported(preview.range || {}, result.santriSync?.[onlyNew ? 'onlyNew' : 'replace'] || emptySantriSyncPlan); setPreview(null); setFiles([]); setContent([]);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="md">
    <DialogTitle>Importar faturas SSW</DialogTitle>
    <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
      <Typography variant="body2" color="text.secondary">Selecione até 10 arquivos SSW ou planilhas. Confira todas as faturas antes de gravar; arquivos selecionados em lote serão importados juntos.</Typography>
      <Button component="label" variant="outlined" disabled={busy}>{files.length === 1 ? files[0].name : files.length ? `${files.length} arquivos selecionados` : 'Escolher arquivo(s) (.xls, .xlsx, .csv ou .sswweb)'}<input hidden type="file" accept=".xls,.xlsx,.csv,.sswweb" multiple onChange={e => { const selected = Array.from(e.target.files || []); setFiles(selected); setContent([]); if (selected.length > 1) { setCarrier(''); setInvoice(''); } resetPreview(); }} /></Button>
      {files.length > 1 && <Typography variant="caption" color="text.secondary">Em lote, cada arquivo deve identificar a transportadora e a fatura. Exportações SSW `.sswweb` fazem essa identificação automaticamente.</Typography>}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField select fullWidth label="Transportadora" value={carrier} disabled={busy || files.length > 1} onChange={e => { setCarrier(e.target.value); resetPreview(); }}><MenuItem value="">Identificar pelo arquivo</MenuItem>{CARRIERS.map(c => <MenuItem key={c} value={c}>{CARRIER_LABELS[c]}</MenuItem>)}</TextField>
        <TextField fullWidth label="Fatura (se não identificada no arquivo)" value={invoice} disabled={busy || files.length > 1} onChange={e => { setInvoice(e.target.value); resetPreview(); }} inputProps={{ maxLength: 100 }} />
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}{busy && <LinearProgress aria-label="Processando importação" />}
      {preview && <>
        <Alert severity={!onlyNew && preview.conflicts.length ? 'error' : 'info'}>{files.length > 1 ? `${files.length} arquivos • ` : ''}{preview.summary.count} documentos • {currency(preview.summary.chargedCents)}. {onlyNew ? `Novos: ${preview.newCount}; já cadastrados e ignorados: ${preview.skippedCount}.` : `Novos: ${preview.newCount}; alterados: ${preview.changed.length}; sem alteração: ${preview.unchanged.length}.`}{preview.alreadyImported && ' Este arquivo já foi importado; a confirmação não duplicará documentos.'}</Alert>
        {files.length > 1 && <Typography variant="caption" color="text.secondary">{preview.filenames.join(' • ')}</Typography>}
        <FormControlLabel control={<Checkbox checked={onlyNew} onChange={e => { setOnlyNew(e.target.checked); setReplace(false); }} />} label="Salvar somente novos; ignorar documentos já cadastrados" />
        {onlyNew && preview.newCount === 0 && <Alert severity="info">Nenhum documento novo para salvar. Nada será alterado no banco.</Alert>}
        {preview.warnings.map((w: string, i: number) => <Alert key={i} severity="warning">{w}</Alert>)}
        {onlyNew && preview.conflicts.length > 0
          ? <Alert severity="warning">{preview.conflicts.length} documentos já estão associados a outra fatura e serão ignorados. {preview.conflicts.slice(0, 3).join(' ')}{preview.conflicts.length > 3 ? ' …' : ''}</Alert>
          : preview.conflicts.map((w: string, i: number) => <Alert key={i} severity="error">{w}</Alert>)}
        <HorizontalTableScroll label="Faturas para importar"><Table size="small" sx={singleLineTableSx}><TableHead><TableRow><TableCell>Fatura</TableCell><TableCell>Documentos</TableCell><TableCell align="right">Cobrado</TableCell></TableRow></TableHead><TableBody>{preview.summary.invoices.map((i: any) => <TableRow key={`${i.carrier}|${i.invoice}`}><TableCell>{i.invoice}</TableCell><TableCell>{i.count}</TableCell><TableCell align="right">{currency(i.chargedCents)}</TableCell></TableRow>)}</TableBody></Table></HorizontalTableScroll>
        {!onlyNew && !!preview.changed.length && <FormControlLabel control={<Checkbox checked={replace} onChange={e => setReplace(e.target.checked)} />} label="Atualizar os documentos alterados e preservar as versões anteriores no histórico" />}
      </>}
    </Stack></DialogContent>
    <DialogActions><Button onClick={onClose} disabled={busy}>Fechar</Button><Button onClick={inspect} disabled={!files.length || busy}>Conferir arquivo(s)</Button><Button variant="contained" onClick={confirm} disabled={!preview || busy || preview.alreadyImported || (onlyNew ? preview.newCount === 0 : preview.conflicts.length > 0 || (preview.changed.length > 0 && !replace))}>Confirmar importação</Button></DialogActions>
  </Dialog>;
}
