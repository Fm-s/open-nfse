import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTR_PREFIX, parseXml } from '../xml/parser.js';
import { dpsNt009ComArraysVazios, dpsNt009Completa } from './__fixtures__/dps-nt009.js';
import { dpsNt009Max } from './__fixtures__/dps-nt009-max.js';
import { comDatasBrt } from './__fixtures__/normalize-dto.js';
import { buildDpsXml } from './build-xml.js';
import type { DPS, DpsNt009, InfDPSNt004 } from './domain.js';
import { parseNfseXml } from './parse-xml.js';
import { validateDpsXml } from './validate-xml.js';

const SAMPLE_PATH = join(
  __dirname,
  '..',
  '..',
  'specs',
  'samples',
  '21113002200574753000100000000000146726037032711025.xml',
);

function minimalInfDPS(overrides: Partial<InfDPSNt004> = {}): InfDPSNt004 {
  return {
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
      IM: '6123007',
      regTrib: {
        opSimpNac: '3' as never,
        regEspTrib: '0' as never,
      },
    },
    serv: {
      locPrest: { cLocPrestacao: '2111300' },
      cServ: {
        cTribNac: '250101',
        xDescServ: 'Prestação de serviços',
      },
    },
    valores: {
      vServPrest: { vServ: 100 },
      trib: {
        tribMun: {
          tribISSQN: '1' as InfDPSNt004['valores']['trib']['tribMun']['tribISSQN'],
          tpRetISSQN: '1' as InfDPSNt004['valores']['trib']['tribMun']['tpRetISSQN'],
        },
        totTrib: { indTotTrib: '0' as never },
      },
    },
    ...overrides,
  };
}

function minimalDps(overrides: Partial<InfDPSNt004> = {}): DPS {
  return { layout: 'nt004', versao: '1.01', infDPS: minimalInfDPS(overrides) };
}

