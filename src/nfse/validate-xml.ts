import { XsdValidationError, type XsdViolation } from '../errors/validation.js';
import { RTC_SCHEMAS } from './_rtc-schemas.generated.js';
import { assertLayout, type Layout } from './layout.js';

// Prefixo do XSD raiz de cada documento. O sufixo de versão varia por bundle
// (`DPS_v1.01.xsd` no nt004, `DPS_v1.02.xsd` no nt009), então o arquivo é
// localizado pelo prefixo dentro do bundle do layout.
const DPS_SCHEMA_PREFIX = 'DPS_v';
const PED_REG_EVENTO_SCHEMA_PREFIX = 'pedRegEvento_v';
const EVENTO_SCHEMA_PREFIX = 'evento_v';

export interface ValidateDpsXmlOptions {
  /** Leiaute (bundle XSD) contra o qual validar: `'nt004'` (produção) ou `'nt009'`. Obrigatório. */
  readonly layout: Layout;
  /**
   * Quando `false`, retorna a lista de violações ao invés de lançar.
   * Útil para coletar todos os erros de uma DPS antes de decidir o que fazer.
   * Default: `true` (lança `XsdValidationError` se inválido).
   */
  readonly throwOnInvalid?: boolean;
}

export interface ValidateDpsXmlResult {
  readonly valid: boolean;
  readonly violations: readonly XsdViolation[];
}

/**
 * Valida um XML de DPS contra o schema RTC do `layout` informado (v1.01 no `nt004`, v1.02 no `nt009`) usando libxml2 (via WASM).
 *
 * Por default lança `XsdValidationError` se inválido. Passe `throwOnInvalid: false`
 * para obter `{ valid, violations }` sem lançar.
 *
 * **Nota**: a primeira chamada carrega o runtime WASM do libxml2 (~1 MB). As
 * chamadas seguintes reusam o runtime, então em cargas repetitivas (emissão em
 * lote) a amortização é quase imediata.
 */
export async function validateDpsXml(
  xml: string,
  options: { layout: Layout; throwOnInvalid?: true },
): Promise<undefined>;
export async function validateDpsXml(
  xml: string,
  options: { layout: Layout; throwOnInvalid: false },
): Promise<ValidateDpsXmlResult>;
export async function validateDpsXml(
  xml: string,
  options: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  return validateAgainst(xml, DPS_SCHEMA_PREFIX, 'dps.xml', options);
}

/**
 * Valida um XML de pedRegEvento (cancelamento/substituição/etc, 101101/105102/...)
 * contra o schema RTC do `layout`. Mesmo contrato de `validateDpsXml`.
 */
export async function validatePedRegEventoXml(
  xml: string,
  options: { layout: Layout; throwOnInvalid?: true },
): Promise<undefined>;
export async function validatePedRegEventoXml(
  xml: string,
  options: { layout: Layout; throwOnInvalid: false },
): Promise<ValidateDpsXmlResult>;
export async function validatePedRegEventoXml(
  xml: string,
  options: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  return validateAgainst(xml, PED_REG_EVENTO_SCHEMA_PREFIX, 'pedRegEvento.xml', options);
}

/**
 * Valida um XML de `<evento>` (a resposta da Sefin que envelopa o
 * pedRegEvento + metadados de processamento) contra o schema RTC do `layout`.
 */
export async function validateEventoXml(
  xml: string,
  options: { layout: Layout; throwOnInvalid?: true },
): Promise<undefined>;
export async function validateEventoXml(
  xml: string,
  options: { layout: Layout; throwOnInvalid: false },
): Promise<ValidateDpsXmlResult>;
export async function validateEventoXml(
  xml: string,
  options: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  return validateAgainst(xml, EVENTO_SCHEMA_PREFIX, 'evento.xml', options);
}

async function validateAgainst(
  xml: string,
  mainSchemaPrefix: string,
  xmlLabel: string,
  options: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  const layout = assertLayout(options?.layout);
  const throwOnInvalid = options.throwOnInvalid ?? true;
  const result = await runValidation(xml, mainSchemaPrefix, xmlLabel, layout);

  if (result.valid) {
    return throwOnInvalid ? undefined : result;
  }
  if (throwOnInvalid) {
    throw new XsdValidationError(result.violations);
  }
  return result;
}

async function runValidation(
  xml: string,
  mainSchemaPrefix: string,
  xmlLabel: string,
  layout: Layout,
): Promise<ValidateDpsXmlResult> {
  const schemas = RTC_SCHEMAS[layout];
  const { validateXML } = await import('xmllint-wasm');

  const main = schemas.find((s) => s.fileName.startsWith(mainSchemaPrefix));
  if (!main) {
    throw new Error(
      `schema principal ${mainSchemaPrefix}*.xsd ausente nos bundled XSDs do layout ${layout}.`,
    );
  }
  const preload = schemas
    .filter((s) => s !== main)
    .map((s) => ({
      fileName: s.fileName,
      contents: s.contents,
    }));

  const out = await validateXML({
    xml: [{ fileName: xmlLabel, contents: xml }],
    schema: [{ fileName: main.fileName, contents: main.contents }],
    preload,
  });

  const violations: XsdViolation[] = (out.errors ?? []).map((e) => {
    const line = typeof e.loc?.lineNumber === 'number' ? e.loc.lineNumber : undefined;
    return line !== undefined
      ? { message: e.message ?? e.rawMessage ?? 'violação desconhecida', line }
      : { message: e.message ?? e.rawMessage ?? 'violação desconhecida' };
  });

  return { valid: out.valid, violations };
}
