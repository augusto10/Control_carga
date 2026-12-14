// Fonte: Base de Localidades da planilha Conferencia de Faturas - Q1 Abril.xls.
const destinations: Record<string, string> = {"CAMPOS BELOS": "GO","TERESINA DE GOIAS": "GO","FLORES DE GOIAS": "GO","COCALZINHO DE GOIAS": "GO","APARECIDA DE GOIANIA": "GO","ALTO PARAISO DE GOIAS": "GO",
  "BRASILIA (PARANOA)": "DF",
  "SANTA MARIA (BRASILIA)": "DF",
  "BRASILIA (SOBRADINHO)": "DF",
  "BRASILIA (LAGO SUL)": "DF",
  "SANTA MARIA": "DF",
  "PLANALTINA": "GO",
  "AGUAS LINDAS DE GOIAS": "GO",
  "RECANTO DAS EMAS (BRASILIA)": "DF",
  "RIACHO FUNDO (BRASILIA)": "DF",
  "BRASILIA (SAMAMBAIA)": "DF",
  "BRASILIA (TAGUATINGA)": "DF",
  "GAMA": "DF",
  "GUARA (BRASILIA)": "DF",
  "BRASILIA": "DF",
  "BRASILIA (BRAZLANDIA)": "DF",
  "SANTO ANTONIO DO DESCOBERTO": "GO",
  "BRASILIA (SAO SEBASTIAO)": "DF",
  "CRISTALINA": "GO",
  "GAMA (BRASILIA)": "DF",
  "LUZIANIA": "GO",
  "BRASILIA (CEILANDIA)": "DF",
  "CIDADE OCIDENTAL": "GO",
  "NOVO GAMA": "GO",
  "PADRE BERNARDO": "GO",
  "VALPARAISO DE GOIAS": "GO",
  "FORMOSA": "GO",
  "SOBRADINHO (BRASILIA)": "DF",
  "SAO SEBASTIAO (BRASILIA)": "DF",
  "BRASILIA (PLANALTINA)": "DF",
  "BRASILIA (GUARA)": "DF",
  "BRASILIA (LAGO NORTE)": "DF",
  "CEILANDIA (BRASILIA)": "DF",
  "TAGUATINGA (BRASILIA)": "DF",
  "SAMAMBAIA (BRASILIA)": "DF",
  "PLANALTINA (BRASILIA)": "DF",
  "SAO JOAO D ALIANCA": "GO",
  "PARANOA (BRASILIA)": "DF",
  "BRASILIA (NUCLEO BANDEIRANTE)": "DF",
  "BRASILIA (CRUZEIRO)": "DF"
};
export function resolveDestinationUf(city: string, uf: string): string {
 const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
 if (uf.trim()) return normalize(uf);
 const name = normalize(city);
 return destinations[name] || (/\bBRASILIA\b/.test(name) ? 'DF' : '');
}
