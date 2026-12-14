import Head from 'next/head';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Loader2,
  PackageSearch,
  RefreshCw,
  ScanBarcode,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { USER_TYPES } from '@/types/auth-types';
import type { TipoUsuario } from '@prisma/client';

type SeparacaoAtual = {
  id: string;
  pedidoId: number;
  status: string;
  dataAssociacao: string;
  finalizando: boolean;
};

type SeparacaoHistorico = {
  id: string;
  pedidoId: number;
  status: string;
  dataAssociacao: string;
  dataFim: string | null;
};

type CentralResponse = {
  success: boolean;
  atual: SeparacaoAtual | null;
  historico: SeparacaoHistorico[];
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

function CentralSeparadorContent() {
  const { user } = useAuth();
  const [atual, setAtual] = useState<SeparacaoAtual | null>(null);
  const [historico, setHistorico] = useState<SeparacaoHistorico[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
      setAtual(data.atual);
      setHistorico(data.historico || []);
    } catch (error) {
      if (!silencioso) {
        setErro(error instanceof Error ? error.message : 'Falha ao carregar suas separações.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Enquanto a conclusão rola no ERP, polling silencioso para o pedido
  // "cair" sozinho da separação atual para o histórico.
  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (atual?.finalizando) {
      pollRef.current = setInterval(() => void carregar(true), POLL_FINALIZANDO_MS);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [atual?.finalizando, carregar]);

  const primeiroNome = user?.nome?.trim().split(' ')[0];
  // Compara dia no fuso local do separador (dataFim vem em UTC).
  const hoje = new Date().toLocaleDateString('pt-BR');
  const concluidasHoje = historico.filter(
    (item) =>
      item.dataFim &&
      new Date(item.dataFim).toLocaleDateString('pt-BR') === hoje
  ).length;

  return (
    <div className="mx-auto max-w-md space-y-5 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      {/* Apresentação: faixa flutuante, sem chrome de card */}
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
          <p className="truncate text-base font-bold text-slate-900">
            Olá{primeiroNome ? `, ${primeiroNome}` : ''}
          </p>
          {concluidasHoje > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              {concluidasHoje} {concluidasHoje === 1 ? 'separação concluída' : 'separações concluídas'} hoje
            </span>
          ) : (
            <p className="text-xs text-slate-500">Sua central de separação</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void carregar()}
          disabled={loading}
          aria-label="Atualizar"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:text-slate-600 active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
        </button>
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
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                      Em separação
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <p className="text-center text-3xl font-extrabold tracking-tight">
                    #{atual.pedidoId}
                  </p>
                  <p className="mt-3 flex items-center justify-end gap-1 text-xs text-blue-100">
                    <Clock3 className="h-3.5 w-3.5" />
                    {tempoDecorrido(atual.dataAssociacao)}
                  </p>
                </div>
              </div>

              <div className="bg-black/10 p-4">
                {atual.finalizando ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-medium text-blue-100">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Aguardando confirmação do ERP...
                  </div>
                ) : (
                  <Link href={`/separador/${atual.pedidoId}`} className="block">
                    <button
                      type="button"
                      className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-base font-bold text-primary shadow-sm transition active:scale-[0.98]"
                    >
                      <ScanBarcode className="h-5 w-5" />
                      Continuar bipagem
                    </button>
                  </Link>
                )}
              </div>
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
              <h2 className="text-sm font-bold text-slate-700">Últimas separações</h2>
              {historico.length > 0 ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
                  {historico.length}
                </span>
              ) : null}
            </div>

            {historico.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-400">
                Você ainda não finalizou nenhuma separação.
              </p>
            ) : (
              <ul>
                {historico.map((item, index) => (
                  <li
                    key={item.id}
                    className={`flex items-center gap-3 px-4 py-3.5 ${
                      index > 0 ? 'border-t border-slate-100' : ''
                    }`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50">
                      <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-800">
                        #{item.pedidoId}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-slate-400">
                      {formatarDataHora(item.dataFim)}
                    </span>
                  </li>
                ))}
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
};

const CentralSeparadorPage: PageWithFlags = () => (
  <>
    <Head>
      <title>Minha Separação - ControlCarga</title>
    </Head>
    <CentralSeparadorContent />
  </>
);

CentralSeparadorPage.pageTitle = 'Minha Separação';
CentralSeparadorPage.hidePageHeader = true;
CentralSeparadorPage.allowedRoles = [USER_TYPES.SEPARADOR, USER_TYPES.ADMIN];

export default CentralSeparadorPage;
