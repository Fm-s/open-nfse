import { TipoAmbiente } from '../ambiente.js';
import type { A1Certificate } from '../certificate/types.js';
import { NetworkError } from '../errors/http.js';
import {
  ReceitaRejectionError,
  receitaRejectionFromResponseErro,
  UnreadableRegisteredEventoError,
} from '../errors/receita.js';
import type { HttpClient } from '../http/client.js';
import { gzipBase64DecodeToText, gzipBase64Encode } from '../http/encoding.js';
import type { EventoProcessado } from './parse-event.js';
import { parseEventoXml } from './parse-event.js';
import { signPedRegEventoXml } from './sign-event.js';

/** Resultado do POST de um evento (cancelamento ou substituição). */
export interface EventoResult {
  /** XML cru do `<evento>` retornado pela Sefin, assinado. */
  readonly xmlEvento: string;
  /** Árvore tipada do evento. */
  readonly evento: EventoProcessado;
  readonly tipoAmbiente: TipoAmbiente;
  readonly versaoAplicativo: string;
  readonly dataHoraProcessamento: Date;
}

interface SefinEventoSuccessBody {
  readonly tipoAmbiente: 1 | 2;
  readonly versaoAplicativo: string;
  readonly dataHoraProcessamento: string;
  readonly eventoXmlGZipB64: string;
}

interface SefinEventoErrorBody {
  readonly tipoAmbiente?: 1 | 2;
  readonly versaoAplicativo?: string;
  readonly dataHoraProcessamento?: string;
  // SEFIN devolve `erro` como array em eventos rejeitados, mesmo o Swagger
  // declarando objeto único. `receitaRejectionFromResponseErro` aceita os
  // dois formatos — espelhamos a união aqui.
  readonly erro?:
    | { codigo?: string; descricao?: string; complemento?: string }
    | ReadonlyArray<{ codigo?: string; descricao?: string; complemento?: string }>;
}

type SefinEventoBody = SefinEventoSuccessBody | SefinEventoErrorBody;

/**
 * Assina (se ainda não estiver), comprime em gzip+base64 e posta um XML de
 * `<pedRegEvento>` no SEFIN. Retorna o evento processado ou lança
 * `ReceitaRejectionError` com o corpo `ResponseErro`. Resposta sem corpo →
 * `NetworkError` (não se sabe se o evento foi registrado); evento registrado
 * cuja resposta não pode ser lida → `UnreadableRegisteredEventoError`.
 *
 * Passe `xmlJaAssinado: true` quando estiver reenviando um XML que já veio
 * assinado do RetryStore — nesse caso a assinatura é preservada.
 */
export async function postEvento(
  httpClient: HttpClient,
  certificate: A1Certificate,
  chaveAcesso: string,
  xmlPedido: string,
  options?: { xmlJaAssinado?: boolean },
): Promise<EventoResult & { xmlAssinado: string }> {
  const xmlAssinado = options?.xmlJaAssinado
    ? xmlPedido
    : signPedRegEventoXml(xmlPedido, certificate);
  const pedidoRegistroEventoXmlGZipB64 = gzipBase64Encode(xmlAssinado);

  const body = await httpClient.post<SefinEventoBody | null | undefined>(
    `/nfse/${chaveAcesso}/eventos`,
    { pedidoRegistroEventoXmlGZipB64 },
    { acceptedStatuses: [400, 422] },
  );

  if (body == null || typeof body !== 'object') {
    throw new NetworkError(
      `POST /nfse/${chaveAcesso}/eventos respondeu sem corpo — o evento pode ter sido registrado`,
    );
  }

  if (isSuccessBody(body)) {
    // A Sefin só devolve o <evento> registrado: falha de leitura não é falha do pedido.
    let xmlEvento: string | undefined;
    let evento: EventoProcessado;
    try {
      xmlEvento = gzipBase64DecodeToText(body.eventoXmlGZipB64);
      evento = parseEventoXml(xmlEvento);
    } catch (cause) {
      // Com mensagem de erro no corpo, é rejeição: dizer que o evento foi
      // registrado faria o chamador dar por cancelada uma nota ativa.
      const rejection = receitaRejectionFromResponseErro(body, { cause });
      if (rejection) throw rejection;
      throw new UnreadableRegisteredEventoError({
        chaveAcesso,
        ...(xmlEvento !== undefined ? { xmlEvento } : {}),
        cause,
      });
    }
    return {
      xmlAssinado: xmlAssinado,
      xmlEvento,
      evento,
      tipoAmbiente: body.tipoAmbiente === 1 ? TipoAmbiente.Producao : TipoAmbiente.Homologacao,
      versaoAplicativo: body.versaoAplicativo,
      dataHoraProcessamento: new Date(body.dataHoraProcessamento),
    };
  }

  const rejection = receitaRejectionFromResponseErro(body);
  if (rejection) throw rejection;

  throw new ReceitaRejectionError({
    mensagens: [
      {
        codigo: 'UNKNOWN',
        descricao: `Corpo de erro sem mensagens reconhecíveis: ${JSON.stringify(body)}`,
      },
    ],
  });
}

function isSuccessBody(body: SefinEventoBody): body is SefinEventoSuccessBody {
  const evento = (body as SefinEventoSuccessBody).eventoXmlGZipB64;
  return typeof evento === 'string' && evento.length > 0;
}
