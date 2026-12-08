import { describe, expect, it } from 'vitest';
import { InvalidLayoutError } from '../errors/validation.js';
import { JustificativaCancelamento, JustificativaSubstituicao } from '../nfse/enums.js';
import { LAYOUTS } from '../nfse/layout.js';
import { validateEventoXml, validatePedRegEventoXml } from '../nfse/validate-xml.js';
import { parseXml } from '../xml/parser.js';
import { buildCancelamentoXml, buildSubstituicaoXml } from './build-event-xml.js';
import { InvalidEventoPedidoIdParamError } from './event-id.js';

const CHAVE = '21113002200574753000100000000000146726037032711025';
const CHAVE_NOVA = '21113002200574753000100000000000146727037032711025';

describe('buildCancelamentoXml', () => {
  it('emits <pedRegEvento> with xmlns + versao + infPedReg Id PRE...', () => {
    const xml = buildCancelamentoXml(
      {
        chaveAcesso: CHAVE,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaCancelamento.ErroEmissao,
        xMotivo: 'Valor digitado incorretamente',
      },
      { layout: 'nt004' },
    );
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain(
      '<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">',
    );
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE}101101">`);
  });

  it('includes all required TCInfPedReg children in XSD order', () => {
    const xml = buildCancelamentoXml(
      {
        chaveAcesso: CHAVE,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaCancelamento.ServicoNaoPrestado,
        xMotivo: 'Cliente desistiu',
      },
      { layout: 'nt004' },
    );
    const tree = parseXml(xml) as unknown as {
      pedRegEvento: { infPedReg: Record<string, unknown> };
    };
    const inf = tree.pedRegEvento.infPedReg;
    expect(inf.tpAmb).toBe('2');
    expect(inf.verAplic).toMatch(/^open-nfse\/\d+\.\d+\.\d+(rc\d+)?$/);
    expect(typeof inf.dhEvento).toBe('string');
    expect(inf.CNPJAutor).toBe('00574753000100');
    expect(inf.chNFSe).toBe(CHAVE);
    expect(inf.nPedRegEvento).toBeUndefined();
    const det = inf.e101101 as Record<string, unknown>;
    expect(det.xDesc).toBe('Cancelamento de NFS-e');
    expect(det.cMotivo).toBe('2');
    expect(det.xMotivo).toBe('Cliente desistiu');
  });

  it('formats dhEvento in Brazil local time (UTC-03:00) without ms', () => {
    const xml = buildCancelamentoXml(
      {
        chaveAcesso: CHAVE,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaCancelamento.Outros,
        xMotivo: 'Outro motivo detalhado',
        dhEvento: new Date('2026-04-17T14:30:00Z'),
      },
      { layout: 'nt004' },
    );
    expect(xml).toContain('<dhEvento>2026-04-17T11:30:00-03:00</dhEvento>');
  });

  it('uses CPFAutor when autor is a CPF (discriminated union)', () => {
    const xml = buildCancelamentoXml(
      {
        chaveAcesso: CHAVE,
        autor: { CPF: '01075595363' },
        cMotivo: JustificativaCancelamento.ErroEmissao,
        xMotivo: 'erro',
      },
      { layout: 'nt004' },
    );
    expect(xml).toContain('<CPFAutor>01075595363</CPFAutor>');
    expect(xml).not.toContain('<CNPJAutor>');
  });

  // Per Anexo II SEFIN_ADN v1.00-20251226: Id é PRE+chave+tipoEvento (59 chars,
  // sem nPedRegEvento) e o elemento <nPedRegEvento> não vai mais no infPedReg.
  it('builds Id without nPedRegEvento suffix and omits the element', () => {
    const xml = buildCancelamentoXml(
      {
        chaveAcesso: CHAVE,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaCancelamento.ErroEmissao,
        xMotivo: 'Erro na emissão da nota fiscal',
      },
      { layout: 'nt004' },
    );
    expect(xml).toContain(`Id="PRE${CHAVE}101101"`);
    expect(xml).not.toContain('<nPedRegEvento>');
  });
});

describe('buildSubstituicaoXml', () => {
  it('emits e105102 with chSubstituta referencing the new chave', () => {
    const xml = buildSubstituicaoXml(
      {
        chaveOriginal: CHAVE,
        chaveSubstituta: CHAVE_NOVA,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaSubstituicao.Outros,
        xMotivo: 'Substituição por correção de valor',
      },
      { layout: 'nt004' },
    );
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE}105102">`);
    expect(xml).toContain('<e105102>');
    expect(xml).toContain('<xDesc>Cancelamento de NFS-e por Substituição</xDesc>');
    expect(xml).toContain(`<chSubstituta>${CHAVE_NOVA}</chSubstituta>`);
  });

  it('omits xMotivo when not supplied (optional in 105102)', () => {
    const xml = buildSubstituicaoXml(
      {
        chaveOriginal: CHAVE,
        chaveSubstituta: CHAVE_NOVA,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaSubstituicao.DesenquadramentoSN,
      },
      { layout: 'nt004' },
    );
    expect(xml).not.toContain('<xMotivo>');
  });

  it('references the ORIGINAL chave (the one being replaced) in chNFSe', () => {
    const xml = buildSubstituicaoXml(
      {
        chaveOriginal: CHAVE,
        chaveSubstituta: CHAVE_NOVA,
        autor: { CNPJ: '00574753000100' },
        cMotivo: JustificativaSubstituicao.Outros,
      },
      { layout: 'nt004' },
    );
    expect(xml).toContain(`<chNFSe>${CHAVE}</chNFSe>`);
    expect(xml).not.toContain(`<chNFSe>${CHAVE_NOVA}</chNFSe>`);
  });
});

