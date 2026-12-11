import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TipoAmbiente } from '../ambiente.js';
import { dpsNt009Completa } from '../nfse/__fixtures__/dps-nt009.js';
import type { NFSe, NfseNt009 } from '../nfse/domain.js';
import {
  OpcaoSimplesNacional,
  TipoCobrancaCondominioNt009,
  TipoDescontoCondominioNt009,
} from '../nfse/enums.js';
import { parseNfseXml } from '../nfse/parse-xml.js';
import { synthNfse } from '../testing/synth.js';
import { LOGO_NFSE_PNG_BASE64 } from './_logo-nfse.generated.js';
import { CANHOTO, CORPO, cm } from './geometria.js';
import { gerarDanfse, InvalidDanfseFontError, renderizarDanfse } from './gerar.js';

const CHAVE = '21113002200574753000100000000000146726037032711025';
const SAMPLE = parseNfseXml(
  readFileSync(join(__dirname, '..', '..', 'specs', 'samples', `${CHAVE}.xml`), 'utf-8'),
);
const MAX = parseNfseXml(
  readFileSync(join(__dirname, '..', 'nfse', '__fixtures__', 'nfse-nt009-max.xml'), 'utf-8'),
);
const FONTE = readFileSync(
  join(__dirname, '__fixtures__', 'fonte-teste', 'LiberationSans-Regular.ttf'),
);

