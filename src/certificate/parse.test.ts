import { Buffer } from 'node:buffer';
import forge from 'node-forge';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ExpiredCertificateError,
  InvalidCertificateError,
  InvalidCertificatePasswordError,
} from '../errors/certificate.js';
import { parsePfx } from './parse.js';

interface GerarPfxOptions {
  readonly senha: string;
  readonly cn?: string;
  readonly notBefore?: Date;
  readonly notAfter?: Date;
}

function gerarPfxTeste(opts: GerarPfxOptions): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = opts.notBefore ?? new Date(Date.now() - 24 * 60 * 60 * 1000);
  cert.validity.notAfter = opts.notAfter ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const attrs = [{ name: 'commonName', value: opts.cn ?? 'TEST' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, cert, opts.senha);
  return Buffer.from(forge.asn1.toDer(p12Asn1).getBytes(), 'binary');
}

describe('parsePfx', () => {
  const senha = 'senha-teste-123';
  let validPfx: Buffer;

  beforeAll(() => {
    validPfx = gerarPfxTeste({ senha, cn: 'TEST CN' });
  });

  it('returns PEM-encoded key and cert', () => {
    const parsed = parsePfx(validPfx, senha);
    expect(parsed.keyPem).toMatch(/-----BEGIN(?: RSA)? PRIVATE KEY-----/);
    expect(parsed.certPem).toMatch(/-----BEGIN CERTIFICATE-----/);
  });

  it('exposes both validity dates with expiry after emission', () => {
    const parsed = parsePfx(validPfx, senha);
    expect(parsed.issuedOn).toBeInstanceOf(Date);
    expect(parsed.expiresOn).toBeInstanceOf(Date);
    expect(parsed.expiresOn.getTime()).toBeGreaterThan(parsed.issuedOn.getTime());
  });

  it('extracts the CN subject', () => {
    expect(parsePfx(validPfx, senha).subject).toBe('TEST CN');
  });

  it('throws InvalidCertificatePasswordError on wrong password', () => {
    expect(() => parsePfx(validPfx, 'wrong')).toThrow(InvalidCertificatePasswordError);
  });

  it('throws InvalidCertificateError on garbage input', () => {
    expect(() => parsePfx(Buffer.from('not a pfx at all'), senha)).toThrow(InvalidCertificateError);
  });

  it('throws ExpiredCertificateError when notAfter is in the past', () => {
    const expiredPfx = gerarPfxTeste({
      senha,
      notBefore: new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000),
      notAfter: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });
    expect(() => parsePfx(expiredPfx, senha)).toThrow(ExpiredCertificateError);
  });

  describe('com a cadeia no arquivo', () => {
    const emitir = (cn: string, dias = 365, chaves = forge.pki.rsa.generateKeyPair(2048)) => {
      const cert = forge.pki.createCertificate();
      cert.publicKey = chaves.publicKey;
      cert.serialNumber = '01';
      cert.validity.notBefore = new Date(Date.now() - 800 * 86_400_000);
      cert.validity.notAfter = new Date(Date.now() + dias * 86_400_000);
      const attrs = [{ name: 'commonName', value: cn }];
      cert.setSubject(attrs);
      cert.setIssuer(attrs);
      cert.sign(chaves.privateKey, forge.md.sha256.create());
      return { cert, chaves };
    };
    const empacotar = (
      chave: forge.pki.rsa.PrivateKey,
      certs: forge.pki.Certificate[],
      opts: { count?: number } = {},
    ) =>
      Buffer.from(
        forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(chave, certs, senha, opts)).getBytes(),
        'binary',
      );
    const ac = emitir('AC');
    const titular = emitir('TITULAR');

    it.each([
      ['titular primeiro', [titular.cert, ac.cert]],
      ['AC primeiro', [ac.cert, titular.cert]],
    ])('usa o certificado da chave privada, não o primeiro (%s)', (_n, certs) => {
      const r = parsePfx(empacotar(titular.chaves.privateKey, certs), senha);
      expect(r.subject).toBe('TITULAR');
      expect(r.certPem).toBe(forge.pki.certificateToPem(titular.cert));
    });

    it('A1 vencido com AC válida na frente → ExpiredCertificateError', () => {
      const vencido = emitir('VENCIDO', -1);
      const p = empacotar(vencido.chaves.privateKey, [ac.cert, vencido.cert]);
      expect(() => parsePfx(p, senha)).toThrow(ExpiredCertificateError);
    });

    it('mesma chave em dois certificados (renovação) → o de validade mais longa', () => {
      const antigo = emitir('ANTIGO', -1);
      const novo = emitir('NOVO', 365, antigo.chaves);
      const p = empacotar(antigo.chaves.privateKey, [antigo.cert, novo.cert]);
      expect(parsePfx(p, senha).subject).toBe('NOVO');
    });

    it('nenhum certificado da chave → InvalidCertificateError', () => {
      const p = empacotar(titular.chaves.privateKey, [ac.cert]);
      expect(() => parsePfx(p, senha)).toThrow(InvalidCertificateError);
    });
  });

  it('iterações acima do limite do node-forge não viram "senha incorreta"', () => {
    const limite = (forge as unknown as { pbe: { maxIterations: number } }).pbe;
    const original = limite.maxIterations;
    limite.maxIterations = 1;
    try {
      expect(() => parsePfx(validPfx, senha)).toThrow(InvalidCertificateError);
    } finally {
      limite.maxIterations = original;
    }
  });
});
