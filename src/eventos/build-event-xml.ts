// Import default: o entry ESM do fast-xml-builder só exporta default (o named
// `Builder` do .d.ts não existe em runtime).
import XMLBuilder from 'fast-xml-builder';
import { RuleViolationError } from '../errors/validation.js';
import type {
  AmbienteGeradorEvento,
  JustificativaCancelamento,
  JustificativaSubstituicao,
  TipoAmbienteDps,
  TipoEventoNfse,
} from '../nfse/enums.js';
import { assertLayout, type Layout } from '../nfse/layout.js';
import { VERSAO_DO_LAYOUT } from '../nfse/layout-ids.js';
import { DEFAULT_VER_APLIC } from '../version.js';
import { ATTR_PREFIX } from '../xml/parser.js';
import { buildEventoPedidoId } from './event-id.js';

const NFSE_NS = 'http://www.sped.fazenda.gov.br/nfse';

export interface BuildEventoXmlOptions {
  /**
   * Layout do pedido — obrigatório, sem default. Define o atributo `versao`
   * (`1.01` no `nt004`, `1.02` no `nt009`) e o pattern da chave no `Id`.
   */
  readonly layout: Layout;
  readonly includeXmlDeclaration?: boolean;
}

/** Identificação do autor do evento — CNPJ ou CPF (discriminated union). */
export type AutorEvento = { readonly CNPJ: string } | { readonly CPF: string };

export interface BuildCancelamentoXmlParams {
  readonly chaveAcesso: string;
  readonly autor: AutorEvento;
  readonly cMotivo: JustificativaCancelamento;
  readonly xMotivo: string;
  readonly tpAmb?: TipoAmbienteDps;
  readonly verAplic?: string;
  readonly dhEvento?: Date;
  /** Ambiente gerador do evento. Default `SefinNacional`. */
  readonly ambGer?: AmbienteGeradorEvento;
}

export interface BuildSubstituicaoXmlParams {
  readonly chaveOriginal: string;
  readonly chaveSubstituta: string;
  readonly autor: AutorEvento;
  readonly cMotivo: JustificativaSubstituicao;
  readonly xMotivo?: string;
  readonly tpAmb?: TipoAmbienteDps;
  readonly verAplic?: string;
  readonly dhEvento?: Date;
  readonly ambGer?: AmbienteGeradorEvento;
}

const DEFAULT_TP_AMB = '2' as TipoAmbienteDps;
const TIPO_CANCELAMENTO = '101101' as TipoEventoNfse;
const TIPO_CANCELAMENTO_SUBSTITUICAO = '105102' as TipoEventoNfse;

const xmlBuilder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: ATTR_PREFIX,
  suppressEmptyNode: true,
  processEntities: true,
});

/**
 * Constrói o XML de pedido de registro do evento de **cancelamento** (101101).
 * Segue a sequência do `TCInfPedReg` e coloca o detalhe em `<e101101>`. O
 * `options.layout` é obrigatório: define o atributo `versao` do pedido.
 */
export function buildCancelamentoXml(
  params: BuildCancelamentoXmlParams,
  options: BuildEventoXmlOptions,
): string {
  const layout = assertLayout((options as { readonly layout?: unknown } | undefined)?.layout);
  const Id = buildEventoPedidoId({
    layout,
    chaveAcesso: params.chaveAcesso,
    tipoEvento: TIPO_CANCELAMENTO,
  });
  const detEvento = {
    e101101: {
      xDesc: 'Cancelamento de NFS-e',
      cMotivo: params.cMotivo,
      xMotivo: params.xMotivo,
    },
  };
  return renderPedRegEvento(Id, params, detEvento, options);
}

