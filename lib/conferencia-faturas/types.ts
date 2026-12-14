export const CARRIERS = ['ACCERT', 'EXPRESSO_GOIAS', 'ZANUELLO', 'DETAFRA'] as const;
export type Carrier = typeof CARRIERS[number];
export type Profile = 'MAIOR' | 'PESO' | 'VALOR' | 'MINIMO';
export type Status = 'CONFORME_REFERENCIA' | 'DIVERGENTE' | 'NOTA_NAO_ENCONTRADA' | 'VINCULO_AMBIGUO' | 'PENDENTE_REGRA' | 'PENDENTE_CONSULTA';
export interface NoteRef { number: string; series: string | null; issuer: string | null; key: string | null; date?: string | null }
export interface NoteSnapshot extends NoteRef { date: string | null; weight: number | null; valueCents: number | null; source: 'planilha' | 'santri' | 'manual'; consultedAt?: string }
export interface Evaluation {
  status: Status; kind: string; expectedCents: number | null; differenceCents: number | null;
  storeWeight: number | null; weightDifference: number | null; merchandiseCents: number | null;
  candidates: { minimum: number[]; weight: number | null; value: number[]; storeWeight: number | null };
  reasons: string[]; formula: string | null; reference: string;
}
export interface FreightDocument {
  noteJob?: import('./note-job').NoteJob;
  id: string; carrier: Carrier; invoice: string; ctrc: string; cte: string;
  emissionDate: string | null; dueDate: string | null; city: string; uf: string;
  amountCents: number; transportWeight: number | null; realWeight: number | null; transportMerchandiseCents: number | null;
  refs: NoteRef[]; notes: NoteSnapshot[]; historicalKind: string | null; historicalValidation: string | null;
  historicalFormulas: Record<string, string>; extras: Record<string, number>;
  source: { filename: string; sheet: string; row: number; origin?: 'ssw'; invoiceEmissionDate?: string | null; payer?: string }; issues: string[];
  profile: Profile | null; variant: 'PRINCIPAL' | 'ALTERNATIVA' | null;
  manualExpectedCents?: number | null; manualExpectedJustification?: string | null;
  consultation?: { status: 'ok' | 'error' | 'not_found'; at: string; message?: string };
  evaluation?: Evaluation; version?: number; updatedAt?: string;
}
export interface ImportPreview { documents: FreightDocument[]; warnings: string[]; filename: string; hash: string }
export interface Filters {
  start?: string; end?: string; dateType?: 'emissionDate' | 'noteDate' | 'dueDate'; carrier?: string;
  invoice?: string; search?: string; destination?: string; status?: string; kind?: string;
}
export const STATUS_LABELS: Record<Status, string> = {
  CONFORME_REFERENCIA: 'Conforme referência', DIVERGENTE: 'Divergente', NOTA_NAO_ENCONTRADA: 'Nota não encontrada',
  VINCULO_AMBIGUO: 'Vínculo ambíguo', PENDENTE_REGRA: 'Pendente de regra', PENDENTE_CONSULTA: 'Pendente de consulta',
};
export const CARRIER_LABELS: Record<Carrier, string> = { ACCERT: 'Accert', EXPRESSO_GOIAS: 'Expresso Goiás', ZANUELLO: 'Zanuello', DETAFRA: 'Detafra' };
