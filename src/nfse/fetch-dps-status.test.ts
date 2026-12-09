import { MockAgent } from 'undici';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpStatusError, NotFoundError, ServerError } from '../errors/http.js';
import { InvalidDpsIdError } from '../errors/validation.js';
import { HttpClient } from '../http/client.js';
import { existsDpsStatus, fetchDpsStatus } from './fetch-dps-status.js';

const ORIGEM = 'https://sefin.example.test';
const BASE = `${ORIGEM}/SefinNacional`;
// infDPS.Id: `DPS` + 42 caracteres (TSIdDPS).
const ID_DPS = 'DPS211130020057475300010049009000001796859222';
const ID_42 = ID_DPS.slice(3);
const CHAVE = '211130022005747530001000000000000001261249009EDJP0';
const CORPO_OK = {
  tipoAmbiente: 2,
  versaoAplicativo: 'SefinNacional_1.8.0',
  dataHoraProcessamento: '2026-12-09T20:33:40-03:00',
  idDps: ID_42,
  chaveAcesso: CHAVE,
};
// Resposta real da Sefin (Produção Restrita, 09/12/2026) ao Id com o prefixo.
const E2400 = {
  tipoAmbiente: 2,
  erro: {
    codigo: 'E2400',
    descricao: 'Identificador mal formado. O ID da DPS deve conter 42 números.',
  },
};

describe('GET/HEAD /dps/{id}', () => {
  let mockAgent: MockAgent;
  let http: HttpClient;
  const sefin = () => mockAgent.get(ORIGEM);

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    http = new HttpClient({ baseUrl: BASE, dispatcher: mockAgent });
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  it('consulta pelos 42 caracteres do Id, sem o prefixo DPS', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'GET' })
      .reply(200, CORPO_OK);
    const r = await fetchDpsStatus(http, ID_DPS);
    expect(r.chaveAcesso).toBe(CHAVE);
    // O resultado devolve o infDPS.Id que o chamador informou.
    expect(r.idDps).toBe(ID_DPS);
    mockAgent.assertNoPendingInterceptors();
  });

  it('nota inexistente na Sefin atual: 404 sem prefixo e E2400 com prefixo → NotFoundError', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'GET' })
      .reply(404, {});
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_DPS}`, method: 'GET' })
      .reply(400, E2400);
    await expect(fetchDpsStatus(http, ID_DPS)).rejects.toBeInstanceOf(NotFoundError);
    mockAgent.assertNoPendingInterceptors();
  });

  it('Sefin que só aceita o Id com o prefixo: recusa a forma curta e responde à forma completa', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'GET' })
      .reply(400, {});
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_DPS}`, method: 'GET' })
      .reply(200, { ...CORPO_OK, idDps: ID_DPS });
    expect((await fetchDpsStatus(http, ID_DPS)).chaveAcesso).toBe(CHAVE);
    mockAgent.assertNoPendingInterceptors();
  });

  it('um 404 da forma curta não é conclusivo se a forma completa encontra a nota', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'GET' })
      .reply(404, {});
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_DPS}`, method: 'GET' })
      .reply(200, CORPO_OK);
    expect((await fetchDpsStatus(http, ID_DPS)).chaveAcesso).toBe(CHAVE);
  });

  it('as duas formas recusadas com 400: propaga o erro da primeira', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'GET' })
      .reply(400, E2400);
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_DPS}`, method: 'GET' })
      .reply(400, E2400);
    const erro = await fetchDpsStatus(http, ID_DPS).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(HttpStatusError);
    expect((erro as HttpStatusError).status).toBe(400);
  });

  it('erro de servidor não dispara a segunda tentativa', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'GET' })
      .reply(503, 'fora');
    await expect(fetchDpsStatus(http, ID_DPS)).rejects.toBeInstanceOf(ServerError);
    mockAgent.assertNoPendingInterceptors();
  });

  it('existsDpsStatus: true com 200; false com 404 + E2400; propaga 5xx', async () => {
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'HEAD' })
      .reply(200);
    expect(await existsDpsStatus(http, ID_DPS)).toBe(true);

    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'HEAD' })
      .reply(404);
    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_DPS}`, method: 'HEAD' })
      .reply(400);
    expect(await existsDpsStatus(http, ID_DPS)).toBe(false);

    sefin()
      .intercept({ path: `/SefinNacional/dps/${ID_42}`, method: 'HEAD' })
      .reply(500);
    await expect(existsDpsStatus(http, ID_DPS)).rejects.toBeInstanceOf(ServerError);
    mockAgent.assertNoPendingInterceptors();
  });

  it('Id fora do TSIdDPS é recusado antes de tocar a rede', async () => {
    await expect(fetchDpsStatus(http, ID_42)).rejects.toBeInstanceOf(InvalidDpsIdError);
    await expect(existsDpsStatus(http, 'not-an-id')).rejects.toBeInstanceOf(InvalidDpsIdError);
  });
});
