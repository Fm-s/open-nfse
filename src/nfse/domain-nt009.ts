// Tipos exclusivos do layout nt009 (NT 009 releases 1 a 3, versão 1.02 — bundle XSD
// `schemas/1.02-nt009/`, `esquemas-xsd-producao-restrita-20261208.zip`). Os tipos
// idênticos nos dois layouts ficam sem sufixo em `domain.ts`.
import type {
  AtvEventoIdentificacao,
  CServ,
  Emitente,
  Endereco,
  IdentificadorEmitente,
  IdentificadorPessoa,
  InfoCompl,
  InfoObra,
  InfoPrestador,
  InfoRefNFSe,
  InfoTributacao,
  LocPrest,
  RtcDocumentoReferenciado,
  RtcInfoDest,
  RtcInfoTributosDif,
  RtcInfoTributosTribRegular,
  RtcTotalCbs,
  RtcTotalIbs,
  RtcTotalTribCompraGov,
  RtcTotalTribRegular,
  RtcValoresIbsCbsFed,
  RtcValoresIbsCbsMun,
  RtcValoresIbsCbsUF,
  Signature,
  Substituicao,
  VDescCondIncond,
  VServPrest,
} from './domain.js';
import type {
  AmbienteGerador,
  EnvioMDIC,
  FinalidadeNFSe,
  IndicadorDestinatario,
  IndicadorFinal,
  IndicadorRepresentacaoNt009,
  MecanismoApoioComExPrestador,
  MecanismoApoioComExTomador,
  ModoPrestacaoNt009,
  MotivoEmissaoTomadorIntermediario,
  MovimentacaoTemporariaBens,
  ProcessoEmissao,
  SituacaoNfse,
  TipoAjusteBCLocImoveisNt009,
  TipoAjusteBCNt009,
  TipoAmbienteDps,
  TipoBeneficioMunicipal,
  TipoCobrancaCondominioNt009,
  TipoDescontoCondominioNt009,
  TipoDetCobrancaCondominioNt009,
  TipoEmissao,
  TipoEmitenteDps,
  TipoEnteGovernamental,
  TipoOperacao,
  VinculoPrestacao,
} from './enums.js';

/** `TCInfoPessoa` no nt009 — igual ao nt004, mas `xNome` passou a `minOccurs="0"`. */
export interface InfoPessoaNt009 {
  readonly identificador: IdentificadorPessoa;
  readonly CAEPF?: string;
  readonly IM?: string;
  readonly xNome?: string;
  readonly end?: Endereco;
  readonly fone?: string;
  readonly email?: string;
}

/**
 * `TCComExterior` no nt009 (bundle `20261124`, NT 009 item 2.12): saiu
 * `vServMoeda`; `nDI`/`nRE` viraram `nDUIMP`/`nDUE`; entraram `nFatura`,
 * `vFatura` e `nContCambio`.
 */
export interface ComExteriorNt009 {
  readonly mdPrestacao: ModoPrestacaoNt009;
  readonly vincPrest: VinculoPrestacao;
  /** Código da moeda — precisa estar vigente na tabela do BCB na competência (E0335). */
  readonly tpMoeda: string;
  /** Número da fatura de serviços (`TSNumFatura`, 1 a 20 dígitos). */
  readonly nFatura?: string;
  /** Valor total da fatura, na moeda de `tpMoeda`. */
  readonly vFatura?: number;
  readonly mecAFComexP: MecanismoApoioComExPrestador;
  readonly mecAFComexT: MecanismoApoioComExTomador;
  readonly movTempBens: MovimentacaoTemporariaBens;
  /** Número da Declaração Única de Importação (`TSNumDUIMP`, 15 caracteres). */
  readonly nDUIMP?: string;
  /** Número da Declaração Única de Exportação (`TSNumDUE`, 14 caracteres). */
  readonly nDUE?: string;
  readonly mdic: EnvioMDIC;
  /** Número do contrato de câmbio (`TSNumContCambio`, 1 a 20 dígitos) — serializado após `mdic`. */
  readonly nContCambio?: string;
}

