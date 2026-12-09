import type { TipoAmbiente } from '../ambiente.js';

export enum StatusDistribuicao {
  Rejeicao = 'REJEICAO',
  NenhumDocumento = 'NENHUM_DOCUMENTO_LOCALIZADO',
  DocumentosEncontrados = 'DOCUMENTOS_LOCALIZADOS',
}

/**
 * Como o ADN autorizou a consulta de DF-e (manual do ADN para contribuintes
 * v1.1, 03/11/2026; `TipoConsultaDistribuicao` no Swagger). Os valores são os
 * do fio.
 */
export enum TipoConsultaDistribuicao {
  /** Documentos do próprio titular do certificado. */
  InscricaoCertificado = 'InscricaoCertificado',
  /** CNPJ consultado com o mesmo CNPJ base do certificado. */
  CnpjBase = 'CnpjBase',
  /** Outra inscrição, mediante procuração eletrônica. */
  Procuracao = 'Procuracao',
}

export enum TipoDocumento {
  Nenhum = 'NENHUM',
  Dps = 'DPS',
  PedidoRegistroEvento = 'PEDIDO_REGISTRO_EVENTO',
  Nfse = 'NFSE',
  Evento = 'EVENTO',
  Cnc = 'CNC',
}

export enum TipoEvento {
  Cancelamento = 'CANCELAMENTO',
  SolicitacaoCancelamentoAnaliseFiscal = 'SOLICITACAO_CANCELAMENTO_ANALISE_FISCAL',
  CancelamentoPorSubstituicao = 'CANCELAMENTO_POR_SUBSTITUICAO',
  CancelamentoDeferidoAnaliseFiscal = 'CANCELAMENTO_DEFERIDO_ANALISE_FISCAL',
  CancelamentoIndeferidoAnaliseFiscal = 'CANCELAMENTO_INDEFERIDO_ANALISE_FISCAL',
  ConfirmacaoPrestador = 'CONFIRMACAO_PRESTADOR',
  RejeicaoPrestador = 'REJEICAO_PRESTADOR',
  ConfirmacaoTomador = 'CONFIRMACAO_TOMADOR',
  RejeicaoTomador = 'REJEICAO_TOMADOR',
  ConfirmacaoIntermediario = 'CONFIRMACAO_INTERMEDIARIO',
  RejeicaoIntermediario = 'REJEICAO_INTERMEDIARIO',
  ConfirmacaoTacita = 'CONFIRMACAO_TACITA',
  AnulacaoRejeicao = 'ANULACAO_REJEICAO',
  CancelamentoPorOficio = 'CANCELAMENTO_POR_OFICIO',
  BloqueioPorOficio = 'BLOQUEIO_POR_OFICIO',
  DesbloqueioPorOficio = 'DESBLOQUEIO_POR_OFICIO',
  InclusaoNfseDan = 'INCLUSAO_NFSE_DAN',
  TributosNfseRecolhidos = 'TRIBUTOS_NFSE_RECOLHIDOS',
}

export interface ProcessingMessage {
  readonly codigo: string;
  readonly descricao: string;
  readonly complemento: string | null;
}

export interface DistributedDocument {
  readonly nsu: number;
  readonly chaveAcesso: string;
  readonly tipoDocumento: TipoDocumento;
  readonly tipoEvento: TipoEvento | null;
  readonly xmlDocumento: string;
  readonly dataHoraGeracao: Date;
}

export interface NsuQueryResult {
  readonly status: StatusDistribuicao;
  readonly documentos: DistributedDocument[];
  readonly alertas: ProcessingMessage[];
  readonly erros: ProcessingMessage[];
  /**
   * Cursor for the next page: max NSU across the returned batch, or the input
   * NSU if the batch is empty. Feed this back as `ultimoNsu` on the next call.
   */
  readonly ultimoNsu: number;
  /**
   * Como a consulta foi autorizada. Nas respostas de rejeição o ADN devolve
   * `InscricaoCertificado` por padrão; ausente quando o ADN não informa.
   */
  readonly tipoConsulta?: TipoConsultaDistribuicao;
  readonly tipoAmbiente: TipoAmbiente;
  readonly versaoAplicativo: string;
  readonly dataHoraProcessamento: Date;
}

export interface FetchByNsuOptions {
  /**
   * CNPJ (14 caracteres) cujos documentos consultar. Com o mesmo CNPJ base do
   * certificado, a consulta é autorizada sem procuração; com outro CNPJ base,
   * só com procuração eletrônica outorgada ao titular do certificado (senão
   * o ADN rejeita com E2245).
   */
  readonly cnpjConsulta?: string;
  /**
   * CPF (11 dígitos) cujos documentos consultar, mediante procuração (manual
   * do ADN para contribuintes v1.1, 03/11/2026). Não pode ser informado junto
   * de `cnpjConsulta` — a lib lança `RuleViolationError` (`rule: 'E2244'`)
   * antes de tocar a rede.
   */
  readonly cpfConsulta?: string;
  readonly lote?: boolean;
}
