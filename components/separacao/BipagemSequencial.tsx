import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  LayoutGrid,
  List,
  Package,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { ItemBipagem } from '@/types/bipagem';
import { lerModoPadraoSeparacao } from '@/lib/separacao-preferencias';
import { admCorrespondeAoItem, codigoBarrasParaExibicao } from '@/lib/bipagem-catalogo';

interface BipagemSequencialProps {
  itens: ItemBipagem[];
  onAlterarQuantidade: (produtoId: string, quantidade: number) => void;
  onConcluir: () => void;
  concluindo: boolean;
  // Alterações de quantidade (total encontrado) pendentes de envio ao ERP.
  alteracoesPendentes: Record<string, number>;
  // quantidade null = remover a alteração pendente do item.
  onRegistrarAlteracao: (produtoId: string, quantidade: number | null) => void;
  onEnviarAlteracoes: () => void;
  // Job ALTERAR_QTD_ITENS_SEPARACAO em andamento: bloqueia nova alteração e a
  // conclusão até o ERP confirmar.
  alterandoQuantidade: boolean;
}

function normalizarCodigo(valor: string) {
  return valor.trim().replace(/\s+/g, '');
}

function CodigoBarrasDestacado({ codigo }: { codigo: string }) {
  return <>{codigo.slice(0, -4)}<strong className="font-extrabold text-slate-900">{codigo.slice(-4)}</strong></>;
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

// No celular a área de transferência pode ser inserida pelo teclado (Gboard)
// como commit de IME, sem disparar o evento 'paste'. O inputType do
// InputEvent nativo é a forma confiável de detectar inserção externa.
function veioDeColagem(event: React.ChangeEvent<HTMLInputElement>) {
  const inputType = (event.nativeEvent as InputEvent).inputType;
  return typeof inputType === 'string' && /Paste|Drop|Replacement/i.test(inputType);
}

// Sugestão de colagem do teclado (clipboard do Gboard, autofill, long-press)
// insere a área de transferência como UM commit com vários caracteres —
// enquanto a digitação real é 1 caractere por beforeinput. Bloquear no
// beforeinput é mais confiável que onPaste/onChange: corta o evento antes
// de chegar ao DOM, cobrindo inputTypes que variam entre teclados.
// No input do scanner passamos apenasInputType=true porque alguns wedges
// entregam o código inteiro num único commit legítimo de vários chars.
function bloquearInsercaoExterna(event: React.FormEvent<HTMLInputElement>, apenasInputType = false) {
  const nativo = event.nativeEvent as InputEvent;
  const inputType = nativo.inputType ?? '';
  const dados = typeof nativo.data === 'string' ? nativo.data : '';
  const externo =
    /Paste|Drop|Replacement/i.test(inputType) ||
    (!apenasInputType && dados.length > 1);
  if (externo) event.preventDefault();
  return externo;
}

export function BipagemSequencial({
  itens,
  onAlterarQuantidade,
  onConcluir,
  concluindo,
  alteracoesPendentes,
  onRegistrarAlteracao,
  onEnviarAlteracoes,
  alterandoQuantidade,
}: BipagemSequencialProps) {
  const itensOrdenados = useMemo(() => ordenarItens(itens), [itens]);

  // Navegação por produtoId (não por índice): o re-sort ao chegar a marca do
  // catálogo não rouba o card em foco.
  const [atualId, setAtualId] = useState<string | null>(null);
  const [codigoManual, setCodigoManual] = useState('');
  const [digitacaoProdutoAberta, setDigitacaoProdutoAberta] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro' | 'info'; mensagem: string } | null>(null);
  // Input manual colapsável: o coletor não tem teclado físico e o teclado
  // virtual ocupa metade da tela — o campo só aparece quando solicitado.
  // Visualização: card sequencial (foto + dados, navegação por swipe/botões)
  // ou lista compacta com todos os produtos para localizar pelo endereço.
  const [modoVisualizacao, setModoVisualizacao] = useState<'card' | 'lista'>('card');
  useEffect(() => setModoVisualizacao(lerModoPadraoSeparacao()), []);
  const alterarModoVisualizacao = (modo: 'card' | 'lista') => {
    setModoVisualizacao(modo);
  };
  // Flash verde no card ao bipar com sucesso.
  const [flashId, setFlashId] = useState<string | null>(null);
  // Bottom sheet de revisão aberto pelo botão Concluir.
  const [revisaoAberta, setRevisaoAberta] = useState(false);
  const [filtroRevisao, setFiltroRevisao] = useState<'completo' | 'incompleto' | 'pendente' | null>(null);
  const [confirmandoFaltas, setConfirmandoFaltas] = useState(false);
  const [confirmandoLimpeza, setConfirmandoLimpeza] = useState(false);
  const [revisaoVisivel, setRevisaoVisivel] = useState(false);
  const [imagemExpandida, setImagemExpandida] = useState(false);
  // Bottom sheet de alteração de quantidade: o separador digita o total
  // encontrado por produto e acumula vários antes de enviar num job só.
  const [alteracaoAberta, setAlteracaoAberta] = useState(false);
  const [alteracaoVisivel, setAlteracaoVisivel] = useState(false);
  const [draftAlteracao, setDraftAlteracao] = useState<Record<string, string>>({});
  const [codigosManuaisLista, setCodigosManuaisLista] = useState<Record<string, string>>({});

  // Buffer do wedge para o listener global de keydown (fallback: wedges que
  // disparam key events de hardware chegam ao document mesmo sem foco).
  const bufferLeituraRef = useRef('');
  // Input oculto sempre focado (caminho principal no coletor): o wedge do
  // Movfast só entrega caracteres a um elemento editável com foco — eles
  // passam pelo input framework do Android e não chegam como keydown no
  // document. inputMode="none" mantém o campo editável sem abrir o
  // teclado virtual, inclusive nos refocos após tocar em botões.
  const inputRef = useRef<HTMLInputElement>(null);
  const [bufferLeitura, setBufferLeitura] = useState('');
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
    if (status === 'incompleto') return 'danger';
    return 'warning';
  }

  const indiceAtual = useMemo(() => {
    const direto = itensOrdenados.findIndex((i) => i.produtoId === atualId);
    if (direto >= 0) return direto;
    const pendente = itensOrdenados.findIndex((i) => statusDoItem(i) !== 'completo');
    return pendente >= 0 ? pendente : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itensOrdenados, atualId]);

  const itemAtual = itensOrdenados[indiceAtual] ?? null;
  const ultimoItem = itemAtual !== null && indiceAtual === itensOrdenados.length - 1;

  const totalPedido = itens.reduce((soma, item) => soma + metaDoItem(item), 0);
  const totalBipado = itens.reduce(
    (soma, item) => soma + Math.min(item.quantidadeBipada, metaDoItem(item)),
    0
  );
  const concluidoTotalmente = totalPedido > 0 && totalBipado >= totalPedido;
  const itensLista = [
    ...itensOrdenados.filter((item) => statusDoItem(item) !== 'completo'),
    ...itensOrdenados.filter((item) => statusDoItem(item) === 'completo'),
  ];
  const revisaoAutomaticaPronta = modoVisualizacao === 'lista' && concluidoTotalmente
    && Object.keys(alteracoesPendentes).length === 0 && !alterandoQuantidade;
  const revisaoAutomaticaRef = useRef(false);

  useEffect(() => {
    if (!revisaoAutomaticaPronta) {
      revisaoAutomaticaRef.current = false;
      return;
    }
    if (revisaoAutomaticaRef.current) return;
    revisaoAutomaticaRef.current = true;
    setFiltroRevisao(null);
    setRevisaoAberta(true);
    requestAnimationFrame(() => setRevisaoVisivel(true));
  }, [revisaoAutomaticaPronta]);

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

  // Captura global de keydown como fallback: em wedges que emulam teclado
  // de hardware os caracteres chegam ao document mesmo sem foco. Ignora
  // quando um campo está focado (o input oculto ou o manual) para não
  // duplicar a leitura — nesses casos quem processa é o próprio input.
  useEffect(() => {
    function handleScannerKeyDown(event: KeyboardEvent) {
      const alvo = event.target;
      if (
        alvo instanceof HTMLInputElement ||
        alvo instanceof HTMLTextAreaElement ||
        (alvo instanceof HTMLElement && alvo.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Enter') {
        const valor = bufferLeituraRef.current.trim();
        bufferLeituraRef.current = '';
        if (!valor) return;
        // Impede que o Enter do wedge re-ative um botão focado (ex.: "+").
        event.preventDefault();
        processarLeituraRef.current(valor);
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
      }
    }
    document.addEventListener('keydown', handleScannerKeyDown);
    return () => document.removeEventListener('keydown', handleScannerKeyDown);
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

  // Confirmação sonora via Web Audio: dois tons agudos no sucesso e um
  // toque grave descendente ("ban") no erro. Funciona offline no coletor.
  // O AudioContext é criado na primeira interação (gesto do usuário), então
  // não esbarra na política de autoplay do navegador.
  function tocarSom(tipo: 'sucesso' | 'erro') {
    if (tipo === 'erro') {
      const audio = new Audio('/sounds/error-tone.wav?v=3');
      audio.volume = 1;
      void audio.play().catch(() => {});
      return;
    }
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return;
      audioRef.current ??= new Ctor();
      const ctx = audioRef.current;
      if (ctx.state === 'suspended') void ctx.resume();

      const notas: Array<{ freq: number; inicio: number; duracao: number; tipo: OscillatorType }> = [
        { freq: 1320, inicio: 0, duracao: 0.1, tipo: 'sine' },
        { freq: 1760, inicio: 0.12, duracao: 0.14, tipo: 'sine' },
      ];

      notas.forEach(({ freq, inicio, duracao, tipo: tipoOnda }) => {
        const osc = ctx.createOscillator();
        const ganho = ctx.createGain();
        const t0 = ctx.currentTime + inicio;
        osc.type = tipoOnda;
        osc.frequency.value = freq;
        // Envelope curto evita o "clique" no início/fim do tom.
        ganho.gain.setValueAtTime(0.0001, t0);
        ganho.gain.exponentialRampToValueAtTime(0.36, t0 + 0.01);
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
  function processarLeitura(codigoLido: string, itemForcado?: ItemBipagem) {
    const item = itemForcado ?? encontrarItemPeloCodigo(itens, codigoLido);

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

    const caixaLida = itemForcado ? undefined : item.codigosCaixa?.find((caixa) => normalizarCodigo(caixa.codigo) === normalizarCodigo(codigoLido));
    const ehCaixa = !itemForcado && (Boolean(caixaLida) || (
      item.codigoBarrasCaixaFechada != null &&
      normalizarCodigo(item.codigoBarrasCaixaFechada) === normalizarCodigo(codigoLido) &&
      (item.quantidadeCaixaFechada ?? 0) > 1));
    const incremento = caixaLida?.quantidade ?? (ehCaixa ? (item.quantidadeCaixaFechada as number) : 1);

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
    if (!valor || !itemAtual) return;
    if (!admCorrespondeAoItem(itemAtual, valor)) {
      dispararFeedback('erro', 'O código ADM digitado não corresponde a este item.');
      return;
    }
    processarLeitura(valor, itemAtual);
    setCodigoManual('');
    fecharDigitacaoProduto();
  }

  function fecharDigitacaoProduto() {
    setDigitacaoProdutoAberta(false);
    // O campo manual desmonta ao fechar a janela. Devolve o foco ao campo
    // oculto para que o coletor continue entregando as próximas leituras.
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  function handleManualSubmitLista(item: ItemBipagem) {
    const valor = (codigosManuaisLista[item.produtoId] || '').trim();
    if (!valor) return;
    if (!admCorrespondeAoItem(item, valor)) {
      dispararFeedback('erro', 'O código ADM digitado não corresponde a este item.');
      return;
    }
    processarLeitura(valor, item);
    setCodigosManuaisLista((atual) => ({ ...atual, [item.produtoId]: '' }));
  }

  // Enter do wedge processa a leitura acumulada no input oculto.
  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const valor = bufferLeitura.trim();
    setBufferLeitura('');
    if (valor) processarLeituraRef.current(valor);
  }

  // Alguns wedges entregam a quebra de linha direto no valor (commit de
  // texto via IME, sem keydown de Enter) — processa o trecho antes do \n.
  function handleInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (veioDeColagem(event)) return; // controlled input re-renderiza com o valor antigo
    const valor = event.target.value;
    if (valor.includes('\n')) {
      const codigo = valor.replace(/\n/g, '').trim();
      setBufferLeitura('');
      if (codigo) processarLeituraRef.current(codigo);
      return;
    }
    setBufferLeitura(valor);
  }

  // Mantém o foco no input oculto (o wedge precisa de alvo editável), sem
  // roubar o foco quando o usuário abre o campo manual ou outro campo de
  // texto. Com inputMode="none" o refoco nunca abre o teclado virtual.
  function manterFocoNoBipador() {
    setTimeout(() => {
      const ativo = document.activeElement;
      const focoEmOutroCampo =
        ativo instanceof HTMLInputElement || ativo instanceof HTMLTextAreaElement;
      if (!focoEmOutroCampo) inputRef.current?.focus();
    }, 150);
  }

  function navegar(delta: number) {
    const proximo = itensOrdenados[indiceAtual + delta];
    if (proximo) setAtualId(proximo.produtoId);
  }

  function abrirRevisao() {
    setFiltroRevisao(null);
    setRevisaoAberta(true);
    requestAnimationFrame(() => setRevisaoVisivel(true));
  }

  function abrirAlteracao() {
    if (alterandoQuantidade) return;
    setAlteracaoAberta(true);
    requestAnimationFrame(() => setAlteracaoVisivel(true));
  }

  function fecharAlteracao() {
    setAlteracaoVisivel(false);
    setTimeout(() => setAlteracaoAberta(false), 300);
  }

  // Somente redução: a total encontrada precisa ser menor que a pedida
  // (o próprio ERP recusa aumento acima do pedido original).
  function registrarAlteracaoDoItem(item: ItemBipagem) {
    const bruto = (draftAlteracao[item.produtoId] ?? '').trim();
    const nova = Number(bruto);
    if (!bruto || !Number.isInteger(nova) || nova < 0) {
      dispararFeedback('erro', `${item.nome}: informe a quantidade encontrada.`);
      return;
    }
    if (nova >= item.quantidadePedida) {
      dispararFeedback(
        'erro',
        `${item.nome}: só é possível reduzir (pedida ${item.quantidadePedida}).`
      );
      return;
    }
    onRegistrarAlteracao(item.produtoId, nova);
    setDraftAlteracao((atual) => ({ ...atual, [item.produtoId]: '' }));
    dispararFeedback(
      'sucesso',
      `${item.nome}: ${item.quantidadePedida} → ${nova} marcado para alterar.`
    );
  }

  function fecharRevisao() {
    setConfirmandoFaltas(false);
    setRevisaoVisivel(false);
    setTimeout(() => setRevisaoAberta(false), 300);
  }

  const pendenciasAlteracao = Object.keys(alteracoesPendentes).length;
  // Concluir travado: alteração pendente de envio ou job ativo no ERP.
  const alteracaoEmAndamento = alterandoQuantidade || pendenciasAlteracao > 0;

  const metaAtual = itemAtual ? metaDoItem(itemAtual) : 0;
  const statusAtual = itemAtual ? statusDoItem(itemAtual) : 'pendente';
  const completoAtual = statusAtual === 'completo';
  const progressoItem =
    itemAtual && metaAtual > 0
      ? Math.min(100, Math.round((itemAtual.quantidadeBipada / metaAtual) * 100))
      : 0;
  const codigoBarrasExibido = itemAtual ? codigoBarrasParaExibicao(itemAtual) : null;

  function rotuloStatus(status: 'pendente' | 'incompleto' | 'completo') {
    return status === 'completo' ? 'Completo' : status === 'incompleto' ? 'Incompleto' : 'Pendente';
  }

  // Digitação manual em janela separada, preservando o tamanho do card.
  const campoManualBipagem = (
    <div role="dialog" aria-modal="true" aria-label="Digitar código do produto" className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50" onClick={fecharDigitacaoProduto}>
      <div className="w-full max-w-md rounded-t-3xl bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <p className="mb-3 text-sm font-bold text-slate-900">Digitar código ADM do produto</p>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              aria-label="Digitar código ADM do item"
              value={codigoManual}
              onChange={(event) => {
                if (veioDeColagem(event)) return;
                setCodigoManual(event.target.value);
              }}
              // Colagem/sugestão do teclado sempre chega como bloco
              // (>1 char por beforeinput); digitação real é 1 por vez.
              onBeforeInput={(event) => bloquearInsercaoExterna(event)}
              onPaste={(event) => event.preventDefault()}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleManualSubmit();
                }
              }}
              placeholder="Digitar código ADM do item"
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
        </div>
        <button type="button" className="mt-3 h-10 w-full rounded-xl border border-slate-200 text-sm font-semibold text-slate-600" onClick={fecharDigitacaoProduto}>Cancelar</button>
      </div>
    </div>
  );

  return (
    // select-none + bloqueio de copy: os dados do produto (nome, códigos,
    // endereço) não podem ser selecionados/copiados na bipagem. Campos de
    // input continuam editáveis — user-select não impede digitação.
    <div
      className={cn('flex min-h-0 flex-1 flex-col gap-2 select-none', modoVisualizacao === 'card' && 'pb-[5.5rem]')}
      onCopy={(event) => event.preventDefault()}
      // Sem menu de contexto (long-press no celular): remove as opções
      // Copiar/Colar do card e dos campos de digitação.
      onContextMenu={(event) => event.preventDefault()}
    >
      {/* Input oculto sempre focado: o wedge do coletor só entrega texto a
          um campo editável com foco. inputMode="none" mantém o teclado
          virtual fechado (inclusive nos refocos do onBlur). Colar é
          bloqueado para forçar leitura real do código. */}
      <input
        ref={inputRef}
        value={bufferLeitura}
        onChange={handleInputChange}
        onBeforeInput={(event) => bloquearInsercaoExterna(event, true)}
        onKeyDown={handleInputKeyDown}
        onPaste={(event) => event.preventDefault()}
        onBlur={manterFocoNoBipador}
        inputMode="none"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="Leitura do scanner"
        tabIndex={-1}
        className="sr-only"
        autoFocus
      />
      {/* Navegação sequencial: um produto por vez */}
      {itemAtual ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {/* Switch de visualização: card sequencial x lista compacta */}
          <div className="flex shrink-0 items-center justify-between">
            {modoVisualizacao === 'lista' ? (
              <p className="text-xs font-semibold text-slate-500">
                {itensOrdenados.length} produtos
              </p>
            ) : (
              <span />
            )}
            <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => alterarModoVisualizacao('card')}
                aria-pressed={modoVisualizacao === 'card'}
                className={cn(
                  'flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold',
                  modoVisualizacao === 'card'
                    ? 'bg-primary text-white'
                    : 'text-slate-500'
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Item
              </button>
              <button
                type="button"
                onClick={() => alterarModoVisualizacao('lista')}
                aria-pressed={modoVisualizacao === 'lista'}
                className={cn(
                  'flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold',
                  modoVisualizacao === 'lista'
                    ? 'bg-primary text-white'
                    : 'text-slate-500'
                )}
              >
                <List className="h-3.5 w-3.5" />
                Lista
              </button>
            </div>
          </div>

          {modoVisualizacao === 'card' ? (
          <>
          <div className="flex shrink-0 items-center justify-between">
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
              {itemAtual.enderecoEstoque ? (
                <p className="text-[11px] font-bold uppercase tracking-wide text-primary">
                  {itemAtual.enderecoEstoque}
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
              'flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border bg-white p-3 shadow-sm transition-colors duration-300',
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
                'flex min-h-[45%] w-full flex-1 items-center justify-center overflow-hidden rounded-2xl border border-slate-100 bg-slate-50',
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

            {itemAtual.marca ? (
              <p className="mt-1 shrink-0 text-xs font-bold uppercase text-slate-800">MARCA: {itemAtual.marca}</p>
            ) : null}

            <div className="mt-2 shrink-0 space-y-0.5 text-xs text-slate-500">
              <p>
                <span className="font-semibold">Código ADM:</span>{' '}
                {String(itemAtual.codigoAdm || itemAtual.codigo || itemAtual.codigoBarras || itemAtual.produtoId).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
              </p>
              {itemAtual.codigo ? (
                <p>
                  <span className="font-semibold">Código do Fabricante:</span> {itemAtual.codigo}
                </p>
              ) : null}
              {codigoBarrasExibido?.codigo ? (
                <p className="break-all">
                  <span className="font-semibold">Código de Barras:</span> <CodigoBarrasDestacado codigo={codigoBarrasExibido.codigo} />
                  {codigoBarrasExibido.quantidadeCaixa ? ` · ${codigoBarrasExibido.quantidadeCaixa} un` : ''}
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

            <div className="mt-2 flex shrink-0 items-center justify-center">
              <span className="whitespace-nowrap text-center text-xl font-bold text-blue-700">
                {itemAtual.quantidadeBipada}/{metaAtual} {(itemAtual.unidadeVenda || 'UN').toUpperCase()}
              </span>
            </div>

          </div>
          </>
          ) : (
          /* Lista de separação: itens pendentes primeiro, concluídos ao final.
             Toque na linha abre o card daquele produto. */
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
              {itensLista.map((item) => {
                const meta = metaDoItem(item);
                const status = statusDoItem(item);
                return (
                  <div key={item.produtoId} className="shrink-0 rounded-2xl border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => {
                      setAtualId(item.produtoId);
                      alterarModoVisualizacao('card');
                    }}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl border bg-white p-2 text-left transition-colors duration-300',
                      flashId === item.produtoId
                        ? status === 'completo'
                          ? 'border-blue-300 bg-blue-100 ring-2 ring-blue-300'
                          : 'border-emerald-300 bg-emerald-50 ring-2 ring-emerald-300'
                        : status === 'completo'
                          ? 'border-blue-200 bg-blue-50'
                          : 'border-slate-200'
                    )}
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
                      {item.imagemUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imagemUrl}
                          alt={item.nome}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <Package className="h-6 w-6 text-slate-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-bold text-slate-900">
                        {item.nome}
                      </p>
                      <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                        <p><span className="font-semibold">MARCA:</span> {item.marca || '—'}</p>
                        <p><span className="font-semibold">CÓDIGO ADM:</span> {String(item.codigoAdm || item.produtoId).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}</p>
                        <p className="font-semibold text-blue-700">ENDEREÇO: {item.enderecoEstoque || '—'}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant={variantDoStatus(status)}>
                        {rotuloStatus(status)}
                      </Badge>
                      <span className="text-base font-bold text-blue-700">
                        {item.quantidadeBipada}/{meta} {(item.unidadeVenda || 'UN').toUpperCase()}
                      </span>
                    </div>
                  </button>
                  <div className="flex gap-2 px-2 pb-2">
                    <input
                      aria-label={`Digitar código ADM de ${item.nome}`}
                      value={codigosManuaisLista[item.produtoId] || ''}
                      onChange={(event) => {
                        if (veioDeColagem(event)) return;
                        setCodigosManuaisLista((atual) => ({ ...atual, [item.produtoId]: event.target.value }));
                      }}
                      onBeforeInput={(event) => bloquearInsercaoExterna(event)}
                      onPaste={(event) => event.preventDefault()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleManualSubmitLista(item);
                        }
                      }}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Digitar código ADM"
                      className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-primary"
                    />
                    <Button size="sm" onClick={() => handleManualSubmitLista(item)} disabled={!codigosManuaisLista[item.produtoId]?.trim()}>
                      Bipar
                    </Button>
                  </div>
                  </div>
                );
              })}
            </div>
            <Button size="lg" className="mt-2 h-12 w-full shrink-0" onClick={abrirRevisao} iconLeft={<CheckCircle2 className="h-4 w-4" />}>
              Concluir Separação
            </Button>
          </div>
          )}
          <div className="h-2 w-full shrink-0 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label="Progresso da separação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={totalPedido > 0 ? Math.min(100, Math.round(totalBipado * 100 / totalPedido)) : 0}>
            <div className={cn('h-full rounded-full transition-all', concluidoTotalmente ? 'bg-emerald-500' : 'bg-primary')}
              style={{ width: `${totalPedido > 0 ? Math.min(100, Math.round(totalBipado * 100 / totalPedido)) : 0}%` }} />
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

      {/* Barra fixa: alteração de quantidade + revisão da separação.
          Revisar continua clicável — só o Confirmar dentro da modal fica
          travado enquanto houver alteração pendente ou job ativo. */}
      {/* pb fixo: env(safe-area-inset-bottom) é descartado por WebViews
          antigas, o que invalidaria a declaração inteira */}
      {modoVisualizacao === 'card' ? <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-3 pb-3 pt-2 md:left-20">
        <div className="mb-2 flex justify-center">
          <button type="button" onClick={() => setDigitacaoProdutoAberta(true)} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-bold text-slate-700" aria-label="Digitar código do produto">
            <Barcode className="h-4 w-4" /> Digitar código do produto
          </button>
        </div>
        {pendenciasAlteracao > 0 && !alterandoQuantidade ? (
          <p className="mb-1.5 text-center text-[11px] font-semibold text-amber-700">
            {pendenciasAlteracao} {pendenciasAlteracao === 1 ? 'item marcado' : 'itens marcados'} para
            alterar — envie antes de concluir
          </p>
        ) : null}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { if (itemAtual?.quantidadeBipada) setConfirmandoLimpeza(true); }}
            disabled={alterandoQuantidade}
            className={cn(
              'relative flex h-12 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold',
              pendenciasAlteracao > 0
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-slate-300 bg-white text-slate-600',
              alterandoQuantidade && 'opacity-40'
            )}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span className="whitespace-nowrap">Limpar Contagem</span>
            {pendenciasAlteracao > 0 ? (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white">
                {pendenciasAlteracao}
              </span>
            ) : null}
          </button>
          <Button
            size="lg"
            className="h-12 flex-1"
            onClick={() => ultimoItem ? abrirRevisao() : navegar(1)}
            disabled={!itemAtual}
            iconLeft={ultimoItem ? <CheckCircle2 className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          >
            {ultimoItem ? 'Revisar e confirmar' : 'Próximo Item'}
          </Button>
        </div>
      </div> : null}

      {digitacaoProdutoAberta && modoVisualizacao === 'card' && itemAtual ? campoManualBipagem : null}

      {confirmandoLimpeza && itemAtual ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50" onClick={() => setConfirmandoLimpeza(false)}>
          <div role="alertdialog" aria-modal="true" aria-label="Confirmar limpeza da contagem" className="w-full max-w-md rounded-t-3xl bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="rounded-xl border-2 border-rose-600 bg-rose-100 p-4 text-rose-950">
              <p className="text-lg font-extrabold">Atenção: a contagem de {itemAtual.nome} será zerada.</p>
              <p className="mt-2 font-semibold">Deseja zerar a contagem desse item?</p>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setConfirmandoLimpeza(false)} className="h-12 flex-1 rounded-xl bg-emerald-600 font-bold text-white">Continuar separando</button>
              <button type="button" onClick={() => { onAlterarQuantidade(itemAtual.produtoId, 0); setConfirmandoLimpeza(false); }} className="h-12 flex-1 rounded-xl bg-rose-600 font-bold text-white">Sim, limpar contagem</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Toast fixo acima da barra de ações: visível sem scroll, não
          depende da altura da página nem do header do projeto */}
      {feedback ? (
        <div
          role="status"
          className={cn(
            'fixed inset-x-4 z-50 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg md:left-24',
            'bottom-[5.5rem]',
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

      {/* Bottom sheet de alteração de quantidade: lista os itens, o
          separador digita a total encontrada e acumula antes de enviar. */}
      {alteracaoAberta ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50"
          onClick={fecharAlteracao}
        >
          <div
            className={cn(
              'flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-xl transition-transform duration-300 ease-out',
              alteracaoVisivel ? 'translate-y-0' : 'translate-y-full'
            )}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Alterar quantidades"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-800">Alterar quantidades</h2>
                <p className="text-[11px] text-slate-500">
                  Digite o total encontrado. Caso não tenha o item,
                  digite 0.
                </p>
              </div>
              <button
                type="button"
                onClick={fecharAlteracao}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                title="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pendenciasAlteracao > 0 ? (
              <div className="border-b border-amber-100 bg-amber-50 px-5 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">
                  Aguardando envio
                </p>
                <ul className="mt-1 space-y-1">
                  {itensOrdenados
                    .filter((item) => alteracoesPendentes[item.produtoId] != null)
                    .map((item) => (
                      <li
                        key={item.produtoId}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
                          {item.nome}
                        </span>
                        <span className="shrink-0 font-bold text-amber-800">
                          {item.quantidadePedida} → {alteracoesPendentes[item.produtoId]}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRegistrarAlteracao(item.produtoId, null)}
                          aria-label={`Remover alteração de ${item.nome}`}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-amber-700 hover:bg-amber-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}

            <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
              {itensOrdenados.map((item) => {
                const pendente = alteracoesPendentes[item.produtoId];
                return (
                  <li key={item.produtoId} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-700">{item.nome}</p>
                      <p className="text-[10px] text-slate-400">
                        Pedida: {item.quantidadePedida}
                        {pendente != null ? ` → ${pendente}` : ''}
                      </p>
                    </div>
                    <input
                      value={draftAlteracao[item.produtoId] ?? ''}
                      onChange={(event) => {
                        const valor = event.target.value.replace(/\D/g, '');
                        setDraftAlteracao((atual) => ({ ...atual, [item.produtoId]: valor }));
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          registrarAlteracaoDoItem(item);
                        }
                      }}
                      inputMode="numeric"
                      placeholder={pendente != null ? String(pendente) : 'Qtd. encontrada'}
                      className="h-10 w-24 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-center text-sm font-semibold outline-none focus:border-primary focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => registrarAlteracaoDoItem(item)}
                      aria-label={`Marcar alteração de ${item.nome}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-primary hover:bg-slate-50"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="border-t border-slate-100 p-4">
              <Button
                size="lg"
                className="h-12 w-full"
                onClick={() => {
                  fecharAlteracao();
                  onEnviarAlteracoes();
                }}
                disabled={pendenciasAlteracao === 0}
                iconLeft={<SlidersHorizontal className="h-4 w-4" />}
              >
                Enviar {pendenciasAlteracao > 0 ? `${pendenciasAlteracao} ` : ''}
                {pendenciasAlteracao === 1 ? 'alteração' : 'alterações'}
              </Button>
            </div>
          </div>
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

            <div className="flex flex-wrap gap-1.5 px-5 pt-3 text-[11px] font-semibold" aria-label="Filtrar produtos por situação">
              {([
                { status: 'completo', total: totais.completos, rotulo: 'Completos', cor: 'border-emerald-300 bg-emerald-50 text-emerald-700 ring-emerald-400' },
                { status: 'incompleto', total: totais.incompletos, rotulo: 'Incompletos', cor: 'border-rose-300 bg-rose-50 text-rose-700 ring-rose-400' },
                { status: 'pendente', total: totais.pendentes, rotulo: 'Pendentes', cor: 'border-amber-300 bg-amber-50 text-amber-700 ring-amber-400' },
              ] as const).map(({ status, total, rotulo, cor }) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setFiltroRevisao((atual) => atual === status ? null : status)}
                  aria-pressed={filtroRevisao === status}
                  className={cn('rounded-full border px-2.5 py-1 transition-colors', cor, filtroRevisao === status && 'ring-2 ring-offset-1')}
                >
                  {total} {rotulo}
                </button>
              ))}
            </div>

            <ul className="mt-2 flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
              {itensLista.filter((item) => !filtroRevisao || statusDoItem(item) === filtroRevisao).map((item) => {
                const status = statusDoItem(item);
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
                          {item.quantidadeBipada}/{metaDoItem(item)} {(item.unidadeVenda || 'UN').toUpperCase()}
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

            {alteracaoEmAndamento ? (
              <div role="alert" className="mx-4 mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                {alterandoQuantidade
                  ? 'Alteração de quantidade em andamento no ERP. Aguarde a confirmação da automação para concluir.'
                  : 'Há itens marcados para alterar quantidade. Envie a alteração antes de concluir.'}
              </div>
            ) : null}
            {!concluidoTotalmente && confirmandoFaltas && (
              <div role="alertdialog" aria-label="Confirmar itens faltantes" className="mx-4 mt-3 animate-pulse rounded-xl border-2 border-rose-600 bg-rose-100 p-4 text-base text-rose-950 motion-reduce:animate-none">
                <p className="text-lg font-extrabold">Atenção: faltam {totalPedido - totalBipado} unidades em {totais.incompletos + totais.pendentes} produtos!</p>
                <p className="mt-2 font-semibold">Deseja finalizar a separação com esses itens faltando?</p>
              </div>
            )}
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
                disabled={alteracaoEmAndamento}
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
