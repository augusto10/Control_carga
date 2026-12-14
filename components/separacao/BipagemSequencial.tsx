import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Keyboard,
  List,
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
  const [codigoManual, setCodigoManual] = useState('');
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro' | 'info'; mensagem: string } | null>(null);
  // Input manual colapsável: o coletor não tem teclado físico e o teclado
  // virtual ocupa metade da tela — o campo só aparece quando solicitado.
  const [campoManualAberto, setCampoManualAberto] = useState(false);
  const [visualizacaoLista, setVisualizacaoLista] = useState(false);
  const [leitorAtivo, setLeitorAtivo] = useState(true);
  const [diagnosticoLeitor, setDiagnosticoLeitor] = useState({ teclas: 0, texto: 0, ultimo: 'aguardando' });
  const campoManualAbertoRef = useRef(false);
  campoManualAbertoRef.current = campoManualAberto;
  // Flash verde no card ao bipar com sucesso.
  const [flashId, setFlashId] = useState<string | null>(null);
  // Itens cuja quantidade foi ajustada manualmente (−/+): marcados no resumo.
  const [alterados, setAlterados] = useState<Set<string>>(new Set());
  // Bottom sheet de revisão aberto pelo botão Concluir.
  const [revisaoAberta, setRevisaoAberta] = useState(false);
  const [confirmandoFaltas, setConfirmandoFaltas] = useState(false);
  const [revisaoVisivel, setRevisaoVisivel] = useState(false);
  const [imagemExpandida, setImagemExpandida] = useState(false);

  // Buffer do wedge do scanner em ref: não precisa de input focado, então o
  // teclado virtual nunca abre no Android.
  const bufferLeituraRef = useRef('');
  const scannerInputRef = useRef<HTMLInputElement | null>(null);
  const scannerInputValueRef = useRef('');
  const scannerIdleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const concluirLeituraRef = useRef<() => void>(() => {});
  const processarLeituraRef = useRef<(codigo: string) => void>(() => {});
  const audioRef = useRef<AudioContext | null>(null);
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

  // Captura global do scanner (keyboard wedge): os caracteres chegam como
  // keydown no document mesmo sem elemento focado. Ignora quando um campo
  // real está focado (ex.: código manual) para não competir com a digitação.
  useEffect(() => {
    scannerInputRef.current?.focus({ preventScroll: true });
    function handleScannerKeyDown(event: KeyboardEvent) {
      const alvo = event.target;
      if (
        (alvo instanceof HTMLInputElement && alvo.dataset.manualBarcode === 'true') ||
        alvo instanceof HTMLTextAreaElement ||
        (alvo instanceof HTMLElement && alvo.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        setDiagnosticoLeitor(atual => ({ ...atual, ultimo: event.key }));
        if (!bufferLeituraRef.current && !scannerInputValueRef.current) return;
        // Impede que o Enter do wedge re-ative um botão focado (ex.: "+").
        event.preventDefault();
        concluirLeituraRef.current();
        return;
      }
      if (
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        // Uma leitura começando com botão focado (após toque em "+", "Concluir"
        // etc.) remove o foco dele — sem isso, o sufixo Enter do wedge ou um
        // espaço no código re-executariam o clique do botão.
        if (alvo instanceof HTMLButtonElement) alvo.blur();
        bufferLeituraRef.current += event.key;
        setDiagnosticoLeitor(atual => ({ ...atual, teclas: atual.teclas + 1, ultimo: 'tecla' }));
        if (scannerIdleRef.current) clearTimeout(scannerIdleRef.current);
        scannerIdleRef.current = setTimeout(() => concluirLeituraRef.current(), 400);
      }
    }
    document.addEventListener('keydown', handleScannerKeyDown, true);
    return () => document.removeEventListener('keydown', handleScannerKeyDown, true);
  }, []);

  function concluirEntradaScanner() {
    if (scannerIdleRef.current) clearTimeout(scannerIdleRef.current);
    scannerIdleRef.current = null;
    const codigo = (scannerInputValueRef.current || bufferLeituraRef.current).trim();
    scannerInputValueRef.current = '';
    bufferLeituraRef.current = '';
    if (scannerInputRef.current) scannerInputRef.current.value = '';
    if (codigo) processarLeituraRef.current(codigo);
    scannerInputRef.current?.focus({ preventScroll: true });
  }
  concluirLeituraRef.current = concluirEntradaScanner;

  function focarLeitor() {
    if (!campoManualAbertoRef.current) scannerInputRef.current?.focus({ preventScroll: true });
  }

  useEffect(
    () => () => {
      if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
      if (avancoTimeoutRef.current) clearTimeout(avancoTimeoutRef.current);
      if (scannerIdleRef.current) clearTimeout(scannerIdleRef.current);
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

  // Confirmação sonora via Web Audio: beep agudo duplo no sucesso, buzzer
  // grave no erro. Sem arquivos de áudio — funciona offline no coletor.
  // O AudioContext é criado na primeira interação (gesto do usuário), então
  // não esbarra na política de autoplay do navegador.
  function tocarSom(tipo: 'sucesso' | 'erro') {
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return;
      audioRef.current ??= new Ctor();
      const ctx = audioRef.current;
      if (ctx.state === 'suspended') void ctx.resume();

      const notas: Array<{ freq: number; inicio: number; duracao: number; tipo: OscillatorType }> =
        tipo === 'sucesso'
          ? [
              { freq: 1046, inicio: 0, duracao: 0.08, tipo: 'sine' },
              { freq: 1568, inicio: 0.09, duracao: 0.1, tipo: 'sine' },
            ]
          : [{ freq: 196, inicio: 0, duracao: 0.25, tipo: 'square' }];

      notas.forEach(({ freq, inicio, duracao, tipo: tipoOnda }) => {
        const osc = ctx.createOscillator();
        const ganho = ctx.createGain();
        const t0 = ctx.currentTime + inicio;
        osc.type = tipoOnda;
        osc.frequency.value = freq;
        // Envelope curto evita o "clique" no início/fim do tom.
        ganho.gain.setValueAtTime(0.0001, t0);
        ganho.gain.exponentialRampToValueAtTime(0.3, t0 + 0.01);
        ganho.gain.exponentialRampToValueAtTime(0.0001, t0 + duracao);
        osc.connect(ganho).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + duracao + 0.02);
      });
    } catch {
      // Audio indisponível (política do navegador, WebView antiga): o feedback
      // visual/háptico já cobre a confirmação — não interrompe a bipagem.
    }
  }

  function dispararFeedback(tipo: 'sucesso' | 'erro' | 'info', mensagem: string) {
    if (tipo === 'sucesso') {
      vibrar(50);
      tocarSom('sucesso');
    } else if (tipo === 'erro') {
      vibrar([80, 40, 80]);
      tocarSom('erro');
    }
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

  // Mantém a referência sempre apontando para o processarLeitura mais recente
  // (o listener de keydown do scanner é registrado uma única vez).
  processarLeituraRef.current = processarLeitura;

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
    setConfirmandoFaltas(false);
    setRevisaoVisivel(false);
    setTimeout(() => { setRevisaoAberta(false); scannerInputRef.current?.focus({ preventScroll: true }); }, 300);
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
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <input
        ref={scannerInputRef}
        aria-label="Leitor de codigo de barras"
        inputMode="numeric"
        autoComplete="off"
        className="absolute left-0 top-0 h-11 w-full border-0 bg-transparent text-transparent caret-transparent outline-none pointer-events-none"
        onFocus={() => {
          setLeitorAtivo(true);
          setDiagnosticoLeitor(atual => ({ ...atual, ultimo: 'foco' }));
          const teclado = (navigator as Navigator & { virtualKeyboard?: { hide: () => void } }).virtualKeyboard;
          if (teclado) requestAnimationFrame(() => teclado.hide());
        }}
        onBlur={() => { setLeitorAtivo(false); setDiagnosticoLeitor(atual => ({ ...atual, ultimo: 'sem foco' })); }}
        onChange={event => {
          scannerInputValueRef.current = event.target.value;
          setDiagnosticoLeitor(atual => ({ ...atual, texto: atual.texto + 1, ultimo: 'texto' }));
          if (scannerIdleRef.current) clearTimeout(scannerIdleRef.current);
          scannerIdleRef.current = setTimeout(concluirEntradaScanner, 400);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            concluirEntradaScanner();
          }
        }}
      />
      {/* Navegação sequencial: um produto por vez */}
      {itemAtual ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {/* Progresso geral do pedido — sempre visível sem custo de altura */}
          <div className="h-1 w-full shrink-0 overflow-hidden rounded-full bg-slate-100">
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

          <div className="flex shrink-0 items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">{totais.completos} de {itensOrdenados.length} produtos completos</span>
            {!leitorAtivo && !campoManualAberto && <button type="button" onClick={() => scannerInputRef.current?.focus({ preventScroll: true })} className="rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">Ativar leitor</button>}
            <button type="button" data-view-switch onPointerDown={event => event.preventDefault()} onClick={() => setVisualizacaoLista(atual => !atual)} className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700" aria-pressed={visualizacaoLista}>
              {visualizacaoLista ? <Package className="h-4 w-4" /> : <List className="h-4 w-4" />}
              {visualizacaoLista ? 'Ver produto' : 'Ver lista'}
            </button>
          </div>
          <p role="status" className="shrink-0 text-[10px] text-slate-500">Leitor: {leitorAtivo ? 'foco ativo' : 'sem foco'} · teclas {diagnosticoLeitor.teclas} · texto {diagnosticoLeitor.texto} · último {diagnosticoLeitor.ultimo}</p>

          {visualizacaoLista && <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-slate-200 bg-white pb-24">
            {itensOrdenados.map(item => {
              const completo = item.quantidadeBipada >= item.quantidadePedida;
              return <button key={item.produtoId} type="button" data-view-switch onPointerDown={event => event.preventDefault()} onClick={() => { setAtualId(item.produtoId); setVisualizacaoLista(false); }} className={cn('flex w-full items-center gap-3 border-b border-slate-100 p-3 text-left', flashId === item.produtoId && 'bg-emerald-50')}>
                {item.imagemUrl ? <img src={item.imagemUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg object-contain" /> : <Package className="h-8 w-8 shrink-0 text-slate-300" />}
                <span className="min-w-0 flex-1"><span className="block truncate text-xs text-slate-500">{item.marca || 'Sem marca'}</span><span className="block text-sm font-semibold text-slate-800">{item.nome}</span></span>
                <span className={cn('shrink-0 rounded-lg px-2 py-1 text-xs font-bold', completo ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800')}>{item.quantidadeBipada}/{item.quantidadePedida}</span>
              </button>;
            })}
          </div>}

          <div className={cn('shrink-0 items-center justify-between', visualizacaoLista ? 'hidden' : 'flex')}>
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
              visualizacaoLista ? 'hidden' : 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border bg-white p-3 shadow-sm transition-colors duration-300',
              flashId === itemAtual.produtoId
                ? 'border-emerald-300 bg-emerald-50 ring-2 ring-emerald-300'
                : completoAtual
                  ? 'border-emerald-200'
                  : 'border-slate-200'
            )}
          >
            {/* Imagem elástica: absorve a altura disponível do card.
                Clicável quando existe imagem — abre lightbox para conferir
                detalhes do produto sem depender do tamanho reduzido. */}
            <div
              role={itemAtual.imagemUrl ? 'button' : undefined}
              aria-label={itemAtual.imagemUrl ? `Ampliar foto de ${itemAtual.nome}` : undefined}
              onClick={() => {
                if (itemAtual.imagemUrl) setImagemExpandida(true);
              }}
              className={cn(
                'flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-2xl border border-slate-100 bg-slate-50',
                itemAtual.imagemUrl && 'cursor-zoom-in'
              )}
            >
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

            <div className="mt-2 flex shrink-0 items-start justify-between gap-3">
              <p className="min-w-0 flex-1 text-sm font-bold text-slate-900">{itemAtual.nome}</p>
              <Badge variant={variantDoStatus(statusAtual)}>
                {statusAtual === 'completo'
                  ? 'Completo'
                  : statusAtual === 'incompleto'
                    ? 'Incompleto'
                    : 'Pendente'}
              </Badge>
            </div>

            <div className="mt-2 shrink-0 space-y-0.5 text-xs text-slate-500">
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

            <div className="mt-2 h-1.5 w-full shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100">
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  completoAtual ? 'bg-emerald-500' : 'bg-primary'
                )}
                style={{ width: `${progressoItem}%` }}
              />
            </div>

            <div className="mt-2 flex shrink-0 items-center justify-center gap-3">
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
            <div className="mt-2 shrink-0 border-t border-slate-100 pt-2">
              {campoManualAberto ? (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      data-manual-barcode="true"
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
                    onClick={() => { campoManualAbertoRef.current = false; setCampoManualAberto(false); setTimeout(focarLeitor, 0); }}
                    aria-label="Fechar digitação manual"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-400"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => { campoManualAbertoRef.current = true; setCampoManualAberto(true); }}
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

      {/* Lightbox da foto do produto: detalhe quando a imagem do card
          está reduzida. Toque no fundo ou no X fecha. */}
      {imagemExpandida && itemAtual?.imagemUrl ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/90 p-4"
          onClick={() => setImagemExpandida(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`Foto ampliada de ${itemAtual.nome}`}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setImagemExpandida(false);
            }}
            aria-label="Fechar foto ampliada"
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white"
          >
            <X className="h-6 w-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={itemAtual.imagemUrl}
            alt={itemAtual.nome}
            className="max-h-full max-w-full object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      ) : null}

      {/* Barra fixa: placeholder de alterar qtd. + abre a revisão */}
      {/* pb fixo: env(safe-area-inset-bottom) é descartado por WebViews
          antigas, o que invalidaria a declaração inteira */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-slate-200 bg-white px-3 pb-3 pt-3 md:left-20">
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
            'fixed inset-x-4 bottom-[5.5rem] z-50 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg md:left-24',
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

            {!concluidoTotalmente && confirmandoFaltas && <div role="alertdialog" aria-label="Confirmar itens faltantes" className="mx-4 mt-3 animate-pulse rounded-xl border-2 border-rose-600 bg-rose-100 p-4 text-base text-rose-950 motion-reduce:animate-none">
              <p className="text-lg font-extrabold">Atenção: faltam {totalPedido - totalBipado} unidades em {totais.incompletos + totais.pendentes} produtos!</p>
              <p className="mt-2 font-semibold">Deseja finalizar a separação com esses itens faltando?</p>
            </div>}
            <div className="flex gap-2 border-t border-slate-100 p-4">
              <button
                type="button"
                onClick={fecharRevisao}
                className={cn('h-12 flex-1 rounded-xl border text-sm font-bold', !concluidoTotalmente && confirmandoFaltas ? 'border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}
              >
                Continuar separando
              </button>
              <Button
                size="lg"
                className={cn('h-12 flex-1', !concluidoTotalmente && confirmandoFaltas && '!bg-rose-600 !text-white hover:!bg-rose-700')}
                onClick={() => {
                  if (!concluidoTotalmente && !confirmandoFaltas) {
                    tocarSom('erro');
                    vibrar([80, 40, 80]);
                    setConfirmandoFaltas(true);
                    return;
                  }
                  onConcluir();
                }}
                loading={concluindo}
                iconLeft={<CheckCircle2 className="h-4 w-4" />}
              >
                {!concluidoTotalmente && confirmandoFaltas ? 'Sim, finalizar com faltas' : 'Confirmar'}
              </Button>
            </div>
            {!concluidoTotalmente ? (
              <p className="border-t border-slate-50 px-4 pb-3 pt-2 text-center text-[11px] text-slate-400">
                {totalBipado}/{totalPedido} unidades bipadas. Confira os itens antes de finalizar.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
