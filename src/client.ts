import { Agent, type Dispatcher } from 'undici/index.js';
import {
  type Ambiente,
  type AmbienteEndpoints,
  endpointsDoLayout,
  mesmaSefinEntreLayouts,
  tpAmbDoAmbiente,
} from './ambiente.js';
import type { CepValidator } from './cep/types.js';
import { normalizeProvider } from './certificate/provider.js';
import type { A1Certificate, CertificateInput, CertificateProvider } from './certificate/types.js';
import { type GerarDanfseOptions, gerarDanfse as gerarDanfseLocal } from './danfse/gerar.js';
import { fetchByNsu as fetchByNsuInternal } from './dfe/fetch-by-nsu.js';
import type { FetchByNsuOptions, NsuQueryResult } from './dfe/types.js';
import { OpenNfseError } from './errors/base.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from './errors/http.js';
import {
  UnreadableAuthorizedNfseError,
  UnreadableRegisteredEventoError,
} from './errors/receita.js';
import { LayoutMismatchError } from './errors/validation.js';
import {
  type CancelarParams,
  type CancelarResult,
  cancelar as cancelarInternal,
  type SubstituirParams,
  type SubstituirResult,
  substituir as substituirInternal,
} from './eventos/cancelar.js';
import type { EventoResult } from './eventos/post-evento.js';
import { postEvento } from './eventos/post-evento.js';
import { signPedRegEventoXml } from './eventos/sign-event.js';
import { HttpClient } from './http/client.js';
import { type Logger, makeSafeLogger, noopLogger } from './logging.js';
import { type BuildDpsParams, buildDpsParaEmitir } from './nfse/build-dps.js';
import type { DpsFor, NFSe } from './nfse/domain.js';
import type { DpsCounter } from './nfse/dps-counter.js';
import {
  type DpsDryRunResult,
  type EmitirParams,
  type EmitirResult,
  type EmitLoteOptions,
  type EmitLoteResult,
  type EmitOptions,
  embeddedDpsMatches,
  emitDpsPronta as emitDpsProntaInternal,
  emitMany as emitManyInternal,
  emitSeguro,
  fetchEmissionByDpsStatus,
  logUnreadableAuthorizedNfse,
  type NfseEmitResult,
  replayEmission,
  unreadableAuthorizedNfse,
} from './nfse/emit.js';
import { fetchByChave as fetchByChaveInternal } from './nfse/fetch-by-chave.js';
import {
  type DpsStatusResult,
  existsDpsStatus as existsDpsStatusInternal,
  fetchDpsStatus as fetchDpsStatusInternal,
} from './nfse/fetch-dps-status.js';
import { assertLayout, assertParamsLayout, assertSameLayout, type Layout } from './nfse/layout.js';
import { LAYOUTS, VERSAO_DO_LAYOUT } from './nfse/layout-ids.js';
import type { NfseQueryResult } from './nfse/types.js';
import {
  createInMemoryParametrosCache,
  type ParametrosCache,
} from './parametros-municipais/cache.js';
import {
  type ConsultaOptions,
  fetchAliquota,
  fetchBeneficio,
  fetchConvenio,
  fetchHistoricoAliquotas,
  fetchRegimesEspeciais,
  fetchRetencoes,
} from './parametros-municipais/fetch.js';
import type {
  ConsultaAliquotasResult,
  ConsultaBeneficioResult,
  ConsultaConvenioResult,
  ConsultaRegimesEspeciaisResult,
  ConsultaRetencoesResult,
} from './parametros-municipais/types.js';
import { createDefaultRetryPolicy, makeSafePolicy, type RetryPolicy } from './retry/policy.js';
import {
  isPendingEmission,
  type PendingEmission,
  type PendingEvent,
  type RetryStore,
} from './retry/store.js';
import { defaultIsTransient } from './retry/transient.js';

/**
 * Resultado de cada entrada em `replayPendingEvents`.
 *
 * - `success` — evento aceito.
 * - `success_unreadable` — evento **registrado** cuja resposta não pôde ser
 *   interpretada; `error` (`UnreadableRegisteredEventoError`) carrega
 *   `chaveAcesso`/`xmlEvento`. A entrada sai do store. Não repita o pedido.
 * - `success_emission` — emissão autorizada. Com `reconciledFrom` preenchido,
 *   o re-POST foi rejeitado de forma permanente (ex.: E0014 — série/número já
 *   existe; E1235 — schema, após a virada de layout), mas `GET /dps/{id}`
 *   confirmou que a DPS **já tinha** virado NFS-e; `emission` foi montado a
 *   partir de `GET /nfse/{chave}` (`alertas` vazio). `reconciledFrom` é a
 *   rejeição do re-POST.
 * - `success_emission_unreadable` — NFS-e **autorizada** cuja resposta não pôde
 *   ser interpretada; `error` (`UnreadableAuthorizedNfseError`) carrega
 *   `chaveAcesso`/`idDps`/`xmlNfse`. A entrada sai do store. Não reemita.
 * - `still_pending` — falha transiente do re-POST, ou reconciliação que não
 *   pôde decidir se a DPS virou NFS-e (qualquer falha de `GET /dps/{id}` que
 *   não seja 404: transiente ou resposta malformada logam
 *   `nfse.replay.reconcile_pending`, 401/403/400 logam
 *   `nfse.replay.reconcile_failed`); a entrada fica no store. Também: evento
 *   recusado com 401/403 (`nfse.replay.evento_nao_autorizado`) — o problema é
 *   de acesso, não do pedido —, evento cuja `versao` é a do outro layout (não é
 *   reenviado; `error` é `LayoutMismatchError`) e emissão de outro layout numa
 *   Sefin que não é a dela. Nesses dois últimos casos a entrada não é regravada.
 * - `failed_permanent` — rejeição permanente e nenhuma NFS-e gerada a partir
 *   da DPS (`GET /dps/{id}` → 404), ou a NFS-e achada nasceu de **outra** DPS
 *   com o mesmo `infDPS.Id` (colisão de numeração; logada em
 *   `nfse.replay.reconcile_mismatch`). A entrada sai do store; `error` é a
 *   rejeição do re-POST.
 *
 * `storeError` vem preenchido quando o `RetryStore` falhou ao gravar ou remover
 * a entrada (log `nfse.replay.store_error`). O `status` continua valendo; o que
 * ficou desatualizado foi o store. Numa entrada já resolvida, remova-a com
 * `store.delete(id)` — senão a próxima varredura a reenvia.
 */
export type ReplayItem = {
  readonly id: string;
  /** Falha do `RetryStore` ao gravar/remover esta entrada; não altera o `status`. */
  readonly storeError?: Error;
} & (
  | { readonly status: 'success'; readonly evento: EventoResult }
  | {
      readonly status: 'success_unreadable';
      readonly error: UnreadableRegisteredEventoError;
    }
  | {
      readonly status: 'success_emission';
      readonly emission: NfseEmitResult;
      /** Rejeição permanente do re-POST que disparou a reconciliação via `GET /dps/{id}`. */
      readonly reconciledFrom?: Error;
    }
  | {
      readonly status: 'success_emission_unreadable';
      readonly error: UnreadableAuthorizedNfseError;
    }
  | { readonly status: 'still_pending'; readonly error: Error }
  | { readonly status: 'failed_permanent'; readonly error: Error }
);

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function dropInternal(r: EventoResult & { xmlAssinado: string }): EventoResult {
  const { xmlAssinado: _drop, ...rest } = r;
  void _drop;
  return rest;
}

