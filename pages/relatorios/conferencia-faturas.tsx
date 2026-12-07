import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Grid, LinearProgress, MenuItem, Paper, Snackbar, Stack, Tab, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, Tabs, TextField, Typography } from '@mui/material';
import ProtectedRoute from '@/components/ProtectedRoute';
import { AppLayout } from '@/components/layout/AppLayout';
import { auditRequest, currency, dateLabel, downloadFile } from '@/lib/conferencia-faturas/client';
import { CARRIERS, CARRIER_LABELS, STATUS_LABELS } from '@/lib/conferencia-faturas/types';
import type { Filters, FreightDocument } from '@/lib/conferencia-faturas/types';
import { summarize, chartData } from '@/lib/conferencia-faturas/report';
import { evaluateDocument } from '@/lib/conferencia-faturas/calculate';
import HorizontalTableScroll from '@/components/conferencia-faturas/HorizontalTableScroll';
import type { ChartData } from '@/components/conferencia-faturas/Charts';
import { singleLineTableSx } from '@/components/conferencia-faturas/table-styles';
import { groupSantriSyncDocuments, isSantriNoteIdentifiable } from '@/lib/conferencia-faturas/santri';
import { attachErpNotesToFreightDocuments } from '@/lib/conferencia-faturas/report';

const ImportDialog = dynamic(() => import('@/components/conferencia-faturas/ImportDialog'));
const SswDialog = dynamic(() => import('@/components/conferencia-faturas/SswDialog'));
const DocumentDialog = dynamic(() => import('@/components/conferencia-faturas/DocumentDialog'));
const Charts = dynamic(() => import('@/components/conferencia-faturas/Charts'));
type Listing = { documents: FreightDocument[]; summary: ReturnType<typeof summarize>; charts: ChartData; ids: string[]; kinds: string[] };
type SantriSyncPlan = { groups: string[][]; withoutReferences: number; overLimit: number; unverifiable: number; conflictsExcluded: number };
function initialFilters(): Filters {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const today = String(now.getDate()).padStart(2, '0');
  return { dateType: 'emissionDate', start: `${now.getFullYear()}-${month}-01`, end: `${now.getFullYear()}-${month}-${today}` };
}
function query(filters: Filters, page: number, size: number, all = false) { const p = new URLSearchParams(); Object.entries(filters).forEach(([k, v]) => { if (v) p.set(k, v); }); p.set('page', String(page)); p.set('size', String(size)); if (all) p.set('all', '1'); return `?${p}`; }

