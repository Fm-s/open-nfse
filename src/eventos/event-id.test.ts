import { describe, expect, it } from 'vitest';
import { InvalidLayoutError } from '../errors/validation.js';
import { RTC_SCHEMAS } from '../nfse/_rtc-schemas.generated.js';
import { LAYOUTS, type Layout } from '../nfse/layout.js';
import { buildEventoPedidoId, InvalidEventoPedidoIdParamError } from './event-id.js';

const CHAVE = '21113002200574753000100000000000146726037032711025';

describe('buildEventoPedidoId', () => {
  // Per Anexo II SEFIN_ADN (desde v1.00-20251226): o nPedRegEvento foi removido
  // da composição — 59 chars em vez de 62. Pattern atual (bundle 20260727):
  // `PRE[0-9]{8}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{33}`.
  it('builds PRE + chave(50) + tipoEvento(6) = 59 chars', () => {
    const id = buildEventoPedidoId({ layout: 'nt004', chaveAcesso: CHAVE, tipoEvento: '101101' });
    expect(id).toHaveLength(59);
    expect(id).toMatch(/^PRE\d{56}$/);
    expect(id).toBe(`PRE${CHAVE}101101`);
  });

  it('uses chave + tipoEvento for the suffix', () => {
    const id = buildEventoPedidoId({ layout: 'nt004', chaveAcesso: CHAVE, tipoEvento: '105102' });
    expect(id.endsWith('105102')).toBe(true);
    expect(id.startsWith('PRE')).toBe(true);
  });

  // TSIdPedRegEvt (bundle 20260727): chave com CNPJ alfanumérico nas posições 10–23.
  it('accepts a chave with alphanumeric CNPJ (tpInsc=2)', () => {
    // cMun 2111300 + ambGer 2 + tpInsc 2 + CNPJ 12ABC345DE0100 + 27 dígitos.
    const chaveAlnum = `21113002212ABC345DE0100${'0'.repeat(27)}`;
    const id = buildEventoPedidoId({
      layout: 'nt004',
      chaveAcesso: chaveAlnum,
      tipoEvento: '101101',
    });
    expect(id).toBe(`PRE${chaveAlnum}101101`);
  });

  it.each([
    ['', 'empty'],
    ['abc', 'non-numeric'],
    ['1'.repeat(49), '49 digits'],
    ['1'.repeat(51), '51 digits'],
    [`211130023${'0'.repeat(41)}`, 'tpInsc inválido (3)'],
    [`21113002212abc345de0100${'0'.repeat(27)}`, 'letras minúsculas'],
  ])('rejects chaveAcesso "%s" (%s)', (chave) => {
    expect(() =>
      buildEventoPedidoId({ layout: 'nt004', chaveAcesso: chave, tipoEvento: '101101' }),
    ).toThrow(InvalidEventoPedidoIdParamError);
  });

  it('rejects tipoEvento that is not 6 digits', () => {
    expect(() =>
      buildEventoPedidoId({ layout: 'nt004', chaveAcesso: CHAVE, tipoEvento: '10110' }),
    ).toThrow(InvalidEventoPedidoIdParamError);
  });

  it('exposes field + value on InvalidEventoPedidoIdParamError', () => {
    try {
      buildEventoPedidoId({ layout: 'nt004', chaveAcesso: 'BAD', tipoEvento: '101101' });
      expect.fail('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidEventoPedidoIdParamError);
      const e = err as InvalidEventoPedidoIdParamError;
      expect(e.field).toBe('chaveAcesso');
      expect(e.value).toBe('BAD');
    }
  });
});

// Chave do release 3 da NT 009 (versão 1.02): série da DPS nas posições 41–45
// e código aleatório alfanumérico nas posições 46–49, antes do DV.
const CHAVE_RELEASE3 = `${CHAVE.slice(0, 45)}A1B2${CHAVE.slice(49)}`;

describe('buildEventoPedidoId — pattern do TSIdPedRegEvt por layout', () => {
  it('nt009 aceita a chave do release 3 (alfanumérico em 46–49) e a chave antiga', () => {
    expect(CHAVE_RELEASE3).toHaveLength(50);
    expect(
      buildEventoPedidoId({ layout: 'nt009', chaveAcesso: CHAVE_RELEASE3, tipoEvento: '101101' }),
    ).toBe(`PRE${CHAVE_RELEASE3}101101`);
    expect(buildEventoPedidoId({ layout: 'nt009', chaveAcesso: CHAVE, tipoEvento: '101101' })).toBe(
      `PRE${CHAVE}101101`,
    );
  });

  it('nt004 rejeita a chave do release 3 (o XSD 1.01 só aceita dígitos nas posições 24–50)', () => {
    expect(() =>
      buildEventoPedidoId({ layout: 'nt004', chaveAcesso: CHAVE_RELEASE3, tipoEvento: '101101' }),
    ).toThrow(InvalidEventoPedidoIdParamError);
  });

  it('nt009 rejeita letra fora das posições alfanuméricas (DV e cMun)', () => {
    const dvLetra = `${CHAVE.slice(0, 49)}X`;
    const cMunLetra = `A${CHAVE.slice(1)}`;
    for (const chaveAcesso of [dvLetra, cMunLetra, CHAVE.slice(0, 49)]) {
      expect(() =>
        buildEventoPedidoId({ layout: 'nt009', chaveAcesso, tipoEvento: '101101' }),
      ).toThrow(InvalidEventoPedidoIdParamError);
    }
  });

  it('layout ausente ou desconhecido (chamador JS) → InvalidLayoutError', () => {
    const semLayout = { chaveAcesso: CHAVE, tipoEvento: '101101' } as unknown as Parameters<
      typeof buildEventoPedidoId
    >[0];
    expect(() => buildEventoPedidoId(semLayout)).toThrow(InvalidLayoutError);
    expect(() =>
      buildEventoPedidoId({ layout: 'nt010' as never, chaveAcesso: CHAVE, tipoEvento: '101101' }),
    ).toThrow(InvalidLayoutError);
  });
});

describe('buildEventoPedidoId × TSIdPedRegEvt do XSD de cada layout', () => {
  /** Pattern de `TSIdPedRegEvt` no `tiposSimples` do bundle embarcado. */
  function patternDoXsd(layout: Layout): RegExp {
    const tipos = RTC_SCHEMAS[layout].find((f) => f.fileName.startsWith('tiposSimples'));
    const m = tipos?.contents.match(
      /<xs:simpleType name="TSIdPedRegEvt">[\s\S]*?<xs:pattern value="([^"]+)"/,
    );
    if (!m?.[1]) throw new Error(`TSIdPedRegEvt não encontrado no bundle ${layout}`);
    return new RegExp(`^(?:${m[1]})$`);
  }
  const trocar = (pos: number, s: string) => CHAVE.slice(0, pos) + s + CHAVE.slice(pos + s.length);
  // Uma chave por classe de posição: o guard precisa concordar com o XSD em todas.
  const CORPUS: readonly (readonly [string, string])[] = [
    ['numérica (formato antigo)', CHAVE],
    ['release 3 (alfanumérico em 46–49)', CHAVE_RELEASE3],
    ['CNPJ alfanumérico (10–23)', trocar(9, '12ABC34501DE35')],
    ['CPF (tpInsc 1)', trocar(8, '100012345678909')],
    ['tpInsc 1 com letra na inscrição', trocar(8, '1000ABC45678909')],
    ['tpInsc 3', trocar(8, '3')],
    ['letra no cMun (1–7)', trocar(0, 'A')],
    ['letra na posição 9 (tpInsc)', trocar(8, 'A')],
    ['letra no nNFSe (24–36)', trocar(30, 'A')],
    ['letra no AnoMes (37–40)', trocar(38, 'A')],
    ['letra na série (41–45)', trocar(42, 'A')],
    ['minúscula no código (46–49)', trocar(46, 'a')],
    ['letra no DV (50)', trocar(49, 'X')],
    ['49 caracteres', CHAVE.slice(0, 49)],
    ['51 caracteres', `${CHAVE}0`],
  ];

  it.each(LAYOUTS)(
    '%s: aceita e rejeita exatamente as chaves que o XSD aceita/rejeita no Id',
    (layout) => {
      const xsd = patternDoXsd(layout);
      for (const [caso, chaveAcesso] of CORPUS) {
        let aceita = true;
        try {
          buildEventoPedidoId({ layout, chaveAcesso, tipoEvento: '101101' });
        } catch (err) {
          expect(err).toBeInstanceOf(InvalidEventoPedidoIdParamError);
          aceita = false;
        }
        expect([caso, aceita]).toEqual([caso, xsd.test(`PRE${chaveAcesso}101101`)]);
      }
    },
  );
});