function isRetryableError(err: Error): boolean {
  return defaultIsTransient(err);
}

/** Atributo `versao` do elemento raiz de um XML pendente (`DPS` ou `pedRegEvento`). */
const VERSAO_RAIZ_RE = /<(?:DPS|pedRegEvento)\b[^>]*?\bversao="([^"]*)"/;

/**
 * Layout de uma emissão pendente: o `layout` gravado (0.12+) ou, em entradas
 * antigas sem o campo, o do XML — mesma regra do parser (`infDPS/finNFSe` só
 * existe no `nt009`).
 */
function layoutDaEmissaoPendente(entry: PendingEmission): Layout {
  if (entry.layout !== undefined) return entry.layout;
  return /<finNFSe>/.test(entry.xmlAssinado) ? 'nt009' : 'nt004';
}

/**
 * Layout de um pedido de evento pendente, pela `versao` do XML assinado
 * (`undefined` se a versão não for de nenhum layout). Vale também para
 * entradas antigas sem `layout`, e é a `versao` que a Sefin confere no schema.
 */
function layoutDoPedidoPendente(xml: string): Layout | undefined {
  const versao = VERSAO_RAIZ_RE.exec(xml)?.[1];
  return LAYOUTS.find((l) => VERSAO_DO_LAYOUT[l] === versao);
}

/**
 * Detecta se um XML de evento já foi assinado. Usado em
 * `replayPendingEvents` para resgatar entradas legadas — a v0.7.2/v0.7.3
 * persistia eventos sem assinatura no caminho transiente (bug corrigido
 * em 0.8.0); detectamos e re-assinamos antes do POST para não perder a
 * operação.
 *
 * A detecção checa **três marcadores XMLDSig independentes** para
 * minimizar falso-positivos em dados controlados pelo usuário (xMotivo,
 * por exemplo). Falso-positivo aqui significa "POSTar XML não-assinado
 * achando que está assinado" → SEFIN rejeita → entrada deletada → perda
 * da operação. Vale ser conservador.
 */
function isEventoXmlSigned(xml: string | undefined | null): boolean {
  if (typeof xml !== 'string' || xml.length === 0) return false;
  return (
    xml.includes('http://www.w3.org/2000/09/xmldsig#') &&
    xml.includes('<SignatureValue>') &&
    xml.includes('<X509Certificate>')
  );
}

export interface EmitenteConfig {
  /** CNPJ do emitente (14 caracteres sem máscara; alfanumérico maiúsculo aceito — IN RFB nº 2.229/2024). */
  readonly cnpj: string;
  /** Inscrição Municipal no município emissor. */
  readonly inscricaoMunicipal: string;
  /** Código IBGE do município emissor (7 dígitos). Ex.: `2111300` = São Luís/MA, `3550308` = São Paulo/SP. */
  readonly codigoMunicipio: string;
}

export interface NfseClientConfig<L extends Layout = Layout> {
  /**
   * Layout (leiaute) das DPS que este cliente emite: `'nt004'` (produção) ou
   * `'nt009'` (NT 009). **Obrigatório, sem default.** Tipa os métodos de
   * emissão (`emitir`, `emitirDpsPronta`, `emitirEmLote`, `substituir`) —
   * uma DPS de outro layout não compila, e em runtime (chamador JS) lança
   * `LayoutMismatchError` antes de consumir `nDPS` ou tocar a rede. Os métodos
   * de leitura aceitam documentos de qualquer layout.
   */
  readonly layout: L;
  /**
   * Ambiente (Produção ou Produção Restrita). Junto com o `layout`, define os
   * endpoints: em Produção, o `nt009` (NT 009, versão 1.02 dos leiautes) emite
   * na Sefin Nacional da versão 1.02 (`https://sefin.nfse.gov.br/v2`) e o
   * `nt004` segue na atual (versão 1.01, `…/SefinNacional`), que continua no
   * ar durante a transição. Cada Sefin só aceita a versão dela. O ADN para
   * contribuintes (`fetchByNsu`) e os parâmetros municipais são os mesmos nos
   * dois layouts; em Produção Restrita os dois layouts usam os mesmos hosts.
   */
  readonly ambiente: Ambiente;
  /**
   * Sobrescreve URLs base do ambiente/layout (`sefin`, `adn`,
   * `parametrosMunicipais`) — só as informadas; `undefined` ou string vazia
   * contam como campo omitido. Normalmente omitido: serve para apontar o
   * cliente para um proxy ou para um endereço que o Portal publique antes de
   * um release da lib.
   */
  readonly endpoints?: Partial<AmbienteEndpoints>;
  readonly certificado: CertificateInput;
  readonly emitente?: EmitenteConfig;
  readonly timeoutMs?: number;
  readonly logger?: Logger;
  /**
   * Advanced / testing hook. When set, used as the HTTP dispatcher instead of
   * building an mTLS Agent from `certificado` (e.g. pass undici's `MockAgent`).
   * Normal consumers should never need this. Under Bun, build it from
   * `undici/index.js`: the bare `undici` specifier is Bun's built-in stub,
   * which ignores the dispatcher.
   */
  readonly dispatcher?: Dispatcher;
  /**
   * Validador de CEP usado nas emissões deste cliente. Se omitido, a lib usa
   * o `createViaCepValidator()` internamente (consulta viacep.com.br com
   * cache em memória). Passe um custom para trocar o provedor (BrasilAPI,
   * banco local, mock em tests).
   */
  readonly cepValidator?: CepValidator;
  /**
   * Store para eventos pendentes de retry. Necessário para `emitir()` e
   * `substituir()` persistirem falhas transientes/rollbacks. Se omitido, a lib
   * lança `MissingRetryStoreError` quando o caminho transiente é acionado; se o
   * `save` falhar, `RetryStoreSaveError`. Os dois carregam o `pending`.
   */
  readonly retryStore?: RetryStore;
  /**
   * Provedor atômico do próximo `nDPS`. Obrigatório para `emitir(params)` —
   * o novo fluxo consulta esse provider depois das validações offline
   * passarem. `emitirDpsPronta(dps)` não usa.
   */
  readonly dpsCounter?: DpsCounter;
  /**
   * Cache opcional para respostas da API de Parâmetros Municipais. Se omitido
   * e `useCache` não for `false` em cada chamada, a lib usa um
   * `createInMemoryParametrosCache()` implícito. Para cache compartilhada
   * entre processos, passe uma impl de Redis/Memcached.
   */
  readonly parametrosCache?: ParametrosCache;
  /**
   * Política de retry — decide o `notBefore` para cada erro transiente
   * (respeitando `Retry-After` quando o servidor envia). Se omitida, a
   * lib usa `createDefaultRetryPolicy()` (default 60s para 429/503 sem
   * header, cap de 1h para valores absurdos).
   */
  readonly retryPolicy?: RetryPolicy;
}

export interface FetchByNsuParams extends FetchByNsuOptions {
  readonly ultimoNsu: number;
}

interface ClientState {
  readonly dispatcher: Dispatcher;
  readonly sefin: HttpClient;
  readonly adn: HttpClient;
  readonly parametros: HttpClient;
  readonly ownsDispatcher: boolean;
  readonly certificate: A1Certificate;
}

