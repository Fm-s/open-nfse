// Modelo de impressão do DANFSe (NT 008 v1.03): transforma a NFS-e tipada em
// todos os textos que vão para o PDF — já formatados, descritos, somados e
// truncados, com os blocos suprimidos marcados. Função pura, sem pdfkit; todo
// o desvio entre os layouts `nt004` e `nt009` e entre os dois modelos da NT —
// "DANFSe v2.1" (Anexo I) e "DANFSe Especial v1.0" (Anexo II) — mora aqui.
//
// Os caminhos citados nos comentários são os da NT 008 v1.03, itens 2.4.5 e
// 3.4.1, que descrevem os campos da versão 1.02 (`nt009`). Para as notas
// `nt004` vale o mapeamento da NT 008 v1.02, nos mesmos quadros.
//
// Os campos do Simples Nacional que o v2.1 imprime (`regApIBSCBSSN`, `cAtvSN`,
// `vReceitaBrutaSN`, `gTribSN`) são do release 4 da NT 009 e não existem em
// nenhum XSD publicado: `camposSimplesNacional` é o único ponto a preencher
// quando o bundle sair.

import type {
  Emitente,
  Endereco,
  EnderImovelNt009,
  EnderObraEvento,
  IdentificadorPessoa,
  NFSe,
} from '../nfse/domain.js';
import { OpcaoSimplesNacional } from '../nfse/enums.js';
import { descricao } from './descricoes.js';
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
  semQuebras,
  somar,
  TRACO,
  texto,
  truncar,
  ufDoCodigoIbge,
} from './formato.js';
import type { GerarDanfseOptions } from './opcoes.js';

/** A parte das opções de `gerarDanfse` que decide o que é impresso. */
export type OpcoesModeloDanfse = Pick<GerarDanfseOptions, 'situacao' | 'canhoto' | 'nomeMunicipio'>;

/** Bloco reduzido ao texto fixo da NT 008 (notas 2, 3 e 4 do item 2.4.5). */
export interface BlocoSuprimido {
  readonly suprimido: string;
}

export interface BlocoPessoa {
  readonly documento: string;
  /** Ausente no DANFSe Especial, que não exibe o Indicador Municipal (item 3.1). */
  readonly inscricaoMunicipal?: string;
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
  /** Linha do Benefício Municipal; ausente quando nenhum dos quatro campos existe (nota 6). */
  readonly beneficio?: {
    readonly tipo: string;
    readonly calculo: string;
    readonly totalAjustes: string;
    readonly descontoIncondicionado: string;
  };
  readonly baseCalculo: string;
  readonly aliquota: string;
  readonly retencao: string;
  readonly issqnApurado: string;
}

/**
 * Lista de registros de um bloco do DANFSe Especial, já cortada no limite da
 * NT 008 (notas 5 e 6 do item 3.4.1): um registro por linha de texto.
 */
export interface ListaDanfse {
  /** Um registro por entrada, com o texto de cada coluna da lista. */
  readonly registros: readonly (readonly string[])[];
  /** A nota tem mais registros do que os impressos: a lista termina com "(...)". */
  readonly haMais: boolean;
}

/** Os dois modelos da NT 008 v1.03: Anexo I (padrão) e Anexo II (especial). */
export type TipoModeloDanfse = 'padrao' | 'especial';

