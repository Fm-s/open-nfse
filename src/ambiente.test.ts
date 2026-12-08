import { describe, expect, it } from 'vitest';
import {
  AMBIENTE_ENDPOINTS,
  Ambiente,
  endpointsDoLayout,
  endpointsDoLayoutPendentes,
  LAYOUT_ENDPOINTS,
  mesmaSefinEntreLayouts,
  servicosPendentesDoLayout,
} from './ambiente.js';
import { VERSAO_DO_LAYOUT } from './nfse/layout-ids.js';

describe('AMBIENTE_ENDPOINTS', () => {
  it('exposes HTTPS endpoints for every service in both environments', () => {
    for (const ambiente of [Ambiente.ProducaoRestrita, Ambiente.Producao]) {
      const endpoints = AMBIENTE_ENDPOINTS[ambiente];
      for (const url of Object.values(endpoints)) {
        expect(url).toMatch(/^https:\/\//);
      }
    }
  });

  it('points Produção Restrita to the homologação hosts', () => {
    const pr = AMBIENTE_ENDPOINTS[Ambiente.ProducaoRestrita];
    expect(pr.sefin).toBe('https://sefin.producaorestrita.nfse.gov.br/SefinNacional');
    expect(pr.adn).toBe('https://adn.producaorestrita.nfse.gov.br/contribuintes');
    expect(pr.danfse).toBe('https://adn.producaorestrita.nfse.gov.br/danfse');
    expect(pr.parametrosMunicipais).toBe('https://adn.producaorestrita.nfse.gov.br/parametrizacao');
  });

  it('points Produção to the live hosts (no "producaorestrita")', () => {
    const prod = AMBIENTE_ENDPOINTS[Ambiente.Producao];
    for (const url of Object.values(prod)) {
      expect(url).not.toContain('producaorestrita');
    }
    expect(prod.sefin).toBe('https://sefin.nfse.gov.br/SefinNacional');
    expect(prod.adn).toBe('https://adn.nfse.gov.br/contribuintes');
  });

  it('puts SEFIN and ADN on different hosts', () => {
    const pr = AMBIENTE_ENDPOINTS[Ambiente.ProducaoRestrita];
    const sefinHost = new URL(pr.sefin).host;
    const adnHost = new URL(pr.adn).host;
    expect(sefinHost).not.toBe(adnHost);
  });
});

describe('endpointsDoLayout', () => {
  const ambientes = [Ambiente.ProducaoRestrita, Ambiente.Producao] as const;

  it('nt004 segue nos endpoints atuais (versão 1.01) dos dois ambientes', () => {
    for (const ambiente of ambientes) {
      expect(endpointsDoLayout(ambiente, 'nt004')).toEqual(AMBIENTE_ENDPOINTS[ambiente]);
      expect(endpointsDoLayoutPendentes(ambiente, 'nt004')).toBe(false);
    }
  });

  it.each(ambientes)('nt009 em %s: só Sefin e ADN podem mudar com o layout', (ambiente) => {
    const base = AMBIENTE_ENDPOINTS[ambiente];
    const efetivos = endpointsDoLayout(ambiente, 'nt009');
    expect(efetivos.danfse).toBe(base.danfse);
    expect(efetivos.parametrosMunicipais).toBe(base.parametrosMunicipais);
    for (const url of [efetivos.sefin, efetivos.adn]) expect(url).toMatch(/^https:\/\//);
  });

  it('nt009 em Produção Restrita: sem endpoints próprios, usa os atuais e não fica pendente', () => {
    expect(endpointsDoLayout(Ambiente.ProducaoRestrita, 'nt009')).toEqual(
      AMBIENTE_ENDPOINTS[Ambiente.ProducaoRestrita],
    );
    expect(endpointsDoLayoutPendentes(Ambiente.ProducaoRestrita, 'nt009')).toBe(false);
  });

  // Estado atual: as URLs 1.02 de Produção ainda não foram publicadas. Quando
  // entrarem em LAYOUT_ENDPOINTS, este teste passa a esperar as URLs novas e
  // `pendente = false`.
  it('nt009 em Produção: sem as URLs 1.02, cai nos endpoints atuais e fica pendente', () => {
    expect(endpointsDoLayout(Ambiente.Producao, 'nt009')).toEqual(
      AMBIENTE_ENDPOINTS[Ambiente.Producao],
    );
    expect(endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009')).toBe(true);
  });

  it('o override do chamador vence, campo a campo; o layout só sai de pendente com Sefin e ADN', () => {
    const semOverride = endpointsDoLayout(Ambiente.Producao, 'nt009');
    const sefin = 'https://sefin.example.test/SefinNacional';
    const adn = 'https://adn.example.test/contribuintes';
    expect(endpointsDoLayout(Ambiente.Producao, 'nt009', { sefin })).toEqual({
      ...semOverride,
      sefin,
    });
    expect(servicosPendentesDoLayout(Ambiente.Producao, 'nt009')).toEqual(['sefin', 'adn']);
    // Só a Sefin: o fetchByNsu continuaria lendo o ADN da versão 1.01.
    expect(servicosPendentesDoLayout(Ambiente.Producao, 'nt009', { sefin })).toEqual(['adn']);
    expect(servicosPendentesDoLayout(Ambiente.Producao, 'nt009', { adn })).toEqual(['sefin']);
    expect(endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009', { sefin })).toBe(true);
    expect(endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009', { adn })).toBe(true);
    expect(servicosPendentesDoLayout(Ambiente.Producao, 'nt009', { sefin, adn })).toEqual([]);
    expect(endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009', { sefin, adn })).toBe(false);
    // Layout/ambiente sem endpoints próprios nunca fica pendente.
    expect(servicosPendentesDoLayout(Ambiente.Producao, 'nt004')).toEqual([]);
    expect(servicosPendentesDoLayout(Ambiente.ProducaoRestrita, 'nt009')).toEqual([]);
  });

  it.each([
    ['undefined (process.env não definida)', undefined],
    ['string vazia', ''],
    ['só espaços', '   '],
    ['não-string (chamador JS)', 42],
    ['null', null],
  ])(
    'override com %s conta como campo omitido: a URL padrão fica e o layout segue pendente',
    (_caso, valor) => {
      const override = { sefin: valor, adn: valor } as never;
      expect(endpointsDoLayout(Ambiente.Producao, 'nt009', override)).toEqual(
        AMBIENTE_ENDPOINTS[Ambiente.Producao],
      );
      expect(servicosPendentesDoLayout(Ambiente.Producao, 'nt009', override)).toEqual([
        'sefin',
        'adn',
      ]);
      expect(endpointsDoLayout(Ambiente.Producao, 'nt004', null as never)).toEqual(
        AMBIENTE_ENDPOINTS[Ambiente.Producao],
      );
    },
  );

  it('override ignora chaves que não são serviços do ambiente', () => {
    const r = endpointsDoLayout(Ambiente.Producao, 'nt004', { outro: 'https://x.test' } as never);
    expect(r).toEqual(AMBIENTE_ENDPOINTS[Ambiente.Producao]);
  });

  it('mesmaSefinEntreLayouts: layouts diferentes só compartilham a Sefin sem endpoints próprios e sem override', () => {
    const pr = AMBIENTE_ENDPOINTS[Ambiente.ProducaoRestrita].sefin;
    const prod = AMBIENTE_ENDPOINTS[Ambiente.Producao].sefin;
    // Mesmo layout: sempre a mesma Sefin, com ou sem override.
    expect(mesmaSefinEntreLayouts(Ambiente.Producao, 'nt009', 'nt009', 'https://x.test')).toBe(
      true,
    );
    // Produção Restrita: os dois layouts usam os endpoints atuais.
    expect(mesmaSefinEntreLayouts(Ambiente.ProducaoRestrita, 'nt009', 'nt004', pr)).toBe(true);
    expect(mesmaSefinEntreLayouts(Ambiente.ProducaoRestrita, 'nt004', 'nt009', pr)).toBe(true);
    // ...a menos que o cliente tenha sobrescrito a Sefin.
    expect(
      mesmaSefinEntreLayouts(Ambiente.ProducaoRestrita, 'nt009', 'nt004', 'https://x.test'),
    ).toBe(false);
    // Produção: o nt009 tem endpoints próprios (mesmo com as URLs pendentes).
    expect(mesmaSefinEntreLayouts(Ambiente.Producao, 'nt009', 'nt004', prod)).toBe(false);
    expect(mesmaSefinEntreLayouts(Ambiente.Producao, 'nt004', 'nt009', prod)).toBe(false);
  });

  it('só o layout da versão 1.02 tem endpoints próprios', () => {
    // Os endpoints novos são os "da versão 1.02" dos leiautes: um layout que
    // serializa outra versão não pode ganhar entrada na tabela.
    for (const layout of Object.keys(LAYOUT_ENDPOINTS) as (keyof typeof LAYOUT_ENDPOINTS)[]) {
      expect(VERSAO_DO_LAYOUT[layout]).toBe('1.02');
    }
  });
});
