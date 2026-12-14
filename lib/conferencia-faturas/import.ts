import { resolveDestinationUf } from './destination';
import * as XLSX from 'xlsx';
import { createHash } from 'crypto';
import { normalize } from './report';
import { evaluateDocument } from './calculate';
import type { Carrier, FreightDocument, ImportPreview, NoteRef, NoteSnapshot } from './types';

function text(v: unknown): string { return v === null || v === undefined ? '' : String(v).trim(); }
function number(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const raw = String(v).replace(/R\$|\s/g, '');
  const n = typeof v === 'number' ? v : Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function cents(v: unknown): number | null { const n = number(v); return n === null ? null : Math.round((n + Number.EPSILON) * 100); }
function date(v: unknown): string | null {
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
  const s = text(v), match = s.match(/^(\d{2})\/(\d{2})\/(\d{4}|\d{2})(?!\d)/); if (match) return `${match[3].length === 2 ? '20' + match[3] : match[3]}-${match[2]}-${match[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}
function validKey(v: unknown): string | null { return typeof v === 'string' && /^\d{44}$/.test(v.trim()) ? v.trim() : null; }
function detectCarrier(sheet: string): Carrier | undefined { const name = normalize(sheet); return name.startsWith('ACC') ? 'ACCERT' : name.startsWith('EGO') ? 'EXPRESSO_GOIAS' : name.startsWith('DTF') ? 'DETAFRA' : name.startsWith('ZAN') ? 'ZANUELLO' : undefined; }
function detectSswWebCarrier(filename: string): Carrier | undefined {
  const code = normalize(filename).match(/SSW0183(ACC|EGO|ZNU|DTF)/)?.[1];
  return code === 'ACC' ? 'ACCERT' : code === 'EGO' ? 'EXPRESSO_GOIAS' : code === 'ZNU' ? 'ZANUELLO' : code === 'DTF' ? 'DETAFRA' : undefined;
}

export function parseWorkbook(buffer: Buffer, filename: string, carrier?: Carrier, invoiceOverride?: string): ImportPreview {
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) throw new Error('Selecione um arquivo de até 8 MB.');
  const isSswWeb = filename.toLowerCase().endsWith('.sswweb');
  const sswWebCarrier = isSswWeb ? detectSswWebCarrier(filename) : undefined;
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    cellFormula: true,
    cellHTML: false,
    sheetRows: 20002,
    raw: filename.toLowerCase().endsWith('.csv') || isSswWeb,
    ...(isSswWeb ? { FS: ';', codepage: 1252 } : {}),
  });
  const result: ImportPreview = { documents: [], warnings: [], filename, hash: createHash('sha256').update(buffer).update(`|${carrier || ''}|${invoiceOverride || ''}`).digest('hex') };
  const rows = new Map<string, unknown[][]>();
  let sswWebInvoice = '';
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name], range = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref'] || 'A1');
    if (range.e.r > 20000 || range.e.c > 199 || (range.e.r + 1) * (range.e.c + 1) > 500000) throw new Error('A planilha excede o limite de 20.000 linhas ou 200 colunas por aba.');
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true }) as unknown[][];
    if (isSswWeb) {
      const headerIndex = data.findIndex(row => {
        const headers = row.map(normalize);
        return headers.includes('CTRC') && headers.includes('FRETE');
      });
      if (headerIndex < 0) throw new Error('Arquivo SSWWEB incompatível: não encontrei as colunas CTRC e FRETE.');
      const metadata = data.slice(0, headerIndex).find(row => normalize(row[0]).replace(/:$/, '') === 'FATURA');
      if (metadata && metadata[1] !== null && metadata[1] !== undefined) sswWebInvoice = text(metadata[1]);
      rows.set(name, data.slice(headerIndex));
    } else {
      rows.set(name, data);
    }
  }
  const notesByNumber = new Map<string, NoteSnapshot[]>(), locations = new Map<string, string>(), dueDates = new Map<string, string | null>(), issuers = new Map<string, string>();
  // O arquivo detalhado pode identificar o mesmo remetente das abas resumidas.
  for (const data of Array.from(rows.values())) {
    const header = (data[0] || []).map(normalize), company = header.indexOf('CLIENTE REMETENTE'), cnpj = header.indexOf('CNPJ REMETENTE');
    if (company < 0 || cnpj < 0) continue;
    for (const row of data.slice(1)) {
      const digits = text(row[cnpj]).replace(/\D/g, '');
      if (row[company] && digits.length >= 11 && digits.length <= 14) issuers.set(normalize(row[company]), digits.padStart(14, '0'));
    }
  }
  for (const [name, data] of Array.from(rows)) {
    const normalized = normalize(name), headers = (data[0] || []).map(normalize);
    if (normalized === 'BASE DE NOTAS') {
      const col = (h: string) => headers.indexOf(normalize(h));
      for (const row of data.slice(1)) {
        const num = text(row[col('Nr.nota')]); if (!/^\d+$/.test(num)) continue;
        const rawKey = row[col('Chave NFE')], key = validKey(rawKey);
        const note: NoteSnapshot = { number: num, series: text(row[col('Série')]) || null, issuer: key?.slice(6, 20) || null, key,
          date: date(row[col('Dt. emissão')]), weight: number(row[col('Total peso')]), valueCents: cents(row[col('Valor total')]), source: 'planilha' };
        notesByNumber.set(num, [...(notesByNumber.get(num) || []), note]);
      }
      if (data.some(row => typeof row[col('Chave NFE')] === 'number')) result.warnings.push('Há chaves NF-e numéricas na base: precisão perdida. Elas não serão reconstruídas; confira as notas na Santri.');
    } else if (normalized === 'BASE DE LOCALIDADES') {
      for (const row of data.slice(1)) if (row[0] && row[1]) locations.set(normalize(row[0]), normalize(row[1]));
    } else if (normalized === 'RESUMO') {
      for (const row of data.slice(1)) {
        if (detectCarrier(text(row[0]))) dueDates.set(text(row[0]), date(row[2]));
        if (/credito/i.test(normalize(row[0]).toLowerCase())) result.warnings.push(`${text(row[0])} — observação histórica; saldo atual não confirmado.`);
      }
    }
  }
  const ids = new Set<string>();
  for (const [name, data] of Array.from(rows)) {
    const headers = (data[0] || []).map(normalize), detailed = headers.includes('NUMERO CTRC'), compact = headers.includes('CTRC') && headers.includes('FRETE');
    if (!detailed && !compact) {
      if (data.length && !['RESUMO', 'BASE DE NOTAS', 'BASE DE LOCALIDADES'].includes(normalize(name))) throw new Error(`Aba ${name} incompatível. Use um dos formatos SSW conhecidos.`);
      continue;
    }
    const required = detailed ? ['NUMERO CTRC', 'NOTA FISCAL', 'PESO CALC', 'VAL RECEBER', 'DATA EMISSAO', 'CIDADE DESTINATARIO', 'UF DESTINATARIO'] : ['CTRC', 'NF', 'PESO', 'FRETE', 'EMISSAO', 'CIDADE'];
    const missing = required.filter(label => !headers.includes(label));
    if (missing.length) throw new Error(`Aba ${name}: colunas obrigatórias ausentes: ${missing.join(', ')}.`);
    const col = (...names: string[]) => names.map(n => headers.indexOf(normalize(n))).find(i => i >= 0) ?? -1;
    const get = (row: unknown[], ...names: string[]) => row[col(...names)];
    const detected = detectCarrier(name), fileDetected = detected || sswWebCarrier, selected = fileDetected || carrier;
    if (!selected) throw new Error(`Selecione a transportadora para a aba ${name}.`);
    if (carrier && fileDetected && fileDetected !== carrier) throw new Error('O arquivo contém transportadoras diferentes da seleção. Use “Identificar pelo arquivo”.');
    for (let index = 1; index < data.length; index++) {
      const row = data[index], ctrc = text(get(row, detailed ? 'NUMERO CTRC' : 'CTRC'));
      if (!/^[A-Z]{3}\d[\d-]*$/i.test(ctrc)) continue;
      const invoice = detected ? name : invoiceOverride || sswWebInvoice || text(get(row, 'NUMERO DA FATURA', 'FATURA'));
      if (!invoice) throw new Error(`Informe a fatura para importar a aba ${name}.`);
      const amount = cents(get(row, detailed ? 'VAL RECEBER' : 'FRETE'));
      if (amount === null || amount > 2000000000) throw new Error(`Frete inválido em ${name}, linha ${index + 1}.`);
      const id = `${selected}|${invoice}|${ctrc}`, issues: string[] = [];
      if (ids.has(id)) throw new Error(`Documento duplicado no arquivo: ${ctrc}.`); ids.add(id);
      const rawNumbers = [get(row, detailed ? 'NOTA FISCAL' : 'NF'), get(row, 'DEMAIS NOTAS FISCAIS', 'NF Multipla')].filter(v => v !== null && v !== undefined).flatMap(v => text(v).split(/[;,\s/]+/)).filter(v => /^\d+$/.test(v));
      const refs: NoteRef[] = [], notes: NoteSnapshot[] = [];
      for (const num of Array.from(new Set(rawNumbers))) {
        const series = text(get(row, 'SERIE DA NOTA FISCAL')) || null;
        const rawIssuer = text(get(row, 'CNPJ REMETENTE')).replace(/\D/g, '');
        const sourceIssuer = rawIssuer ? rawIssuer.padStart(14, '0') : issuers.get(normalize(get(row, 'REMETENTE'))) || null;
        const candidates = (notesByNumber.get(num) || []).filter(n => !series || n.series === series);
        const matches = candidates.filter(n => !sourceIssuer || !n.issuer || n.issuer === sourceIssuer);
        const snapshot = matches.length === 1 ? matches[0] : null;
        const issuer = sourceIssuer || snapshot?.issuer || null;
        refs.push({ number: num, series: series || snapshot?.series || null, issuer, key: snapshot?.key || null, date: snapshot?.date || date(get(row, detailed ? 'DATA EMISSAO' : 'EMISSAO')) });
        if (snapshot) notes.push({ ...snapshot, issuer: snapshot.issuer || issuer });
        if (matches.length > 1 || (candidates.length > 0 && !matches.length)) issues.push(`Vínculo ambíguo para NF ${num}; confira série e emitente na base.`);
      }
      const city = text(get(row, detailed ? 'CIDADE DESTINATARIO' : 'CIDADE'));
      const uf = resolveDestinationUf(city, normalize(get(row, detailed ? 'UF DESTINATARIO' : 'UF')) || locations.get(normalize(city)) || '');
      if (!uf) issues.push('UF ausente: informe o destino na revisão.');
      const extras: Record<string, number> = {};
      for (const label of ['GRIS', 'TDE', 'TDC', 'PEDAGIO', 'OUTROS', 'TAS', 'TRT', 'TAR', 'COLETA', 'ENTREGA', 'FRETE ENTREGA', 'ADIC FRETE', 'AGENDAMENTO', 'DESPACHO', 'CAPATAZIA', 'SEPARACAO', 'TDA', 'CAT', 'ITR', 'POS', 'RDC', 'SEGURO FLUVIAL', 'REDESP FLUVIAL', 'SUFRAMA', 'DEV CANH NF', 'REEMBOLSO', 'VEICULO DEDICADO', 'PALETIZACAO', 'IMPOSTOS REPAS']) {
        const value = cents(get(row, label)); if (value !== null && value !== 0) extras[label] = value;
      }
      const historicalFormulas: Record<string, string> = {};
      for (const label of ['Calculo Tabela', 'Frete Calculo', 'Frete Valor']) {
        const c = col(label); if (c < 0) continue;
        const cell = workbook.Sheets[name][XLSX.utils.encode_cell({ r: index, c })]; if (cell?.f) historicalFormulas[label] = cell.f;
      }
      const d: FreightDocument = { id, carrier: selected, invoice, ctrc, cte: text(get(row, detailed ? 'NUMERO CT-E' : 'CT-E')),
        emissionDate: date(get(row, detailed ? 'DATA EMISSAO' : 'EMISSAO')), dueDate: dueDates.get(invoice) || null, city, uf, amountCents: amount,
        transportWeight: number(get(row, detailed ? 'PESO CALC' : 'PESO')), realWeight: number(get(row, 'PESO REAL')), refs, notes,
        transportMerchandiseCents: detailed ? cents(get(row, 'VAL MERCADORIA')) : null,
        historicalKind: text(get(row, 'TIPO CALCULO')) || null, historicalValidation: text(get(row, 'Validação')) || null,
        historicalFormulas, extras, source: { filename, sheet: name, row: index + 1 }, issues, profile: null, variant: null };
      d.evaluation = evaluateDocument(d); result.documents.push(d);
      if (result.documents.length > 5000) throw new Error('Importe até 5.000 documentos por arquivo.');
    }
  }
  if (!result.documents.length) throw new Error('Nenhum documento encontrado. Use o formato resumido (CTRC, NF, PESO, FRETE) ou detalhado SSW (NUMERO CTRC, NOTA FISCAL, PESO CALC, VAL RECEBER).');
  return result;
}

export function combineImportPreviews(previews: ImportPreview[]): ImportPreview {
  if (previews.length < 2) throw new Error('Selecione pelo menos dois arquivos para importar em lote.');
  const documentCount = previews.reduce((total, preview) => total + preview.documents.length, 0);
  if (documentCount > 5000) throw new Error('O lote ultrapassa o limite de 5.000 documentos.');
  const documents = previews.flatMap(preview => preview.documents), keys = new Set<string>();
  for (const document of documents) {
    const key = `${document.carrier}|${document.ctrc}`;
    if (keys.has(key)) throw new Error(`O CTRC ${document.ctrc} aparece em mais de um arquivo selecionado.`);
    keys.add(key);
  }
  const filenames = previews.map(preview => preview.filename);
  return {
    documents,
    warnings: previews.flatMap(preview => preview.warnings.map(warning => `${preview.filename}: ${warning}`)),
    filename: `Lote (${previews.length} arquivos): ${filenames.join(', ')}`.slice(0, 200),
    hash: createHash('sha256').update(previews.map(preview => preview.hash).sort().join('|')).digest('hex'),
  };
}
