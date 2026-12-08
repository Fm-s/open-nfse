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
 * `specs/standards-watch.md`); as URLs entram junto com
 * `VERSAO_DO_LAYOUT.nt009 = '1.02'` (um teste exige as duas mudanças juntas).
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
    ...override,
  };
}

/**
 * `true` quando o layout tem endpoints próprios nesse ambiente
 * ({@link LAYOUT_ENDPOINTS}), mas a Sefin dele ainda não está definida — nem na
 * tabela nem no `override`. Nesse caso o cliente cairia nos endpoints da versão
 * 1.01 sem perceber.
 *
 * @internal
 */
export function endpointsDoLayoutPendentes(
  ambiente: Ambiente,
  layout: Layout,
  override?: Partial<AmbienteEndpoints>,
): boolean {
  const doLayout = LAYOUT_ENDPOINTS[layout]?.[ambiente];
  return doLayout !== undefined && !doLayout.sefin && !override?.sefin;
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
