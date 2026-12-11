/**
 * Único ponto de import do `undici` em tempo de execução.
 *
 * O Bun troca o especificador `undici` por uma implementação interna em que o
 * `Agent` não tem `dispatch` nem `close` e o `request` ignora o `dispatcher`.
 * Com ela, o certificado A1 nunca é apresentado no mTLS: a Sefin e o ADN
 * recusam o handshake (`NetworkError`) e `NfseClient.close()` lança
 * `TypeError: dispatcher.close is not a function`. O subcaminho
 * `undici/index.js` carrega o pacote real no Node e no Bun.
 *
 * Imports só de tipo podem seguir usando `undici`.
 */
export { Agent, errors, request } from 'undici/index.js';