const paginas = (pdf: Buffer) =>
  (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;

/** Copia a NFS-e trocando a descrição do serviço e campos de `infNFSe`/`infDPS`. */
function comTextos(
  base: NFSe,
  textos: { xDescServ?: string; xOutInf?: string; toma?: Record<string, unknown> },
): NFSe {
  const dps = base.infNFSe.DPS.infDPS;
  const serv = {
    ...dps.serv,
    cServ: { ...dps.serv.cServ, xDescServ: textos.xDescServ ?? dps.serv.cServ.xDescServ },
  };
  const infDPS = {
    ...dps,
    serv,
    ...(textos.toma ? { toma: { ...dps.toma, ...textos.toma } } : {}),
  };
  return {
    ...base,
    infNFSe: {
      ...base.infNFSe,
      ...(textos.xOutInf === undefined ? {} : { xOutInf: textos.xOutInf }),
      DPS: { ...base.infNFSe.DPS, infDPS },
    },
  } as NFSe;
}

describe('gerarDanfse — modelo padrão "DANFSe v2.1" (NT 008 v1.03, Anexo I)', () => {
  const SUPRIMIDOS_DA_AMOSTRA = [
    'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
    'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
  ];

  it('amostra real (optante): blocos na ordem do Anexo I, com o Simples Nacional', async () => {
    const { pdf, relatorio, modelo } = await renderizarDanfse(SAMPLE);
    expect(modelo.cabecalho.titulo).toBe('DANFSe v2.1');
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.blocos).toEqual([
      'PRESTADOR / FORNECEDOR',
      'TOMADOR / ADQUIRENTE',
      ...SUPRIMIDOS_DA_AMOSTRA,
      'SERVIÇO PRESTADO',
      'TRIBUTAÇÃO MUNICIPAL (ISSQN)',
      'TRIBUTAÇÃO FEDERAL (EXCETO CBS)',
      'TRIBUTAÇÃO IBS / CBS',
      'SIMPLES NACIONAL',
      'VALOR TOTAL DA NFS-E',
      'INFORMAÇÕES COMPLEMENTARES',
    ]);
  });

  it('fixture máxima (não optante): sem o bloco do Simples Nacional', async () => {
    const { relatorio } = await renderizarDanfse(MAX);
    expect(relatorio.blocos).toEqual([
      'PRESTADOR / FORNECEDOR',
      'TOMADOR / ADQUIRENTE',
      'DESTINATÁRIO DA OPERAÇÃO',
      'INTERMEDIÁRIO DA OPERAÇÃO',
      'SERVIÇO PRESTADO',
      'TRIBUTAÇÃO MUNICIPAL (ISSQN)',
      'TRIBUTAÇÃO FEDERAL (EXCETO CBS)',
      'TRIBUTAÇÃO IBS / CBS',
      'VALOR TOTAL DA NFS-E',
      'INFORMAÇÕES COMPLEMENTARES',
    ]);
  });

  it('PDF válido de uma página para a amostra real e para a fixture máxima', async () => {
    for (const nfse of [SAMPLE, MAX]) {
      const pdf = await gerarDanfse(nfse);
      expect(pdf).toBeInstanceOf(Buffer);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.subarray(-6).toString().trim()).toMatch(/%%EOF/);
      expect(paginas(pdf)).toBe(1);
    }
  });

  it('o título do PDF leva a chave de acesso', async () => {
    const pdf = (await gerarDanfse(SAMPLE)).toString('latin1');
    expect(pdf).toContain(`(DANFSe ${CHAVE})`);
  });

  it("nota máxima em caixa alta, com canhoto e marca d'água, continua em uma página", async () => {
    const notaMaxima = comTextos(MAX, {
      xDescServ: 'A PALAVRA '.repeat(130).trim(),
      xOutInf: 'B TEXTO '.repeat(250).trim(),
    });
    const { pdf, relatorio } = await renderizarDanfse(notaMaxima, {
      canhoto: true,
      situacao: 'cancelada',
    });
    expect(paginas(pdf)).toBe(1);
    // NT 008 v1.03, item 2.1.13: fora o "Inf. Cont.", as informações complementares
    // saem por completo — aqui o `xOutInf` de 2000 caracteres. Quem cede é a descrição.
    expect(relatorio.informacoesComplementaresReduzidas).toBe(false);
    expect(relatorio.descricaoServicoReduzida).toBe(true);
    expect(relatorio.listasReduzidas).toEqual([]);
    // Nada do corpo invade o canhoto.
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CANHOTO.y));
  });

  it('sem canhoto, a nota máxima vai até o fim do corpo e não passa dele', async () => {
    const notaMaxima = comTextos(MAX, {
      xDescServ: 'A PALAVRA '.repeat(130).trim(),
      xOutInf: 'B TEXTO '.repeat(250).trim(),
    });
    const { relatorio } = await renderizarDanfse(notaMaxima);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CORPO.fim));
    expect(relatorio.fimDoConteudoPt).toBeGreaterThan(cm(CANHOTO.y));
  });

  it('município longo no cabeçalho quebra em duas linhas e mantém a UF', async () => {
    for (const xLocEmi of ['São Bernardo do Campo', 'Vila Bela da Santíssima Trindade']) {
      const nota = { ...SAMPLE, infNFSe: { ...SAMPLE.infNFSe, xLocEmi } } as NFSe;
      const { relatorio, modelo } = await renderizarDanfse(nota);
      expect(modelo.cabecalho.municipio).toBe(`Município: ${xLocEmi} / MA`);
      expect(relatorio.encurtados).not.toContain(modelo.cabecalho.municipio);
    }
  });

  it('o relatório lista os textos de uma linha que perderam caracteres', async () => {
    const email = `${'e'.repeat(70)}@x.com.br`;
    const { relatorio } = await renderizarDanfse(comTextos(SAMPLE, { toma: { email } }));
    expect(relatorio.encurtados).toEqual([email]);
    const nome = 'W'.repeat(80);
    const longo = await renderizarDanfse(comTextos(SAMPLE, { toma: { xNome: nome } }));
    expect(longo.relatorio.encurtados).toEqual([nome]);
  });

  it('opções nulas (chamador JS) valem como ausentes', async () => {
    expect(paginas(await gerarDanfse(SAMPLE, null as never))).toBe(1);
  });

  it('nota comum não tem texto reduzido', async () => {
    const { relatorio } = await renderizarDanfse(SAMPLE);
    expect(relatorio).toMatchObject({
      descricaoServicoReduzida: false,
      informacoesComplementaresReduzidas: false,
      enderecosSuprimidos: [],
      listasReduzidas: [],
      encurtados: [],
    });
  });

  it('quando falta altura, o "Inf. Cont." perde linhas antes da descrição e das demais partes', async () => {
    const dps = MAX.infNFSe.DPS.infDPS;
    const serv = {
      ...dps.serv,
      cServ: { ...dps.serv.cServ, xDescServ: 'uma palavra '.repeat(100).trim() },
      infoCompl: { xInfComp: 'observação do contribuinte '.repeat(70).trim(), docRef: 'REF-9' },
    };
    const nota = {
      ...MAX,
      infNFSe: { ...MAX.infNFSe, DPS: { ...MAX.infNFSe.DPS, infDPS: { ...dps, serv } } },
    } as NFSe;
    const { pdf, relatorio, modelo } = await renderizarDanfse(nota, { canhoto: true });
    expect(modelo.informacoesComplementares.demais).toContain('Doc. Ref.: REF-9');
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.informacoesComplementaresReduzidas).toBe(true);
    expect(relatorio.descricaoServicoReduzida).toBe(false);
    expect(relatorio.enderecosSuprimidos).toEqual([]);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CANHOTO.y));
  });

  it('"Inf. Cont." que cabe inteiro não é reduzido', async () => {
    const dps = SAMPLE.infNFSe.DPS.infDPS;
    const serv = { ...dps.serv, infoCompl: { xInfComp: 'observação curta', docRef: 'REF-9' } };
    const nota = {
      ...SAMPLE,
      infNFSe: { ...SAMPLE.infNFSe, DPS: { ...SAMPLE.infNFSe.DPS, infDPS: { ...dps, serv } } },
    } as NFSe;
    const { relatorio } = await renderizarDanfse(nota);
    expect(relatorio.informacoesComplementaresReduzidas).toBe(false);
  });

  it('descrição com 200 linhas curtas é reduzida, sem segunda página', async () => {
    const xDescServ = Array.from({ length: 200 }, (_, i) => `l${i}`).join('\n');
    const { pdf, relatorio } = await renderizarDanfse(comTextos(SAMPLE, { xDescServ }));
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.descricaoServicoReduzida).toBe(true);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CORPO.fim));
  });

  it('texto sem ponto de quebra fica na caixa e em uma página', async () => {
    const nota = comTextos(SAMPLE, {
      xDescServ: 'A'.repeat(1300),
      toma: { email: `${'e'.repeat(70)}@x.com.br` },
    });
    const { pdf, relatorio } = await renderizarDanfse(nota);
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CORPO.fim));
  });

  it('caracteres fora do WinAnsi não derrubam a fonte embutida', async () => {
    const nota = comTextos(SAMPLE, {
      xDescServ: 'Serviço → entrega 😀\tok',
      toma: { xNome: 'José \u0000 ✓' },
    });
    expect(paginas(await gerarDanfse(nota))).toBe(1);
  });

  it('fontes informadas são embutidas no PDF', async () => {
    const pdf = await gerarDanfse(SAMPLE, {
      fontes: { titulo: FONTE, tituloNegrito: FONTE, conteudo: FONTE },
    });
    expect(paginas(pdf)).toBe(1);
    expect(pdf.toString('latin1')).toContain('LiberationSans');
    expect((await gerarDanfse(SAMPLE)).toString('latin1')).not.toContain('LiberationSans');
  });

  it('fonte inválida lança InvalidDanfseFontError com a face', async () => {
    const erro = await gerarDanfse(SAMPLE, {
      fontes: { conteudo: new Uint8Array([1, 2, 3]) },
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(InvalidDanfseFontError);
    expect((erro as InvalidDanfseFontError).face).toBe('conteudo');
  });

  it("situacao desconhecida não desenha marca d'água nem lança", async () => {
    const normal = await gerarDanfse(SAMPLE);
    const estranha = await gerarDanfse(SAMPLE, { situacao: 'CANCELADA' as never });
    const cancelada = await gerarDanfse(SAMPLE, { situacao: 'cancelada' });
    expect(estranha.length).toBe(normal.length);
    expect(cancelada.length).toBeGreaterThan(normal.length);
  });

  it('o QR Code codifica o endereço da Consulta Pública (NT 008, item 2.4.3)', async () => {
    const { modelo } = await renderizarDanfse(SAMPLE);
    expect(modelo.urlQrCode).toBe(`https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${CHAVE}`);
  });

  it('o logo gerado cabe no orçamento do pacote', () => {
    expect(LOGO_NFSE_PNG_BASE64.length).toBeLessThan(40_000);
  });
});

