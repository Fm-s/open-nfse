import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import forge from 'node-forge';
import { MockAgent } from 'undici';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ambiente } from './ambiente.js';
import { NfseClient, type NfseClientConfig } from './client.js';
import { ForbiddenError, NetworkError, ServerError, UnauthorizedError } from './errors/http.js';
import { ReceitaRejectionError, UnreadableRegisteredEventoError } from './errors/receita.js';
import { gzipBase64Encode } from './http/encoding.js';
import type { Logger } from './logging.js';
import { createInMemoryDpsCounter } from './nfse/dps-counter.js';
import {
  JustificativaCancelamento,
  OpcaoSimplesNacional,
  RegimeEspecialTributacao,
} from './nfse/enums.js';
import type { Layout } from './nfse/layout.js';
import {
  createInMemoryRetryStore,
  MissingRetryStoreError,
  type PendingEvent,
  type RetryStore,
  RetryStoreSaveError,
} from './retry/store.js';

// Garantia comum destes testes: nenhuma operação que a Sefin possa ter aceito
// some do store nem sai como falha.

const CHAVE = '21113002200574753000100000000000146726037032711025';
const ID_DPS = 'DPS211130020057475300010000001000000000000001';
const ID_DPS_2 = 'DPS211130020057475300010000001000000000000002';
const RESTRITA = 'https://sefin.producaorestrita.nfse.gov.br';
const PRODUCAO = 'https://sefin.nfse.gov.br';
const NFSE_XML = readFileSync(join(__dirname, '..', 'specs', 'samples', `${CHAVE}.xml`), 'utf-8');
const ONTEM = new Date(Date.now() - 86_400_000);

const meta = {
  tipoAmbiente: 2,
  versaoAplicativo: 'v',
  dataHoraProcessamento: '2026-12-29T10:00:00-03:00',
};
const autorizada = { ...meta, chaveAcesso: CHAVE, nfseXmlGZipB64: gzipBase64Encode(NFSE_XML) };
const rejeicao = (codigo: string) => ({ erros: [{ codigo, descricao: `rejeição ${codigo}` }] });
const ASSINATURA =
  '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#X"><DigestValue>x</DigestValue></Reference></SignedInfo><SignatureValue>b3V0cmE=</SignatureValue><KeyInfo><X509Data><X509Certificate>c</X509Certificate></X509Data></KeyInfo></Signature>';
const EVENTO_XML = `<?xml version="1.0"?><evento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infEvento Id="EVT"><verAplic>v</verAplic><ambGer>2</ambGer><nSeqEvento>1</nSeqEvento><dhProc>2026-05-12T10:00:00Z</dhProc><nDFSe>1</nDFSe><pedRegEvento versao="1.01"><infPedReg Id="PRE"><tpAmb>2</tpAmb><verAplic>v</verAplic><dhEvento>2026-05-12T10:00:00Z</dhEvento><CNPJAutor>00000000000000</CNPJAutor><chNFSe>${CHAVE}</chNFSe><e101101><xDesc>x</xDesc><cMotivo>1</cMotivo><xMotivo>x</xMotivo></e101101></infPedReg></pedRegEvento></infEvento>${ASSINATURA}</evento>`;
const eventoAceito = { ...meta, eventoXmlGZipB64: gzipBase64Encode(EVENTO_XML) };

