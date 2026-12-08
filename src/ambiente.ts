import { TipoAmbienteDps } from './nfse/enums.js';
import type { Layout } from './nfse/layout-ids.js';

export enum Ambiente {
  ProducaoRestrita = 'PRODUCAO_RESTRITA',
  Producao = 'PRODUCAO',
}

export enum TipoAmbiente {
  Producao = 'PRODUCAO',
  Homologacao = 'HOMOLOGACAO',
}

export interface AmbienteEndpoints {
  readonly sefin: string;
  readonly adn: string;
  readonly danfse: string;
  readonly parametrosMunicipais: string;
}

export const AMBIENTE_ENDPOINTS = {
  [Ambiente.ProducaoRestrita]: {
    sefin: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
    adn: 'https://adn.producaorestrita.nfse.gov.br/contribuintes',
    danfse: 'https://adn.producaorestrita.nfse.gov.br/danfse',
    parametrosMunicipais: 'https://adn.producaorestrita.nfse.gov.br/parametrizacao',
  },
  [Ambiente.Producao]: {
    sefin: 'https://sefin.nfse.gov.br/SefinNacional',
    adn: 'https://adn.nfse.gov.br/contribuintes',
    danfse: 'https://adn.nfse.gov.br/danfse',
    parametrosMunicipais: 'https://adn.nfse.gov.br/parametrizacao',
  },
} as const satisfies Record<Ambiente, AmbienteEndpoints>;

/** Serviços cujo endpoint muda com o layout (emissão na Sefin, compartilhamento no ADN). */
type EndpointsDoLayout = Readonly<Partial<Pick<AmbienteEndpoints, 'sefin' | 'adn'>>>;

/**
 * Layouts com endpoints próprios, por ambiente — sobrepostos a
 * {@link AMBIENTE_ENDPOINTS} (que são os da versão 1.01, usados pelo `nt004`).
 * Os endpoints efetivos saem de {@link endpointsDoLayout}.
 *
 * O CGNFS-e publica a NT 009 (releases 1 a 3) como **versão 1.02** dos leiautes,
 * em **endpoints novos** de emissão da Sefin Nacional e de compartilhamento do
 * ADN, que operam junto com os atuais de Produção (versão 1.01, que seguem com
 * os schemas da NT 004) durante a transição (notícia de 04/12/2026, atualizada
 * em 07/12/2026). DANFSe e parâmetros municipais não mudam.
 *
 * Um ambiente listado sem `sefin` está **pendente**: a URL ainda não foi
 * publicada, o layout cai nos endpoints de {@link AMBIENTE_ENDPOINTS} e o
 * cliente loga `warn` `nfse.endpoints.pendentes`. É o caso da Produção (ver
 * `specs/standards-watch.md`): o `nt009` já serializa `versao="1.02"` (XSD do
 * bundle `20261208`), que os endpoints 1.01 de Produção rejeitam.
 * A Produção Restrita não é listada: a notícia não fala em endpoints novos
 * para ela, e os releases da NT 009 são implantados nos endpoints atuais.
 *
 * @internal
 */
export const LAYOUT_ENDPOINTS: Readonly<
  Partial<Record<Layout, Readonly<Partial<Record<Ambiente, EndpointsDoLayout>>>>>
> = {
  nt009: {
    // PENDENTE: `sefin` e `adn` da versão 1.02.
    [Ambiente.Producao]: {},
  },
};

/**
 * Endpoints efetivos de um cliente: os do ambiente ({@link AMBIENTE_ENDPOINTS}),
 * os do layout por cima ({@link LAYOUT_ENDPOINTS}) e, por último, o `override`
 * do chamador (`NfseClientConfig.endpoints`).
 *
 * @internal
 */
export function endpointsDoLayout(
  ambiente: Ambiente,
  layout: Layout,
  override?: Partial<AmbienteEndpoints>,
): AmbienteEndpoints {
  return {
    ...AMBIENTE_ENDPOINTS[ambiente],
    ...LAYOUT_ENDPOINTS[layout]?.[ambiente],
    ...overrideInformado(override),
  };
}

