import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import forge from 'node-forge';
import { MockAgent } from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { A1Certificate } from '../certificate/types.js';
import { UnreadableAuthorizedNfseError } from '../errors/receita.js';
import { InvalidLayoutError } from '../errors/validation.js';
import { HttpClient } from '../http/client.js';
import { gzipBase64Encode } from '../http/encoding.js';
import type { Logger } from '../logging.js';
import { createDefaultRetryPolicy } from '../retry/policy.js';
import {
  createInMemoryRetryStore,
  isPendingEmission,
  MissingRetryStoreError,
} from '../retry/store.js';
import {
  createInMemoryDpsCounter,
  type DpsCounter,
  MissingDpsCounterError,
} from './dps-counter.js';
import { type EmitirParams, emitSeguro } from './emit.js';
import { OpcaoSimplesNacional, RegimeEspecialTributacao } from './enums.js';

const SAMPLE_XML = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    'specs',
    'samples',
    '21113002200574753000100000000000146726037032711025.xml',
  ),
  'utf-8',
);
const CHAVE = '21113002200574753000100000000000146726037032711025';
const BASE_URL = 'https://sefin.example.test/SefinNacional';

function selfSignedCert(): A1Certificate {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: 'emit-seguro-test' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return {
    keyPem: forge.pki.privateKeyToPem(keys.privateKey),
    certPem: forge.pki.certificateToPem(cert),
    issuedOn: cert.validity.notBefore,
    expiresOn: cert.validity.notAfter,
    subject: 'CN=test',
  };
}

function baseParams(): EmitirParams<'nt004'> {
  return {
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
    // Não Optante exige vTotTrib/pTotTrib no choice totTrib (E0713).
    valores: { vServ: 100, pTotTrib: { pTotTribFed: 0, pTotTribEst: 0, pTotTribMun: 0 } },
    skipCepValidation: true,
    skipCpfCnpjValidation: true,
  };
}

