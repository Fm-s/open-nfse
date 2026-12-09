import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TipoAmbiente } from '../ambiente.js';
import { dpsNt009Completa } from '../nfse/__fixtures__/dps-nt009.js';
import type { NFSe, NfseNt009 } from '../nfse/domain.js';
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

describe('gerarDanfse — modelo DANFSe v2.0 da NT 008', () => {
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
    // Se a descrição também for reduzida aqui, o desenho está desperdiçando altura.
    expect(relatorio.descricaoServicoReduzida).toBe(false);
    expect(relatorio.informacoesComplementaresReduzidas).toBe(true);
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
      encurtados: [],
    });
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
