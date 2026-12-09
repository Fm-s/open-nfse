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
  readonly parametrosMunicipais: string;
}

export const AMBIENTE_ENDPOINTS = {
  [Ambiente.ProducaoRestrita]: {
    sefin: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
    adn: 'https://adn.producaorestrita.nfse.gov.br/contribuintes',
    parametrosMunicipais: 'https://adn.producaorestrita.nfse.gov.br/parametrizacao',
  },
  [Ambiente.Producao]: {
    sefin: 'https://sefin.nfse.gov.br/SefinNacional',
    adn: 'https://adn.nfse.gov.br/contribuintes',
    parametrosMunicipais: 'https://adn.nfse.gov.br/parametrizacao',
  },
} as const satisfies Record<Ambiente, AmbienteEndpoints>;

/** Serviço cujo endpoint muda com o layout: a emissão na Sefin Nacional. */
type EndpointsDoLayout = Readonly<Pick<AmbienteEndpoints, 'sefin'>>;

/**
 * Layouts com endpoint próprio, por ambiente — sobrepostos a
 * {@link AMBIENTE_ENDPOINTS} (que são os da versão 1.01, usados pelo `nt004`).
 * Os endpoints efetivos saem de {@link endpointsDoLayout}.
 *
 * A NT 009 (releases 1 a 3) é a **versão 1.02** dos leiautes e, em Produção,
 * é emitida num **endpoint novo da Sefin Nacional** ("Ambiente 2 · v1.02"),
 * que opera junto com o atual (versão 1.01, que segue com os schemas da NT 004)
 * durante a transição. URL lida do Swagger de Produção em 09/12/2026
 * (`specs/sefin-nacional-v2.openapi.json`: host `sefin.nfse.gov.br`, basePath
 * `/v2/`, mesmas rotas e mesmo contrato da versão 1.01).
 *
 * Só a Sefin muda. O "ADN v2" publicado junto (`adn.nfse.gov.br/v2`) é a API
 * de **recepção** usada pelos municípios (`POST /DFe`,
 * `specs/adn-recepcao-v2.openapi.json`); a API do ADN para contribuintes
 * (`GET /DFe/{NSU}`, usada pelo `fetchByNsu`) não tem endereço por versão e
 * segue em `adn.nfse.gov.br/contribuintes`. Parâmetros municipais também não
 * mudam.
 *
 * A Produção Restrita não é listada: lá os releases da NT 009 são implantados
 * nos endpoints atuais (um ambiente só).
 *
 * @internal
 */
export const LAYOUT_ENDPOINTS: Readonly<
  Partial<Record<Layout, Readonly<Partial<Record<Ambiente, EndpointsDoLayout>>>>>
> = {
  nt009: {
    [Ambiente.Producao]: { sefin: 'https://sefin.nfse.gov.br/v2' },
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
 * `true` quando uma DPS do layout `outro` teria sido enviada à mesma Sefin que
 * o cliente (`layout`, usando `sefinEmUso`) consulta — só então o 404 de um
 * `GET /dps/{id}` prova que a nota não existe. Layouts diferentes só
 * compartilham a Sefin quando nenhum dos dois tem endpoint próprio no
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
 * `tpAmb` (DPS e pedido de evento) correspondente ao ambiente do cliente:
 * Produção → `'1'`; Produção Restrita → `'2'` (Homologação). Aceita tanto
 * `Ambiente` (`NfseClient`) quanto `TipoAmbiente` (`NfseClientFake`) — os dois
 * usam o valor `'PRODUCAO'` para produção.
 */
export function tpAmbDoAmbiente(ambiente: Ambiente | TipoAmbiente): TipoAmbienteDps {
  return ambiente === Ambiente.Producao ? TipoAmbienteDps.Producao : TipoAmbienteDps.Homologacao;
}