describe('emitSeguro', () => {
  let mockAgent: MockAgent;
  let httpClient: HttpClient;
  let cert: A1Certificate;

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    httpClient = new HttpClient({ baseUrl: BASE_URL, dispatcher: mockAgent });
    cert = selfSignedCert();
  });
  afterEach(async () => {
    await mockAgent.close();
  });

  function mockPostOk() {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, {
        tipoAmbiente: 2,
        versaoAplicativo: 'v',
        dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
        idDps: 'dummy',
        chaveAcesso: CHAVE,
        nfseXmlGZipB64: gzipBase64Encode(SAMPLE_XML),
      });
  }

  it('consults the counter exactly once per call and passes {emitenteCnpj, serie}', async () => {
    mockPostOk();
    const counter: DpsCounter = {
      next: vi.fn(async (scope) => {
        expect(scope).toEqual({ emitenteCnpj: '00574753000100', serie: '1' });
        return '42';
      }),
    };
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore: undefined,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    );
    expect(r).toMatchObject({ status: 'ok' });
    expect(counter.next).toHaveBeenCalledTimes(1);
  });

  it('does NOT call counter when nDPS is explicit (override)', async () => {
    mockPostOk();
    const counter: DpsCounter = { next: vi.fn() };
    await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore: undefined,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      { ...baseParams(), nDPS: '99' },
    );
    expect(counter.next).not.toHaveBeenCalled();
  });

  it('does NOT call counter for dryRun (uses placeholder to avoid burning a number)', async () => {
    const counter: DpsCounter = { next: vi.fn() };
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore: undefined,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      { ...baseParams(), dryRun: true },
    );
    expect(counter.next).not.toHaveBeenCalled();
    expect('dryRun' in r && r.dryRun).toBe(true);
  });

  it('params.layout (chamador JS) diferente do cliente → LayoutMismatchError antes do counter', async () => {
    const counter: DpsCounter = { next: vi.fn() };
    const deps = {
      httpClient,
      certificate: cert,
      dpsCounter: counter,
      retryStore: undefined,
      retryPolicy: createDefaultRetryPolicy(),
      layout: 'nt004' as const,
    };
    await expect(
      emitSeguro(deps, { ...baseParams(), layout: 'nt009' } as never),
    ).rejects.toMatchObject({ name: 'LayoutMismatchError', expected: 'nt004', received: 'nt009' });
    await expect(
      emitSeguro(deps, { ...baseParams(), layout: 'nt010' } as never),
    ).rejects.toBeInstanceOf(InvalidLayoutError);
    expect(counter.next).not.toHaveBeenCalled();
    // Mesmo layout do cliente: aceito.
    const r = await emitSeguro(deps, { ...baseParams(), layout: 'nt004', dryRun: true } as never);
    expect('dryRun' in r && r.dryRun).toBe(true);
  });

  it('throws MissingDpsCounterError when counter absent and no nDPS override', async () => {
    await expect(
      emitSeguro(
        {
          httpClient,
          certificate: cert,
          dpsCounter: undefined,
          retryStore: undefined,
          retryPolicy: createDefaultRetryPolicy(),
          layout: 'nt004',
        },
        baseParams(),
      ),
    ).rejects.toBeInstanceOf(MissingDpsCounterError);
  });

  it('counter is called AFTER offline validations — invalid DPS does not burn a number', async () => {
    const counter: DpsCounter = { next: vi.fn() };
    const paramsInvalidos: EmitirParams = {
      ...baseParams(),
      servico: { cTribNac: '99', cNBS: '123456789', descricao: 'x' }, // cTribNac fora do pattern (6 dígitos) falha XSD
      skipCepValidation: true,
      skipCpfCnpjValidation: true,
    };
    await expect(
      emitSeguro(
        {
          httpClient,
          certificate: cert,
          dpsCounter: counter,
          retryStore: undefined,
          retryPolicy: createDefaultRetryPolicy(),
          layout: 'nt004',
        },
        paramsInvalidos,
      ),
    ).rejects.toThrow(); // XsdValidationError
    expect(counter.next).not.toHaveBeenCalled();
  });

  it('persists pending on transient (5xx) error and returns retry_pending', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(500, 'boom');
    const counter = createInMemoryDpsCounter(7);
    const retryStore = createInMemoryRetryStore();

    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    );

    expect('status' in r && r.status).toBe('retry_pending');
    if ('status' in r && r.status === 'retry_pending') {
      expect(r.pending.kind).toBe('emission');
      if (r.pending.kind === 'emission') {
        expect(r.pending.nDPS).toBe('7');
        expect(r.pending.emitenteCnpj).toBe('00574753000100');
        expect(r.pending.idDps).toMatch(/^DPS\d{42}$/);
      }
      expect(r.pending.lastError.transient).toBe(true);
      expect(r.pending.xmlAssinado).toContain('<Signature');
      expect(r.pending.attempts).toBe(1); // first persist
    }
    const stored = await retryStore.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.kind).toBe('emission');
  });

  it('on 429 with Retry-After, persists pending with notBefore = now + retryAfter', async () => {
    vi.useFakeTimers();
    const NOW = new Date('2026-05-12T10:00:00Z');
    vi.setSystemTime(NOW);

    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(429, '', { headers: { 'Retry-After': '90' } });

    const counter = createInMemoryDpsCounter(7);
    const retryStore = createInMemoryRetryStore();
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    );

    expect('status' in r && r.status).toBe('retry_pending');
    if ('status' in r && r.status === 'retry_pending') {
      expect(r.pending.notBefore).toEqual(new Date(NOW.getTime() + 90_000));
    }
    const stored = await retryStore.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.notBefore).toEqual(new Date(NOW.getTime() + 90_000));

    vi.useRealTimers();
  });

  it('on 429 without Retry-After, persists pending with default-60s notBefore', async () => {
    vi.useFakeTimers();
    const NOW = new Date('2026-05-12T10:00:00Z');
    vi.setSystemTime(NOW);

    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(429, '');

    const counter = createInMemoryDpsCounter(7);
    const retryStore = createInMemoryRetryStore();
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    );

    if ('status' in r && r.status === 'retry_pending') {
      expect(r.pending.notBefore).toEqual(new Date(NOW.getTime() + 60_000));
    } else {
      throw new Error('expected retry_pending');
    }

    vi.useRealTimers();
  });

  it('throws MissingRetryStoreError on transient failure when retryStore absent', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(503, 'unavailable');
    const counter = createInMemoryDpsCounter();

    await expect(
      emitSeguro(
        {
          httpClient,
          certificate: cert,
          dpsCounter: counter,
          retryStore: undefined,
          retryPolicy: createDefaultRetryPolicy(),
          layout: 'nt004',
        },
        baseParams(),
      ),
    ).rejects.toBeInstanceOf(MissingRetryStoreError);
  });

  it('throws ReceitaRejectionError on permanent (HTTP 400) failure and does NOT save to retryStore', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, {
        erros: [{ codigo: 'E401', descricao: 'CNPJ não autorizado' }],
      });
    const counter = createInMemoryDpsCounter();
    const retryStore = createInMemoryRetryStore();

    await expect(
      emitSeguro(
        {
          httpClient,
          certificate: cert,
          dpsCounter: counter,
          retryStore,
          retryPolicy: createDefaultRetryPolicy(),
          layout: 'nt004',
        },
        baseParams(),
      ),
    ).rejects.toMatchObject({ name: 'ReceitaRejectionError', codigo: 'E401' });

    const stored = await retryStore.list();
    expect(stored).toHaveLength(0);
  });

  it('isPendingEmission type guard discriminates emission vs event', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(500, 'boom');
    const retryStore = createInMemoryRetryStore();
    await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: createInMemoryDpsCounter(),
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    );
    const pending = await retryStore.list();
    expect(pending[0]).toBeDefined();
    if (pending[0]) {
      expect(isPendingEmission(pending[0])).toBe(true);
    }
  });

  it('dryRun with nDPS override produces signed XML referencing that nDPS', async () => {
    const counter: DpsCounter = { next: vi.fn() };
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore: undefined,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      { ...baseParams(), dryRun: true, nDPS: '42' },
    );
    expect('dryRun' in r && r.dryRun).toBe(true);
    if ('xmlDpsAssinado' in r) {
      expect(r.xmlDpsAssinado).toContain('<nDPS>42</nDPS>');
    }
    expect(counter.next).not.toHaveBeenCalled();
  });

  it('counter increments across sequential calls', async () => {
    mockPostOk();
    mockPostOk();
    const counter = createInMemoryDpsCounter(10);
    const retryStore = createInMemoryRetryStore();

    const p: EmitirParams<'nt004'> & { dryRun: false } = { ...baseParams(), dryRun: false };
    await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      p,
    );
    await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      p,
    );

    // next call would be 12 — verify by consuming one more
    expect(await counter.next({ emitenteCnpj: '00574753000100', serie: '1' })).toBe('12');
  });

  const ID_DPS_ENVIADA = 'DPS211130020057475300010000001000000000000001';

  function mockPostOkComXml(xml: string, idDps = ID_DPS_ENVIADA) {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, {
        tipoAmbiente: 2,
        versaoAplicativo: 'v',
        dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
        idDps,
        chaveAcesso: CHAVE,
        nfseXmlGZipB64: gzipBase64Encode(xml),
      });
  }

  // A SEFIN devolve no campo `idDps` do corpo o Id da NFS-e ("NFS" + chave), não o da DPS.
  it('idDps do resultado é o Id da DPS enviada, não o "NFS…" do corpo da SEFIN', async () => {
    mockPostOkComXml(SAMPLE_XML, `NFS${CHAVE}`);
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: createInMemoryDpsCounter(),
        retryStore: createInMemoryRetryStore(),
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    );
    expect(r).toMatchObject({ status: 'ok', nfse: { idDps: ID_DPS_ENVIADA } });
  });

  it('201 ilegível: o erro carrega o Id da DPS enviada, não o "NFS…" do corpo da SEFIN', async () => {
    mockPostOkComXml(SAMPLE_XML.replace(/<nNFSe>[^<]*<\/nNFSe>/, ''), `NFS${CHAVE}`);
    const err = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: createInMemoryDpsCounter(),
        retryStore: createInMemoryRetryStore(),
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
      },
      baseParams(),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
    expect(err).toMatchObject({ idDps: ID_DPS_ENVIADA });
  });

  it('201 com NFS-e ilegível: lança UnreadableAuthorizedNfseError com a chave — nunca retry_pending, mesmo com isTransient permissivo', async () => {
    const ilegivel = SAMPLE_XML.replace(/<nNFSe>[^<]*<\/nNFSe>/, '');
    mockPostOkComXml(ilegivel);
    const counter = createInMemoryDpsCounter();
    const retryStore = createInMemoryRetryStore();
    const err = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: counter,
        retryStore,
        retryPolicy: createDefaultRetryPolicy(),
        isTransient: () => true,
        layout: 'nt004',
      },
      baseParams(),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
    expect(err).toMatchObject({
      chaveAcesso: CHAVE,
      idDps: ID_DPS_ENVIADA,
      xmlNfse: ilegivel,
    });
    expect(await retryStore.list()).toHaveLength(0);
    // O nDPS foi consumido (a nota existe): o próximo do counter é o 2.
    expect(await counter.next({ emitenteCnpj: '00574753000100', serie: '1' })).toBe('2');
  });

  it('repassa o logger ao parser da NFS-e retornada (nfse.parse.unexpected_field)', async () => {
    mockPostOkComXml(
      SAMPLE_XML.replace('<vLiq>', '<vCalcAjusteBCISSQN>1.00</vCalcAjusteBCISSQN><vLiq>'),
    );
    const warn = vi.fn();
    const logger: Logger = { debug() {}, info() {}, warn, error() {} };
    const r = await emitSeguro(
      {
        httpClient,
        certificate: cert,
        dpsCounter: createInMemoryDpsCounter(),
        retryStore: undefined,
        retryPolicy: createDefaultRetryPolicy(),
        layout: 'nt004',
        logger,
      },
      baseParams(),
    );
    expect(r).toMatchObject({ status: 'ok' });
    expect(warn).toHaveBeenCalledWith('nfse.parse.unexpected_field', {
      layout: 'nt004',
      field: 'vCalcAjusteBCISSQN',
      path: 'valores/vCalcAjusteBCISSQN',
    });
  });
});