export class NfseClient<L extends Layout = Layout> {
  /** Layout configurado (ver `NfseClientConfig.layout`). */
  readonly layout: L;
  private readonly ambiente: Ambiente;
  private readonly endpoints: AmbienteEndpoints;
  private readonly provider: CertificateProvider;
  private readonly timeoutMs: number;
  private readonly logger: Logger;
  private readonly dispatcherOverride: Dispatcher | undefined;
  private readonly cepValidator: CepValidator | undefined;
  private readonly retryStore: RetryStore | undefined;
  private readonly dpsCounter: DpsCounter | undefined;
  private readonly parametrosCache: ParametrosCache;
  private readonly retryPolicy: RetryPolicy;
  private state: ClientState | null = null;
  private statePromise: Promise<ClientState> | null = null;
  private closed = false;

  constructor(config: NfseClientConfig<L>) {
    // Chamadores JS podem omitir ou errar o layout — falha cedo, no construtor.
    this.layout = assertLayout(config.layout) as L;
    this.ambiente = config.ambiente;
    this.endpoints = endpointsDoLayout(config.ambiente, this.layout, config.endpoints);
    this.provider = normalizeProvider(config.certificado);
    this.timeoutMs = config.timeoutMs ?? 60_000;
    this.logger = config.logger ? makeSafeLogger(config.logger) : noopLogger;
    this.dispatcherOverride = config.dispatcher;
    this.cepValidator = config.cepValidator;
    this.retryStore = config.retryStore;
    this.dpsCounter = config.dpsCounter;
    this.parametrosCache = config.parametrosCache ?? createInMemoryParametrosCache();
    // Wrap defensively so a buggy custom policy can't mask the original
    // fiscal error in catch paths. See makeSafePolicy + RetryPolicy contract.
    this.retryPolicy = makeSafePolicy(
      config.retryPolicy ?? createDefaultRetryPolicy(),
      this.logger,
    );
  }

  async fetchByChave(chaveAcesso: string): Promise<NfseQueryResult> {
    const state = await this.ensureState();
    return fetchByChaveInternal(state.sefin, chaveAcesso, this.logger);
  }

  /**
   * `GET /dps/{id}` — consulta a chave de acesso da NFS-e a partir de um
   * `infDPS.Id`. Uso primário: **reconciliação pós-timeout**. Quando um
   * `emitir()` não retornou (processo morreu, timeout, crash), mas você tem o
   * `idDps` persistido, essa chamada revela se a Receita chegou a gerar a
   * NFS-e — evita reemissão duplicada.
   *
   * Lança `NotFoundError` se nenhuma NFS-e foi gerada a partir desse idDps
   * (resposta 404 do SEFIN).
   */
  async fetchDpsStatus(idDps: string): Promise<DpsStatusResult> {
    const state = await this.ensureState();
    return fetchDpsStatusInternal(state.sefin, idDps);
  }

  /**
   * `HEAD /dps/{id}` — variante barata de `fetchDpsStatus` que só retorna
   * `true`/`false` sem baixar o corpo. Para reconciliação em lote, prefere
   * esse método e busque os detalhes via `fetchDpsStatus` só nos que existem.
   */
  async existsDpsStatus(idDps: string): Promise<boolean> {
    const state = await this.ensureState();
    return existsDpsStatusInternal(state.sefin, idDps);
  }

  async fetchByNsu(params: FetchByNsuParams): Promise<NsuQueryResult> {
    const state = await this.ensureState();
    const { ultimoNsu, ...options } = params;
    return fetchByNsuInternal(state.adn, ultimoNsu, options);
  }

  /**
   * Emissão segura — fluxo primário. Recebe params de alto nível (sem `nDPS`);
   * a lib consulta o `DpsCounter` configurado **só depois** de todas as
   * validações offline (CPF/CNPJ, XSD, CEP) passarem, de forma que uma DPS
   * quebrada não queima um número da série.
   *
   * Resultado discriminado:
   * - `{ status: 'ok', nfse }` — autorizada.
   * - `{ status: 'retry_pending', pending }` — falha transiente (rede / timeout
   *   / 5xx / 429); salvo no `RetryStore` para replay via `replayPendingEvents()`.
   *
   * Lança em falhas permanentes (rejeição fiscal, validação offline). Nesses
   * casos o `nDPS` foi consumido mas a nota foi definitivamente rejeitada —
   * o caller loga e segue. Exceção: `UnreadableAuthorizedNfseError` = a nota
   * foi **autorizada** mas a resposta não pôde ser interpretada — persista
   * `chaveAcesso`/`xmlNfse` do erro e **não reemita**.
   *
   * Os guards puros (layout divergente vindo de chamador JS, inputs exclusivos
   * do outro layout, regras do `buildDps`) rodam antes de qualquer I/O —
   * inclusive o carregamento do certificado.
   *
   * **Não envolva esta chamada num retry loop próprio para 429 / 5xx.** Cada
   * `emitir()` consome um `nDPS` antes do POST; um wrapper externo que recapta
   * e retenta queima números da série e cria buracos permanentes. A lib já
   * persiste o pendente no `RetryStore` com o XML assinado — o replay re-posta
   * o mesmo `infDPS.Id` (não cria nota nova) e reconcilia via `GET /dps/{id}`
   * uma rejeição E0014/E1235 de DPS já autorizada. Use `replayPendingEvents()`
   * (tipicamente num cron) para retomar.
   *
   * Para emitir uma DPS já montada manualmente (bypass counter + retry flow),
   * use `emitirDpsPronta(dps)`.
   */
  async emitir(params: EmitirParams<L> & { dryRun: true }): Promise<DpsDryRunResult>;
  async emitir(params: EmitirParams<L> & { dryRun?: false }): Promise<EmitirResult<L>>;
  async emitir(params: EmitirParams<L>): Promise<EmitirResult<L> | DpsDryRunResult> {
    // Como emitirDpsPronta/emitirEmLote/substituir: layout antes de qualquer
    // I/O (o provider de certificado pode ser um KMS remoto). O buildDps
    // descartável aplica também os guards do builder — inclusive `ajusteBC`/
    // `ibsCbs` num cliente nt004 — sem tocar rede nem counter.
    assertParamsLayout(this.layout, params);
    // `tpAmb` omitido segue o `ambiente` do cliente (Produção → '1').
    const comTpAmb: EmitirParams<L> = {
      ...params,
      tpAmb: params.tpAmb ?? tpAmbDoAmbiente(this.ambiente),
    };
    buildDpsParaEmitir({
      ...comTpAmb,
      layout: this.layout,
      nDPS: params.nDPS ?? '1',
    } as BuildDpsParams);
    const state = await this.ensureState();
    const cepValidator = params.cepValidator ?? this.cepValidator;
    const mergedParams: EmitirParams<L> = {
      ...comTpAmb,
      ...(cepValidator ? { cepValidator } : {}),
    };
    const deps = {
      httpClient: state.sefin,
      certificate: state.certificate,
      dpsCounter: this.dpsCounter,
      retryStore: this.retryStore,
      retryPolicy: this.retryPolicy,
      layout: this.layout,
      logger: this.logger,
    };
    if (mergedParams.dryRun === true) {
      return emitSeguro(deps, { ...mergedParams, dryRun: true });
    }
    return emitSeguro(deps, { ...mergedParams, dryRun: false });
  }

