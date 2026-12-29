import Head from 'next/head';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, X } from 'lucide-react';
import { BipagemSequencial } from '@/components/separacao/BipagemSequencial';
import { USER_TYPES } from '@/types/auth-types';
import type { TipoUsuario } from '@prisma/client';
import type { ItemBipagem, ResumoPedidoBipagem } from '@/types/bipagem';
import { useAuth } from '@/contexts/AuthContext';
import { aplicarCodigosCatalogo, enriquecerItensComCodigosCatalogo } from '@/lib/bipagem-catalogo';
import { chaveBipagemLocal, lerBipagemLocal, limparBipagemLocal, salvarBipagemLocal } from '@/lib/bipagem-local';
import { cn } from '@/utils/cn';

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
  atual?: {
    pedidoId: number;
    finalizando?: boolean;
    aguardandoImpressao?: boolean;
  } | null;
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
      unidadeVenda: textoOu(item.UNIDADE_VENDA ?? item.unidade_venda ?? item.UNIDADE ?? item.unidade, 'UN'),
    });
  });

  return Array.from(agrupados.values());
}

// Ordem do grid da rotina do ERP: alfabética por nome do produto.
const collatorNome = new Intl.Collator('pt-BR', { sensitivity: 'base' });

function SeparacaoPedidoContent({ pedidoId }: { pedidoId: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const [resumo, setResumo] = useState<ResumoPedidoBipagem | null>(null);
  const [itens, setItens] = useState<ItemBipagem[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [salvamentoLocalFalhou, setSalvamentoLocalFalhou] = useState(false);
  const [concluindo, setConcluindo] = useState(false);
  // Alteração de quantidade: pendentes marcadas na tela (produtoId →
  // total encontrado) e o job ALTERAR_QTD_ITENS_SEPARACAO em andamento.
  const [alteracoesPendentes, setAlteracoesPendentes] = useState<Record<string, number>>({});
  const [alterandoQuantidade, setAlterandoQuantidade] = useState(false);
  const [alteracaoErro, setAlteracaoErro] = useState<string | null>(null);
  const [alteracaoSucesso, setAlteracaoSucesso] = useState<string[] | null>(null);
  // Modal do job em execução: pode ser minimizada — o ícone flutuante reabre.
  const [modalAlteracaoAberta, setModalAlteracaoAberta] = useState(false);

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
        // Gate: sem a lista impressa no ERP não há bipagem — a central
        // mostra "Imprimindo lista..." até o job concluir.
        if (
          centralData.atual?.pedidoId !== Number(pedidoId) ||
          centralData.atual.aguardandoImpressao
        ) {
          router.replace('/separador');
          return;
        }

        // Recuperação de reload: se um job de alteração de quantidade já
        // está na fila/processando, a tela entra direto no loading do job.
        const alteracaoResp = await fetch(
          `/api/separador/alterar-itens?pedidoId=${pedidoId}`,
          { headers: { accept: 'application/json' } }
        );
        if (alteracaoResp.ok) {
          const alteracaoData = await alteracaoResp.json();
          const statusJob = alteracaoData?.job?.status as string | undefined;
          if (statusJob === 'QUEUED' || statusJob === 'RUNNING') {
            setAlterandoQuantidade(true);
          }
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

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoId, router]);

  useEffect(() => {
    const atualizarConexao = () => setOnline(navigator.onLine);
    atualizarConexao();
    window.addEventListener('online', atualizarConexao);
    window.addEventListener('offline', atualizarConexao);
    return () => {
      window.removeEventListener('online', atualizarConexao);
      window.removeEventListener('offline', atualizarConexao);
    };
  }, []);

  // Persiste cada alteração de bipagem: se o coletor recarregar, suspender ou
  // perder a aba, o progresso volta intacto no próximo carregamento.
  useEffect(() => {
    if (itens.length === 0) return;
    const quantidades: Record<string, number> = {};
    itens.forEach((item) => {
      if (item.quantidadeBipada > 0) quantidades[item.produtoId] = item.quantidadeBipada;
    });
    setSalvamentoLocalFalhou(!salvarBipagemLocal(chaveBipagemLocal(pedidoId), quantidades));
  }, [itens, pedidoId]);

  // Snapshot dos itens para o resumo de sucesso (nomes e metas antigas)
  // sem depender de closures dentro do polling.
  const itensRef2 = useRef(itens);
  itensRef2.current = itens;

  const concluidoTotalmente = useMemo(() => {
    if (itens.length === 0) return false;
    return itens.every((item) => item.quantidadeBipada >= item.quantidadePedida);
  }, [itens]);

  function alterarQuantidade(produtoId: string, quantidade: number) {
    setItens((atual) =>
      atual.map((item) => (item.produtoId === produtoId ? { ...item, quantidadeBipada: quantidade } : item))
    );
  }

  // Marca/remove uma alteração pendente (total encontrado). null remove.
  function registrarAlteracao(produtoId: string, quantidade: number | null) {
    setAlteracaoSucesso(null);
    setAlteracaoErro(null);
    setAlteracoesPendentes((atual) => {
      const proximas = { ...atual };
      if (quantidade == null) delete proximas[produtoId];
      else proximas[produtoId] = quantidade;
      return proximas;
    });
  }

  // Envia todas as alterações agrupadas num job ALTERAR_QTD_ITENS_SEPARACAO.
  // A partir daqui a tela fica em loading até o ERP confirmar.
  // `posicao` é a linha 1-based no grid do ERP, que ordena os itens
  // somente por nome do produto — o agente a usa como anti-duplicata.
  async function enviarAlteracoes() {
    const pendentes = Object.entries(alteracoesPendentes);
    if (pendentes.length === 0) return;
    const posicoesErp = new Map(
      [...itens]
        .sort((a, b) => collatorNome.compare(a.nome, b.nome))
        .map((item, indice) => [item.produtoId, indice + 1])
    );
    try {
      setErro(null);
      setAlteracaoErro(null);
      setAlteracaoSucesso(null);
      const response = await fetch('/api/separador/alterar-itens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pedidoId: Number(pedidoId),
          itens: pendentes.map(([produtoId, novaQuantidade]) => {
            const item = itens.find((i) => i.produtoId === produtoId);
            return {
              produto: item?.codigoAdm ?? produtoId,
              novaQuantidade,
              posicao: posicoesErp.get(produtoId),
              qtdAtual: item?.quantidadePedida,
            };
          }),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Falha ao enviar as alterações.');
      }
      setAlterandoQuantidade(true);
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : 'Falha ao enviar as alterações.';
      setAlteracaoErro(mensagem);
    }
  }

  // Polling do job de alteração: SUCCESS → recarrega os itens (o ERP já
  // aplicou a nova quantidade, que volta via SALDO) e libera o concluir;
  // FAILED → mostra o erro e mantém as pendências para reenvio.
  useEffect(() => {
    if (!alterandoQuantidade) return;
    let cancelado = false;
    const inicio = Date.now();

    async function verificar() {
      try {
        const resp = await fetch(`/api/separador/alterar-itens?pedidoId=${pedidoId}`, {
          headers: { accept: 'application/json' },
        });
        const data = await resp.json().catch(() => ({}));
        const status = data?.job?.status as string | undefined;
        if (cancelado) return;

        if (status === 'QUEUED' || status === 'RUNNING') {
          if (Date.now() - inicio > 3 * 60 * 1000) {
            setAlterandoQuantidade(false);
            setAlteracaoErro('A alteração demorou demais. Verifique o job no painel e tente de novo.');
            return;
          }
          setTimeout(verificar, 2000);
          return;
        }

        setAlterandoQuantidade(false);
        if (status === 'SUCCESS') {
          const resumo = Object.entries(alteracoesPendentes).map(([produtoId, nova]) => {
            const item = itensRef2.current.find((i) => i.produtoId === produtoId);
            return `${item?.nome ?? produtoId}: ${item?.quantidadePedida ?? '?'} → ${nova}`;
          });
          setAlteracoesPendentes({});
          setAlteracaoErro(null);
          setAlteracaoSucesso(resumo);
          await carregar();
        } else if (status === 'FAILED' || status === 'CANCELLED') {
          setAlteracaoSucesso(null);
          setAlteracaoErro('Não foi possível alterar as quantidades. Tente novamente ou avise o responsável.');
        }
      } catch {
        if (!cancelado) setTimeout(verificar, 3000); // rede instável: tenta de novo
      }
    }

    void verificar();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alterandoQuantidade, pedidoId]);

  // Abre a modal quando a automação inicia; ela permanece aberta
  // exibindo o resultado até o usuário fechar. Se estava minimizada
  // quando o job terminou, reabre para mostrar sucesso/erro.
  useEffect(() => {
    if (alterandoQuantidade) setModalAlteracaoAberta(true);
  }, [alterandoQuantidade]);

  useEffect(() => {
    if (alteracaoSucesso || alteracaoErro) setModalAlteracaoAberta(true);
  }, [alteracaoSucesso, alteracaoErro]);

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
  const totalUnidades = itens.reduce((total, item) => total + item.quantidadePedida, 0);
  const unidadesBipadas = itens.reduce((total, item) => total + Math.min(item.quantidadeBipada, item.quantidadePedida), 0);
  const percentualBipado = totalUnidades > 0 ? Math.min(100, Math.round(unidadesBipadas * 100 / totalUnidades)) : 0;
  return (
    <div className="flex h-full flex-col overflow-hidden">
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
          <h1 className="truncate text-base font-bold text-slate-900">
            Pedido {Number(pedidoId).toLocaleString('pt-BR').replace(/,/g, '.')}
            {resumo?.separacaoId ? (
              <span className="font-medium text-slate-500"> · Sep. #{resumo.separacaoId}</span>
            ) : null}
          </h1>
          <p className="truncate text-sm font-semibold text-slate-700">Separador: {user?.nome || '—'}</p>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-sm font-medium text-slate-700">Progresso: {itens.filter((item) => item.quantidadeBipada >= item.quantidadePedida).length}/{itens.length} itens</p>
            <div className="flex shrink-0 items-center gap-1.5" aria-label={`${percentualBipado}% das unidades bipadas`}>
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${percentualBipado}%` }} /></div>
              <span className="text-xs font-bold text-blue-700">{percentualBipado}%</span>
            </div>
          </div>
          {resumo ? (
            <>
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
        {!online || salvamentoLocalFalhou ? (
          <div role="status" className="mb-3 shrink-0 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
            {salvamentoLocalFalhou
              ? 'Não foi possível salvar os itens neste aparelho. Mantenha a tela aberta até recuperar a conexão.'
              : 'Sem internet. Os itens bipados estão salvos neste aparelho; conclua quando a conexão voltar.'}
          </div>
        ) : null}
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
            alteracoesPendentes={alteracoesPendentes}
            onRegistrarAlteracao={registrarAlteracao}
            onEnviarAlteracoes={enviarAlteracoes}
            alterandoQuantidade={alterandoQuantidade}
          />
        )}
      </div>

      {/* Ícone flutuante: reabre a modal/painel da alteração — spinner
          enquanto o job roda, check/alerta com o último resultado. */}
      {!modalAlteracaoAberta && (alterandoQuantidade || alteracaoSucesso || alteracaoErro) ? (
        <button
          type="button"
          onClick={() => setModalAlteracaoAberta(true)}
          className={cn(
            'fixed bottom-20 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border bg-white shadow-lg',
            alterandoQuantidade
              ? 'border-primary/20 text-primary'
              : alteracaoSucesso
                ? 'border-emerald-200 text-emerald-500'
                : 'border-rose-200 text-rose-500'
          )}
          title="Alteração de quantidades"
          aria-label="Ver alteração de quantidades"
        >
          {alterandoQuantidade ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : alteracaoSucesso ? (
            <CheckCircle2 className="h-6 w-6" />
          ) : (
            <AlertCircle className="h-6 w-6" />
          )}
        </button>
      ) : null}

      {/* Modal do job ALTERAR_QTD_ITENS_SEPARACAO: progresso + resultado. */}
      {modalAlteracaoAberta && (alterandoQuantidade || alteracaoSucesso || alteracaoErro) ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-label="Alteração de quantidades"
          >
            <div className="flex items-start justify-between">
              <p className="text-sm font-bold text-slate-800">
                {alterandoQuantidade
                  ? 'Alterando quantidades no ERP'
                  : alteracaoSucesso
                    ? 'Quantidades atualizadas no ERP'
                    : 'Falha na alteração de quantidades'}
              </p>
              <button
                type="button"
                onClick={() => setModalAlteracaoAberta(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                title={alterandoQuantidade ? 'Minimizar' : 'Fechar'}
                aria-label={alterandoQuantidade ? 'Minimizar' : 'Fechar'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex flex-col items-center gap-3">
              {alterandoQuantidade ? (
                <>
                  <Loader2 className="h-10 w-10 animate-spin text-primary" />
                  <p className="text-center text-xs text-slate-400">
                    Aguarde a confirmação da automação. Você pode minimizar e
                    continuar visualizando a separação.
                  </p>
                </>
              ) : alteracaoSucesso ? (
                <>
                  <CheckCircle2 className="h-10 w-10 text-emerald-500" />
                  <ul className="w-full space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                    {alteracaoSucesso.map((linha) => (
                      <li key={linha}>{linha}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <AlertCircle className="h-10 w-10 text-rose-500" />
                  <p className="w-full rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-xs font-medium text-rose-700">
                    {alteracaoErro}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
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
        <title>{`Pedido ${Number(pedidoId).toLocaleString('pt-BR').replace(/,/g, '.')} - Separa+`}</title>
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
