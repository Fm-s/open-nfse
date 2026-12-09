// Modelo de impressão do DANFSe (NT 008 v1.02, Anexo I): transforma a NFS-e
// tipada em todos os textos que vão para o PDF — já formatados, descritos,
// somados e truncados, com os blocos suprimidos marcados. Função pura, sem
// pdfkit; todo o desvio entre os layouts `nt004` e `nt009` mora aqui.
//
// Os caminhos citados nos comentários são os da NT 008, item 2.4.5. A NT foi
// escrita sobre os campos da versão 1.01; no `nt009` os campos renomeados caem
// nos mesmos quadros.

import type { Emitente, Endereco, IdentificadorPessoa, NFSe } from '../nfse/domain.js';
import { descricao } from './descricoes.js';
import {
  formatCep,
  formatCnpjCpf,
  formatCodTribNac,
  formatData,
  formatDataHora,
  formatMoeda,
  formatNbs,
  formatPercentual,
  formatTelefone,
  semQuebras,
  somar,
  TRACO,
  texto,
  truncar,
  ufDoCodigoIbge,
} from './formato.js';

export interface OpcoesModeloDanfse {
  /** Marca d'água da NT 008 (item 2.5). O XML da NFS-e não carrega essa situação. */
  readonly situacao?: 'cancelada' | 'substituida';
  /** Imprime o bloco opcional de canhoto. */
  readonly canhoto?: boolean;
  /**
   * Nome do município a partir do código IBGE de 7 dígitos. Chamada uma vez
   * para cada endereço nacional lido da DPS — tomador, destinatário,
   * intermediário e, quando não é ele o emitente da nota, o prestador.
   */
  readonly nomeMunicipio?: (codigoIbge: string) => string | undefined;
}

/** Bloco reduzido ao texto fixo da NT 008 (notas 2, 3 e 4 do item 2.4.5). */
export interface BlocoSuprimido {
  readonly suprimido: string;
}

export interface BlocoPessoa {
  readonly documento: string;
  readonly inscricaoMunicipal: string;
  readonly telefone: string;
  readonly nome: string;
  readonly municipioUf: string;
  readonly ibgeCep: string;
  readonly endereco: string;
  readonly email: string;
}

export interface BlocoIssqn {
  readonly tipoTributacao: string;
  readonly localIncidencia: string;
  readonly regimeEspecial: string;
  readonly tipoImunidade: string;
  readonly suspensao: string;
  readonly numeroProcesso: string;
  /** Linha do Benefício Municipal; ausente quando nenhum dos quatro campos existe (nota 5). */
  readonly beneficio?: {
    readonly tipo: string;
    readonly calculo: string;
    readonly deducoesReducoes: string;
    readonly descontoIncondicionado: string;
  };
  readonly baseCalculo: string;
  readonly aliquota: string;
  readonly retencao: string;
  readonly issqnApurado: string;
}

export interface DanfseModelo {
  readonly cabecalho: {
    /** Ausente quando o código de tributação nacional é do item 99. */
    readonly municipio?: string;
    readonly ambienteGerador: string;
    readonly tipoAmbiente: string;
    readonly semValidadeJuridica: boolean;
  };
  readonly identificacao: {
    readonly chave: string;
    readonly numeroNfse: string;
    readonly competencia: string;
    readonly emissaoNfse: string;
    readonly numeroDps: string;
    readonly serieDps: string;
    readonly emissaoDps: string;
    readonly emitente: string;
    readonly situacao: string;
    readonly finalidade: string;
  };
  readonly urlQrCode: string;
  readonly prestador: BlocoPessoa & {
    readonly simplesNacional: string;
    readonly regimeApuracaoSN: string;
  };
  readonly tomador: BlocoPessoa | BlocoSuprimido;
  readonly destinatario: BlocoPessoa | BlocoSuprimido;
  readonly intermediario: BlocoPessoa | BlocoSuprimido;
  readonly servico: {
    readonly codigos: string;
    readonly nbs: string;
    readonly localPrestacao: string;
    readonly descricaoTributacao: string;
    readonly descricaoServico: string;
  };
  readonly issqn: BlocoIssqn | BlocoSuprimido;
  readonly federal: {
    readonly irrf: string;
    readonly cp: string;
    readonly contribSociais: string;
    /** Só para competência até 2026 (nota 6). */
    readonly linhaPisCofins?: {
      readonly pis: string;
      readonly cofins: string;
      readonly descricao: string;
    };
  };
  readonly ibsCbs: {
    readonly cstClassTrib: string;
    readonly indicadorOperacao: string;
    readonly exclusoesReducoes: string;
    readonly baseCalculo: string;
    readonly reducoesAliquota: string;
    readonly aliquotaIbs: string;
    readonly aliqEfetivaMun: string;
    readonly valorMun: string;
    readonly aliqEfetivaUf: string;
    readonly valorUf: string;
    readonly valorTotalIbs: string;
    readonly aliquotaCbs: string;
    readonly aliqEfetivaCbs: string;
    readonly valorTotalCbs: string;
  };
  readonly total: {
    readonly valorServico: string;
    readonly descontoIncondicionado: string;
    readonly descontoCondicionado: string;
    readonly totalRetencoes: string;
    readonly valorLiquido: string;
    readonly totalIbsCbs: string;
    readonly valorLiquidoMaisIbsCbs: string;
  };
  readonly informacoesComplementares: {
    /** Partes unidas por ` | `; vazio quando não há nenhuma. */
    readonly texto: string;
    /** Linha fixa da nota 10 — nunca truncada. */
    readonly totaisAproximados: string;
  };
  readonly marcaDagua?: 'CANCELADA' | 'SUBSTITUÍDA';
  readonly canhoto?: { readonly numeroEChave: string };
}

