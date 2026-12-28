export function falhaTemporariaDeAutenticacao(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return !status || status >= 500;
}
