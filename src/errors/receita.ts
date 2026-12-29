import { TipoAmbiente } from '../ambiente.js';
import { OpenNfseError } from './base.js';

/** Uma única mensagem de processamento retornada pela Receita (código + descrição). */
export interface MensagemProcessamento {
  readonly codigo: string;
  readonly descricao: string;
  readonly complemento?: string;
}

export interface ReceitaRejectionErrorOptions {
  /** Lista de mensagens retornadas. Deve ter ao menos uma entrada. */
  readonly mensagens: readonly MensagemProcessamento[];
  /** Identificador do DPS quando a Receita conseguiu extraí-lo do XML rejeitado. */
  readonly idDps?: string;
  readonly tipoAmbiente?: TipoAmbiente;
  readonly versaoAplicativo?: string;
  readonly dataHoraProcessamento?: Date;
  readonly cause?: unknown;
}

/**
 * Rejeição retornada pela Receita após o processamento de uma DPS, evento ou
 * consulta. Carrega a lista completa de mensagens — quando houver apenas uma,
 * os acessores `codigo`/`descricao`/`complemento` retornam essa entrada.
 *
 * Mensagem formatada por `Error.message`: `Rejeição da Receita [E001]: descrição (+N erros)`.
 */
export class ReceitaRejectionError extends OpenNfseError {
  readonly mensagens: readonly MensagemProcessamento[];
  readonly idDps: string | undefined;
  readonly tipoAmbiente: TipoAmbiente | undefined;
  readonly versaoAplicativo: string | undefined;
  readonly dataHoraProcessamento: Date | undefined;

  constructor(options: ReceitaRejectionErrorOptions) {
    const primeira = options.mensagens[0];
    if (!primeira) {
      throw new Error('ReceitaRejectionError requer ao menos uma mensagem.');
    }
    const extras = options.mensagens.length - 1;
    const sufixo = extras > 0 ? ` (+${extras} erro${extras > 1 ? 's' : ''})` : '';
    super(`Rejeição da Receita [${primeira.codigo}]: ${primeira.descricao}${sufixo}`, {
      cause: options.cause,
    });
    this.mensagens = options.mensagens;
    this.idDps = options.idDps;
    this.tipoAmbiente = options.tipoAmbiente;
    this.versaoAplicativo = options.versaoAplicativo;
    this.dataHoraProcessamento = options.dataHoraProcessamento;
  }

  private get primeira(): MensagemProcessamento {
    // safe: constructor rejects empty arrays
    return this.mensagens[0] as MensagemProcessamento;
  }

  /** Código da primeira mensagem (shortcut para `mensagens[0].codigo`). */
  get codigo(): string {
    return this.primeira.codigo;
  }

  /** Descrição da primeira mensagem (shortcut para `mensagens[0].descricao`). */
  get descricao(): string {
    return this.primeira.descricao;
  }

  /** Complemento da primeira mensagem, se houver. */
  get complemento(): string | undefined {
    return this.primeira.complemento;
  }
}

export interface UnreadableAuthorizedNfseErrorOptions {
  readonly chaveAcesso: string;
  readonly idDps: string;
  /**
   * XML da NFS-e autorizada, quando a lib chegou a obtê-lo. Ausente só na
   * reconciliação do replay quando o `GET /nfse/{chave}` falha de forma
   * permanente depois de o `GET /dps/{id}` confirmar a NFS-e.
   */
  readonly xmlNfse?: string;
  readonly alertas?: readonly MensagemProcessamento[];
  readonly tipoAmbiente?: TipoAmbiente;
  readonly versaoAplicativo?: string;
  readonly dataHoraProcessamento?: Date;
  /** O que impediu a leitura: erro do parser, `LayoutMismatchError`, falha do GET… */
  readonly cause: unknown;
}