/**
 * Só as URLs efetivamente informadas no `override`. `undefined`, string vazia
 * ou valor não-string (chamador JS, `process.env.X` não definida) contam como
 * campo omitido: sem isso o valor inválido substituiria a URL padrão e o
 * cliente só falharia na primeira chamada.
 */
function overrideInformado(
  override: Partial<AmbienteEndpoints> | null | undefined,
): Partial<AmbienteEndpoints> {
  const out: Partial<Record<keyof AmbienteEndpoints, string>> = {};
  if (override === undefined || override === null) return out;
  for (const [campo, url] of Object.entries(override) as [string, unknown][]) {
    if (campo in AMBIENTE_ENDPOINTS[Ambiente.Producao] && typeof url === 'string' && url.trim()) {
      out[campo as keyof AmbienteEndpoints] = url;
    }
  }
  return out;
}

/**
 * Serviços com endpoint próprio do layout nesse ambiente ({@link LAYOUT_ENDPOINTS})
 * que ainda não têm URL — nem na tabela nem no `override`. Lista vazia quando
 * não há nada pendente.
 *
 * @internal
 */
export function servicosPendentesDoLayout(
  ambiente: Ambiente,
  layout: Layout,
  override?: Partial<AmbienteEndpoints>,
): readonly ('sefin' | 'adn')[] {
  const doLayout = LAYOUT_ENDPOINTS[layout]?.[ambiente];
  if (doLayout === undefined) return [];
  const informado = overrideInformado(override);
  return (['sefin', 'adn'] as const).filter((s) => !doLayout[s] && !informado[s]);
}

/**
 * `true` quando uma DPS do layout `outro` teria sido enviada à mesma Sefin que
 * o cliente (`layout`, usando `sefinEmUso`) consulta — só então o 404 de um
 * `GET /dps/{id}` prova que a nota não existe. Layouts diferentes só
 * compartilham a Sefin quando nenhum dos dois tem endpoints próprios no
 * ambiente e o cliente não sobrescreveu a URL.
 *
 * @internal
 */
export function mesmaSefinEntreLayouts(
  ambiente: Ambiente,
  layout: Layout,
  outro: Layout,
  sefinEmUso: string,
): boolean {
  if (layout === outro) return true;
  const proprios = (l: Layout) => LAYOUT_ENDPOINTS[l]?.[ambiente] !== undefined;
  return !proprios(layout) && !proprios(outro) && sefinEmUso === AMBIENTE_ENDPOINTS[ambiente].sefin;
}

/**
 * `true` quando o layout tem endpoints próprios nesse ambiente
 * ({@link LAYOUT_ENDPOINTS}), mas a Sefin ou o ADN dele ainda não estão
 * definidos — nem na tabela nem no `override`. Nesse caso o cliente cairia nos
 * endpoints da versão 1.01 sem perceber.
 *
 * @internal
 */
export function endpointsDoLayoutPendentes(
  ambiente: Ambiente,
  layout: Layout,
  override?: Partial<AmbienteEndpoints>,
): boolean {
  return servicosPendentesDoLayout(ambiente, layout, override).length > 0;
}

/**
 * `tpAmb` (DPS e pedido de evento) correspondente ao ambiente do cliente:
 * Produção → `'1'`; Produção Restrita → `'2'` (Homologação). Aceita tanto
 * `Ambiente` (`NfseClient`) quanto `TipoAmbiente` (`NfseClientFake`) — os dois
 * usam o valor `'PRODUCAO'` para produção.
 */
export function tpAmbDoAmbiente(ambiente: Ambiente | TipoAmbiente): TipoAmbienteDps {
  return ambiente === Ambiente.Producao ? TipoAmbienteDps.Producao : TipoAmbienteDps.Homologacao;
}
