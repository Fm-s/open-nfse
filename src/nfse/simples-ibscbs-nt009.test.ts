// Simples Nacional e MEI no layout nt009 contra o XSD 1.02 (bundle 20261208).
// Adaptado de corvo-technology/open-nfse@c3585120, de Pedro Henrique (MIT).
//
// O XSD 1.02 só tem `opSimpNac` 1 a 3 e `regApTribSN`. Os campos do release 4
// da NT 009 (`opSimpNac` 4, `regApIBSCBSSN`, `cAtvSN`; `gTribSN` e
// `vReceitaBrutaSN` só na NFS-e) não estão em nenhum XSD publicado. Os dois
// últimos testes vão falhar quando o bundle do release 4 for adotado — é o
// aviso para estender tipos, builder e o DANFSe (`camposSimplesNacional`).
import { describe, expect, it } from 'vitest';
import { buildDpsXml } from './build-xml.js';
import type { DpsNt009, InfDPSNt009 } from './domain.js';
import {
  FinalidadeNFSe,
  IndicadorDestinatario,
  IndicadorTotalTributos,
  OpcaoSimplesNacional,
  RegimeApuracaoSimplesNacional,
  RegimeEspecialTributacao,
  TipoAmbienteDps,
  TipoEmitenteDps,
  TipoRetISSQN,
  TipoTribISSQN,
} from './enums.js';
import { validateDpsXml } from './validate-xml.js';

function dps(opSimpNac: OpcaoSimplesNacional, comIbsCbs = true): DpsNt009 {
  const infDPS: InfDPSNt009 = {
    Id: 'DPS211130020057475300010000001000000000000001',
    tpAmb: TipoAmbienteDps.Homologacao,
    dhEmi: new Date('2027-01-05T14:30:00Z'),
    verAplic: 'test-1.0.0',
    serie: '1',
    nDPS: '1',
    dCompet: new Date('2027-01-05T12:00:00Z'),
    tpEmit: TipoEmitenteDps.Prestador,
    finNFSe: FinalidadeNFSe.Regular,
    cLocEmi: '2111300',
    prest: {
      identificador: { CNPJ: '00574753000100' },
      regTrib: {
        opSimpNac,
        ...(opSimpNac === OpcaoSimplesNacional.MeEpp
          ? { regApTribSN: RegimeApuracaoSimplesNacional.FederalEMunicipalPeloSN }
          : {}),
        regEspTrib: RegimeEspecialTributacao.Nenhum,
      },
    },
    indDest: IndicadorDestinatario.TomadorEhDestinatario,
    serv: {
      locPrest: { cLocPrestacao: '2111300' },
      cServ: { cTribNac: '250101', cNBS: '123456789', xDescServ: 'Serviço de teste' },
    },
    valores: {
      vServPrest: { vServ: 100 },
      trib: {
        tribMun: {
          tribISSQN: TipoTribISSQN.OperacaoTributavel,
          tpRetISSQN: TipoRetISSQN.NaoRetido,
        },
        totTrib: { indTotTrib: IndicadorTotalTributos.Nao },
      },
    },
    ...(comIbsCbs
      ? { IBSCBS: { cIndOp: '040101', valores: { trib: { CST: '000', cClassTrib: '000001' } } } }
      : {}),
  };
  return { layout: 'nt009', versao: '1.02', infDPS };
}

async function violacoes(xml: string): Promise<string[]> {
  const r = await validateDpsXml(xml, { layout: 'nt009', throwOnInvalid: false });
  return r.violations.map((v) => v.message);
}

describe('Simples Nacional e MEI no nt009 (XSD 1.02)', () => {
  it('ME/EPP com grupo IBSCBS declaratório (CST/cClassTrib, sem valores) é válida', async () => {
    const xml = buildDpsXml(dps(OpcaoSimplesNacional.MeEpp));
    expect(xml).toContain('<opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN>');
    expect(xml).toContain('<trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib>');
    expect(await violacoes(xml)).toEqual([]);
  });

  it('MEI com grupo IBSCBS declaratório é válida', async () => {
    const xml = buildDpsXml(dps(OpcaoSimplesNacional.Mei));
    expect(xml).toContain('<opSimpNac>2</opSimpNac>');
    expect(xml).toContain('<IBSCBS>');
    expect(await violacoes(xml)).toEqual([]);
  });

  it('ME/EPP sem o grupo IBSCBS é válida', async () => {
    const xml = buildDpsXml(dps(OpcaoSimplesNacional.MeEpp, false));
    expect(xml).not.toContain('<IBSCBS>');
    expect(await violacoes(xml)).toEqual([]);
  });

  it('release 4 fora do XSD: opSimpNac = 4 é recusado', async () => {
    const xml = buildDpsXml(dps(OpcaoSimplesNacional.MeEpp)).replace(
      '<opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN>',
      '<opSimpNac>4</opSimpNac>',
    );
    expect(xml).toContain('<opSimpNac>4</opSimpNac>');
    const erros = await violacoes(xml);
    expect(erros.some((m) => m.includes('opSimpNac'))).toBe(true);
  });

  it('release 4 fora do XSD: regApIBSCBSSN e cAtvSN são recusados', async () => {
    const base = buildDpsXml(dps(OpcaoSimplesNacional.MeEpp));
    const comRegAp = base.replace(
      '<regApTribSN>1</regApTribSN>',
      '<regApTribSN>1</regApTribSN><regApIBSCBSSN>1</regApIBSCBSSN>',
    );
    const comAtv = base.replace('<xDescServ>', '<cAtvSN>07</cAtvSN><xDescServ>');
    expect(comRegAp).not.toBe(base);
    expect(comAtv).not.toBe(base);
    expect((await violacoes(comRegAp)).some((m) => m.includes('regApIBSCBSSN'))).toBe(true);
    expect((await violacoes(comAtv)).some((m) => m.includes('cAtvSN'))).toBe(true);
  });
});