/**
 * A Receita **autorizou** a NFS-e (há `chaveAcesso`), mas a lib não conseguiu
 * transformar a resposta no DTO `NFSe` — XML que o parser rejeita, NFS-e de
 * layout diferente do da DPS enviada, ou (na reconciliação do replay) o XML não
 * pôde ser baixado. **Não é uma falha de emissão**: a nota existe e o `nDPS`
 * foi consumido. **Não reemita** — persista `chaveAcesso`/`xmlNfse` e trate o
 * parsing à parte (`fetchByChave(chaveAcesso)` depois de atualizar a lib, por
 * exemplo).
 *
 * Nunca é transiente (`defaultIsTransient` → `false`) e nunca vai para o
 * `RetryStore`: o parsing roda fora do caminho de retry, então nem um
 * `isTransient` custom a classifica. A causa original fica em `cause`.
 */
export class UnreadableAuthorizedNfseError extends OpenNfseError {
  readonly chaveAcesso: string;
  readonly idDps: string;
  readonly xmlNfse: string | undefined;
  readonly alertas: readonly MensagemProcessamento[];
  readonly tipoAmbiente: TipoAmbiente | undefined;
  readonly versaoAplicativo: string | undefined;
  readonly dataHoraProcessamento: Date | undefined;

  constructor(options: UnreadableAuthorizedNfseErrorOptions) {
    const motivo = options.cause instanceof Error ? options.cause.message : String(options.cause);
    super(
      `NFS-e ${options.chaveAcesso} autorizada (DPS ${options.idDps}), mas a resposta não pôde ser interpretada: ${motivo}. Não reemita — a nota existe.`,
      { cause: options.cause },
    );
    this.chaveAcesso = options.chaveAcesso;
    this.idDps = options.idDps;
    this.xmlNfse = options.xmlNfse;
    this.alertas = options.alertas ?? [];
    this.tipoAmbiente = options.tipoAmbiente;
    this.versaoAplicativo = options.versaoAplicativo;
    this.dataHoraProcessamento = options.dataHoraProcessamento;
  }
}

export interface UnreadableRegisteredEventoErrorOptions {
  readonly chaveAcesso: string;
  /** XML do `<evento>` devolvido, quando a lib chegou a decodificá-lo. */
  readonly xmlEvento?: string;
  /** O que impediu a leitura: falha ao decodificar ou erro do parser. */
  readonly cause: unknown;
}

/**
 * A Sefin **registrou** o evento (a resposta traz o `<evento>`), mas a lib não
 * conseguiu interpretá-lo. **Não é uma falha do pedido**: num cancelamento, a
 * NFS-e está cancelada. Não repita — ele voltaria como evento já registrado.
 *
 * É o análogo de {@link UnreadableAuthorizedNfseError} para eventos: nunca é
 * transiente e nunca vai para o `RetryStore`, nem com um `isTransient` custom.
 */
export class UnreadableRegisteredEventoError extends OpenNfseError {
  /** Chave da NFS-e alvo do evento. */
  readonly chaveAcesso: string;
  readonly xmlEvento: string | undefined;

  constructor(options: UnreadableRegisteredEventoErrorOptions) {
    const motivo = options.cause instanceof Error ? options.cause.message : String(options.cause);
    super(
      `Evento da NFS-e ${options.chaveAcesso} registrado, mas a resposta não pôde ser interpretada: ${motivo}. Não repita o pedido — o evento existe.`,
      { cause: options.cause },
    );
    this.chaveAcesso = options.chaveAcesso;
    this.xmlEvento = options.xmlEvento;
  }
}

// ---------------------------------------------------------------------------
// Factories — traduzem corpos brutos do SEFIN Nacional em erros tipados.
// ---------------------------------------------------------------------------

/** Corpo bruto de `POST /nfse` quando a DPS é rejeitada (NFSePostResponseErro). */
export interface RawNfsePostErrorBody {
  readonly tipoAmbiente?: 1 | 2;
  readonly versaoAplicativo?: string;
  readonly dataHoraProcessamento?: string;
  readonly idDPS?: string;
  readonly erros?: ReadonlyArray<Partial<MensagemProcessamento>>;
}

/**
 * Corpo bruto genérico (`ResponseErro`) retornado pelos GETs do SEFIN e pelo
 * `POST /nfse/{chave}/eventos`. O Swagger oficial declara `erro` como objeto
 * único (`MensagemProcessamento`), mas o SEFIN Nacional em produção devolve
 * eventos rejeitados com `erro` como **array** — então aceitamos as duas
 * formas para não perder a mensagem real.
 */
