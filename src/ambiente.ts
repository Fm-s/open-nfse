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

/**
 * Endpoints que mudam com o layout, por ambiente — sobrepostos a
 * {@link AMBIENTE_ENDPOINTS}.
 *
 * O CGNFS-e publica a NT 009 (releases 1 a 3) como **versão 1.02** dos leiautes,
 * em **endpoints novos** de emissão da Sefin Nacional e de compartilhamento do
 * ADN, que operam junto com os atuais (versão 1.01, que seguem com os schemas da
 * NT 004) durante a transição (notícia de 04/12/2026). DANFSe e parâmetros
 * municipais não mudam.
 *
 * **Pendente:** as URLs da versão 1.02 não estavam publicadas no Portal da
 * NFS-e em 07/12/2026 (consulta às 11h34). Enquanto isso o `nt009` cai nos
 * endpoints de {@link AMBIENTE_ENDPOINTS}; use `NfseClientConfig.endpoints`
 * para apontar para as URLs novas assim que saírem.
 */
export const LAYOUT_ENDPOINTS = {
  nt004: {
    [Ambiente.ProducaoRestrita]: {},
    [Ambiente.Producao]: {},
  },
  nt009: {
    // PENDENTE: `sefin` e `adn` da versão 1.02 (Produção Restrita e Produção).
    [Ambiente.ProducaoRestrita]: {},
    [Ambiente.Producao]: {},
  },
} as const satisfies Record<Layout, Record<Ambiente, Partial<AmbienteEndpoints>>>;

/**
 * Endpoints efetivos de um cliente: os do ambiente ({@link AMBIENTE_ENDPOINTS}),
 * os do layout por cima ({@link LAYOUT_ENDPOINTS}) e, por último, o `override`
 * do chamador (`NfseClientConfig.endpoints`).
 */
export function endpointsDoLayout(
  ambiente: Ambiente,
  layout: Layout,
  override?: Partial<AmbienteEndpoints>,
): AmbienteEndpoints {
  return {
    ...AMBIENTE_ENDPOINTS[ambiente],
    ...LAYOUT_ENDPOINTS[layout][ambiente],
    ...override,
  };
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
