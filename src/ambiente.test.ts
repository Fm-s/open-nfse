import { describe, expect, it } from 'vitest';
import {
  AMBIENTE_ENDPOINTS,
  Ambiente,
  endpointsDoLayout,
  endpointsDoLayoutPendentes,
  LAYOUT_ENDPOINTS,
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

  it('o override do chamador vence, campo a campo, e tira o layout de pendente', () => {
    const semOverride = endpointsDoLayout(Ambiente.Producao, 'nt009');
    const override = { sefin: 'https://sefin.example.test/SefinNacional' };
    expect(endpointsDoLayout(Ambiente.Producao, 'nt009', override)).toEqual({
      ...semOverride,
      sefin: 'https://sefin.example.test/SefinNacional',
    });
    expect(endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009', override)).toBe(false);
    // Trocar só o ADN não resolve a Sefin pendente.
    expect(
      endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009', {
        adn: 'https://adn.example.test/contribuintes',
      }),
    ).toBe(true);
  });

  it('endpoints 1.02 e versao 1.02 do nt009 mudam juntos', () => {
    // Hipótese a conferir no `TVerNFSe` do XSD da 1.02, quando sair: a notícia
    // do CGNFS-e fala em "versão 1.02" dos leiautes/schemas, então a Sefin 1.02
    // esperaria DPS `versao="1.02"`. Preencher as URLs sem trocar
    // VERSAO_DO_LAYOUT (ou o contrário) quebraria a emissão.
    const temEndpoints = Object.values(LAYOUT_ENDPOINTS.nt009 ?? {}).some(
      (e) => e.sefin !== undefined || e.adn !== undefined,
    );
    expect(VERSAO_DO_LAYOUT.nt009).toBe(temEndpoints ? '1.02' : '1.01');
  });
});
