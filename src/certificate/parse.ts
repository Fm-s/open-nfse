import type { Buffer } from 'node:buffer';
import forge from 'node-forge';
import {
  ExpiredCertificateError,
  InvalidCertificateError,
  InvalidCertificatePasswordError,
} from '../errors/certificate.js';
import type { A1Certificate } from './types.js';

const OID_PKCS8_SHROUDED = forge.pki.oids.pkcs8ShroudedKeyBag as string;
const OID_KEY_BAG = forge.pki.oids.keyBag as string;
const OID_CERT_BAG = forge.pki.oids.certBag as string;

export function parsePfx(pfx: Buffer, password: string): A1Certificate {
  const asn1 = parseAsn1(pfx);
  const p12 = parsePkcs12(asn1, password);

  const { key, cert } = extractKeyAndCertificate(p12);

  const issuedOn = cert.validity.notBefore;
  const expiresOn = cert.validity.notAfter;

  if (expiresOn.getTime() < Date.now()) {
    throw new ExpiredCertificateError(expiresOn);
  }

  const cnField = cert.subject.getField('CN') as { value?: string } | null;
  const subject = cnField?.value ?? '';

  return {
    keyPem: forge.pki.privateKeyToPem(key),
    certPem: forge.pki.certificateToPem(cert),
    issuedOn,
    expiresOn,
    subject,
  };
}

function parseAsn1(pfx: Buffer): forge.asn1.Asn1 {
  try {
    return forge.asn1.fromDer(pfx.toString('binary'));
  } catch (cause) {
    throw new InvalidCertificateError('arquivo .pfx corrompido ou não é DER válido', { cause });
  }
}

function parsePkcs12(asn1: forge.asn1.Asn1, password: string): forge.pkcs12.Pkcs12Pfx {
  try {
    return forge.pkcs12.pkcs12FromAsn1(asn1, password);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    // Limite de iterações do node-forge (>= 1.5). A mensagem cita "MAC", mas a
    // senha não chegou a ser conferida.
    if (/iteration count/i.test(message)) {
      throw new InvalidCertificateError(
        `o .pfx usa mais iterações de derivação de chave do que a lib aceita; reexporte-o com menos (${message})`,
        { cause },
      );
    }
    if (/mac|password|integrity/i.test(message)) {
      throw new InvalidCertificatePasswordError({ cause });
    }
    throw new InvalidCertificateError(message, { cause });
  }
}

/**
 * Chave privada e o certificado **dela**. O .pfx costuma trazer a cadeia da
 * ICP-Brasil junto, em ordem que varia com quem exportou: o primeiro
 * certificado do arquivo pode ser o da AC. Entre certificados da mesma chave
 * (renovação), vale o de validade mais longa.
 */
function extractKeyAndCertificate(p12: forge.pkcs12.Pkcs12Pfx): {
  key: forge.pki.PrivateKey;
  cert: forge.pki.Certificate;
} {
  const keys = [OID_PKCS8_SHROUDED, OID_KEY_BAG].flatMap((bagType) =>
    (p12.getBags({ bagType })[bagType] ?? []).flatMap((bag) => (bag.key ? [bag.key] : [])),
  );
  if (keys.length === 0) {
    throw new InvalidCertificateError('chave privada não encontrada no .pfx');
  }
  const certs = (p12.getBags({ bagType: OID_CERT_BAG })[OID_CERT_BAG] ?? []).flatMap((bag) =>
    bag.cert ? [bag.cert] : [],
  );
  if (certs.length === 0) {
    throw new InvalidCertificateError('certificado não encontrado no .pfx');
  }
  const validade = (c: forge.pki.Certificate) => c.validity.notAfter.getTime();
  const pares = keys.flatMap((key) => {
    const cert = certs
      .filter((c) => isKeyPair(key, c))
      .sort((a, b) => validade(b) - validade(a))[0];
    return cert ? [{ key, cert }] : [];
  });
  const par = pares.find(({ cert }) => validade(cert) >= Date.now()) ?? pares[0];
  if (!par) {
    throw new InvalidCertificateError('nenhum certificado do .pfx corresponde à chave privada');
  }
  return par;
}

/** O certificado foi emitido para esta chave (mesmo módulo e expoente RSA)? */
function isKeyPair(key: forge.pki.PrivateKey, cert: forge.pki.Certificate): boolean {
  const priv = key as forge.pki.rsa.PrivateKey;
  const pub = cert.publicKey as forge.pki.rsa.PublicKey;
  return priv.n.compareTo(pub.n) === 0 && priv.e.compareTo(pub.e) === 0;
}
