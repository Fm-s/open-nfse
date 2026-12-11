// Descrições dos códigos impressos no DANFSe (NT 008 v1.03: "utilizar a
// descrição destas opções"). Os textos são os das anotações dos XSDs oficiais
// (`tiposSimples`, iguais nos bundles `schemas/1.01/` e `schemas/1.02-nt009/`;
// `tpCobranca` e `tpDesconto` só existem no segundo), salvo onde a NT 008 dita
// a redação.

import { TRACO } from './formato.js';

export type ConjuntoDescricao =
  | 'tpEmit'
  | 'cStat'
  | 'finNFSe'
  | 'ambGer'
  | 'tpAmb'
  | 'opSimpNac'
  | 'regApTribSN'
  | 'regEspTrib'
  | 'tribISSQN'
  | 'tpImunidade'
  | 'tpSusp'
  | 'tpBM'
  | 'tpRetISSQN'
  | 'tpRetPisCofins'
  | 'cNaoNIF'
  | 'tpCobranca'
  | 'tpDesconto';

const DESCRICOES: Readonly<Record<ConjuntoDescricao, Readonly<Record<string, string>>>> = {
  // TSEmitenteDPS
  tpEmit: { '1': 'Prestador', '2': 'Tomador', '3': 'Intermediário' },
  // TStat
  cStat: {
    '100': 'NFS-e Gerada',
    '102': 'NFS-e de Decisão Judicial',
    '103': 'NFS-e Avulsa',
    '107': 'NFS-e MEI',
  },
  // TSRTCFinNFSe
  finNFSe: { '0': 'NFS-e regular' },
  // TSAmbGeradorNFSe
  ambGer: { '1': 'Prefeitura', '2': 'Sistema Nacional da NFS-e' },
  // TSTipoAmbiente
  tpAmb: { '1': 'Produção', '2': 'Homologação' },
  // TSOpSimpNac
  opSimpNac: {
    '1': 'Não Optante',
    '2': 'Optante - Microempreendedor Individual (MEI)',
    '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
  },
  // TSRegimeApuracaoSimpNac
  regApTribSN: {
    '1': 'Regime de apuração dos tributos federais e municipal pelo SN',
    '2': 'Regime de apuração dos tributos federais pelo SN e ISSQN por fora do SN conforme respectiva legislação municipal do tributo',
    '3': 'Regime de apuração dos tributos federais e municipal por fora do SN conforme respectivas legislações federal e municipal de cada tributo',
  },
  // TSRegEspTrib
  regEspTrib: {
    '0': 'Nenhum',
    '1': 'Ato Cooperado (Cooperativa)',
    '2': 'Estimativa',
    '3': 'Microempresa Municipal',
    '4': 'Notário ou Registrador',
    '5': 'Profissional Autônomo',
    '6': 'Sociedade de Profissionais',
    '9': 'Outros',
  },
  // TSTribISSQN
  tribISSQN: {
    '1': 'Operação tributável',
    '2': 'Imunidade',
    '3': 'Exportação de serviço',
    '4': 'Não Incidência',
  },
  // TSTipoImunidadeISSQN
  tpImunidade: {
    '0': 'Imunidade (tipo não informado na nota de origem)',
    '1': 'Patrimônio, renda ou serviços, uns dos outros (CF88, Art 150, VI, a)',
    '2': 'Templos de qualquer culto (CF88, Art 150, VI, b)',
    '3': 'Patrimônio, renda ou serviços dos partidos políticos, inclusive suas fundações, das entidades sindicais dos trabalhadores, das instituições de educação e de assistência social, sem fins lucrativos, atendidos os requisitos da lei (CF88, Art 150, VI, c)',
    '4': 'Livros, jornais, periódicos e o papel destinado a sua impressão (CF88, Art 150, VI, d)',
    '5': 'Fonogramas e videofonogramas musicais produzidos no Brasil contendo obras musicais ou literomusicais de autores brasileiros e/ou obras em geral interpretadas por artistas brasileiros bem como os suportes materiais ou arquivos digitais que os contenham, salvo na etapa de replicação industrial de mídias ópticas de leitura a laser. (CF88, Art 150, VI, e)',
  },
  // TSOpExigSuspensa — redação também ditada pela NT 008 (item 2.4.5)
  tpSusp: {
    '1': 'Exigibilidade Suspensa por Decisão Judicial',
    '2': 'Exigibilidade Suspensa por Processo Administrativo',
  },
  // TBMISSQN — o XSD descreve com os nomes dos campos de parametrização
  // ("Redução da BC em 'ppBM' %"); aqui sem os nomes de campo.
  tpBM: {
    '1': 'Isenção',
    '2': 'Redução da BC em %',
    '3': 'Redução da BC em R$',
    '4': 'Alíquota Diferenciada',
  },
  // TSTipoRetISSQN
  tpRetISSQN: { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' },
  // TSTipoRetPISCofins
  tpRetPisCofins: {
    '0': 'PIS/COFINS/CSLL Não Retidos',
    '1': 'PIS/COFINS Retidos',
    '2': 'PIS/COFINS Não Retidos',
    '3': 'PIS/COFINS/CSLL Retidos',
    '4': 'PIS/COFINS Retidos, CSLL Não Retido',
    '5': 'PIS Retido, COFINS/CSLL Não Retido',
    '6': 'COFINS Retido, PIS/CSLL Não Retido',
    '7': 'PIS Não Retido, COFINS/CSLL Retidos',
    '8': 'PIS/COFINS Não Retidos, CSLL Retido',
    '9': 'COFINS Não Retido, PIS/CSLL Retidos',
  },
  // TSCodNaoNIF
  cNaoNIF: {
    '0': 'Não informado na nota de origem',
    '1': 'Dispensado do NIF',
    '2': 'Não exigência do NIF',
  },
  // TSRTCTpCobranca (só no bundle `schemas/1.02-nt009/`)
  tpCobranca: {
    '01': 'Condomínio Ordinário',
    '02': 'Condomínio Privativo',
    '03': 'Fundo De Promoção E Propaganda (FPP)',
    '04': 'Impostos e Taxas',
    '05': 'Fundo de Reserva',
    '99': 'Outra Cobrança',
  },
  // TSRTCTpDesconto (só no bundle `schemas/1.02-nt009/`)
  tpDesconto: { '1': 'Desconto Incondicionado', '2': 'Desconto Condicionado' },
};

/** Descrição oficial do código; traço quando ausente; o próprio código quando desconhecido. */
export function descricao(conjunto: ConjuntoDescricao, codigo: string | undefined): string {
  if (codigo === undefined) return TRACO;
  const tabela = DESCRICOES[conjunto];
  // `Object.hasOwn`: um código como 'constructor' não pode achar a propriedade herdada.
  return Object.hasOwn(tabela, codigo) ? (tabela[codigo] ?? codigo) : codigo;
}