/**
 * Constrói o XML de um pedRegEvento de **cancelamento por substituição** (105102).
 *
 * @deprecated O contribuinte **não** registra o evento 105102: ele é gerado
 * pelo Sistema Nacional NFS-e (autor=MEmis) ao receber a nova DPS com
 * `infDPS/subst` via `POST /nfse` — use `substituir()`. Este builder permanece
 * como representação de baixo nível do evento (útil para leitura/inspeção e
 * testes de XSD), mas enviá-lo como contribuinte é rejeitado pela Sefin (E0813:
 * autor ≠ MEmis; E0845: 105102 já vinculado pelo sistema). E2032 (nt004) /
 * E1638 (nt009) — assinatura pelo município emissor — só são executadas pelo
 * ADN (coluna SEFIN = X no Anexo II), não na recepção do pedido.
 */
export function buildSubstituicaoXml(
  params: BuildSubstituicaoXmlParams,
  options: BuildEventoXmlOptions,
): string {
  const layout = assertLayout((options as { readonly layout?: unknown } | undefined)?.layout);
  const Id = buildEventoPedidoId({
    layout,
    chaveAcesso: params.chaveOriginal,
    tipoEvento: TIPO_CANCELAMENTO_SUBSTITUICAO,
  });
  const detEvento = {
    e105102: {
      xDesc: 'Cancelamento de NFS-e por Substituição',
      cMotivo: params.cMotivo,
      ...(params.xMotivo ? { xMotivo: params.xMotivo } : {}),
      chSubstituta: params.chaveSubstituta,
    },
  };
  return renderPedRegEvento(
    Id,
    { ...params, chaveAcesso: params.chaveOriginal },
    detEvento,
    options,
  );
}

function renderPedRegEvento(
  Id: string,
  params: {
    readonly chaveAcesso: string;
    readonly autor: AutorEvento;
    readonly tpAmb?: TipoAmbienteDps;
    readonly verAplic?: string;
    readonly dhEvento?: Date;
    readonly ambGer?: AmbienteGeradorEvento;
  },
  detEvento: object,
  options: BuildEventoXmlOptions,
): string {
  const autor =
    'CNPJ' in params.autor ? { CNPJAutor: params.autor.CNPJ } : { CPFAutor: params.autor.CPF };

  const verAplic = params.verAplic ?? DEFAULT_VER_APLIC;
  if (verAplic.length < 1 || verAplic.length > 20) {
    throw new RuleViolationError(
      `verAplic deve ter entre 1 e 20 caracteres (atual: ${verAplic.length}) — per TSVerAplic do RTC v1.01`,
      'TSVerAplic',
    );
  }
  // Sequência do infPedReg per Anexo II SEFIN_ADN v1.00-20251226: nPedRegEvento
  // foi removido tanto do corpo quanto da composição do Id (era a antiga
  // RTC v1.01). Manter o elemento ou os 3 dígitos extras no Id causa rejeição.
  const root = {
    pedRegEvento: {
      [`${ATTR_PREFIX}xmlns`]: NFSE_NS,
      [`${ATTR_PREFIX}versao`]: VERSAO_DO_LAYOUT[options.layout],
      infPedReg: {
        [`${ATTR_PREFIX}Id`]: Id,
        tpAmb: params.tpAmb ?? DEFAULT_TP_AMB,
        verAplic,
        dhEvento: formatDateTime(params.dhEvento ?? new Date()),
        ...autor,
        chNFSe: params.chaveAcesso,
        ...detEvento,
      },
    },
  };
  // ambGer is not part of TCInfPedReg — it lives on TCInfEvento (response side).
  // We therefore ignore params.ambGer here and keep it only for API symmetry.
  void params.ambGer;

  const body = xmlBuilder.build(root) as string;
  return options.includeXmlDeclaration === false
    ? body
    : `<?xml version="1.0" encoding="UTF-8"?>${body}`;
}

function formatDateTime(d: Date): string {
  // Same rule as DPS: YYYY-MM-DDTHH:MM:SS-03:00 (Brasília, no DST).
  const BR_OFFSET_MIN = -180;
  const shifted = new Date(d.getTime() + BR_OFFSET_MIN * 60_000);
  return `${shifted.toISOString().slice(0, 19)}-03:00`;
}
