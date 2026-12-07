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

  it('nt009: enquanto as URLs 1.02 não saem, cai nos endpoints atuais e fica pendente', () => {
    // Ao preencher LAYOUT_ENDPOINTS.nt009, troque estas URLs pelas da 1.02.
    expect(endpointsDoLayout(Ambiente.Producao, 'nt009').sefin).toBe(
      'https://sefin.nfse.gov.br/SefinNacional',
    );
    expect(endpointsDoLayout(Ambiente.ProducaoRestrita, 'nt009').sefin).toBe(
      'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
    );
    for (const ambiente of ambientes) {
      expect(endpointsDoLayoutPendentes(ambiente, 'nt009')).toBe(true);
      expect(endpointsDoLayout(ambiente, 'nt009').danfse).toBe(AMBIENTE_ENDPOINTS[ambiente].danfse);
    }
  });

  it('o override do chamador vence, campo a campo, e tira o layout de pendente', () => {
    const override = { sefin: 'https://sefin.example.test/SefinNacional' };
    const efetivos = endpointsDoLayout(Ambiente.Producao, 'nt009', override);
    expect(efetivos.sefin).toBe('https://sefin.example.test/SefinNacional');
    expect(efetivos.adn).toBe('https://adn.nfse.gov.br/contribuintes');
    expect(efetivos.danfse).toBe('https://adn.nfse.gov.br/danfse');
    expect(endpointsDoLayoutPendentes(Ambiente.Producao, 'nt009', override)).toBe(false);
  });

  it('endpoints 1.02 e versao 1.02 do nt009 mudam juntos', () => {
    // A Sefin 1.02 espera DPS versão 1.02 (XSD da 1.02): preencher as URLs sem
    // trocar VERSAO_DO_LAYOUT (ou o contrário) quebra a emissão.
    const temEndpoints = Object.values(LAYOUT_ENDPOINTS.nt009 ?? {}).some(
      (e) => e.sefin !== undefined || e.adn !== undefined,
    );
    const versao: string = VERSAO_DO_LAYOUT.nt009;
    expect(temEndpoints).toBe(versao === '1.02');
  });
});