describe('gerarDanfse — notas nt009 com grupos opcionais ausentes', () => {
  it('IBSCBS mínimo: sem xLocalidadeIncid, gIBS e gCBS', async () => {
    const sintetica = synthNfse(dpsNt009Completa(), CHAVE, TipoAmbiente.Homologacao);
    if (sintetica.layout !== 'nt009') throw new Error('synthNfse deveria devolver nt009');
    const nfse: NfseNt009 = {
      ...sintetica,
      infNFSe: { ...sintetica.infNFSe, IBSCBS: { totCIBS: { vTotNF: 1000 } } },
    };
    expect(paginas(await gerarDanfse(nfse))).toBe(1);
  });

  it('sem infDPS/valores/trib (opcional no XSD da versão 1.02)', async () => {
    const dps = dpsNt009Completa();
    const { trib: _drop, ...valores } = dps.infDPS.valores;
    const nfse = synthNfse(
      { ...dps, infDPS: { ...dps.infDPS, valores } },
      CHAVE,
      TipoAmbiente.Homologacao,
    );
    expect(paginas(await gerarDanfse(nfse))).toBe(1);
  });

  it('tomador sem xNome', async () => {
    const dps = dpsNt009Completa();
    const semNome = {
      ...dps,
      infDPS: { ...dps.infDPS, toma: { identificador: { CPF: '12345678909' } } },
    };
    expect(paginas(await gerarDanfse(synthNfse(semNome, CHAVE, TipoAmbiente.Homologacao)))).toBe(1);
  });
});

