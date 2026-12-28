// Persistência local da bipagem: o coletor pode recarregar a página (queda de
// rede, troca de bateria, suspensão do Android) sem perder o progresso.
// O progresso é por pedido e expira — uma bipagem nunca atravessa o dia.

const PREFIXO = 'bipagem:';
const TTL_MS = 24 * 60 * 60 * 1000;

interface BipagemLocal {
  atualizadoEm: number;
  quantidades: Record<string, number>;
}

export function chaveBipagemLocal(pedidoId: string | number) {
  return `${PREFIXO}${pedidoId}`;
}

export function lerBipagemLocal(chave: string): Record<string, number> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(chave);
    if (!raw) return null;
    const dados = JSON.parse(raw) as BipagemLocal;
    if (
      typeof dados.atualizadoEm !== 'number' ||
      Date.now() - dados.atualizadoEm > TTL_MS ||
      !dados.quantidades
    ) {
      localStorage.removeItem(chave);
      return null;
    }
    return dados.quantidades;
  } catch {
    return null;
  }
}

export function salvarBipagemLocal(chave: string, quantidades: Record<string, number>) {
  if (typeof localStorage === 'undefined') return false;
  try {
    const payload: BipagemLocal = { atualizadoEm: Date.now(), quantidades };
    localStorage.setItem(chave, JSON.stringify(payload));
    return true;
  } catch {
    // Storage cheio ou indisponível: a tela avisa que não há persistência.
    return false;
  }
}

export function limparBipagemLocal(chave: string) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(chave);
  } catch {
    // ignora
  }
}
