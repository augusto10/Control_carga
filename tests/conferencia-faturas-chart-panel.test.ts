import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Truck } from 'lucide-react';
import Charts, { Panel } from '../components/conferencia-faturas/Charts';

const props = {
  title: 'Transportadoras',
  detail: 'Valores cobrados',
  empty: false,
  children: createElement('span', null, 'Dados do gráfico'),
};

for (const optionalProps of [{}, { icon: undefined }, { icon: Truck }]) {
  const html = renderToStaticMarkup(createElement(Panel, { ...props, ...optionalProps }));
  assert.ok(html.includes('Transportadoras'), 'o painel deve manter o título');
  assert.ok(html.includes('Dados do gráfico'), 'o painel deve manter o conteúdo');
  assert.ok(html.includes('<svg'), 'o painel deve apresentar um ícone válido, inclusive quando omitido');
}

const empty = renderToStaticMarkup(createElement(Panel, { ...props, empty: true }));
assert.ok(empty.includes('Nenhum documento para os filtros selecionados.'));
assert.ok(!empty.includes('Dados do gráfico'), 'o estado vazio deve substituir o gráfico');

const dashboard = renderToStaticMarkup(createElement(Charts, {
  data: { carriers: [], months: [], kinds: [], kindCarrier: [], differences: [] },
}));
assert.ok(dashboard.includes('Evolução mensal'));
assert.ok(dashboard.includes('Por transportadora'));
assert.ok(dashboard.includes('Tipos de frete'));
assert.ok(dashboard.includes('Diferença por transportadora'));
console.log('PASS: painéis com ícone, sem ícone e sem dados renderizam sem erro.');