export interface DanfseModelo {
  readonly tipo: TipoModeloDanfse;
  readonly cabecalho: {
    readonly titulo: 'DANFSe v2.1' | 'DANFSe Especial v1.0';
    /** Só no modelo padrão; ausente quando o código de tributação nacional é do item 99. */
    readonly municipio?: string;
    /** Só no modelo especial (item 3.4). */
    readonly naoSujeitaIssqn?: string;
    /** Só no modelo padrão. */
    readonly ambienteGerador?: string;
    readonly tipoAmbiente: string;
    readonly semValidadeJuridica: boolean;
  };
  /** Títulos e rótulos que mudam de um modelo para o outro. */
  readonly rotulos: {
    readonly prestador: string;
    readonly tomador: string;
    readonly valorServico: string;
    readonly totalRetencoes: string;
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
    /** `regApIBSCBSSN` — campo do release 4 da NT 009; traço até lá. */
    readonly regimeApuracaoIbsCbsSN: string;
  };
  readonly tomador: BlocoPessoa | BlocoSuprimido;
  readonly destinatario: BlocoPessoa | BlocoSuprimido;
  readonly intermediario: BlocoPessoa | BlocoSuprimido;
  readonly servico: {
    readonly titulo: string;
    readonly rotuloCodigos: string;
    readonly codigos: string;
    readonly nbs: string;
    readonly rotuloLocal: string;
    readonly localPrestacao: string;
    readonly descricaoTributacao: string;
    /** Só no modelo especial: `xNBS`, na metade direita da linha sem rótulo. */
    readonly descricaoNbs?: string;
    /** `cAtvSN` — campo do release 4 da NT 009; a linha é suprimida sem dado (nota 6). */
    readonly atividadeSN?: string;
    readonly rotuloDescricao: string;
    readonly descricaoServico: string;
  };
  /** Ausente no modelo especial (operações não sujeitas ao ISSQN). */
  readonly issqn?: BlocoIssqn | BlocoSuprimido;
  readonly federal: {
    readonly irrf: string;
    readonly cp: string;
    readonly contribSociais: string;
    /** Só para competência até fevereiro de 2027 (nota 7 da NT 008, estendida pela ADI 8053). */
    readonly linhaPisCofins?: {
      readonly pis: string;
      readonly cofins: string;
      readonly descricao: string;
    };
  };
  readonly ibsCbs: {
    readonly cstClassTrib: string;
    readonly indicadorOperacao: string;
    readonly ajustesBaseCalculo: string;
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
  /** Bloco "Simples Nacional" (item 2.1.11); ausente para o não optante (item 2.3.3). */
  readonly simplesNacional?: {
    readonly receitaBruta: string;
    /** Suprimida quando nenhum dos quatro campos tem dado (nota 6). */
    readonly linhaAliquotas?: {
      readonly aliquotaIbs: string;
      readonly valorIbs: string;
      readonly aliquotaCbs: string;
      readonly valorCbs: string;
    };
  };
  /** Só no modelo especial: "Imóveis Objeto da Operação" (item 3.1.2). */
  readonly imoveis?: {
    /** `Código IBGE / Município / Sigla UF`. */
    readonly municipio: string;
    readonly vencimentoOriginal: string;
    /** Linha do grupo `gLocacao`; ausente quando a nota não o traz (nota 7). */
    readonly locacao?: {
      readonly copropriedade: string;
      readonly valorOperacao: string;
      readonly descontoIncondicionado: string;
      readonly descontoCondicionado: string;
    };
    /** Colunas: CIB ou endereço, inscrição imobiliária. Até 5 registros (nota 5). */
    readonly unidades?: ListaDanfse;
  };
  /** Só no modelo especial: "Bens Móveis Objeto da Operação" (item 3.1.3). */
  readonly bensMoveis?: {
    /** Colunas: NCM, descrição, quantidade. Até 10 registros (nota 6). */
    readonly itens: ListaDanfse;
  };
  /** Só no modelo especial: "Operações de Condomínios" (item 3.1.4). */
  readonly condominios?: {
    readonly vencimentoOriginal: string;
    /** Colunas: tipo, descrição, valor. Até 5 registros (nota 5). */
    readonly cobrancas: ListaDanfse;
    /** Colunas: tipo, descrição, valor. Até 5 registros (nota 5). */
    readonly descontos?: ListaDanfse;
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
    /**
     * `Inf. Cont.: …` (`xInfComp`), já encurtado ao teto de 2000 caracteres do
     * campo; vazio quando ausente. É a única parte que pode ser abreviada (item
     * 2.1.13) — por isso vai separada das demais.
     */
    readonly infCont: string;
    /** As demais partes, `Rótulo: valor` unidas por ` | `; vazio quando não há nenhuma. */
    readonly demais: string;
    /** Linha fixa da nota 12 — nunca truncada. */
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
  const tipo = tipoDoModelo(nfse);
  const simples = camposSimplesNacional(nfse);
  const padrao = tipo === 'padrao';
  const pessoa = (fonte: FontePessoa) => blocoPessoa(fonte, nfse, opcoes, tipo);
  const blocoDoSimples = blocoSimplesNacional(nfse, simples);
  const tipoAmbiente = `Tipo de Ambiente: ${dps.tpAmb} - ${descricao('tpAmb', dps.tpAmb)}`;

  return {
    tipo,
    cabecalho: padrao
      ? {
          titulo: 'DANFSe v2.1',
          // "Não exibir, quando o item do cód. de tributação nacional informado for 99."
          ...(dps.serv.cServ.cTribNac.startsWith('99')
            ? {}
            : { municipio: `Município: ${texto(inf.xLocEmi)} / ${inf.emit.enderNac.UF}` }),
          ambienteGerador: `Ambiente Gerador: ${inf.ambGer} - ${descricao('ambGer', inf.ambGer)}`,
          tipoAmbiente,
          semValidadeJuridica: homologacao,
        }
      : {
          // Item 3.4: a redação entre aspas do texto; o desenho do Anexo II traz
          // "DANFSe Especial – v1.0".
          titulo: 'DANFSe Especial v1.0',
          naoSujeitaIssqn: 'Operação Não Sujeita ao ISSQN',
          tipoAmbiente,
          semValidadeJuridica: homologacao,
        },
    rotulos: padrao
      ? {
          prestador: 'PRESTADOR / FORNECEDOR',
          tomador: 'TOMADOR / ADQUIRENTE',
          valorServico: 'Valor da Operação / Serviço',
          totalRetencoes: 'Total das Retenções (ISSQN / Federais)',
        }
      : {
          prestador: 'FORNECEDOR',
          tomador: 'ADQUIRENTE',
          valorServico: 'Valor da Oper. / Fornecimento',
          totalRetencoes: 'Total das Retenções Federais',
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
      regimeApuracaoIbsCbsSN: truncar(texto(simples.regimeApuracaoIbsCbs), 40),
    },
    tomador: dps.toma ? pessoa(dps.toma) : { suprimido: TOMADOR_NAO_IDENTIFICADO },
    destinatario: blocoDestinatario(nfse, pessoa),
    intermediario: dps.interm ? pessoa(dps.interm) : { suprimido: INTERMEDIARIO_NAO_IDENTIFICADO },
    servico: blocoServico(nfse, simples, tipo),
    // Item 3.1: o modelo especial não tem o bloco do ISSQN nem o texto de não incidência.
    ...(padrao ? { issqn: blocoIssqn(nfse) } : blocosDoEspecial(nfse, opcoes)),
    federal: blocoFederal(nfse),
    ibsCbs: blocoIbsCbs(nfse, tipo),
    ...(blocoDoSimples ? { simplesNacional: blocoDoSimples } : {}),
    total: {
      valorServico: formatMoeda(dps.valores.vServPrest.vServ),
      descontoIncondicionado: formatMoeda(dps.valores.vDescCondIncond?.vDescIncond),
      descontoCondicionado: formatMoeda(dps.valores.vDescCondIncond?.vDescCond),
      totalRetencoes: formatMoeda(inf.valores.vTotalRet),
      valorLiquido: formatMoeda(inf.valores.vLiq),
      totalIbsCbs: formatMoeda(
        somar(inf.IBSCBS?.totCIBS.gIBS?.vIBSTot, inf.IBSCBS?.totCIBS.gCBS?.vCBS),
      ),
      // "Se o grupo IBSCBS não for informado na DPS, então este campo do DANFSe
      // refletirá o valor gerado em vLiq na NFS-e."
      valorLiquidoMaisIbsCbs: formatMoeda(
        dps.IBSCBS === undefined ? inf.valores.vLiq : inf.IBSCBS?.totCIBS.vTotNF,
      ),
    },
    informacoesComplementares: {
      ...partesComplementares(nfse, tipo),
      totaisAproximados: totaisAproximados(nfse),
    },
    ...marcaDagua(opcoes.situacao),
    ...(opcoes.canhoto === true
      ? { canhoto: { numeroEChave: `${texto(inf.nNFSe)} / ${inf.chaveAcesso}` } }
      : {}),
  };
}

/** Subitens dos novos fatos geradores, impressos no DANFSe Especial (NT 008 v1.03, seção 3). */
const SUBITENS_DO_ESPECIAL = new Set(['9902', '9903', '9904', '9905']);

/**
 * Modelo em que a nota é impressa: o especial para os códigos de tributação
 * nacional 99.02 a 99.05 (cronograma da NT 009: "DANFSe Especial - Novos Fatos
 * Geradores (99.02 a 99.05)"), o padrão para os demais. Não depende do layout.
 */
function tipoDoModelo(nfse: NFSe): TipoModeloDanfse {
  const subitem = nfse.infNFSe.DPS.infDPS.serv.cServ.cTribNac.slice(0, 4);
  return SUBITENS_DO_ESPECIAL.has(subitem) ? 'especial' : 'padrao';
}

function listaDanfse(registros: readonly (readonly string[])[], limite: number): ListaDanfse {
  return { registros: registros.slice(0, limite), haMais: registros.length > limite };
}

/** Notas 5 e 6 do item 3.4.1: registros impressos antes do "(...)". */
const LIMITE_LISTA = { unidades: 5, bensMoveis: 10, cobrancas: 5, descontos: 5 } as const;

/** Unidade imobiliária: o CIB ou o endereço concatenado ("ccc, ccc, ccc, ccc, CEP nn.nnn-nnn"). */
function identificacaoDaUnidade(
  id: { readonly cCIB: string } | { readonly end: EnderObraEvento | EnderImovelNt009 },
): string {
  if ('cCIB' in id) return truncar(texto(id.cCIB), 80);
  const { end } = id;
  const postal = 'CEP' in end ? `CEP ${formatCep(end.CEP)}` : texto(end.endExt.cEndPost);
  const partes = [end.xLgr, end.nro, end.xCpl, end.xBairro, postal]
    .map((p) => p?.trim())
    .filter(Boolean);
  return truncar(partes.join(', '), 80);
}

function blocoImoveis(nfse: NFSe, opcoes: OpcoesModeloDanfse): DanfseModelo['imoveis'] {
  const unidade = (u: {
    readonly inscImobFisc?: string;
    readonly identificacao: Parameters<typeof identificacaoDaUnidade>[0];
  }) => [identificacaoDaUnidade(u.identificacao), truncar(texto(u.inscImobFisc), 40)];

  if (nfse.layout === 'nt004') {
    // O grupo `imovel` da versão 1.01 é uma única unidade, sem município nem locação.
    const imovel = nfse.infNFSe.DPS.infDPS.IBSCBS?.imovel;
    if (!imovel) return undefined;
    return {
      municipio: TRACO,
      vencimentoOriginal: TRACO,
      unidades: listaDanfse([unidade(imovel)], LIMITE_LISTA.unidades),
    };
  }
  const imovel = nfse.infNFSe.DPS.infDPS.IBSCBS?.imovel;
  if (!imovel) return undefined;
  const { cMun, gLocacao, gUnidImob } = imovel;
  return {
    municipio: `${texto(cMun)} / ${nomeDoMunicipio(cMun, opcoes)} / ${ufDoCodigoIbge(cMun) ?? TRACO}`,
    vencimentoOriginal: formatData(gLocacao?.dVencOrig),
    // Nota 7: a linha some quando a nota não traz o grupo (caso do 99.05).
    ...(gLocacao
      ? {
          locacao: {
            copropriedade: formatPercentual(gLocacao.pCopropriedade),
            valorOperacao: formatMoeda(gLocacao.vTotOper),
            descontoIncondicionado: formatMoeda(gLocacao.vDescIncondTot),
            descontoCondicionado: formatMoeda(gLocacao.vDescCondTot),
          },
        }
      : {}),
    ...(gUnidImob && gUnidImob.length > 0
      ? { unidades: listaDanfse(gUnidImob.map(unidade), LIMITE_LISTA.unidades) }
      : {}),
  };
}

/**
 * Blocos próprios do DANFSe Especial (itens 3.1.2 a 3.1.4). Bens móveis e
 * condomínios só existem no XSD da versão 1.02.
 */
function blocosDoEspecial(
  nfse: NFSe,
  opcoes: OpcoesModeloDanfse,
): Pick<DanfseModelo, 'imoveis' | 'bensMoveis' | 'condominios'> {
  const imoveis = blocoImoveis(nfse, opcoes);
  const grupo = nfse.layout === 'nt009' ? nfse.infNFSe.DPS.infDPS.IBSCBS : undefined;
  const bens = grupo?.bensMoveis ?? [];
  const condominios = grupo?.condominios;
  const descontos = condominios?.gDesconto ?? [];
  return {
    ...(imoveis ? { imoveis } : {}),
    ...(bens.length > 0
      ? {
          bensMoveis: {
            itens: listaDanfse(
              bens.map((b) => [
                formatNcm(b.cNCMBemMovel),
                truncar(texto(b.xNCMBemMovel), 80),
                texto(b.qtdNCMBemMovel),
              ]),
              LIMITE_LISTA.bensMoveis,
            ),
          },
        }
      : {}),
    ...(condominios
      ? {
          condominios: {
            vencimentoOriginal: formatData(condominios.dVencOrig),
            cobrancas: listaDanfse(
              condominios.gCobranca.map((c) => [
                truncar(descricao('tpCobranca', c.tpCobranca), 40),
                truncar(texto(c.xTpCobranca), 80),
                formatMoeda(c.vCobranca),
              ]),
              LIMITE_LISTA.cobrancas,
            ),
            ...(descontos.length > 0
              ? {
                  descontos: listaDanfse(
                    descontos.map((d) => [
                      truncar(descricao('tpDesconto', d.tpDesconto), 40),
                      truncar(texto(d.xTpDesconto), 80),
                      formatMoeda(d.vDesconto),
                    ]),
                    LIMITE_LISTA.descontos,
                  ),
                }
              : {}),
          },
        }
      : {}),
  };
}

/** Campos do Simples Nacional que o DANFSe v2.1 imprime e que só chegam com o release 4 da NT 009. */
interface CamposSimplesNacional {
  /** Descrição de `prest/regTrib/regApIBSCBSSN`. */
  readonly regimeApuracaoIbsCbs?: string;
  /** Descrição de `serv/cServ/cAtvSN`. */
  readonly atividade?: string;
  /** `infNFSe/IBSCBS/valores/vReceitaBrutaSN`. */
  readonly receitaBruta?: number;
  /** `infNFSe/IBSCBS/totCIBS/gTribSN`. */
  readonly aliquotas?: {
    readonly pIBSSN?: number;
    readonly vIBSSN?: number;
    readonly pCBSSN?: number;
    readonly vCBSSN?: number;
  };
}

/**
 * Nenhum desses campos existe nos XSDs publicados (bundle `20261208`): nada é
 * lido da nota. Quando o bundle do release 4 for adotado, é aqui — e só aqui —
 * que eles passam a ser lidos.
 */
function camposSimplesNacional(_nfse: NFSe): CamposSimplesNacional {
  return {};
}

function blocoSimplesNacional(
  nfse: NFSe,
  simples: CamposSimplesNacional,
): DanfseModelo['simplesNacional'] {
  // Item 2.3.3 e nota 5: o bloco pode ser suprimido para o não optante.
  if (nfse.infNFSe.DPS.infDPS.prest.regTrib.opSimpNac === OpcaoSimplesNacional.NaoOptante) {
    return undefined;
  }
  const a = simples.aliquotas;
  // Nota 6: a linha some quando nenhum dos seus campos tem dado.
  const temAliquotas =
    a !== undefined && [a.pIBSSN, a.vIBSSN, a.pCBSSN, a.vCBSSN].some((v) => v !== undefined);
  return {
    receitaBruta: formatMoeda(simples.receitaBruta),
    ...(temAliquotas
      ? {
          linhaAliquotas: {
            aliquotaIbs: formatPercentual(a.pIBSSN),
            valorIbs: formatMoeda(a.vIBSSN),
            aliquotaCbs: formatPercentual(a.pCBSSN),
            valorCbs: formatMoeda(a.vCBSSN),
          },
        }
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
function blocoPessoa(
  fonte: FontePessoa,
  nfse: NFSe,
  opcoes: OpcoesModeloDanfse,
  tipo: TipoModeloDanfse,
): BlocoPessoa {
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
    // Item 3.1: o DANFSe Especial não exibe o Indicador Municipal de nenhum participante.
    ...(tipo === 'padrao' ? { inscricaoMunicipal: texto(fonte.IM ?? emit?.IM) } : {}),
    telefone: formatTelefone(fonte.fone ?? emit?.fone),
    nome: truncar(texto(fonte.xNome ?? emit?.xNome), 80),
    municipioUf,
    ibgeCep,
    endereco,
    email: truncar(texto(fonte.email ?? emit?.email), 80),
  };
}

function blocoServico(
  nfse: NFSe,
  simples: CamposSimplesNacional,
  tipo: TipoModeloDanfse,
): DanfseModelo['servico'] {
  const inf = nfse.infNFSe;
  const { locPrest, cServ } = inf.DPS.infDPS.serv;
  // UF pela tabela do IBGE e país pelo código ISO de 2 letras ("Ex.: BR").
  const [uf, pais] =
    'cLocPrestacao' in locPrest
      ? [ufDoCodigoIbge(locPrest.cLocPrestacao) ?? TRACO, 'BR']
      : [TRACO, texto(locPrest.cPaisPrestacao)];
  const localPrestacao = `${texto(inf.xLocPrestacao)} / ${uf} / ${pais}`;
  const atividadeSN =
    simples.atividade === undefined ? {} : { atividadeSN: truncar(simples.atividade, 170) };
  const descricaoServico = truncar(texto(cServ.xDescServ), 1300);
  if (tipo === 'especial') {
    // Item 3.1.1 e Anexo II: só o código nacional; descrições nacional e da NBS
    // lado a lado, sem rótulo, com 80 caracteres cada.
    return {
      titulo: 'OPERAÇÃO / FORNECIMENTO',
      rotuloCodigos: 'Código de Tributação Nacional',
      codigos: formatCodTribNac(cServ.cTribNac),
      nbs: formatNbs(cServ.cNBS),
      rotuloLocal: 'Local da Operação / Sigla UF / País',
      localPrestacao,
      descricaoTributacao: truncar(texto(inf.xTribNac), 80),
      descricaoNbs: truncar(texto(inf.xNBS), 80),
      ...atividadeSN,
      rotuloDescricao: 'Descrição da Operação',
      descricaoServico,
    };
  }
  return {
    titulo: 'SERVIÇO PRESTADO',
    rotuloCodigos: 'Código de Tributação Nacional / Municipal',
    codigos: `${formatCodTribNac(cServ.cTribNac)} / ${texto(cServ.cTribMun)}`,
    nbs: formatNbs(cServ.cNBS),
    rotuloLocal: 'Local da Prestação / Sigla UF / País',
    localPrestacao,
    // "SE xTribMun <> '' ENTAO Descrição Municipal SENAO Descrição Nacional."
    descricaoTributacao: truncar(texto(inf.xTribMun?.trim() ? inf.xTribMun : inf.xTribNac), 170),
    ...atividadeSN,
    rotuloDescricao: 'Descrição do Serviço',
    descricaoServico,
  };
}

/**
 * "Ajustes da Base de Cálculo" do IBS/CBS (itens 2.4.5 e 3.4.1): somatório que
 * a NT manda imprimir sem sinal — `vAjusteBCIBSCBSComExt` pode torná-lo negativo.
 * No modelo padrão entra o `vISSQN`; no especial, sem ISSQN, entra o ajuste da
 * locação de imóveis. No nt004 vale o somatório da NT 008 v1.02.
 */
function ajustesBcIbsCbs(nfse: NFSe, tipo: TipoModeloDanfse): number | undefined {
  const dps = nfse.infNFSe.DPS.infDPS;
  const pisCofins = dps.valores.trib?.tribFed?.piscofins;
  const comuns = [
    dps.valores.vDescCondIncond?.vDescIncond,
    tipo === 'padrao' ? nfse.infNFSe.valores.vISSQN : undefined,
    pisCofins?.vPis,
    pisCofins?.vCofins,
  ];
  if (nfse.layout === 'nt004') {
    return somar(...comuns, nfse.infNFSe.IBSCBS?.valores.vCalcReeRepRes);
  }
  const valores = nfse.infNFSe.IBSCBS?.valores;
  return somar(
    ...comuns,
    valores?.vCalcAjusteBCIBSCBS,
    tipo === 'especial' ? valores?.vCalcAjusteBCLocImoveis : undefined,
    nfse.infNFSe.DPS.infDPS.valores.vAjusteBC?.vAjusteBCIBSCBSComExt,
  );
}

/**
 * "Total de Ajustes (Deduções/Reduções)" do bloco do ISSQN — NT 008 v1.03.01:
 * `vRedBCBM + vAjusteBCISSQN + vCalcAjusteBCISSQN`, sem o ajuste do IBS/CBS.
 * As duas parcelas de ajuste se somam: `vCalcAjusteBCISSQN` vem do percentual
 * ou dos documentos, `vAjusteBCISSQN` é o valor informado (Anexo I, regra E1295).
 *
 * A NT só cita os campos do `nt009`. No `nt004`, as deduções são um `xs:choice`
 * (`vCalcDR` ou `vDR`) e o `vCalcReeRepRes` também reduz a base do ISSQN, como
 * na fórmula do `vBC` do XSD 1.01 e na NT 008 v1.02.
 */
function totalAjustesIssqn(nfse: NFSe): number | undefined {
  const bm = nfse.infNFSe.DPS.infDPS.valores.trib?.tribMun?.BM;
  const vRedBCBM = bm && 'vRedBCBM' in bm ? bm.vRedBCBM : undefined;
  if (nfse.layout === 'nt009') {
    const ajuste = nfse.infNFSe.DPS.infDPS.valores.vAjusteBC?.ajusteIssqn;
    return somar(
      vRedBCBM,
      ajuste && 'vAjusteBCISSQN' in ajuste ? ajuste.vAjusteBCISSQN : undefined,
      nfse.infNFSe.valores.vCalcAjusteBCISSQN,
    );
  }
  const informada = nfse.infNFSe.DPS.infDPS.valores.vDedRed;
  return somar(
    vRedBCBM,
    nfse.infNFSe.valores.vCalcDR ?? (informada && 'vDR' in informada ? informada.vDR : undefined),
    nfse.infNFSe.IBSCBS?.valores.vCalcReeRepRes,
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
  const totalAjustes = totalAjustesIssqn(nfse);
  const descontoIncondicionado = dps.valores.vDescCondIncond?.vDescIncond;
  // Nota 6: a linha pode ser suprimida quando nenhum dos seus campos existe.
  const temLinhaBeneficio = [
    tipoBeneficio,
    calculoBeneficio,
    totalAjustes,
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
            totalAjustes: formatMoeda(totalAjustes),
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

/** Última competência (AAAAMM) em que PIS/COFINS estão em vigor. */
const ULTIMA_COMPETENCIA_PIS_COFINS = 2027_02;

function blocoFederal(nfse: NFSe): DanfseModelo['federal'] {
  const dps = nfse.infNFSe.DPS.infDPS;
  const tribFed = dps.valores.trib?.tribFed;
  const pisCofins = tribFed?.piscofins;
  // NT 008 v1.02: "Quando tpRetPisCofins = 1 (PIS/COFINS Retido)", PIS e COFINS
  // entram nas contribuições sociais retidas e saem zerados do débito próprio.
  // A NT não trata os códigos 3 a 9 da NT 007.
  const pisCofinsRetidos = pisCofins?.tpRetPisCofins === '1';
  // A nota 7 da NT 008 v1.03.01 corta a linha de PIS/COFINS no fim de 2026, mas
  // o STF (ADI 8053, 21/12/2026) manteve os dois em vigor até 28/02/2027: vale o
  // que está em vigor, e a linha sai até a competência de fevereiro de 2027.
  const [, mes, ano] = formatData(dps.dCompet).split('/');
  const imprimeLinhaPisCofins = !(Number(ano) * 100 + Number(mes) > ULTIMA_COMPETENCIA_PIS_COFINS);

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

function blocoIbsCbs(nfse: NFSe, tipo: TipoModeloDanfse): DanfseModelo['ibsCbs'] {
  const inf = nfse.infNFSe;
  const dps = inf.DPS.infDPS;
  const calculado = inf.IBSCBS;
  // CST/cClassTrib: em `trib/gIBSCBS` no nt004, direto em `trib` no nt009.
  const classificacao =
    nfse.layout === 'nt004'
      ? nfse.infNFSe.DPS.infDPS.IBSCBS?.valores.trib.gIBSCBS
      : nfse.infNFSe.DPS.infDPS.IBSCBS?.valores.trib;
  const valores = calculado?.valores;
  const totais = calculado?.totCIBS;
  const semGrupo = calculado === undefined && dps.IBSCBS === undefined;
  // "Somatório de todos estes campos" — só faz sentido numa nota com IBS/CBS.
  const ajustes = semGrupo ? undefined : ajustesBcIbsCbs(nfse, tipo);

  return {
    cstClassTrib: concatenar(classificacao?.CST, classificacao?.cClassTrib),
    indicadorOperacao: concatenar(
      dps.IBSCBS?.cIndOp,
      calculado?.cLocalidadeIncid,
      calculado?.xLocalidadeIncid,
      ufDoCodigoIbge(calculado?.cLocalidadeIncid),
    ),
    // "Deverá ser apresentado no DANFSe sem a respectiva indicação do sinal algébrico."
    ajustesBaseCalculo: formatMoeda(ajustes === undefined ? undefined : Math.abs(ajustes)),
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

type ParteComplementar = readonly [rotulo: string, valor: string | undefined];

/** CEP nacional ou código postal do exterior de uma obra ou imóvel (notas 9 e 10). */
function parteDoEndereco(
  prefixo: string,
  end: EnderObraEvento | { CEP: string },
): ParteComplementar {
  return 'CEP' in end
    ? [`${prefixo} - CEP`, formatCep(end.CEP)]
    : [`${prefixo} - CEP Ext.`, end.endExt.cEndPost];
}

/** Nota 9: "Inf. Obra - " + a descrição do campo que identifica a obra. */
function partesDaObra(nfse: NFSe): ParteComplementar[] {
  const id = nfse.infNFSe.DPS.infDPS.serv.obra?.identificacao;
  if (!id) return [];
  if ('cObra' in id) return [['Inf. Obra - Cód. Obra', id.cObra]];
  if ('cCIB' in id) return [['Inf. Obra - CIB', id.cCIB]];
  return [parteDoEndereco('Inf. Obra', id.end)];
}

/** Nota 10: "Inf. Imóvel - " + CIB ou CEP, uma parte por unidade imobiliária. */
function partesDoImovel(nfse: NFSe): ParteComplementar[] {
  const identificacoes =
    nfse.layout === 'nt004'
      ? [nfse.infNFSe.DPS.infDPS.IBSCBS?.imovel?.identificacao]
      : (nfse.infNFSe.DPS.infDPS.IBSCBS?.imovel?.gUnidImob ?? []).map((u) => u.identificacao);
  return identificacoes
    .filter((id) => id !== undefined)
    .map((id) =>
      'cCIB' in id ? ['Inf. Imóvel - CIB', id.cCIB] : parteDoEndereco('Inf. Imóvel', id.end),
    );
}

const TETO_COMPLEMENTO = 2000;
const SEPARADOR_COMPLEMENTO = ' | ';
const ROTULO_INF_CONT = 'Inf. Cont.: ';

/**
 * Informações complementares na ordem e com os rótulos da NT 008 v1.03 (itens
 * 2.4.5 e 3.4.1, notas 8 a 11), separadas por pipes. O campo é um texto corrido:
 * quebras de linha dentro dos valores viram espaço. No teto de 2000 caracteres
 * só o `Inf. Cont.` é abreviado (item 2.1.13); se o resto sozinho passa do
 * teto, ele sai e o resto é cortado.
 *
 * O modelo especial só leva as partes do contribuinte: obra, imóvel, evento e
 * `xOutInf` não constam do item 3.4.1 (o imóvel tem bloco próprio).
 */
function partesComplementares(
  nfse: NFSe,
  tipo: TipoModeloDanfse,
): { infCont: string; demais: string } {
  const inf = nfse.infNFSe;
  const dps = inf.DPS.infDPS;
  const { infoCompl, atvEvento } = dps.serv;
  const padrao = tipo === 'padrao';
  const lista = (valores: readonly (string | undefined)[] | undefined) =>
    valores
      ?.map((v) => v?.trim())
      .filter(Boolean)
      .join(', ');

  const partes: ParteComplementar[] = [
    ['NFS-e Subst.', dps.subst?.chSubstda],
    ['Doc. Ref.', infoCompl?.docRef],
    ...(padrao
      ? [
          ...partesDaObra(nfse),
          ...partesDoImovel(nfse),
          ['Insc. Imob.', lista(inscricoesImobiliarias(nfse))] as const,
          [
            'Cod. Evt.',
            atvEvento && 'idAtvEvt' in atvEvento.identificacao
              ? atvEvento.identificacao.idAtvEvt
              : undefined,
          ] as const,
        ]
      : []),
    ['Doc. Tec.', infoCompl?.idDocTec],
    ['Núm. Ped.', infoCompl?.xPed],
    ['Item Ped.', lista(infoCompl?.gItemPed?.xItemPed)],
    ...(padrao ? [['Inf. A. T. Mun.', inf.xOutInf] as const] : []),
  ];
  const demais = partes
    .map(([rotulo, valor]) => [rotulo, valor === undefined ? '' : semQuebras(valor)] as const)
    .filter(([, valor]) => valor !== '')
    .map(([rotulo, valor]) => `${rotulo}: ${valor}`)
    .join(SEPARADOR_COMPLEMENTO);

  const contribuinte = infoCompl?.xInfComp === undefined ? '' : semQuebras(infoCompl.xInfComp);
  const reservado = demais === '' ? 0 : demais.length + SEPARADOR_COMPLEMENTO.length;
  const disponivel = TETO_COMPLEMENTO - reservado - ROTULO_INF_CONT.length;
  // Menos de 4 caracteres não comporta nem uma letra seguida de reticências.
  if (contribuinte === '' || disponivel < 4) {
    return { infCont: '', demais: truncar(demais, TETO_COMPLEMENTO) };
  }
  return { infCont: `${ROTULO_INF_CONT}${truncar(contribuinte, disponivel)}`, demais };
}

/** Linha fixa da nota 12 (Lei nº 12.741/2012). */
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
  // Nota 12: `ou "Alíquota no Simples Nacional: %"`. Quem opta por não
  // informar fica com traços.
  if (totTrib && 'pTotTribSN' in totTrib) {
    return `${prefixo}Alíquota no Simples Nacional: ${formatPercentual(totTrib.pTotTribSN)}`;
  }
  return tres(TRACO, TRACO, TRACO);
}