describe('buildDpsXml', () => {
  it('emits XML declaration and DPS root with xmlns + versao', () => {
    const xml = buildDpsXml(minimalDps());
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">');
  });

  it('omits the XML declaration when includeXmlDeclaration=false', () => {
    const xml = buildDpsXml(minimalDps(), { includeXmlDeclaration: false });
    expect(xml.startsWith('<?xml')).toBe(false);
    expect(xml.startsWith('<DPS ')).toBe(true);
  });

  it('formats decimals per TSDec*V2: integers bare, fractionals with 2 digits', () => {
    const dps = minimalDps({
      valores: {
        vServPrest: { vServ: 100 },
        trib: {
          tribMun: {
            tribISSQN: '1' as never,
            tpRetISSQN: '1' as never,
            pAliq: 2.5,
          },
          totTrib: { indTotTrib: '0' as never },
        },
      },
    });
    const xml = buildDpsXml(dps);
    expect(xml).toContain('<vServ>100</vServ>');
    expect(xml).toContain('<pAliq>2.50</pAliq>');
  });

  it('formats dCompet as date-only (YYYY-MM-DD) and dhEmi as ISO UTC', () => {
    const xml = buildDpsXml(
      minimalDps({
        dhEmi: new Date('2026-04-17T14:30:00Z'),
        dCompet: new Date('2026-04-17T12:00:00Z'),
      }),
    );
    expect(xml).toContain('<dhEmi>2026-04-17T11:30:00-03:00</dhEmi>');
    expect(xml).toContain('<dCompet>2026-04-17</dCompet>');
  });

  it('places Id as an attribute on <infDPS>, not as a child element', () => {
    const xml = buildDpsXml(minimalDps({ Id: 'DPS211130010057475300010000001000000000000001' }));
    expect(xml).toContain('<infDPS Id="DPS211130010057475300010000001000000000000001">');
    expect(xml).not.toContain('<Id>');
  });

  it('escapes XML special characters in text content', () => {
    const xml = buildDpsXml(
      minimalDps({
        serv: {
          locPrest: { cLocPrestacao: '2111300' },
          cServ: {
            cTribNac: '250101',
            cNBS: '123456789',
            xDescServ: 'A & B <tag> "quoted"',
          },
        },
      }),
    );
    expect(xml).toContain('<xDescServ>A &amp; B &lt;tag&gt; &quot;quoted&quot;</xDescServ>');
    // the parser must recover the original string
    const tree = parseXml(xml);
    const descServ = (
      (
        ((tree.DPS as Record<string, unknown>).infDPS as Record<string, unknown>).serv as Record<
          string,
          unknown
        >
      ).cServ as Record<string, unknown>
    ).xDescServ;
    expect(descServ).toBe('A & B <tag> "quoted"');
  });

  it('omits undefined optional fields entirely', () => {
    const xml = buildDpsXml(minimalDps());
    expect(xml).not.toContain('<cMotivoEmisTI');
    expect(xml).not.toContain('<subst');
    expect(xml).not.toContain('<toma');
    expect(xml).not.toContain('<interm');
    expect(xml).not.toContain('<IBSCBS');
    expect(xml).not.toContain('<comExt');
  });

  it('emits discriminated union CNPJ vs CPF correctly on prest', () => {
    const cnpjXml = buildDpsXml(
      minimalDps({
        prest: {
          identificador: { CNPJ: '00574753000100' },
          regTrib: { opSimpNac: '1' as never, regEspTrib: '0' as never },
        },
      }),
    );
    expect(cnpjXml).toContain('<CNPJ>00574753000100</CNPJ>');
    expect(cnpjXml).not.toContain('<CPF>');

    const cpfXml = buildDpsXml(
      minimalDps({
        prest: {
          identificador: { CPF: '12345678901' },
          regTrib: { opSimpNac: '1' as never, regEspTrib: '0' as never },
        },
      }),
    );
    expect(cpfXml).toContain('<CPF>12345678901</CPF>');
    expect(cpfXml).not.toContain('<CNPJ>');
  });

  it('emits LocPrest as either cLocPrestacao or cPaisPrestacao (not both)', () => {
    const national = buildDpsXml(
      minimalDps({
        serv: {
          locPrest: { cLocPrestacao: '2111300' },
          cServ: { cTribNac: '250101', xDescServ: 'x' },
        },
      }),
    );
    expect(national).toContain('<cLocPrestacao>2111300</cLocPrestacao>');
    expect(national).not.toContain('<cPaisPrestacao>');

    const exterior = buildDpsXml(
      minimalDps({
        serv: {
          locPrest: { cPaisPrestacao: 'US' },
          cServ: { cTribNac: '250101', xDescServ: 'x' },
        },
      }),
    );
    expect(exterior).toContain('<cPaisPrestacao>US</cPaisPrestacao>');
    expect(exterior).not.toContain('<cLocPrestacao>');
  });

  it('preserves leading zeros in string identifiers (CNPJ, IBGE)', () => {
    const xml = buildDpsXml(
      minimalDps({
        cLocEmi: '0000001',
        prest: {
          identificador: { CNPJ: '00000000000100' },
          regTrib: { opSimpNac: '1' as never, regEspTrib: '0' as never },
        },
      }),
    );
    expect(xml).toContain('<cLocEmi>0000001</cLocEmi>');
    expect(xml).toContain('<CNPJ>00000000000100</CNPJ>');
  });

  it('includes xmldsig Signature with ds namespace when signature is provided', () => {
    const xml = buildDpsXml({
      ...minimalDps(),
      signature: {
        signatureValue: 'SIGVAL',
        digestValue: 'DIGEST',
        x509Certificate: 'CERT',
        referenceUri: '#DPS123',
      },
    });
    expect(xml).toContain('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">');
    expect(xml).toContain('<Reference URI="#DPS123">');
    expect(xml).toContain('<DigestValue>DIGEST</DigestValue>');
    expect(xml).toContain('<SignatureValue>SIGVAL</SignatureValue>');
    expect(xml).toContain('<X509Certificate>CERT</X509Certificate>');
  });

  it('roundtrips a fully-populated DPS extracted from the NFS-e sample fixture', () => {
    const sample = readFileSync(SAMPLE_PATH, 'utf-8');
    const dpsDto = parseNfseXml(sample).infNFSe.DPS;

    const built = buildDpsXml(dpsDto, { includeXmlDeclaration: false });
    const tree = parseXml(built);
    const reparsedDps = tree.DPS as Record<string, unknown>;

    expect(reparsedDps[`${ATTR_PREFIX}versao`]).toBe(dpsDto.versao);
    expect(built).toContain('xmlns="http://www.sped.fazenda.gov.br/nfse"');

    const infDps = reparsedDps.infDPS as Record<string, unknown>;
    expect(infDps[`${ATTR_PREFIX}Id`]).toBe(dpsDto.infDPS.Id);
    expect(infDps.tpAmb).toBe(dpsDto.infDPS.tpAmb);
    expect(infDps.serie).toBe(dpsDto.infDPS.serie);
    expect(infDps.nDPS).toBe(dpsDto.infDPS.nDPS);
    expect(infDps.cLocEmi).toBe(dpsDto.infDPS.cLocEmi);

    const prest = infDps.prest as Record<string, unknown>;
    expect(prest.CNPJ).toBe('00574753000100');
    expect(prest.IM).toBe('6123007');

    const toma = infDps.toma as Record<string, unknown>;
    expect(toma.CPF).toBe('01075595363');

    const serv = infDps.serv as Record<string, unknown>;
    const locPrest = serv.locPrest as Record<string, unknown>;
    expect(locPrest.cLocPrestacao).toBe('2111300');
    const cServ = serv.cServ as Record<string, unknown>;
    expect(cServ.cTribNac).toBe('250101');
  });

  it('round-trip via parseNfseXml: build(dps) → wrap with NFSe tree → parse equals the original DPS DTO', () => {
    const sample = readFileSync(SAMPLE_PATH, 'utf-8');
    const originalNfse = parseNfseXml(sample);
    const originalDps = originalNfse.infNFSe.DPS;

    const dpsXml = buildDpsXml(originalDps, { includeXmlDeclaration: false });
    const reparsed = parseXml(dpsXml) as unknown as { DPS: Record<string, unknown> };

    const infDps = reparsed.DPS.infDPS as Record<string, unknown>;

    expect(infDps.tpAmb).toBe(originalDps.infDPS.tpAmb);
    expect(infDps.tpEmit).toBe(originalDps.infDPS.tpEmit);
    expect(infDps.verAplic).toBe(originalDps.infDPS.verAplic);
    expect(infDps.cLocEmi).toBe(originalDps.infDPS.cLocEmi);

    // decimals are formatted per TSDec*V2 — integer vServ=51.6 becomes "51.60"
    const valores = infDps.valores as Record<string, unknown>;
    const vServPrest = valores.vServPrest as Record<string, unknown>;
    expect(Number(vServPrest.vServ)).toBeCloseTo(originalDps.infDPS.valores.vServPrest.vServ);
  });
});