/** `TCAtvEvento` no nt009 — ganhou `cMun` (NT 009 item 2.14). */
export interface AtvEventoNt009 {
  readonly xNome: string;
  readonly dtIni: Date;
  readonly dtFim: Date;
  /**
   * Município do evento (IBGE). Só nos subitens 12.13 e 17.10 (E0393) e só
   * quando diverso do local da prestação (E0394).
   */
  readonly cMun?: string;
  readonly identificacao: AtvEventoIdentificacao;
}

/** `TCServ` no nt009. */
export interface ServNt009 {
  readonly locPrest: LocPrest;
  readonly cServ: CServ;
  readonly comExt?: ComExteriorNt009;
  readonly obra?: InfoObra;
  readonly atvEvento?: AtvEventoNt009;
  readonly infoCompl?: InfoCompl;
}

/** `xs:choice` opcional de `TCInfoAjusteBC`: percentual ou valor de ajuste da BC do ISSQN. */
export type AjusteBCIssqnNt009 =
  | { readonly pAjusteBCISSQN: number }
  | { readonly vAjusteBCISSQN: number };

/** `TCDocAjusteBC` — documento que fundamenta um ajuste da base de cálculo. */
export interface DocAjusteBCNt009 {
  readonly tpAjusteBC: TipoAjusteBCNt009;
  readonly xTpAjusteBC?: string;
  readonly vTotDoc: number;
  readonly vAjusteAplic: number;
  readonly dtEmiDoc?: Date;
  readonly dtCompDoc?: Date;
  /** `xs:choice` `dFeNacional` | `docFiscalOutro` | `docOutro`. */
  readonly documento: RtcDocumentoReferenciado;
  readonly fornec?: InfoPessoaNt009;
}

/** `TCListaDocAjusteBC` — 1 a 1000 `docAjusteBC`. */
export interface ListaDocAjusteBCNt009 {
  readonly docAjusteBC: readonly DocAjusteBCNt009[];
}

/**
 * `TCInfoAjusteBC` (`valores/vAjusteBC`) — substitui `vDedRed` do nt004. O
 * percentual/valor (`ajusteIssqn`) e a lista de documentos não são mais
 * mutuamente exclusivos: ambos são opcionais e podem coexistir.
 */
export interface InfoAjusteBCNt009 {
  readonly ajusteIssqn?: AjusteBCIssqnNt009;
  readonly documentos?: ListaDocAjusteBCNt009;
  /**
   * Ajuste da BC do IBS/CBS no comércio exterior (`TSDec15V2Neg` — **aceita
   * valor negativo**; serializado após `documentos`). Só na importação ou
   * exportação de serviços (E0500); quando negativo, o valor absoluto não
   * passa de `vServ` (E0501).
   */
  readonly vAjusteBCIBSCBSComExt?: number;
}

/** `TCInfoValores` no nt009 — `trib` passou a `minOccurs="0"` no bundle `20261208`. */
export interface InfoValoresNt009 {
  readonly vServPrest: VServPrest;
  readonly vDescCondIncond?: VDescCondIncond;
  readonly vAjusteBC?: InfoAjusteBCNt009;
  /**
   * Opcional no XSD da versão 1.02. `buildDps` sempre o preenche; uma NFS-e
   * lida pode vir sem o grupo.
   */
  readonly trib?: InfoTributacao;
}

/** `TCRTCInfoBensMoveis` — bem móvel associado à operação (até 1000). */
export interface RtcInfoBensMoveisNt009 {
  /** NCM do bem (8 dígitos, `TSNCM`). */
  readonly cNCMBemMovel: string;
  readonly xNCMBemMovel: string;
  /** Quantidade (`TSNum3Dig`, 1 a 3 dígitos) — mantida como string, como os demais `TSNum*`. */
  readonly qtdNCMBemMovel: string;
}

/** `TCEnderImovel` — endereço nacional do imóvel (só CEP; `xBairro` opcional). */
export interface EnderImovelNt009 {
  readonly CEP: string;
  readonly xLgr: string;
  readonly nro: string;
  readonly xCpl?: string;
  readonly xBairro?: string;
}

/** `TCRTCValoresBCImoveis` — parcela não integrante da BC do IBS/CBS na locação de imóveis. */
export interface RtcValoresBCImoveisNt009 {
  readonly tpAjusteBCLocImoveis: TipoAjusteBCLocImoveisNt009;
  readonly xTpAjusteBCLocImoveis?: string;
  readonly vAjusteBCLocImoveis: number;
}