  /**
   * Escape hatch — emite uma `DPS` já completamente montada. Não consulta o
   * counter, não usa o `RetryStore`. Falhas viram exceção direta.
   * Útil para replay customizado, testes com nDPS determinístico, ou quando
   * você pré-assina o XML externamente.
   *
   * A DPS precisa ser do layout do cliente — senão `LayoutMismatchError`.
   */
  async emitirDpsPronta(
    dps: DpsFor<L>,
    options?: EmitOptions & { dryRun?: false },
  ): Promise<NfseEmitResult<L>>;
  async emitirDpsPronta(
    dps: DpsFor<L>,
    options: EmitOptions & { dryRun: true },
  ): Promise<DpsDryRunResult>;
  async emitirDpsPronta(
    dps: DpsFor<L>,
    options?: EmitOptions,
  ): Promise<NfseEmitResult<L> | DpsDryRunResult> {
    assertSameLayout(this.layout, dps);
    const state = await this.ensureState();
    const merged = this.mergeEmitOptions(options);
    if (options?.dryRun === true) {
      return emitDpsProntaInternal<L>(
        state.sefin,
        state.certificate,
        dps,
        { ...merged, dryRun: true },
        this.layout,
        this.logger,
      );
    }
    return emitDpsProntaInternal<L>(
      state.sefin,
      state.certificate,
      dps,
      { ...merged, dryRun: false },
      this.layout,
      this.logger,
    );
  }

  /**
   * Emissão em lote: paraleliza `emitirDpsPronta()` para uma lista de DPS já
   * montadas (SEFIN não oferece endpoint de batch — a paralelização acontece
   * no cliente, com cap de concorrência). Cada item vira um `EmitLoteItem`
   * com `status: 'success' | 'failure' | 'skipped'`.
   *
   * **Não usa `DpsCounter` nem `RetryStore`.** Cada DPS deve vir com `nDPS`
   * já preenchido pelo caller, e falhas (incluindo 429 / 5xx) são reportadas
   * como `{ status: 'failure', dps, error }` sem persistência automática.
   * Se o caller quer retry transparente do pipeline `emitir(params)`, ele
   * deve orquestrar `emitir(...)` calls manualmente. Esta API é deliberadamente
   * mais baixa-nível para casos onde o caller já controla o sequencial.
   *
   * Em 429 a falha é capturada como `failure` com `error instanceof
   * TooManyRequestsError`; o caller pode inspecionar `error.getRetryAfterMs()`
   * para decidir quando re-emitir os itens que falharam (mesmo `nDPS`, logo
   * mesmo `infDPS.Id`: uma DPS que na verdade já foi autorizada volta como
   * rejeição E0014 — confira com `fetchDpsStatus(idDps)` antes de tratar como
   * falha).
   *
   * Todas as DPS precisam ser do layout do cliente: um único item de outro
   * layout rejeita o lote inteiro com `LayoutMismatchError` antes do primeiro
   * envio.
   *
   * Item `success_unreadable`: NFS-e **autorizada** cuja resposta não pôde ser
   * interpretada (`error.chaveAcesso`/`error.xmlNfse`) — conta em
   * `successCount`, não aborta o lote (`stopOnError`) e não deve ser reemitida.
   */
  async emitirEmLote(
    dpsList: readonly DpsFor<L>[],
    options?: EmitLoteOptions,
  ): Promise<EmitLoteResult<L>> {
    for (const dps of dpsList) assertSameLayout(this.layout, dps);
    const state = await this.ensureState();
    const mergedCepValidator = options?.cepValidator ?? this.cepValidator;
    const merged: EmitLoteOptions = {
      ...(options?.concurrency !== undefined ? { concurrency: options.concurrency } : {}),
      ...(options?.stopOnError !== undefined ? { stopOnError: options.stopOnError } : {}),
      ...(options?.skipValidation !== undefined ? { skipValidation: options.skipValidation } : {}),
      ...(options?.skipCepValidation !== undefined
        ? { skipCepValidation: options.skipCepValidation }
        : {}),
      ...(options?.skipCpfCnpjValidation !== undefined
        ? { skipCpfCnpjValidation: options.skipCpfCnpjValidation }
        : {}),
      ...(mergedCepValidator !== undefined ? { cepValidator: mergedCepValidator } : {}),
    };
    return emitManyInternal<L>(
      state.sefin,
      state.certificate,
      dpsList,
      merged,
      this.layout,
      this.logger,
    );
  }

  private mergeEmitOptions(options: EmitOptions | undefined): EmitOptions {
    const cepValidator = options?.cepValidator ?? this.cepValidator;
    return {
      ...(options?.skipValidation !== undefined ? { skipValidation: options.skipValidation } : {}),
      ...(options?.skipCepValidation !== undefined
        ? { skipCepValidation: options.skipCepValidation }
        : {}),
      ...(options?.skipCpfCnpjValidation !== undefined
        ? { skipCpfCnpjValidation: options.skipCpfCnpjValidation }
        : {}),
      ...(cepValidator !== undefined ? { cepValidator } : {}),
    };
  }

  /**
   * Cancela uma NFS-e via evento 101101. Cancelamento simples — sem vínculo
   * de substituição. Para substituição use `substituir()`.
   *
   * Retorna resultado discriminado:
   * - `{ status: 'ok', evento }` — cancelamento aceito pela Sefin.
   * - `{ status: 'retry_pending', pending }` — falha transiente; persistido
   *   no `RetryStore` configurado para replay via `replayPendingEvents()`.
   *
   * Lança `ReceitaRejectionError` em rejeições permanentes (prazo expirado,
   * nota já cancelada, regra municipal, etc.) — nesses casos o cancelamento
   * definitivamente não pode proceder sem intervenção manual (outro motivo,
   * análise fiscal, etc.).
   */
  async cancelar(params: CancelarParams): Promise<CancelarResult> {
    const state = await this.ensureState();
    const retryStore = params.retryStore ?? this.retryStore;
    const merged: CancelarParams = {
      ...params,
      // `tpAmb` omitido segue o `ambiente` do cliente (Produção → '1').
      tpAmb: params.tpAmb ?? tpAmbDoAmbiente(this.ambiente),
      ...(retryStore ? { retryStore } : {}),
    };
    return cancelarInternal(state.sefin, state.certificate, this.retryPolicy, merged, this.layout);
  }

  /**
   * Substitui uma NFS-e: emite a nova DPS com `infDPS/subst` apontando para a
   * `chaveOriginal` (auto-preenchido se ausente; se a `novaDps` já trouxer
   * `subst`, ele deve ser idêntico a `chaveOriginal`/`cMotivo`/`xMotivo`, senão
   * `RuleViolationError` com rule `infDPS/subst`) via `POST /nfse`. O **Sistema
   * Nacional NFS-e** gera, de forma atômica com a emissão, o evento 105102
   * (Cancelamento por Substituição, autor=MEmis) que cancela a original, e
   * retorna a NFS-e substituta em `{ novaNfse }`.
   *
   * O contribuinte **não** registra um pedRegEvento 105102 (autor=MEmis na
   * planilha Tipo Eventos do Anexo II); a Sefin rejeita o pedido com autor
   * inválido (E0813) e, com o 105102 já vinculado à NFS-e pelo sistema, como
   * redundante (E0845). Ref.: Manual dos Contribuintes — API Sistema Nacional
   * NFS-e v1.2 §1.3.2.
   *
   * Pré-checks locais (lançam `RuleViolationError` antes de qualquer envio):
   * E0078 (`cMotivo=99` exige `xMotivo`), `TSMotivo` (15–255 chars no pattern
   * `TSString`), `infDPS/subst` (o `subst` já presente na DPS diverge dos
   * params), `TSChaveNFSe` (forma da chave substituída) e E0042 (Cód.Mun./Tipo
   * de Inscrição/Inscrição da chave substituída iguais aos do `infDPS.Id` da
   * nova DPS). `infDPS.Id` fora de `TSIdDPS` → `InvalidDpsIdError`.
   *
   * Resultado discriminado (igual a `emitir`): `'ok'` (`novaNfse`) ou
   * `'retry_pending'` — falha transiente no `POST /nfse` persistida no
   * `retryStore` para replay via `replayPendingEvents` (re-POST com o mesmo
   * `infDPS.Id`; E0014/E1235 reconciliada via `GET /dps/{id}` — a substituta
   * pode já ter sido autorizada antes do timeout).
   * Rejeição **permanente** (regra fiscal) lança exceção. `novaDps` de outro
   * layout → `LayoutMismatchError` antes de qualquer envio.
   */
  async substituir(params: SubstituirParams<L>): Promise<SubstituirResult<L>> {
    assertSameLayout(this.layout, params.novaDps);
    const state = await this.ensureState();
    const retryStore = params.retryStore ?? this.retryStore;
    const merged: SubstituirParams<L> = {
      ...params,
      ...(retryStore ? { retryStore } : {}),
    };
    return substituirInternal(
      state.sefin,
      state.certificate,
      this.retryPolicy,
      merged,
      this.layout,
      this.logger,
    );
  }