export interface RawResponseErroBody {
  readonly tipoAmbiente?: 1 | 2;
  readonly versaoAplicativo?: string;
  readonly dataHoraProcessamento?: string;
  readonly erro?: Partial<MensagemProcessamento> | ReadonlyArray<Partial<MensagemProcessamento>>;
}

/**
 * Converte o corpo de um `POST /nfse` rejeitado em `ReceitaRejectionError`.
 * Retorna `undefined` se o corpo não carregar nenhuma mensagem reconhecível.
 */
export function receitaRejectionFromPostError(
  body: RawNfsePostErrorBody,
  options?: { cause?: unknown },
): ReceitaRejectionError | undefined {
  const b = body as Record<string, unknown>;
  const erros = (body.erros ?? (b.Erros as typeof body.erros) ?? []) as ReadonlyArray<
    Partial<MensagemProcessamento>
  >;
  const mensagens = erros.flatMap(toMensagem);
  if (mensagens.length === 0) return undefined;
  const tipoAmbiente = toTipoAmbiente(body.tipoAmbiente);
  const dataHora = toDate(body.dataHoraProcessamento);
  return new ReceitaRejectionError({
    mensagens,
    ...(body.idDPS ? { idDps: body.idDPS } : {}),
    ...(tipoAmbiente ? { tipoAmbiente } : {}),
    ...(body.versaoAplicativo ? { versaoAplicativo: body.versaoAplicativo } : {}),
    ...(dataHora ? { dataHoraProcessamento: dataHora } : {}),
    ...(options?.cause !== undefined ? { cause: options.cause } : {}),
  });
}

/**
 * Converte o corpo `ResponseErro` (mensagem única) em `ReceitaRejectionError`.
 * Retorna `undefined` se o corpo não carregar uma mensagem reconhecível.
 */
export function receitaRejectionFromResponseErro(
  body: RawResponseErroBody,
  options?: { cause?: unknown },
): ReceitaRejectionError | undefined {
  const b = body as Record<string, unknown>;
  const erro = body.erro ?? (b.Erro as typeof body.erro);
  // SEFIN devolve `erro` ora como objeto (swagger), ora como array (eventos em
  // produção) — normalizamos pra lista única antes de mapear.
  const erros: ReadonlyArray<Partial<MensagemProcessamento>> = !erro
    ? []
    : Array.isArray(erro)
      ? (erro as ReadonlyArray<Partial<MensagemProcessamento>>)
      : [erro as Partial<MensagemProcessamento>];
  const mensagens = erros.flatMap(toMensagem);
  if (mensagens.length === 0) return undefined;
  const tipoAmbiente = toTipoAmbiente(body.tipoAmbiente);
  const dataHora = toDate(body.dataHoraProcessamento);
  return new ReceitaRejectionError({
    mensagens,
    ...(tipoAmbiente ? { tipoAmbiente } : {}),
    ...(body.versaoAplicativo ? { versaoAplicativo: body.versaoAplicativo } : {}),
    ...(dataHora ? { dataHoraProcessamento: dataHora } : {}),
    ...(options?.cause !== undefined ? { cause: options.cause } : {}),
  });
}

function pickStr(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return undefined;
}

function toMensagem(raw: Partial<MensagemProcessamento> | undefined): MensagemProcessamento[] {
  if (!raw) return [];
  const r = raw as Record<string, unknown>;
  const codigo = pickStr(r, 'codigo', 'Codigo');
  const descricao = pickStr(r, 'descricao', 'Descricao');
  if (!codigo && !descricao) return [];
  const complemento = pickStr(r, 'complemento', 'Complemento');
  return [
    {
      codigo: codigo ?? 'UNKNOWN',
      descricao: descricao ?? '(sem descrição)',
      ...(complemento ? { complemento } : {}),
    },
  ];
}

function toTipoAmbiente(v: 1 | 2 | undefined): TipoAmbiente | undefined {
  if (v === 1) return TipoAmbiente.Producao;
  if (v === 2) return TipoAmbiente.Homologacao;
  return undefined;
}

function toDate(v: string | undefined): Date | undefined {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
