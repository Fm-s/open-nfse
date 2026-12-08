import { describe, expect, it } from 'vitest';
import { TipoAmbiente } from '../ambiente.js';
import { NfseClientFake } from '../testing/nfse-client-fake.js';
import { RTC_SCHEMAS } from './_rtc-schemas.generated.js';
import { buildDps } from './build-dps.js';
import { buildDpsXml } from './build-xml.js';
import { OpcaoSimplesNacional, RegimeEspecialTributacao } from './enums.js';
import { LAYOUTS, type Layout } from './layout.js';
import { VERSAO_DO_LAYOUT, VERSOES_ACEITAS } from './layout-ids.js';
import { validateDpsXml } from './validate-xml.js';

const paramsBase = {
  emitente: {
    cnpj: '00574753000100',
    codMunicipio: '2111300',
    regime: {
      opSimpNac: OpcaoSimplesNacional.NaoOptante,
      regEspTrib: RegimeEspecialTributacao.Nenhum,
    },
  },
  serie: '1',
  nDPS: '1',
  servico: { cTribNac: '250101', descricao: 'Teste' },
  valores: { vServ: 100, pTotTrib: { pTotTribFed: 0, pTotTribEst: 0, pTotTribMun: 0 } },
} as const;

function dpsDo(layout: Layout) {
  return layout === 'nt004'
    ? buildDps({ ...paramsBase, layout: 'nt004' })
    : buildDps({ ...paramsBase, layout: 'nt009' });
}

/** Pattern de `TVerNFSe` no `tiposSimples` do bundle embarcado do layout. */
function patternTVerNFSe(layout: Layout): RegExp {
  const tipos = RTC_SCHEMAS[layout].find((f) => f.fileName.startsWith('tiposSimples'));
  const m = tipos?.contents.match(
    /<xs:simpleType name="TVerNFSe">[\s\S]*?<xs:pattern value="([^"]+)"/,
  );
  if (!m?.[1]) throw new Error(`TVerNFSe não encontrado no bundle ${layout}`);
  return new RegExp(`^(?:${m[1]})$`);
}

describe('VERSAO_DO_LAYOUT', () => {
  it('cobre todos os layouts; o nt004 fica na 1.01 (endpoints atuais)', () => {
    expect(Object.keys(VERSAO_DO_LAYOUT).sort()).toEqual([...LAYOUTS].sort());
    expect(VERSAO_DO_LAYOUT.nt004).toBe('1.01');
  });

  it.each(LAYOUTS)(
    '%s: VERSOES_ACEITAS é exatamente o que o TVerNFSe do bundle aceita',
    (layout) => {
      const pattern = patternTVerNFSe(layout);
      for (const versao of ['1.00', '1.01', '1.02', '1.03', '2.00']) {
        expect([versao, (VERSOES_ACEITAS[layout] as readonly string[]).includes(versao)]).toEqual([
          versao,
          pattern.test(versao),
        ]);
      }
      expect(VERSOES_ACEITAS[layout]).toContain(VERSAO_DO_LAYOUT[layout]);
    },
  );

  it('DPS com versao fora do TVerNFSe do layout é barrada antes do XML (emissão com skipValidation e fake)', async () => {
    // O caso real: DPS nt009 montada pela 0.12.0-rc.2 (versao 1.01).
    const dpsRc2 = { ...dpsDo('nt009'), versao: '1.01' };
    expect(() => buildDpsXml(dpsRc2)).toThrow(
      expect.objectContaining({ name: 'RuleViolationError', rule: 'TVerNFSe' }),
    );
    const fake = new NfseClientFake({ layout: 'nt009', ambiente: TipoAmbiente.Homologacao });
    await expect(fake.emitirDpsPronta(dpsRc2 as never)).rejects.toMatchObject({
      name: 'RuleViolationError',
      rule: 'TVerNFSe',
    });
    expect(fake.emittedChaves).toHaveLength(0);
    expect(() => buildDpsXml({ ...dpsDo('nt004'), versao: '1.02' })).toThrow(
      expect.objectContaining({ rule: 'TVerNFSe' }),
    );
    // 1.00 ainda é aceita pelo XSD do nt004.
    expect(() => buildDpsXml({ ...dpsDo('nt004'), versao: '1.00' })).not.toThrow();
    expect(() => buildDpsXml({ ...dpsDo('nt009'), versao: undefined } as never)).toThrow(
      expect.objectContaining({ rule: 'TVerNFSe' }),
    );
  });

  it.each(LAYOUTS)('%s: a versão é aceita pelo TVerNFSe do bundle embarcado', (layout) => {
    // Trocar a versão de um layout exige adotar o bundle XSD correspondente.
    expect(patternTVerNFSe(layout).test(VERSAO_DO_LAYOUT[layout])).toBe(true);
  });

  it.each(LAYOUTS)(
    '%s: buildDps/buildDpsXml serializam a versão do layout e passam no XSD',
    async (layout) => {
      const dps = dpsDo(layout);
      expect(dps.versao).toBe(VERSAO_DO_LAYOUT[layout]);
      const xml = buildDpsXml(dps);
      expect(xml).toMatch(
        new RegExp(`<DPS [^>]*versao="${VERSAO_DO_LAYOUT[layout].replace('.', '\\.')}"`),
      );
      await expect(validateDpsXml(xml, { layout })).resolves.toBeUndefined();
    },
  );

  it.each(LAYOUTS)(
    '%s: o NfseClientFake devolve DPS e NFS-e com a versão do layout',
    async (layout) => {
      const fake = new NfseClientFake({ layout, ambiente: TipoAmbiente.Homologacao });
      const { nDPS: _nDPS, ...semNDps } = paramsBase;
      const dry = await fake.emitir({
        ...semNDps,
        nDPS: '7',
        dryRun: true,
        skipCepValidation: true,
      });
      expect(dry.xmlDpsAssinado).toContain(`versao="${VERSAO_DO_LAYOUT[layout]}"`);
      const r = await fake.emitir({ ...semNDps, nDPS: '8', skipCepValidation: true });
      if (r.status !== 'ok') throw new Error(`status inesperado: ${r.status}`);
      expect(r.nfse.nfse.versao).toBe(VERSAO_DO_LAYOUT[layout]);
      expect(r.nfse.xmlNfse).toContain(`versao="${VERSAO_DO_LAYOUT[layout]}"`);
    },
  );
});