  /**
   * Re-POSTa cada `PendingEvent` do store (ver `ReplayItem` para os status).
   * Em sucesso, o item é removido do store. Em falha transiente, permanece com
   * `lastAttemptAt`/`notBefore`/`attempts` atualizados. Entradas com
   * `notBefore` no futuro são puladas sem aparecer no resultado.
   *
   * **Emissões — reconciliação antes de deletar.** Uma DPS que o SEFIN já
   * converteu em NFS-e (o POST original deu timeout depois do commit) não
   * volta como sucesso no re-POST, e sim como rejeição permanente: E0014
   * (série/número já existe) ou, depois de uma virada de layout, E1235 (schema
   * — o XML `nt004` persistido não valida no `nt009`). Por isso, numa rejeição
   * permanente de emissão a lib consulta `GET /dps/{idDps}` antes de remover a
   * entrada:
   * - NFS-e encontrada → baixa-a (`GET /nfse/{chave}`), confere que a DPS
   *   embutida nela é a persistida (`SignatureValue`, ou `dhEmi` sem
   *   assinatura) e devolve `success_emission` com `reconciledFrom` = a
   *   rejeição;
   * - NFS-e de **outra** DPS com o mesmo `infDPS.Id` (colisão de série/nDPS —
   *   E0014 legítimo) → `failed_permanent` + `warn`
   *   `nfse.replay.reconcile_mismatch`;
   * - 404 → `failed_permanent` (nenhuma NFS-e saiu dessa DPS; reemitir é
   *   seguro);
   * - qualquer outra falha na consulta → `still_pending` com o erro da
   *   consulta (a entrada fica; nunca se deleta sem saber). Transiente loga
   *   `warn` `nfse.replay.reconcile_pending` (resposta malformada vira
   *   `NetworkError`, transiente); permanente (401/403/400) loga `warn`
   *   `nfse.replay.reconcile_failed` com a
   *   rejeição do re-POST — investigue, porque a entrada volta a cada
   *   varredura até a consulta decidir.
   *
   * Resposta 201 (ou NFS-e baixada na reconciliação) que o parser não consegue
   * ler → `success_emission_unreadable` com `UnreadableAuthorizedNfseError`
   * (a nota existe; a entrada sai do store). Os `warn` do parser
   * (`nfse.parse.unexpected_field`) vão para o `logger` do cliente.
   *
   * **Layout.** O XML é re-POSTado como foi assinado — a lib não converte
   * entre layouts nem entre versões. Uma emissão de outro layout que o do
   * cliente (pelo `entry.layout` ou, em entradas antigas sem o campo, pelo
   * XML) gera `warn` `nfse.replay.layout_divergente`. Onde os layouts não
   * compartilham a Sefin (Produção, ou qualquer cliente com `endpoints.sefin`
   * sobrescrito), nem o 404 nem uma nota alheia no `GET /dps` **deste** cliente
   * provam que a nota não existe: a entrada fica em `still_pending`, sem ser
   * regravada (`warn` `nfse.replay.reconcile_outro_layout`), até ser drenada
   * por um cliente do layout dela. Um XML com `versao` diferente da do layout do
   * cliente (por exemplo, pendência `nt009` gravada pela `0.12.0-rc.2`) gera
   * `warn` `nfse.replay.versao_divergente`. Um pedido de evento cuja `versao` é
   * a do outro layout **não é reenviado** — a Sefin deste cliente o recusaria
   * por schema e a entrada seria apagada: fica em `still_pending` com
   * `LayoutMismatchError` (`warn` `nfse.replay.evento_outro_layout`) até ser
   * drenado por um cliente do layout dele. Drene o store com o cliente do layout
   * antigo **antes** da virada (ver guia de migração 0.12).
   *
   * **Falha do `RetryStore`.** Um `save`/`delete` que lança não interrompe a
   * varredura nem muda o `status` do item: o erro sai em `storeError` (log
   * `nfse.replay.store_error`). Só a falha do `list()` inicial rejeita.
   *
   * **Contrato: single-threaded.** Esta função NÃO é segura para execução
   * concorrente — dois processos chamando-a ao mesmo tempo veriam a mesma
   * lista, retentariam os mesmos itens, e dobrariam o consumo de
   * rate-limit do SEFIN. Garanta exclusão mútua no caller (e.g., um cron
   * single-instance, lock distribuído via Redis se múltiplos workers
   * compartilham o mesmo `RetryStore`).
   *
   * **Cuidado com rotação de certificado.** O XML persistido foi assinado
   * com o certificado A1 vigente no momento da emissão original. Se você
   * rotacionar o certificado (renovação anual, troca de fornecedor) antes
   * que pendentes drenem, a assinatura ainda é tecnicamente válida desde
   * que o certificado antigo não esteja expirado ou revogado. Mas se a
   * janela de validade do antigo passou, SEFIN rejeita a assinatura como
   * permanente → pendente deletado, operação perdida. Drene o RetryStore
   * via `replayPendingEvents` antes de instalar o novo certificado.
   *
   * Consumidores tipicamente chamam isso em um cron a cada 1–5 min.
   */
  async replayPendingEvents(override?: RetryStore): Promise<ReplayItem[]> {
    const state = await this.ensureState();
    const store = override ?? this.retryStore;
    if (!store) return [];
    const pending = await store.list();
    const now = new Date();
    const results: ReplayItem[] = [];
    for (const entry of pending) {
      if (entry.notBefore && entry.notBefore > now) {
        continue; // not yet eligible — skip silently, will reappear next sweep
      }
      if (isPendingEmission(entry)) {
        results.push(await this.replayEmissionEntry(state, store, entry));
        continue;
      }
      // Pedido de evento de outro layout: a Sefin deste cliente o recusaria
      // por schema (E1235) e a entrada seria apagada com a operação ainda por
      // fazer. Não reenvia — fica para um cliente do layout dela. A entrada
      // não é regravada: nada foi tentado, e um `notBefore` novo adiaria o
      // reenvio pelo cliente certo quando os dois compartilham o store.
      // Exceção: `layout` gravado igual ao do cliente com a `versao` do outro —
      // pendência `nt009` das RCs da 0.12.0 (`versao="1.01"`). Nenhum cliente a
      // drenaria; reenvia, e a resposta da Sefin decide.
      const layoutDoPedido = layoutDoPedidoPendente(entry.xmlAssinado);
      if (
        layoutDoPedido !== undefined &&
        layoutDoPedido !== this.layout &&
        entry.layout !== this.layout
      ) {
        const error = new LayoutMismatchError(this.layout, layoutDoPedido);
        this.logger.warn('nfse.replay.evento_outro_layout', {
          id: entry.id,
          chaveNfse: entry.chaveNfse,
          tipoEvento: entry.tipoEvento,
          versao: VERSAO_DO_LAYOUT[layoutDoPedido],
          versaoDoLayout: VERSAO_DO_LAYOUT[this.layout],
          layout: this.layout,
        });
        results.push({ id: entry.id, status: 'still_pending', error });
        continue;
      }
      try {
        // Evento de cancelamento/substituição — re-POST no endpoint de eventos.
        // Defensivo: entradas persistidas em 0.7.2/0.7.3 podem ter sido
        // gravadas com XML não-assinado (bug corrigido em 0.8.0). Detectamos
        // e re-assinamos para não perder a operação — re-assinar é seguro
        // porque SEFIN deduplica por (chave + tipoEvento)
        // independente da assinatura.
        let xmlToPost = entry.xmlAssinado;
        this.warnVersaoDivergente(entry);
        if (!isEventoXmlSigned(xmlToPost)) {
          this.logger.warn(
            'Pending event entry sem XMLDSig — re-assinando antes do replay (provavelmente dado legado de v0.7.x; pré-fix). Considere drenar o RetryStore antes de atualizar para evitar este caminho.',
            {
              id: entry.id,
              chaveNfse: entry.chaveNfse,
              tipoEvento: entry.tipoEvento,
            },
          );
          try {
            xmlToPost = signPedRegEventoXml(xmlToPost, state.certificate);
          } catch (signErr) {
            // Re-sign failed (malformed legacy XML, cert problem, etc.).
            // Continue with the unsigned bytes — SEFIN will reject as a
            // permanent signature error and the catch below will delete
            // the entry. This is no worse than pre-rescue behavior; the
            // error log gives the consumer a chance to investigate the
            // specific entry before it disappears.
            this.logger.error(
              'Re-assinatura do XML legado falhou — POSTando bytes originais; SEFIN provavelmente rejeitará como permanente e a entrada será deletada do RetryStore.',
              {
                id: entry.id,
                signError: signErr instanceof Error ? signErr.message : String(signErr),
                signErrorName: signErr instanceof Error ? signErr.name : 'unknown',
              },
            );
          }
        }
        const r = await postEvento(state.sefin, state.certificate, entry.chaveNfse, xmlToPost, {
          xmlJaAssinado: true,
        });
        results.push({
          id: entry.id,
          status: 'success',
          evento: dropInternal(r),
          ...(await this.removerDoStore(store, entry)),
        });
      } catch (err) {
        const error = toError(err);
        if (error instanceof UnreadableRegisteredEventoError) {
          results.push({
            id: entry.id,
            status: 'success_unreadable',
            error,
            ...(await this.removerDoStore(store, entry)),
          });
          continue;
        }
        // 401/403: certificado ou credenciamento. A Sefin não avaliou o pedido,
        // que continua por fazer.
        const semAcesso = error instanceof UnauthorizedError || error instanceof ForbiddenError;
        if (semAcesso) {
          this.logger.warn('nfse.replay.evento_nao_autorizado', {
            id: entry.id,
            chaveNfse: entry.chaveNfse,
            tipoEvento: entry.tipoEvento,
            status: error.status,
          });
        }
        if (semAcesso || isRetryableError(error)) {
          results.push({
            id: entry.id,
            status: 'still_pending',
            error,
            ...(await this.keepPending(store, entry, error)),
          });
        } else {
          results.push({
            id: entry.id,
            status: 'failed_permanent',
            error,
            ...(await this.removerDoStore(store, entry)),
          });
        }
      }
    }
    return results;
  }