// NT 008, item 2.4.3. O endereço de Produção Restrita não consta da NT: uma
// nota de homologação não existe no portal de produção.
const URL_CONSULTA_PRODUCAO = 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=';
const URL_CONSULTA_RESTRITA =
  'https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=1&chave=';

const TOMADOR_NAO_IDENTIFICADO = 'TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e';
const DESTINATARIO_NAO_IDENTIFICADO = 'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e';
const DESTINATARIO_E_O_TOMADOR = 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO';
const INTERMEDIARIO_NAO_IDENTIFICADO = 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e';

/** O que os grupos `prest`, `toma`, `dest` e `interm` da DPS têm em comum. */
interface FontePessoa {
  readonly identificador: IdentificadorPessoa;
  readonly IM?: string;
  readonly xNome?: string;
  readonly end?: Endereco;
  readonly fone?: string;
  readonly email?: string;
}

export function montarModeloDanfse(
  nfse: NFSe,
  opcoesInformadas?: OpcoesModeloDanfse,
): DanfseModelo {
  // `null` de um chamador JS vale como opções ausentes.
  const opcoes: OpcoesModeloDanfse = opcoesInformadas ?? {};
  const inf = nfse.infNFSe;
  const dps = inf.DPS.infDPS;
  const homologacao = dps.tpAmb === '2';
  const pessoa = (fonte: FontePessoa) => blocoPessoa(fonte, nfse, opcoes);

  return {
    cabecalho: {
      // "Não exibir, quando o item do cód. de tributação nacional informado for 99."
      ...(dps.serv.cServ.cTribNac.startsWith('99')
        ? {}
        : { municipio: `Município: ${texto(inf.xLocEmi)} / ${inf.emit.enderNac.UF}` }),
      ambienteGerador: `Ambiente Gerador: ${inf.ambGer} - ${descricao('ambGer', inf.ambGer)}`,
      tipoAmbiente: `Tipo de Ambiente: ${dps.tpAmb} - ${descricao('tpAmb', dps.tpAmb)}`,
      semValidadeJuridica: homologacao,
    },
    identificacao: {
      chave: inf.chaveAcesso,
      numeroNfse: texto(inf.nNFSe),
      competencia: formatData(dps.dCompet),
      emissaoNfse: formatDataHora(inf.dhProc),
      numeroDps: texto(dps.nDPS),
      serieDps: texto(dps.serie),
      emissaoDps: formatDataHora(dps.dhEmi),
      emitente: descricao('tpEmit', dps.tpEmit),
      situacao: truncar(descricao('cStat', inf.cStat), 40),
      finalidade: truncar(descricao('finNFSe', finalidade(nfse)), 40),
    },
    urlQrCode: `${homologacao ? URL_CONSULTA_RESTRITA : URL_CONSULTA_PRODUCAO}${inf.chaveAcesso}`,
    prestador: {
      ...pessoa(dps.prest),
      simplesNacional: truncar(descricao('opSimpNac', dps.prest.regTrib.opSimpNac), 40),
      regimeApuracaoSN: truncar(descricao('regApTribSN', dps.prest.regTrib.regApTribSN), 80),
    },
    tomador: dps.toma ? pessoa(dps.toma) : { suprimido: TOMADOR_NAO_IDENTIFICADO },
    destinatario: blocoDestinatario(nfse, pessoa),
    intermediario: dps.interm ? pessoa(dps.interm) : { suprimido: INTERMEDIARIO_NAO_IDENTIFICADO },
    servico: blocoServico(nfse),
    issqn: blocoIssqn(nfse),
    federal: blocoFederal(nfse),
    ibsCbs: blocoIbsCbs(nfse),
    total: {
      valorServico: formatMoeda(dps.valores.vServPrest.vServ),
      descontoIncondicionado: formatMoeda(dps.valores.vDescCondIncond?.vDescIncond),
      descontoCondicionado: formatMoeda(dps.valores.vDescCondIncond?.vDescCond),
      totalRetencoes: formatMoeda(inf.valores.vTotalRet),
      valorLiquido: formatMoeda(inf.valores.vLiq),
      totalIbsCbs: formatMoeda(
        somar(inf.IBSCBS?.totCIBS.gIBS?.vIBSTot, inf.IBSCBS?.totCIBS.gCBS?.vCBS),
      ),
      valorLiquidoMaisIbsCbs: formatMoeda(inf.IBSCBS?.totCIBS.vTotNF),
    },
    informacoesComplementares: {
      texto: textoComplementar(nfse),
      totaisAproximados: totaisAproximados(nfse),
    },
    ...marcaDagua(opcoes.situacao),
    ...(opcoes.canhoto === true
      ? { canhoto: { numeroEChave: `${texto(inf.nNFSe)} / ${inf.chaveAcesso}` } }
      : {}),
  };
}

