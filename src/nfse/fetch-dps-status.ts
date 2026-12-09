import { TipoAmbiente } from '../ambiente.js';
import { HttpStatusError, NetworkError, NotFoundError } from '../errors/http.js';
import { InvalidDpsIdError } from '../errors/validation.js';
import type { HttpClient } from '../http/client.js';

/**
 * Pattern do `infDPS.Id` — `DPS` + 42 caracteres (cLocEmi 7 + tpInsc 1 +
 * inscFederal 14 + serie 5 + nDPS 15 = 42). Total 45 chars (TSIdDPS).
 * Bundle RTC v1.01-20260727: inscrição federal alfanumérica quando tpInsc=2
 * (CNPJ); numérica quando tpInsc=1 (CPF com zeros à esquerda).
 */
export const REGEX_DPS_ID = /^DPS[0-9]{7}(?:1[0-9]{14}|2[0-9A-Z]{14})[0-9]{20}$/;

/** Resposta de `GET /dps/{id}` quando há NFS-e gerada. */
export interface DpsStatusResult {
  readonly chaveAcesso: string;
  readonly idDps: string;
  readonly tipoAmbiente: TipoAmbiente;
  readonly versaoAplicativo: string;
  readonly dataHoraProcessamento: Date;
}

interface SefinDpsGetResponse {
  readonly tipoAmbiente: 1 | 2;
  readonly versaoAplicativo: string;
  readonly dataHoraProcessamento: string;
  readonly chaveAcesso: string;
}

/**
 * Consulta `/dps/{id}` nas duas formas que a Sefin já aceitou para o Id.
 *
 * A Sefin Nacional atual (SefinNacional_1.8.0, release 3 da NT 009 — conferido
 * em Produção Restrita em 09/12/2026) só aceita os **42 caracteres** do Id,
 * sem o prefixo `DPS`: com o prefixo responde `400 E2400 "O ID da DPS deve
 * conter 42 números"`. Versões anteriores aceitavam o `infDPS.Id` completo.
 *
 * A forma curta vai primeiro. Um 400 ou 404 dela ainda não decide nada — uma
 * Sefin que só conheça a forma completa poderia responder assim —, então a
 * forma completa é tentada; se ela for recusada com 400 (a Sefin atual), vale
 * a resposta da forma curta. Importa para o replay, que só descarta uma
 * emissão diante de um 404 de verdade.
 */
async function consultarDps<T>(
  idDps: string,
  requisitar: (path: string) => Promise<T>,
): Promise<T> {
  try {
    return await requisitar(`/dps/${idDps.slice('DPS'.length)}`);
  } catch (curta) {
    if (!(curta instanceof HttpStatusError) || (curta.status !== 400 && curta.status !== 404)) {
      throw curta;
    }
    try {
      return await requisitar(`/dps/${idDps}`);
    } catch (completa) {
      if (completa instanceof HttpStatusError && completa.status === 400) throw curta;
      throw completa;
    }
  }
}

/**
 * `GET /dps/{id}` — consulta o SEFIN pela chave de acesso da NFS-e a partir
 * de um `infDPS.Id`. Uso primário: **reconciliação pós-timeout** — se um
 * `emitir()` não retornou e você tem o idDps persistido, essa chamada revela
 * se a Receita chegou a gerar a NFS-e.
 *
 * `idDps` é o `infDPS.Id` completo (45 caracteres, com o prefixo `DPS`); a lib
 * cuida da forma que a Sefin espera na URL. O `idDps` do resultado é o mesmo
 * que foi informado.
 *
 * Retorna `DpsStatusResult` (com `chaveAcesso`) quando há NFS-e; lança
 * `NotFoundError` (HTTP 404) quando não há; lança `InvalidDpsIdError`
 * se o formato do id for inválido e `NetworkError` se o 200 vier sem
 * `chaveAcesso` no corpo.
 */
export async function fetchDpsStatus(
  httpClient: HttpClient,
  idDps: string,
): Promise<DpsStatusResult> {
  if (!REGEX_DPS_ID.test(idDps)) {
    throw new InvalidDpsIdError(idDps);
  }
  const raw = await consultarDps(idDps, (path) =>
    httpClient.get<SefinDpsGetResponse | undefined | null>(path),
  );
  // 200 sem corpo (ou sem chaveAcesso) não diz nada sobre a NFS-e: erro de rede
  // tipado (transiente) em vez de um TypeError — quem reconcilia não deleta.
  if (raw == null || typeof raw !== 'object' || typeof raw.chaveAcesso !== 'string') {
    throw new NetworkError(`GET /dps/${idDps} devolveu 200 sem chaveAcesso no corpo`);
  }
  return {
    chaveAcesso: raw.chaveAcesso,
    idDps,
    tipoAmbiente: raw.tipoAmbiente === 1 ? TipoAmbiente.Producao : TipoAmbiente.Homologacao,
    versaoAplicativo: raw.versaoAplicativo,
    dataHoraProcessamento: new Date(raw.dataHoraProcessamento),
  };
}

/**
 * `HEAD /dps/{id}` — verifica existência sem baixar o body. Mais barato que
 * `fetchDpsStatus` para checks bulk de reconciliação. Retorna `true` se há
 * NFS-e gerada, `false` se não (404). Propaga outros erros HTTP.
 */
export async function existsDpsStatus(httpClient: HttpClient, idDps: string): Promise<boolean> {
  if (!REGEX_DPS_ID.test(idDps)) {
    throw new InvalidDpsIdError(idDps);
  }
  try {
    await consultarDps(idDps, (path) => httpClient.head(path));
    return true;
  } catch (err) {
    if (err instanceof NotFoundError) return false;
    throw err;
  }
}