/** `xs:choice` de `TCRTCUnidadesImobiliarias`: código CIB ou endereço. */
export type UnidadeImobiliariaIdentificacaoNt009 =
  | { readonly cCIB: string }
  | { readonly end: EnderImovelNt009 };

/** `TCRTCUnidadesImobiliarias` (`gUnidImob`). */
export interface RtcUnidadeImobiliariaNt009 {
  readonly inscImobFisc?: string;
  readonly identificacao: UnidadeImobiliariaIdentificacaoNt009;
  /** 0 a 10 ocorrências (eram 1000 até o bundle `20261124`); array vazio é omitido na serialização. */
  readonly gAjusteBCLocImoveis?: readonly RtcValoresBCImoveisNt009[];
}

/** `TCRTCLocacaoImovel` (`gLocacao`). */
export interface RtcLocacaoImovelNt009 {
  readonly pCopropriedade: number;
  readonly vTotOper: number;
  readonly vDescIncondTot?: number;
  readonly vDescCondTot?: number;
  readonly dVencOrig?: Date;
}

/** `TCRTCInfoImovel` no nt009 — reestruturado: município + locação + unidades imobiliárias. */
export interface RtcInfoImovelNt009 {
  readonly cMun: string;
  readonly gLocacao?: RtcLocacaoImovelNt009;
  /** 0 a 99 ocorrências; array vazio é omitido na serialização. */
  readonly gUnidImob?: readonly RtcUnidadeImobiliariaNt009[];
}

/** `TCRTCDetCobrancaCondominio` (`gDetCobranca`) — detalhamento de uma cobrança condominial. */
export interface RtcDetCobrancaCondominioNt009 {
  readonly tpDetCobranca: TipoDetCobrancaCondominioNt009;
  /** Só com `tpDetCobranca = 999` (Outro). */
  readonly xTpDetCobranca?: string;
  readonly vDetCobranca: number;
}

/** `TCRTCCobrancaCondominio` (`gCobranca`). */
export interface RtcCobrancaCondominioNt009 {
  readonly tpCobranca: TipoCobrancaCondominioNt009;
  /** Só com `tpCobranca = 99` (Outra Cobrança). */
  readonly xTpCobranca?: string;
  /** A soma dos `vCobranca` é o `vServ` da DPS. */
  readonly vCobranca: number;
  /** 0 a 20 ocorrências; array vazio é omitido na serialização. */
  readonly gDetCobranca?: readonly RtcDetCobrancaCondominioNt009[];
}

/**
 * `TCRTCDescontoCondominio` (`gDesconto`). No XML da versão 1.02 a ordem é
 * `tpDesconto`, `xTpDesconto`, `vDesconto` (NT 009 item 2.19).
 */
export interface RtcDescontoCondominioNt009 {
  readonly tpDesconto: TipoDescontoCondominioNt009;
  readonly xTpDesconto: string;
  readonly vDesconto: number;
}

/**
 * `TCRTCInfoCondominios` (`IBSCBS/condominios`) — operações de condomínio,
 * só no subitem 99.05 do `cTribNac`. O grupo está no XSD do bundle `20261124`;
 * as regras de negócio (NT 009 item 2.15) são do release 3.
 */
export interface RtcInfoCondominiosNt009 {
  readonly dVencOrig: Date;
  /** 1 a 20 ocorrências. */
  readonly gCobranca: readonly RtcCobrancaCondominioNt009[];
  /** 0 a 10 ocorrências; array vazio é omitido na serialização. */
  readonly gDesconto?: readonly RtcDescontoCondominioNt009[];
}

/**
 * `TCRTCInfoTributosSitClas` no nt009 — `CST`/`cClassTrib` subiram para
 * {@link RtcInfoTribIbsCbsNt009}; aqui ficam só os grupos complementares.
 */
export interface RtcInfoTributosSitClasNt009 {
  /** Código de crédito presumido (2 dígitos, `TSRTCCodCredPres`), quando aplicável. */
  readonly cCredPres?: string;
  readonly gTribRegular?: RtcInfoTributosTribRegular;
  readonly gDif?: RtcInfoTributosDif;
}