/** `finNFSe`: dentro do grupo IBSCBS no nt004, na raiz da DPS no nt009. */
function finalidade(nfse: NFSe): string | undefined {
  return nfse.layout === 'nt004'
    ? nfse.infNFSe.DPS.infDPS.IBSCBS?.finNFSe
    : nfse.infNFSe.DPS.infDPS.finNFSe;
}

// A situação vem só da opção: `cStat` 102/103 são Decisão Judicial/Avulsa, e
// `subst/chSubstda` fica na nota que substitui, não na substituída.
function marcaDagua(situacao: unknown): { marcaDagua?: 'CANCELADA' | 'SUBSTITUÍDA' } {
  if (situacao === 'cancelada') return { marcaDagua: 'CANCELADA' };
  if (situacao === 'substituida') return { marcaDagua: 'SUBSTITUÍDA' };
  return {};
}

function blocoDestinatario(
  nfse: NFSe,
  pessoa: (fonte: FontePessoa) => BlocoPessoa,
): BlocoPessoa | BlocoSuprimido {
  // `indDest`/`dest`: dentro do grupo IBSCBS no nt004, na raiz da DPS no nt009.
  const grupo = nfse.layout === 'nt004' ? nfse.infNFSe.DPS.infDPS.IBSCBS : nfse.infNFSe.DPS.infDPS;
  if (grupo?.indDest === '0') return { suprimido: DESTINATARIO_E_O_TOMADOR };
  return grupo?.dest ? pessoa(grupo.dest) : { suprimido: DESTINATARIO_NAO_IDENTIFICADO };
}

