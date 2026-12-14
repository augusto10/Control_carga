import { useEffect, useState } from 'react';
import FreightStatus from './FreightStatus';

import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Grid, LinearProgress, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { auditRequest, currency, dateLabel } from '@/lib/conferencia-faturas/client';
import { CARRIER_LABELS, STATUS_LABELS } from '@/lib/conferencia-faturas/types';
import { evaluateDocument } from '@/lib/conferencia-faturas/calculate';
import type { FreightDocument, NoteRef, Profile } from '@/lib/conferencia-faturas/types';
import { singleLineTableSx } from './table-styles';
import HorizontalTableScroll from './HorizontalTableScroll';
const copyRefs = (d: FreightDocument) => d.refs.map(r => ({ ...r }));
export default function DocumentDialog({ id, document: listedDocument, onClose, onChanged, onReviewed }: { id: string | null; document?: FreightDocument | null; onClose: () => void; onChanged: () => void; onReviewed: () => void }) {
  const [doc, setDoc] = useState<FreightDocument | null>(null), [history, setHistory] = useState<any[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState(''), [variant, setVariant] = useState(''), [uf, setUf] = useState(''), [city, setCity] = useState(''), [manualExpected, setManualExpected] = useState(''), [refs, setRefs] = useState<NoteRef[]>([]), [justification, setJustification] = useState('');
  useEffect(() => {
    setDoc(null); setError(''); setJustification(''); if (!id) return;
    const controller = new AbortController(); setBusy(true);
    const detail = auditRequest(`?id=${encodeURIComponent(id)}`, undefined, controller.signal);
    const document = listedDocument?.id === id ? Promise.resolve({ document: listedDocument, history: [] }) : detail;
    document.then(data => {
      if (!data.document) throw new Error('Documento não encontrado.');
      const d = data.document as FreightDocument; setDoc(d); setHistory(data.history || []); setProfile(d.profile || ''); setVariant(d.variant || ''); setUf(d.uf); setCity(d.city); setManualExpected(d.manualExpectedCents == null ? '' : (d.manualExpectedCents / 100).toFixed(2).replace('.', ',')); setRefs(copyRefs(d));
      if (listedDocument?.id === id) void detail.then(latest => { if (!controller.signal.aborted && latest.document) setHistory(latest.history || []); }).catch(() => undefined);
    }).catch(e => { if (e.name !== 'AbortError') setError(e.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [id, listedDocument]);
  async function refresh() { const data = await auditRequest(`?id=${encodeURIComponent(id!)}`); setDoc(data.document); setHistory(data.history); setRefs(copyRefs(data.document)); setUf(data.document.uf); setCity(data.document.city); setManualExpected(data.document.manualExpectedCents == null ? '' : (data.document.manualExpectedCents / 100).toFixed(2).replace('.', ',')); onChanged(); }
  async function save() {
    if (!doc) return; setBusy(true); setError('');
    try {
      const newRefs = JSON.stringify(refs) !== JSON.stringify(doc.refs) ? refs : undefined;
      const manualExpectedCents = manualExpected.trim() ? (/^\d+(?:[,.]\d{1,2})?$/.test(manualExpected.trim()) ? Math.round(Number(manualExpected.trim().replace(',', '.')) * 100) : NaN) : null;
      if (Number.isNaN(manualExpectedCents)) throw new Error('Informe o valor de referência em reais com até duas casas decimais.');
      if (newRefs?.some(r => !/^\d{1,12}$/.test(r.number) || (r.series !== null && !/^\d{1,3}$/.test(r.series)) || (r.issuer !== null && !/^\d{14}$/.test(r.issuer)) || (r.key !== null && !/^\d{44}$/.test(r.key)))) throw new Error('Confira as notas: número de até 12 dígitos, série de até 3, CNPJ com 14 e chave com 44 dígitos.');
      await auditRequest('/revisar', { id: doc.id, version: doc.version, profile: profile || null, variant: variant || null,
        ...(uf.trim() ? { uf: uf.trim() } : {}), ...(city.trim() ? { city: city.trim() } : {}), justification, manualExpectedCents, ...(newRefs ? { refs: newRefs } : {}) });
      onReviewed();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function sync() { if (!doc) return; setBusy(true); setError(''); try { await auditRequest('/sincronizar', { ids: [doc.id] }); await refresh(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
  const previewAmount = manualExpected.trim() && /^\d+(?:[,.]\d{1,2})?$/.test(manualExpected.trim()) ? Math.round(Number(manualExpected.replace(',', '.')) * 100) : null;
  const e = doc ? evaluateDocument({ ...doc, uf, city, profile: (profile || null) as Profile | null, variant: (variant || null) as FreightDocument['variant'], manualExpectedCents: previewAmount, manualExpectedJustification: justification }) : undefined;
  const tariffOptions = doc?.carrier === 'EXPRESSO_GOIAS' ? (['PRINCIPAL', 'ALTERNATIVA'] as const).map(v => ({ variant: v, evaluation: evaluateDocument({ ...doc, profile: (profile || null) as Profile | null, variant: v, uf, city }) })) : [];
  function editRef(index: number, field: 'number' | 'series' | 'issuer' | 'key', value: string) {
    const digits = value.replace(/\D/g, '');
    setRefs(previous => previous.map((ref, i) => i === index ? { ...ref, [field]: field === 'number' ? digits : digits || null } : ref));
  }
  return <Dialog open={!!id} onClose={busy ? undefined : onClose} maxWidth="lg" fullWidth PaperProps={{ sx: { borderRadius: 3, maxHeight: 'min(92vh, 960px)' } }} aria-labelledby="freight-review-title">
    <DialogTitle id="freight-review-title" sx={{ px: { xs: 2, md: 3 }, pt: 2.5, pb: 1, fontWeight: 750, color: '#173453' }}>{doc ? `Fatura ${doc.invoice} / CTRC ${doc.ctrc}` : 'Detalhes da conferência'}</DialogTitle>
    <DialogContent sx={{ px: { xs: 2, md: 3 }, pb: 3 }}><Stack spacing={2.5} sx={{ pt: 1, '& button:focus-visible, & input:focus-visible, & [role="region"]:focus-visible': { outline: '3px solid #2563eb', outlineOffset: 2 } }}>
      {busy && <LinearProgress aria-label="Carregando documento" />}{error && <Alert severity="error">{error}</Alert>}
      {doc && e && <>
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center"><Chip label={CARRIER_LABELS[doc.carrier]} /><FreightStatus status={e.status} differenceCents={e.differenceCents} /></Stack>
        {doc.noteJob && doc.noteJob.status !== 'done' && <Alert severity={doc.noteJob.status === 'blocked' ? 'warning' : 'info'}>{doc.noteJob.status === 'blocked' ? doc.noteJob.message : 'Busca automatica das notas em processamento. Pode fechar esta tela; o resultado sera salvo no banco.'}</Alert>}
        <Stack direction="row" gap={1.5} flexWrap="wrap" sx={{ color: 'text.secondary', fontSize: 13 }}><span>Destino: {doc.city}/{doc.uf || 'UF ausente'}</span><span>Emissão: {dateLabel(doc.emissionDate)}</span><span>Vencimento: {dateLabel(doc.dueDate)}</span><span>CT-e: {doc.cte || 'não informado'}</span></Stack>
        <Grid container spacing={1.5}>{[['Cobrado', currency(doc.amountCents)], ['Referência', currency(e.expectedCents)], ['Diferença', currency(e.differenceCents)], ['Peso SSW / loja', `${doc.transportWeight ?? '—'} / ${e.storeWeight ?? '—'} kg`]].map(([label, value], index) => <Grid item xs={6} md={3} key={label}><Box sx={{ p: { xs: 1.5, sm: 2 }, height: '100%', bgcolor: index === 2 && e.status === 'DIVERGENTE' ? '#fff4f2' : '#f4f7fa', border: '1px solid', borderColor: index === 2 && e.status === 'DIVERGENTE' ? '#f3d3ce' : '#e2eaf0', borderRadius: 2 }}><Typography variant="caption" color="text.secondary" fontWeight={600}>{label}</Typography><Typography variant="h6" fontWeight={750} sx={{ mt: 0.5, color: index === 2 && e.status === 'DIVERGENTE' ? 'error.main' : '#173453', fontVariantNumeric: 'tabular-nums' }}>{value}</Typography></Box></Grid>)}</Grid>
        {e.reasons.map((reason, i) => <Alert key={i} severity={e.status === 'DIVERGENTE' ? 'warning' : 'info'}>{reason}</Alert>)}
        {doc.issues.map((reason, i) => <Typography key={i} variant="body2" color="warning.main">{reason}</Typography>)}
        <Divider />
        <Typography component="h2" variant="subtitle1" fontWeight={700} color="#173453">Memória de cálculo</Typography>
        <Typography variant="body2">Mínimos: {e.candidates.minimum.map(currency).join(' / ') || 'sem referência'} • Frete peso: {currency(e.candidates.weight)} • Frete valor: {e.candidates.value.map(currency).join(' / ') || 'sem referência'} • Peso faturável: {doc.transportWeight ?? '—'} kg • Peso real: {doc.realWeight ?? '—'} kg</Typography>
        <Typography variant="body2">Frete peso usando o peso das notas: {currency(e.candidates.storeWeight)}. Valor das mercadorias nas notas: {currency(e.merchandiseCents)}.</Typography>
        <Typography variant="body2">Mercadoria informada no SSW: {currency(doc.transportMerchandiseCents)}. Tipo importado: {doc.historicalKind || 'não informado'}.</Typography>
        {e.formula && <Typography variant="body2">{e.formula}</Typography>}
        {!!Object.keys(doc.extras).length && <Alert severity="warning">Adicionais informados: {Object.entries(doc.extras).map(([name, value]) => `${name}: ${currency(value)}`).join('; ')}.</Alert>}
        <Divider />
        <Typography component="h2" variant="subtitle1" fontWeight={700} color="#173453">Notas do CT-e</Typography>
        <HorizontalTableScroll label="Notas do CT-e"><Table size="small" sx={singleLineTableSx}><TableHead><TableRow>{['NF / série', 'Emissão', 'Peso', 'Valor', 'Chave NF-e', 'Emitente', 'Origem'].map(s => <TableCell key={s}>{s}</TableCell>)}</TableRow></TableHead><TableBody>{(doc.refs.length ? doc.refs.map(ref => ({ ref, note: doc.notes.find(n => n.number.replace(/^0+(?=\d)/, '') === ref.number.replace(/^0+(?=\d)/, '') && (!ref.series || n.series === ref.series) && (!ref.issuer || n.issuer === ref.issuer)) })) : doc.notes.map(note => ({ ref: note, note }))).map(({ ref, note }, i) => <TableRow key={`${ref.number}-${ref.series || ''}-${i}`}><TableCell>{ref.number} / {note?.series || ref.series || '—'}</TableCell><TableCell>{dateLabel(note?.date || ref.date)}</TableCell><TableCell>{note?.weight ?? '—'} kg</TableCell><TableCell>{currency(note?.valueCents)}</TableCell><TableCell>{ref.key || note?.key || '—'}</TableCell><TableCell>{ref.issuer || note?.issuer || '—'}</TableCell><TableCell>{note?.source || 'Não localizada no ERP'}</TableCell></TableRow>)}</TableBody></Table></HorizontalTableScroll>
        {!doc.refs.length && !doc.notes.length && <Typography variant="body2" color="text.secondary">O documento não possui notas fiscais vinculadas.</Typography>}
        <Divider />
        <Typography component="h2" variant="subtitle1" fontWeight={700} color="#173453">Revisar referência e vínculo</Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={5}><TextField fullWidth select label="Regra de referência" value={profile} onChange={event => setProfile(event.target.value)}><MenuItem value="">Automático pela comparação</MenuItem><MenuItem value="MAIOR">Maior entre mínimo, peso e valor</MenuItem><MenuItem value="MINIMO">Frete mínimo</MenuItem><MenuItem value="PESO">Frete peso</MenuItem><MenuItem value="VALOR">Frete valor</MenuItem></TextField></Grid>
          {doc.carrier === 'EXPRESSO_GOIAS' && <Grid item xs={12} sm={7}><TextField select fullWidth label="Referência Expresso Goiás" value={variant} onChange={event => setVariant(event.target.value)}><MenuItem value="">Automático: menor tarifa</MenuItem>{tariffOptions.map(option => <MenuItem key={option.variant} value={option.variant}>{option.variant === 'PRINCIPAL' ? 'Principal' : 'Alternativa'}: {currency(option.evaluation.expectedCents)}{option.evaluation.expectedCents === null ? ' (complete os dados)' : ''}</MenuItem>)}</TextField></Grid>}
          <Grid item xs={12} sm={10}><TextField fullWidth label="Cidade de destino" value={city} onChange={event => setCity(event.target.value)} inputProps={{ maxLength: 150 }} /></Grid>
          <Grid item xs={12} sm={2}><TextField fullWidth label="UF" value={uf} error={!uf} helperText={!uf ? 'Informe a UF para comparar' : undefined} onChange={event => setUf(event.target.value.toUpperCase())} inputProps={{ maxLength: 2 }} /></Grid>
        </Grid>
        {doc.carrier === 'EXPRESSO_GOIAS' && <Alert severity="info">Sem escolha manual, será usada a menor tarifa calculada entre as duas referências completas. A regra de frete escolhida será aplicada às duas opções.</Alert>}
        <TextField fullWidth label="Referência ajustada (R$)" value={manualExpected} onChange={event => setManualExpected(event.target.value)} helperText="Opcional. Informe o valor acordado ap?s verificar a diverg?ncia. A tarifa calculada e a justificativa continuam no histórico. Apague para voltar ao cálculo automático." inputProps={{ inputMode: 'decimal' }} />
        <Typography variant="subtitle2">Corrigir notas vinculadas</Typography>
        <Typography variant="body2" color="text.secondary">Informe a série e o CNPJ do emitente ou a chave NF-e. Após salvar uma alteração de vínculo, consulte o Santri para buscar peso e valor.</Typography>
        {refs.map((ref, index) => <Grid container spacing={1.5} key={index} sx={{ p: 2, border: '1px solid #dfe7ee', borderRadius: 2, m: 0, width: '100%', bgcolor: '#fafcfe' }}>
          <Grid item xs={12} sm={3}><TextField fullWidth label={`Número da NF ${index + 1}`} value={ref.number} onChange={event => editRef(index, 'number', event.target.value)} inputProps={{ maxLength: 12 }} /></Grid>
          <Grid item xs={4} sm={2}><TextField fullWidth label="Série" value={ref.series || ''} onChange={event => editRef(index, 'series', event.target.value)} inputProps={{ maxLength: 3 }} /></Grid>
          <Grid item xs={8} sm={5}><TextField fullWidth label="CNPJ do emitente" value={ref.issuer || ''} onChange={event => editRef(index, 'issuer', event.target.value)} inputProps={{ maxLength: 18 }} /></Grid>
          <Grid item xs={12} sm={2}><Button color="error" onClick={() => setRefs(previous => previous.filter((_, i) => i !== index))} disabled={refs.length <= 1}>Remover NF</Button></Grid>
          <Grid item xs={12}><TextField fullWidth label="Chave NF-e (44 dígitos)" value={ref.key || ''} onChange={event => editRef(index, 'key', event.target.value)} inputProps={{ maxLength: 44 }} /></Grid>
        </Grid>)}
        <Button onClick={() => setRefs(previous => [...previous, { number: '', series: null, issuer: null, key: null }])} disabled={refs.length >= 100}>Adicionar nota</Button>
        <TextField multiline minRows={2} fullWidth label="Justificativa da revisão" value={justification} onChange={event => setJustification(event.target.value)} helperText="Explique a alteração (mínimo de 5 caracteres). Todas as revisões ficam no histórico." inputProps={{ maxLength: 2000 }} />
        <Accordion><AccordionSummary>Dados históricos da planilha</AccordionSummary><AccordionDetails><Typography variant="body2">Tipo: {doc.historicalKind || 'não informado'} • Validação manual: {doc.historicalValidation || 'não informada'}</Typography>{Object.entries(doc.historicalFormulas).map(([label, formula]) => <Typography key={label} variant="body2" sx={{ overflowWrap: 'anywhere', mt: 1 }}>{label}: {formula}</Typography>)}<Typography variant="caption">Fonte: {doc.source.filename}, aba {doc.source.sheet}, linha {doc.source.row}</Typography></AccordionDetails></Accordion>
        <Accordion><AccordionSummary>Histórico de revisões ({history.length})</AccordionSummary><AccordionDetails><Stack spacing={1}>{history.map(item => <Accordion key={item.id} disableGutters><AccordionSummary><Typography variant="body2">{new Date(item.createdAt).toLocaleString('pt-BR')} • {item.action}: {item.justification}</Typography></AccordionSummary><AccordionDetails><Typography variant="caption">Responsável: {item.actorId}</Typography><Box component="pre" sx={{ overflow: 'auto', maxHeight: 280, fontSize: 12, whiteSpace: 'pre-wrap' }}>{JSON.stringify({ antes: item.before, depois: item.after }, null, 2)}</Box></AccordionDetails></Accordion>)}</Stack></AccordionDetails></Accordion>
      </>}
    </Stack></DialogContent>
    <DialogActions sx={{ px: { xs: 2, md: 3 }, py: 1.5, borderTop: '1px solid #e2eaf0', gap: 1, flexWrap: 'wrap' }}><Button onClick={onClose} disabled={busy}>Fechar</Button><Button onClick={sync} disabled={busy || !doc}>Consultar Santri</Button><Button variant="contained" onClick={save} disabled={busy || !doc || justification.trim().length < 5}>Salvar revisão</Button></DialogActions>
  </Dialog>;
}
