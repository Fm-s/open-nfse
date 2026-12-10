import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NFSe } from '../nfse/domain.js';
import {
  CodigoNaoNif,
  CST,
  FinalidadeNFSe,
  IndicadorDestinatario,
  SituacaoNfse,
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
      valorLiquidoMaisIbsCbs: '-',
    });
    expect(m.informacoesComplementares).toEqual({
      texto: '',
      totaisAproximados:
        'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Simples Nacional: 0,00 %',
    });
  });
});

describe('fixture máxima nt009 — serviço, tributos e totais', () => {
  const m = montarModeloDanfse(MAX);

  it('serviço usa a descrição municipal', () => {
    expect(m.servico).toEqual({
      codigos: '25.01.01 / 001',
      nbs: '1.2345.67.89',
      localPrestacao: 'São Luís / MA / BR',
      descricaoTributacao: 'Locação',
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
        deducoesReducoes: 'R$ 230,00',
        descontoIncondicionado: 'R$ 10,00',
      },
      baseCalculo: 'R$ 947,50',
      aliquota: '2,00 %',
      retencao: 'Não Retido',
      issqnApurado: 'R$ 18,95',
    });
  });

  it('IBS/CBS com os campos renomeados da versão 1.02', () => {
    expect(m.ibsCbs).toEqual({
      cstClassTrib: '000 / 000001',
      indicadorOperacao: '100301 / 2111300 / São Luís / MA',
      exclusoesReducoes: 'R$ 228,95',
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
      texto:
        'NFS-e Subst.: 21113002200574753000100000000000146726037032711026 | Insc. Imob.: IMOB-1 | Cod. Evt.: EVT-2026-001',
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

  it('nt009: sem o valor calculado pela Sefin, a dedução do ISSQN vem da DPS', () => {
    if (MAX.layout !== 'nt009') throw new Error('a fixture máxima é nt009');
    const { vCalcAjusteBCISSQN: _calc, ...valores } = MAX.infNFSe.valores;
    const m = montarModeloDanfse(comInf(MAX, { valores }));
    // vAjusteBCISSQN da DPS (30) + ajustes do IBS/CBS (10 + 190).
    expect((m.issqn as BlocoIssqn).beneficio?.deducoesReducoes).toBe('R$ 230,00');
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
    expect(m.issqn).toMatchObject({
      suspensao: 'Exigibilidade Suspensa por Processo A...',
      numeroProcesso: 'PA-2026/15',
      retencao: 'Retido pelo Tomador',
      beneficio: {
        tipo: '-',
        calculo: 'R$ 7,50',
        deducoesReducoes: '-',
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

  it('linha de PIS/COFINS some para competência de 2027 em diante; o bloco fica', () => {
    const m2027 = montarModeloDanfse(
      comDps(SAMPLE, { dCompet: new Date('2027-01-01T00:00:00-03:00') }),
    );
    expect(m2027.federal).toEqual({ irrf: '-', cp: '-', contribSociais: '-' });
    const dez2026 = montarModeloDanfse(
      comDps(SAMPLE, { dCompet: new Date('2026-12-31T00:00:00-03:00') }),
    );
    expect(dez2026.federal.linhaPisCofins).toBeDefined();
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
    expect(m.informacoesComplementares.texto).toBe(
      'Inf. Cont.: linha 1 linha 2 | Doc. Ref.: REF-9 | Cod. Obra: OBRA-1 | Insc. Imob.: IMOB-9 | Doc. Tec.: ART 123 | Núm. Ped.: PED-7 | Item Ped.: 1, 2 | Inf. A. T. Mun.: Uso da prefeitura',
    );
    const longo = montarModeloDanfse(comInf(SAMPLE, { xOutInf: 'x'.repeat(2500) }));
    expect(longo.informacoesComplementares.texto).toHaveLength(2000);
    expect(longo.informacoesComplementares.texto.endsWith('...')).toBe(true);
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
    expect(m.ibsCbs.exclusoesReducoes).toBe('R$ 1,00');
    expect(m.ibsCbs.reducoesAliquota).toBe('-');
    expect(m.ibsCbs.aliquotaIbs).toBe('0,10 % / 0,10 %');
    expect(m.identificacao.finalidade).toBe('NFS-e regular');
    expect(m.destinatario).toEqual({
      suprimido: 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO',
    });
    expect(m.total.totalIbsCbs).toBe('R$ 0,40');
    expect(m.total.valorLiquidoMaisIbsCbs).toBe('R$ 52,00');
    expect(m.informacoesComplementares.texto).toBe('Insc. Imob.: IMOB-4');
    // nt004: deduções/reduções = vCalcDR (ausente) + vCalcReeRepRes.
    expect((m.issqn as BlocoIssqn).beneficio?.deducoesReducoes).toBe('R$ 1,00');
  });
});
