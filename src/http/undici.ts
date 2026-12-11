/**
 * Único ponto de import do `undici` na lib (regra `noRestrictedImports` do
 * Biome).
 *
 * O Bun troca o especificador `undici` por uma implementação interna sem mTLS:
 * o `Agent` não despacha nem fecha e o `request` ignora o `dispatcher`. O
 * subcaminho `undici/index.js` carrega o pacote real no Node e no Bun.
 */
import { Agent } from 'undici/index.js';

// Falha no import, e não com um `NetworkError` na primeira chamada, se um
// runtime voltar a entregar algo que não é o undici real.
if (typeof Agent.prototype.dispatch !== 'function') {
  throw new Error(
    "open-nfse: o 'undici' carregado não é o pacote real (Agent sem dispatch); o mTLS não funcionaria.",
  );
}

export type { Dispatcher } from 'undici/index.js';
export { Agent, errors, request } from 'undici/index.js';
