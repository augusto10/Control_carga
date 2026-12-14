import Head from 'next/head';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { ArrowLeft } from 'lucide-react';
import { BipagemSequencial } from '@/components/separacao/BipagemSequencial';
import { USER_TYPES } from '@/types/auth-types';
import type { TipoUsuario } from '@prisma/client';
import type { ItemBipagem, ResumoPedidoBipagem } from '@/types/bipagem';
import { aplicarCodigosCatalogo, enriquecerItensComCodigosCatalogo } from '@/lib/bipagem-catalogo';
import { chaveBipagemLocal, lerBipagemLocal, limparBipagemLocal, salvarBipagemLocal } from '@/lib/bipagem-local';

type PedidoLogisticaResponse = {
  pedido?: Record<string, unknown>;
  logistica?: {
    pedido?: Record<string, unknown>;
    separacoes?: Array<Record<string, unknown>>;
    itens_separacoes?: Array<Record<string, unknown>>;
  } | null;
  error?: string;
};

type CentralResponse = {
  success: boolean;
  atual?: { pedidoId: number; finalizando?: boolean } | null;
};

function textoOu<T extends string | null>(valor: unknown, fallback: T): string | T {
  if (typeof valor === 'string' && valor.trim()) return valor.trim();
  if (typeof valor === 'number' && Number.isFinite(valor)) return String(valor);
  return fallback;
}