/** `TCRTCInfoTribIBSCBS` (`IBSCBS/valores/trib`). */
export interface RtcInfoTribIbsCbsNt009 {
  /** CST do IBS/CBS (3 dígitos, `TSRTCCodSitTrib`) — não é o enum `CST` de PIS/COFINS. */
  readonly CST: string;
  /** Código de classificação tributária do IBS/CBS (6 dígitos, `TSRTCCodClassTrib`). */
  readonly cClassTrib: string;
  readonly gIBSCBS?: RtcInfoTributosSitClasNt009;
}

/** `TCRTCInfoValoresIBSCBS` no nt009 — sem `gReeRepRes` (migrou para `valores/vAjusteBC`). */
export interface RtcInfoValoresIbsCbsNt009 {
  readonly trib: RtcInfoTribIbsCbsNt009;
}

/**
 * `TCRTCInfoIBSCBS` no nt009 — `finNFSe`, `indDest` e `dest` saíram daqui
 * (vão na raiz de `infDPS`).
 */
export interface RtcInfoIbsCbsNt009 {
  readonly indFinal?: IndicadorFinal;
  /** `minOccurs="0"` no nt009. */
  readonly cIndOp?: string;
  readonly tpOper?: TipoOperacao;
  readonly gRefNFSe?: InfoRefNFSe;
  readonly tpEnteGov?: TipoEnteGovernamental;
  readonly imovel?: RtcInfoImovelNt009;
  /** 0 a 1000 ocorrências; array vazio é omitido na serialização. */
  readonly bensMoveis?: readonly RtcInfoBensMoveisNt009[];
  readonly condominios?: RtcInfoCondominiosNt009;
  readonly valores: RtcInfoValoresIbsCbsNt009;
}

export interface InfDPSNt009 {
  readonly Id: string;
  readonly tpAmb: TipoAmbienteDps;
  readonly dhEmi: Date;
  readonly verAplic: string;
  readonly serie: string;
  readonly nDPS: string;
  readonly dCompet: Date;
  readonly tpEmit: TipoEmitenteDps;
  /**
   * O XSD nt009 (`TSMotivoEmisTI`) ainda aceita 1–4, mas a **E0031** do Anexo I
   * `20261124` exige, com tpEmit 2 ou 3, o valor `1` (Importação de Serviço) —
   * os motivos 2–4 do nt004 são sempre rejeitados. `buildDpsXml` lança
   * `RuleViolationError('E0031')` para outro valor (ou para a ausência com
   * tpEmit 2/3). O tipo segue o XSD para o parser ser sem perdas: um valor 2–4
   * lido de uma NFS-e é mantido, com `warn` `nfse.parse.rule_violation`.
   */
  readonly cMotivoEmisTI?: MotivoEmissaoTomadorIntermediario;
  /** Obrigatório no nt009 — serializado logo após `cMotivoEmisTI`. */
  readonly finNFSe: FinalidadeNFSe;
  /**
   * Fora do contrato de emissão nt009: o XSD ainda aceita `chNFSeRej`, mas a
   * **E0034** do Anexo I `20261208` rejeita sempre ("Não é permitido informar
   * nenhuma chave de acesso de NFSe"). `buildDpsXml` lança
   * `RuleViolationError('E0034')` se vier preenchido. O tipo segue o XSD para o
   * parser ser sem perdas: o valor lido de uma NFS-e é mantido, com `warn`
   * `nfse.parse.rule_violation`.
   */
  readonly chNFSeRej?: string;
  readonly cLocEmi: string;
  readonly subst?: Substituicao;
  readonly prest: InfoPrestador;
  readonly toma?: InfoPessoaNt009;
  /**
   * Obrigatório em toda DPS nt009 desde o bundle `20261124` (NT 009 item
   * 2.11) — serializado logo após `toma`, com ou sem o grupo `IBSCBS`.
   */
  readonly indDest: IndicadorDestinatario;
  /** Destinatário do serviço, quando distinto do tomador (`indDest = 1`). */
  readonly dest?: RtcInfoDest;
  readonly interm?: InfoPessoaNt009;
  readonly serv: ServNt009;
  readonly valores: InfoValoresNt009;
  readonly IBSCBS?: RtcInfoIbsCbsNt009;
}

export interface DpsNt009 {
  /** Campo sintético da lib (não existe no XML): identifica o layout do documento. */
  readonly layout: 'nt009';
  readonly versao: string;
  readonly infDPS: InfDPSNt009;
  readonly signature?: Signature;
}

