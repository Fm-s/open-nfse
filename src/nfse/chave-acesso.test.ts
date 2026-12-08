import { describe, expect, it } from 'vitest';
import { REGEX_CHAVE_ACESSO } from './chave-acesso.js';

// Chaves sintéticas montadas pela regra de formação (NT 009 v1.02, item 2.17).
const CHAVE_ANTIGA = '21113002200574753000100000000000146726037032711025';
/** Cód.Mun + Amb + TpInsc + CNPJ + nNFSe + AnoMes + Série(5) + Cód.Aleat.(4) + DV. */
const CHAVE_RELEASE_3 = `2111300${'2'}${'2'}00574753000100${'0000000000146'}2612${'00001'}${'7K3B'}5`;
/** Mesmo formato, com CNPJ alfanumérico (letras nas posições 10–23). */
const CHAVE_RELEASE_3_CNPJ_ALFA = `2111300${'2'}${'2'}12ABC34501DE35${'0000000000001'}2612${'00042'}${'00Z9'}0`;

describe('REGEX_CHAVE_ACESSO', () => {
  it('continua aceitando a chave anterior ao release 3 (código aleatório de 9 dígitos)', () => {
    expect(REGEX_CHAVE_ACESSO.test(CHAVE_ANTIGA)).toBe(true);
  });

  it('aceita a chave do release 3 da NT 009 (série + código aleatório alfanumérico)', () => {
    expect(CHAVE_RELEASE_3).toHaveLength(50);
    expect(REGEX_CHAVE_ACESSO.test(CHAVE_RELEASE_3)).toBe(true);
    expect(CHAVE_RELEASE_3_CNPJ_ALFA).toHaveLength(50);
    expect(REGEX_CHAVE_ACESSO.test(CHAVE_RELEASE_3_CNPJ_ALFA)).toBe(true);
  });

  it('só admite letras na janela da inscrição e no código aleatório (posições 46–49)', () => {
    const comLetraEm = (pos: number) =>
      `${CHAVE_ANTIGA.slice(0, pos - 1)}A${CHAVE_ANTIGA.slice(pos)}`;
    for (const pos of [46, 47, 48, 49]) expect(REGEX_CHAVE_ACESSO.test(comLetraEm(pos))).toBe(true);
    // Cód.Mun. (1–6), nNFSe, AnoMes, série e DV seguem numéricos. As posições
    // 7–9 aceitam letra pela forma de `TSChaveNFSe` (janela 7–20), como antes.
    for (const pos of [1, 6, 24, 36, 37, 40, 41, 45, 50]) {
      expect(REGEX_CHAVE_ACESSO.test(comLetraEm(pos))).toBe(false);
    }
  });

  it('rejeita minúsculas, tamanho errado e caracteres fora de [0-9A-Z]', () => {
    expect(REGEX_CHAVE_ACESSO.test(CHAVE_RELEASE_3.toLowerCase())).toBe(false);
    expect(REGEX_CHAVE_ACESSO.test(CHAVE_RELEASE_3.slice(1))).toBe(false);
    expect(REGEX_CHAVE_ACESSO.test(`${CHAVE_RELEASE_3}0`)).toBe(false);
    expect(
      REGEX_CHAVE_ACESSO.test(`${CHAVE_RELEASE_3.slice(0, 46)}-${CHAVE_RELEASE_3.slice(47)}`),
    ).toBe(false);
  });
});
