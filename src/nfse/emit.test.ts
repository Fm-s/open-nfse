import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import forge from 'node-forge';
import { MockAgent } from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TipoAmbiente } from '../ambiente.js';
import type { CepInfo, CepValidator } from '../cep/types.js';
import type { A1Certificate } from '../certificate/types.js';
import { OpenNfseError } from '../errors/base.js';
import { NetworkError } from '../errors/http.js';
import { ReceitaRejectionError, UnreadableAuthorizedNfseError } from '../errors/receita.js';
import {
  InvalidCepError,
  InvalidCnpjError,
  InvalidXmlError,
  LayoutMismatchError,
  ValidationError,
} from '../errors/validation.js';
import { HttpClient } from '../http/client.js';
import { gzipBase64DecodeToText, gzipBase64Encode } from '../http/encoding.js';
import type { Logger } from '../logging.js';
import { createDefaultRetryPolicy } from '../retry/policy.js';
import { createInMemoryRetryStore } from '../retry/store.js';
import { defaultIsTransient } from '../retry/transient.js';
import { dpsNt009Completa } from './__fixtures__/dps-nt009.js';
import type { DPS, DpsNt004, InfDPSNt004 } from './domain.js';
import {
  embeddedDpsMatches,
  emitDpsPronta,
  emitDpsProntaSeguro,
  emitMany,
  replayEmission,
} from './emit.js';
import { validateDpsXml } from './validate-xml.js';

const SAMPLE_PATH = join(
  __dirname,
  '..',
  '..',
  'specs',
  'samples',
  '21113002200574753000100000000000146726037032711025.xml',
);
const SAMPLE_XML = readFileSync(SAMPLE_PATH, 'utf-8');

function selfSignedCert(): A1Certificate {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: 'emit-test' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return {
    keyPem: forge.pki.privateKeyToPem(keys.privateKey),
    certPem: forge.pki.certificateToPem(cert),
    issuedOn: cert.validity.notBefore,
    expiresOn: cert.validity.notAfter,
    subject: 'CN=emit-test',
  };
}

function minimalDps(): DpsNt004 {
  const infDPS: InfDPSNt004 = {
    Id: 'DPS211130010057475300010000001000000000000001',
    tpAmb: '2' as InfDPSNt004['tpAmb'],
    dhEmi: new Date('2026-04-17T14:30:00Z'),
    verAplic: 'test-1.0.0',
    serie: '1',
    nDPS: '1',
    dCompet: new Date('2026-04-17T00:00:00Z'),
    tpEmit: '1' as InfDPSNt004['tpEmit'],
    cLocEmi: '2111300',
    prest: {
      identificador: { CNPJ: '00574753000100' },
      regTrib: { opSimpNac: '1' as never, regEspTrib: '0' as never },
    },
    serv: {
      locPrest: { cLocPrestacao: '2111300' },
      cServ: { cTribNac: '250101', cNBS: '123456789', xDescServ: 'Serviço de teste' },
    },
    valores: {
      vServPrest: { vServ: 100 },
      trib: {
        tribMun: { tribISSQN: '1' as never, tpRetISSQN: '1' as never },
        totTrib: { indTotTrib: '0' as never },
      },
    },
  };
  return { layout: 'nt004', versao: '1.01', infDPS };
}

