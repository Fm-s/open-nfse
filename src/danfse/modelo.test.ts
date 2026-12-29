import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NFSe } from '../nfse/domain.js';
import {
  CodigoNaoNif,
  CST,
  FinalidadeNFSe,
  IndicadorDestinatario,
  OpcaoSimplesNacional,
  SituacaoNfse,
  TipoCobrancaCondominioNt009,
  TipoEmitenteDps,
  TipoExigSuspensa,
  TipoImunidadeISSQN,
  TipoRetISSQN,
  TipoRetPisCofins,
  TipoTribISSQN,
} from '../nfse/enums.js';
import { parseNfseXml } from '../nfse/parse-xml.js';
import { type BlocoIssqn, type BlocoPessoa, montarModeloDanfse } from './modelo.js';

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
    expect(m.tipo).toBe('padrao');
    expect(m.rotulos).toEqual({
      prestador: 'PRESTADOR / FORNECEDOR',
      tomador: 'TOMADOR / ADQUIRENTE',
      valorServico: 'Valor da Operação / Serviço',
      totalRetencoes: 'Total das Retenções (ISSQN / Federais)',
    });
    expect(m.cabecalho).toEqual({
      titulo: 'DANFSe v2.1',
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
      // Campo do release 4 da NT 009: ainda não existe no XSD.
      regimeApuracaoIbsCbsSN: '-',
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
      regimeApuracaoIbsCbsSN: '-',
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

  it('opções nulas (chamador JS) valem como ausentes', () => {
    expect(montarModeloDanfse(SAMPLE, null as never).identificacao.chave).toBe(CHAVE);
  });

  it('DTO que passou por JSON imprime as mesmas datas', () => {
    const viaJson = JSON.parse(JSON.stringify(SAMPLE)) as NFSe;
    expect(montarModeloDanfse(viaJson).identificacao).toEqual(
      montarModeloDanfse(SAMPLE).identificacao,
    );
    expect(montarModeloDanfse(viaJson).federal.linhaPisCofins).toBeDefined();
  });

  it('nomeMunicipio é consultado para cada endereço nacional lido da DPS, inclusive o do prestador', () => {
    const consultados: string[] = [];
    const prest = {
      ...MAX.infNFSe.DPS.infDPS.prest,
      end: {
        localidade: { endNac: { cMun: '3550308', CEP: '01001000' } },
        xLgr: 'Praça da Sé',
        nro: '1',
        xBairro: 'Sé',
      },
    };
    const m = montarModeloDanfse(comDps(MAX, { prest }), {
      nomeMunicipio: (c) => {
        consultados.push(c);
        return c === '3550308' ? 'São Paulo' : undefined;
      },
    });
    expect(consultados).toEqual(['3550308', '2111300', '2111300', '2111300']);
    expect(m.prestador.municipioUf).toBe('São Paulo / SP');
  });

  it('endereço vindo do emit só usa xLocEmi quando o município é o de emissão', () => {
    // cLocEmi diferente do município do endereço do emitente: xLocEmi não é o nome dele.
    const outro = comDps(SAMPLE, { cLocEmi: '3550308' });
    expect(montarModeloDanfse(outro).prestador.municipioUf).toBe('- / MA');
    expect(
      montarModeloDanfse(outro, { nomeMunicipio: () => 'São Luís' }).prestador.municipioUf,
    ).toBe('São Luís / MA');
    expect(montarModeloDanfse(SAMPLE).prestador.municipioUf).toBe('São Luís / MA');
  });

  it('datas inválidas num DTO montado à mão viram traço', () => {
    const m = montarModeloDanfse(comDps(SAMPLE, { dhEmi: new Date(Number.NaN) }));
    expect(m.identificacao.emissaoDps).toBe('-');
  });

  it('dhProc e dCompet inválidas viram traço; sem competência legível a linha de PIS/COFINS fica', () => {
    const invalida = new Date(Number.NaN);
    expect(montarModeloDanfse(comInf(SAMPLE, { dhProc: invalida })).identificacao.emissaoNfse).toBe(
      '-',
    );
    const semCompetencia = montarModeloDanfse(comDps(SAMPLE, { dCompet: invalida }));
    expect(semCompetencia.identificacao.competencia).toBe('-');
    expect(semCompetencia.federal.linhaPisCofins).toBeDefined();
  });

  it('nota emitida pelo intermediário (tpEmit = 3): é ele quem recebe os dados do emit', () => {
    const end = {
      localidade: { endNac: { cMun: '3550308', CEP: '01001000' } },
      xLgr: 'Praça da Sé',
      nro: '1',
      xBairro: 'Sé',
    };
    const m = montarModeloDanfse(
      comDps(SAMPLE, {
        tpEmit: TipoEmitenteDps.Intermediario,
        // O prestador é outra empresa, com nome e endereço na DPS (E0122/E0129).
        prest: {
          identificador: { CNPJ: '11222333000181' },
          xNome: 'Prestador de Fora',
          end,
          regTrib: SAMPLE.infNFSe.DPS.infDPS.prest.regTrib,
        },
        // O intermediário é o emitente: a DPS traz só o documento dele.
        interm: { identificador: { CNPJ: '00574753000100' } },
      }),
    );
    expect(m.identificacao.emitente).toBe('Intermediário');
    expect(m.intermediario).toMatchObject({
      documento: '00.574.753/0001-00',
      nome: 'VOGA LTDA',
      inscricaoMunicipal: '6123007',
      endereco: 'ANTONIO RAPOSO, 210, CUTIM',
      municipioUf: 'São Luís / MA',
      ibgeCep: '2111300 / 65.045-215',
    });
    expect(m.prestador).toMatchObject({
      documento: '11.222.333/0001-81',
      nome: 'Prestador de Fora',
      endereco: 'Praça da Sé, 1, Sé',
      municipioUf: '- / SP',
      inscricaoMunicipal: '-',
    });
  });

  it('endereço e e-mail acima de 80 caracteres recebem reticências', () => {
    const end = {
      localidade: { endNac: { cMun: '2111300', CEP: '65000000' } },
      xLgr: 'L'.repeat(70),
      nro: '1234',
      xBairro: 'B'.repeat(20),
    };
    const email = `${'e'.repeat(75)}@x.com.br`;
    const m = montarModeloDanfse(
      comDps(SAMPLE, {
        toma: { identificador: { CPF: '12345678909' }, xNome: 'X', end, email },
      }),
    );
    const tomador = m.tomador as BlocoPessoa;
    expect(tomador.endereco).toBe(`${'L'.repeat(70)}, 1234,...`);
    expect(tomador.endereco).toHaveLength(80);
    expect(tomador.email).toBe(`${email.slice(0, 77)}...`);
  });
});

