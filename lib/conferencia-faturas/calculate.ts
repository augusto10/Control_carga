import type { Evaluation, FreightDocument } from './types';
import { matchesNote } from './identity';

// Decimal racional: multiplicações e arredondamento financeiro sem ponto flutuante.
function productCents(...factors: number[]): number {
  let numerator = BigInt(1), denominator = BigInt(1);
  for (const factor of factors) {
    const decimal = factor.toString().includes('e') ? factor.toFixed(15) : factor.toString();
    const [whole, fraction = ''] = decimal.split('.');
    numerator *= BigInt((whole || '0') + fraction);
    denominator *= BigInt('1' + '0'.repeat(fraction.length));
  }
  return Number((numerator * BigInt(100) * BigInt(2) + denominator) / (denominator * BigInt(2)));
}
export function evaluateDocument(d: FreightDocument): Evaluation {
  if (d.manualExpectedCents !== null && d.manualExpectedCents !== undefined) {
    const calculated = evaluateDocument({ ...d, manualExpectedCents: null });
    if (calculated.expectedCents === null) return calculated;
    const originalExpectedCents = calculated.expectedCents;
    calculated.expectedCents = d.manualExpectedCents;
    calculated.differenceCents = d.amountCents - d.manualExpectedCents;
    const merchandiseMismatch = d.transportMerchandiseCents != null && calculated.merchandiseCents != null && Math.abs(d.transportMerchandiseCents - calculated.merchandiseCents) > 1;
    calculated.status = Math.abs(calculated.differenceCents) > 1 || (calculated.weightDifference !== null && Math.abs(calculated.weightDifference) > 0.01) || merchandiseMismatch ? 'DIVERGENTE' : 'CONFORME_REFERENCIA';
    calculated.reasons = [`Referência ajustada manualmente. Justificativa: ${d.manualExpectedJustification || 'não informada'}`, ...(merchandiseMismatch ? ['O valor da mercadoria informado pelo SSW difere da soma das notas da loja.'] : [])];
    calculated.formula = `Tarifa calculada: R$ ${(originalExpectedCents / 100).toFixed(2)}; referência revisada: R$ ${(d.manualExpectedCents / 100).toFixed(2)}.`;
    return calculated;
  }
  if (d.carrier === 'EXPRESSO_GOIAS' && !d.variant) {
    const principal = evaluateDocument({ ...d, variant: 'PRINCIPAL' });
    const alternative = evaluateDocument({ ...d, variant: 'ALTERNATIVA' });
    const selected = alternative.expectedCents !== null && (principal.expectedCents === null || alternative.expectedCents < principal.expectedCents) ? alternative : principal;
    if (selected.expectedCents !== null) selected.reasons.push('Aplicada automaticamente a menor tarifa de referência. Você pode escolher outra referência na revisão.');
    return selected;
  }
  const notes = d.notes;
  const complete = notes.length === d.refs.length && notes.length > 0 && d.refs.every(ref => notes.filter(n =>
    n.source === 'santri' && !ref.key && !ref.series && !ref.issuer
      ? ref.number.replace(/^0+(?=\d)/, '') === n.number.replace(/^0+(?=\d)/, '')
      : matchesNote(ref, n)
  ).length === 1);
  const hasWeights = complete && notes.every(n => n.weight !== null);
  const hasValues = complete && notes.every(n => n.valueCents !== null);
  const storeWeight = hasWeights ? Number(notes.reduce((s, n) => s + n.weight!, 0).toFixed(6)) : null;
  const merchandiseCents = hasValues ? notes.reduce((s, n) => s + n.valueCents!, 0) : null;
  const result: Evaluation = {
    status: 'PENDENTE_REGRA', kind: 'Não classificado', expectedCents: null, differenceCents: null,
    storeWeight, weightDifference: storeWeight !== null && d.transportWeight !== null ? Number((d.transportWeight - storeWeight).toFixed(6)) : null,
    merchandiseCents, candidates: { minimum: [], weight: null, value: [], storeWeight: null }, reasons: [], formula: null,
    reference: 'Planilha Q1 Abril — referência operacional, sem vigência contratual comprovada',
  };
  let rate = 0, factor = 1, valueRates: number[][] = [];
  if (['DF', 'GO'].includes(d.uf)) {
    if (d.carrier === 'ACCERT') {
      result.candidates.minimum = [d.uf === 'DF' ? 4865 : 5515];
      rate = d.uf === 'DF' ? 0.336864 : 0.443235; factor = 1.06;
      valueRates = [[d.uf === 'DF' ? 0.02 : 0.021, 1.06, d.uf === 'DF' ? 1.0527 : 1.1365]];
    } else if (d.carrier === 'DETAFRA') {
      result.candidates.minimum = [d.uf === 'DF' ? 4200 : 4300]; rate = 0.35; valueRates = [[0.02]];
    } else if (d.carrier === 'EXPRESSO_GOIAS') {
      result.candidates.minimum = d.uf === 'DF' ? [4888, 4798] : [5277, 5180];
      rate = d.uf === 'DF' ? 0.42108 : 0.454545454545455; factor = 1.08;
      valueRates = [[0.02, d.uf === 'DF' ? 1.0527 : 1.1365], [0.02, d.uf === 'DF' ? 1.0527 : 1.1365, 1.08]];
    }
  }
  if (rate && d.transportWeight !== null) result.candidates.weight = productCents(d.transportWeight, rate, factor);
  if (rate && storeWeight !== null) result.candidates.storeWeight = productCents(storeWeight, rate, factor);
  if (merchandiseCents !== null) result.candidates.value = valueRates.map(f => productCents(merchandiseCents / 100, ...f));
  if (d.consultation?.status === 'error') { result.status = 'PENDENTE_CONSULTA'; result.reasons.push('A consulta Santri falhou; os dados anteriores foram preservados.'); return result; }
  if (d.issues.some(s => s.startsWith('Vínculo ambíguo'))) { result.status = 'VINCULO_AMBIGUO'; result.reasons.push(...d.issues); return result; }
  if (d.consultation?.status === 'not_found' && !notes.some(note => note.source === 'santri')) { result.status = 'NOTA_NAO_ENCONTRADA'; result.reasons.push('A consulta Santri não localizou todas as notas; o snapshot anterior foi mantido somente para consulta.'); return result; }
  if (!complete) {
    result.status = 'PENDENTE_CONSULTA';
    result.reasons.push('Há notas sem correspondência segura. Revise número, série e emitente antes de concluir.'); return result;
  }
  if (!rate) { result.reasons.push('Não há tarifa de referência para esta transportadora/UF.'); return result; }
  if (/FOB|TDE|DEVOL|CORTESIA|PED.GIO/i.test(d.historicalKind || '') || Object.values(d.extras).some(v => v !== 0)) {
    result.reasons.push('O documento contém exceção ou adicional sem regra independente na planilha.'); return result;
  }
  const index = d.variant === 'ALTERNATIVA' ? 1 : 0;
  const minimum = result.candidates.minimum[index] ?? result.candidates.minimum[0];
  const value = result.candidates.value[index] ?? result.candidates.value[0];
  const weight = result.candidates.weight;
  const choices = { MINIMO: minimum, PESO: weight, VALOR: value, MAIOR: weight !== null && value !== undefined ? Math.max(minimum, weight, value) : null };
  const recommended: 'MAIOR' | 'PESO' | 'VALOR' | 'MINIMO' | null = weight !== null && value !== undefined
    ? Math.max(minimum, weight, value) === minimum ? 'MINIMO' : Math.max(minimum, weight, value) === weight ? 'PESO' : 'VALOR'
    : weight !== null ? (weight >= minimum ? 'PESO' : 'MINIMO') : hasValues && value !== undefined ? (value >= minimum ? 'VALOR' : 'MINIMO') : null;
  const selected = d.profile || recommended;
  if (!selected) { result.reasons.push('Dados insuficientes para sugerir o tipo de frete.'); return result; }
  const expected = choices[selected];
  if (expected === null || expected === undefined || !hasWeights || !hasValues) { result.reasons.push('Peso ou valor das notas não disponível para uma conferência completa.'); return result; }
  result.expectedCents = expected;
  result.differenceCents = d.amountCents - expected;
  const effectiveKind = selected === 'MAIOR' ? recommended : selected;
  result.kind = { MINIMO: 'Frete mínimo', PESO: 'Frete peso', VALOR: 'Frete valor', MAIOR: 'Maior referência' }[effectiveKind || selected];
  result.formula = `${result.kind}; mínimo R$ ${(minimum / 100).toFixed(2)}; peso: ${d.transportWeight} × ${rate} × ${factor}; valor: ${(merchandiseCents! / 100).toFixed(2)} × ${(valueRates[index] || valueRates[0]).join(' × ')}. Arredondamento final em centavos.`;
  const merchandiseMismatch = d.transportMerchandiseCents !== null && d.transportMerchandiseCents !== undefined && merchandiseCents !== null && Math.abs(d.transportMerchandiseCents - merchandiseCents) > 1;
  result.status = Math.abs(result.differenceCents) > 1 || (result.weightDifference !== null && Math.abs(result.weightDifference) > 0.01) || merchandiseMismatch ? 'DIVERGENTE' : 'CONFORME_REFERENCIA';
  if (result.weightDifference !== null && Math.abs(result.weightDifference) > 0.01) result.reasons.push('Peso faturável difere do peso das notas. Verifique cubagem e agrupamento; a diferença não comprova cobrança indevida.');
  if (merchandiseMismatch) result.reasons.push('O valor da mercadoria informado pelo SSW difere da soma das notas da loja. Confira as notas agrupadas.');
  result.reasons.push('Resultado baseado na referência selecionada, sem confirmação independente do contrato.');
  return result;
}