describe('emit', () => {
  const baseUrl = 'https://sefin.example.test/SefinNacional';
  let mockAgent: MockAgent;
  let httpClient: HttpClient;
  let cert: A1Certificate;

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    httpClient = new HttpClient({ baseUrl, dispatcher: mockAgent });
    cert = selfSignedCert();
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  it('expectedLayout diferente do da DPS → LayoutMismatchError antes de qualquer trabalho', async () => {
    const dispatch = vi.spyOn(mockAgent, 'dispatch');
    await expect(
      emitDpsPronta(httpClient, cert, minimalDps(), { dryRun: true }, 'nt009'),
    ).rejects.toBeInstanceOf(LayoutMismatchError);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('returns a dry-run result without hitting the network when dryRun=true', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(500, {});

    const result = await emitDpsPronta(httpClient, cert, minimalDps(), { dryRun: true });

    expect(result.dryRun).toBe(true);
    expect(result.xmlDpsAssinado).toContain(
      '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">',
    );
    expect(result.xmlDpsAssinado).toContain(
      '<infDPS Id="DPS211130010057475300010000001000000000000001">',
    );
    expect(result.xmlDpsGZipB64).toMatch(/^[A-Za-z0-9+/]+=*$/);
    // no pending interceptors consumed — we didn't hit the mock
    expect(() => mockAgent.assertNoPendingInterceptors()).toThrow();
  });

  it('POSTs a gzip+base64 DPS payload and decodes the returned NFS-e on 201 success', async () => {
    const chave = '21113002200574753000100000000000146726037032711025';
    let capturedBody: string | undefined;

    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply((opts) => {
        capturedBody = opts.body as string;
        return {
          statusCode: 201,
          data: {
            tipoAmbiente: 2,
            versaoAplicativo: 'SefinNacional_1.6.0',
            dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
            idDps: 'DPS211130010057475300010000001000000000000001',
            chaveAcesso: chave,
            nfseXmlGZipB64: gzipBase64Encode(SAMPLE_XML),
          },
        };
      });

    const result = await emitDpsPronta(httpClient, cert, minimalDps());

    expect(result.dryRun).toBeFalsy();
    expect(result.chaveAcesso).toBe(chave);
    expect(result.idDps).toBe('DPS211130010057475300010000001000000000000001');
    expect(result.xmlNfse).toBe(SAMPLE_XML);
    expect(result.nfse.infNFSe.chaveAcesso).toBe(chave);
    expect(result.tipoAmbiente).toBe(TipoAmbiente.Homologacao);
    expect(result.versaoAplicativo).toBe('SefinNacional_1.6.0');
    expect(result.dataHoraProcessamento.toISOString()).toBe('2026-04-17T15:00:00.000Z');
    expect(result.alertas).toEqual([]);

    // body must carry the dpsXmlGZipB64 field with a base64 string
    expect(capturedBody).toBeDefined();
    const parsed = JSON.parse(capturedBody as string) as { dpsXmlGZipB64: string };
    expect(parsed.dpsXmlGZipB64).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('forwards success-body alertas into the emit result', async () => {
    const chave = '21113002200574753000100000000000146726037032711025';
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, {
        tipoAmbiente: 2,
        versaoAplicativo: '1.0.0',
        dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
        idDps: 'DPS1',
        chaveAcesso: chave,
        nfseXmlGZipB64: gzipBase64Encode(SAMPLE_XML),
        alertas: [
          { codigo: 'A001', descricao: 'Alerta informativo' },
          {},
          { codigo: 'A002', descricao: 'Outro alerta', complemento: 'contexto' },
        ],
      });

    const result = await emitDpsPronta(httpClient, cert, minimalDps());

    expect(result.alertas).toEqual([
      { codigo: 'A001', descricao: 'Alerta informativo' },
      { codigo: 'A002', descricao: 'Outro alerta', complemento: 'contexto' },
    ]);
  });

  it('throws ReceitaRejectionError on 400 with a NFSePostResponseErro body', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, {
        tipoAmbiente: 2,
        versaoAplicativo: 'SefinNacional_1.6.0',
        dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
        idDPS: 'DPS1234',
        erros: [
          { codigo: 'E401', descricao: 'CNPJ do emitente não autorizado', complemento: 'prest' },
          { codigo: 'E402', descricao: 'Município não conveniado' },
        ],
      });

    await expect(emitDpsPronta(httpClient, cert, minimalDps())).rejects.toMatchObject({
      name: 'ReceitaRejectionError',
      codigo: 'E401',
      idDps: 'DPS1234',
    });
  });

  it('wraps the typed error so it passes instanceof ReceitaRejectionError', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, {
        erros: [{ codigo: 'E001', descricao: 'falha' }],
      });

    await expect(emitDpsPronta(httpClient, cert, minimalDps())).rejects.toBeInstanceOf(
      ReceitaRejectionError,
    );
  });

  it('validates the DPS XSD before signing and throws XsdValidationError on bad input', async () => {
    // no interceptor: if the call reaches POST, the test fails fast.
    const badDps = minimalDps();
    // strip cTribNac (required by the XSD) to force a validation failure
    const { cTribNac: _omit, ...cServSemTribNac } = badDps.infDPS.serv.cServ;
    void _omit;
    const broken: DPS = {
      ...badDps,
      infDPS: {
        ...badDps.infDPS,
        serv: { ...badDps.infDPS.serv, cServ: cServSemTribNac as typeof badDps.infDPS.serv.cServ },
      },
    };
    await expect(emitDpsPronta(httpClient, cert, broken)).rejects.toMatchObject({
      name: 'XsdValidationError',
    });
  });

  it('skipValidation=true bypasses XSD checks (for debugging escape hatch)', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, { erros: [{ codigo: 'E999', descricao: 'mock rejection' }] });

    const badDps = minimalDps();
    const { cNBS: _omit, ...cServSemNBS } = badDps.infDPS.serv.cServ;
    void _omit;
    const broken: DPS = {
      ...badDps,
      infDPS: {
        ...badDps.infDPS,
        serv: { ...badDps.infDPS.serv, cServ: cServSemNBS as typeof badDps.infDPS.serv.cServ },
      },
    };
    // with skipValidation, the XML reaches SEFIN (mocked here as rejection)
    await expect(
      emitDpsPronta(httpClient, cert, broken, { skipValidation: true }),
    ).rejects.toMatchObject({
      name: 'ReceitaRejectionError',
      codigo: 'E999',
    });
  });

  it('validates CPF/CNPJ check digits and rejects invalid ones before hitting the network', async () => {
    const dps = minimalDps();
    const withBadCnpj: DPS = {
      ...dps,
      infDPS: {
        ...dps.infDPS,
        prest: {
          ...dps.infDPS.prest,
          identificador: { CNPJ: '00000000000001' }, // DV inválido
        },
      },
    };
    await expect(emitDpsPronta(httpClient, cert, withBadCnpj)).rejects.toBeInstanceOf(
      InvalidCnpjError,
    );
    expect(() => mockAgent.assertNoPendingInterceptors()).not.toThrow();
  });

  it('skipCpfCnpjValidation=true bypasses DV checks', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, { erros: [{ codigo: 'E999', descricao: 'mock' }] });

    const dps = minimalDps();
    const withBadCnpj: DPS = {
      ...dps,
      infDPS: {
        ...dps.infDPS,
        prest: { ...dps.infDPS.prest, identificador: { CNPJ: '00000000000001' } },
      },
    };
    // skipCpfCnpjValidation lets the bad CNPJ through; it reaches the mocked SEFIN
    await expect(
      emitDpsPronta(httpClient, cert, withBadCnpj, {
        skipCpfCnpjValidation: true,
        skipCepValidation: true,
      }),
    ).rejects.toBeInstanceOf(ReceitaRejectionError);
  });

  it('uses the injected cepValidator for every CEP in the DPS', async () => {
    const chave = '21113002200574753000100000000000146726037032711025';
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, {
        tipoAmbiente: 2,
        versaoAplicativo: '1.0.0',
        dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
        idDps: 'DPS1',
        chaveAcesso: chave,
        nfseXmlGZipB64: gzipBase64Encode(SAMPLE_XML),
      });

    const seen: string[] = [];
    const mockCepValidator: CepValidator = {
      validate: vi.fn(async (cep: string): Promise<CepInfo> => {
        seen.push(cep);
        return { cep, uf: 'SP' };
      }),
    };

    const dps = minimalDps();
    const withAddrs: DPS = {
      ...dps,
      infDPS: {
        ...dps.infDPS,
        prest: {
          ...dps.infDPS.prest,
          end: {
            localidade: { endNac: { cMun: '2111300', CEP: '01310100' } },
            xLgr: 'R',
            nro: '1',
            xBairro: 'B',
          },
        },
        toma: {
          identificador: { CPF: '01075595363' },
          xNome: 'T',
          end: {
            localidade: { endNac: { cMun: '3550308', CEP: '04538133' } },
            xLgr: 'R',
            nro: '1',
            xBairro: 'B',
          },
        },
      },
    };

    await emitDpsPronta(httpClient, cert, withAddrs, { cepValidator: mockCepValidator });
    expect(seen).toEqual(['01310100', '04538133']);
  });

  it('propagates InvalidCepError from the cepValidator and never hits SEFIN', async () => {
    const mockCepValidator: CepValidator = {
      validate: vi.fn(async (cep: string) => {
        throw new InvalidCepError(cep, 'not_found');
      }),
    };
    const dps = minimalDps();
    const withAddr: DPS = {
      ...dps,
      infDPS: {
        ...dps.infDPS,
        prest: {
          ...dps.infDPS.prest,
          end: {
            localidade: { endNac: { cMun: '2111300', CEP: '99999999' } },
            xLgr: 'R',
            nro: '1',
            xBairro: 'B',
          },
        },
      },
    };
    await expect(
      emitDpsPronta(httpClient, cert, withAddr, { cepValidator: mockCepValidator }),
    ).rejects.toBeInstanceOf(InvalidCepError);
    expect(() => mockAgent.assertNoPendingInterceptors()).not.toThrow();
  });

  it('skipCepValidation=true bypasses the validator entirely', async () => {
    const chave = '21113002200574753000100000000000146726037032711025';
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, {
        tipoAmbiente: 2,
        versaoAplicativo: '1.0.0',
        dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
        idDps: 'DPS1',
        chaveAcesso: chave,
        nfseXmlGZipB64: gzipBase64Encode(SAMPLE_XML),
      });

    const validator: CepValidator = {
      validate: vi.fn(async () => {
        throw new Error('should not be called');
      }),
    };
    const dps = minimalDps();
    const withAddr: DPS = {
      ...dps,
      infDPS: {
        ...dps.infDPS,
        prest: {
          ...dps.infDPS.prest,
          end: {
            localidade: { endNac: { cMun: '2111300', CEP: '01310100' } },
            xLgr: 'R',
            nro: '1',
            xBairro: 'B',
          },
        },
      },
    };
    const r = await emitDpsPronta(httpClient, cert, withAddr, {
      skipCepValidation: true,
      cepValidator: validator,
    });
    expect(r.chaveAcesso).toBe(chave);
    expect(validator.validate).not.toHaveBeenCalled();
  });

  it('throws a fallback ReceitaRejectionError when the 400 body carries no mensagens', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, { tipoAmbiente: 2 });

    await expect(emitDpsPronta(httpClient, cert, minimalDps())).rejects.toMatchObject({
      name: 'ReceitaRejectionError',
      codigo: 'UNKNOWN',
    });
  });
});

