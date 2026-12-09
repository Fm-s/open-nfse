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
  formatData,
  formatDataHora,
  formatTelefone,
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
  /** Nome do município a partir do código IBGE de 7 dígitos. */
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

export function montarModeloDanfse(nfse: NFSe, opcoes: OpcoesModeloDanfse = {}): DanfseModelo {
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
    servico: {
      codigos: TRACO,
      nbs: TRACO,
      localPrestacao: TRACO,
      descricaoTributacao: TRACO,
      descricaoServico: TRACO,
    },
    issqn: { suprimido: TRACO },
    federal: { irrf: TRACO, cp: TRACO, contribSociais: TRACO },
    ibsCbs: {
      cstClassTrib: TRACO,
      indicadorOperacao: TRACO,
      exclusoesReducoes: TRACO,
      baseCalculo: TRACO,
      reducoesAliquota: TRACO,
      aliquotaIbs: TRACO,
      aliqEfetivaMun: TRACO,
      valorMun: TRACO,
      aliqEfetivaUf: TRACO,
      valorUf: TRACO,
      valorTotalIbs: TRACO,
      aliquotaCbs: TRACO,
      aliqEfetivaCbs: TRACO,
      valorTotalCbs: TRACO,
    },
    total: {
      valorServico: TRACO,
      descontoIncondicionado: TRACO,
      descontoCondicionado: TRACO,
      totalRetencoes: TRACO,
      valorLiquido: TRACO,
      totalIbsCbs: TRACO,
      valorLiquidoMaisIbsCbs: TRACO,
    },
    informacoesComplementares: { texto: '', totaisAproximados: TRACO },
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
    municipioUf = `${texto(inf.xLocEmi)} / ${texto(e.UF)}`;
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