describe('pedRegEvento por layout (versao e XSD)', () => {
  const params = {
    chaveAcesso: CHAVE,
    autor: { CNPJ: '00574753000100' },
    cMotivo: JustificativaCancelamento.ErroEmissao,
    xMotivo: 'Valor digitado incorretamente',
    dhEvento: new Date('2026-12-08T12:00:00-03:00'),
  } as const;
  // Chave do release 3 (NT 009 v1.02): código aleatório alfanumérico em 46–49.
  const CHAVE_RELEASE3 = `${CHAVE.slice(0, 45)}A1B2${CHAVE.slice(49)}`;

  it('nt004 serializa versao="1.01" e nt009 versao="1.02"', () => {
    expect(buildCancelamentoXml(params, { layout: 'nt004' })).toContain(
      '<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">',
    );
    expect(buildCancelamentoXml(params, { layout: 'nt009' })).toContain(
      '<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">',
    );
    expect(
      buildSubstituicaoXml(
        {
          chaveOriginal: CHAVE,
          chaveSubstituta: CHAVE_NOVA,
          autor: { CNPJ: '00574753000100' },
          cMotivo: JustificativaSubstituicao.DesenquadramentoSN,
        },
        { layout: 'nt009' },
      ),
    ).toContain('versao="1.02"');
  });

  it('o pedido de cada layout só passa no XSD do próprio layout', async () => {
    for (const layout of LAYOUTS) {
      const xml = buildCancelamentoXml(params, { layout });
      for (const xsd of LAYOUTS) {
        // A assinatura é opcional no XSD do pedido: sem ela, zero violações.
        const r = await validatePedRegEventoXml(xml, { layout: xsd, throwOnInvalid: false });
        if (xsd === layout) expect(r.violations).toEqual([]);
        else expect(r.violations.map((v) => v.message).join('\n')).toContain("attribute 'versao'");
      }
    }
  });

  it('nt009 aceita a chave do release 3 no Id e em chNFSe (XSD da versão 1.02)', async () => {
    const xml = buildCancelamentoXml(
      { ...params, chaveAcesso: CHAVE_RELEASE3 },
      { layout: 'nt009' },
    );
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE_RELEASE3}101101">`);
    expect(xml).toContain(`<chNFSe>${CHAVE_RELEASE3}</chNFSe>`);
    const r = await validatePedRegEventoXml(xml, { layout: 'nt009', throwOnInvalid: false });
    expect(r.violations).toEqual([]);
  });

  it('buildSubstituicaoXml nt009 (chaves do release 3, com e sem xMotivo) valida no XSD da versão 1.02', async () => {
    const substituta = `${CHAVE_NOVA.slice(0, 45)}Z9Y8${CHAVE_NOVA.slice(49)}`;
    for (const xMotivo of [undefined, 'Substituição por erro de valor']) {
      const xml = buildSubstituicaoXml(
        {
          chaveOriginal: CHAVE_RELEASE3,
          chaveSubstituta: substituta,
          autor: { CNPJ: '00574753000100' },
          cMotivo: JustificativaSubstituicao.Outros,
          ...(xMotivo ? { xMotivo } : {}),
        },
        { layout: 'nt009' },
      );
      expect(xml).toContain(`<chSubstituta>${substituta}</chSubstituta>`);
      const r = await validatePedRegEventoXml(xml, { layout: 'nt009', throwOnInvalid: false });
      expect(r.violations).toEqual([]);
    }
  });

  it('validateEventoXml: emitRepres entre nDFSe e pedRegEvento só existe no XSD da versão 1.02', async () => {
    const pedido = (layout: 'nt004' | 'nt009') =>
      buildCancelamentoXml(params, { layout, includeXmlDeclaration: false }).replace(
        ' xmlns="http://www.sped.fazenda.gov.br/nfse"',
        '',
      );
    const evento = (layout: 'nt004' | 'nt009', versao: string) =>
      `<evento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${versao}"><infEvento Id="EVT${CHAVE}101101001"><verAplic>1.0</verAplic><ambGer>2</ambGer><nSeqEvento>1</nSeqEvento><dhProc>2026-12-08T12:00:01-03:00</dhProc><nDFSe>1</nDFSe><emitRepres><indRepresentacao>3</indRepresentacao><CPF>01234567890</CPF></emitRepres>${pedido(layout)}</infEvento></evento>`;
    // O XSD do evento exige a assinatura da Sefin; é a única violação no nt009.
    const ok = await validateEventoXml(evento('nt009', '1.02'), {
      layout: 'nt009',
      throwOnInvalid: false,
    });
    expect(ok.violations.filter((v) => !v.message.includes('Signature'))).toEqual([]);
    expect(ok.violations.map((v) => v.message).join('\n')).not.toContain('emitRepres');
    const antigo = await validateEventoXml(evento('nt004', '1.01'), {
      layout: 'nt004',
      throwOnInvalid: false,
    });
    expect(antigo.violations.map((v) => v.message).join('\n')).toContain('emitRepres');
  });

  it('nt004 rejeita a chave do release 3 antes de montar o XML', () => {
    expect(() =>
      buildCancelamentoXml({ ...params, chaveAcesso: CHAVE_RELEASE3 }, { layout: 'nt004' }),
    ).toThrow(InvalidEventoPedidoIdParamError);
  });

  it('sem layout (chamador JS) → InvalidLayoutError', () => {
    const semOptions = buildCancelamentoXml as unknown as (p: unknown, o?: unknown) => string;
    expect(() => semOptions(params)).toThrow(InvalidLayoutError);
    expect(() => semOptions(params, {})).toThrow(InvalidLayoutError);
    expect(() => semOptions(params, { layout: 'nt010' })).toThrow(InvalidLayoutError);
  });
});
