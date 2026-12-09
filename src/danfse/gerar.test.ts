import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Ambiente, TipoAmbiente } from '../ambiente.js';
import { dpsNt009Completa } from '../nfse/__fixtures__/dps-nt009.js';
import type { NfseNt009 } from '../nfse/domain.js';
import { TipoAmbienteDps } from '../nfse/enums.js';
import { parseNfseXml } from '../nfse/parse-xml.js';
import { synthNfse } from '../testing/synth.js';
import { formatCnpjCpf, formatDataHora, gerarDanfse } from './gerar.js';

const SAMPLE_XML = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    'specs',
    'samples',
    '21113002200574753000100000000000146726037032711025.xml',
  ),
  'utf-8',
);

const CHAVE = '21113002200574753000100000000000146726037032711025';
const URL_PRODUCAO = 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=';
const URL_RESTRITA = 'https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=1&chave=';

describe('gerarDanfse', () => {
  it('produces a valid PDF buffer from a real NFS-e fixture', async () => {
    const nfse = parseNfseXml(SAMPLE_XML);
    const pdf = await gerarDanfse(nfse);

    expect(pdf).toBeInstanceOf(Buffer);
    expect(pdf.length).toBeGreaterThan(2000); // at least a few KB
    // PDF magic bytes
    expect(pdf.slice(0, 5).toString('utf-8')).toBe('%PDF-');
    // ends with EOF marker
    expect(pdf.slice(-6).toString('utf-8').trim()).toMatch(/%%EOF/);
  });

  it('embeds a Title in the PDF info dictionary', async () => {
    const nfse = parseNfseXml(SAMPLE_XML);
    const pdf = await gerarDanfse(nfse);
    const asString = pdf.toString('latin1');
    // The Title entry exists in the /Info dict; exact encoding varies.
    expect(asString).toMatch(/\/Title/);
  });

  it('accepts observacoes option', async () => {
    const nfse = parseNfseXml(SAMPLE_XML);
    const pdf = await gerarDanfse(nfse, { observacoes: 'Pagamento via PIX' });
    expect(pdf.length).toBeGreaterThan(2000);
  });

  it('marks homologação visually when ambiente is ProducaoRestrita', async () => {
    const nfse = parseNfseXml(SAMPLE_XML);
    const pdfProd = await gerarDanfse(nfse, { ambiente: Ambiente.Producao });
    const pdfHomo = await gerarDanfse(nfse, { ambiente: Ambiente.ProducaoRestrita });
    // Homologação adiciona "NFS-e SEM VALIDADE JURÍDICA" ao cabeçalho, então fica maior.
    expect(pdfHomo.length).toBeGreaterThan(pdfProd.length);
    expect(pdfHomo.toString('latin1')).toContain(URL_RESTRITA + CHAVE);
  });

  it('uses the custom urlConsultaPublica when provided', async () => {
    const nfse = parseNfseXml(SAMPLE_XML);
    const customUrl = 'https://minha.prefeitura.gov.br/consulta';
    const pdf = await gerarDanfse(nfse, { urlConsultaPublica: customUrl });
    expect(pdf.toString('latin1')).toContain(`${customUrl}?chave=${CHAVE}`);
  });

  it('QR Code e link apontam para a Consulta Pública da NT 008 (item 2.4.3)', async () => {
    const pdf = (await gerarDanfse(parseNfseXml(SAMPLE_XML))).toString('latin1');
    expect(pdf).toContain(URL_PRODUCAO + CHAVE);
    expect(pdf).not.toContain('producaorestrita');
  });

  it('NFS-e com tpAmb = 2 sai como homologação sem depender de options.ambiente', async () => {
    const homologacao = synthNfse(dpsNt009Completa(), CHAVE, TipoAmbiente.Homologacao);
    expect(homologacao.infNFSe.DPS.infDPS.tpAmb).toBe(TipoAmbienteDps.Homologacao);

    const semOpcao = (await gerarDanfse(homologacao)).toString('latin1');
    expect(semOpcao).toContain(URL_RESTRITA + CHAVE);

    // `Ambiente.Producao` não desfaz a marcação de um documento de homologação.
    const comProducao = await gerarDanfse(homologacao, { ambiente: Ambiente.Producao });
    expect(comProducao.toString('latin1')).toContain(URL_RESTRITA + CHAVE);
  });
});