/** Copia a NFS-e trocando campos de `infDPS/valores/trib`. */
function comTrib(base: NFSe, patch: Record<string, unknown>): NFSe {
  const valores = base.infNFSe.DPS.infDPS.valores;
  return comDps(base, { valores: { ...valores, trib: { ...valores.trib, ...patch } } });
}

describe('amostra real nt004 — serviço, tributos e totais', () => {
  const m = montarModeloDanfse(SAMPLE);

  it('serviço', () => {
    expect(m.servico.codigos).toBe('25.01.01 / -');
    expect(m.servico.nbs).toBe('-');
    expect(m.servico.localPrestacao).toBe('São Luís / MA / BR');
    expect(m.servico.descricaoTributacao).toBe(
      'Funerais, inclusive fornecimento de caixão, urna ou esquifes; aluguel de capela; transporte do corpo cadavérico; fornecimento de flores, coroas e outros paramentos; de...',
    );
    expect(m.servico.descricaoServico).toBe(SAMPLE.infNFSe.DPS.infDPS.serv.cServ.xDescServ);
    expect(m.servico.descricaoServico).toContain('\n');
  });

  it('ISSQN: linha do regime especial sempre, linha do benefício suprimida', () => {
    expect(m.issqn).toEqual({
      tipoTributacao: 'Operação tributável',
      localIncidencia: 'São Luís / MA / BR',
      regimeEspecial: 'Nenhum',
      tipoImunidade: '-',
      suspensao: '-',
      numeroProcesso: '-',
      baseCalculo: '-',
      aliquota: '-',
      retencao: 'Não Retido',
      issqnApurado: '-',
    });
  });

  it('federal, IBS/CBS e totais', () => {
    expect(m.federal).toEqual({
      irrf: '-',
      cp: '-',
      contribSociais: '-',
      linhaPisCofins: { pis: '-', cofins: '-', descricao: '-' },
    });
    expect(new Set(Object.values(m.ibsCbs))).toEqual(new Set(['-']));
    expect(m.total).toEqual({
      valorServico: 'R$ 51,60',
      descontoIncondicionado: '-',
      descontoCondicionado: '-',
      totalRetencoes: '-',
      valorLiquido: 'R$ 51,60',
      totalIbsCbs: '-',
      // Sem o grupo IBSCBS na DPS, o campo repete o vLiq (NT 008 v1.03, item 2.4.5).
      valorLiquidoMaisIbsCbs: 'R$ 51,60',
    });
    expect(m.informacoesComplementares).toEqual({
      infCont: '',
      demais: '',
      totaisAproximados:
        'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Alíquota no Simples Nacional: 0,00 %',
    });
  });
});

