import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NFSe } from '../nfse/domain.js';
import { CodigoNaoNif, IndicadorDestinatario, SituacaoNfse } from '../nfse/enums.js';
import { parseNfseXml } from '../nfse/parse-xml.js';
import { type BlocoPessoa, montarModeloDanfse } from './modelo.js';

const CHAVE = '21113002200574753000100000000000146726037032711025';
const SAMPLE = parseNfseXml(
  readFileSync(join(__dirname, '..', '..', 'specs', 'samples', `${CHAVE}.xml`), 'utf-8'),
);
const MAX = parseNfseXml(
  readFileSync(join(__dirname, '..', 'nfse', '__fixtures__', 'nfse-nt009-max.xml'), 'utf-8'),
);

/** Copia a NFS-e trocando campos de `infDPS`. */
function comDps(base: NFSe, patch: Record<string, unknown>): NFSe {
  const infDPS = { ...base.infNFSe.DPS.infDPS, ...patch };
  return {
    ...base,
    infNFSe: { ...base.infNFSe, DPS: { ...base.infNFSe.DPS, infDPS } },
  } as NFSe;
}

/** Copia a NFS-e trocando campos de `infNFSe`. */
function comInf(base: NFSe, patch: Record<string, unknown>): NFSe {
  return { ...base, infNFSe: { ...base.infNFSe, ...patch } } as NFSe;
}

describe('amostra real nt004 — cabeçalho, identificação e pessoas', () => {
  const m = montarModeloDanfse(SAMPLE);

  it('cabeçalho e identificação', () => {
    expect(m.cabecalho).toEqual({
      municipio: 'Município: São Luís / MA',
      ambienteGerador: 'Ambiente Gerador: 2 - Sistema Nacional da NFS-e',
      tipoAmbiente: 'Tipo de Ambiente: 1 - Produção',
      semValidadeJuridica: false,
    });
    expect(m.identificacao).toEqual({
      chave: CHAVE,
      numeroNfse: '1467',
      competencia: '03/03/2026',
      emissaoNfse: '03/03/2026 12:17:37',
      numeroDps: '5306',
      serieDps: '3',
      emissaoDps: '03/03/2026 12:17:25',
      emitente: 'Prestador',
      situacao: 'NFS-e Gerada',
      finalidade: '-',
    });
    expect(m.urlQrCode).toBe(`https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${CHAVE}`);
  });

  it('prestador vem do emit quando a DPS não traz nome nem endereço', () => {
    expect(m.prestador).toEqual({
      documento: '00.574.753/0001-00',
      inscricaoMunicipal: '6123007',
      telefone: '-',
      nome: 'VOGA LTDA',
      municipioUf: 'São Luís / MA',
      ibgeCep: '2111300 / 65.045-215',
      endereco: 'ANTONIO RAPOSO, 210, CUTIM',
      email: '-',
      simplesNacional: 'Optante - Microempresa ou Empresa de ...',
      regimeApuracaoSN: 'Regime de apuração dos tributos federais e municipal pelo SN',
    });
  });

  it('tomador sem lookup: nome do município em traço, UF do código IBGE', () => {
    expect(m.tomador).toEqual({
      documento: '010.755.953-63',
      inscricaoMunicipal: '-',
      telefone: '-',
      nome: 'Maria Ferreira dos Santos de Jesus',
      municipioUf: '- / MA',
      ibgeCep: '2111201 / 65.117-026',
      endereco: 'Rua Nossa Srª de Fátima, 233, Vila conceição Matinha',
      email: '-',
    });
  });

  it("destinatário e intermediário suprimidos; sem marca d'água nem canhoto", () => {
    expect(m.destinatario).toEqual({
      suprimido: 'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
    });
    expect(m.intermediario).toEqual({
      suprimido: 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
    });
    expect(m.marcaDagua).toBeUndefined();
    expect(m.canhoto).toBeUndefined();
  });
});

