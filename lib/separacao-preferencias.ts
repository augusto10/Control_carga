export type ModoVisualizacaoSeparacao = 'card' | 'lista';

const CHAVE_MODO_PADRAO = 'separa_modo_padrao';
const CHAVE_ANTIGA = 'separa_modo_visualizacao';

export function lerModoPadraoSeparacao(): ModoVisualizacaoSeparacao {
  if (typeof window === 'undefined') return 'card';
  try {
    const valor = window.localStorage.getItem(CHAVE_MODO_PADRAO)
      ?? window.localStorage.getItem(CHAVE_ANTIGA);
    return valor === 'lista' ? 'lista' : 'card';
  } catch {
    return 'card';
  }
}

export function salvarModoPadraoSeparacao(modo: ModoVisualizacaoSeparacao): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(CHAVE_MODO_PADRAO, modo);
    return true;
  } catch {
    return false;
  }
}