describe('emitMany', () => {
  const baseUrl = 'https://sefin.example.test/SefinNacional';
  let mockAgent: MockAgent;
  let httpClient: HttpClient;
  let cert: A1Certificate;

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    httpClient = new HttpClient({ baseUrl, dispatcher: mockAgent });
    cert = selfSignedCert();
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  function dpsWith(nDPS: string): DpsNt004 {
    const base = minimalDps();
    return { ...base, infDPS: { ...base.infDPS, nDPS } };
  }

  function successReply(nDPS: string) {
    return {
      tipoAmbiente: 2 as const,
      versaoAplicativo: '1.0.0',
      dataHoraProcessamento: '2026-04-17T12:00:00-03:00',
      idDps: `DPS-${nDPS}`,
      chaveAcesso: '21113002200574753000100000000000146726037032711025',
      nfseXmlGZipB64: gzipBase64Encode(SAMPLE_XML),
    };
  }

  it('emits all DPS in the list and returns per-item results in input order', async () => {
    for (let i = 1; i <= 5; i++) {
      mockAgent
        .get('https://sefin.example.test')
        .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
        .reply(201, successReply(String(i)));
    }

    const dpsList = Array.from({ length: 5 }, (_, i) => dpsWith(String(i + 1)));
    const out = await emitMany(httpClient, cert, dpsList);

    expect(out.items).toHaveLength(5);
    expect(out.successCount).toBe(5);
    expect(out.failureCount).toBe(0);
    expect(out.skippedCount).toBe(0);
    for (let i = 0; i < 5; i++) {
      const item = out.items[i];
      expect(item?.status).toBe('success');
      if (item?.status === 'success') {
        expect(item.dps.infDPS.nDPS).toBe(String(i + 1));
      }
    }
  });

  it('collects failures alongside successes instead of failing fast', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, successReply('1'));
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, { erros: [{ codigo: 'E001', descricao: 'inválido' }] });
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, successReply('3'));

    const dpsList = [dpsWith('1'), dpsWith('2'), dpsWith('3')];
    const out = await emitMany(httpClient, cert, dpsList, { concurrency: 1 });

    expect(out.successCount).toBe(2);
    expect(out.failureCount).toBe(1);
    expect(out.skippedCount).toBe(0);
    expect(out.items[0]?.status).toBe('success');
    expect(out.items[1]?.status).toBe('failure');
    expect(out.items[2]?.status).toBe('success');
    if (out.items[1]?.status === 'failure') {
      expect(out.items[1].error.name).toBe('ReceitaRejectionError');
    }
  });

  it('aborts remaining items when stopOnError=true after the first failure', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, successReply('1'));
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(400, { erros: [{ codigo: 'E001', descricao: 'inválido' }] });
    // the 3rd interceptor is intentionally NOT registered — if the worker tries
    // to hit it, undici would throw "MockNotMatchedError" and the test fails.

    const dpsList = [dpsWith('1'), dpsWith('2'), dpsWith('3')];
    const out = await emitMany(httpClient, cert, dpsList, {
      concurrency: 1,
      stopOnError: true,
    });

    expect(out.successCount).toBe(1);
    expect(out.failureCount).toBe(1);
    expect(out.skippedCount).toBe(1);
    expect(out.items[0]?.status).toBe('success');
    expect(out.items[1]?.status).toBe('failure');
    expect(out.items[2]?.status).toBe('skipped');
  });

  it('caps concurrency at the configured value', async () => {
    let inFlight = 0;
    let maxInFlight = 0;

    for (let i = 1; i <= 8; i++) {
      mockAgent
        .get('https://sefin.example.test')
        .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
        .reply(201, successReply(String(i)))
        .delay(30);
    }

    // Wrap buildDpsXml/signXml/post via a tiny instrumented httpClient sniff.
    // Simpler: observe via the emit function by spying on the mock's callback
    // is brittle with undici. Instead measure concurrency via the same
    // worker-pool invariant the implementation guarantees: track how many
    // emitDpsPronta() calls are in-flight at a single tick by patching HttpClient.post.
    const origPost = httpClient.post.bind(httpClient);
    (httpClient as unknown as { post: typeof origPost }).post = async (path, body, options) => {
      inFlight++;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      try {
        return await origPost(path, body, options);
      } finally {
        inFlight--;
      }
    };

    const dpsList = Array.from({ length: 8 }, (_, i) => dpsWith(String(i + 1)));
    await emitMany(httpClient, cert, dpsList, { concurrency: 3 });

    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(3);
  });

  it('expectedLayout: um item de outro layout rejeita o lote inteiro antes do primeiro POST', async () => {
    const dispatch = vi.spyOn(mockAgent, 'dispatch');
    const dpsList: DPS[] = [dpsWith('1'), dpsNt009Completa()];
    await expect(emitMany(httpClient, cert, dpsList, undefined, 'nt004')).rejects.toBeInstanceOf(
      LayoutMismatchError,
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('returns an empty-but-valid result for an empty list without hitting the network', async () => {
    const out = await emitMany(httpClient, cert, []);
    expect(out.items).toEqual([]);
    expect(out.successCount).toBe(0);
    expect(out.failureCount).toBe(0);
    expect(out.skippedCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Resposta 201 ilegível (NFS-e autorizada) + layout nt009 no caminho emitDpsPronta
// ---------------------------------------------------------------------------

const NFSE_NT009_XML = readFileSync(
  join(__dirname, '__fixtures__', 'nfse-nt009-sintetica.xml'),
  'utf-8',
);
const CHAVE_SAMPLE = '21113002200574753000100000000000146726037032711025';
/** NFS-e autorizada que o parser não consegue ler (`<nNFSe>` obrigatório ausente). */
const SAMPLE_XML_ILEGIVEL = SAMPLE_XML.replace(/<nNFSe>[^<]*<\/nNFSe>/, '');

function successBody(xml: string, idDps = 'DPS211130010057475300010000001000000000000001') {
  return {
    tipoAmbiente: 2 as const,
    versaoAplicativo: 'SefinNacional_1.7.0',
    dataHoraProcessamento: '2026-12-01T12:00:00-03:00',
    idDps,
    chaveAcesso: CHAVE_SAMPLE,
    nfseXmlGZipB64: gzipBase64Encode(xml),
    alertas: [{ codigo: 'A001', descricao: 'Alerta' }],
  };
}

function recordingLogger(): Logger & { readonly warns: [string, unknown][] } {
  const warns: [string, unknown][] = [];
  return {
    warns,
    debug() {},
    info() {},
    warn(message, context) {
      warns.push([message, context]);
    },
    error() {},
  };
}

const cepStub: CepValidator = { validate: async (cep) => ({ cep }) as CepInfo };

describe('emissão — NFS-e autorizada com resposta ilegível', () => {
  const baseUrl = 'https://sefin.example.test/SefinNacional';
  let mockAgent: MockAgent;
  let httpClient: HttpClient;
  let cert: A1Certificate;

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    httpClient = new HttpClient({ baseUrl, dispatcher: mockAgent });
    cert = selfSignedCert();
  });
  afterEach(async () => {
    await mockAgent.close();
  });

  function replyPost(body: object) {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, body);
  }

  it('emitDpsPronta: 201 com NFS-e que o parser rejeita → UnreadableAuthorizedNfseError com chave/idDps/xml', async () => {
    replyPost(successBody(SAMPLE_XML_ILEGIVEL));
    const err = await emitDpsPronta(httpClient, cert, minimalDps()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
    expect(err).toBeInstanceOf(OpenNfseError);
    // Não é validação local (nDPS não consumido) nem transiente (não vai ao RetryStore).
    expect(err).not.toBeInstanceOf(ValidationError);
    expect(defaultIsTransient(err)).toBe(false);
    const e = err as UnreadableAuthorizedNfseError;
    expect(e.chaveAcesso).toBe(CHAVE_SAMPLE);
    expect(e.idDps).toBe('DPS211130010057475300010000001000000000000001');
    expect(e.xmlNfse).toBe(SAMPLE_XML_ILEGIVEL);
    expect(e.alertas).toEqual([{ codigo: 'A001', descricao: 'Alerta' }]);
    expect(e.cause).toBeInstanceOf(InvalidXmlError);
    expect(e.message).toContain(CHAVE_SAMPLE);
  });

  // A SEFIN devolve no campo `idDps` do corpo o Id da NFS-e ("NFS" + chave), não o da DPS.
  it('emitDpsPronta: idDps do resultado é o Id da DPS enviada, não o "NFS…" do corpo da SEFIN', async () => {
    replyPost(successBody(SAMPLE_XML, `NFS${CHAVE_SAMPLE}`));
    const result = await emitDpsPronta(httpClient, cert, minimalDps());
    expect(result.idDps).toBe(minimalDps().infDPS.Id);
  });

  it('emitDpsPronta: resposta ilegível também carrega o Id da DPS enviada, não o "NFS…" do corpo', async () => {
    replyPost(successBody(SAMPLE_XML_ILEGIVEL, `NFS${CHAVE_SAMPLE}`));
    const err = await emitDpsPronta(httpClient, cert, minimalDps()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
    expect((err as UnreadableAuthorizedNfseError).idDps).toBe(minimalDps().infDPS.Id);
  });

  it('emitDpsProntaSeguro: idDps do resultado é o Id da DPS enviada, não o "NFS…" do corpo da SEFIN', async () => {
    replyPost(successBody(SAMPLE_XML, `NFS${CHAVE_SAMPLE}`));
    const r = await emitDpsProntaSeguro(httpClient, cert, minimalDps(), {
      retryStore: createInMemoryRetryStore(),
      retryPolicy: createDefaultRetryPolicy(),
    });
    if (r.status !== 'ok') throw new Error(`status inesperado: ${r.status}`);
    expect(r.nfse.idDps).toBe(minimalDps().infDPS.Id);
  });

  it('replayEmission: o resultado carrega o Id da DPS pendente, não o "NFS…" do corpo da SEFIN', async () => {
    replyPost(successBody(SAMPLE_XML, `NFS${CHAVE_SAMPLE}`));
    const result = await replayEmission(httpClient, '<DPS/>', minimalDps().infDPS.Id);
    expect(result.idDps).toBe(minimalDps().infDPS.Id);
  });

  it('emitDpsPronta: NFS-e retornada de outro layout que a DPS enviada → UnreadableAuthorizedNfseError (cause LayoutMismatchError)', async () => {
    replyPost(successBody(NFSE_NT009_XML));
    const err = await emitDpsPronta(httpClient, cert, minimalDps()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
    const e = err as UnreadableAuthorizedNfseError;
    expect(e.chaveAcesso).toBe(CHAVE_SAMPLE);
    expect(e.cause).toBeInstanceOf(LayoutMismatchError);
    expect(e.cause).toMatchObject({ expected: 'nt004', received: 'nt009' });
  });

  it('emitDpsPronta: repassa o logger ao parser (nfse.parse.unexpected_field)', async () => {
    const comCampoEstranho = SAMPLE_XML.replace(
      '<vLiq>',
      '<vCalcAjusteBCISSQN>1.00</vCalcAjusteBCISSQN><vLiq>',
    );
    expect(comCampoEstranho).not.toBe(SAMPLE_XML);
    replyPost(successBody(comCampoEstranho));
    const logger = recordingLogger();
    const r = await emitDpsPronta(httpClient, cert, minimalDps(), undefined, undefined, logger);
    expect(r.chaveAcesso).toBe(CHAVE_SAMPLE);
    expect(logger.warns).toContainEqual([
      'nfse.parse.unexpected_field',
      { layout: 'nt004', field: 'vCalcAjusteBCISSQN', path: 'valores/vCalcAjusteBCISSQN' },
    ]);
  });

  it('emitMany: item autorizado com resposta ilegível vira success_unreadable (conta como sucesso, não aborta o lote)', async () => {
    replyPost(successBody(SAMPLE_XML_ILEGIVEL));
    replyPost(successBody(SAMPLE_XML));
    const base = minimalDps();
    const lote = [base, { ...base, infDPS: { ...base.infDPS, nDPS: '2' } }];
    const out = await emitMany(httpClient, cert, lote, { concurrency: 1, stopOnError: true });
    expect(out.items.map((i) => i.status)).toEqual(['success_unreadable', 'success']);
    expect(out.successCount).toBe(2);
    expect(out.failureCount).toBe(0);
    expect(out.skippedCount).toBe(0);
    const [primeiro] = out.items;
    if (primeiro?.status !== 'success_unreadable') throw new Error('esperava success_unreadable');
    expect(primeiro.error).toBeInstanceOf(UnreadableAuthorizedNfseError);
    expect(primeiro.error.chaveAcesso).toBe(CHAVE_SAMPLE);
  });

  it('emitMany: repassa o logger ao parser de cada item', async () => {
    replyPost(
      successBody(
        SAMPLE_XML.replace('<vLiq>', '<vCalcAjusteBCISSQN>1.00</vCalcAjusteBCISSQN><vLiq>'),
      ),
    );
    const logger = recordingLogger();
    const out = await emitMany(httpClient, cert, [minimalDps()], undefined, undefined, logger);
    expect(out.successCount).toBe(1);
    expect(logger.warns.map(([m]) => m)).toContain('nfse.parse.unexpected_field');
  });

  it.each([
    ['nfseXmlGZipB64 null', { nfseXmlGZipB64: null }],
    ['nfseXmlGZipB64 ausente', { nfseXmlGZipB64: undefined }],
  ])(
    'emitDpsPronta: 201 com chaveAcesso mas %s → UnreadableAuthorizedNfseError com a chave (não rejeição UNKNOWN)',
    async (_rotulo, patch) => {
      replyPost({ ...successBody(SAMPLE_XML), ...patch });
      const err = await emitDpsPronta(httpClient, cert, minimalDps()).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
      const e = err as UnreadableAuthorizedNfseError;
      expect(e.chaveAcesso).toBe(CHAVE_SAMPLE);
      expect(e.xmlNfse).toBeUndefined();
    },
  );

  it('emitDpsPronta: 201 com corpo vazio → NetworkError (transiente), não TypeError', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, '');
    const err = await emitDpsPronta(httpClient, cert, minimalDps()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect(defaultIsTransient(err)).toBe(true);
  });

  it('emitDpsProntaSeguro: 201 com corpo vazio → retry_pending persistido (o replay reconcilia via GET /dps)', async () => {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply(201, '');
    const retryStore = createInMemoryRetryStore();
    const r = await emitDpsProntaSeguro(httpClient, cert, minimalDps(), {
      retryStore,
      retryPolicy: createDefaultRetryPolicy(),
    });
    expect(r.status).toBe('retry_pending');
    expect(await retryStore.list()).toHaveLength(1);
  });

  it('emitDpsProntaSeguro: resposta ilegível lança e nunca persiste no RetryStore (nem com isTransient permissivo)', async () => {
    replyPost(successBody(SAMPLE_XML_ILEGIVEL));
    const retryStore = createInMemoryRetryStore();
    const err = await emitDpsProntaSeguro(httpClient, cert, minimalDps(), {
      retryStore,
      retryPolicy: createDefaultRetryPolicy(),
      isTransient: () => true,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreadableAuthorizedNfseError);
    expect(await retryStore.list()).toHaveLength(0);
  });
});

describe('emissão nt009 — emitDpsPronta / emitMany / emitDpsProntaSeguro', () => {
  const baseUrl = 'https://sefin.example.test/SefinNacional';
  let mockAgent: MockAgent;
  let httpClient: HttpClient;
  let cert: A1Certificate;

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    httpClient = new HttpClient({ baseUrl, dispatcher: mockAgent });
    cert = selfSignedCert();
  });
  afterEach(async () => {
    await mockAgent.close();
  });

  function replyPostNt009(capture?: (xml: string) => void) {
    mockAgent
      .get('https://sefin.example.test')
      .intercept({ path: '/SefinNacional/nfse', method: 'POST' })
      .reply((opts) => {
        const { dpsXmlGZipB64 } = JSON.parse(opts.body as string) as { dpsXmlGZipB64: string };
        capture?.(gzipBase64DecodeToText(dpsXmlGZipB64));
        return { statusCode: 201, data: successBody(NFSE_NT009_XML) };
      });
  }

  it('emitDpsPronta dryRun valida a DPS nt009 contra o XSD nt009 (finNFSe presente)', async () => {
    const r = await emitDpsPronta(
      httpClient,
      cert,
      dpsNt009Completa(),
      { dryRun: true, cepValidator: cepStub },
      'nt009',
    );
    expect(r.xmlDpsAssinado).toContain('<finNFSe>0</finNFSe>');
    await expect(validateDpsXml(r.xmlDpsAssinado, { layout: 'nt009' })).resolves.toBeUndefined();
  });

  it('emitDpsPronta envia a DPS nt009 e devolve a NFS-e nt009 parseada', async () => {
    let enviado: string | undefined;
    replyPostNt009((xml) => {
      enviado = xml;
    });
    const r = await emitDpsPronta(
      httpClient,
      cert,
      dpsNt009Completa(),
      { cepValidator: cepStub },
      'nt009',
    );
    expect(r.nfse.layout).toBe('nt009');
    expect(r.chaveAcesso).toBe(CHAVE_SAMPLE);
    expect(enviado).toContain('<finNFSe>0</finNFSe>');
    await expect(validateDpsXml(enviado as string, { layout: 'nt009' })).resolves.toBeUndefined();
  });

  it('emitMany emite um lote nt009 (XSD nt009) com sucesso', async () => {
    replyPostNt009();
    replyPostNt009();
    const d1 = dpsNt009Completa();
    const d2 = { ...d1, infDPS: { ...d1.infDPS, nDPS: '2' } };
    const out = await emitMany(httpClient, cert, [d1, d2], { cepValidator: cepStub }, 'nt009');
    expect(out.successCount).toBe(2);
    expect(out.failureCount).toBe(0);
    for (const item of out.items) {
      if (item.status !== 'success') throw new Error(`esperava success, veio ${item.status}`);
      expect(item.result.nfse.layout).toBe('nt009');
    }
  });

  it('emitDpsProntaSeguro (caminho do substituir) valida e envia a DPS nt009', async () => {
    let enviado: string | undefined;
    replyPostNt009((xml) => {
      enviado = xml;
    });
    const r = await emitDpsProntaSeguro(
      httpClient,
      cert,
      dpsNt009Completa(),
      {
        retryStore: undefined,
        retryPolicy: createDefaultRetryPolicy(),
        expectedLayout: 'nt009',
      },
      { cepValidator: cepStub },
    );
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.nfse.nfse.layout).toBe('nt009');
    await expect(validateDpsXml(enviado as string, { layout: 'nt009' })).resolves.toBeUndefined();
  });
});

describe('embeddedDpsMatches', () => {
  const nfse = (dps: string) =>
    `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS1">${dps}</infNFSe></NFSe>`;
  const dps = (sig: string) =>
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse"><infDPS Id="DPS1"/><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignatureValue>${sig}</SignatureValue></Signature></DPS>`;

  it.each([
    ['quebra de linha literal', 'AB\nC+/='],
    ['CR como referência decimal', 'AB&#13;\nC+/='],
    ['CR como referência hexadecimal', 'AB&#xD;\nC+/='],
    ['caractere base64 como referência', 'ABC&#43;/='],
  ])('mesma assinatura com %s → true', (_rotulo, sig) => {
    expect(embeddedDpsMatches(nfse(dps(sig)), dps('ABC+/='))).toBe(true);
  });

  it('assinaturas diferentes → false', () => {
    expect(embeddedDpsMatches(nfse(dps('XYZ+/=')), dps('ABC+/='))).toBe(false);
  });
});