describe('fixture máxima nt009 — serviço, tributos e totais', () => {
  const m = montarModeloDanfse(MAX);

  it('serviço usa a descrição municipal', () => {
    expect(m.servico).toEqual({
      titulo: 'SERVIÇO PRESTADO',
      rotuloCodigos: 'Código de Tributação Nacional / Municipal',
      codigos: '25.01.01 / 001',
      nbs: '1.2345.67.89',
      rotuloLocal: 'Local da Prestação / Sigla UF / País',
      localPrestacao: 'São Luís / MA / BR',
      descricaoTributacao: 'Locação',
      rotuloDescricao: 'Descrição do Serviço',
      descricaoServico: 'Locação de imóvel',
    });
  });

  it('ISSQN com a linha do benefício municipal', () => {
    expect(m.issqn).toEqual({
      tipoTributacao: 'Operação tributável',
      localIncidencia: 'São Luís / MA / BR',
      regimeEspecial: 'Nenhum',
      tipoImunidade: '-',
      suspensao: '-',
      numeroProcesso: '-',
      beneficio: {
        tipo: 'Redução da BC em %',
        calculo: 'R$ 12,50',
        // NT 008 v1.03.01: vAjusteBCISSQN (30) + vCalcAjusteBCISSQN (30); o ajuste do IBS/CBS não entra.
        totalAjustes: 'R$ 60,00',
        descontoIncondicionado: 'R$ 10,00',
      },
      baseCalculo: 'R$ 917,50',
      aliquota: '2,00 %',
      retencao: 'Não Retido',
      issqnApurado: 'R$ 18,35',
    });
  });

  it('IBS/CBS com os campos renomeados da versão 1.02', () => {
    expect(m.ibsCbs).toEqual({
      cstClassTrib: '000 / 000001',
      indicadorOperacao: '100301 / 2111300 / São Luís / MA',
      // 10 (vDescIncond) + 10 (vCalcAjusteBCIBSCBS) + 18,35 (vISSQN) - 12,50 (vAjusteBCIBSCBSComExt)
      ajustesBaseCalculo: 'R$ 25,85',
      baseCalculo: 'R$ 800,00',
      reducoesAliquota: '0,05 % / 0,06 % / 0,07 %',
      aliquotaIbs: '0,10 % / 0,20 %',
      aliqEfetivaMun: '0,18 %',
      valorMun: 'R$ 1,44',
      aliqEfetivaUf: '0,09 %',
      valorUf: 'R$ 0,72',
      valorTotalIbs: 'R$ 2,16',
      aliquotaCbs: '0,90 %',
      aliqEfetivaCbs: '0,83 %',
      valorTotalCbs: 'R$ 6,64',
    });
  });

  it('totais e informações complementares', () => {
    expect(m.total).toEqual({
      valorServico: 'R$ 1.000,00',
      descontoIncondicionado: 'R$ 10,00',
      descontoCondicionado: 'R$ 5,00',
      totalRetencoes: 'R$ 7,25',
      valorLiquido: 'R$ 973,80',
      totalIbsCbs: 'R$ 8,80',
      valorLiquidoMaisIbsCbs: 'R$ 1.003,50',
    });
    expect(m.informacoesComplementares).toEqual({
      infCont: '',
      demais:
        'NFS-e Subst.: 21113002200574753000100000000000146726037032711026 | Inf. Imóvel - CIB: ABC12345 | Insc. Imob.: IMOB-1 | Cod. Evt.: EVT-2026-001',
      totaisAproximados:
        'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: - ; Estaduais: - ; Municipais: -',
    });
  });
});

