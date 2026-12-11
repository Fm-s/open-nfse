import { describe, expect, it } from 'vitest';
import {
  formatCep,
  formatCnpjCpf,
  formatCodTribNac,
  formatData,
  formatDataHora,
  formatMoeda,
  formatNbs,
  formatNcm,
  formatPercentual,
  formatTelefone,
  paraWinAnsi,
  semQuebras,
  somar,
  texto,
  truncar,
  ufDoCodigoIbge,
} from './formato.js';

describe('formatCnpjCpf', () => {
  it('mascara CNPJ numérico e CPF', () => {
    expect(formatCnpjCpf('00574753000100')).toBe('00.574.753/0001-00');
    expect(formatCnpjCpf('12345678909')).toBe('123.456.789-09');
  });

  it('mantém as letras do CNPJ alfanumérico (IN RFB nº 2.229/2024)', () => {
    // Exemplo da RFB: 3 letras e 11 dígitos — antes saía com máscara de CPF, sem as letras.
    expect(formatCnpjCpf('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
    expect(formatCnpjCpf('A1B2C3D4E5F601')).toBe('A1.B2C.3D4/E5F6-01');
  });

  it('aceita valor já mascarado e devolve o que não é CNPJ nem CPF como veio', () => {
    expect(formatCnpjCpf('12.ABC.345/01DE-35')).toBe('12.ABC.345/01DE-35');
    expect(formatCnpjCpf('123.456.789-09')).toBe('123.456.789-09');
    expect(formatCnpjCpf('')).toBe('');
    expect(formatCnpjCpf('DE123456789')).toBe('DE123456789');
    expect(formatCnpjCpf('1234567890')).toBe('1234567890');
  });
});

describe('datas', () => {
  it('formatDataHora: DD/MM/AAAA hh:mm:ss no horário de Brasília, não em UTC', () => {
    expect(formatDataHora(new Date('2026-03-03T12:17:37-03:00'))).toBe('03/03/2026 12:17:37');
    expect(formatDataHora(new Date('2026-01-10T22:30:00-03:00'))).toBe('10/01/2026 22:30:00');
    expect(formatDataHora(new Date('2026-01-11T02:59:59Z'))).toBe('10/01/2026 23:59:59');
    expect(formatDataHora(new Date('2026-01-11T03:00:00Z'))).toBe('11/01/2026 00:00:00');
  });

  it('formatData em Brasília; Date ausente ou inválida vira traço', () => {
    expect(formatData(new Date('2026-03-03T00:00:00-03:00'))).toBe('03/03/2026');
    expect(formatData(new Date('2026-03-04T02:59:59Z'))).toBe('03/03/2026');
    expect(formatData(undefined)).toBe('-');
    expect(formatData(new Date(Number.NaN))).toBe('-');
    expect(formatDataHora(undefined)).toBe('-');
    expect(formatDataHora(new Date(Number.NaN))).toBe('-');
  });

  it('aceita a data como texto ISO (DTO que passou por JSON)', () => {
    const iso = JSON.parse(JSON.stringify({ d: new Date('2026-03-03T12:17:37-03:00') })).d;
    expect(formatDataHora(iso as never)).toBe('03/03/2026 12:17:37');
    expect(formatData(iso as never)).toBe('03/03/2026');
    expect(formatData('não é data' as never)).toBe('-');
  });
});

describe('texto', () => {
  it('apara e troca ausente/vazio por traço', () => {
    expect(texto(undefined)).toBe('-');
    expect(texto('   ')).toBe('-');
    expect(texto(' VOGA LTDA ')).toBe('VOGA LTDA');
  });
});

describe('moeda e percentual', () => {
  it('formatMoeda', () => {
    expect(formatMoeda(51.6)).toBe('R$ 51,60');
    expect(formatMoeda(1003.5)).toBe('R$ 1.003,50');
    expect(formatMoeda(0)).toBe('R$ 0,00');
    expect(formatMoeda(-12.5)).toBe('R$ -12,50');
    expect(formatMoeda(undefined)).toBe('-');
  });

  it('zero negativo e valores que arredondam para zero não levam sinal', () => {
    expect(formatMoeda(-0)).toBe('R$ 0,00');
    expect(formatMoeda(-0.001)).toBe('R$ 0,00');
    expect(formatPercentual(-0)).toBe('0,00 %');
    expect(formatPercentual(-0.004)).toBe('0,00 %');
    expect(formatMoeda(-0.01)).toBe('R$ -0,01');
  });

  it('formatPercentual', () => {
    expect(formatPercentual(2)).toBe('2,00 %');
    expect(formatPercentual(0.05)).toBe('0,05 %');
    expect(formatPercentual(undefined)).toBe('-');
  });
});

describe('CEP, telefone e códigos', () => {
  it('formatCep usa a máscara da NT 008 (nn.nnn-nnn)', () => {
    expect(formatCep('65045215')).toBe('65.045-215');
    expect(formatCep('SW1A 1AA')).toBe('SW1A 1AA');
    expect(formatCep(undefined)).toBe('-');
  });

  it('formatTelefone', () => {
    expect(formatTelefone('98981234567')).toBe('(98) 98123-4567');
    expect(formatTelefone('9832221111')).toBe('(98) 3222-1111');
    expect(formatTelefone('5511987654321')).toBe('5511987654321');
    expect(formatTelefone(undefined)).toBe('-');
  });

  it('formatCodTribNac e formatNbs', () => {
    expect(formatCodTribNac('250101')).toBe('25.01.01');
    expect(formatNbs('123456789')).toBe('1.2345.67.89');
    expect(formatNbs(undefined)).toBe('-');
  });
});

describe('truncar', () => {
  it('corta em limite - 3 e acrescenta reticências', () => {
    const sn = 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)';
    expect(truncar(sn, 40)).toBe('Optante - Microempresa ou Empresa de ...');
    expect(truncar('Nenhum', 27)).toBe('Nenhum');
    expect(truncar('x'.repeat(40), 40)).toBe('x'.repeat(40));
  });
});

describe('somar', () => {
  it('ignora ausentes e devolve undefined quando nada existe', () => {
    expect(somar(undefined, undefined)).toBeUndefined();
    expect(somar(30, undefined, 190, 10)).toBe(230);
    expect(somar(0, undefined)).toBe(0);
    expect(somar(0.1, 0.2)).toBe(0.3); // arredonda a 2 casas
  });

  it('nunca devolve zero negativo', () => {
    // toBe usa Object.is: -0 não passaria.
    expect(somar(-0.001)).toBe(0);
    expect(somar(5, -5)).toBe(0);
    expect(somar(-0.004, 0.001)).toBe(0);
  });
});

describe('ufDoCodigoIbge', () => {
  it('deriva a sigla dos dois primeiros dígitos', () => {
    expect(ufDoCodigoIbge('2111300')).toBe('MA');
    expect(ufDoCodigoIbge('3550308')).toBe('SP');
    expect(ufDoCodigoIbge('5300108')).toBe('DF');
    expect(ufDoCodigoIbge('9999999')).toBeUndefined();
    expect(ufDoCodigoIbge(undefined)).toBeUndefined();
  });
});

describe('paraWinAnsi', () => {
  it('troca o que a fonte embutida não codifica', () => {
    expect(paraWinAnsi('Rua Nossa Srª de Fátima — “casa” €')).toBe(
      'Rua Nossa Srª de Fátima — “casa” €',
    );
    expect(paraWinAnsi('a\tb c')).toBe('a b c');
    expect(paraWinAnsi('ok → fim 😀')).toBe('ok ? fim ?');
    expect(paraWinAnsi('a\u0000b\u0007c')).toBe('abc');
    expect(paraWinAnsi('linha 1\nlinha 2')).toBe('linha 1\nlinha 2');
    expect(paraWinAnsi('a\r\nb\rc')).toBe('a\nb\nc');
  });

  it('recompõe acentos decompostos e descarta caracteres de largura zero', () => {
    expect(paraWinAnsi('Jose\u0301 Conceic\u0327a\u0303o')).toBe('José Conceição');
    expect(paraWinAnsi('a\u200bb\ufeffc\u200dd')).toBe('abcd');
  });
});

describe('semQuebras', () => {
  it('junta linhas e espaços repetidos em um espaço', () => {
    expect(semQuebras('  a\r\n\n b \t c ')).toBe('a b c');
  });
});

describe('formatNcm', () => {
  it('mascara os 8 dígitos (nnnn.nn.nn); o resto volta como veio; ausente vira traço', () => {
    expect(formatNcm('94036000')).toBe('9403.60.00');
    expect(formatNcm('9403')).toBe('9403');
    expect(formatNcm(undefined)).toBe('-');
  });
});