/** `TCValoresNFSe` no nt009 — `vCalcDR` virou `vCalcAjusteBCISSQN`. */
export interface ValoresNFSeNt009 {
  readonly vCalcAjusteBCISSQN?: number;
  readonly tpBM?: TipoBeneficioMunicipal;
  readonly vCalcBM?: number;
  readonly vBC?: number;
  readonly pAliqAplic?: number;
  readonly vISSQN?: number;
  readonly vTotalRet?: number;
  readonly vLiq: number;
}

/** `TCRTCValoresIBSCBS` no nt009 — `vBC` opcional; `vCalcReeRepRes` substituído. */
export interface RtcValoresIbsCbsNt009 {
  readonly vBC?: number;
  readonly vCalcAjusteBCLocImoveis?: number;
  readonly vCalcAjusteBCIBSCBS?: number;
  readonly uf: RtcValoresIbsCbsUF;
  readonly mun: RtcValoresIbsCbsMun;
  readonly fed: RtcValoresIbsCbsFed;
}

/** `TCRTCTotalCIBS` no nt009 — `gIBS`/`gCBS` passaram a `minOccurs="0"`. */
export interface RtcTotalCIbsNt009 {
  readonly vTotNF: number;
  readonly gIBS?: RtcTotalIbs;
  readonly gCBS?: RtcTotalCbs;
  readonly gTribRegular?: RtcTotalTribRegular;
  readonly gTribCompraGov?: RtcTotalTribCompraGov;
}

/** `TCRTCIBSCBS` no nt009 — localidade de incidência e `valores` passaram a opcionais. */
export interface RtcIbsCbsNt009 {
  readonly cLocalidadeIncid?: string;
  readonly xLocalidadeIncid?: string;
  readonly pRedutor?: number;
  readonly valores?: RtcValoresIbsCbsNt009;
  readonly totCIBS: RtcTotalCIbsNt009;
}

/**
 * `TCEmitRepres` (`infNFSe/emitRepres` e `infEvento/emitRepres`, bundle
 * `20261208`) — representante do emitente: tipo de representação + CNPJ ou
 * CPF do representante.
 */
export interface EmitRepresNt009 {
  readonly indRepresentacao: IndicadorRepresentacaoNt009;
  readonly identificador: IdentificadorEmitente;
}

export interface InfNFSeNt009 {
  readonly Id: string;
  readonly chaveAcesso: string;
  readonly xLocEmi: string;
  readonly xLocPrestacao: string;
  readonly nNFSe: string;
  readonly cLocIncid?: string;
  readonly xLocIncid?: string;
  readonly xTribNac: string;
  readonly xTribMun?: string;
  readonly xNBS?: string;
  readonly verAplic: string;
  readonly ambGer: AmbienteGerador;
  /**
   * Versão da Calculadora de Tributos (IBS/CBS) que gerou a NFS-e — preenchida
   * pela Sefin Nacional (`ambGer = 2`); ausente nas notas compartilhadas por
   * municípios (E1293).
   */
  readonly verCalcIBSCBS?: string;
  readonly tpEmis: TipoEmissao;
  readonly procEmi?: ProcessoEmissao;
  readonly cStat: SituacaoNfse;
  readonly dhProc: Date;
  readonly nDFSe: string;
  readonly emit: Emitente;
  /**
   * Emissão por representação (NT 009 item 2.18) — gerado pela Sefin Nacional
   * só quando a nota é emitida por representante legal ou procurador; ausente
   * nas emissões feitas pelo próprio contribuinte.
   */
  readonly emitRepres?: EmitRepresNt009;
  readonly valores: ValoresNFSeNt009;
  /** `TCInfNFSe/xOutInf` (`minOccurs="0"`) — uso da Adm. Tributária Municipal. */
  readonly xOutInf?: string;
  readonly IBSCBS?: RtcIbsCbsNt009;
  readonly DPS: DpsNt009;
}

export interface NfseNt009 {
  /** Campo sintético da lib (não existe no XML): identifica o layout do documento. */
  readonly layout: 'nt009';
  readonly versao: string;
  readonly infNFSe: InfNFSeNt009;
  readonly signature: Signature;
}