describe('casos dirigidos — tributos', () => {
  const NAO_SUJEITA = {
    suprimido: 'TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN',
  };

  it('ISSQN não sujeito: tribISSQN = 4', () => {
    const m = montarModeloDanfse(
      comTrib(SAMPLE, {
        tribMun: { tribISSQN: TipoTribISSQN.NaoIncidencia, tpRetISSQN: TipoRetISSQN.NaoRetido },
      }),
    );
    expect(m.issqn).toEqual(NAO_SUJEITA);
  });

  it('ISSQN não sujeito: nt009 sem valores/trib (e totais aproximados em traço)', () => {
    const { trib: _trib, ...valores } = MAX.infNFSe.DPS.infDPS.valores;
    const m = montarModeloDanfse(comDps(MAX, { valores }));
    expect(m.issqn).toEqual(NAO_SUJEITA);
    expect(m.informacoesComplementares.totaisAproximados).toBe(
      'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: - ; Estaduais: - ; Municipais: -',
    );
    expect(m.federal).toEqual({
      irrf: '-',
      cp: '-',
      contribSociais: '-',
      linhaPisCofins: { pis: '-', cofins: '-', descricao: '-' },
    });
  });

  it('imunidade continua imprimindo o bloco, com a descrição truncada em 40', () => {
    const m = montarModeloDanfse(
      comTrib(SAMPLE, {
        tribMun: {
          tribISSQN: TipoTribISSQN.Imunidade,
          tpImunidade: TipoImunidadeISSQN.LivrosJornais,
          tpRetISSQN: TipoRetISSQN.NaoRetido,
        },
      }),
    );
    expect((m.issqn as BlocoIssqn).tipoTributacao).toBe('Imunidade');
    expect((m.issqn as BlocoIssqn).tipoImunidade).toBe('Livros, jornais, periódicos e o papel...');
  });

  it('local de incidência sem dado na nota não inventa o país', () => {
    const imune = comTrib(SAMPLE, {
      tribMun: {
        tribISSQN: TipoTribISSQN.Imunidade,
        tpImunidade: TipoImunidadeISSQN.TemplosDeCulto,
        tpRetISSQN: TipoRetISSQN.NaoRetido,
      },
    });
    const semLocal = comInf(imune, { xLocIncid: undefined, cLocIncid: undefined });
    expect((montarModeloDanfse(semLocal).issqn as BlocoIssqn).localIncidencia).toBe('-');
    const noExterior = comTrib(SAMPLE, {
      tribMun: {
        tribISSQN: TipoTribISSQN.ExportacaoServico,
        cPaisResult: 'US',
        tpRetISSQN: TipoRetISSQN.NaoRetido,
      },
    });
    expect(
      (
        montarModeloDanfse(comInf(noExterior, { xLocIncid: undefined, cLocIncid: undefined }))
          .issqn as BlocoIssqn
      ).localIncidencia,
    ).toBe('- / - / US');
  });

  it('nt009: sem o valor calculado pela Sefin, o total de ajustes é o informado na DPS', () => {
    if (MAX.layout !== 'nt009') throw new Error('a fixture máxima é nt009');
    const { vCalcAjusteBCISSQN: _calc, ...valores } = MAX.infNFSe.valores;
    const m = montarModeloDanfse(comInf(MAX, { valores }));
    // vAjusteBCISSQN da DPS (30); vCalcAjusteBCIBSCBS (10) e locação de imóveis não entram.
    expect((m.issqn as BlocoIssqn).beneficio?.totalAjustes).toBe('R$ 30,00');
  });

  it('nt009: total de ajustes = vAjusteBCISSQN + vCalcAjusteBCISSQN; o vRedBCBM fica só no Cálculo do BM (NT 008 v1.03.01, p. 20)', () => {
    const m = montarModeloDanfse(
      comTrib(MAX, {
        tribMun: {
          tribISSQN: TipoTribISSQN.OperacaoTributavel,
          tpRetISSQN: TipoRetISSQN.NaoRetido,
          pAliq: 2,
          BM: { nBM: '21113000100001', vRedBCBM: 5 },
        },
      }),
    );
    expect((m.issqn as BlocoIssqn).beneficio?.totalAjustes).toBe('R$ 60,00');
  });

  it('nt009: só o ajuste do IBS/CBS não preenche o total de ajustes do ISSQN', () => {
    if (MAX.layout !== 'nt009') throw new Error('a fixture máxima é nt009');
    const { vCalcAjusteBCISSQN: _calc, ...valores } = MAX.infNFSe.valores;
    const { ajusteIssqn: _dps, ...vAjusteBC } = MAX.infNFSe.DPS.infDPS.valores.vAjusteBC ?? {};
    const semAjusteIssqn = comDps(comInf(MAX, { valores }), {
      valores: { ...MAX.infNFSe.DPS.infDPS.valores, vAjusteBC },
    });
    const m = montarModeloDanfse(semAjusteIssqn);
    expect((m.issqn as BlocoIssqn).beneficio?.totalAjustes).toBe('-');
  });

  it('suspensão da exigibilidade e benefício informado só na DPS', () => {
    const m = montarModeloDanfse(
      comTrib(SAMPLE, {
        tribMun: {
          tribISSQN: TipoTribISSQN.OperacaoTributavel,
          tpRetISSQN: TipoRetISSQN.RetidoPeloTomador,
          exigSusp: { tpSusp: TipoExigSuspensa.ProcessoAdministrativo, nProcesso: 'PA-2026/15' },
          BM: { nBM: '21113000100001', vRedBCBM: 7.5 },
        },
      }),
    );
    // O vRedBCBM sai no "Cálculo do BM" e não se repete no total de ajustes.
    expect(m.issqn).toMatchObject({
      suspensao: 'Exigibilidade Suspensa por Processo A...',
      numeroProcesso: 'PA-2026/15',
      retencao: 'Retido pelo Tomador',
      beneficio: {
        tipo: '-',
        calculo: 'R$ 7,50',
        totalAjustes: '-',
        descontoIncondicionado: '-',
      },
    });
  });

  it('tpRetPisCofins = 1 soma PIS/COFINS às contribuições retidas e zera o débito próprio', () => {
    const tribFed = {
      vRetCSLL: 10,
      piscofins: {
        CST: CST.TributavelAliquotaBasica,
        vPis: 6.5,
        vCofins: 30,
        tpRetPisCofins: TipoRetPisCofins.PisCofinsRetidos,
      },
    };
    expect(montarModeloDanfse(comTrib(SAMPLE, { tribFed })).federal).toEqual({
      irrf: '-',
      cp: '-',
      contribSociais: 'R$ 46,50',
      linhaPisCofins: { pis: 'R$ 0,00', cofins: 'R$ 0,00', descricao: 'PIS/COFINS Retidos' },
    });
  });

  it('demais códigos de retenção imprimem os valores informados', () => {
    const tribFed = {
      vRetIRRF: 1.5,
      vRetCP: 11,
      vRetCSLL: 10,
      piscofins: {
        CST: CST.TributavelAliquotaBasica,
        vPis: 6.5,
        vCofins: 30,
        tpRetPisCofins: TipoRetPisCofins.PisCofinsCsllRetidos,
      },
    };
    expect(montarModeloDanfse(comTrib(SAMPLE, { tribFed })).federal).toEqual({
      irrf: 'R$ 1,50',
      cp: 'R$ 11,00',
      contribSociais: 'R$ 10,00',
      linhaPisCofins: {
        pis: 'R$ 6,50',
        cofins: 'R$ 30,00',
        descricao: 'PIS/COFINS/CSLL Retidos',
      },
    });
  });

  it('linha de PIS/COFINS some para competência a partir de março de 2027; o bloco fica', () => {
    const federal = (dCompet: string) =>
      montarModeloDanfse(comDps(SAMPLE, { dCompet: new Date(dCompet) })).federal;
    // STF, ADI 8053: PIS/COFINS em vigor até 28/02/2027 (a NT 008 ainda diz 2026).
    for (const dia of ['2026-12-31', '2027-01-01', '2027-02-28']) {
      expect(federal(`${dia}T00:00:00-03:00`).linhaPisCofins).toBeDefined();
    }
    for (const dia of ['2027-03-01', '2028-01-01']) {
      expect(federal(`${dia}T00:00:00-03:00`)).toEqual({ irrf: '-', cp: '-', contribSociais: '-' });
    }
  });

  it('totais aproximados em valor e em percentual', () => {
    const emValor = montarModeloDanfse(
      comTrib(SAMPLE, {
        totTrib: { vTotTrib: { vTotTribFed: 5, vTotTribEst: 0, vTotTribMun: 4 } },
      }),
    );
    expect(emValor.informacoesComplementares.totaisAproximados).toBe(
      'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: R$ 5,00 ; Estaduais: R$ 0,00 ; Municipais: R$ 4,00',
    );
    const emPercentual = montarModeloDanfse(
      comTrib(SAMPLE, {
        totTrib: { pTotTrib: { pTotTribFed: 13.45, pTotTribEst: 0, pTotTribMun: 4 } },
      }),
    );
    expect(emPercentual.informacoesComplementares.totaisAproximados).toBe(
      'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: 13,45 % ; Estaduais: 0,00 % ; Municipais: 4,00 %',
    );
  });

  it('informações complementares: ordem, rótulos, quebras de linha e teto de 2000', () => {
    const serv = {
      ...SAMPLE.infNFSe.DPS.infDPS.serv,
      infoCompl: {
        xInfComp: 'linha 1\nlinha 2',
        docRef: 'REF-9',
        idDocTec: 'ART 123',
        xPed: 'PED-7',
        gItemPed: { xItemPed: ['1', '2'] },
      },
      obra: { inscImobFisc: 'IMOB-9', identificacao: { cObra: 'OBRA-1' } },
    };
    const m = montarModeloDanfse(
      comInf(comDps(SAMPLE, { serv }), { xOutInf: 'Uso da prefeitura' }),
    );
    expect(m.informacoesComplementares.infCont).toBe('Inf. Cont.: linha 1 linha 2');
    expect(m.informacoesComplementares.demais).toBe(
      'Doc. Ref.: REF-9 | Inf. Obra - Cód. Obra: OBRA-1 | Insc. Imob.: IMOB-9 | Doc. Tec.: ART 123 | Núm. Ped.: PED-7 | Item Ped.: 1, 2 | Inf. A. T. Mun.: Uso da prefeitura',
    );
  });

  it('informações complementares: a obra sai pelo identificador que a nota traz (nota 9)', () => {
    const demais = (identificacao: Record<string, unknown>) => {
      const serv = { ...SAMPLE.infNFSe.DPS.infDPS.serv, obra: { identificacao } };
      return montarModeloDanfse(comDps(SAMPLE, { serv })).informacoesComplementares.demais;
    };
    const logradouro = { xLgr: 'Rua A', nro: '1', xBairro: 'Centro' };
    expect(demais({ cCIB: 'CIB00001' })).toBe('Inf. Obra - CIB: CIB00001');
    expect(demais({ end: { CEP: '65000000', ...logradouro } })).toBe('Inf. Obra - CEP: 65.000-000');
    expect(
      demais({
        end: {
          endExt: { cEndPost: 'NY10001', xCidade: 'New York', xEstProvReg: 'NY' },
          ...logradouro,
        },
      }),
    ).toBe('Inf. Obra - CEP Ext.: NY10001');
  });

  it('informações complementares: um "Inf. Imóvel" por unidade, antes das inscrições (nota 10)', () => {
    if (MAX.layout !== 'nt009') throw new Error('a fixture máxima é nt009');
    const dps = MAX.infNFSe.DPS.infDPS;
    const IBSCBS = {
      ...dps.IBSCBS,
      imovel: {
        cMun: '2111300',
        gUnidImob: [
          { inscImobFisc: 'I-1', identificacao: { cCIB: 'CIB00001' } },
          { identificacao: { end: { CEP: '65000000', xLgr: 'Rua A', nro: '1' } } },
        ],
      },
    };
    const { subst: _subst, ...semSubst } = dps;
    const serv = { ...dps.serv, atvEvento: undefined };
    const m = montarModeloDanfse(comDps(MAX, { ...semSubst, IBSCBS, serv, subst: undefined }));
    expect(m.informacoesComplementares.demais).toBe(
      'Inf. Imóvel - CIB: CIB00001 | Inf. Imóvel - CEP: 65.000-000 | Insc. Imob.: I-1',
    );
  });

  it('informações complementares: só o Inf. Cont. é encurtado para caber em 2000 (item 2.1.13)', () => {
    const serv = {
      ...SAMPLE.infNFSe.DPS.infDPS.serv,
      infoCompl: { xInfComp: 'c'.repeat(2500), docRef: 'REF-9' },
    };
    const info = montarModeloDanfse(comDps(SAMPLE, { serv })).informacoesComplementares;
    expect(info.demais).toBe('Doc. Ref.: REF-9');
    expect(info.infCont.startsWith('Inf. Cont.: ccc')).toBe(true);
    expect(info.infCont.endsWith('c...')).toBe(true);
    expect(info.infCont.length + ' | '.length + info.demais.length).toBe(2000);
  });

  it('informações complementares: se o resto sozinho passa de 2000, o Inf. Cont. sai e o resto é cortado', () => {
    const serv = {
      ...SAMPLE.infNFSe.DPS.infDPS.serv,
      infoCompl: { xInfComp: 'contribuinte' },
    };
    const info = montarModeloDanfse(
      comInf(comDps(SAMPLE, { serv }), { xOutInf: 'x'.repeat(2500) }),
    ).informacoesComplementares;
    expect(info.infCont).toBe('');
    expect(info.demais).toHaveLength(2000);
    expect(info.demais.endsWith('...')).toBe(true);
  });

  it('serviço prestado no exterior e descrição acima de 1300 caracteres', () => {
    const base = SAMPLE.infNFSe.DPS.infDPS.serv;
    const serv = {
      ...base,
      locPrest: { cPaisPrestacao: 'US' },
      cServ: { ...base.cServ, xDescServ: 'd'.repeat(1400) },
    };
    const m = montarModeloDanfse(comInf(comDps(SAMPLE, { serv }), { xLocPrestacao: 'New York' }));
    expect(m.servico.localPrestacao).toBe('New York / - / US');
    expect(m.servico.descricaoServico).toBe(`${'d'.repeat(1297)}...`);
  });

  it('nt004 com IBS/CBS: CST em trib/gIBSCBS, destinatário e finalidade dentro do grupo', () => {
    const dpsIbsCbs = {
      finNFSe: FinalidadeNFSe.Regular,
      cIndOp: '100301',
      indDest: IndicadorDestinatario.TomadorEhDestinatario,
      imovel: { inscImobFisc: 'IMOB-4', identificacao: { cCIB: 'ABC12345' } },
      valores: { trib: { gIBSCBS: { CST: '000', cClassTrib: '000001' } } },
    };
    const nfseIbsCbs = {
      cLocalidadeIncid: '2111300',
      xLocalidadeIncid: 'São Luís',
      valores: {
        vBC: 51.6,
        vCalcReeRepRes: 1,
        uf: { pIBSUF: 0.1, pAliqEfetUF: 0.1 },
        mun: { pIBSMun: 0.1, pAliqEfetMun: 0.1 },
        fed: { pCBS: 0.9, pAliqEfetCBS: 0.9 },
      },
      totCIBS: {
        vTotNF: 52,
        gIBS: { vIBSTot: 0.1, gIBSUFTot: { vIBSUF: 0.05 }, gIBSMunTot: { vIBSMun: 0.05 } },
        gCBS: { vCBS: 0.3 },
      },
    };
    const m = montarModeloDanfse(
      comInf(comDps(SAMPLE, { IBSCBS: dpsIbsCbs }), { IBSCBS: nfseIbsCbs }),
    );
    expect(m.ibsCbs.cstClassTrib).toBe('000 / 000001');
    expect(m.ibsCbs.indicadorOperacao).toBe('100301 / 2111300 / São Luís / MA');
    expect(m.ibsCbs.ajustesBaseCalculo).toBe('R$ 1,00');
    expect(m.ibsCbs.reducoesAliquota).toBe('-');
    expect(m.ibsCbs.aliquotaIbs).toBe('0,10 % / 0,10 %');
    expect(m.identificacao.finalidade).toBe('NFS-e regular');
    expect(m.destinatario).toEqual({
      suprimido: 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO',
    });
    expect(m.total.totalIbsCbs).toBe('R$ 0,40');
    expect(m.total.valorLiquidoMaisIbsCbs).toBe('R$ 52,00');
    expect(m.informacoesComplementares.demais).toBe(
      'Inf. Imóvel - CIB: ABC12345 | Insc. Imob.: IMOB-4',
    );
    // nt004: total de ajustes = (vCalcDR ou vDR, ausentes) + vCalcReeRepRes,
    // como na fórmula do vBC do XSD 1.01.
    expect((m.issqn as BlocoIssqn).beneficio?.totalAjustes).toBe('R$ 1,00');
  });
});

