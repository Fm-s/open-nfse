// Módulo-folha (sem imports): `errors/validation.ts` lê `LAYOUTS` daqui sem
// criar ciclo com `layout.ts`, que importa os erros.

/**
 * Identificador do leiaute da NFS-e.
 *
 * - `nt004`: leiaute em produção (bundle XSD 20260727).
 * - `nt009`: leiaute da NT 009 releases 1 a 3, versão 1.02 (bundle XSD 20261208).
 *
 * O atributo `versao` que cada um serializa está em {@link VERSAO_DO_LAYOUT};
 * o `layout` é sintético e nunca vai no XML.
 */
export type Layout = 'nt004' | 'nt009';

/**
 * Atributo `versao` (`TVerNFSe`) por layout — fonte única para a DPS
 * (`buildDps`), o pedido de registro de evento (`buildCancelamentoXml`,
 * `buildSubstituicaoXml`), o `synthNfse` e o `NfseClientFake`.
 *
 * A NT 009 (releases 1 a 3) é a **versão 1.02** dos leiautes: o `TVerNFSe` do
 * bundle `20261208` só aceita `1.02` (o do `nt004`, `1.00|1.01`). Um teste
 * amarra cada valor ao `TVerNFSe` do bundle embarcado.
 */
export const VERSAO_DO_LAYOUT = {
  nt004: '1.01',
  nt009: '1.02',
} as const satisfies Record<Layout, string>;

/**
 * Valores de `versao` que o `TVerNFSe` do bundle de cada layout aceita. Uma
 * DPS com outro valor (por exemplo, uma DPS `nt009` montada pela `0.12.0-rc.2`,
 * `versao="1.01"`) é barrada antes da serialização. Um teste amarra a lista ao
 * pattern do XSD embarcado.
 */
export const VERSOES_ACEITAS = {
  nt004: ['1.00', '1.01'],
  nt009: ['1.02'],
} as const satisfies Record<Layout, readonly string[]>;

/** Todos os {@link Layout} conhecidos — checado em compilação contra o tipo. */
export const LAYOUTS = ['nt004', 'nt009'] as const satisfies readonly Layout[];

// Não compila se algum membro de `Layout` faltar em `LAYOUTS` (o `satisfies`
// acima cobre o sentido oposto: nada em `LAYOUTS` fora de `Layout`).
type LayoutsFaltando = Exclude<Layout, (typeof LAYOUTS)[number]>;
const layoutsCompletos: [LayoutsFaltando] extends [never] ? true : false = true;
void layoutsCompletos;
