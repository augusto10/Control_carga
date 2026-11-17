import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Keyboard,
  Minus,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { ItemBipagem } from '@/types/bipagem';

interface BipagemSequencialProps {
  itens: ItemBipagem[];
  onAlterarQuantidade: (produtoId: string, quantidade: number) => void;
  onConcluir: () => void;
  concluindo: boolean;
}

function normalizarCodigo(valor: string) {
  return valor.trim().replace(/\s+/g, '');
}

function encontrarItemPeloCodigo(itens: ItemBipagem[], codigoLido: string) {
  const codigo = normalizarCodigo(codigoLido);
  if (!codigo) return null;

  return (
    itens.find((item) => item.codigoBarras && normalizarCodigo(item.codigoBarras) === codigo) ||
    itens.find((item) => item.codigosBarras?.some((c) => normalizarCodigo(c) === codigo)) ||
    itens.find(
      (item) =>
        item.codigoBarrasCaixaFechada &&
        normalizarCodigo(item.codigoBarrasCaixaFechada) === codigo
    ) ||
    itens.find((item) => item.codigo && normalizarCodigo(item.codigo) === codigo) ||
    itens.find((item) => normalizarCodigo(item.produtoId) === codigo) ||
    null
  );
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base' });

// Ordem do percurso de separação: marca (vazios por último) e desempate
// alfabético pelo nome do produto.
function ordenarItens(itens: ItemBipagem[]) {
  return [...itens].sort(
    (a, b) =>
      collator.compare(a.marca?.trim() || '￿', b.marca?.trim() || '￿') ||
      collator.compare(a.nome, b.nome) ||
      a.produtoId.localeCompare(b.produtoId)
  );
}

const FLASH_MS = 800;
const AUTO_AVANCO_MS = 700;

export function BipagemSequencial({ itens, onAlterarQuantidade, onConcluir, concluindo }: BipagemSequencialProps) {
  const itensOrdenados = useMemo(() => ordenarItens(itens), [itens]);

  // Navegação por produtoId (não por índice): o re-sort ao chegar a marca do
  // catálogo não rouba o card em foco.
  const [atualId, setAtualId] = useState<string | null>(null);
  const [bufferLeitura, setBufferLeitura] = useState('');
  const [codigoManual, setCodigoManual] = useState('');
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro' | 'info'; mensagem: string } | null>(null);
  // Input manual colapsável: o coletor não tem teclado físico e o teclado
  // virtual ocupa metade da tela — o campo só aparece quando solicitado.
  const [campoManualAberto, setCampoManualAberto] = useState(false);
  // Flash verde no card ao bipar com sucesso.
  const [flashId, setFlashId] = useState<string | null>(null);
  // Itens cuja quantidade foi ajustada manualmente (−/+): marcados no resumo.
  const [alterados, setAlterados] = useState<Set<string>>(new Set());
  // Bottom sheet de revisão aberto pelo botão Concluir.
  const [revisaoAberta, setRevisaoAberta] = useState(false);
  const [revisaoVisivel, setRevisaoVisivel] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const feedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const avancoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itensRef = useRef(itens);
  itensRef.current = itens;
  // Posição X do toque inicial para o gesto de swipe entre produtos.
  const swipeXRef = useRef<number | null>(null);

  function metaDoItem(item: ItemBipagem) {
    return item.quantidadePedida;
  }

  function statusDoItem(item: ItemBipagem): 'pendente' | 'incompleto' | 'completo' {
    if (item.quantidadeBipada >= metaDoItem(item)) return 'completo';
    return item.quantidadeBipada > 0 ? 'incompleto' : 'pendente';
  }

  function variantDoStatus(
    status: 'pendente' | 'incompleto' | 'completo'
  ): 'success' | 'warning' | 'danger' {
    if (status === 'completo') return 'success';
    if (status === 'incompleto') return 'warning';
    return 'danger';
  }

  const indiceAtual = useMemo(() => {
    const direto = itensOrdenados.findIndex((i) => i.produtoId === atualId);
    if (direto >= 0) return direto;
    const pendente = itensOrdenados.findIndex((i) => statusDoItem(i) !== 'completo');
    return pendente >= 0 ? pendente : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itensOrdenados, atualId]);

  const itemAtual = itensOrdenados[indiceAtual] ?? null;

  const totalPedido = itens.reduce((soma, item) => soma + metaDoItem(item), 0);
  const totalBipado = itens.reduce(
    (soma, item) => soma + Math.min(item.quantidadeBipada, metaDoItem(item)),
    0
  );
  const concluidoTotalmente = totalPedido > 0 && totalBipado >= totalPedido;

  const totais = useMemo(() => {
    let completos = 0;
    let incompletos = 0;
    let pendentes = 0;
    itensOrdenados.forEach((item) => {
      const status = statusDoItem(item);
      if (status === 'completo') completos += 1;
      else if (status === 'incompleto') incompletos += 1;
      else pendentes += 1;
    });
    return { completos, incompletos, pendentes };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itensOrdenados]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(
    () => () => {
      if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
      if (avancoTimeoutRef.current) clearTimeout(avancoTimeoutRef.current);
    },
    []
  );

  // Confirmação háptica: o separador bipa olhando a caixa, não a tela.
  // Curta = sucesso; dupla = erro. No-op fora de Android.
  function vibrar(padrao: number | number[]) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(padrao);
    }
  }

  function dispararFeedback(tipo: 'sucesso' | 'erro' | 'info', mensagem: string) {
    if (tipo === 'sucesso') vibrar(50);
    else if (tipo === 'erro') vibrar([80, 40, 80]);
    setFeedback({ tipo, mensagem });
    if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
    feedbackTimeoutRef.current = setTimeout(() => setFeedback(null), 3000);
  }

  function dispararFlash(produtoId: string) {
    setFlashId(produtoId);
    if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
    flashTimeoutRef.current = setTimeout(() => setFlashId(null), FLASH_MS);
  }

  // Após completar a meta do item, avança sozinho para o próximo pendente
  // seguindo a ordem marca → nome.
  function agendarAutoAvanco(produtoIdConcluido: string) {
    if (avancoTimeoutRef.current) clearTimeout(avancoTimeoutRef.current);
    avancoTimeoutRef.current = setTimeout(() => {
      const ordenados = ordenarItens(itensRef.current);
      const idx = ordenados.findIndex((i) => i.produtoId === produtoIdConcluido);
      const sequencia = [...ordenados.slice(idx + 1), ...ordenados.slice(0, idx + 1)];
      const proximo = sequencia.find(
        (i) => i.produtoId !== produtoIdConcluido && i.quantidadeBipada < metaDoItem(i)
      );
      if (proximo) setAtualId(proximo.produtoId);
    }, AUTO_AVANCO_MS);
  }

  // Bipagem direta: +1 no item (ou a quantidade da caixa fechada quando o
  // código bipado é o da caixa), navega até ele e pisca o card. Sem modal.
  function processarLeitura(codigoLido: string) {
    const item = encontrarItemPeloCodigo(itens, codigoLido);

    if (!item) {
      dispararFeedback('erro', `Código "${codigoLido}" não pertence a este pedido.`);
      return;
    }

    const meta = metaDoItem(item);
    if (item.quantidadeBipada >= meta) {
      dispararFeedback('erro', `${item.nome}: quantidade já completa (${meta}/${meta}).`);
      setAtualId(item.produtoId);
      return;
    }

    const ehCaixa =
      item.codigoBarrasCaixaFechada != null &&
      normalizarCodigo(item.codigoBarrasCaixaFechada) === normalizarCodigo(codigoLido) &&
      (item.quantidadeCaixaFechada ?? 0) > 1;
    const incremento = ehCaixa ? (item.quantidadeCaixaFechada as number) : 1;

    // Controle: a caixa fechada só pode ser bipada quando a quantidade dela
    // cabe no restante do pedido. Ex.: pedido 25 un e caixa de 100 un —
    // o separador precisa bipar as unidades, não a caixa.
    if (ehCaixa && item.quantidadeBipada + incremento > meta) {
      dispararFeedback(
        'erro',
        `${item.nome}: caixa de ${incremento} un excede o restante (${meta - item.quantidadeBipada}/${meta}). Bipe as unidades.`
      );
      setAtualId(item.produtoId);
      return;
    }

    const novaQuantidade = item.quantidadeBipada + incremento;
    onAlterarQuantidade(item.produtoId, novaQuantidade);
    setAtualId(item.produtoId);
    dispararFlash(item.produtoId);
    dispararFeedback(
      'sucesso',
      `${item.nome}: ${novaQuantidade}/${meta}${ehCaixa ? ' (caixa)' : ''}`
    );

    if (novaQuantidade >= meta) agendarAutoAvanco(item.produtoId);
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const valor = bufferLeitura.trim();
    setBufferLeitura('');
    if (!valor) return;
    processarLeitura(valor);
  }

  function handleManualSubmit() {
    const valor = codigoManual.trim();
    if (!valor) return;
    processarLeitura(valor);
    setCodigoManual('');
  }

  function ajustarManual(item: ItemBipagem, delta: number) {
    const novaQuantidade = Math.max(0, Math.min(metaDoItem(item), item.quantidadeBipada + delta));
    if (novaQuantidade === item.quantidadeBipada) return;
    onAlterarQuantidade(item.produtoId, novaQuantidade);
    setAlterados((atual) => new Set(atual).add(item.produtoId));
  }

  function navegar(delta: number) {
    const proximo = itensOrdenados[indiceAtual + delta];
    if (proximo) setAtualId(proximo.produtoId);
  }

  function abrirRevisao() {
    setRevisaoAberta(true);
    requestAnimationFrame(() => setRevisaoVisivel(true));
  }

  function fecharRevisao() {
    setRevisaoVisivel(false);
    setTimeout(() => setRevisaoAberta(false), 300);
  }

  // Mantém o foco no input invisível (bipador), mas sem roubar o foco quando o
  // usuário está digitando no campo manual ou em outro campo de texto.
  function manterFocoNoBipador() {
    setTimeout(() => {
      const ativo = document.activeElement;
      const focoEmOutroCampo =
        ativo instanceof HTMLInputElement || ativo instanceof HTMLTextAreaElement;
      if (!focoEmOutroCampo) inputRef.current?.focus();
    }, 150);
  }

  const metaAtual = itemAtual ? metaDoItem(itemAtual) : 0;
  const statusAtual = itemAtual ? statusDoItem(itemAtual) : 'pendente';
  const completoAtual = statusAtual === 'completo';
  const progressoItem =
    itemAtual && metaAtual > 0
      ? Math.min(100, Math.round((itemAtual.quantidadeBipada / metaAtual) * 100))
      : 0;
  const codigoBarrasProduto = itemAtual?.codigoBarrasProduto || itemAtual?.codigoBarras;

  return (
    <div className="space-y-3">
      {/* Input invisível sempre focado, captura o bipador (teclado + Enter) */}
      <input
        ref={inputRef}
        value={bufferLeitura}
        onChange={(event) => setBufferLeitura(event.target.value)}
        onKeyDown={handleInputKeyDown}
        onBlur={manterFocoNoBipador}
        className="sr-only"
        autoComplete="off"
      />

      {/* Navegação sequencial: um produto por vez */}
      {itemAtual ? (
        <div className="space-y-2">
          {/* Progresso geral do pedido — sempre visível sem custo de altura */}
          <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                concluidoTotalmente ? 'bg-emerald-500' : 'bg-primary'
              )}
              style={{
                width: `${totalPedido > 0 ? Math.min(100, Math.round((totalBipado / totalPedido) * 100)) : 0}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => navegar(-1)}
              disabled={indiceAtual <= 0}
              aria-label="Produto anterior"
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm disabled:opacity-40"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="text-center">
              <p className="text-xs font-semibold text-slate-500">
                Produto {indiceAtual + 1} de {itensOrdenados.length}
              </p>
              {itemAtual.marca ? (
                <p className="text-[11px] font-bold uppercase tracking-wide text-primary">
                  {itemAtual.marca}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => navegar(1)}
              disabled={indiceAtual >= itensOrdenados.length - 1}
              aria-label="Próximo produto"
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm disabled:opacity-40"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div
            onTouchStart={(event) => {
              swipeXRef.current = event.touches[0].clientX;
            }}
            onTouchEnd={(event) => {
              const inicio = swipeXRef.current;
              swipeXRef.current = null;
              if (inicio == null) return;
              const deslocamento = event.changedTouches[0].clientX - inicio;
              if (Math.abs(deslocamento) >= 50) navegar(deslocamento < 0 ? 1 : -1);
            }}
            className={cn(
              'rounded-3xl border bg-white p-4 shadow-sm transition-colors duration-300',
              flashId === itemAtual.produtoId
                ? 'border-emerald-300 bg-emerald-50 ring-2 ring-emerald-300'
                : completoAtual
                  ? 'border-emerald-200'
                  : 'border-slate-200'
            )}
          >
            <div className="flex h-52 w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-100 bg-slate-50">
              {itemAtual.imagemUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={itemAtual.imagemUrl}
                  alt={itemAtual.nome}
                  className="h-full w-full object-contain"
                />
              ) : (
                <Package className="h-14 w-14 text-slate-300" />
              )}
            </div>

            <div className="mt-3 flex items-start justify-between gap-3">
              <p className="min-w-0 flex-1 text-sm font-bold text-slate-900">{itemAtual.nome}</p>
              <Badge variant={variantDoStatus(statusAtual)}>
                {statusAtual === 'completo'
                  ? 'Completo'
                  : statusAtual === 'incompleto'
                    ? 'Incompleto'
                    : 'Pendente'}
              </Badge>
            </div>

            <div className="mt-2 space-y-0.5 text-xs text-slate-500">
              <p>
                <span className="font-semibold">Código Adm.:</span>{' '}
                {itemAtual.codigoAdm || itemAtual.codigo || itemAtual.codigoBarras || itemAtual.produtoId}
              </p>
              {codigoBarrasProduto ? (
                <p className="break-all">
                  <span className="font-semibold">Código de Barras:</span> {codigoBarrasProduto}
                </p>
              ) : null}
              {itemAtual.codigoBarrasCaixaFechada ? (
                <p className="break-all">
                  <span className="font-semibold">Código da Caixa:</span> {itemAtual.codigoBarrasCaixaFechada}
                  {itemAtual.quantidadeCaixaFechada ? ` · ${itemAtual.quantidadeCaixaFechada} un` : ''}
                </p>
              ) : null}
            </div>

            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full border border-slate-200 bg-slate-100">
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  completoAtual ? 'bg-emerald-500' : 'bg-primary'
                )}
                style={{ width: `${progressoItem}%` }}
              />
            </div>

            <div className="mt-3 flex items-center justify-center gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => ajustarManual(itemAtual, -1)}
                  disabled={itemAtual.quantidadeBipada <= 0}
                  aria-label="Diminuir quantidade"
                  className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 text-slate-600 disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-20 whitespace-nowrap text-center text-sm font-semibold text-slate-900">
                  {itemAtual.quantidadeBipada} / {metaAtual}
                </span>
                <button
                  type="button"
                  onClick={() => ajustarManual(itemAtual, 1)}
                  disabled={itemAtual.quantidadeBipada >= metaAtual}
                  aria-label="Aumentar quantidade"
                  className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 text-slate-600 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Bipagem manual: fallback colapsável — o coletor não tem
                teclado físico e o teclado virtual cobre metade da tela */}
            <div className="mt-3 border-t border-slate-100 pt-3">
              {campoManualAberto ? (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      autoFocus
                      value={codigoManual}
                      onChange={(event) => setCodigoManual(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleManualSubmit();
                        }
                      }}
                      placeholder="Digitar código"
                      inputMode="numeric"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-primary focus:bg-white"
                    />
                  </div>
                  <Button
                    size="lg"
                    onClick={handleManualSubmit}
                    className="h-11 px-5"
                    iconLeft={<Barcode className="h-5 w-5" />}
                  >
                    Bipar
                  </Button>
                  <button
                    type="button"
                    onClick={() => setCampoManualAberto(false)}
                    aria-label="Fechar digitação manual"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-400"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCampoManualAberto(true)}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 text-xs font-semibold text-slate-500"
                >
                  <Keyboard className="h-4 w-4" />
                  Digitar código
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Barra fixa: placeholder de alterar qtd. + abre a revisão */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-slate-200 bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:left-20">
        <button
          type="button"
          onClick={() => dispararFeedback('info', 'Alteração de quantidade via automação — em breve.')}
          aria-label="Alterar quantidade (em breve)"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 text-slate-400"
        >
          <SlidersHorizontal className="h-5 w-5" />
        </button>
        <Button
          size="lg"
          className="h-12 w-full"
          onClick={abrirRevisao}
          iconLeft={<CheckCircle2 className="h-4 w-4" />}
        >
          Concluir Separação
        </Button>
      </div>

      {/* Toast fixo acima da barra de ações: visível sem scroll, não
          depende da altura da página nem do header do projeto */}
      {feedback ? (
        <div
          role="status"
          className={cn(
            'fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg md:left-24',
            feedback.tipo === 'sucesso'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : feedback.tipo === 'erro'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600'
          )}
        >
          {feedback.tipo === 'sucesso' ? (
            <CheckCircle2 className="h-5 w-5 shrink-0" />
          ) : feedback.tipo === 'erro' ? (
            <X className="h-5 w-5 shrink-0" />
          ) : (
            <Info className="h-5 w-5 shrink-0" />
          )}
          {feedback.mensagem}
        </div>
      ) : null}

      {/* Bottom sheet de revisão: sobe ao clicar em Concluir */}
      {revisaoAberta ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50"
          onClick={fecharRevisao}
        >
          <div
            className={cn(
              'flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-xl transition-transform duration-300 ease-out',
              revisaoVisivel ? 'translate-y-0' : 'translate-y-full'
            )}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Revisão da separação"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="text-sm font-bold text-slate-800">Revisão da separação</h2>
              <button
                type="button"
                onClick={fecharRevisao}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                title="Voltar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-1.5 px-5 pt-3 text-[10px] font-semibold">
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                {totais.completos} completos
              </span>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">
                {totais.incompletos} incompletos
              </span>
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">
                {totais.pendentes} pendentes
              </span>
            </div>

            <ul className="mt-2 flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
              {itensOrdenados.map((item) => {
                const status = statusDoItem(item);
                const alterado = alterados.has(item.produtoId);
                return (
                  <li key={item.produtoId}>
                    <button
                      type="button"
                      onClick={() => {
                        setAtualId(item.produtoId);
                        fecharRevisao();
                      }}
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-slate-700">{item.nome}</p>
                        <p className="text-[10px] text-slate-400">
                          {item.quantidadeBipada}/{metaDoItem(item)}
                          {alterado ? ' · alterado manualmente' : ''}
                        </p>
                      </div>
                      <Badge variant={variantDoStatus(status)}>
                        {status === 'completo'
                          ? 'Completo'
                          : status === 'incompleto'
                            ? 'Incompleto'
                            : 'Pendente'}
                      </Badge>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex gap-2 border-t border-slate-100 p-4">
              <button
                type="button"
                onClick={fecharRevisao}
                className="h-12 flex-1 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Continuar separando
              </button>
              <Button
                size="lg"
                className="h-12 flex-1"
                onClick={onConcluir}
                loading={concluindo}
                disabled={!concluidoTotalmente}
                iconLeft={<CheckCircle2 className="h-4 w-4" />}
                title={
                  concluidoTotalmente
                    ? undefined
                    : `Bipados ${totalBipado}/${totalPedido} — bipe todos os itens para concluir`
                }
              >
                Confirmar
              </Button>
            </div>
            {!concluidoTotalmente ? (
              <p className="border-t border-slate-50 px-4 pb-3 pt-2 text-center text-[11px] text-slate-400">
                {totalBipado}/{totalPedido} bipados — conclua todos os itens para confirmar
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
