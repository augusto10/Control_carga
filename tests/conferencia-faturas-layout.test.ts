import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { transpileModule, JsxEmit, ModuleKind } from 'typescript';

require.extensions['.tsx'] = (mod, filename) => {
  const compiled = transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { jsx: JsxEmit.ReactJSX, module: ModuleKind.CommonJS, esModuleInterop: true } });
  (mod as NodeModule & { _compile(source: string, path: string): void })._compile(compiled.outputText, filename);
};
require.extensions['.css'] = () => {};
function replaceModule(path: string, exports: unknown) {
  const id = require.resolve(path); require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
}
const passthrough = ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children);
replaceModule('next/router', { useRouter: () => ({ pathname: '/relatorios/conferencia-faturas' }) });
replaceModule('../components/ProtectedRoute', { __esModule: true, default: passthrough });
replaceModule('../contexts/AuthContext', { AuthProvider: passthrough });
replaceModule('../contexts/ConfiguracaoContext', { ConfiguracaoProvider: passthrough });
replaceModule('../components/layout/AppLayout', { AppLayout: ({ children, title, showHeader = true }: { children: React.ReactNode; title: string; showHeader?: boolean }) => React.createElement('section', null,
  React.createElement('aside', null, 'Menu lateral'), React.createElement('header', null, 'Cabeçalho'), showHeader && React.createElement('h1', null, title), children) });
// Carregar as páginas após instalar as fronteiras de contexto e layout do teste.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('../pages/_app').default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Page = require('../pages/relatorios/conferencia-faturas').default;
const html = renderToStaticMarkup(React.createElement(App, { Component: Page, pageProps: {} }));
assert.equal((html.match(/<aside>/g) || []).length, 1, 'a composição real de _app deve renderizar apenas um menu lateral');
assert.equal((html.match(/<header>/g) || []).length, 1, 'a página deve ter apenas um cabeçalho global');
assert.equal((html.match(/<h1\b/g) || []).length, 1, 'o título da conferência deve aparecer apenas uma vez');
assert.equal(html.includes('Referências operacionais, sem vigência contratual comprovada.'), false, 'o aviso solicitado deve ser removido da página');
const dateInputs = html.match(/<input\b[^>]*type="date"[^>]*>/g) || [];
assert.equal(dateInputs.length, 2);
const now = new Date();
const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
assert.ok(dateInputs.some(input => input.includes(`value="${monthStart}"`)), 'a página deve iniciar no primeiro dia do mês atual');
assert.ok(dateInputs.some(input => input.includes(`value="${today}"`)), 'a página deve iniciar até a data de hoje');
console.log('Layout: um menu, um cabeçalho, um título, aviso removido e filtro inicial do mês até hoje OK');
