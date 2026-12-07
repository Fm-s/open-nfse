import { describe, expect, it } from 'vitest';
import {
  AMBIENTE_ENDPOINTS,
  Ambiente,
  type AmbienteEndpoints,
  endpointsDoLayout,
  LAYOUT_ENDPOINTS,
} from './ambiente.js';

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
    }
  });

  it('nt009 sobrepõe só sefin/adn de LAYOUT_ENDPOINTS; danfse e parâmetros não mudam', () => {
    for (const ambiente of ambientes) {
      const efetivos = endpointsDoLayout(ambiente, 'nt009');
      const doLayout: Partial<AmbienteEndpoints> = LAYOUT_ENDPOINTS.nt009[ambiente];
      expect(Object.keys(doLayout).every((k) => k === 'sefin' || k === 'adn')).toBe(true);
      expect(efetivos).toEqual({ ...AMBIENTE_ENDPOINTS[ambiente], ...doLayout });
      expect(efetivos.danfse).toBe(AMBIENTE_ENDPOINTS[ambiente].danfse);
      expect(efetivos.parametrosMunicipais).toBe(AMBIENTE_ENDPOINTS[ambiente].parametrosMunicipais);
    }
  });

  it('nunca mistura hosts de Produção e Produção Restrita', () => {
    for (const layout of ['nt004', 'nt009'] as const) {
      for (const url of Object.values(endpointsDoLayout(Ambiente.Producao, layout))) {
        expect(url).not.toContain('producaorestrita');
      }
      for (const url of Object.values(endpointsDoLayout(Ambiente.ProducaoRestrita, layout))) {
        expect(url).toContain('producaorestrita');
      }
    }
  });

  it('o override do chamador vence, campo a campo', () => {
    const efetivos = endpointsDoLayout(Ambiente.Producao, 'nt009', {
      sefin: 'https://sefin.example.test/SefinNacional',
    });
    expect(efetivos.sefin).toBe('https://sefin.example.test/SefinNacional');
    expect(efetivos.adn).toBe(endpointsDoLayout(Ambiente.Producao, 'nt009').adn);
    expect(efetivos.danfse).toBe(AMBIENTE_ENDPOINTS[Ambiente.Producao].danfse);
  });
});