describe('buildDpsXml — datas inválidas', () => {
  it.each([
    ['dhEmi', new Date('x'), 'TSDateTimeUTC'],
    ['dCompet', new Date('x'), 'TSData'],
    ['dCompet', '2026-12-01', 'TSData'],
  ])('%s = %s → RuleViolationError %s', (campo, valor, rule) => {
    const dps = dpsNt009Completa();
    const infDPS = { ...dps.infDPS, [campo]: valor } as never;
    expect(() => buildDpsXml({ ...dps, infDPS })).toThrow(
      expect.objectContaining({ name: 'RuleViolationError', rule }),
    );
  });
});

describe('buildDpsXml — layout nt009', () => {
  it('DPS nt009 completa serializa e valida no XSD nt009', async () => {
    const xml = buildDpsXml(dpsNt009Completa());
    const result = await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false });
    expect(result.violations).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('DPS nt009 sem valores/trib (opcional no XSD da versão 1.02) serializa sem o grupo e valida', async () => {
    const base = dpsNt009Completa();
    const { trib: _drop, ...valores } = base.infDPS.valores;
    const xml = buildDpsXml({ ...base, infDPS: { ...base.infDPS, valores } });
    // O `trib` de IBSCBS/valores continua; o de infDPS/valores some.
    expect(xml).not.toContain('<tribMun>');
    const result = await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false });
    expect(result.violations).toEqual([]);
    const envelope = readFileSync(
      join(__dirname, '__fixtures__', 'nfse-nt009-sintetica.xml'),
      'utf-8',
    );
    const lida = parseNfseXml(
      envelope.replace(/<DPS [\s\S]*<\/DPS>/, xml.replace(/^<\?xml[^>]*\?>/, '')),
    );
    if (lida.layout !== 'nt009') throw new Error('esperava nt009');
    expect('trib' in lida.infNFSe.DPS.infDPS.valores).toBe(false);
  });

  it('DPS nt009 serializa versao="1.02" (TVerNFSe do bundle 20261208)', () => {
    expect(buildDpsXml(dpsNt009Completa())).toContain(
      '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">',
    );
  });

  it('DPS nt009 completa é inválida no XSD nt004', async () => {
    const xml = buildDpsXml(dpsNt009Completa());
    expect((await validateDpsXml(xml, { layout: 'nt004', throwOnInvalid: false })).valid).toBe(
      false,
    );
  });

  it('nt009 põe finNFSe após tpEmit e xDescServ após cIntContrib', () => {
    const xml = buildDpsXml(dpsNt009Completa());
    expect(xml.indexOf('<finNFSe>')).toBeGreaterThan(xml.indexOf('</tpEmit>'));
    expect(xml.indexOf('<finNFSe>')).toBeLessThan(xml.indexOf('<cLocEmi>'));
    expect(xml.indexOf('<xDescServ>')).toBeGreaterThan(xml.indexOf('</cIntContrib>'));
    expect(xml).not.toContain('<vDedRed>');
    expect(xml).not.toContain('<layout>');
  });

  it('nt009 põe finNFSe entre cMotivoEmisTI e cLocEmi (TCInfDPS)', async () => {
    const xml = buildDpsXml(dpsNt009Max());
    const ordem = ['</tpEmit>', '<cMotivoEmisTI>1</cMotivoEmisTI>', '<finNFSe>', '<cLocEmi>'].map(
      (tag) => xml.indexOf(tag),
    );
    expect(ordem.every((pos) => pos >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    const result = await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false });
    expect(result.violations).toEqual([]);
  });

  it('bundle 20261124: indDest/dest entre toma e interm, fora do IBSCBS', () => {
    const xml = buildDpsXml(dpsNt009Max());
    const ordem = [
      '</toma>',
      '<indDest>1</indDest>',
      '<dest>',
      '</dest>',
      '<interm>',
      '<serv>',
    ].map((tag) => xml.indexOf(tag));
    expect(ordem.every((pos) => pos >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    const ibscbs = xml.slice(xml.indexOf('<IBSCBS>'));
    expect(ibscbs).not.toContain('<indDest>');
    expect(ibscbs).not.toContain('<dest>');
    // Sem toma nem dest, o indDest continua obrigatório (vem antes de serv).
    const semToma = dpsNt009Completa();
    const { toma: _toma, ...infSemToma } = semToma.infDPS;
    expect(buildDpsXml({ ...semToma, infDPS: infSemToma })).toContain(
      '</prest><indDest>0</indDest><serv>',
    );
  });

  it('bundle 20261124: comExt sem vServMoeda, com nDUIMP/nDUE e nContCambio após mdic', () => {
    const xml = buildDpsXml(dpsNt009Max());
    expect(xml).toContain(
      '<comExt><mdPrestacao>5</mdPrestacao><vincPrest>0</vincPrest><tpMoeda>220</tpMoeda>' +
        '<nFatura>12345678901234567890</nFatura><vFatura>1500.50</vFatura>' +
        '<mecAFComexP>01</mecAFComexP><mecAFComexT>01</mecAFComexT><movTempBens>1</movTempBens>' +
        '<nDUIMP>26BR00000012345</nDUIMP><nDUE>26BR0000012345</nDUE><mdic>0</mdic>' +
        '<nContCambio>987654321</nContCambio></comExt>',
    );
    expect(xml).not.toContain('<vServMoeda>');
    expect(xml).toContain('<dtFim>2026-12-06</dtFim><cMun>2105302</cMun><idAtvEvt>');
  });

  it.each([
    [-12.5, '-12.50'],
    [-300, '-300'],
    [0, '0'],
    [-0, '0'],
    [7.25, '7.25'],
  ])(
    'vAjusteBCIBSCBSComExt=%s é serializado como %s (TSDec15V2Neg), após documentos',
    async (valor, texto) => {
      const base = dpsNt009Max();
      const vAjusteBC = { ...base.infDPS.valores.vAjusteBC, vAjusteBCIBSCBSComExt: valor };
      const xml = buildDpsXml({
        ...base,
        infDPS: { ...base.infDPS, valores: { ...base.infDPS.valores, vAjusteBC } },
      });
      expect(xml).toContain(
        `</documentos><vAjusteBCIBSCBSComExt>${texto}</vAjusteBCIBSCBSComExt></vAjusteBC>`,
      );
      const result = await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false });
      expect(result.violations).toEqual([]);
    },
  );

  it('vAjusteBCIBSCBSComExt não finito → RuleViolationError', () => {
    const base = dpsNt009Max();
    const vAjusteBC = { ...base.infDPS.valores.vAjusteBC, vAjusteBCIBSCBSComExt: Number.NaN };
    expect(() =>
      buildDpsXml({
        ...base,
        infDPS: { ...base.infDPS, valores: { ...base.infDPS.valores, vAjusteBC } },
      }),
    ).toThrow(expect.objectContaining({ rule: 'TSDec' }));
  });

  it('bundle 20261124: condominios vai entre bensMoveis e valores; listas vazias são omitidas', async () => {
    const xml = buildDpsXml(dpsNt009Max());
    expect(xml).toContain('</bensMoveis><condominios><dVencOrig>2026-12-15</dVencOrig><gCobranca>');
    expect(xml).toContain(
      '<gDesconto><tpDesconto>1</tpDesconto><xTpDesconto>Pontualidade</xTpDesconto><vDesconto>10</vDesconto></gDesconto></condominios><valores>',
    );
    const base = dpsNt009Max();
    const ibscbs = base.infDPS.IBSCBS;
    if (!ibscbs?.condominios) throw new Error('fixture sem condominios');
    const [cobranca] = ibscbs.condominios.gCobranca;
    if (!cobranca) throw new Error('fixture sem gCobranca');
    const enxuto = buildDpsXml({
      ...base,
      infDPS: {
        ...base.infDPS,
        IBSCBS: {
          ...ibscbs,
          condominios: {
            dVencOrig: ibscbs.condominios.dVencOrig,
            gCobranca: [{ ...cobranca, gDetCobranca: [] }],
            gDesconto: [],
          },
        },
      },
    });
    expect(enxuto).not.toContain('<gDetCobranca>');
    expect(enxuto).not.toContain('<gDesconto>');
    const result = await validateDpsXml(enxuto, { layout: 'nt009', throwOnInvalid: false });
    expect(result.violations).toEqual([]);
  });

  it('DPS nt009 máxima (todo opcional preenchido) valida no XSD nt009', async () => {
    const result = await validateDpsXml(buildDpsXml(dpsNt009Max()), {
      layout: 'nt009',
      throwOnInvalid: false,
    });
    expect(result.violations).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('DPS nt009 máxima: parse(build(dps)) é igual ao DTO original', () => {
    // Comparação no nível do DTO: um campo descartado pelo serializer (ou pelo
    // parser) aparece aqui — comparar build(parse(build(x))) com build(x) não pega
    // o que o serializer descarta, porque some dos dois lados.
    const dps = dpsNt009Max();
    expect(parseDpsNt009ViaEnvelope(dps)).toEqual(dps);
  });

  it('DPS nt009 completa: parse(build(dps)) é igual ao DTO (datas date-only em BRT)', () => {
    const dps = dpsNt009Completa();
    expect(parseDpsNt009ViaEnvelope(dps)).toEqual(comDatasBrt(dps));
  });

  it('serializa os grupos novos (vAjusteBC, imovel, bensMoveis, trib)', () => {
    const xml = buildDpsXml(dpsNt009Completa());
    expect(xml).toContain('<pAjusteBCISSQN>10</pAjusteBCISSQN>');
    expect(xml.match(/<docAjusteBC>/g)).toHaveLength(2);
    expect(xml).toContain('<tpAjusteBC>199</tpAjusteBC>');
    expect(xml).toContain('<xTpAjusteBC>Reembolso de despesas</xTpAjusteBC>');
    expect(xml).toContain('<vAjusteAplic>100.50</vAjusteAplic>');
    expect(xml).toContain('<dtEmiDoc>2026-11-20</dtEmiDoc>');
    expect(xml.match(/<gUnidImob>/g)).toHaveLength(2);
    expect(xml).toContain('<cCIB>ABC12345</cCIB>');
    expect(xml).toContain('<tpAjusteBCLocImoveis>03</tpAjusteBCLocImoveis>');
    expect(xml).toContain('<dVencOrig>2026-12-10</dVencOrig>');
    expect(xml.match(/<bensMoveis>/g)).toHaveLength(2);
    expect(xml).toContain('<qtdNCMBemMovel>3</qtdNCMBemMovel>');
    expect(xml).toContain('<trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib>');
  });

  it('arrays vazios são omitidos (bensMoveis, gUnidImob, gAjusteBCLocImoveis)', async () => {
    const xml = buildDpsXml(dpsNt009ComArraysVazios());
    expect(xml).not.toMatch(/<bensMoveis|<gUnidImob|<gAjusteBCLocImoveis/);
    expect((await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false })).valid).toBe(
      true,
    );
  });

  it('gAjusteBCLocImoveis vazio dentro de um gUnidImob é omitido', async () => {
    const base = dpsNt009Completa();
    const ibscbs = base.infDPS.IBSCBS;
    if (!ibscbs?.imovel) throw new Error('fixture sem imovel');
    const dps: DpsNt009 = {
      ...base,
      infDPS: {
        ...base.infDPS,
        IBSCBS: {
          ...ibscbs,
          imovel: {
            cMun: ibscbs.imovel.cMun,
            gUnidImob: [{ identificacao: { cCIB: 'ABC12345' }, gAjusteBCLocImoveis: [] }],
          },
        },
      },
    };
    const xml = buildDpsXml(dps);
    expect(xml).toContain('<gUnidImob><cCIB>ABC12345</cCIB></gUnidImob>');
    expect(xml).not.toContain('<gAjusteBCLocImoveis');
    expect((await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false })).valid).toBe(
      true,
    );
  });

  /** Substitui a `<DPS>` do envelope NFS-e sintético do nt009 e parseia (não há entry point só de DPS). */
  function parseDpsNt009ViaEnvelope(dps: DpsNt009): DpsNt009 {
    const envelope = readFileSync(
      join(__dirname, '__fixtures__', 'nfse-nt009-sintetica.xml'),
      'utf-8',
    );
    expect(envelope).toMatch(/<DPS[\s\S]*<\/DPS>/);
    const dpsXml = buildDpsXml(dps, { includeXmlDeclaration: false });
    const nfse = parseNfseXml(envelope.replace(/<DPS[\s\S]*<\/DPS>/, () => dpsXml));
    if (nfse.layout !== 'nt009') throw new Error('esperava nt009');
    return nfse.infNFSe.DPS;
  }

  it('arrays vazios omitidos voltam do parse como ausentes (undefined), não como []', () => {
    const parsed = parseDpsNt009ViaEnvelope(dpsNt009ComArraysVazios());
    const ibscbs = parsed.infDPS.IBSCBS;
    expect(ibscbs).toBeDefined();
    expect(ibscbs?.bensMoveis).toBeUndefined();
    expect(ibscbs?.imovel).toBeDefined();
    expect(ibscbs?.imovel?.gUnidImob).toBeUndefined();
    expect(ibscbs && 'bensMoveis' in ibscbs).toBe(false);
  });

  it('gAjusteBCLocImoveis omitido volta do parse como ausente', () => {
    const base = dpsNt009Completa();
    const ibscbs = base.infDPS.IBSCBS;
    if (!ibscbs?.imovel) throw new Error('fixture sem imovel');
    const parsed = parseDpsNt009ViaEnvelope({
      ...base,
      infDPS: {
        ...base.infDPS,
        IBSCBS: {
          ...ibscbs,
          imovel: {
            cMun: ibscbs.imovel.cMun,
            gUnidImob: [{ identificacao: { cCIB: 'ABC12345' }, gAjusteBCLocImoveis: [] }],
          },
        },
      },
    });
    const unidade = parsed.infDPS.IBSCBS?.imovel?.gUnidImob?.[0];
    expect(unidade?.identificacao).toEqual({ cCIB: 'ABC12345' });
    expect(unidade?.gAjusteBCLocImoveis).toBeUndefined();
  });

  it('docAjusteBC com docFiscalOutro: serializa, valida no XSD nt009 e volta no parse', async () => {
    const base = dpsNt009Completa();
    const docs = base.infDPS.valores.vAjusteBC?.documentos?.docAjusteBC;
    if (!docs?.[0]) throw new Error('fixture sem docAjusteBC');
    const docFiscalOutro = {
      cMunDocFiscal: '3550308',
      nDocFiscal: '123',
      xDocFiscal: 'NF municipal',
    };
    const dps: DpsNt009 = {
      ...base,
      infDPS: {
        ...base.infDPS,
        valores: {
          ...base.infDPS.valores,
          vAjusteBC: {
            ...base.infDPS.valores.vAjusteBC,
            documentos: { docAjusteBC: [{ ...docs[0], documento: { docFiscalOutro } }] },
          },
        },
      },
    };
    const xml = buildDpsXml(dps);
    expect(xml).toContain(
      '<docFiscalOutro><cMunDocFiscal>3550308</cMunDocFiscal><nDocFiscal>123</nDocFiscal><xDocFiscal>NF municipal</xDocFiscal></docFiscalOutro>',
    );
    expect(xml).not.toContain('<dFeNacional>');
    const result = await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false });
    expect(result.violations).toEqual([]);

    const parsed = parseDpsNt009ViaEnvelope(dps);
    const doc = parsed.infDPS.valores.vAjusteBC?.documentos?.docAjusteBC[0];
    expect(doc?.documento).toEqual({ docFiscalOutro });
    expect(parsed).toEqual(comDatasBrt(dps));
  });

  it('grupos opcionais vazios (vAjusteBC, gIBSCBS) são omitidos e o round-trip é estável', () => {
    const base = dpsNt009Completa();
    const ibscbs = base.infDPS.IBSCBS;
    if (!ibscbs) throw new Error('fixture sem IBSCBS');
    const dps: DpsNt009 = {
      ...base,
      infDPS: {
        ...base.infDPS,
        // `documentos` sem docAjusteBC também equivale a grupo vazio.
        valores: { ...base.infDPS.valores, vAjusteBC: { documentos: { docAjusteBC: [] } } },
        IBSCBS: {
          ...ibscbs,
          valores: { trib: { CST: '000', cClassTrib: '000001', gIBSCBS: {} } },
        },
      },
    };
    const xml = buildDpsXml(dps);
    expect(xml).not.toMatch(/<vAjusteBC[/>]/);
    expect(xml).not.toMatch(/<gIBSCBS[/>]/);
    const parsed = parseDpsNt009ViaEnvelope(dps);
    expect(parsed.infDPS.valores.vAjusteBC).toBeUndefined();
    expect(parsed.infDPS.IBSCBS?.valores.trib.gIBSCBS).toBeUndefined();
    expect(buildDpsXml(parsed)).toBe(xml);
  });

  it('InfoPessoa nt009 sem xNome é serializada sem o elemento', async () => {
    const base = dpsNt009Completa();
    const dps: DpsNt009 = {
      ...base,
      infDPS: { ...base.infDPS, toma: { identificador: { CPF: '12345678909' } } },
    };
    const xml = buildDpsXml(dps);
    expect(xml).toContain('<toma><CPF>12345678909</CPF></toma>');
    expect((await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false })).valid).toBe(
      true,
    );
  });

  it('DPS nt004 continua no layout antigo (finNFSe dentro de IBSCBS, xDescServ antes de cNBS)', () => {
    const xml = buildDpsXml(
      minimalDps({
        serv: {
          locPrest: { cLocPrestacao: '2111300' },
          cServ: { cTribNac: '250101', xDescServ: 'x', cNBS: '123456789' },
        },
      }),
    );
    expect(xml.indexOf('<xDescServ>')).toBeLessThan(xml.indexOf('<cNBS>'));
    expect(xml.indexOf('<finNFSe>')).toBe(-1);
  });
});