const base = {
  firstAttemptAt: ONTEM,
  lastAttemptAt: ONTEM,
  attempts: 1,
  lastError: { message: 'timeout', errorName: 'TimeoutError', transient: true },
};
function emissao(layout: Layout, idDps = ID_DPS): PendingEvent {
  const versao = layout === 'nt009' ? '1.02' : '1.01';
  return {
    ...base,
    id: `emission:${idDps}`,
    kind: 'emission',
    layout,
    idDps,
    emitenteCnpj: '00574753000100',
    serie: '1',
    nDPS: '1',
    xmlAssinado: `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${versao}"><infDPS Id="${idDps}"/>${ASSINATURA}</DPS>`,
  };
}
function cancelamento(extra: Partial<PendingEvent> = {}, versao = '1.01'): PendingEvent {
  return {
    ...base,
    id: `${CHAVE}:101101:cancelamento_simples`,
    kind: 'cancelamento_simples',
    chaveNfse: CHAVE,
    tipoEvento: '101101',
    cMotivo: '1',
    xmlAssinado: `<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${versao}"><infPedReg Id="PRE${CHAVE}101101"/>${ASSINATURA}</pedRegEvento>`,
    ...extra,
  } as PendingEvent;
}
async function storeCom(...entries: PendingEvent[]): Promise<RetryStore> {
  const store = createInMemoryRetryStore();
  for (const e of entries) await store.save(e);
  return store;
}
function gravador() {
  const linhas: [string, unknown][] = [];
  const log = (m: string, c?: unknown) => {
    linhas.push([m, c]);
  };
  const logger: Logger = { debug() {}, info: log, warn: log, error: log };
  return { logger, linhas };
}