describe('DANFSe v2.1 — campos do Simples Nacional e ajustes (NT 008 v1.03)', () => {
  it('fixture máxima (não optante): modelo padrão v2.1, sem o bloco do Simples Nacional', () => {
    const m = montarModeloDanfse(MAX);
    expect(m.tipo).toBe('padrao');
    expect(m.cabecalho.titulo).toBe('DANFSe v2.1');
    expect(m.simplesNacional).toBeUndefined();
    expect(m.servico.atividadeSN).toBeUndefined();
  });

  it('optante: bloco do Simples Nacional só com a receita bruta em traço, até o release 4', () => {
    expect(montarModeloDanfse(SAMPLE).simplesNacional).toEqual({ receitaBruta: '-' });
    const prest = {
      ...MAX.infNFSe.DPS.infDPS.prest,
      regTrib: { ...MAX.infNFSe.DPS.infDPS.prest.regTrib, opSimpNac: OpcaoSimplesNacional.Mei },
    };
    expect(montarModeloDanfse(comDps(MAX, { prest })).simplesNacional).toEqual({
      receitaBruta: '-',
    });
  });

  it('ajustes da base de cálculo do IBS/CBS saem sem sinal quando a soma é negativa', () => {
    if (MAX.layout !== 'nt009') throw new Error('a fixture máxima é nt009');
    const valores = {
      ...MAX.infNFSe.DPS.infDPS.valores,
      vAjusteBC: { ...MAX.infNFSe.DPS.infDPS.valores.vAjusteBC, vAjusteBCIBSCBSComExt: -5000 },
    };
    // 10 + 10 + 18,35 - 5000 = -4961,65
    expect(montarModeloDanfse(comDps(MAX, { valores })).ibsCbs.ajustesBaseCalculo).toBe(
      'R$ 4.961,65',
    );
  });

  it('nt009 sem o grupo IBSCBS: ajustes em traço e total repetindo o vLiq', () => {
    const { IBSCBS: _dps, ...infDPS } = MAX.infNFSe.DPS.infDPS;
    const { IBSCBS: _nfse, ...infNFSe } = MAX.infNFSe;
    const m = montarModeloDanfse({
      ...MAX,
      infNFSe: { ...infNFSe, DPS: { ...MAX.infNFSe.DPS, infDPS } },
    } as NFSe);
    expect(m.ibsCbs.ajustesBaseCalculo).toBe('-');
    expect(m.total.valorLiquidoMaisIbsCbs).toBe('R$ 973,80');
  });
});