  /** Replay de uma emissão pendente — ver `replayPendingEvents`. */
  private async replayEmissionEntry(
    state: ClientState,
    store: RetryStore,
    entry: PendingEmission,
  ): Promise<ReplayItem> {
    const entryLayout = layoutDaEmissaoPendente(entry);
    if (entryLayout !== this.layout) {
      this.logger.warn('nfse.replay.layout_divergente', {
        id: entry.id,
        entryLayout,
        clientLayout: this.layout,
      });
    } else {
      this.warnVersaoDivergente(entry);
    }
    let rejection: Error;
    try {
      const emission = await replayEmission(
        state.sefin,
        entry.xmlAssinado,
        entry.idDps,
        this.logger,
      );
      return {
        id: entry.id,
        status: 'success_emission',
        emission,
        ...(await this.removerDoStore(store, entry)),
      };
    } catch (err) {
      if (err instanceof UnreadableAuthorizedNfseError) {
        // Autorizada (201) mas ilegível: a nota existe — sai do store.
        return {
          id: entry.id,
          status: 'success_emission_unreadable',
          error: err,
          ...(await this.removerDoStore(store, entry)),
        };
      }
      const error = toError(err);
      if (isRetryableError(error)) return this.emissaoAindaPendente(store, entry, error);
      rejection = error;
    }
    return this.reconcileRejectedEmission(state, store, entry, rejection);
  }

  /**
   * Rejeição permanente no re-POST de uma emissão: antes de deletar, pergunta
   * ao SEFIN (`GET /dps/{id}`) se a DPS já virou NFS-e — o caso clássico é o
   * POST original que deu timeout depois do commit (re-POST → E0014, ou E1235
   * depois da virada de layout).
   */
  private async reconcileRejectedEmission(
    state: ClientState,
    store: RetryStore,
    entry: PendingEmission,
    rejection: Error,
  ): Promise<ReplayItem> {
    let status: DpsStatusResult;
    try {
      status = await fetchDpsStatusInternal(state.sefin, entry.idDps);
    } catch (err) {
      const lookupError = toError(err);
      if (lookupError instanceof NotFoundError) {
        if (!this.naSefinDaEmissao(entry)) {
          // Os layouts não compartilham a Sefin aqui: a DPS pode ter sido
          // autorizada na Sefin do layout dela, e o 404 da Sefin deste cliente
          // não prova nada. Sem saber, não deleta — fica para um cliente desse
          // layout.
          return this.deixarParaOutroLayout(store, entry, rejection, lookupError);
        }
        // Nenhuma NFS-e gerada a partir desta DPS: rejeição definitiva.
        return {
          id: entry.id,
          status: 'failed_permanent',
          error: rejection,
          ...(await this.removerDoStore(store, entry)),
        };
      }
      // Só o 404 prova que não há nota. Qualquer outra falha da consulta
      // (transiente, 401/403/400, resposta malformada) deixa em aberto se a
      // DPS virou NFS-e — e a rejeição que dispara a reconciliação costuma ser
      // a E0014 ("já existe em uma NFS-e gerada"). Sem saber, não deleta: um
      // failed_permanent aqui levaria o chamador a reemitir e duplicar a nota.
      if (isRetryableError(lookupError)) {
        this.logger.warn('nfse.replay.reconcile_pending', {
          id: entry.id,
          rejection: rejection.message,
          error: lookupError.message,
        });
      } else {
        this.logger.warn('nfse.replay.reconcile_failed', {
          id: entry.id,
          idDps: entry.idDps,
          rejection: rejection.message,
          error: lookupError.message,
          errorName: lookupError.name,
        });
      }
      return this.emissaoAindaPendente(store, entry, lookupError);
    }

    try {
      const emission = await fetchEmissionByDpsStatus(state.sefin, status, this.logger);
      const mismatch = await this.rejectForeignNfse(store, entry, rejection, emission);
      if (mismatch) return mismatch;
      this.logger.info('nfse.replay.reconciled', {
        id: entry.id,
        chaveAcesso: emission.chaveAcesso,
        rejection: rejection.message,
      });
      return {
        id: entry.id,
        status: 'success_emission',
        emission,
        reconciledFrom: rejection,
        ...(await this.removerDoStore(store, entry)),
      };
    } catch (err) {
      if (err instanceof UnreadableAuthorizedNfseError) {
        const mismatch = await this.rejectForeignNfse(store, entry, rejection, err);
        if (mismatch) return mismatch;
        // Só agora (a nota é desta DPS) o error "autorizada e ilegível" procede.
        logUnreadableAuthorizedNfse(err, this.logger);
        return {
          id: entry.id,
          status: 'success_emission_unreadable',
          error: err,
          ...(await this.removerDoStore(store, entry)),
        };
      }
      const fetchError = toError(err);
      if (isRetryableError(fetchError)) return this.emissaoAindaPendente(store, entry, fetchError);
      if (!this.naSefinDaEmissao(entry)) {
        // Sem o XML não dá para saber se a nota achada nasceu desta DPS.
        return this.deixarParaOutroLayout(store, entry, rejection, fetchError);
      }
      // GET /dps confirmou a NFS-e, mas o XML não pôde ser baixado: a nota
      // existe — reporta com a chave em vez de failed_permanent.
      const error = unreadableAuthorizedNfse(
        {
          chaveAcesso: status.chaveAcesso,
          idDps: status.idDps,
          tipoAmbiente: status.tipoAmbiente,
          versaoAplicativo: status.versaoAplicativo,
          dataHoraProcessamento: status.dataHoraProcessamento,
          cause: fetchError,
        },
        this.logger,
      );
      return {
        id: entry.id,
        status: 'success_emission_unreadable',
        error,
        ...(await this.removerDoStore(store, entry)),
      };
    }
  }

