import Head from 'next/head';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PackageSearch,
  Printer,
  Wifi,
  ScanBarcode,
  ClipboardList,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import UserMenu from '@/components/UserMenu';
import { USER_TYPES } from '@/types/auth-types';
import type { TipoUsuario } from '@prisma/client';
import { chaveBipagemLocal, lerBipagemLocal } from '@/lib/bipagem-local';

type FalhaJob = {
  tipo: string;
  em: string | null;
};

type SeparacaoAtual = {
  id: string;
  pedidoId: number;
  status: string;
  dataAssociacao: string;
  finalizando: boolean;
  aguardandoImpressao: boolean;
  ultimaFalha: FalhaJob | null;
  separadorNome: string | null;
  dentroCorte: boolean | null;
};

type SeparacaoHistorico = {
  id: string;
  pedidoId: number;
  status: string;
  dataAssociacao: string;
  dataFim: string | null;
  totais: { separadas: number; faltantes: number } | null;
};

type CentralResponse = {
  success: boolean;
  atual: SeparacaoAtual | null;
  historico: SeparacaoHistorico[];
  pedidosNaFila: number;
  message?: string;
};

const POLL_FINALIZANDO_MS = 10_000;

function formatarDataHora(valor: string | null | undefined) {
  if (!valor) return '—';
  const data = new Date(valor);
  return Number.isNaN(data.getTime())
    ? valor
    : data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function tempoDecorrido(desde: string) {
  const inicio = new Date(desde).getTime();
  if (Number.isNaN(inicio)) return '';
  const minutos = Math.max(0, Math.round((Date.now() - inicio) / 60000));
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return `${horas}h${minutos % 60 ? ` ${minutos % 60}min` : ''}`;
}

function tempoEntre(inicio: string, fim: string) {
  const minutos = Math.max(0, Math.round((new Date(fim).getTime() - new Date(inicio).getTime()) / 60000));
  return Number.isFinite(minutos) ? `${minutos}min` : '—';
}

function formatarPedido(pedidoId: number) {
  return pedidoId.toLocaleString('pt-BR').replace(/,/g, '.');
}

function CentralSeparadorContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [atual, setAtual] = useState<SeparacaoAtual | null>(null);
  const [historico, setHistorico] = useState<SeparacaoHistorico[]>([]);
  const [pedidosNaFila, setPedidosNaFila] = useState(0);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const leituraRef = useRef('');
  const ultimaTeclaRef = useRef(0);

  useEffect(() => {
    if (!atual || atual.finalizando || atual.aguardandoImpressao) return;
    const aoLer = (event: KeyboardEvent) => {
      const alvo = event.target as HTMLElement | null;
      if (alvo?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const agora = Date.now();
      if (agora - ultimaTeclaRef.current > 120) leituraRef.current = '';
      ultimaTeclaRef.current = agora;
      if (event.key === 'Enter') {
        if (leituraRef.current.length >= 6) {
          leituraRef.current = '';
          void router.push(`/separador/${atual.pedidoId}`);
        }
        return;
      }
      if (event.key.length === 1) leituraRef.current += event.key;
    };
    window.addEventListener('keydown', aoLer);
    return () => window.removeEventListener('keydown', aoLer);
  }, [atual, router]);

  const carregar = useCallback(async (silencioso = false) => {
    try {
      if (!silencioso) {
        setLoading(true);
        setErro(null);
      }
      const response = await fetch('/api/separador/pedidos', {
        headers: { accept: 'application/json' },
      });
      const data: CentralResponse = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Falha ao carregar suas separações.');
      }
      setOnline(true);
      setAtual(data.atual);
      setHistorico(data.historico || []);
      setPedidosNaFila(data.pedidosNaFila || 0);
    } catch (error) {
      setOnline(false);
      if (!silencioso) {
        setErro(error instanceof Error ? error.message : 'Falha ao carregar suas separações.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
    const id = setInterval(() => void carregar(true), 15000);
    return () => clearInterval(id);
  }, [carregar]);

  useEffect(() => {
    if (!atual) { setProgresso(null); return; }
    let ativo = true;
    const atualizar = async () => {
      try {
        const response = await fetch(`/api/pedidos/${atual.pedidoId}/logistica?escopo=separacao`);
        if (!response.ok) return;
        const data = await response.json();
        const itens = Array.isArray(data.logistica?.itens_separacoes) ? data.logistica.itens_separacoes : [];
        const ids = new Set<string>();
        for (const item of itens) {
          const id = String(item.PRODUTO_ID ?? item.produto_id ?? item.ITEM_ID ?? '');
          const quantidade = Number(item.SALDO ?? item.saldo ?? item.QUANTIDADE ?? item.quantidade ?? 0);
          if (id && quantidade > 0) ids.add(id);
        }
        const salvas = lerBipagemLocal(chaveBipagemLocal(atual.pedidoId)) || {};
        if (ativo) setProgresso({ feitos: [...ids].filter((id) => (salvas[id] || 0) > 0).length, total: ids.size });
      } catch { /* O card continua disponÃ­vel sem o resumo. */ }
    };
    void atualizar();
    const id = setInterval(() => void atualizar(), 15000);
    return () => { ativo = false; clearInterval(id); };
  }, [atual?.pedidoId]);

  // Enquanto a impressão ou a conclusão rola no ERP, polling silencioso
  // para a tela destravar sozinha quando o job encerrar.
  const aguardandoAutomacao = Boolean(atual?.finalizando || atual?.aguardandoImpressao);
  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (aguardandoAutomacao) {
      pollRef.current = setInterval(() => void carregar(true), POLL_FINALIZANDO_MS);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [aguardandoAutomacao, carregar]);

  const primeiroNome = user?.nome?.trim().split(' ')[0];
  // Compara dia no fuso local do separador (dataFim vem em UTC).
  const hoje = new Date().toLocaleDateString('pt-BR');
  const concluidasHoje = historico.filter(
    (item) =>
      item.dataFim &&
      new Date(item.dataFim).toLocaleDateString('pt-BR') === hoje
  ).length;
  const historicoVisivel = historico.filter((item) => item.status === 'FINALIZADO' && item.dataFim && new Date(item.dataFim).toLocaleDateString('pt-BR') === hoje);

  return (
    <div className="mx-auto max-w-md space-y-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[15px] sm:text-base">
      {/* Apresentação: faixa flutuante, sem chrome de card */}
      <div className="flex items-center justify-between rounded-2xl bg-primary px-4 py-3 text-white shadow-lg shadow-blue-900/20">
        <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight"><span className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/15"><ClipboardList className="h-8 w-8" strokeWidth={2.2} /><CheckCircle2 className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-primary text-white" /></span>Separa+</h1>
        <UserMenu showInlineLabel />
      </div>
      <header className="flex items-center gap-3 px-1">
        {user?.foto ? (
          <Image
            src={user.foto}
            alt={primeiroNome ?? 'Separador'}
            width={44}
            height={44}
            className="h-11 w-11 shrink-0 rounded-full border-2 border-white object-cover shadow-sm"
          />
        ) : (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-base font-bold text-primary">
            {primeiroNome?.charAt(0).toUpperCase() ?? '?'}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <Link href="/perfil" className="block truncate text-base font-bold text-slate-900" aria-label="Abrir configurações do perfil">
            Olá{primeiroNome ? `, ${primeiroNome}` : ''}
          </Link>
          <p className="text-sm text-slate-500">{pedidosNaFila === 1 ? 'Existe' : 'Existem'} {pedidosNaFila} {pedidosNaFila === 1 ? 'pedido' : 'pedidos'} na fila aguardando separação.</p>
          {concluidasHoje > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              {concluidasHoje} {concluidasHoje === 1 ? 'separação concluída' : 'separações concluídas'} hoje
            </span>
          ) : null}
        </div>
        <span
          title={online ? 'Online' : 'Offline — salvando no aparelho'}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`} />
          <Wifi className="h-3.5 w-3.5" /> {online ? 'Online' : 'Offline'}
        </span>
      </header>

      {erro ? (
        <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {erro}
        </div>
      ) : null}

      {loading && !atual && historico.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
        </div>
      ) : (
        <>
          {/* Hero: separação atual */}
          {atual ? (
            <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-blue-700 text-white shadow-lg shadow-blue-900/20">
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-blue-100">
                    Separação atual
                  </p>
                  {atual.finalizando ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
                      Finalizando no ERP
                    </span>
                  ) : atual.aguardandoImpressao ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                      <Printer className="h-3 w-3 animate-pulse" />
                      Imprimindo lista
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                      <span className={`h-1.5 w-1.5 rounded-full ${atual.dentroCorte === false ? 'bg-amber-300' : 'bg-emerald-300'}`} />
                      {atual.dentroCorte === null ? 'Corte não identificado' : atual.dentroCorte ? 'Dentro do corte' : 'Fora do corte'}
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <p className="text-center text-3xl font-extrabold tracking-tight">
                    {formatarPedido(atual.pedidoId)}
                  </p>
                  <p className="text-center text-sm font-medium text-blue-100">Separador: {atual.separadorNome || '—'}</p>
                  <p className="mt-2 text-center text-sm font-semibold text-white">Progresso: {progresso ? `${progresso.feitos}/${progresso.total} itens` : 'carregando...'}</p>
                  <p className="mt-1 text-center text-sm text-blue-100">Iniciada há {tempoDecorrido(atual.dataAssociacao)}</p>
                </div>
              </div>

              <div className="bg-black/10 p-4">
                {atual.finalizando ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-medium text-blue-100">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Aguardando confirmação do ERP...
                  </div>
                ) : atual.aguardandoImpressao ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-medium text-blue-100">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Imprimindo lista de separação...
                  </div>
                ) : (
                  <Link href={`/separador/${atual.pedidoId}`} className="block">
                    <button
                      type="button"
                      className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-base font-bold text-primary shadow-sm transition active:scale-[0.98]"
                    >
                      <ScanBarcode className="h-5 w-5" />
                      Continuar separação
                    </button>
                  </Link>
                )}
              </div>

              {/* A separação permanece disponível para nova tentativa. */}
              {atual.ultimaFalha && !atual.finalizando && !atual.aguardandoImpressao ? (
                <div className="flex items-start gap-2 border-t border-white/10 bg-rose-500/20 px-4 py-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-200" />
                  <p className="text-xs font-medium text-rose-100">
                    Não foi possível concluir a automação. Tente novamente ou avise o responsável.
                  </p>
                </div>
              ) : null}
            </section>
          ) : (
            <section className="rounded-3xl border-2 border-dashed border-slate-200 bg-white px-6 py-10 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                <PackageSearch className="h-8 w-8 text-primary" />
              </div>
              <p className="mt-4 text-base font-bold text-slate-800">
                Nenhuma separação em andamento
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Pegue o próximo pedido no totem de separação para começar.
              </p>
            </section>
          )}

          {/* Histórico */}
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-700">Separações realizadas hoje</h2>
              {historicoVisivel.length > 0 ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
                  {historicoVisivel.length}
                </span>
              ) : null}
            </div>

            {historicoVisivel.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-400">
                Você ainda não finalizou nenhuma separação.
              </p>
            ) : (
              <ul>
                {historicoVisivel.map((item, index) => {
                  const falhaAutomacao = item.status === 'FALHA_AUTOMACAO';
                  return (
                    <li
                      key={item.id}
                      className={`flex items-center gap-3 px-4 py-3.5 ${
                        index > 0 ? 'border-t border-slate-100' : ''
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          falhaAutomacao ? 'bg-amber-50' : 'bg-emerald-50'
                        }`}
                      >
                        {item.totais ? (
                          <p className="text-xs text-slate-600">{item.totais.separadas} unidades separadas · {item.totais.faltantes} unidades faltantes</p>
                        ) : null}
                        {falhaAutomacao ? (
                          <AlertTriangle className="h-5 w-5 text-amber-500" />
                        ) : (
                          <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-slate-800">
                          {formatarPedido(item.pedidoId)}
                        </p>
                        {falhaAutomacao ? (
                          <p className="truncate text-[11px] font-medium text-amber-600">
                            Pedido não carregado — voltou à fila
                          </p>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-right text-[11px] font-medium text-slate-400">
                        Tempo de separação: {item.dataFim ? tempoEntre(item.dataAssociacao, item.dataFim) : '—'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

type PageWithFlags = React.FC & {
  pageTitle?: string;
  allowedRoles?: TipoUsuario[];
  hidePageHeader?: boolean;
  hideAppHeader?: boolean;
};

const CentralSeparadorPage: PageWithFlags = () => (
  <>
    <Head>
      <title>Separa+ - Separação</title>
    </Head>
    <CentralSeparadorContent />
  </>
);

CentralSeparadorPage.pageTitle = 'Separa+';
  CentralSeparadorPage.hidePageHeader = true;
CentralSeparadorPage.hideAppHeader = true;
CentralSeparadorPage.allowedRoles = [USER_TYPES.SEPARADOR, USER_TYPES.ADMIN];

export default CentralSeparadorPage;
