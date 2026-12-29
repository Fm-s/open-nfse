import { OpenNfseError } from '../errors/base.js';
import { ValidationError } from '../errors/validation.js';
import type { Layout } from '../nfse/layout.js';

/** Tipo do item pendente — roteia o replay pro endpoint certo. */
export type PendingEventKind =
  | 'emission'
  | 'cancelamento_simples'
  | 'cancelamento_por_substituicao'
  | 'rollback_cancelamento';

interface PendingBase {
  /** Chave estável de deduplicação no store. */
  readonly id: string;
  /**
   * Layout do documento/cliente que gerou o pendente. Preenchido nas entradas
   * novas; **ausente** em entradas persistidas antes do suporte a layouts
   * (≤ 0.11). O replay re-POSTa o XML assinado como está (não converte); uma
   * emissão de layout diferente do cliente gera `warn`
   * `nfse.replay.layout_divergente`. Drene o store antes de trocar de layout.
   */
  readonly layout?: Layout;
  /**
   * XML **assinado** (XMLDSig) pronto para re-POST sem re-assinatura.
   * `replayPendingEvents` envia este XML diretamente ao SEFIN; persistir
   * XML sem assinatura causa rejeição imediata na retentativa. O re-POST
   * reusa o mesmo `infDPS.Id` (emissão) / `chave + tipoEvento` (eventos),
   * então não gera documento novo. Uma emissão que o SEFIN já autorizou volta
   * como rejeição (E0014; E1235 após virada de layout) — o replay a
   * reconcilia via `GET /dps/{id}` antes de descartar a entrada.
   */
  readonly xmlAssinado: string;
  readonly firstAttemptAt: Date;
  readonly lastAttemptAt: Date;
  /**
   * Earliest moment this entry is eligible for replay. When set,
   * `replayPendingEvents` skips entries with `notBefore > now`.
   * Populated from `RetryPolicy.computeNotBefore` (e.g., respecting a
   * 429 / 503 `Retry-After` header). `undefined` means the entry is
   * eligible on the next replay tick — current behavior for all entries
   * created before this field existed.
   */
  readonly notBefore?: Date;
  /**
   * Number of attempts made so far (including the one that just failed).
   * `1` after the first persist, `2` after the first replay attempt, etc.
   * Passed to `RetryPolicy.computeNotBefore` via `RetryContext.attempt`
   * so custom policies can implement attempt-based backoff (exponential,
   * linear, etc.). `undefined` is treated as `1` for entries persisted
   * before this field existed.
   */
  readonly attempts?: number;
  readonly lastError: {
    readonly message: string;
    readonly errorName: string;
    readonly transient: boolean;
  };
}

/**
 * Emissão pendente. O replay re-POSTa o XML com o mesmo `infDPS.Id`; numa
 * rejeição permanente, consulta `GET /dps/{idDps}` para saber se a NFS-e já
 * existe antes de remover a entrada.
 */
export interface PendingEmission extends PendingBase {
  readonly kind: 'emission';
  /** `infDPS.Id` (45 chars). Usado na reconciliação via `GET /dps/{id}`. */
  readonly idDps: string;
  /** CNPJ do emitente, para introspecção/filtros. */
  readonly emitenteCnpj: string;
  readonly serie: string;
  readonly nDPS: string;
}

/** Evento de cancelamento/substituição pendente. */
export interface PendingEventoCancelamento extends PendingBase {
  readonly kind: 'cancelamento_simples' | 'cancelamento_por_substituicao' | 'rollback_cancelamento';
  /** Chave da NFS-e alvo do evento. */
  readonly chaveNfse: string;
  /** Chave da NFS-e substituta — apenas para 105102. */
  readonly chaveSubstituta?: string;
  readonly tipoEvento: string;
  readonly cMotivo: string;
  readonly xMotivo?: string;
}

export type PendingEvent = PendingEmission | PendingEventoCancelamento;

/**
 * Persistência dos pendentes. A lib fornece uma implementação em memória
 * (`createInMemoryRetryStore`); produção implementa contra seu banco.
 *
 * Operações devem ser **idempotentes** — `save` com mesmo `id` sobrescreve,
 * `delete` com id inexistente não lança.
 *
 * **Contrato de tipos:** ao serializar para banco/JSON, lembre de
 * re-hidratar os campos `Date` (`firstAttemptAt`, `lastAttemptAt`,
 * `notBefore`) na volta de `list()`. A lib compara `notBefore > now`
 * onde `now` é um `Date`; uma string ISO no lugar daria coerção JS
 * imprevisível. Se você persiste em SQL/MongoDB, retorne `Date` objects
 * (não strings) do método `list`.
 */
