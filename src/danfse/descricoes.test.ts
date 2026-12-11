import { describe, expect, it } from 'vitest';
import * as E from '../nfse/enums.js';
import { type ConjuntoDescricao, descricao } from './descricoes.js';

const COBERTURA: [ConjuntoDescricao, Record<string, string>][] = [
  ['tpEmit', E.TipoEmitenteDps],
  ['cStat', E.SituacaoNfse],
  ['finNFSe', E.FinalidadeNFSe],
  ['ambGer', E.AmbienteGerador],
  ['tpAmb', E.TipoAmbienteDps],
  ['opSimpNac', E.OpcaoSimplesNacional],
  ['regApTribSN', E.RegimeApuracaoSimplesNacional],
  ['regEspTrib', E.RegimeEspecialTributacao],
  ['tribISSQN', E.TipoTribISSQN],
  ['tpImunidade', E.TipoImunidadeISSQN],
  ['tpSusp', E.TipoExigSuspensa],
  ['tpBM', E.TipoBeneficioMunicipal],
  ['tpRetISSQN', E.TipoRetISSQN],
  ['tpRetPisCofins', E.TipoRetPisCofins],
  ['cNaoNIF', E.CodigoNaoNif],
  ['tpCobranca', E.TipoCobrancaCondominioNt009],
  ['tpDesconto', E.TipoDescontoCondominioNt009],
];

describe('descricao', () => {
  it.each(COBERTURA)('%s descreve todos os membros do enum', (conjunto, enumeracao) => {
    for (const codigo of Object.values(enumeracao)) {
      const d = descricao(conjunto, codigo);
      expect(d).not.toBe(codigo);
      expect(d).not.toBe('-');
    }
  });

  it('usa o texto dos XSDs oficiais', () => {
    expect(descricao('cStat', E.SituacaoNfse.DecisaoJudicial)).toBe('NFS-e de Decisão Judicial');
    expect(descricao('cStat', E.SituacaoNfse.Avulsa)).toBe('NFS-e Avulsa');
    expect(descricao('tpSusp', E.TipoExigSuspensa.DecisaoJudicial)).toBe(
      'Exigibilidade Suspensa por Decisão Judicial',
    );
    expect(descricao('tpBM', E.TipoBeneficioMunicipal.ReducaoPercentual)).toBe(
      'Redução da BC em %',
    );
    expect(descricao('finNFSe', E.FinalidadeNFSe.Regular)).toBe('NFS-e regular');
    expect(descricao('tpImunidade', E.TipoImunidadeISSQN.LivrosJornais)).toBe(
      'Livros, jornais, periódicos e o papel destinado a sua impressão (CF88, Art 150, VI, d)',
    );
  });

  it('código ausente vira traço; código desconhecido é impresso como veio', () => {
    expect(descricao('tpEmit', undefined)).toBe('-');
    expect(descricao('tpEmit', '7')).toBe('7');
  });

  it('nomes de propriedades herdadas de Object não são tratados como código', () => {
    for (const codigo of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect(descricao('tpEmit', codigo)).toBe(codigo);
    }
  });
});

describe('descrições do DANFSe Especial (TSRTCTpCobranca e TSRTCTpDesconto)', () => {
  it('usa a redação do XSD', () => {
    expect(descricao('tpCobranca', '03')).toBe('Fundo De Promoção E Propaganda (FPP)');
    expect(descricao('tpCobranca', '99')).toBe('Outra Cobrança');
    expect(descricao('tpDesconto', '2')).toBe('Desconto Condicionado');
  });
});
