export async function auditRequest<T = any>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/conferencia-faturas${path}`, { credentials: 'include', signal,
    ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const data = await response.json();
  if (!response.ok) {
    const error = data.error;
    const diagnostic = error?.diagnostic;
    const suffix = typeof diagnostic?.name === 'string'
      ? ` [${diagnostic.name}${typeof diagnostic.code === 'string' ? `: ${diagnostic.code}` : ''}]${typeof diagnostic.message === 'string' ? ` ${diagnostic.message}` : ''}`
      : '';
    throw new Error(`${error?.message || 'Não foi possível consultar as faturas.'}${suffix}`);
  }
  return data.data as T;
}
export function downloadFile(bytes: Uint8Array, name: string, type: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type }), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const currency = (cents: number | null | undefined) => cents === null || cents === undefined ? '—' : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dateLabel = (s: string | null | undefined) => s ? s.slice(0, 10).split('-').reverse().join('/') : '—';
