import assert from 'node:assert/strict';
import { chaveBipagemLocal, lerBipagemLocal, salvarBipagemLocal } from '@/lib/bipagem-local';
import { lerModoPadraoSeparacao, salvarModoPadraoSeparacao } from '@/lib/separacao-preferencias';
import { falhaTemporariaDeAutenticacao } from '@/lib/auth-network';

const dados = new Map<string, string>();
const armazenamento = {
  getItem: (chave: string) => dados.get(chave) ?? null,
  setItem: (chave: string, valor: string) => { dados.set(chave, valor); },
  removeItem: (chave: string) => { dados.delete(chave); },
};

Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: armazenamento });
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: armazenamento } });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const chave = chaveBipagemLocal(204760);
assert.equal(salvarBipagemLocal(chave, { '123': 2, '456': 1 }), true);
assert.deepEqual(lerBipagemLocal(chave), { '123': 2, '456': 1 });
assert.equal(salvarBipagemLocal(chave, { '123': 3, '456': 1 }), true);
assert.deepEqual(lerBipagemLocal(chave), { '123': 3, '456': 1 });
assert.equal(falhaTemporariaDeAutenticacao(new Error('Network Error')), true);
assert.equal(falhaTemporariaDeAutenticacao({ response: { status: 503 } }), true);
assert.equal(falhaTemporariaDeAutenticacao({ response: { status: 401 } }), false);

assert.equal(salvarModoPadraoSeparacao('lista'), true);
assert.equal(lerModoPadraoSeparacao(), 'lista');
dados.set('separa_modo_visualizacao', 'card');
assert.equal(lerModoPadraoSeparacao(), 'lista');

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { ...armazenamento, setItem: () => { throw new Error('storage indisponível'); } },
});
assert.equal(salvarBipagemLocal(chave, { '123': 4 }), false);
assert.deepEqual(lerBipagemLocal(chave), { '123': 3, '456': 1 });