describe('fixture máxima nt009 — cabeçalho, identificação e pessoas', () => {
  const m = montarModeloDanfse(MAX, {
    nomeMunicipio: (c) => (c === '2111300' ? 'São Luís' : undefined),
  });

  it('homologação, emitente tomador, finalidade na raiz da DPS', () => {
    expect(m.cabecalho.semValidadeJuridica).toBe(true);
    expect(m.cabecalho.tipoAmbiente).toBe('Tipo de Ambiente: 2 - Homologação');
    expect(m.identificacao.emitente).toBe('Tomador');
    expect(m.identificacao.finalidade).toBe('NFS-e regular');
    expect(m.identificacao.emissaoDps).toBe('01/12/2026 11:30:00');
    expect(m.urlQrCode).toBe(
      'https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=1&chave=21113002200574753000100000000000146726037032711027',
    );
  });

  it('prestador: campos da DPS primeiro, endereço do emit (mesmo CNPJ)', () => {
    expect(m.prestador).toEqual({
      documento: '00.574.753/0001-00',
      inscricaoMunicipal: '6123007',
      telefone: '(98) 3222-1111',
      nome: 'Prestador de Teste',
      municipioUf: 'São Luís / MA',
      ibgeCep: '2111300 / 65.045-215',
      endereco: 'ANTONIO RAPOSO, 210, CUTIM',
      email: 'prestador@example.com',
      simplesNacional: 'Não Optante',
      regimeApuracaoSN: '-',
    });
  });

  it('tomador, destinatário e intermediário completos', () => {
    expect(m.tomador).toEqual({
      documento: '11.222.333/0001-81',
      inscricaoMunicipal: '998877',
      telefone: '(98) 3333-4444',
      nome: 'Tomador de Teste',
      municipioUf: 'São Luís / MA',
      ibgeCep: '2111300 / 65.000-000',
      endereco: 'Rua A, 10, Sala 2, Centro',
      email: 'tomador@example.com',
    });
    expect(m.destinatario).toEqual({
      documento: '987.654.321-00',
      inscricaoMunicipal: '-',
      telefone: '(98) 3999-0000',
      nome: 'Destinatário de Teste',
      municipioUf: 'São Luís / MA',
      ibgeCep: '2111300 / 65.020-000',
      endereco: 'Rua C, 30, Cohama',
      email: 'dest@example.com',
    });
    expect(m.intermediario).toMatchObject({
      documento: '123.456.789-09',
      inscricaoMunicipal: '554433',
      nome: 'Intermediário de Teste',
      endereco: 'Rua B, 20, Renascença',
    });
  });
});

