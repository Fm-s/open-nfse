// Módulo-folha (sem imports): `errors/validation.ts` lê `LAYOUTS` daqui sem
// criar ciclo com `layout.ts`, que importa os erros.

/**
 * Identificador do leiaute da NFS-e.
 *
 * - `nt004`: leiaute em produção (bundle XSD 20260727).
 * - `nt009`: leiaute da NT 009 release 2 (bundle XSD 20261124).
 *
 * O atributo `versao` que cada um serializa está em {@link VERSAO_DO_LAYOUT};
 * o `layout` é sintético e nunca vai no XML.
 */
export type Layout = 'nt004' | 'nt009';

/**
 * Atributo `versao` da DPS (e da NFS-e sintética do fake) por layout — fonte
 * única para `buildDps`, `synthNfse` e o `NfseClientFake`.
 *
 * A NT 009 (releases 1 a 3) entra em produção como **versão 1.02** dos
 * leiautes, nos endpoints novos (ver `LAYOUT_ENDPOINTS`). **Pendente:** o
 * `nt009` continua em `'1.01'` até o pacote XSD da 1.02 ser publicado e
 * adotado em `schemas/` — o bundle atual (20261124) só aceita `1.00|1.01`
 * em `TVerNFSe`, e a emissão valida a DPS contra ele antes de enviar.
 */
export const VERSAO_DO_LAYOUT = {
  nt004: '1.01',
  nt009: '1.01',
} as const satisfies Record<Layout, string>;

/** Todos os {@link Layout} conhecidos — checado em compilação contra o tipo. */
export const LAYOUTS = ['nt004', 'nt009'] as const satisfies readonly Layout[];

// Não compila se algum membro de `Layout` faltar em `LAYOUTS` (o `satisfies`
// acima cobre o sentido oposto: nada em `LAYOUTS` fora de `Layout`).
type LayoutsFaltando = Exclude<Layout, (typeof LAYOUTS)[number]>;
const layoutsCompletos: [LayoutsFaltando] extends [never] ? true : false = true;
void layoutsCompletos;