export interface RetryStore {
  save(entry: PendingEvent): Promise<void>;
  list(): Promise<readonly PendingEvent[]>;
  delete(id: string): Promise<void>;
}

/**
 * Falha transiente sem `RetryStore` configurado. A operação **pode ter chegado
 * à Sefin**: `pending` traz o que seria gravado (`idDps`/`nDPS` ou a chave, e o
 * XML assinado) e `cause` a falha original. Guarde `pending` ou confira com
 * `fetchDpsStatus(idDps)` antes de reemitir.
 */
export class MissingRetryStoreError extends ValidationError {
  readonly pending: PendingEvent | undefined;

  constructor(options?: { readonly pending?: PendingEvent; readonly cause?: unknown }) {
    super(
      'Falha transiente (rede, timeout, 429, 5xx) detectada mas nenhum RetryStore foi configurado — ' +
        'passe `retryStore` no NfseClient config (ou direto no método de evento) para que a lib possa persistir o pendente e retentá-lo via replayPendingEvents().',
      options?.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.pending = options?.pending;
  }
}

/**
 * Falha transiente cujo pendente **não pôde ser gravado**: `RetryStore.save`
 * lançou. A operação pode ter chegado à Sefin e não será retentada sozinha.
 * Grave `pending` assim que o store voltar (`store.save(err.pending)`) para que
 * `replayPendingEvents` a resolva; não reemita antes disso.
 */
export class RetryStoreSaveError extends OpenNfseError {
  /** O que deveria ter sido gravado, com o XML assinado. */
  readonly pending: PendingEvent;
  /** A falha transiente do envio. O erro do store fica em `cause`. */
  readonly originalError: Error;

  constructor(options: {
    readonly pending: PendingEvent;
    readonly originalError: Error;
    readonly cause: unknown;
  }) {
    const motivo = options.cause instanceof Error ? options.cause.message : String(options.cause);
    super(
      `Falha transiente (${options.originalError.message}) e o RetryStore não gravou o pendente ${options.pending.id}: ${motivo}. A operação pode ter chegado à Sefin — grave \`pending\` antes de repetir.`,
      { cause: options.cause },
    );
    this.pending = options.pending;
    this.originalError = options.originalError;
  }
}

/**
 * Grava o pendente de uma falha transiente. Sem store, ou com o store falhando,
 * o erro lançado carrega o pendente: sem ele o chamador não saberia qual DPS ou
 * evento foi enviado.
 *
 * @internal
 */
export async function salvarPendente(
  store: RetryStore | undefined,
  pending: PendingEvent,
  originalError: Error,
): Promise<void> {
  if (!store) throw new MissingRetryStoreError({ pending, cause: originalError });
  try {
    await store.save(pending);
  } catch (cause) {
    throw new RetryStoreSaveError({ pending, originalError, cause });
  }
}

/** Store em memória — testes e demos. Não sobrevive restart. */
export function createInMemoryRetryStore(): RetryStore {
  const map = new Map<string, PendingEvent>();
  return {
    async save(entry) {
      map.set(entry.id, entry);
    },
    async list() {
      return Array.from(map.values());
    },
    async delete(id) {
      map.delete(id);
    },
  };
}

/**
 * Id estável para evento (cancelamento/substituição). Inclui `kind` para
 * que operações distintas sobre a **mesma** NFS-e e tipo de evento não
 * colidam no store: um cancelamento manual (`cancelamento_simples`) e um
 * rollback automático de substituição (`rollback_cancelamento`) compartilham
 * `chaveNfse` + `tipoEvento` `101101`, mas carregam XML assinado / `xMotivo`
 * distintos. Sem o `kind` na chave, o `save` (last-writer-wins) descartaria
 * silenciosamente um dos dois e o replay só veria o sobrevivente.
 *
 * Observação: a SEFIN deduplica server-side por `(chave, tipoEvento)` (Anexo
 * II SEFIN_ADN v1.00-20251226, sem `nPedRegEvento`); a chave do store é
 * intencionalmente mais granular para preservar ambos os pendentes locais.
 */
export function pendingEventId(
  chaveNfse: string,
  tipoEvento: string,
  kind: Exclude<PendingEventKind, 'emission'>,
): string {
  return `${chaveNfse}:${tipoEvento}:${kind}`;
}

/** Id estável para emissão. O `idDps` já é único por natureza. */
export function pendingEmissionId(idDps: string): string {
  return `emission:${idDps}`;
}

// Type guards para discriminar em replay.
export function isPendingEmission(p: PendingEvent): p is PendingEmission {
  return p.kind === 'emission';
}
export function isPendingEventoCancelamento(p: PendingEvent): p is PendingEventoCancelamento {
  return p.kind !== 'emission';
}
