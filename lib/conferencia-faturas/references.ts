import type { Carrier } from './types';

export type FreightReference = {
  carrier: Carrier;
  uf: 'DF' | 'GO';
  minimumCents: number[];
  weightRate: number;
  weightFactor: number;
  valueFactors: number[][];
};

// Fonte: planilha operacional Q1 Abril, também utilizada na conferência.
export const FREIGHT_REFERENCES: FreightReference[] = [
  { carrier: 'ACCERT', uf: 'DF', minimumCents: [4865], weightRate: 0.336864, weightFactor: 1.06, valueFactors: [[0.02, 1.06, 1.0527]] },
  { carrier: 'ACCERT', uf: 'GO', minimumCents: [5515], weightRate: 0.443235, weightFactor: 1.06, valueFactors: [[0.021, 1.06, 1.1365]] },
  { carrier: 'ZANUELLO', uf: 'DF', minimumCents: [4865], weightRate: 0.336864, weightFactor: 1.06, valueFactors: [[0.02, 1.06, 1.0527]] },
  { carrier: 'ZANUELLO', uf: 'GO', minimumCents: [5515], weightRate: 0.443235, weightFactor: 1.06, valueFactors: [[0.021, 1.06, 1.1365]] },
  { carrier: 'DETAFRA', uf: 'DF', minimumCents: [4200], weightRate: 0.35, weightFactor: 1, valueFactors: [[0.02]] },
  { carrier: 'DETAFRA', uf: 'GO', minimumCents: [4300], weightRate: 0.35, weightFactor: 1, valueFactors: [[0.02]] },
  { carrier: 'EXPRESSO_GOIAS', uf: 'DF', minimumCents: [4888, 4798], weightRate: 0.42108, weightFactor: 1.08, valueFactors: [[0.02, 1.0527, 1.08], [0.02, 1.0527, 1.08]] },
  { carrier: 'EXPRESSO_GOIAS', uf: 'GO', minimumCents: [5277, 5180], weightRate: 0.454545454545455, weightFactor: 1.08, valueFactors: [[0.02, 1.1365, 1.08], [0.02, 1.1365, 1.08]] },
];

export function freightReference(carrier: Carrier, uf: string) {
  return FREIGHT_REFERENCES.find(reference => reference.carrier === carrier && reference.uf === uf);
}