describe('DANFSe Especial v1.0 — novos fatos geradores 99.02 a 99.05 (NT 008 v1.03, seção 3)', () => {
  /** Copia a NFS-e trocando o código de tributação nacional. */
  function comCodigo(base: NFSe, cTribNac: string): NFSe {
    const serv = base.infNFSe.DPS.infDPS.serv;
    return comDps(base, { serv: { ...serv, cServ: { ...serv.cServ, cTribNac } } });
  }
  /** Fixture máxima como nota 99.xx, trocando campos do grupo IBSCBS da DPS. */
  function especial(cTribNac: string, ibsCbs: Record<string, unknown> = {}): NFSe {
    const base = comCodigo(MAX, cTribNac);
    return comDps(base, { IBSCBS: { ...base.infNFSe.DPS.infDPS.IBSCBS, ...ibsCbs } });
  }
  const UNIDADE_MAX = { inscImobFisc: 'IMOB-1', identificacao: { cCIB: 'ABC12345' } };

  it('o modelo é escolhido pelo código de tributação nacional', () => {
    for (const codigo of ['990201', '990301', '990401', '990501']) {
      expect(montarModeloDanfse(comCodigo(MAX, codigo)).tipo).toBe('especial');
    }
    for (const codigo of ['990101', '250101', '990601']) {
      expect(montarModeloDanfse(comCodigo(MAX, codigo)).tipo).toBe('padrao');
    }
  });

  it('modelo padrão não leva os blocos do especial', () => {
    const m = montarModeloDanfse(MAX);
    expect(m.imoveis).toBeUndefined();
    expect(m.bensMoveis).toBeUndefined();
    expect(m.condominios).toBeUndefined();
  });

  it('cabeçalho, rótulos e pessoas do modelo especial', () => {
    const m = montarModeloDanfse(especial('990301'));
    expect(m.cabecalho).toEqual({
      titulo: 'DANFSe Especial v1.0',
      naoSujeitaIssqn: 'Operação Não Sujeita ao ISSQN',
      tipoAmbiente: 'Tipo de Ambiente: 2 - Homologação',
      semValidadeJuridica: true,
    });
    expect(m.rotulos).toEqual({
      prestador: 'FORNECEDOR',
      tomador: 'ADQUIRENTE',
      valorServico: 'Valor da Oper. / Fornecimento',
      totalRetencoes: 'Total das Retenções Federais',
    });
    expect(m.issqn).toBeUndefined();
    for (const bloco of [m.prestador, m.tomador, m.intermediario]) {
      expect('suprimido' in bloco).toBe(false);
      expect('inscricaoMunicipal' in bloco).toBe(false);
    }
  });

  it('operação / fornecimento: só o código nacional, com as descrições nacional e da NBS', () => {
    expect(montarModeloDanfse(especial('990301')).servico).toEqual({
      titulo: 'OPERAÇÃO / FORNECIMENTO',
      rotuloCodigos: 'Código de Tributação Nacional',
      codigos: '99.03.01',
      nbs: '1.2345.67.89',
      rotuloLocal: 'Local da Operação / Sigla UF / País',
      localPrestacao: 'São Luís / MA / BR',
      descricaoTributacao: 'Locação de imóvel (fixture sintética máxima)',
      descricaoNbs: 'Locação de bens imóveis',
      rotuloDescricao: 'Descrição da Operação',
      descricaoServico: 'Locação de imóvel',
    });
  });

  it('imóveis objeto da operação: município, locação e unidades', () => {
    expect(montarModeloDanfse(especial('990301')).imoveis).toEqual({
      municipio: '2111300 / - / MA',
      vencimentoOriginal: '10/12/2026',
      locacao: {
        copropriedade: '50,00 %',
        valorOperacao: 'R$ 1.000,00',
        descontoIncondicionado: 'R$ 10,00',
        descontoCondicionado: 'R$ 5,00',
      },
      unidades: { registros: [['ABC12345', 'IMOB-1']], haMais: false },
    });
    const comNome = montarModeloDanfse(especial('990301'), {
      nomeMunicipio: (c) => (c === '2111300' ? 'São Luís' : undefined),
    });
    expect(comNome.imoveis?.municipio).toBe('2111300 / São Luís / MA');
  });

  it('imóveis: unidade por endereço, sem inscrição, sem locação e acima de 5 registros (nota 5)', () => {
    const porEndereco = {
      identificacao: {
        end: { CEP: '65000000', xLgr: 'Rua X', nro: '10', xCpl: 'Sala 2', xBairro: 'Centro' },
      },
    };
    const m = montarModeloDanfse(
      especial('990501', {
        imovel: { cMun: '2111300', gUnidImob: [porEndereco, ...Array(6).fill(UNIDADE_MAX)] },
      }),
    );
    expect(m.imoveis?.locacao).toBeUndefined();
    expect(m.imoveis?.vencimentoOriginal).toBe('-');
    expect(m.imoveis?.unidades?.registros).toHaveLength(5);
    expect(m.imoveis?.unidades?.registros[0]).toEqual([
      'Rua X, 10, Sala 2, Centro, CEP 65.000-000',
      '-',
    ]);
    expect(m.imoveis?.unidades?.haMais).toBe(true);

    const semUnidades = montarModeloDanfse(especial('990501', { imovel: { cMun: '2111300' } }));
    expect(semUnidades.imoveis?.unidades).toBeUndefined();
    const { imovel: _imovel, ...semImovel } = especial('990401').infNFSe.DPS.infDPS.IBSCBS ?? {};
    expect(
      montarModeloDanfse(comDps(comCodigo(MAX, '990401'), { IBSCBS: semImovel })).imoveis,
    ).toBeUndefined();
  });

  it('bens móveis: NCM mascarado, descrição e quantidade; acima de 10 registros (nota 6)', () => {
    expect(montarModeloDanfse(especial('990401')).bensMoveis).toEqual({
      itens: { registros: [['9403.60.00', 'Móveis de madeira', '3']], haMais: false },
    });
    const item = { cNCMBemMovel: '94036000', xNCMBemMovel: 'x'.repeat(90), qtdNCMBemMovel: '1' };
    const muitos = montarModeloDanfse(especial('990401', { bensMoveis: Array(12).fill(item) }));
    expect(muitos.bensMoveis?.itens.registros).toHaveLength(10);
    expect(muitos.bensMoveis?.itens.haMais).toBe(true);
    expect(muitos.bensMoveis?.itens.registros[0]?.[1]).toBe(`${'x'.repeat(77)}...`);
  });

  it('operações de condomínios: cobranças e descontos com a descrição do tipo', () => {
    expect(montarModeloDanfse(especial('990501')).condominios).toEqual({
      vencimentoOriginal: '15/12/2026',
      cobrancas: {
        registros: [
          ['Condomínio Ordinário', '-', 'R$ 700,00'],
          ['Outra Cobrança', 'Taxa de mudança', 'R$ 300,00'],
        ],
        haMais: false,
      },
      descontos: {
        registros: [['Desconto Incondicionado', 'Pontualidade', 'R$ 10,00']],
        haMais: false,
      },
    });
    const cobranca = { tpCobranca: TipoCobrancaCondominioNt009.FundoReserva, vCobranca: 1 };
    const m = montarModeloDanfse(
      especial('990501', {
        condominios: {
          dVencOrig: new Date('2026-12-15T03:00:00Z'),
          gCobranca: Array(20).fill(cobranca),
        },
      }),
    );
    expect(m.condominios?.cobrancas.registros).toHaveLength(5);
    expect(m.condominios?.cobrancas.haMais).toBe(true);
    expect(m.condominios?.descontos).toBeUndefined();
  });

  it('ajustes da BC do IBS/CBS: sem o vISSQN e com o ajuste da locação de imóveis', () => {
    // 10 (vDescIncond) + 10 (vCalcAjusteBCIBSCBS) + 190 (vCalcAjusteBCLocImoveis) - 12,50 (ComExt)
    expect(montarModeloDanfse(especial('990301')).ibsCbs.ajustesBaseCalculo).toBe('R$ 197,50');
  });

  it('informações complementares: só as partes do contribuinte (item 3.4.1)', () => {
    const base = especial('990301');
    const serv = {
      ...base.infNFSe.DPS.infDPS.serv,
      infoCompl: { xInfComp: 'obs', docRef: 'REF-9', idDocTec: 'ART 1', xPed: 'P-1' },
      obra: { inscImobFisc: 'IMOB-9', identificacao: { cObra: 'OBRA-1' } },
    };
    const info = montarModeloDanfse(
      comInf(comDps(base, { serv }), { xOutInf: 'Uso da prefeitura' }),
    ).informacoesComplementares;
    expect(info.infCont).toBe('Inf. Cont.: obs');
    expect(info.demais).toBe(
      'NFS-e Subst.: 21113002200574753000100000000000146726037032711026 | Doc. Ref.: REF-9 | Doc. Tec.: ART 1 | Núm. Ped.: P-1',
    );
  });

  it('nota nt004 com código 99.03: especial reduzido ao que o XSD dela tem', () => {
    const IBSCBS = {
      finNFSe: FinalidadeNFSe.Regular,
      cIndOp: '100301',
      indDest: IndicadorDestinatario.TomadorEhDestinatario,
      imovel: { inscImobFisc: 'I-1', identificacao: { cCIB: 'C1' } },
      valores: { trib: { gIBSCBS: { CST: '000', cClassTrib: '000001' } } },
    };
    const m = montarModeloDanfse(comDps(comCodigo(SAMPLE, '990301'), { IBSCBS }));
    expect(m.tipo).toBe('especial');
    expect(m.imoveis).toEqual({
      municipio: '-',
      vencimentoOriginal: '-',
      unidades: { registros: [['C1', 'I-1']], haMais: false },
    });
    expect(m.bensMoveis).toBeUndefined();
    expect(m.condominios).toBeUndefined();
  });
});
