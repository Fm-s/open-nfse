import { LAYOUTS, type Layout } from '../nfse/layout-ids.js';
import { OpenNfseError } from './base.js';

export abstract class ValidationError extends OpenNfseError {}

export class InvalidCpfError extends ValidationError {
  constructor(
    public readonly cpf: string,
    public readonly reason: 'format' | 'check_digit' | 'known_invalid',
  ) {
    const texto = {
      format: 'formato inválido (esperado 11 dígitos sem máscara)',
      check_digit: 'dígitos verificadores não conferem',
      known_invalid: 'sequência repetida inválida',
    }[reason];
    super(`CPF "${cpf}" ${texto}`);
  }
}

export class InvalidCnpjError extends ValidationError {
  constructor(
    public readonly cnpj: string,
    public readonly reason: 'format' | 'check_digit' | 'known_invalid',
  ) {
    const texto = {
      format:
        'formato inválido (esperado 14 caracteres sem máscara: 12 alfanuméricos maiúsculos + 2 dígitos verificadores)',
      check_digit: 'dígitos verificadores não conferem',
      known_invalid: 'sequência repetida inválida',
    }[reason];
    super(`CNPJ "${cnpj}" ${texto}`);
  }
}

export class InvalidCepError extends ValidationError {
  constructor(
    public readonly cep: string,
    public readonly reason: 'format' | 'not_found' | 'api_unavailable',
    detalhe?: string,
  ) {
    const reasonText = {
      format: 'formato inválido (esperado 8 dígitos sem máscara)',
      not_found: 'não encontrado nos Correios',
      api_unavailable: 'API de consulta indisponível',
    }[reason];
    super(`CEP "${cep}" ${reasonText}${detalhe ? `: ${detalhe}` : ''}`);
  }
}

export class InvalidChaveAcessoError extends ValidationError {
  constructor(
    public readonly value: string,
    options?: { cause?: unknown },
  ) {
    super(
      `Chave de acesso inválida: "${value}". Deve conter 50 caracteres no pattern TSChaveNFSe (CNPJ alfanumérico permitido nas posições 7-20) ou na regra de formação de TSIdNFSe (CNPJ alfanumérico nas posições 10-23); as posições 46-49 aceitam letras maiúsculas (código aleatório da chave do release 3 da NT 009) e as demais são numéricas.`,
      options,
    );
  }
}

export class InvalidDpsIdError extends ValidationError {
  constructor(
    public readonly value: string,
    options?: { cause?: unknown },
  ) {
    super(
      `Id do DPS inválido: "${value}". Deve bater com o TSIdDPS do RTC v1.01: "DPS" + 42 caracteres (inscrição federal alfanumérica quando tpInsc=2/CNPJ).`,
      options,
    );
  }
}

export class InvalidXmlError extends ValidationError {
  constructor(detalhe: string, options?: { cause?: unknown }) {
    super(`XML inválido: ${detalhe}`, options);
  }
}

/** Uma violação de XSD individual. */
export interface XsdViolation {
  readonly message: string;
  readonly line?: number;
}

/**
 * Violação de regra de negócio local. Usado para regras que o lib verifica
 * antes de ir para a rede — tipicamente regras enumeradas no Manual do
 * Contribuinte / Anexo I (e.g. E0078: cMotivo=99 exige xMotivo) que evitamos
 * disparar um round-trip inútil + queima de `nDPS`.
 */
export class RuleViolationError extends ValidationError {
  readonly rule: string | undefined;
  constructor(message: string, rule?: string) {
    super(message);
    this.rule = rule;
  }
}

/**
 * Lançado quando um XML falha validação XSD contra a RTC v1.01. Carrega a
 * lista completa de violações detectadas pelo xmllint — útil para mostrar
 * todos os erros de uma vez em vez de só o primeiro.
 */
export class XsdValidationError extends ValidationError {
  readonly violations: readonly XsdViolation[];

  constructor(violations: readonly XsdViolation[], options?: { cause?: unknown }) {
    const first = violations[0];
    const extras = violations.length - 1;
    const sufixo = extras > 0 ? ` (+${extras} violação${extras > 1 ? 'ões' : ''})` : '';
    const base = first ? first.message : 'violação desconhecida';
    super(`Validação XSD falhou: ${base}${sufixo}`, options);
    this.violations = violations;
  }
}

export class InvalidLayoutError extends ValidationError {
  constructor(public readonly received: unknown) {
    super(
      `layout inválido: ${JSON.stringify(received) ?? String(received)} (valores válidos: ${LAYOUTS.map((l) => `"${l}"`).join(', ')})`,
    );
  }
}

/**
 * DPS de um layout entregue a um cliente configurado para outro, ou DPS que
 * carrega um campo exclusivo do outro layout (`field` preenchido — caminho do
 * campo, ex.: `infDPS.valores.vDedRed`; nesse caso `expected === received`).
 * Lançada antes de qualquer consumo de `nDPS` ou envio à rede. O replay também
 * a devolve (sem lançar), num item `still_pending`, para um pedido de evento
 * pendente de outro layout.
 */
export class LayoutMismatchError extends ValidationError {
  readonly expected: Layout;
  readonly received: Layout;
  readonly field?: string;

  constructor(expected: Layout, received: Layout, field?: string) {
    super(
      field !== undefined
        ? `DPS do layout "${received}" contém o campo ${field}, que não existe nesse layout`
        : `Documento do layout "${received}" não é aceito por um cliente configurado com layout "${expected}"`,
    );
    this.expected = expected;
    this.received = received;
    if (field !== undefined) this.field = field;
  }
}