  /**
   * Reconciliação: a NFS-e baixada nasceu de outra DPS com o mesmo
   * `infDPS.Id`? (E0014 legítimo — série/nDPS reaproveitados.) Nesse caso a
   * entrada sai como `failed_permanent` com a rejeição do re-POST: o serviço
   * pendente **não** foi faturado. Sem XML ou sem como comparar, confia no
   * `GET /dps` (devolve `undefined`).
   *
   * Fora da Sefin da emissão (outro layout, Sefins separadas) só a DPS idêntica
   * vale: uma nota alheia ali não diz nada sobre a Sefin que recebeu a DPS.
   */
  private async rejectForeignNfse(
    store: RetryStore,
    entry: PendingEmission,
    rejection: Error,
    found: { readonly chaveAcesso: string; readonly xmlNfse?: string | undefined },
  ): Promise<ReplayItem | undefined> {
    const mesmaDps =
      found.xmlNfse === undefined
        ? undefined
        : embeddedDpsMatches(found.xmlNfse, entry.xmlAssinado);
    if (!this.naSefinDaEmissao(entry)) {
      return mesmaDps === true
        ? undefined
        : this.deixarParaOutroLayout(store, entry, rejection, rejection);
    }
    if (mesmaDps !== false) return undefined;
    this.logger.warn('nfse.replay.reconcile_mismatch', {
      id: entry.id,
      idDps: entry.idDps,
      chaveAcesso: found.chaveAcesso,
      rejection: rejection.message,
    });
    return {
      id: entry.id,
      status: 'failed_permanent',
      error: rejection,
      ...(await this.removerDoStore(store, entry)),
    };
  }

  /** A Sefin deste cliente é a que recebeu a DPS pendente? */
  private naSefinDaEmissao(entry: PendingEmission): boolean {
    return mesmaSefinEntreLayouts(
      this.ambiente,
      this.layout,
      layoutDaEmissaoPendente(entry),
      this.endpoints.sefin,
    );
  }

  /**
   * `still_pending` de uma emissão. Fora da Sefin dela a entrada não é
   * regravada: um `notBefore` novo adiaria o cliente do layout certo quando os
   * dois compartilham o store.
   */
  private async emissaoAindaPendente(
    store: RetryStore,
    entry: PendingEmission,
    error: Error,
  ): Promise<ReplayItem> {
    const falha = this.naSefinDaEmissao(entry) ? await this.keepPending(store, entry, error) : {};
    return { id: entry.id, status: 'still_pending', error, ...falha };
  }

  /** Reconciliação sem conclusão possível nesta Sefin: a entrada fica para o cliente do layout dela. */
  private deixarParaOutroLayout(
    store: RetryStore,
    entry: PendingEmission,
    rejection: Error,
    error: Error,
  ): Promise<ReplayItem> {
    this.logger.warn('nfse.replay.reconcile_outro_layout', {
      id: entry.id,
      idDps: entry.idDps,
      entryLayout: layoutDaEmissaoPendente(entry),
      clientLayout: this.layout,
      rejection: rejection.message,
    });
    return this.emissaoAindaPendente(store, entry, error);
  }

  /**
   * Roda uma escrita no store sem deixar a falha dele mudar o resultado da
   * operação nem interromper a varredura (o que foi autorizado até ali se
   * perderia para o chamador).
   */
  private async escreverNoStore(
    entry: PendingEvent,
    operacao: 'save' | 'delete',
    escrever: () => Promise<void>,
  ): Promise<{ storeError?: Error }> {
    try {
      await escrever();
      return {};
    } catch (err) {
      const storeError = toError(err);
      this.logger.error('nfse.replay.store_error', {
        id: entry.id,
        operacao,
        error: storeError.message,
        errorName: storeError.name,
      });
      return { storeError };
    }
  }

  private removerDoStore(store: RetryStore, entry: PendingEvent): Promise<{ storeError?: Error }> {
    return this.escreverNoStore(entry, 'delete', () => store.delete(entry.id));
  }

  /**
   * `warn` quando o XML pendente carrega uma `versao` diferente da que o
   * layout do cliente serializa (pendência gravada por outra versão da lib):
   * o re-POST tende a ser rejeitado por schema.
   */
  private warnVersaoDivergente(entry: PendingEvent): void {
    const versao = VERSAO_RAIZ_RE.exec(entry.xmlAssinado)?.[1];
    const esperada = VERSAO_DO_LAYOUT[this.layout];
    if (versao !== undefined && versao !== esperada) {
      this.logger.warn('nfse.replay.versao_divergente', {
        id: entry.id,
        versao,
        versaoDoLayout: esperada,
        layout: this.layout,
      });
    }
  }