/** CNPJ/CPF normalizado, para comparar a parte com o emitente da NFS-e. */
function cnpjOuCpf(identificador: IdentificadorPessoa): string | undefined {
  const valor =
    'CNPJ' in identificador
      ? identificador.CNPJ
      : 'CPF' in identificador
        ? identificador.CPF
        : undefined;
  return valor?.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

function documento(identificador: IdentificadorPessoa): string {
  if ('CNPJ' in identificador) return formatCnpjCpf(identificador.CNPJ);
  if ('CPF' in identificador) return formatCnpjCpf(identificador.CPF);
  if ('NIF' in identificador) return texto(identificador.NIF);
  return descricao('cNaoNIF', identificador.cNaoNIF);
}

function logradouro(e: {
  xLgr: string;
  nro: string;
  xCpl?: string | undefined;
  xBairro: string;
}): string {
  const partes = [e.xLgr, e.nro, e.xCpl, e.xBairro].map((p) => p?.trim()).filter(Boolean);
  return partes.length > 0 ? truncar(partes.join(', '), 80) : TRACO;
}

function nomeDoMunicipio(cMun: string, opcoes: OpcoesModeloDanfse): string {
  if (!opcoes.nomeMunicipio) return TRACO;
  try {
    const nome: unknown = opcoes.nomeMunicipio(cMun);
    return typeof nome === 'string' ? texto(nome) : TRACO;
  } catch {
    // Um lookup do chamador que falha não pode impedir a geração do DANFSe.
    return TRACO;
  }
}

/**
 * Bloco de identificação de prestador, tomador, destinatário ou intermediário.
 *
 * Cada campo vem do grupo da parte na DPS. Quem emitiu a nota não pode
 * informar o próprio nome/endereço na DPS (regra E0121 para o prestador): a
 * Sefin os grava em `infNFSe/emit`. Por isso, o que faltar no grupo é lido de
 * `emit` quando o CNPJ/CPF da parte é o do emitente.
 */
function blocoPessoa(fonte: FontePessoa, nfse: NFSe, opcoes: OpcoesModeloDanfse): BlocoPessoa {
  const inf = nfse.infNFSe;
  const doc = cnpjOuCpf(fonte.identificador);
  const emit: Emitente | undefined =
    doc !== undefined && doc === cnpjOuCpf(inf.emit.identificador) ? inf.emit : undefined;

  let municipioUf = TRACO;
  let ibgeCep = TRACO;
  let endereco = TRACO;
  if (fonte.end) {
    const loc = fonte.end.localidade;
    endereco = logradouro(fonte.end);
    if ('endNac' in loc) {
      const { cMun, CEP } = loc.endNac;
      municipioUf = `${nomeDoMunicipio(cMun, opcoes)} / ${ufDoCodigoIbge(cMun) ?? TRACO}`;
      ibgeCep = `${texto(cMun)} / ${formatCep(CEP)}`;
    } else {
      municipioUf = `${texto(loc.endExt.xCidade)} / ${texto(loc.endExt.xEstProvReg)}`;
      ibgeCep = `${texto(loc.endExt.cPais)} / ${texto(loc.endExt.cEndPost)}`;
    }
  } else if (emit) {
    const e = emit.enderNac;
    endereco = logradouro(e);
    // `xLocEmi` é o nome do município de emissão (`cLocEmi`): só serve de nome
    // para o endereço do emitente quando os dois códigos coincidem.
    const nome =
      e.cMun === inf.DPS.infDPS.cLocEmi ? texto(inf.xLocEmi) : nomeDoMunicipio(e.cMun, opcoes);
    municipioUf = `${nome} / ${texto(e.UF)}`;
    ibgeCep = `${texto(e.cMun)} / ${formatCep(e.CEP)}`;
  }

  return {
    documento: documento(fonte.identificador),
    inscricaoMunicipal: texto(fonte.IM ?? emit?.IM),
    telefone: formatTelefone(fonte.fone ?? emit?.fone),
    nome: truncar(texto(fonte.xNome ?? emit?.xNome), 80),
    municipioUf,
    ibgeCep,
    endereco,
    email: truncar(texto(fonte.email ?? emit?.email), 80),
  };
}

function blocoServico(nfse: NFSe): DanfseModelo['servico'] {
  const inf = nfse.infNFSe;
  const { locPrest, cServ } = inf.DPS.infDPS.serv;
  // UF pela tabela do IBGE e país pelo código ISO de 2 letras ("Ex.: BR").
  const [uf, pais] =
    'cLocPrestacao' in locPrest
      ? [ufDoCodigoIbge(locPrest.cLocPrestacao) ?? TRACO, 'BR']
      : [TRACO, texto(locPrest.cPaisPrestacao)];
  return {
    codigos: `${formatCodTribNac(cServ.cTribNac)} / ${texto(cServ.cTribMun)}`,
    nbs: formatNbs(cServ.cNBS),
    localPrestacao: `${texto(inf.xLocPrestacao)} / ${uf} / ${pais}`,
    // "SE xTribMun <> '' ENTAO Descrição Municipal SENAO Descrição Nacional."
    descricaoTributacao: truncar(texto(inf.xTribMun?.trim() ? inf.xTribMun : inf.xTribNac), 170),
    descricaoServico: truncar(texto(cServ.xDescServ), 1300),
  };
}

/** Soma dos ajustes da base de cálculo calculados pela Sefin no grupo IBSCBS da NFS-e. */
function ajustesBcIbsCbs(nfse: NFSe): number | undefined {
  if (nfse.layout === 'nt004') return nfse.infNFSe.IBSCBS?.valores.vCalcReeRepRes;
  const valores = nfse.infNFSe.IBSCBS?.valores;
  return somar(valores?.vCalcAjusteBCIBSCBS, valores?.vCalcAjusteBCLocImoveis);
}

/** Dedução/redução da base do ISSQN: calculada pela Sefin ou, na falta, a informada na DPS. */
function deducaoIssqn(nfse: NFSe): number | undefined {
  if (nfse.layout === 'nt009') {
    const ajuste = nfse.infNFSe.DPS.infDPS.valores.vAjusteBC?.ajusteIssqn;
    return (
      nfse.infNFSe.valores.vCalcAjusteBCISSQN ??
      (ajuste && 'vAjusteBCISSQN' in ajuste ? ajuste.vAjusteBCISSQN : undefined)
    );
  }
  const informada = nfse.infNFSe.DPS.infDPS.valores.vDedRed;
  return (
    nfse.infNFSe.valores.vCalcDR ?? (informada && 'vDR' in informada ? informada.vDR : undefined)
  );
}

const ISSQN_NAO_SUJEITA = 'TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN';

function blocoIssqn(nfse: NFSe): BlocoIssqn | BlocoSuprimido {
  const inf = nfse.infNFSe;
  const dps = inf.DPS.infDPS;
  const tribMun = dps.valores.trib?.tribMun;
  // Nota 4: operação sem incidência do ISSQN — a nota não traz o grupo de
  // tributação (possível no nt009) ou declara "4 - Não Incidência".
  if (!tribMun || tribMun.tribISSQN === '4') return { suprimido: ISSQN_NAO_SUJEITA };

  const tipoBeneficio = inf.valores.tpBM;
  const calculoBeneficio =
    inf.valores.vCalcBM ??
    (tribMun.BM && 'vRedBCBM' in tribMun.BM ? tribMun.BM.vRedBCBM : undefined);
  const deducoes = somar(deducaoIssqn(nfse), ajustesBcIbsCbs(nfse));
  const descontoIncondicionado = dps.valores.vDescCondIncond?.vDescIncond;
  // Nota 5: a linha pode ser suprimida quando nenhum dos seus campos existe.
  const temLinhaBeneficio = [
    tipoBeneficio,
    calculoBeneficio,
    deducoes,
    descontoIncondicionado,
  ].some((v) => v !== undefined);

  return {
    tipoTributacao: descricao('tribISSQN', tribMun.tribISSQN),
    // País: o do resultado do serviço; "BR" quando a incidência é num município
    // brasileiro; sem um nem outro, nada a imprimir.
    localIncidencia: concatenar(
      inf.xLocIncid,
      ufDoCodigoIbge(inf.cLocIncid),
      tribMun.cPaisResult ?? (inf.cLocIncid ? 'BR' : undefined),
    ),
    // `regEspTrib` é obrigatório no XSD: esta linha nunca fica vazia.
    regimeEspecial: truncar(descricao('regEspTrib', dps.prest.regTrib.regEspTrib), 27),
    tipoImunidade: truncar(descricao('tpImunidade', tribMun.tpImunidade), 40),
    suspensao: truncar(descricao('tpSusp', tribMun.exigSusp?.tpSusp), 40),
    numeroProcesso: texto(tribMun.exigSusp?.nProcesso),
    ...(temLinhaBeneficio
      ? {
          beneficio: {
            tipo: truncar(descricao('tpBM', tipoBeneficio), 40),
            calculo: formatMoeda(calculoBeneficio),
            deducoesReducoes: formatMoeda(deducoes),
            descontoIncondicionado: formatMoeda(descontoIncondicionado),
          },
        }
      : {}),
    baseCalculo: formatMoeda(inf.valores.vBC),
    aliquota: formatPercentual(inf.valores.pAliqAplic),
    retencao: descricao('tpRetISSQN', tribMun.tpRetISSQN),
    issqnApurado: formatMoeda(inf.valores.vISSQN),
  };
}

function blocoFederal(nfse: NFSe): DanfseModelo['federal'] {
  const dps = nfse.infNFSe.DPS.infDPS;
  const tribFed = dps.valores.trib?.tribFed;
  const pisCofins = tribFed?.piscofins;
  // NT 008 v1.02: "Quando tpRetPisCofins = 1 (PIS/COFINS Retido)", PIS e COFINS
  // entram nas contribuições sociais retidas e saem zerados do débito próprio.
  // A NT não trata os códigos 3 a 9 da NT 007.
  const pisCofinsRetidos = pisCofins?.tpRetPisCofins === '1';
  // Nota 6: a linha de PIS/COFINS só existe para competência até 2026.
  const anoCompetencia = Number(formatData(dps.dCompet).slice(-4));
  const imprimeLinhaPisCofins = !(anoCompetencia > 2026);

  return {
    irrf: formatMoeda(tribFed?.vRetIRRF),
    cp: formatMoeda(tribFed?.vRetCP),
    contribSociais: formatMoeda(
      pisCofinsRetidos
        ? somar(tribFed?.vRetCSLL, pisCofins?.vPis, pisCofins?.vCofins)
        : tribFed?.vRetCSLL,
    ),
    ...(imprimeLinhaPisCofins
      ? {
          linhaPisCofins: {
            pis: formatMoeda(pisCofinsRetidos ? 0 : pisCofins?.vPis),
            cofins: formatMoeda(pisCofinsRetidos ? 0 : pisCofins?.vCofins),
            descricao: truncar(descricao('tpRetPisCofins', pisCofins?.tpRetPisCofins), 35),
          },
        }
      : {}),
  };
}

/** Junta as partes com ` / `; o campo inteiro vira traço quando nenhuma existe. */
function concatenar(...partes: (string | undefined)[]): string {
  return partes.every((p) => p === undefined || p === TRACO)
    ? TRACO
    : partes.map((p) => p ?? TRACO).join(' / ');
}

function blocoIbsCbs(nfse: NFSe): DanfseModelo['ibsCbs'] {
  const inf = nfse.infNFSe;
  const dps = inf.DPS.infDPS;
  const calculado = inf.IBSCBS;
  // CST/cClassTrib: em `trib/gIBSCBS` no nt004, direto em `trib` no nt009.
  const classificacao =
    nfse.layout === 'nt004'
      ? nfse.infNFSe.DPS.infDPS.IBSCBS?.valores.trib.gIBSCBS
      : nfse.infNFSe.DPS.infDPS.IBSCBS?.valores.trib;
  const pisCofins = dps.valores.trib?.tribFed?.piscofins;
  const valores = calculado?.valores;
  const totais = calculado?.totCIBS;
  const semGrupo = calculado === undefined && dps.IBSCBS === undefined;

  return {
    cstClassTrib: concatenar(classificacao?.CST, classificacao?.cClassTrib),
    indicadorOperacao: concatenar(
      dps.IBSCBS?.cIndOp,
      calculado?.cLocalidadeIncid,
      calculado?.xLocalidadeIncid,
      ufDoCodigoIbge(calculado?.cLocalidadeIncid),
    ),
    // "Somatório de todos estes campos" — só faz sentido numa nota com IBS/CBS.
    exclusoesReducoes: formatMoeda(
      semGrupo
        ? undefined
        : somar(
            dps.valores.vDescCondIncond?.vDescIncond,
            ajustesBcIbsCbs(nfse),
            inf.valores.vISSQN,
            pisCofins?.vPis,
            pisCofins?.vCofins,
          ),
    ),
    baseCalculo: formatMoeda(valores?.vBC),
    reducoesAliquota: concatenar(
      percentualOpcional(valores?.uf.pRedAliqUF),
      percentualOpcional(valores?.mun.pRedAliqMun),
      percentualOpcional(valores?.fed.pRedAliqCBS),
    ),
    aliquotaIbs: concatenar(
      percentualOpcional(valores?.uf.pIBSUF),
      percentualOpcional(valores?.mun.pIBSMun),
    ),
    aliqEfetivaMun: formatPercentual(valores?.mun.pAliqEfetMun),
    valorMun: formatMoeda(totais?.gIBS?.gIBSMunTot.vIBSMun),
    aliqEfetivaUf: formatPercentual(valores?.uf.pAliqEfetUF),
    valorUf: formatMoeda(totais?.gIBS?.gIBSUFTot.vIBSUF),
    valorTotalIbs: formatMoeda(totais?.gIBS?.vIBSTot),
    aliquotaCbs: formatPercentual(valores?.fed.pCBS),
    aliqEfetivaCbs: formatPercentual(valores?.fed.pAliqEfetCBS),
    valorTotalCbs: formatMoeda(totais?.gCBS?.vCBS),
  };
}

function percentualOpcional(valor: number | undefined): string | undefined {
  return valor === undefined ? undefined : formatPercentual(valor);
}

/** Inscrições imobiliárias fiscais: a da obra e as do grupo de imóvel do IBS/CBS. */
function inscricoesImobiliarias(nfse: NFSe): (string | undefined)[] {
  const daObra = nfse.infNFSe.DPS.infDPS.serv.obra?.inscImobFisc;
  if (nfse.layout === 'nt004') {
    return [daObra, nfse.infNFSe.DPS.infDPS.IBSCBS?.imovel?.inscImobFisc];
  }
  const unidades = nfse.infNFSe.DPS.infDPS.IBSCBS?.imovel?.gUnidImob ?? [];
  return [daObra, ...unidades.map((u) => u.inscImobFisc)];
}

/**
 * Informações complementares na ordem e com os rótulos da NT 008 (item 2.4.5
 * e notas 7 a 9), separadas por pipes. O campo é um texto corrido: quebras de
 * linha dentro dos valores viram espaço.
 */
function textoComplementar(nfse: NFSe): string {
  const inf = nfse.infNFSe;
  const dps = inf.DPS.infDPS;
  const { infoCompl, obra, atvEvento } = dps.serv;
  const lista = (valores: readonly (string | undefined)[] | undefined) =>
    valores
      ?.map((v) => v?.trim())
      .filter(Boolean)
      .join(', ');

  const partes: [string, string | undefined][] = [
    ['Inf. Cont.', infoCompl?.xInfComp],
    ['NFS-e Subst.', dps.subst?.chSubstda],
    ['Doc. Ref.', infoCompl?.docRef],
    ['Cod. Obra', obra && 'cObra' in obra.identificacao ? obra.identificacao.cObra : undefined],
    ['Insc. Imob.', lista(inscricoesImobiliarias(nfse))],
    [
      'Cod. Evt.',
      atvEvento && 'idAtvEvt' in atvEvento.identificacao
        ? atvEvento.identificacao.idAtvEvt
        : undefined,
    ],
    ['Doc. Tec.', infoCompl?.idDocTec],
    ['Núm. Ped.', infoCompl?.xPed],
    ['Item Ped.', lista(infoCompl?.gItemPed?.xItemPed)],
    ['Inf. A. T. Mun.', inf.xOutInf],
  ];
  const texto = partes
    .map(([rotulo, valor]) => [rotulo, valor === undefined ? '' : semQuebras(valor)] as const)
    .filter(([, valor]) => valor !== '')
    .map(([rotulo, valor]) => `${rotulo}: ${valor}`)
    .join(' | ');
  return truncar(texto, 2000);
}

/** Linha fixa da nota 10 (Lei nº 12.741/2012). */
function totaisAproximados(nfse: NFSe): string {
  const prefixo = 'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: ';
  const tres = (federais: string, estaduais: string, municipais: string) =>
    `${prefixo}Federais: ${federais} ; Estaduais: ${estaduais} ; Municipais: ${municipais}`;
  const totTrib = nfse.infNFSe.DPS.infDPS.valores.trib?.totTrib;

  if (totTrib && 'vTotTrib' in totTrib) {
    const v = totTrib.vTotTrib;
    return tres(formatMoeda(v.vTotTribFed), formatMoeda(v.vTotTribEst), formatMoeda(v.vTotTribMun));
  }
  if (totTrib && 'pTotTrib' in totTrib) {
    const p = totTrib.pTotTrib;
    return tres(
      formatPercentual(p.pTotTribFed),
      formatPercentual(p.pTotTribEst),
      formatPercentual(p.pTotTribMun),
    );
  }
  // A NT só prevê os três valores ou os três percentuais. O Simples Nacional
  // informa uma alíquota única; quem opta por não informar fica com traços.
  if (totTrib && 'pTotTribSN' in totTrib) {
    return `${prefixo}Simples Nacional: ${formatPercentual(totTrib.pTotTribSN)}`;
  }
  return tres(TRACO, TRACO, TRACO);
}
