import { describe, expect, it } from 'vitest';
import { RTC_SCHEMAS } from './_rtc-schemas.generated.js';
import {
  IndicadorDestinatario,
  MecanismoApoioComExPrestador,
  MecanismoApoioComExTomador,
  ModoPrestacaoNt004,
  ModoPrestacaoNt009,
  RegimeEspecialTributacao,
  SituacaoNfse,
  TipoAjusteBCLocImoveisNt009,
  TipoAjusteBCNt009,
  TipoCobrancaCondominioNt009,
  TipoDescontoCondominioNt009,
  TipoDetCobrancaCondominioNt009,
} from './enums.js';
import type { Layout } from './layout.js';

// Trava a conformidade dos enums adicionados/ajustados no alinhamento ao RTC
// v1.01 (auditoria 2026-05). Os valores são os <xs:enumeration> oficiais de
// schemas/1.01/tiposSimples_v1.01.xsd; mudar um valor de fio deve quebrar aqui.
describe('conformidade de enums com tiposSimples_v1.01.xsd', () => {
  it('RegimeEspecialTributacao cobre TSRegEspTrib (0-6, 9) incluindo Outros', () => {
    expect(Object.values(RegimeEspecialTributacao).sort()).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '9',
    ]);
    expect(RegimeEspecialTributacao.Outros).toBe('9');
  });

  it('SituacaoNfse cobre TStat (100/102/103/107)', () => {
    expect(Object.values(SituacaoNfse).sort()).toEqual(['100', '102', '103', '107']);
  });

  it('IndicadorDestinatario cobre TSRTCIndDest (0/1)', () => {
    expect(Object.values(IndicadorDestinatario).sort()).toEqual(['0', '1']);
  });

  it('MecanismoApoioComExPrestador cobre TSMecAFComExPrest (00-08)', () => {
    const expected = Array.from({ length: 9 }, (_, i) => String(i).padStart(2, '0'));
    expect(Object.values(MecanismoApoioComExPrestador).sort()).toEqual(expected);
  });

  it('MecanismoApoioComExTomador cobre TSMecAFComExToma (00-26)', () => {
    const expected = Array.from({ length: 27 }, (_, i) => String(i).padStart(2, '0'));
    expect(Object.values(MecanismoApoioComExTomador).sort()).toEqual(expected);
  });
});

// Enums exclusivos do layout nt009 — valores de schemas/1.02-nt009/tiposSimples_v1.02.xsd.
describe('conformidade de enums com o bundle nt009 (20261208)', () => {
  it('TipoAjusteBCNt009 cobre TSRTCTpAjusteBC', () => {
    expect(Object.values(TipoAjusteBCNt009).sort()).toEqual([
      '101',
      '102',
      '103',
      '104',
      '105',
      '199',
      '2',
      '5',
      '6',
      '7',
      '8',
      '9',
      '99',
    ]);
  });

  it('TipoAjusteBCLocImoveisNt009 cobre TSAjusteBCLocImoveis', () => {
    expect(Object.values(TipoAjusteBCLocImoveisNt009).sort()).toEqual([
      '01',
      '02',
      '03',
      '04',
      '99',
    ]);
  });

  /** `<xs:enumeration>` de um `xs:simpleType` no `tiposSimples` do layout. */
  function enumeracoes(layout: Layout, tipo: string): string[] {
    const xsd = RTC_SCHEMAS[layout].find((f) => f.fileName.startsWith('tiposSimples_v'));
    const corpo = xsd?.contents.match(
      new RegExp(`<xs:simpleType name="${tipo}">[\\s\\S]*?</xs:simpleType>`),
    )?.[0];
    if (!corpo) throw new Error(`${tipo} ausente em ${layout}`);
    return [...corpo.matchAll(/<xs:enumeration value="([^"]*)"/g)].map((m) => m[1] ?? '').sort();
  }

  it('ModoPrestacaoNt004/Nt009 cobrem o TSModoPrestacao de cada bundle (nt009 ganhou o 5)', () => {
    expect(Object.values(ModoPrestacaoNt004).sort()).toEqual(
      enumeracoes('nt004', 'TSModoPrestacao'),
    );
    expect(Object.values(ModoPrestacaoNt009).sort()).toEqual(
      enumeracoes('nt009', 'TSModoPrestacao'),
    );
    expect(ModoPrestacaoNt009.ConsumoConcomitante).toBe('5');
    // No nt009 os códigos 3 e 4 mudaram de significado em relação ao nt004.
    expect(ModoPrestacaoNt009.MovimentoTemporarioPF).toBe('3');
    expect(ModoPrestacaoNt009.ConsumoNoExterior).toBe('4');
  });

  it('enums de condomínio cobrem TSRTCTpCobranca, TSRTCTpDetCobranca e TSRTCTpDesconto', () => {
    expect(Object.values(TipoCobrancaCondominioNt009).sort()).toEqual(
      enumeracoes('nt009', 'TSRTCTpCobranca'),
    );
    expect(Object.values(TipoDetCobrancaCondominioNt009).sort()).toEqual(
      enumeracoes('nt009', 'TSRTCTpDetCobranca'),
    );
    expect(Object.values(TipoDescontoCondominioNt009).sort()).toEqual(
      enumeracoes('nt009', 'TSRTCTpDesconto'),
    );
  });
});