  /**
   * Mantém a entrada no store após uma falha transiente no replay.
   *
   * Always refresh `lastAttemptAt` so observability/audit queries reflect the
   * most recent attempt. Increment `attempts` so policies doing
   * exponential/linear backoff see the right count. Recompute `notBefore`
   * from the fresh error — when the policy returns `undefined` (NetworkError,
   * TimeoutError, generic 5xx without a Retry-After header), preserve the
   * previous `notBefore` (which is necessarily in the past at this point).
   * Same id, idempotent save.
   */
  private keepPending(
    store: RetryStore,
    entry: PendingEvent,
    error: Error,
  ): Promise<{ storeError?: Error }> {
    const newAttemptAt = new Date();
    // Defesa contra entry.attempts corrompido (NaN/Infinity/negativo
    // vindo de um RetryStore que não respeitou o contrato do tipo).
    // Se inválido, tratamos como "primeira tentativa registrada" (= 1)
    // e o incremento abaixo leva para 2.
    const prevAttempts =
      typeof entry.attempts === 'number' && Number.isFinite(entry.attempts) && entry.attempts >= 1
        ? entry.attempts
        : 1;
    const newAttempts = prevAttempts + 1;
    // firstAttemptAt pode estar undefined em entrada corrompida —
    // fallback para o `now` atual para que o RetryContext não
    // propague undefined para policies customizadas.
    const newNotBefore = this.retryPolicy.computeNotBefore(error, newAttemptAt, {
      attempt: newAttempts,
      firstAttemptAt: entry.firstAttemptAt ?? newAttemptAt,
    });
    return this.escreverNoStore(entry, 'save', () =>
      store.save({
        ...entry,
        lastAttemptAt: newAttemptAt,
        attempts: newAttempts,
        ...(newNotBefore ? { notBefore: newNotBefore } : {}),
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Parâmetros Municipais — ADN /parametrizacao, read-only, com cache TTL.
  // -------------------------------------------------------------------------

  /** Consulta a alíquota de ISSQN parametrizada para município + serviço + competência. */
  async consultarAliquota(
    codigoMunicipio: string,
    codigoServico: string,
    competencia: Date | string,
    options?: ConsultaOptions,
  ): Promise<ConsultaAliquotasResult> {
    const state = await this.ensureState();
    return fetchAliquota(
      state.parametros,
      codigoMunicipio,
      codigoServico,
      competencia,
      this.parametrosCache,
      options,
    );
  }

  /** Histórico completo de alíquotas para município + serviço (independente de competência). */
  async consultarHistoricoAliquotas(
    codigoMunicipio: string,
    codigoServico: string,
    options?: ConsultaOptions,
  ): Promise<ConsultaAliquotasResult> {
    const state = await this.ensureState();
    return fetchHistoricoAliquotas(
      state.parametros,
      codigoMunicipio,
      codigoServico,
      this.parametrosCache,
      options,
    );
  }

  /** Parâmetros de um benefício fiscal municipal (redução, imunidade, alíquota diferenciada, etc.). */
  async consultarBeneficio(
    codigoMunicipio: string,
    numeroBeneficio: string,
    competencia: Date | string,
    options?: ConsultaOptions,
  ): Promise<ConsultaBeneficioResult> {
    const state = await this.ensureState();
    return fetchBeneficio(
      state.parametros,
      codigoMunicipio,
      numeroBeneficio,
      competencia,
      this.parametrosCache,
      options,
    );
  }

  /** Status do convênio do município com a Sefin Nacional. */
  async consultarConvenio(
    codigoMunicipio: string,
    options?: ConsultaOptions,
  ): Promise<ConsultaConvenioResult> {
    const state = await this.ensureState();
    return fetchConvenio(state.parametros, codigoMunicipio, this.parametrosCache, options);
  }

  /** Regimes especiais ativos para município + serviço + competência. */
  async consultarRegimesEspeciais(
    codigoMunicipio: string,
    codigoServico: string,
    competencia: Date | string,
    options?: ConsultaOptions,
  ): Promise<ConsultaRegimesEspeciaisResult> {
    const state = await this.ensureState();
    return fetchRegimesEspeciais(
      state.parametros,
      codigoMunicipio,
      codigoServico,
      competencia,
      this.parametrosCache,
      options,
    );
  }

  /** Configuração de retenções de ISSQN do município para uma competência. */
  async consultarRetencoes(
    codigoMunicipio: string,
    competencia: Date | string,
    options?: ConsultaOptions,
  ): Promise<ConsultaRetencoesResult> {
    const state = await this.ensureState();
    return fetchRetencoes(
      state.parametros,
      codigoMunicipio,
      competencia,
      this.parametrosCache,
      options,
    );
  }

  // -------------------------------------------------------------------------
  // DANFSe — PDF gerado localmente.
  // -------------------------------------------------------------------------

  /**
   * Gera o DANFSe (PDF) de uma NFS-e com o renderer local — offline, sem
   * tocar a rede nem o certificado. A NT 008/2026 suspendeu a API oficial de
   * geração do DANFSe em **03/08/2026**; a geração é responsabilidade dos
   * sistemas emissores.
   *
   * Para uma nota que você só tem pela chave, faça `fetchByChave(chave)` e
   * passe `resultado.nfse` aqui.
   */
  async gerarDanfse(nfse: NFSe, options?: GerarDanfseOptions): Promise<Buffer> {
    if (this.closed) throw new ClientClosedError();
    return gerarDanfseLocal(nfse, options);
  }

  /**
   * Libera o dispatcher mTLS (quando a lib construiu um). Idempotente: chamar
   * duas vezes é seguro. Após `close()`, qualquer nova chamada de método do
   * cliente lança `ClientClosedError` — reinstancie o `NfseClient` para voltar
   * a emitir/consultar.
   */
  async close(): Promise<void> {
    this.closed = true;
    const state = this.state;
    this.state = null;
    this.statePromise = null;
    if (state?.ownsDispatcher) {
      await state.dispatcher.close();
    }
  }

  private ensureState(): Promise<ClientState> {
    if (this.closed) {
      return Promise.reject(new ClientClosedError());
    }
    if (this.state) return Promise.resolve(this.state);
    if (this.statePromise) return this.statePromise;
    this.statePromise = this.buildState().catch((err) => {
      // Falha de build (cert corrompido, rede) — limpa o promise para que a
      // próxima chamada possa tentar novamente, ao invés de ficar presa num
      // rejected cached.
      this.statePromise = null;
      throw err;
    });
    return this.statePromise;
  }

  private async buildState(): Promise<ClientState> {
    // Always load the certificate: mTLS uses it as the client identity, and
    // emission signs the DPS with the same key/cert. When the user injects
    // their own dispatcher (e.g. MockAgent in tests), we skip the Agent build
    // but still need the cert for signing.
    const certificate = await this.provider.load();

    let dispatcher: Dispatcher;
    let ownsDispatcher: boolean;

    if (this.dispatcherOverride) {
      dispatcher = this.dispatcherOverride;
      ownsDispatcher = false;
    } else {
      dispatcher = new Agent({
        allowH2: false,
        connect: {
          key: certificate.keyPem,
          cert: certificate.certPem,
          ALPNProtocols: ['http/1.1'],
        },
      });
      ownsDispatcher = true;
    }

    // Se `close()` foi chamado durante o await do provider.load, respeite:
    // não guarde o state e limpe o dispatcher que acabamos de construir.
    if (this.closed) {
      if (ownsDispatcher) await dispatcher.close();
      throw new ClientClosedError();
    }

    const state: ClientState = {
      dispatcher,
      ownsDispatcher,
      certificate,
      sefin: new HttpClient({
        baseUrl: this.endpoints.sefin,
        dispatcher,
        timeoutMs: this.timeoutMs,
        logger: this.logger,
      }),
      adn: new HttpClient({
        baseUrl: this.endpoints.adn,
        dispatcher,
        timeoutMs: this.timeoutMs,
        logger: this.logger,
      }),
      parametros: new HttpClient({
        baseUrl: this.endpoints.parametrosMunicipais,
        dispatcher,
        timeoutMs: this.timeoutMs,
        logger: this.logger,
      }),
    };
    this.state = state;
    return state;
  }
}

/**
 * Lançada quando métodos do cliente são chamados após `close()`. O cliente é
 * single-shot por design — se precisar reconectar, construa um novo
 * `NfseClient`.
 */
export class ClientClosedError extends OpenNfseError {
  constructor() {
    super('NfseClient.close() foi chamado — operações não são mais permitidas nesta instância.');
  }
}