describe('casos dirigidos — pessoas e opções', () => {
  it('indDest = 0 → texto de destinatário igual ao tomador', () => {
    const m = montarModeloDanfse(
      comDps(MAX, { indDest: IndicadorDestinatario.TomadorEhDestinatario, dest: undefined }),
    );
    expect(m.destinatario).toEqual({
      suprimido: 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO',
    });
  });

  it('sem tomador → texto de não identificado', () => {
    expect(montarModeloDanfse(comDps(SAMPLE, { toma: undefined })).tomador).toEqual({
      suprimido: 'TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
    });
  });

  it('não copia dados do emit para parte com outro documento', () => {
    const m = montarModeloDanfse(
      comDps(SAMPLE, { toma: { identificador: { CNPJ: '11222333000181' }, xNome: 'Outra' } }),
    );
    expect(m.tomador).toMatchObject({
      nome: 'Outra',
      endereco: '-',
      municipioUf: '-',
      ibgeCep: '-',
    });
  });

  it('tomador que emitiu a nota (mesmo documento do emit) recebe os dados do emit', () => {
    const m = montarModeloDanfse(
      comDps(SAMPLE, { toma: { identificador: { CNPJ: '00574753000100' } } }),
    );
    expect(m.tomador).toMatchObject({
      nome: 'VOGA LTDA',
      inscricaoMunicipal: '6123007',
      endereco: 'ANTONIO RAPOSO, 210, CUTIM',
      municipioUf: 'São Luís / MA',
    });
  });

  it('endereço no exterior, NIF e cNaoNIF', () => {
    const end = {
      localidade: {
        endExt: { cPais: 'US', cEndPost: '10001', xCidade: 'New York', xEstProvReg: 'NY' },
      },
      xLgr: '5th Ave',
      nro: '1',
      xBairro: 'Midtown',
    };
    const m = montarModeloDanfse(
      comDps(SAMPLE, { toma: { identificador: { NIF: 'US123456789' }, xNome: 'Acme Inc', end } }),
    );
    expect(m.tomador).toMatchObject({
      documento: 'US123456789',
      municipioUf: 'New York / NY',
      ibgeCep: 'US / 10001',
      endereco: '5th Ave, 1, Midtown',
    });
    const semNif = montarModeloDanfse(
      comDps(SAMPLE, {
        toma: { identificador: { cNaoNIF: CodigoNaoNif.Dispensado }, xNome: 'X' },
      }),
    );
    expect(semNif.tomador).toMatchObject({ documento: 'Dispensado do NIF' });
  });

  it('CNPJ alfanumérico mantém as letras', () => {
    const m = montarModeloDanfse(
      comDps(SAMPLE, { toma: { identificador: { CNPJ: '12ABC34501DE35' }, xNome: 'X' } }),
    );
    expect(m.tomador).toMatchObject({ documento: '12.ABC.345/01DE-35' });
  });

  it('nome com mais de 80 caracteres recebe reticências', () => {
    const m = montarModeloDanfse(
      comDps(SAMPLE, { toma: { identificador: { CPF: '12345678909' }, xNome: 'N'.repeat(90) } }),
    );
    expect((m.tomador as BlocoPessoa).nome).toBe(`${'N'.repeat(77)}...`);
  });

  it.each([
    [
      'lança',
      () => {
        throw new Error('boom');
      },
    ],
    ['devolve vazio', () => ''],
    ['devolve null', () => null as unknown as string],
    ['devolve número', () => 42 as unknown as string],
  ])('nomeMunicipio que %s não derruba o modelo', (_nome, nomeMunicipio) => {
    expect(montarModeloDanfse(SAMPLE, { nomeMunicipio }).tomador).toMatchObject({
      municipioUf: '- / MA',
    });
  });

  it('município do cabeçalho some para cTribNac 99.xx', () => {
    const base = SAMPLE.infNFSe.DPS.infDPS.serv;
    const serv = { ...base, cServ: { ...base.cServ, cTribNac: '990301' } };
    expect(montarModeloDanfse(comDps(SAMPLE, { serv })).cabecalho.municipio).toBeUndefined();
  });

  it('situacao e canhoto vêm só das opções', () => {
    expect(montarModeloDanfse(SAMPLE, { situacao: 'cancelada' }).marcaDagua).toBe('CANCELADA');
    expect(montarModeloDanfse(SAMPLE, { situacao: 'substituida' }).marcaDagua).toBe('SUBSTITUÍDA');
    expect(
      montarModeloDanfse(SAMPLE, { situacao: 'CANCELADA' as never }).marcaDagua,
    ).toBeUndefined();
    expect(montarModeloDanfse(SAMPLE, { canhoto: true }).canhoto).toEqual({
      numeroEChave: `1467 / ${CHAVE}`,
    });
  });

  it("subst/chSubstda e cStat não geram marca d'água", () => {
    expect(MAX.infNFSe.DPS.infDPS.subst?.chSubstda).toBeDefined();
    expect(montarModeloDanfse(MAX).marcaDagua).toBeUndefined();
    const judicial = montarModeloDanfse(comInf(SAMPLE, { cStat: SituacaoNfse.DecisaoJudicial }));
    expect(judicial.marcaDagua).toBeUndefined();
    expect(judicial.identificacao.situacao).toBe('NFS-e de Decisão Judicial');
  });

  it('datas inválidas num DTO montado à mão viram traço', () => {
    const m = montarModeloDanfse(comDps(SAMPLE, { dhEmi: new Date(Number.NaN) }));
    expect(m.identificacao.emissaoDps).toBe('-');
  });
});
