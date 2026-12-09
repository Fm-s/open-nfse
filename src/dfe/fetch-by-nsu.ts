import type { TipoAmbiente } from '../ambiente.js';
import { NetworkError } from '../errors/http.js';
import { RuleViolationError } from '../errors/validation.js';
import type { HttpClient } from '../http/client.js';
import { gzipBase64DecodeToText } from '../http/encoding.js';
import type {
  DistributedDocument,
  FetchByNsuOptions,
  NsuQueryResult,
  ProcessingMessage,
  StatusDistribuicao,
  TipoConsultaDistribuicao,
  TipoDocumento,
  TipoEvento,
} from './types.js';

interface AdnLoteDistribuicaoResponse {
  readonly TipoConsulta?: TipoConsultaDistribuicao | null;
  readonly StatusProcessamento: StatusDistribuicao;
  readonly LoteDFe: AdnDistribuicaoNSU[] | null;
  readonly Alertas: AdnMensagemProcessamento[] | null;
  readonly Erros: AdnMensagemProcessamento[] | null;
  readonly TipoAmbiente: TipoAmbiente;
  readonly VersaoAplicativo: string;
  readonly DataHoraProcessamento: string;
}

interface AdnDistribuicaoNSU {
  readonly NSU: number | null;
  readonly ChaveAcesso: string | null;
  readonly TipoDocumento: TipoDocumento;
  readonly TipoEvento: TipoEvento | null;
  readonly ArquivoXml: string | null;
  readonly DataHoraGeracao: string | null;
}

interface AdnMensagemProcessamento {
  readonly Codigo: string | null;
  readonly Descricao: string | null;
  readonly Complemento: string | null;
}

export async function fetchByNsu(
  httpClient: HttpClient,
  ultimoNsu: number,
  options?: FetchByNsuOptions,
): Promise<NsuQueryResult> {
  if (options?.cnpjConsulta !== undefined && options.cpfConsulta !== undefined) {
    throw new RuleViolationError(
      'Somente um dos campos cnpjConsulta ou cpfConsulta deve ser preenchido — per E2244',
      'E2244',
    );
  }
  // ADN Contribuintes returns 400/404 with the full LoteDistribuicaoNSUResponse
  // body when the request is rejected or there are no pending documents. The
  // HTTP status isn't an error signal for this endpoint — the StatusProcessamento
  // field inside the body is.
  const raw = await httpClient.get<AdnLoteDistribuicaoResponse>(buildPath(ultimoNsu, options), {
    acceptedStatuses: [400, 404],
  });
  // Sanity-check the body shape. Se um proxy/WAF na frente do ADN responder
  // 400/404 com um HTML/JSON genérico, os campos obrigatórios não vêm — tratar
  // como "caught up" silenciosamente esconderia um problema de infra. Ao
  // invés, lança `NetworkError` para o caller ver.
  if (raw === null || typeof raw !== 'object' || typeof raw.StatusProcessamento !== 'string') {
    throw new NetworkError(
      'response do ADN sem campo `StatusProcessamento` — provavelmente proxy/WAF respondeu no lugar do serviço',
    );
  }
  const documentos = (raw.LoteDFe ?? []).map(mapDocument);

  return {
    status: raw.StatusProcessamento,
    documentos,
    alertas: (raw.Alertas ?? []).map(mapMessage),
    erros: (raw.Erros ?? []).map(mapMessage),
    ultimoNsu: documentos.reduce((max, doc) => Math.max(max, doc.nsu), ultimoNsu),
    ...(raw.TipoConsulta ? { tipoConsulta: raw.TipoConsulta } : {}),
    tipoAmbiente: raw.TipoAmbiente,
    versaoAplicativo: raw.VersaoAplicativo,
    dataHoraProcessamento: new Date(raw.DataHoraProcessamento),
  };
}

function buildPath(ultimoNsu: number, options?: FetchByNsuOptions): string {
  const query = new URLSearchParams();
  if (options?.cnpjConsulta !== undefined) {
    query.set('cnpjConsulta', options.cnpjConsulta);
  }
  if (options?.cpfConsulta !== undefined) {
    query.set('cpfConsulta', options.cpfConsulta);
  }
  if (options?.lote !== undefined) {
    query.set('lote', String(options.lote));
  }
  const suffix = query.toString();
  return `/DFe/${ultimoNsu}${suffix ? `?${suffix}` : ''}`;
}

function mapDocument(wire: AdnDistribuicaoNSU): DistributedDocument {
  return {
    nsu: wire.NSU ?? 0,
    chaveAcesso: wire.ChaveAcesso ?? '',
    tipoDocumento: wire.TipoDocumento,
    tipoEvento: wire.TipoEvento,
    xmlDocumento: wire.ArquivoXml ? gzipBase64DecodeToText(wire.ArquivoXml) : '',
    dataHoraGeracao: wire.DataHoraGeracao ? new Date(wire.DataHoraGeracao) : new Date(0),
  };
}

function mapMessage(wire: AdnMensagemProcessamento): ProcessingMessage {
  return {
    codigo: wire.Codigo ?? '',
    descricao: wire.Descricao ?? '',
    complemento: wire.Complemento,
  };
}