describe('replay e retry — nenhuma operação se perde', () => {
  const senha = 'senha';
  let pfx: Buffer;
  let agent: MockAgent;

  beforeAll(() => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = ONTEM;
    cert.validity.notAfter = new Date(Date.now() + 86_400_000);
    const attrs = [{ name: 'commonName', value: 'TEST' }];
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, cert, senha);
    pfx = Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
  });
  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
  });
  afterEach(async () => {
    await agent.close();
  });

  function cliente<L extends Layout = 'nt004'>(extra: Partial<NfseClientConfig<L>> = {}) {
    return new NfseClient<L>({
      layout: 'nt004' as L,
      ambiente: Ambiente.ProducaoRestrita,
      certificado: { pfx, password: senha },
      dispatcher: agent,
      ...extra,
    });
  }
  const responder = (
    method: 'GET' | 'POST',
    path: string | RegExp,
    status: number,
    body: object | string,
    origem = RESTRITA,
  ) => agent.get(origem).intercept({ path, method }).reply(status, body);
  const EVENTOS = `/SefinNacional/nfse/${CHAVE}/eventos`;
  const cancelarParams = {
    chaveAcesso: CHAVE,
    autor: { CNPJ: '00574753000100' },
    cMotivo: JustificativaCancelamento.ErroEmissao,
    xMotivo: 'Erro de teste na emissão',
  } as const;
  const emitirParams = {
    emitente: {
      cnpj: '00574753000100',
      codMunicipio: '2111300',
      regime: {
        opSimpNac: OpcaoSimplesNacional.NaoOptante,
        regEspTrib: RegimeEspecialTributacao.Nenhum,
      },
    },
    serie: '1',
    servico: { cTribNac: '250101', cNBS: '123456789', descricao: 'Teste' },
    valores: { vServ: 100, pTotTrib: { pTotTribFed: 0, pTotTribEst: 0, pTotTribMun: 0 } },
    skipCepValidation: true,
  } as const;

  describe('resposta do evento', () => {
    it.each([
      [201, ''],
      [400, ''],
      [201, 'null'],
    ])(
      'cancelar: %s com corpo "%s" → retry_pending (não se sabe se foi registrado)',
      async (status, corpo) => {
        responder('POST', EVENTOS, status, corpo);
        const store = createInMemoryRetryStore();
        const c = cliente({ retryStore: store });
        const r = await c.cancelar(cancelarParams);
        expect(r.status).toBe('retry_pending');
        if (r.status !== 'retry_pending') throw new Error('status inesperado');
        expect(r.error).toBeInstanceOf(NetworkError);
        expect(await store.list()).toHaveLength(1);
        await c.close();
      },
    );

    it('replay: resposta vazia → still_pending, entrada mantida', async () => {
      responder('POST', EVENTOS, 201, '');
      const store = await storeCom(cancelamento());
      const c = cliente({ retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      expect(await store.list()).toHaveLength(1);
      await c.close();
    });

    it.each([
      ['base64 que não é gzip', 'AAAA', undefined],
      ['XML que o parser não lê', gzipBase64Encode('<evento/>'), '<evento/>'],
    ])(
      'cancelar: aceito com %s → UnreadableRegisteredEventoError, nada persistido',
      async (_n, eventoXmlGZipB64, xmlEvento) => {
        responder('POST', EVENTOS, 201, { ...meta, eventoXmlGZipB64 });
        const store = createInMemoryRetryStore();
        const c = cliente({ retryStore: store });
        // Nem um isTransient custom transforma um evento aceito em pendência.
        const err = await c
          .cancelar({ ...cancelarParams, isTransient: () => true })
          .catch((e: unknown) => e);
        expect(err).toBeInstanceOf(UnreadableRegisteredEventoError);
        expect(err).toMatchObject({ chaveAcesso: CHAVE, xmlEvento });
        expect(await store.list()).toHaveLength(0);
        await c.close();
      },
    );

    it.each(['', 'AAAA'])(
      'rejeição com eventoXmlGZipB64 "%s" é rejeição, nunca evento registrado',
      async (eventoXmlGZipB64) => {
        const corpo = {
          ...meta,
          erro: [{ codigo: 'E0822', descricao: 'prazo expirado' }],
          eventoXmlGZipB64,
        };
        responder('POST', EVENTOS, 400, corpo);
        responder('POST', EVENTOS, 400, corpo);
        const c = cliente({ retryStore: await storeCom(cancelamento()) });
        await expect(c.cancelar(cancelarParams)).rejects.toMatchObject({ codigo: 'E0822' });
        expect((await c.replayPendingEvents())[0]?.status).toBe('failed_permanent');
        await c.close();
      },
    );

    it('evento vazio sem mensagem de erro não é dado como registrado', async () => {
      responder('POST', EVENTOS, 201, { ...meta, eventoXmlGZipB64: '' });
      const c = cliente({ retryStore: createInMemoryRetryStore() });
      await expect(c.cancelar(cancelarParams)).rejects.toBeInstanceOf(ReceitaRejectionError);
      await c.close();
    });

    it('replay: aceito mas ilegível → success_unreadable, entrada removida', async () => {
      responder('POST', EVENTOS, 201, { ...meta, eventoXmlGZipB64: 'AAAA' });
      const store = await storeCom(cancelamento());
      const c = cliente({ retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('success_unreadable');
      if (item?.status !== 'success_unreadable') throw new Error('status inesperado');
      expect(item.error.chaveAcesso).toBe(CHAVE);
      expect(await store.list()).toHaveLength(0);
      await c.close();
    });

    it.each([
      [401, UnauthorizedError],
      [403, ForbiddenError],
    ])('replay: HTTP %s → still_pending + warn, entrada mantida', async (status, Erro) => {
      responder('POST', EVENTOS, status, {});
      const { logger, linhas } = gravador();
      const store = await storeCom(cancelamento());
      const c = cliente({ retryStore: store, logger });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      if (item?.status !== 'still_pending') throw new Error('status inesperado');
      expect(item.error).toBeInstanceOf(Erro);
      expect(await store.list()).toHaveLength(1);
      expect(linhas.map(([m]) => m)).toContain('nfse.replay.evento_nao_autorizado');
      await c.close();
    });

    it('replay: pendência antiga com lastError.transient=false não é apagada num 503', async () => {
      responder('POST', EVENTOS, 503, {});
      const store = await storeCom(
        cancelamento({ lastError: { ...base.lastError, transient: false } }),
      );
      const c = cliente({ retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      expect(await store.list()).toHaveLength(1);
      await c.close();
    });

    it('replay: evento nt009 gravado pelas RCs da 0.12.0 (versao 1.01) é reenviado e decidido', async () => {
      responder('POST', EVENTOS, 400, rejeicao('E1235'));
      const store = await storeCom(cancelamento({ layout: 'nt009' }, '1.01'));
      const c = cliente<'nt009'>({ layout: 'nt009', retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('failed_permanent');
      expect(await store.list()).toHaveLength(0);
      await c.close();
    });
  });

  describe('falha do RetryStore no meio da varredura', () => {
    it('save que falha não descarta a nota já autorizada na mesma varredura', async () => {
      responder('POST', '/SefinNacional/nfse', 201, autorizada);
      responder('POST', '/SefinNacional/nfse', 503, {});
      const store = await storeCom(emissao('nt004'), emissao('nt004', ID_DPS_2));
      const caiu = new Error('db down');
      store.save = async () => {
        throw caiu;
      };
      const { logger, linhas } = gravador();
      const c = cliente({ retryStore: store, logger });
      const [a, b] = await c.replayPendingEvents();
      expect(a?.status).toBe('success_emission');
      expect(a?.storeError).toBeUndefined();
      expect(b?.status).toBe('still_pending');
      if (b?.status !== 'still_pending') throw new Error('status inesperado');
      expect(b.error).toBeInstanceOf(ServerError);
      expect(b.storeError).toBe(caiu);
      expect((await store.list()).map((e) => e.id)).toEqual([`emission:${ID_DPS_2}`]);
      expect(linhas.map(([m]) => m)).toContain('nfse.replay.store_error');
      await c.close();
    });

    it('delete que falha não transforma evento aceito em failed_permanent', async () => {
      responder('POST', EVENTOS, 201, eventoAceito);
      const store = await storeCom(cancelamento());
      const caiu = new Error('db blip');
      const del = vi.spyOn(store, 'delete').mockRejectedValueOnce(caiu);
      const c = cliente({ retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('success');
      expect(item?.storeError).toBe(caiu);
      expect(del).toHaveBeenCalledTimes(1);
      await c.close();
    });

    it('delete que falha não transforma emissão autorizada em reconciliação', async () => {
      responder('POST', '/SefinNacional/nfse', 201, autorizada);
      const store = await storeCom(emissao('nt004'));
      const caiu = new Error('db blip');
      vi.spyOn(store, 'delete').mockRejectedValueOnce(caiu);
      const c = cliente({ retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item).toMatchObject({ status: 'success_emission', storeError: caiu });
      expect(item).not.toHaveProperty('reconciledFrom');
      await c.close();
    });
  });

  describe('emissão de outro layout em Produção (Sefins separadas)', () => {
    const produto = (store: RetryStore, logger?: Logger) =>
      cliente({
        ambiente: Ambiente.Producao,
        retryStore: store,
        retryPolicy: { computeNotBefore: (_e, now) => new Date(now.getTime() + 3_600_000) },
        ...(logger ? { logger } : {}),
      });
    const dpsStatus = { ...meta, chaveAcesso: CHAVE };

    it.each([
      [
        '404 na consulta',
        () => {
          responder('POST', '/SefinNacional/nfse', 400, rejeicao('E1235'), PRODUCAO);
          responder('GET', `/SefinNacional/dps/${ID_DPS.slice(3)}`, 404, {}, PRODUCAO);
          responder('GET', `/SefinNacional/dps/${ID_DPS}`, 400, {}, PRODUCAO);
        },
      ],
      [
        '429 no re-POST',
        () => {
          responder('POST', '/SefinNacional/nfse', 429, {}, PRODUCAO);
        },
      ],
      [
        '503 na consulta',
        () => {
          responder('POST', '/SefinNacional/nfse', 400, rejeicao('E1235'), PRODUCAO);
          responder('GET', `/SefinNacional/dps/${ID_DPS.slice(3)}`, 503, {}, PRODUCAO);
        },
      ],
    ])('%s: não regrava a entrada — não adia o cliente do layout dela', async (_n, preparar) => {
      preparar();
      const store = await storeCom(emissao('nt009'));
      const antes = structuredClone(await store.list());
      const save = vi.spyOn(store, 'save');
      const c = produto(store);
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      expect(save).not.toHaveBeenCalled();
      expect(await store.list()).toEqual(antes);
      await c.close();
    });

    it('nota alheia com o mesmo Id na Sefin deste cliente não apaga a pendência', async () => {
      responder('POST', '/SefinNacional/nfse', 400, rejeicao('E1235'), PRODUCAO);
      responder('GET', `/SefinNacional/dps/${ID_DPS.slice(3)}`, 200, dpsStatus, PRODUCAO);
      responder('GET', `/SefinNacional/nfse/${CHAVE}`, 200, autorizada, PRODUCAO);
      const { logger, linhas } = gravador();
      const store = await storeCom(emissao('nt009'));
      const c = produto(store, logger);
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      expect(await store.list()).toHaveLength(1);
      expect(linhas.map(([m]) => m)).toContain('nfse.replay.reconcile_outro_layout');
      await c.close();
    });

    it('nota sem XML para comparar também não apaga a pendência', async () => {
      responder('POST', '/SefinNacional/nfse', 400, rejeicao('E1235'), PRODUCAO);
      responder('GET', `/SefinNacional/dps/${ID_DPS.slice(3)}`, 200, dpsStatus, PRODUCAO);
      responder('GET', `/SefinNacional/nfse/${CHAVE}`, 403, {}, PRODUCAO);
      const store = await storeCom(emissao('nt009'));
      const c = produto(store);
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      expect(await store.list()).toHaveLength(1);
      await c.close();
    });

    it('a mesma DPS (assinatura igual) continua reconciliando como sucesso', async () => {
      const assinatura = /<SignatureValue>([^<]*)</.exec(
        NFSE_XML.slice(NFSE_XML.indexOf('<DPS '), NFSE_XML.indexOf('</DPS>')),
      )?.[1] as string;
      const e = emissao('nt009');
      const xmlAssinado = e.xmlAssinado.replace('b3V0cmE=', assinatura);
      responder('POST', '/SefinNacional/nfse', 400, rejeicao('E1235'), PRODUCAO);
      responder('GET', `/SefinNacional/dps/${ID_DPS.slice(3)}`, 200, dpsStatus, PRODUCAO);
      responder('GET', `/SefinNacional/nfse/${CHAVE}`, 200, autorizada, PRODUCAO);
      const store = await storeCom({ ...e, xmlAssinado });
      const c = produto(store);
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('success_emission');
      expect(await store.list()).toHaveLength(0);
      await c.close();
    });
  });

  describe('reconciliação com GET /nfse incompleto', () => {
    beforeEach(() => {
      responder('POST', '/SefinNacional/nfse', 400, rejeicao('E0014'));
      responder('GET', `/SefinNacional/dps/${ID_DPS.slice(3)}`, 200, {
        ...meta,
        chaveAcesso: CHAVE,
      });
    });

    it('200 vazio → still_pending', async () => {
      responder('GET', `/SefinNacional/nfse/${CHAVE}`, 200, '');
      const store = await storeCom(emissao('nt004'));
      const c = cliente({ retryStore: store });
      const [item] = await c.replayPendingEvents();
      expect(item?.status).toBe('still_pending');
      expect(await store.list()).toHaveLength(1);
      await c.close();
    });

    it('200 sem chaveAcesso → o erro traz a chave do GET /dps', async () => {
      responder('GET', `/SefinNacional/nfse/${CHAVE}`, 200, {});
      const c = cliente({ retryStore: await storeCom(emissao('nt004')) });
      const [item] = await c.replayPendingEvents();
      if (item?.status !== 'success_emission_unreadable') throw new Error('status inesperado');
      expect(item.error.chaveAcesso).toBe(CHAVE);
      await c.close();
    });
  });

  describe('pendência que não pôde ser salva', () => {
    it.each(['emitir', 'cancelar'] as const)(
      '%s: store.save falha → RetryStoreSaveError com o pendente e o erro original',
      async (metodo) => {
        responder('POST', metodo === 'emitir' ? '/SefinNacional/nfse' : EVENTOS, 503, {});
        const caiu = new Error('db down');
        const store = createInMemoryRetryStore();
        store.save = async () => {
          throw caiu;
        };
        const c = cliente({ retryStore: store, dpsCounter: createInMemoryDpsCounter() });
        const err = await (metodo === 'emitir'
          ? c.emitir(emitirParams)
          : c.cancelar(cancelarParams)
        ).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(RetryStoreSaveError);
        if (!(err instanceof RetryStoreSaveError)) throw err;
        expect(err.cause).toBe(caiu);
        expect(err.originalError).toBeInstanceOf(ServerError);
        expect(err.pending.xmlAssinado).toContain('<SignatureValue>');
        if (metodo === 'emitir') expect(err.pending).toMatchObject({ idDps: ID_DPS, nDPS: '1' });
        await c.close();
      },
    );

    it.each(['emitir', 'cancelar'] as const)(
      '%s: sem retryStore → MissingRetryStoreError com o pendente e a causa',
      async (metodo) => {
        responder('POST', metodo === 'emitir' ? '/SefinNacional/nfse' : EVENTOS, 503, {});
        const c = cliente({ dpsCounter: createInMemoryDpsCounter() });
        const err = await (metodo === 'emitir'
          ? c.emitir(emitirParams)
          : c.cancelar(cancelarParams)
        ).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(MissingRetryStoreError);
        if (!(err instanceof MissingRetryStoreError)) throw err;
        expect(err.cause).toBeInstanceOf(ServerError);
        expect(err.pending?.xmlAssinado).toContain('<SignatureValue>');
        await c.close();
      },
    );
  });

  describe('dependências injetadas com defeito', () => {
    const quebrado = (): never => {
      throw new Error('logger quebrado');
    };
    const loggerQuebrado: Logger = {
      debug: quebrado,
      info: quebrado,
      warn: quebrado,
      error: quebrado,
    };

    it('logger que lança não perde a nota autorizada nem a pendência', async () => {
      responder('POST', '/SefinNacional/nfse', 201, autorizada);
      const c = cliente({ logger: loggerQuebrado, dpsCounter: createInMemoryDpsCounter() });
      expect((await c.emitir(emitirParams)).status).toBe('ok');
      await c.close();

      responder('POST', EVENTOS, 503, {});
      const store = await storeCom(cancelamento());
      const c2 = cliente({ logger: loggerQuebrado, retryStore: store });
      expect((await c2.replayPendingEvents())[0]?.status).toBe('still_pending');
      expect(await store.list()).toHaveLength(1);
      await c2.close();
    });

    it('DpsCounter que devolve número (comum em SQL) não falha depois de consumir o nDPS', async () => {
      responder('POST', '/SefinNacional/nfse', 201, autorizada);
      const c = cliente({ dpsCounter: { next: async () => 7 as never } });
      const r = await c.emitir(emitirParams);
      if (r.status !== 'ok') throw new Error('status inesperado');
      expect(r.nfse.idDps).toMatch(/000000000000007$/);
      await c.close();
    });
  });

  it('rejeição fiscal do evento continua failed_permanent', async () => {
    responder('POST', EVENTOS, 400, { erro: [{ codigo: 'E0840', descricao: 'já cancelada' }] });
    const store = await storeCom(cancelamento());
    const c = cliente({ retryStore: store });
    const [item] = await c.replayPendingEvents();
    expect(item?.status).toBe('failed_permanent');
    if (item?.status !== 'failed_permanent') throw new Error('status inesperado');
    expect(item.error).toBeInstanceOf(ReceitaRejectionError);
    expect(await store.list()).toHaveLength(0);
    await c.close();
  });
});