function ConferenceContent() {
  const [sswOpen, setSswOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>(initialFilters), [draft, setDraft] = useState<Filters>(initialFilters);
  const [data, setData] = useState<Listing | null>(null), [page, setPage] = useState(0), [size, setSize] = useState(25), [tab, setTab] = useState(0);
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [importOpen, setImportOpen] = useState(false), [selected, setSelected] = useState<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState(false);
  const [refresh, setRefresh] = useState(0), [working, setWorking] = useState(false), [progress, setProgress] = useState({ current: 0, total: 0 }), cancel = useRef(false);
  const [rulesOpen, setRulesOpen] = useState(false), [profile, setProfile] = useState(''), [variant, setVariant] = useState(''), [justification, setJustification] = useState('');
  const reload = useCallback(() => setRefresh(n => n + 1), []);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    auditRequest<Listing>(query(filters, page, size), undefined, controller.signal).then(setData).catch(e => { if (e.name !== 'AbortError') { setError(e.message); setData(null); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, page, size, refresh]);
  function change(name: keyof Filters, value: string) { setDraft(current => ({ ...current, [name]: value || undefined })); }
  function apply(next = draft) { if (next.start && next.end && next.start > next.end) { setError('A data inicial deve ser anterior à final.'); return; } setFilters(next); setPage(0); }
  function currentMonthToToday() {
    const now = new Date();
    const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const end = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const next = { ...draft, start, end, dateType: 'emissionDate' as const };
    setDraft(next); apply(next);
  }
  async function exportReport(type: 'excel' | 'pdf') {
    setWorking(true); setError('');
    try { const all = await auditRequest<Listing>(query(filters, 0, size, true)), exporter = await import('@/lib/conferencia-faturas/export');
      const bytes = type === 'excel' ? await exporter.buildExcel(all.documents, filters) : await exporter.buildPdf(all.documents, filters);
      downloadFile(bytes, `conferencia-faturas.${type === 'excel' ? 'xlsx' : 'pdf'}`, type === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf');
    } catch (e) { setError((e as Error).message); } finally { setWorking(false); }
  }
  async function sync(groups: string[][], automatic = false, plan?: SantriSyncPlan) {
    const total = groups.reduce((count, group) => count + group.length, 0);
    if (!total) {
      const details = [
        plan?.withoutReferences ? `${plan.withoutReferences} documentos sem notas vinculadas` : '',
        plan?.overLimit ? `${plan.overLimit} excedem o limite de notas por consulta` : '',
        plan?.unverifiable ? `${plan.unverifiable} sem chave NF-e nem série+emitente para validação segura` : '',
        plan?.conflictsExcluded ? `${plan.conflictsExcluded} conflitos de fatura não foram consultados` : '',
      ].filter(Boolean);
      setMessage(`${automatic ? 'Importação concluída. ' : ''}Nenhuma nota foi consultada${details.length ? `: ${details.join('; ')}` : ''}.`);
      reload();
      return;
    }
    cancel.current = false; setWorking(true); setError('');
    setMessage(automatic ? 'Importação concluída. Consultando automaticamente as notas pela Santri…' : '');
    setProgress({ current: 0, total });
    let completed = 0, pending = 0, unavailable = false;
    try {
      for (const ids of groups) {
        if (cancel.current) break;
        const result = await auditRequest<{ status: string }[]>('/sincronizar', { ids });
        pending += result.filter(r => r.status !== 'ok').length;
        completed += result.length; setProgress({ current: completed, total });
        if (result.some(r => r.status === 'error')) { unavailable = true; break; }
      }
      const details = [
        plan?.overLimit ? `${plan.overLimit} excedem o limite de notas por consulta` : '',
        plan?.withoutReferences ? `${plan.withoutReferences} sem notas vinculadas` : '',
        plan?.unverifiable ? `${plan.unverifiable} sem chave NF-e nem série+emitente para validação segura` : '',
        plan?.conflictsExcluded ? `${plan.conflictsExcluded} conflitos de fatura não foram consultados` : '',
      ].filter(Boolean);
      setMessage(unavailable
        ? `A Santri está indisponível. A atualização foi interrompida e os snapshots anteriores foram preservados.${completed} documentos processados.${details.length ? ` ${details.join('; ')}.` : ''}`
        : `${completed} documentos consultados pela Santri; ${pending} com pendências.${cancel.current ? ' Atualização interrompida pelo usuário.' : ''}${details.length ? ` ${details.join('; ')}.` : ''}`);
    } catch (e) {
      setError(`${automatic ? 'Importação concluída, mas a atualização Santri falhou. ' : ''}${(e as Error).message} ${completed} documentos já foram processados.`);
    }
    finally { setWorking(false); setProgress({ current: 0, total: 0 }); reload(); }
  }
  async function syncSelection() {
    setWorking(true); setError(''); setMessage('');
    try {
      const all = await auditRequest<Listing>(query(filters, 0, size, true));
      const documents = all.documents.filter(d => d.refs.length > 0 && d.refs.every(r => r.number));
      const groups = documents.map(d => [d.id]);
      await sync(groups, false, { groups, withoutReferences: all.documents.filter(d => !d.refs.length).length,
        overLimit: 0, unverifiable: 0, conflictsExcluded: 0 });
    } catch (e) { setError((e as Error).message); }
    finally { setWorking(false); }
  }
  async function loadErpNotes() {
    setWorking(true); setError(''); setMessage('');
    try {
      const all = await auditRequest<Listing>(query(filters, 0, size, true));
      if (!filters.start || !filters.end) throw new Error('Informe as datas inicial e final antes de buscar notas do ERP.');
      const result = await auditRequest<{ notes: Record<string, unknown>[]; documents: FreightDocument[] }>('/notas-erp', { start: filters.start, end: filters.end });
      const freshDocuments = result.documents.length ? result.documents : all.documents;
      const documents = attachErpNotesToFreightDocuments(freshDocuments, result.notes)
        .map(document => {
          const recovered = document.notes.some(note => note.source === 'santri');
          const refreshed = recovered ? { ...document, consultation: { status: 'ok' as const, at: new Date().toISOString() },
            issues: document.issues.filter(issue => !issue.startsWith('Vínculo ambíguo')) } : document;
          return { ...refreshed, evaluation: evaluateDocument(refreshed) };
        });
      const matchingDocuments = documents.filter(document => document.notes.length > 0);
      setData({ documents: matchingDocuments.slice(0, size), summary: summarize(matchingDocuments), charts: chartData(matchingDocuments), ids: matchingDocuments.map(d => d.id), kinds: all.kinds });
      setPage(0);
      const visibleNotes = matchingDocuments.reduce((count, document) => count + document.notes.length, 0);
      const visibleDocuments = matchingDocuments.length;
      setMessage(`${visibleNotes} notas do ERP em ${visibleDocuments} documentos. Referência, diferença e tipo de frete foram comparados com as tarifas cadastradas. Confira as pendências de tarifa ou perfil Expresso Goiás.`);
    } catch (e) { setError((e as Error).message); }
    finally { setWorking(false); }
  }
  function onImported(range: { start?: string; end?: string }, santriSync: SantriSyncPlan) {
    setImportOpen(false);
    const next: Filters = { ...range, dateType: 'emissionDate' };
    setDraft(next); apply(next); setMessage('Importação concluída. Iniciando consulta automática das notas pela Santri…'); reload();
    void sync(santriSync.groups, true, santriSync);
  }
  async function applyRules() {
    setRulesOpen(false); setWorking(true); setError(''); setMessage(''); cancel.current = false; let completed = 0;
    try {
      const all = await auditRequest<Listing>(query(filters, 0, size, true)); setProgress({ current: 0, total: all.documents.length });
      for (const d of all.documents) {
        if (cancel.current) break;
        await auditRequest('/revisar', { id: d.id, version: d.version, profile, ...(d.carrier === 'EXPRESSO_GOIAS' ? { variant: variant || null } : {}), justification });
        completed++; setProgress({ current: completed, total: all.documents.length });
      }
      setMessage(`Referência aplicada a ${completed} documentos. Cada revisão foi registrada no histórico.`);
    } catch (e) { setError(`${(e as Error).message} ${completed} documentos já foram revisados.`); }
    finally { setWorking(false); setProgress({ current: 0, total: 0 }); reload(); }
  }
  const summary = data?.summary;
  const activeFilters = [
    filters.start || filters.end ? `Período: ${filters.start ? dateLabel(filters.start) : 'início'} a ${filters.end ? dateLabel(filters.end) : 'hoje'}` : '',
    filters.carrier ? CARRIER_LABELS[filters.carrier as keyof typeof CARRIER_LABELS] : '',
    filters.invoice ? `Fatura ${filters.invoice}` : '',
    filters.search ? `Busca: ${filters.search}` : '',
    filters.destination ? `Destino: ${filters.destination}` : '',
    filters.status ? STATUS_LABELS[filters.status as keyof typeof STATUS_LABELS] : '',
    filters.kind || '',
  ].filter(Boolean);
  return <AppLayout title="Conferência de faturas" subtitle="Compare as cobranças das transportadoras com as notas da loja" showHeader={false}>
    <Stack spacing={2.5} sx={{ '& .MuiButton-root': { textTransform: 'none', fontWeight: 600, borderRadius: 2 }, '& .MuiButton-contained': { boxShadow: 'none' }, '& button:focus-visible, & [role="region"]:focus-visible, & input:focus-visible': { outline: '3px solid #2563eb', outlineOffset: 2 } }}>
      {sswOpen && <SswDialog open onClose={() => setSswOpen(false)} onImported={reload} />}
      <Box sx={{ pb: 0.5, minWidth: 0 }}>
        <Typography component="h1" variant="h5" fontWeight={750} sx={{ color: '#173453', textWrap: 'balance' }}>Conferência de faturas</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, textWrap: 'pretty' }}>Faturas SSW e notas Santri, com cálculo e histórico por documento.</Typography>
      </Box>
      <Paper variant="outlined" sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3, borderColor: '#dbe5ed', boxShadow: '0 4px 18px rgba(20,48,72,.04)' }} component="form" onSubmit={(e: React.FormEvent) => { e.preventDefault(); apply(); }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} gap={0.5} sx={{ mb: 2 }}><Typography component="h2" variant="subtitle1" fontWeight={700} color="#173453">Filtrar documentos</Typography><Typography variant="caption" color="text.secondary">Os gráficos, totais e tabelas seguem esta seleção.</Typography></Stack>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4} md={3}><TextField select fullWidth size="small" label="Data de referência" value={draft.dateType || 'emissionDate'} onChange={e => change('dateType', e.target.value)}><MenuItem value="emissionDate">Emissão do transporte</MenuItem><MenuItem value="noteDate">Emissão da nota</MenuItem><MenuItem value="dueDate">Vencimento da fatura</MenuItem></TextField></Grid>
          <Grid item xs={6} sm={4} md={2}><TextField fullWidth size="small" type="date" label="Início" InputLabelProps={{ shrink: true }} value={draft.start || ''} onChange={e => change('start', e.target.value)} /></Grid>
          <Grid item xs={6} sm={4} md={2}><TextField fullWidth size="small" type="date" label="Fim" InputLabelProps={{ shrink: true }} value={draft.end || ''} onChange={e => change('end', e.target.value)} /></Grid>
          <Grid item xs={12} sm={6} md={3}><TextField select fullWidth size="small" label="Transportadora" value={draft.carrier || ''} onChange={e => change('carrier', e.target.value)}><MenuItem value="">Todas</MenuItem>{CARRIERS.map(c => <MenuItem key={c} value={c}>{CARRIER_LABELS[c]}</MenuItem>)}</TextField></Grid>
          <Grid item xs={12} sm={6} md={2}><TextField fullWidth size="small" label="Fatura" value={draft.invoice || ''} onChange={e => change('invoice', e.target.value)} /></Grid>
          <Grid item xs={12} sm={6} md={3}><TextField fullWidth size="small" label="NF, CT-e ou CTRC" value={draft.search || ''} onChange={e => change('search', e.target.value)} /></Grid>
          <Grid item xs={12} sm={6} md={3}><TextField fullWidth size="small" label="Cidade ou UF" value={draft.destination || ''} onChange={e => change('destination', e.target.value)} /></Grid>
          <Grid item xs={12} sm={6} md={3}><TextField select fullWidth size="small" label="Situação" value={draft.status || ''} onChange={e => change('status', e.target.value)}><MenuItem value="">Todas</MenuItem>{Object.entries(STATUS_LABELS).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}</TextField></Grid>
          <Grid item xs={12} sm={6} md={3}><TextField select fullWidth size="small" label="Tipo de frete" value={draft.kind || ''} onChange={e => change('kind', e.target.value)}><MenuItem value="">Todos</MenuItem>{Array.from(new Set(['Frete mínimo', 'Frete peso', 'Frete valor', ...(data?.kinds || []), ...(draft.kind ? [draft.kind] : [])])).map(k => <MenuItem key={k} value={k}>{k}</MenuItem>)}</TextField></Grid>
        </Grid>
        <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', md: 'center' }} gap={1.5} sx={{ mt: 2.5, pt: 2, borderTop: '1px solid #dbe5ed' }}>
          <Stack direction="row" gap={1} flexWrap="wrap" useFlexGap><Button type="submit" variant="contained" disabled={working || loading}>Consultar</Button><Button type="button" disabled={working} onClick={currentMonthToToday}>Mês atual até hoje</Button><Button type="button" disabled={working} onClick={() => { const empty: Filters = { dateType: 'emissionDate' }; setDraft(empty); apply(empty); }}>Limpar filtros</Button></Stack>
          <Stack direction="row" gap={0.75} flexWrap="wrap" useFlexGap sx={{ '& .MuiButton-root': { fontSize: '0.78rem', minHeight: 36, px: 1.25 } }}>
            <Button type="button" size="small" variant="text" disabled={working || !summary?.count} onClick={() => exportReport('excel')}>Exportar Excel</Button>
            <Button type="button" size="small" variant="text" disabled={working || !summary?.count} onClick={() => exportReport('pdf')}>Exportar PDF</Button>
            <Button type="button" size="small" variant="outlined" disabled={working} onClick={() => setImportOpen(true)}>Importar arquivo</Button>
            <Button type="button" size="small" variant="outlined" disabled={working} onClick={() => setSswOpen(true)}>Buscar faturas no SSW</Button>
          </Stack>
        </Stack>
      </Paper>
      {!!activeFilters.length && <Stack direction="row" gap={1} flexWrap="wrap" useFlexGap alignItems="center"><Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ mr: 0.5 }}>Seleção atual</Typography>{activeFilters.map((label, index) => <Chip key={`${index}-${label}`} label={label} size="small" variant="outlined" sx={{ bgcolor: '#f3f7fb', color: '#173453', borderColor: '#d5e2ec', fontWeight: 600 }} />)}</Stack>}
      {error && <Alert severity="error" action={<Button color="inherit" onClick={reload}>Tentar novamente</Button>}>{error}</Alert>}
      {message && <Alert severity="info" onClose={() => setMessage('')}>{message}</Alert>}
      <Snackbar open={reviewNotice} autoHideDuration={5000} onClose={() => setReviewNotice(false)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Alert severity="success" variant="filled" onClose={() => setReviewNotice(false)} sx={{ width: '100%' }}>Revisão OK</Alert>
      </Snackbar>
      {(loading || working) && <Box role="status" aria-live="polite"><LinearProgress variant={progress.total ? 'determinate' : 'indeterminate'} value={progress.total ? progress.current / progress.total * 100 : undefined} />{progress.total > 0 && <Stack direction="row" alignItems="center" justifyContent="space-between"><Typography variant="body2">{progress.current} de {progress.total} documentos processados</Typography><Button onClick={() => { cancel.current = true; }}>Interromper após o documento atual</Button></Stack>}</Box>}
      <Grid container spacing={2}>{[
        { label: 'Total cobrado', value: currency(summary?.chargedCents), detail: `${summary?.count || 0} documentos` },
        { label: 'Referência calculável', value: currency(summary?.expectedCents), detail: `Cobertura: ${summary?.calculable || 0}/${summary?.count || 0} documentos` },
        { label: 'Diferença calculável', value: currency(summary?.differenceCents), detail: 'Positiva: cobrado acima da referência' },
        { label: 'Pendências', value: String(summary?.pending || 0), detail: `${summary?.divergent || 0} documentos divergentes` },
      ].map((card, index) => <Grid item xs={12} sm={6} lg={3} key={card.label}><Paper variant="outlined" sx={{ p: 2.5, height: '100%', borderRadius: 3, borderColor: '#dbe5ed', borderTop: '3px solid', borderTopColor: index === 3 ? '#c47a19' : index === 2 && (summary?.differenceCents || 0) > 0 ? '#dc2626' : index === 1 ? '#0f766e' : '#2563eb', boxShadow: '0 3px 14px rgba(20,48,72,.035)' }}><Typography variant="body2" color="text.secondary" fontWeight={600}>{card.label}</Typography><Typography variant="h5" fontWeight={750} sx={{ my: 0.75, fontVariantNumeric: 'tabular-nums', color: '#173453' }}>{card.value}</Typography><Typography variant="caption" color="text.secondary">{card.detail}</Typography></Paper></Grid>)}</Grid>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" gap={1} sx={{ borderBottom: '1px solid #dbe5ed', pb: 0.5 }}>
        <Tabs value={tab} onChange={(_, value) => setTab(value)} aria-label="Visão da conferência" variant="scrollable"><Tab label="Documentos" /><Tab label="Resumo por fatura" /><Tab label="Gráficos" /></Tabs>
        <Stack direction="row" gap={1} flexWrap="wrap" useFlexGap><Button disabled={working || !summary?.count} onClick={() => setRulesOpen(true)}>Definir regra da seleção</Button><Button disabled={working || !summary?.count} onClick={syncSelection}>Atualizar seleção pela Santri</Button><Button disabled={working || !summary?.count} onClick={loadErpNotes}>Buscar notas no ERP</Button></Stack>
      </Stack>
      {tab === 0 && <Paper variant="outlined" sx={{ minWidth: 0, maxWidth: '100%' }}><HorizontalTableScroll label="Documentos das faturas"><Table size="small" aria-label="Documentos das faturas" sx={singleLineTableSx}><TableHead><TableRow>{['Fatura / transportadora / emissão', 'CTRC / CT-e', 'Notas', 'Destino', 'Peso SSW / loja', 'Cobrado', 'Referência', 'Diferença', 'Tipo / situação', 'Ação'].map((h, i) => <TableCell key={h} align={i >= 4 && i <= 7 ? 'right' : 'left'}>{h}</TableCell>)}</TableRow></TableHead><TableBody>
        {!data?.documents.length && <TableRow><TableCell colSpan={10}><Box sx={{ py: 5, textAlign: 'center' }}>{loading ? <CircularProgress size={24} /> : <><Typography fontWeight={600}>Nenhum documento nesta seleção</Typography><Typography variant="body2" color="text.secondary">Importe as faturas ou ajuste o período e os filtros.</Typography></>}</Box></TableCell></TableRow>}
        {data?.documents.map(d => { const e = d.evaluation!; return <TableRow key={d.id} hover>
          <TableCell sx={{ minWidth: 320 }}><Stack direction="row" alignItems="center" spacing={1.5}><Typography component="span" variant="body2" fontWeight={600}>{d.invoice}</Typography><Typography component="span" variant="body2" color="text.secondary">{CARRIER_LABELS[d.carrier]}</Typography><Typography component="span" variant="body2" color="text.secondary">{dateLabel(d.emissionDate)}</Typography></Stack></TableCell>
          <TableCell sx={{ minWidth: 240 }}>{d.ctrc} / {d.cte || '—'}</TableCell>
          <TableCell sx={{ minWidth: 260 }}>{d.notes.length ? d.notes.map(n => <Stack key={`${n.number}-${n.series}`} direction="row" spacing={0.75} alignItems="center"><Typography variant="body2" fontWeight={600}>{n.number}</Typography><Typography variant="caption" color="text.secondary">Série {n.series || '—'} · {dateLabel(n.date)} · {n.weight ?? '—'} kg · {currency(n.valueCents)}</Typography></Stack>) : d.refs.map(n => n.number).join(', ') || 'Sem nota'}</TableCell><TableCell sx={{ minWidth: 220 }}>{d.city} / {d.uf || 'UF ausente'}</TableCell>
          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{d.transportWeight ?? '—'} / {e.storeWeight ?? '—'} kg</TableCell><TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{currency(d.amountCents)}</TableCell><TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{currency(e.expectedCents)}</TableCell><TableCell align="right" sx={{ whiteSpace: 'nowrap', color: e.differenceCents && Math.abs(e.differenceCents) > 1 ? 'error.main' : 'text.primary' }}>{currency(e.differenceCents)}</TableCell>
          <TableCell sx={{ minWidth: 180 }}><Stack direction="row" alignItems="center" spacing={1}><Typography variant="body2" component="span">{e.kind}</Typography>{e.status === 'CONFORME_REFERENCIA' ? <CheckCircleIcon color="success" fontSize="small" titleAccess="Conforme" /> : e.status === 'DIVERGENTE' ? <CancelIcon color="error" fontSize="small" titleAccess="Divergente" /> : <Chip size="small" label={STATUS_LABELS[e.status]} color="warning" />}</Stack></TableCell><TableCell><Button size="small" onClick={() => setSelected(d.id)}>Conferir</Button></TableCell>
        </TableRow>; })}
      </TableBody></Table></HorizontalTableScroll><TablePagination component="div" count={summary?.count || 0} page={page} rowsPerPage={size} onPageChange={(_, p) => setPage(p)} onRowsPerPageChange={e => { setSize(Number(e.target.value)); setPage(0); }} rowsPerPageOptions={[25, 50, 100]} labelRowsPerPage="Por página" labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`} /></Paper>}
      {tab === 1 && <Paper variant="outlined" sx={{ minWidth: 0, maxWidth: '100%' }}><HorizontalTableScroll label="Resumo por fatura"><Table aria-label="Resumo por fatura" sx={singleLineTableSx}><TableHead><TableRow>{['Fatura', 'Transportadora', 'Vencimento', 'Documentos', 'Cobrado', 'Referência', 'Diferença', 'Cobertura'].map(h => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead><TableBody>{summary?.invoices.map(i => <TableRow key={`${i.carrier}|${i.invoice}`} hover><TableCell><Button onClick={() => { const next = { ...filters, invoice: i.invoice, carrier: i.carrier }; setDraft(next); apply(next); setTab(0); }}>{i.invoice}</Button></TableCell><TableCell>{CARRIER_LABELS[i.carrier as keyof typeof CARRIER_LABELS]}</TableCell><TableCell>{i.dueDates.length ? i.dueDates.map(dateLabel).join(' / ') : '—'}</TableCell><TableCell>{i.count}</TableCell><TableCell>{currency(i.chargedCents)}</TableCell><TableCell>{currency(i.expectedCents)}</TableCell><TableCell>{currency(i.differenceCents)}</TableCell><TableCell>{i.calculable}/{i.count}</TableCell></TableRow>)}</TableBody></Table></HorizontalTableScroll></Paper>}
      {tab === 2 && data && <Charts data={data.charts} />}
    </Stack>
    {importOpen && <ImportDialog open onClose={() => setImportOpen(false)} onImported={onImported} />}
    {selected && <DocumentDialog document={data?.documents.find(document => document.id === selected) || null} id={selected} onClose={() => setSelected(null)} onChanged={reload} onReviewed={() => { setSelected(null); setReviewNotice(true); reload(); }} />}
    <Dialog open={rulesOpen} onClose={() => setRulesOpen(false)} fullWidth maxWidth="sm"><DialogTitle>Definir regra dos {summary?.count || 0} documentos da seleção</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
      <Alert severity="warning">A regra será aplicada a todos os documentos filtrados, incluindo outras páginas. Cada alteração terá histórico. As exceções e notas ausentes continuarão pendentes.</Alert>
      <TextField fullWidth select label="Regra de referência" value={profile} onChange={e => setProfile(e.target.value)}><MenuItem value="">Manter comparação automática</MenuItem><MenuItem value="MAIOR">Maior entre mínimo, peso e valor</MenuItem><MenuItem value="MINIMO">Frete mínimo</MenuItem><MenuItem value="PESO">Frete peso</MenuItem><MenuItem value="VALOR">Frete valor</MenuItem></TextField>
      <TextField fullWidth select label="Perfil Expresso Goiás (se houver na seleção)" value={variant} onChange={e => setVariant(e.target.value)}><MenuItem value="">Manter pendente de perfil</MenuItem><MenuItem value="PRINCIPAL">Mínimos 48,88 / 52,77; valor sem × 1,08</MenuItem><MenuItem value="ALTERNATIVA">Mínimos 47,98 / 51,80; valor com × 1,08</MenuItem></TextField>
      <Typography variant="body2" color="text.secondary">Os perfis Expresso Goiás são combinações propostas das variantes da planilha; confirme a combinação aplicável antes de selecionar.</Typography>
      <TextField fullWidth multiline minRows={2} label="Justificativa" value={justification} onChange={e => setJustification(e.target.value)} inputProps={{ maxLength: 2000 }} />
    </Stack></DialogContent><DialogActions><Button onClick={() => setRulesOpen(false)}>Cancelar</Button><Button variant="contained" disabled={!profile || justification.trim().length < 5} onClick={applyRules}>Aplicar à seleção</Button></DialogActions></Dialog>
  </AppLayout>;
}
export default function ConferencePage() { return <ProtectedRoute allowedRoles={['ADMIN']}><ConferenceContent /></ProtectedRoute>; }
ConferencePage.usesAppLayout = true;