function numeroOu(valor: unknown, fallback = 0) {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor;
  if (typeof valor === 'string' && valor.trim()) {
    const parsed = Number(valor.replace(',', '.'));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function formatarDataHora(valor: string) {
  const data = new Date(valor);
  return Number.isNaN(data.getTime())
    ? valor
    : data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function montarItens(
  itensSeparacoes: Array<Record<string, unknown>>,
  separacoes: Array<Record<string, unknown>> = []
): ItemBipagem[] {
  const agrupados = new Map<string, ItemBipagem>();

  // itens_separacoes do ERP traz separações de qualquer status (a query só
  // exclui 'C' canceladas). A bipagem só enxerga a vigente: STATUS 'S'.
  const vigentes = new Set<string>(
    separacoes
      .filter((s) => textoOu(s.STATUS ?? s.status, '').toUpperCase() === 'S')
      .map((s) => textoOu(s.SEPARACAO_ID ?? s.separacao_id, ''))
      .filter(Boolean)
  );
  const filtrarVigentes = vigentes.size > 0;

  itensSeparacoes.forEach((item) => {
    const produtoId = textoOu(item.PRODUTO_ID ?? item.produto_id ?? item.ITEM_ID, '');
    if (!produtoId) return;

    const separacaoId = textoOu(item.SEPARACAO_ID ?? item.separacao_id, '');
    if (filtrarVigentes && separacaoId && !vigentes.has(separacaoId)) return;

    // Meta de bipagem: SALDO (o que ainda falta separar) quando informado;
    // senão, QUANTIDADE total do item.
    const saldo = numeroOu(item.SALDO ?? item.saldo, -1);
    const quantidade =
      saldo >= 0 ? saldo : numeroOu(item.QUANTIDADE ?? item.quantidade, 0);
    if (quantidade <= 0) return;

    const existente = agrupados.get(produtoId);

    if (existente) {
      existente.quantidadePedida += quantidade;
      return;
    }

    agrupados.set(produtoId, {
      produtoId,
      codigo: textoOu(item.CODIGO_ORIGINAL ?? item.PRODUTO_ID, null) || null,
      codigoBarras: textoOu(item.CODIGO_BARRAS ?? item.codigo_barras, null) || null,
      codigoBarrasCaixaFechada:
        textoOu(item.CODIGO_BARRAS_CAIXA_FECHADA ?? item.codigo_barras_caixa_fechada, null) || null,
      quantidadeCaixaFechada:
        numeroOu(item.QUANTIDADE_CAIXA_FECHADA ?? item.quantidade_caixa_fechada, 0) || null,
      // Endereço vem do catálogo (enderecos_estoque do /completo), aplicado no
      // enriquecimento — itens_separacoes não traz mais esse dado. Sem fallback.
      enderecoEstoque: null,
      nome: textoOu(item.PRODUTO_NOME ?? item.produto_nome, `Produto ${produtoId}`),
      quantidadePedida: quantidade,
      quantidadeBipada: 0,
    });
  });

  return Array.from(agrupados.values());
}

function SeparacaoPedidoContent({ pedidoId }: { pedidoId: string }) {
  const router = useRouter();
  const [resumo, setResumo] = useState<ResumoPedidoBipagem | null>(null);
  const [itens, setItens] = useState<ItemBipagem[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [concluindo, setConcluindo] = useState(false);

  useEffect(() => {
    async function carregar() {
      try {
        setLoading(true);
        setErro(null);

        // O pedido precisa ser a separação EM_SEPARACAO do usuário logado —
        // associações são feitas exclusivamente pelo totem.
        const central = await fetch('/api/separador/pedidos', {
          headers: { accept: 'application/json' },
        });
        const centralData: CentralResponse = await central.json();
        if (!central.ok) {
          throw new Error('Falha ao verificar sua separação atual.');
        }
        if (centralData.atual?.pedidoId !== Number(pedidoId)) {
          router.replace('/separador');
          return;
        }

        // Escopo enxuto: a bipagem só precisa de pedido + separacoes +
        // itens_separacoes — o ERP pula entregas, pendências e notas.
        const response = await fetch(`/api/pedidos/${pedidoId}/logistica?escopo=separacao`, {
          headers: { accept: 'application/json' },
        });
        const data: PedidoLogisticaResponse = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Falha ao carregar o pedido.');
        }

        const pedido = data.pedido ?? data.logistica?.pedido ?? {};

        // Localidade do header = cidade de entrega, mesmo campo usado pela
        // fila do totem para priorizar regiões restritas
        // (extrairEnderecoConsolidado em lib/separacao-fila.ts).
        const pedidoLogistica = (data.logistica?.pedido || {}) as Record<string, unknown>;
        const localNome =
          textoOu(
            pedido.CIDADE_ENTREGA_NOME ??
              pedido.NOME_CIDADE ??
              pedido.CIDADE ??
              pedido.cidade,
            null
          ) ||
          textoOu(
            pedidoLogistica.CIDADE_ENTREGA_NOME ?? pedidoLogistica.CIDADE_CADASTRO_NOME,
            null
          ) ||
          null;

        // Separação vigente: preferência pela 'S' (em separação). O endpoint
        // só exclui separações 'C' dos itens — 'G'/'R' (baixadas, entrega
        // gerada) vêm junto e são filtradas em montarItens.
        const separacoes = Array.isArray(data.logistica?.separacoes)
          ? data.logistica!.separacoes
          : [];
        const vigente =
          separacoes.find((s) => textoOu(s.STATUS, '') === 'S') ??
          separacoes.find((s) => textoOu(s.STATUS, '') === 'A') ??
          null;

        setResumo({
          pedidoId: Number(pedidoId),
          separacaoId: numeroOu(vigente?.SEPARACAO_ID ?? vigente?.separacao_id, 0) || null,
          clienteNome: textoOu(pedido.CLIENTE_NOME ?? pedido.cliente_nome, null) || null,
          nomeFantasia: textoOu(pedido.NOME_FANTASIA ?? pedido.nome_fantasia, null) || null,
          localNome,
          valorPedido: pedido.VALOR_PEDIDO != null ? numeroOu(pedido.VALOR_PEDIDO) : null,
          dataHoraRecebimento: textoOu(pedido.DATA_HORA_RECEBIMENTO ?? pedido.data_hora_recebimento, null) || null,
        });

        const itensSeparacoes = Array.isArray(data.logistica?.itens_separacoes)
          ? (data.logistica?.itens_separacoes as Array<Record<string, unknown>>)
          : [];

        const montados = montarItens(itensSeparacoes, separacoes);

        // Restaura o progresso bipado salvo localmente (recarga da página,
        // suspensão do Android no coletor). Quantidades salvas são limitadas
        // ao pedido atual — se o pedido mudou no ERP, o excedente descarta.
        const progressoSalvo = lerBipagemLocal(chaveBipagemLocal(pedidoId));
        const restaurados = progressoSalvo
          ? montados.map((item) => {
              const quantidade = progressoSalvo[item.produtoId];
              if (quantidade == null) return item;
              return {
                ...item,
                quantidadeBipada: Math.max(0, Math.min(quantidade, item.quantidadePedida)),
              };
            })
          : montados;

        // Aguarda o enriquecimento do catálogo antes de liberar a tela: a
        // ordenação do percurso depende da marca e o card exibe a imagem —
        // sem isso o primeiro produto troca na cara do separador.
        const enriquecimento = await enriquecerItensComCodigosCatalogo(restaurados);
        setItens(aplicarCodigosCatalogo(restaurados, enriquecimento));
      } catch (error) {
        const mensagem = error instanceof Error ? error.message : 'Falha ao carregar o pedido.';
        setErro(mensagem);
      } finally {
        setLoading(false);
      }
    }

    void carregar();
  }, [pedidoId, router]);

  // Persiste cada alteração de bipagem: se o coletor recarregar, suspender ou
  // perder a aba, o progresso volta intacto no próximo carregamento.
  useEffect(() => {
    if (itens.length === 0) return;
    const quantidades: Record<string, number> = {};
    itens.forEach((item) => {
      if (item.quantidadeBipada > 0) quantidades[item.produtoId] = item.quantidadeBipada;
    });
    salvarBipagemLocal(chaveBipagemLocal(pedidoId), quantidades);
  }, [itens, pedidoId]);

  const concluidoTotalmente = useMemo(() => {
    if (itens.length === 0) return false;
    return itens.every((item) => item.quantidadeBipada >= item.quantidadePedida);
  }, [itens]);

  function alterarQuantidade(produtoId: string, quantidade: number) {
    setItens((atual) =>
      atual.map((item) => (item.produtoId === produtoId ? { ...item, quantidadeBipada: quantidade } : item))
    );
  }

  async function concluirSeparacao() {
    try {
      setConcluindo(true);
      setErro(null);

      const response = await fetch('/api/separador/concluir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pedidoId: Number(pedidoId),
          pedido100: concluidoTotalmente,
          itens: itens.map((item) => ({
            produtoId: item.produtoId,
            codigoAdm: item.codigoAdm ?? null,
            codigoBarras:
              item.codigoBarras ?? item.codigoBarrasProduto ?? item.codigo ?? null,
            quantidadePedida: item.quantidadePedida,
            quantidadeBipada: item.quantidadeBipada,
          })),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || data.error || 'Falha ao concluir a separação.');
      }

      limparBipagemLocal(chaveBipagemLocal(pedidoId));
      router.push('/separador');
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : 'Falha ao concluir a separação.';
      setErro(mensagem);
    } finally {
      setConcluindo(false);
    }
  }

  // Coluna flex com altura definitiva: h-full resolve na cadeia
  // h-screen → main.flex-1 → wrapper (altura real, sem unidades de viewport
  // que WebViews antigas ignoram). O padding inferior reserva a área da
  // barra fixa (~73px + margem — sem env(), pois WebViews antigas descartam
  // a declaração inteira e a barra sobrepõe o card). overflow-hidden
  // impede que conteúdo excedente invada a área da barra.
  return (
    <div className="flex h-full flex-col overflow-hidden pb-[5.5rem]">
      {/* Header compacto: o produto é o protagonista da tela */}
      <div className="mb-3 flex shrink-0 items-center gap-2.5">
        <button
          type="button"
          onClick={() => router.push('/separador')}
          aria-label="Voltar"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-bold text-slate-900">
            Pedido #{pedidoId}
            {resumo?.separacaoId ? (
              <span className="font-medium text-slate-500"> · Sep. #{resumo.separacaoId}</span>
            ) : null}
          </h1>
          {resumo ? (
            <>
              <p className="truncate text-[11px] font-medium text-slate-700">
                {resumo.nomeFantasia || resumo.clienteNome || '—'}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {[
                  resumo.localNome,
                  resumo.dataHoraRecebimento ? formatarDataHora(resumo.dataHoraRecebimento) : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || '\u00a0'}
              </p>
            </>
          ) : (
            <p className="truncate text-[11px] text-slate-500">Carregando dados do pedido...</p>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {erro ? (
          <div className="mb-3 shrink-0 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{erro}</div>
        ) : null}

        {loading ? (
          // Skeleton com a mesma forma flex do card — evita layout shift.
          <div className="flex min-h-0 flex-1 animate-pulse flex-col gap-2">
            <div className="h-1 w-full shrink-0 rounded-full bg-slate-100" />
            <div className="flex shrink-0 items-center justify-between">
              <div className="h-12 w-12 rounded-xl bg-slate-100" />
              <div className="h-4 w-28 rounded bg-slate-100" />
              <div className="h-12 w-12 rounded-xl bg-slate-100" />
            </div>
            <div className="flex min-h-0 flex-1 flex-col rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="min-h-0 w-full flex-1 rounded-2xl bg-slate-100" />
              <div className="mt-3 h-4 w-3/4 shrink-0 rounded bg-slate-100" />
              <div className="mt-2 h-3 w-1/2 shrink-0 rounded bg-slate-100" />
              <div className="mt-3 h-1.5 w-full shrink-0 rounded-full bg-slate-100" />
              <div className="mt-3 flex shrink-0 items-center justify-center gap-2">
                <div className="h-12 w-12 rounded-xl bg-slate-100" />
                <div className="h-4 w-16 rounded bg-slate-100" />
                <div className="h-12 w-12 rounded-xl bg-slate-100" />
              </div>
            </div>
          </div>
        ) : itens.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            Nenhum item de separação encontrado para este pedido.
          </div>
        ) : (
          <BipagemSequencial
            itens={itens}
            onAlterarQuantidade={alterarQuantidade}
            onConcluir={concluirSeparacao}
            concluindo={concluindo}
          />
        )}
      </div>
    </div>
  );
}

type PageWithFlags = React.FC & {
  pageTitle?: string;
  allowedRoles?: TipoUsuario[];
  hidePageHeader?: boolean;
  hideAppHeader?: boolean;
};

const SeparadorPedidoPage: PageWithFlags = () => {
  const router = useRouter();
  const pedidoId = typeof router.query.pedidoId === 'string' ? router.query.pedidoId : null;

  if (!pedidoId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Carregando...
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>{`Pedido #${pedidoId} - Separação - ControlCarga`}</title>
      </Head>
      <SeparacaoPedidoContent pedidoId={pedidoId} />
    </>
  );
};

SeparadorPedidoPage.pageTitle = 'Separação de Pedido';
SeparadorPedidoPage.hidePageHeader = true;
// Sem a barra superior do app (menu/título/user): todo o espaço do viewport
// fica para a bipagem no coletor.
SeparadorPedidoPage.hideAppHeader = true;
SeparadorPedidoPage.allowedRoles = [USER_TYPES.SEPARADOR, USER_TYPES.ADMIN];

export default SeparadorPedidoPage;