describe('formatCnpjCpf', () => {
  it('mascara CNPJ numérico e CPF', () => {
    expect(formatCnpjCpf('00574753000100')).toBe('00.574.753/0001-00');
    expect(formatCnpjCpf('12345678909')).toBe('123.456.789-09');
  });

  it('mantém as letras do CNPJ alfanumérico (IN RFB nº 2.229/2024)', () => {
    // Exemplo da RFB: 3 letras e 11 dígitos — antes saía com máscara de CPF, sem as letras.
    expect(formatCnpjCpf('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
    expect(formatCnpjCpf('A1B2C3D4E5F601')).toBe('A1.B2C.3D4/E5F6-01');
  });

  it('aceita valor já mascarado e devolve o que não é CNPJ nem CPF como veio', () => {
    expect(formatCnpjCpf('12.ABC.345/01DE-35')).toBe('12.ABC.345/01DE-35');
    expect(formatCnpjCpf('123.456.789-09')).toBe('123.456.789-09');
    expect(formatCnpjCpf('')).toBe('');
    expect(formatCnpjCpf('DE123456789')).toBe('DE123456789');
    expect(formatCnpjCpf('1234567890')).toBe('1234567890');
  });
});

describe('formatDataHora', () => {
  it('formata DD/MM/AAAA hh:mm:ss no horário de Brasília, não em UTC', () => {
    // dhProc do sample: 2026-03-03T12:17:37-03:00.
    expect(formatDataHora(parseNfseXml(SAMPLE_XML).infNFSe.dhProc)).toBe('03/03/2026 12:17:37');
  });

  it('não vira o dia para notas processadas à noite', () => {
    expect(formatDataHora(new Date('2026-01-10T22:30:00-03:00'))).toBe('10/01/2026 22:30:00');
    expect(formatDataHora(new Date('2026-01-11T02:59:59Z'))).toBe('10/01/2026 23:59:59');
    expect(formatDataHora(new Date('2026-01-11T03:00:00Z'))).toBe('11/01/2026 00:00:00');
  });
});

describe('gerarDanfse — layout nt009', () => {
  it('renderiza NFS-e nt009 sem xLocalidadeIncid, gIBS e gCBS (opcionais no nt009)', async () => {
    const sintetica = synthNfse(
      dpsNt009Completa(),
      '21113002200574753000100000000000146726037032711025',
      TipoAmbiente.Homologacao,
    );
    if (sintetica.layout !== 'nt009') throw new Error('synthNfse deveria devolver nt009');
    const nfse: NfseNt009 = {
      ...sintetica,
      infNFSe: { ...sintetica.infNFSe, IBSCBS: { totCIBS: { vTotNF: 1000 } } },
    };
    // Renderer local — o mesmo usado pela strategy 'local' (default) do NfseClient.
    const pdf = await gerarDanfse(nfse);
    expect(pdf).toBeInstanceOf(Buffer);
    expect(pdf.length).toBeGreaterThan(2000);
    expect(pdf.subarray(0, 5).toString('utf-8')).toBe('%PDF-');
  });

  it('renderiza NFS-e nt009 sem infDPS/valores/trib (opcional no XSD da versão 1.02)', async () => {
    const dps = dpsNt009Completa();
    const { trib: _drop, ...valores } = dps.infDPS.valores;
    const nfse = synthNfse(
      { ...dps, infDPS: { ...dps.infDPS, valores } },
      '21113002200574753000100000000000146726037032711025',
      TipoAmbiente.Homologacao,
    );
    const pdf = await gerarDanfse(nfse);
    expect(pdf.subarray(0, 5).toString('utf-8')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
  });

  it('renderiza tomador nt009 sem xNome', async () => {
    const dps = dpsNt009Completa();
    const semNome = {
      ...dps,
      infDPS: { ...dps.infDPS, toma: { identificador: { CPF: '12345678909' } } },
    };
    const pdf = await gerarDanfse(
      synthNfse(
        semNome,
        '21113002200574753000100000000000146726037032711025',
        TipoAmbiente.Homologacao,
      ),
    );
    expect(pdf.subarray(0, 5).toString('utf-8')).toBe('%PDF-');
  });
});