describe('gerarDanfse — "DANFSe Especial v1.0" (NT 008 v1.03, Anexo II)', () => {
  /** Fixture máxima como nota 99.xx, trocando campos do grupo IBSCBS e do prestador na DPS. */
  function especial(
    cTribNac: string,
    patch: { ibsCbs?: Record<string, unknown>; regTrib?: Record<string, unknown> } = {},
  ): NFSe {
    const dps = MAX.infNFSe.DPS.infDPS;
    const infDPS = {
      ...dps,
      serv: { ...dps.serv, cServ: { ...dps.serv.cServ, cTribNac } },
      prest: { ...dps.prest, regTrib: { ...dps.prest.regTrib, ...patch.regTrib } },
      IBSCBS: { ...dps.IBSCBS, ...patch.ibsCbs },
    };
    return { ...MAX, infNFSe: { ...MAX.infNFSe, DPS: { ...MAX.infNFSe.DPS, infDPS } } } as NFSe;
  }
  const PESSOAS = [
    'FORNECEDOR',
    'ADQUIRENTE',
    'DESTINATÁRIO DA OPERAÇÃO',
    'INTERMEDIÁRIO DA OPERAÇÃO',
  ];

  it('blocos na ordem do Anexo II, sem o do ISSQN', async () => {
    const { pdf, relatorio, modelo } = await renderizarDanfse(especial('990301'));
    expect(modelo.cabecalho.titulo).toBe('DANFSe Especial v1.0');
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.blocos).toEqual([
      ...PESSOAS,
      'OPERAÇÃO / FORNECIMENTO',
      'IMÓVEIS OBJETO DA OPERAÇÃO',
      'BENS MÓVEIS OBJETO DA OPERAÇÃO',
      'OPERAÇÕES DE CONDOMÍNIOS',
      'TRIBUTAÇÃO FEDERAL (EXCETO CBS)',
      'TRIBUTAÇÃO IBS / CBS',
      'VALOR TOTAL DA NFS-E',
      'INFORMAÇÕES COMPLEMENTARES',
    ]);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CORPO.fim));
  });

  it('só os blocos que a nota traz; optante ganha o do Simples Nacional', async () => {
    const dps = MAX.infNFSe.DPS.infDPS;
    if (dps.IBSCBS === undefined || !('bensMoveis' in dps.IBSCBS)) {
      throw new Error('a fixture máxima é nt009 com IBSCBS');
    }
    const { imovel: _imovel, condominios: _condominios, ...soBens } = dps.IBSCBS;
    const nota = especial('990401', { regTrib: { opSimpNac: OpcaoSimplesNacional.MeEpp } });
    const semImovel = {
      ...nota,
      infNFSe: {
        ...nota.infNFSe,
        DPS: {
          ...nota.infNFSe.DPS,
          infDPS: { ...nota.infNFSe.DPS.infDPS, IBSCBS: soBens },
        },
      },
    } as NFSe;
    const { pdf, relatorio } = await renderizarDanfse(semImovel, { canhoto: true });
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.blocos).toEqual([
      ...PESSOAS,
      'OPERAÇÃO / FORNECIMENTO',
      'BENS MÓVEIS OBJETO DA OPERAÇÃO',
      'TRIBUTAÇÃO FEDERAL (EXCETO CBS)',
      'TRIBUTAÇÃO IBS / CBS',
      'SIMPLES NACIONAL',
      'VALOR TOTAL DA NFS-E',
      'INFORMAÇÕES COMPLEMENTARES',
    ]);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CANHOTO.y));
  });

  it('pior nota 99.05 (optante, quatro pessoas, listas cheias, canhoto) cabe em uma página', async () => {
    const porEndereco = {
      inscImobFisc: '12345678901234567890',
      identificacao: {
        end: { CEP: '65000000', xLgr: 'Avenida Erasmo Braga', nro: '11', xBairro: 'Centro' },
      },
    };
    const cobranca = {
      tpCobranca: TipoCobrancaCondominioNt009.Outra,
      xTpCobranca: 'Exemplo de outra cobrança',
      vCobranca: 1000,
    };
    const desconto = {
      tpDesconto: TipoDescontoCondominioNt009.Condicionado,
      xTpDesconto: 'Exemplo de desconto',
      vDesconto: 100,
    };
    const nota = especial('990501', {
      regTrib: { opSimpNac: OpcaoSimplesNacional.MeEpp },
      ibsCbs: {
        imovel: { cMun: '2111300', gUnidImob: Array(7).fill(porEndereco) },
        bensMoveis: undefined,
        condominios: {
          dVencOrig: new Date('2026-12-15T03:00:00Z'),
          gCobranca: Array(20).fill(cobranca),
          gDesconto: Array(10).fill(desconto),
        },
      },
    });
    const { pdf, relatorio } = await renderizarDanfse(nota, {
      canhoto: true,
      situacao: 'cancelada',
    });
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.blocos).toContain('SIMPLES NACIONAL');
    expect(relatorio.blocos).toContain('OPERAÇÕES DE CONDOMÍNIOS');
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CANHOTO.y));
    // Ordem do ajuste: as linhas de Endereço/E-mail (nota 1) saem antes de qualquer
    // lista ser cortada abaixo do limite da NT.
    if (relatorio.listasReduzidas.length > 0) {
      expect(relatorio.enderecosSuprimidos).toEqual([
        'intermediario',
        'destinatario',
        'tomador',
        'prestador',
      ]);
    }
  });

  it('no último recurso, a descrição fica em uma linha e o que sobra é das informações complementares', async () => {
    const dps = MAX.infNFSe.DPS.infDPS;
    const unidade = { inscImobFisc: 'IMOB-1', identificacao: { cCIB: 'ABC12345' } };
    const item = {
      cNCMBemMovel: '84713000',
      xNCMBemMovel: 'Descrição do bem',
      qtdNCMBemMovel: '5',
    };
    const cobranca = { tpCobranca: TipoCobrancaCondominioNt009.FundoReserva, vCobranca: 1 };
    const desconto = {
      tpDesconto: TipoDescontoCondominioNt009.Condicionado,
      xTpDesconto: 'Exemplo de desconto',
      vDesconto: 1,
    };
    const base = especial('990501', {
      regTrib: { opSimpNac: OpcaoSimplesNacional.MeEpp },
      ibsCbs: {
        imovel: { cMun: '2111300', gUnidImob: Array(7).fill(unidade) },
        bensMoveis: Array(12).fill(item),
        condominios: {
          dVencOrig: new Date('2026-12-15T03:00:00Z'),
          gCobranca: Array(20).fill(cobranca),
          gDesconto: Array(10).fill(desconto),
        },
      },
    });
    // Partes que não se abreviam somando 2000 caracteres largos (não cabem nem com todas
    // as reduções), e uma descrição de 9 linhas.
    const serv = {
      ...base.infNFSe.DPS.infDPS.serv,
      cServ: {
        ...base.infNFSe.DPS.infDPS.serv.cServ,
        xDescServ: Array(9).fill('linha da descrição').join('\n'),
      },
      infoCompl: { gItemPed: { xItemPed: Array(99).fill('W'.repeat(19)) } },
    };
    const nota = {
      ...base,
      infNFSe: {
        ...base.infNFSe,
        DPS: { ...base.infNFSe.DPS, infDPS: { ...base.infNFSe.DPS.infDPS, serv } },
      },
    } as NFSe;
    expect(dps.subst).toBeDefined();
    const { pdf, relatorio, modelo } = await renderizarDanfse(nota, { canhoto: true });
    expect(modelo.informacoesComplementares.demais).toHaveLength(2000);
    expect(paginas(pdf)).toBe(1);
    // Todos os recursos anteriores já foram usados...
    expect(relatorio.enderecosSuprimidos).toHaveLength(4);
    expect(relatorio.listasReduzidas).toEqual(['descontos', 'cobrancas', 'bensMoveis', 'imoveis']);
    expect(relatorio.informacoesComplementaresReduzidas).toBe(true);
    // ...então a descrição não pode voltar a crescer às custas das partes do complemento.
    expect(relatorio.descricaoServicoReduzida).toBe(true);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CANHOTO.y));
  });

  it('nota 99.04 com mais de 10 bens móveis cabe em uma página, sem reduzir nada', async () => {
    const item = {
      cNCMBemMovel: '84713000',
      xNCMBemMovel: 'Descrição do bem',
      qtdNCMBemMovel: '5',
    };
    const { pdf, relatorio } = await renderizarDanfse(
      especial('990401', { ibsCbs: { bensMoveis: Array(12).fill(item) } }),
    );
    expect(paginas(pdf)).toBe(1);
    expect(relatorio.enderecosSuprimidos).toEqual([]);
    expect(relatorio.listasReduzidas).toEqual([]);
    expect(relatorio.fimDoConteudoPt).toBeLessThanOrEqual(cm(CORPO.fim));
  });
});
