import { ValidationError } from '../errors/validation.js';
import { assertLayout, type Layout } from '../nfse/layout.js';

/**
 * Per Anexo II do SEFIN_ADN: `PRE` + chave(50) + tipoEvento(6) = 59 chars.
 * O pattern do `TSIdPedRegEvt` muda com o layout:
 *
 * - `nt004` (bundle 20260727, CNPJ alfanumérico):
 *   `PRE[0-9]{8}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{33}` — na chave, posições 1–8
 *   = cMun+ambGer, 9 = tpInsc (1=CPF, 2=CNPJ), 10–23 = inscrição federal
 *   (alfanumérica quando CNPJ), 24–50 numéricas.
 * - `nt009` (bundle 20261208, versão 1.02):
 *   `PRE[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9][0-9]{6}` — a chave do
 *   release 3 leva a série da DPS (41–45) e um código aleatório alfanumérico
 *   (46–49) antes do DV; chaves antigas (só dígitos nessas posições) continuam
 *   casando.
 *
 * **Mudança breaking vs RTC v1.01 original**: o `nPedRegEvento` (3 dígitos)
 * foi removido tanto da composição do `Id` quanto do corpo de `infPedReg`.
 * Manter o formato antigo causa rejeição E1235 ("Falha no esquema XML do
 * DF-e — The Pattern constraint failed") em produção.
 */
export interface BuildEventoPedidoIdParams {
  /** Layout do pedido (define o pattern do `TSIdPedRegEvt`). Obrigatório. */
  readonly layout: Layout;
  readonly chaveAcesso: string;
  readonly tipoEvento: string;
}

export class InvalidEventoPedidoIdParamError extends ValidationError {
  constructor(
    public readonly field: keyof BuildEventoPedidoIdParams,
    public readonly value: string,
    detail: string,
  ) {
    super(`Parâmetro inválido para ID do pedido de evento (${field}="${value}"): ${detail}`);
  }
}

// Derivado do TSIdPedRegEvt de cada layout: a chave embutida no Id precisa
// casar com este recorte (o Id composto é validado pelo XSD do pedRegEvento
// na Sefin).
const REGEX_CHAVE: Readonly<Record<Layout, RegExp>> = {
  nt004: /^[0-9]{8}(?:1[0-9]{14}|2[0-9A-Z]{14})[0-9]{27}$/,
  nt009: /^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/,
};
const DETALHE_CHAVE: Readonly<Record<Layout, string>> = {
  nt004:
    'deve conter 50 caracteres no formato da chave de acesso da versão 1.01 (posição 9 = tpInsc 1|2; inscrição federal alfanumérica apenas quando tpInsc=2; posições 24–50 numéricas). Uma chave do release 3 da NT 009, com letras nas posições 46–49, só é aceita no layout nt009.',
  nt009:
    'deve conter 50 caracteres no formato da chave de acesso da versão 1.02 (inscrição federal nas posições 10–23; código aleatório alfanumérico nas posições 46–49).',
};
const REGEX_TIPO_EVENTO = /^\d{6}$/;

export function buildEventoPedidoId(params: BuildEventoPedidoIdParams): string {
  const { chaveAcesso, tipoEvento } = params;
  const layout = assertLayout((params as { readonly layout?: unknown }).layout);
  if (typeof chaveAcesso !== 'string' || !REGEX_CHAVE[layout].test(chaveAcesso)) {
    throw new InvalidEventoPedidoIdParamError(
      'chaveAcesso',
      String(chaveAcesso),
      DETALHE_CHAVE[layout],
    );
  }
  if (!REGEX_TIPO_EVENTO.test(tipoEvento)) {
    throw new InvalidEventoPedidoIdParamError(
      'tipoEvento',
      tipoEvento,
      'deve conter exatamente 6 dígitos.',
    );
  }
  return `PRE${chaveAcesso}${tipoEvento}`;
}
