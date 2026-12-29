// Import default: o entry ESM do fast-xml-builder só exporta default (o named
// `Builder` do .d.ts não existe em runtime).
import XMLBuilder from 'fast-xml-builder';
import { RuleViolationError } from '../errors/validation.js';
import { ATTR_PREFIX } from '../xml/parser.js';
import type {
  AjusteBCIssqnNt009,
  AtvEventoIdentificacao,
  AtvEventoNt004,
  AtvEventoNt009,
  BeneficioMunicipal,
  ComExteriorNt004,
  ComExteriorNt009,
  CServ,
  DocAjusteBCNt009,
  DocDedRedNt004,
  DocNFNFSNt004,
  DocOutNFSeNt004,
  DPS,
  Endereco,
  EnderecoSimples,
  EnderImovelNt009,
  EnderObraEvento,
  ExigSuspensa,
  IdentificadorPessoa,
  ImovelIdentificacaoNt004,
  InfDPSNt004,
  InfDPSNt009,
  InfoAjusteBCNt009,
  InfoCompl,
  InfoDedRedNt004,
  InfoItemPed,
  InfoObra,
  InfoObraIdentificacao,
  InfoPessoaNt004,
  InfoPessoaNt009,
  InfoPrestador,
  InfoRefNFSe,
  InfoTributacao,
  InfoValoresNt004,
  InfoValoresNt009,
  ListaDocDedRedNt004,
  LocPrest,
  ReferenciaDocDedRedNt004,
  RegTrib,
  RtcCobrancaCondominioNt009,
  RtcDescontoCondominioNt009,
  RtcDocumentoReferenciado,
  RtcInfoBensMoveisNt009,
  RtcInfoCondominiosNt009,
  RtcInfoDest,
  RtcInfoIbsCbsNt004,
  RtcInfoIbsCbsNt009,
  RtcInfoImovelNt004,
  RtcInfoImovelNt009,
  RtcInfoReeRepResNt004,
  RtcInfoTribIbsCbsNt009,
  RtcInfoTributosDif,
  RtcInfoTributosIbsCbsNt004,
  RtcInfoTributosSitClasNt004,
  RtcInfoTributosSitClasNt009,
  RtcInfoTributosTribRegular,
  RtcInfoValoresIbsCbsNt004,
  RtcInfoValoresIbsCbsNt009,
  RtcListaDocDFe,
  RtcListaDocFiscalOutro,
  RtcListaDocFornec,
  RtcListaDocNt004,
  RtcListaDocOutro,
  RtcLocacaoImovelNt009,
  RtcUnidadeImobiliariaNt009,
  RtcValoresBCImoveisNt009,
  ServNt004,
  ServNt009,
  Signature,
  Substituicao,
  TribFederal,
  TribMunicipal,
  TribOutrosPisCofins,
  TribTotal,
  TribTotalMonet,
  TribTotalPercent,
  UnidadeImobiliariaIdentificacaoNt009,
  VDescCondIncond,
  VServPrest,
} from './domain.js';
import { assertNoForeignLayoutFields, type Layout, unknownLayout } from './layout.js';

const NFSE_NS = 'http://www.sped.fazenda.gov.br/nfse';
const DSIG_NS = 'http://www.w3.org/2000/09/xmldsig#';

export interface BuildDpsXmlOptions {
  /** Emit the `<?xml ... ?>` declaration. Default `true`. */
  readonly includeXmlDeclaration?: boolean;
}

const xmlBuilder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: ATTR_PREFIX,
  suppressEmptyNode: true,
  processEntities: true,
});

/**
 * Serializes a typed `DPS` DTO to canonical XML. Inverse of `parseNfseXml`'s
 * DPS branch. Element order and namespace declarations follow the XSD bundle of
 * the DPS's `layout` (`schemas/1.01/` for `'nt004'`, `schemas/1.02-nt009/` for
 * `'nt009'`). The `layout` field itself is never serialized; the `versao`
 * attribute is `dps.versao`, which must be one the layout's `TVerNFSe` accepts
 * (`VERSAO_DO_LAYOUT`: `1.01` for `nt004`, `1.02` for `nt009`).
 */
export function buildDpsXml(dps: DPS, options?: BuildDpsXmlOptions): string {
  // Layout desconhecido → InvalidLayoutError; campo do outro layout →
  // LayoutMismatchError (o serializer o descartaria em silêncio).
  assertNoForeignLayoutFields(dps);
  const root = {
    DPS: {
      [`${ATTR_PREFIX}xmlns`]: NFSE_NS,
      [`${ATTR_PREFIX}versao`]: dps.versao,
      infDPS: buildInfDPS(dps),
      ...onlyDefined('Signature', dps.signature ? buildSignature(dps.signature) : undefined),
    },
  };

  const body = xmlBuilder.build(root) as string;
  return options?.includeXmlDeclaration === false
    ? body
    : `<?xml version="1.0" encoding="UTF-8"?>${body}`;
}

function buildInfDPS(dps: DPS): object {
  switch (dps.layout) {
    case 'nt004':
      return buildInfDPSNt004(dps.infDPS);
    case 'nt009':
      return buildInfDPSNt009(dps.infDPS);
    default:
      return unknownLayout(dps);
  }
}

function buildInfDPSNt004(inf: InfDPSNt004): object {
  return {
    [`${ATTR_PREFIX}Id`]: inf.Id,
    tpAmb: inf.tpAmb,
    dhEmi: formatDateTime(inf.dhEmi),
    verAplic: inf.verAplic,
    serie: inf.serie,
    nDPS: inf.nDPS,
    dCompet: formatDate(inf.dCompet),
    tpEmit: inf.tpEmit,
    ...onlyDefined('cMotivoEmisTI', inf.cMotivoEmisTI),
    ...onlyDefined('chNFSeRej', inf.chNFSeRej),
    cLocEmi: inf.cLocEmi,
    ...onlyDefined('subst', inf.subst && buildSubstituicao(inf.subst)),
    prest: buildInfoPrestador(inf.prest),
    ...onlyDefined('toma', inf.toma && buildInfoPessoaNt004(inf.toma)),
    ...onlyDefined('interm', inf.interm && buildInfoPessoaNt004(inf.interm)),
    serv: buildServNt004(inf.serv),
    valores: buildInfoValoresNt004(inf.valores),
    ...onlyDefined('IBSCBS', inf.IBSCBS && buildRtcInfoIbsCbsNt004(inf.IBSCBS)),
  };
}

function buildInfDPSNt009(inf: InfDPSNt009): object {
  return {
    [`${ATTR_PREFIX}Id`]: inf.Id,
    tpAmb: inf.tpAmb,
    dhEmi: formatDateTime(inf.dhEmi),
    verAplic: inf.verAplic,
    serie: inf.serie,
    nDPS: inf.nDPS,
    dCompet: formatDate(inf.dCompet),
    tpEmit: inf.tpEmit,
    ...onlyDefined('cMotivoEmisTI', inf.cMotivoEmisTI),
    finNFSe: inf.finNFSe,
    // Sem chNFSeRej: a E0034 do nt009 o proíbe (assertNoForeignLayoutFields lança antes).
    cLocEmi: inf.cLocEmi,
    ...onlyDefined('subst', inf.subst && buildSubstituicao(inf.subst)),
    prest: buildInfoPrestador(inf.prest),
    ...onlyDefined('toma', inf.toma && buildInfoPessoaNt009(inf.toma)),
    // Bundle 20261124: indDest (obrigatório) e dest ficam na raiz, entre toma e interm.
    indDest: inf.indDest,
    ...onlyDefined('dest', inf.dest && buildRtcInfoDest(inf.dest)),
    ...onlyDefined('interm', inf.interm && buildInfoPessoaNt009(inf.interm)),
    serv: buildServNt009(inf.serv),
    valores: buildInfoValoresNt009(inf.valores),
    ...onlyDefined('IBSCBS', inf.IBSCBS && buildRtcInfoIbsCbsNt009(inf.IBSCBS)),
  };
}

function buildSubstituicao(s: Substituicao): object {
  return {
    chSubstda: s.chSubstda,
    cMotivo: s.cMotivo,
    ...onlyDefined('xMotivo', s.xMotivo),
  };
}

function buildInfoPrestador(p: InfoPrestador): object {
  return {
    ...buildIdentificador(p.identificador),
    ...onlyDefined('CAEPF', p.CAEPF),
    ...onlyDefined('IM', p.IM),
    ...onlyDefined('xNome', p.xNome),
    ...onlyDefined('end', p.end && buildEndereco(p.end)),
    ...onlyDefined('fone', p.fone),
    ...onlyDefined('email', p.email),
    regTrib: buildRegTrib(p.regTrib),
  };
}

function buildInfoPessoaNt004(p: InfoPessoaNt004): object {
  return {
    ...buildIdentificador(p.identificador),
    ...onlyDefined('CAEPF', p.CAEPF),
    ...onlyDefined('IM', p.IM),
    xNome: p.xNome,
    ...onlyDefined('end', p.end && buildEndereco(p.end)),
    ...onlyDefined('fone', p.fone),
    ...onlyDefined('email', p.email),
  };
}

function buildInfoPessoaNt009(p: InfoPessoaNt009): object {
  return {
    ...buildIdentificador(p.identificador),
    ...onlyDefined('CAEPF', p.CAEPF),
    ...onlyDefined('IM', p.IM),
    ...onlyDefined('xNome', p.xNome),
    ...onlyDefined('end', p.end && buildEndereco(p.end)),
    ...onlyDefined('fone', p.fone),
    ...onlyDefined('email', p.email),
  };
}

function buildIdentificador(id: IdentificadorPessoa): object {
  if ('CNPJ' in id) return { CNPJ: id.CNPJ };
  if ('CPF' in id) return { CPF: id.CPF };
  if ('NIF' in id) return { NIF: id.NIF };
  return { cNaoNIF: id.cNaoNIF };
}

function buildRegTrib(r: RegTrib): object {
  return {
    opSimpNac: r.opSimpNac,
    ...onlyDefined('regApTribSN', r.regApTribSN),
    regEspTrib: r.regEspTrib,
  };
}

function buildEndereco(e: Endereco): object {
  const localidade =
    'endNac' in e.localidade
      ? { endNac: { cMun: e.localidade.endNac.cMun, CEP: e.localidade.endNac.CEP } }
      : {
          endExt: {
            cPais: e.localidade.endExt.cPais,
            cEndPost: e.localidade.endExt.cEndPost,
            xCidade: e.localidade.endExt.xCidade,
            xEstProvReg: e.localidade.endExt.xEstProvReg,
          },
        };

  return {
    ...localidade,
    xLgr: e.xLgr,
    nro: e.nro,
    ...onlyDefined('xCpl', e.xCpl),
    xBairro: e.xBairro,
  };
}

function buildEnderecoSimples(e: EnderecoSimples): object {
  const localidade =
    'CEP' in e
      ? { CEP: e.CEP }
      : {
          endExt: {
            cEndPost: e.endExt.cEndPost,
            xCidade: e.endExt.xCidade,
            xEstProvReg: e.endExt.xEstProvReg,
          },
        };
  return {
    ...localidade,
    xLgr: e.xLgr,
    nro: e.nro,
    ...onlyDefined('xCpl', e.xCpl),
    xBairro: e.xBairro,
  };
}

function buildEnderObraEvento(e: EnderObraEvento): object {
  return buildEnderecoSimples(e);
}

function buildServNt004(s: ServNt004): object {
  return {
    locPrest: buildLocPrest(s.locPrest),
    cServ: buildCServ(s.cServ, 'nt004'),
    ...onlyDefined('comExt', s.comExt && buildComExteriorNt004(s.comExt)),
    ...onlyDefined('obra', s.obra && buildInfoObra(s.obra)),
    ...onlyDefined('atvEvento', s.atvEvento && buildAtvEventoNt004(s.atvEvento)),
    ...onlyDefined('infoCompl', s.infoCompl && buildInfoCompl(s.infoCompl)),
  };
}

function buildServNt009(s: ServNt009): object {
  return {
    locPrest: buildLocPrest(s.locPrest),
    cServ: buildCServ(s.cServ, 'nt009'),
    ...onlyDefined('comExt', s.comExt && buildComExteriorNt009(s.comExt)),
    ...onlyDefined('obra', s.obra && buildInfoObra(s.obra)),
    ...onlyDefined('atvEvento', s.atvEvento && buildAtvEventoNt009(s.atvEvento)),
    ...onlyDefined('infoCompl', s.infoCompl && buildInfoCompl(s.infoCompl)),
  };
}

function buildLocPrest(l: LocPrest): object {
  if ('cLocPrestacao' in l) return { cLocPrestacao: l.cLocPrestacao };
  return { cPaisPrestacao: l.cPaisPrestacao };
}

function buildCServ(c: CServ, layout: Layout): object {
  switch (layout) {
    case 'nt004':
      return buildCServNt004(c);
    case 'nt009':
      return buildCServNt009(c);
    default:
      return unknownLayout(layout);
  }
}

function buildCServNt004(c: CServ): object {
  return {
    cTribNac: c.cTribNac,
    ...onlyDefined('cTribMun', c.cTribMun),
    xDescServ: c.xDescServ,
    ...onlyDefined('cNBS', c.cNBS),
    ...onlyDefined('cIntContrib', c.cIntContrib),
  };
}

/** nt009 moveu `xDescServ` para o fim de `TCCServ` (após `cNBS`/`cIntContrib`). */
function buildCServNt009(c: CServ): object {
  return {
    cTribNac: c.cTribNac,
    ...onlyDefined('cTribMun', c.cTribMun),
    ...onlyDefined('cNBS', c.cNBS),
    ...onlyDefined('cIntContrib', c.cIntContrib),
    xDescServ: c.xDescServ,
  };
}

function buildComExteriorNt004(c: ComExteriorNt004): object {
  return {
    mdPrestacao: c.mdPrestacao,
    vincPrest: c.vincPrest,
    tpMoeda: c.tpMoeda,
    vServMoeda: formatDecimal(c.vServMoeda),
    mecAFComexP: c.mecAFComexP,
    mecAFComexT: c.mecAFComexT,
    movTempBens: c.movTempBens,
    ...onlyDefined('nDI', c.nDI),
    ...onlyDefined('nRE', c.nRE),
    mdic: c.mdic,
  };
}

/** `TCComExterior` do bundle 20261124: sem `vServMoeda`; `nContCambio` vai depois de `mdic`. */
function buildComExteriorNt009(c: ComExteriorNt009): object {
  return {
    mdPrestacao: c.mdPrestacao,
    vincPrest: c.vincPrest,
    tpMoeda: c.tpMoeda,
    ...onlyDefined('nFatura', c.nFatura),
    ...onlyDefined('vFatura', formatOptionalDecimal(c.vFatura)),
    mecAFComexP: c.mecAFComexP,
    mecAFComexT: c.mecAFComexT,
    movTempBens: c.movTempBens,
    ...onlyDefined('nDUIMP', c.nDUIMP),
    ...onlyDefined('nDUE', c.nDUE),
    mdic: c.mdic,
    ...onlyDefined('nContCambio', c.nContCambio),
  };
}

function buildInfoObra(o: InfoObra): object {
  return {
    ...onlyDefined('inscImobFisc', o.inscImobFisc),
    ...buildInfoObraIdentificacao(o.identificacao),
  };
}

function buildInfoObraIdentificacao(i: InfoObraIdentificacao): object {
  if ('cObra' in i) return { cObra: i.cObra };
  if ('cCIB' in i) return { cCIB: i.cCIB };
  return { end: buildEnderObraEvento(i.end) };
}

function buildAtvEventoNt004(a: AtvEventoNt004): object {
  return {
    xNome: a.xNome,
    dtIni: formatDate(a.dtIni),
    dtFim: formatDate(a.dtFim),
    ...buildAtvEventoIdentificacao(a.identificacao),
  };
}

/** nt009: `cMun` (opcional) entre `dtFim` e a identificação do evento. */
function buildAtvEventoNt009(a: AtvEventoNt009): object {
  return {
    xNome: a.xNome,
    dtIni: formatDate(a.dtIni),
    dtFim: formatDate(a.dtFim),
    ...onlyDefined('cMun', a.cMun),
    ...buildAtvEventoIdentificacao(a.identificacao),
  };
}

function buildAtvEventoIdentificacao(i: AtvEventoIdentificacao): object {
  if ('idAtvEvt' in i) return { idAtvEvt: i.idAtvEvt };
  return { end: buildEnderecoSimples(i.end) };
}

function buildInfoCompl(i: InfoCompl): object {
  return {
    ...onlyDefined('idDocTec', i.idDocTec),
    ...onlyDefined('docRef', i.docRef),
    ...onlyDefined('xPed', i.xPed),
    ...onlyDefined('gItemPed', i.gItemPed && buildInfoItemPed(i.gItemPed)),
    ...onlyDefined('xInfComp', i.xInfComp),
  };
}

function buildInfoItemPed(g: InfoItemPed): object {
  return { xItemPed: [...g.xItemPed] };
}

function buildInfoValoresNt004(v: InfoValoresNt004): object {
  return {
    vServPrest: buildVServPrest(v.vServPrest),
    ...onlyDefined('vDescCondIncond', v.vDescCondIncond && buildVDescCondIncond(v.vDescCondIncond)),
    ...onlyDefined('vDedRed', v.vDedRed && buildInfoDedRed(v.vDedRed)),
    trib: buildInfoTributacao(v.trib),
  };
}

function buildInfoValoresNt009(v: InfoValoresNt009): object {
  return {
    vServPrest: buildVServPrest(v.vServPrest),
    ...onlyDefined('vDescCondIncond', v.vDescCondIncond && buildVDescCondIncond(v.vDescCondIncond)),
    ...onlyDefined('vAjusteBC', mapIfDefined(v.vAjusteBC, buildInfoAjusteBCNt009)),
    ...onlyDefined('trib', mapIfDefined(v.trib, buildInfoTributacao)),
  };
}

/** `undefined` quando o grupo ficaria vazio — `<vAjusteBC/>` não carrega nada e não volta no parse. */
function buildInfoAjusteBCNt009(a: InfoAjusteBCNt009): object | undefined {
  return nonEmptyGroup({
    ...(a.ajusteIssqn ? buildAjusteBCIssqnNt009(a.ajusteIssqn) : {}),
    // `documentos` sem nenhum `docAjusteBC` equivale à ausência do grupo.
    ...onlyDefined(
      'documentos',
      mapIfDefined(nonEmpty(a.documentos?.docAjusteBC), (docs) => ({
        docAjusteBC: docs.map(buildDocAjusteBCNt009),
      })),
    ),
    ...onlyDefined(
      'vAjusteBCIBSCBSComExt',
      mapIfDefined(a.vAjusteBCIBSCBSComExt, formatSignedDecimal),
    ),
  });
}

function buildAjusteBCIssqnNt009(a: AjusteBCIssqnNt009): object {
  if ('pAjusteBCISSQN' in a) return { pAjusteBCISSQN: formatDecimal(a.pAjusteBCISSQN) };
  return { vAjusteBCISSQN: formatDecimal(a.vAjusteBCISSQN) };
}

function buildDocAjusteBCNt009(d: DocAjusteBCNt009): object {
  return {
    tpAjusteBC: d.tpAjusteBC,
    ...onlyDefined('xTpAjusteBC', d.xTpAjusteBC),
    vTotDoc: formatDecimal(d.vTotDoc),
    vAjusteAplic: formatDecimal(d.vAjusteAplic),
    ...onlyDefined('dtEmiDoc', d.dtEmiDoc && formatDate(d.dtEmiDoc)),
    ...onlyDefined('dtCompDoc', d.dtCompDoc && formatDate(d.dtCompDoc)),
    ...buildRtcDocumentoReferenciado(d.documento),
    ...onlyDefined('fornec', d.fornec && buildInfoPessoaNt009(d.fornec)),
  };
}

function buildVServPrest(v: VServPrest): object {
  return {
    ...onlyDefined('vReceb', formatOptionalDecimal(v.vReceb)),
    vServ: formatDecimal(v.vServ),
  };
}

function buildVDescCondIncond(v: VDescCondIncond): object {
  return {
    ...onlyDefined('vDescIncond', formatOptionalDecimal(v.vDescIncond)),
    ...onlyDefined('vDescCond', formatOptionalDecimal(v.vDescCond)),
  };
}

function buildInfoDedRed(d: InfoDedRedNt004): object {
  if ('pDR' in d) return { pDR: formatDecimal(d.pDR) };
  if ('vDR' in d) return { vDR: formatDecimal(d.vDR) };
  return { documentos: buildListaDocDedRed(d.documentos) };
}

function buildListaDocDedRed(l: ListaDocDedRedNt004): object {
  return { docDedRed: l.docDedRed.map(buildDocDedRed) };
}

function buildDocDedRed(d: DocDedRedNt004): object {
  return {
    ...buildReferenciaDocDedRed(d.referencia),
    tpDedRed: d.tpDedRed,
    ...onlyDefined('xDescOutDed', d.xDescOutDed),
    dtEmiDoc: formatDate(d.dtEmiDoc),
    vDedutivelRedutivel: formatDecimal(d.vDedutivelRedutivel),
    vDeducaoReducao: formatDecimal(d.vDeducaoReducao),
    ...onlyDefined('fornec', d.fornec && buildInfoPessoaNt004(d.fornec)),
  };
}

function buildReferenciaDocDedRed(r: ReferenciaDocDedRedNt004): object {
  if ('chNFSe' in r) return { chNFSe: r.chNFSe };
  if ('chNFe' in r) return { chNFe: r.chNFe };
  if ('NFSeMun' in r) return { NFSeMun: buildDocOutNFSe(r.NFSeMun) };
  if ('NFNFS' in r) return { NFNFS: buildDocNFNFS(r.NFNFS) };
  if ('nDocFisc' in r) return { nDocFisc: r.nDocFisc };
  return { nDoc: r.nDoc };
}

function buildDocOutNFSe(d: DocOutNFSeNt004): object {
  return {
    cMunNFSeMun: d.cMunNFSeMun,
    nNFSeMun: d.nNFSeMun,
    cVerifNFSeMun: d.cVerifNFSeMun,
  };
}

function buildDocNFNFS(d: DocNFNFSNt004): object {
  return { nNFS: d.nNFS, modNFS: d.modNFS, serieNFS: d.serieNFS };
}

function buildInfoTributacao(t: InfoTributacao): object {
  return {
    tribMun: buildTribMunicipal(t.tribMun),
    ...onlyDefined('tribFed', t.tribFed && buildTribFederal(t.tribFed)),
    totTrib: buildTribTotal(t.totTrib),
  };
}

function buildTribMunicipal(t: TribMunicipal): object {
  return {
    tribISSQN: t.tribISSQN,
    ...onlyDefined('cPaisResult', t.cPaisResult),
    ...onlyDefined('tpImunidade', t.tpImunidade),
    ...onlyDefined('exigSusp', t.exigSusp && buildExigSuspensa(t.exigSusp)),
    ...onlyDefined('BM', t.BM && buildBeneficioMunicipal(t.BM)),
    tpRetISSQN: t.tpRetISSQN,
    ...onlyDefined('pAliq', formatOptionalDecimal(t.pAliq)),
  };
}

function buildExigSuspensa(e: ExigSuspensa): object {
  return { tpSusp: e.tpSusp, nProcesso: e.nProcesso };
}

function buildBeneficioMunicipal(b: BeneficioMunicipal): object {
  return {
    nBM: b.nBM,
    ...('vRedBCBM' in b ? { vRedBCBM: formatDecimal(b.vRedBCBM) } : {}),
    ...('pRedBCBM' in b ? { pRedBCBM: formatDecimal(b.pRedBCBM) } : {}),
  };
}

function buildTribFederal(f: TribFederal): object {
  return {
    ...onlyDefined('piscofins', f.piscofins && buildTribOutrosPisCofins(f.piscofins)),
    ...onlyDefined('vRetCP', formatOptionalDecimal(f.vRetCP)),
    ...onlyDefined('vRetIRRF', formatOptionalDecimal(f.vRetIRRF)),
    ...onlyDefined('vRetCSLL', formatOptionalDecimal(f.vRetCSLL)),
  };
}

function buildTribOutrosPisCofins(p: TribOutrosPisCofins): object {
  return {
    CST: p.CST,
    ...onlyDefined('vBCPisCofins', formatOptionalDecimal(p.vBCPisCofins)),
    ...onlyDefined('pAliqPis', formatOptionalDecimal(p.pAliqPis)),
    ...onlyDefined('pAliqCofins', formatOptionalDecimal(p.pAliqCofins)),
    ...onlyDefined('vPis', formatOptionalDecimal(p.vPis)),
    ...onlyDefined('vCofins', formatOptionalDecimal(p.vCofins)),
    ...onlyDefined('tpRetPisCofins', p.tpRetPisCofins),
  };
}

function buildTribTotal(t: TribTotal): object {
  if ('vTotTrib' in t) return { vTotTrib: buildTribTotalMonet(t.vTotTrib) };
  if ('pTotTrib' in t) return { pTotTrib: buildTribTotalPercent(t.pTotTrib) };
  if ('indTotTrib' in t) return { indTotTrib: t.indTotTrib };
  return { pTotTribSN: formatDecimal(t.pTotTribSN) };
}

function buildTribTotalMonet(m: TribTotalMonet): object {
  return {
    vTotTribFed: formatDecimal(m.vTotTribFed),
    vTotTribEst: formatDecimal(m.vTotTribEst),
    vTotTribMun: formatDecimal(m.vTotTribMun),
  };
}

function buildTribTotalPercent(p: TribTotalPercent): object {
  return {
    pTotTribFed: formatDecimal(p.pTotTribFed),
    pTotTribEst: formatDecimal(p.pTotTribEst),
    pTotTribMun: formatDecimal(p.pTotTribMun),
  };
}

function buildRtcInfoIbsCbsNt004(r: RtcInfoIbsCbsNt004): object {
  return {
    finNFSe: r.finNFSe,
    ...onlyDefined('indFinal', r.indFinal),
    cIndOp: r.cIndOp,
    ...onlyDefined('tpOper', r.tpOper),
    ...onlyDefined('gRefNFSe', r.gRefNFSe && buildInfoRefNFSe(r.gRefNFSe)),
    ...onlyDefined('tpEnteGov', r.tpEnteGov),
    indDest: r.indDest,
    ...onlyDefined('dest', r.dest && buildRtcInfoDest(r.dest)),
    ...onlyDefined('imovel', r.imovel && buildRtcInfoImovelNt004(r.imovel)),
    valores: buildRtcInfoValoresIbsCbsNt004(r.valores),
  };
}

function buildRtcInfoIbsCbsNt009(r: RtcInfoIbsCbsNt009): object {
  return {
    ...onlyDefined('indFinal', r.indFinal),
    ...onlyDefined('cIndOp', r.cIndOp),
    ...onlyDefined('tpOper', r.tpOper),
    ...onlyDefined('gRefNFSe', r.gRefNFSe && buildInfoRefNFSe(r.gRefNFSe)),
    ...onlyDefined('tpEnteGov', r.tpEnteGov),
    ...onlyDefined('imovel', r.imovel && buildRtcInfoImovelNt009(r.imovel)),
    ...onlyDefined('bensMoveis', nonEmpty(r.bensMoveis)?.map(buildRtcInfoBensMoveisNt009)),
    ...onlyDefined('condominios', r.condominios && buildRtcInfoCondominiosNt009(r.condominios)),
    valores: buildRtcInfoValoresIbsCbsNt009(r.valores),
  };
}

function buildInfoRefNFSe(g: InfoRefNFSe): object {
  return { refNFSe: [...g.refNFSe] };
}

function buildRtcInfoDest(d: RtcInfoDest): object {
  return {
    ...buildIdentificador(d.identificador),
    xNome: d.xNome,
    ...onlyDefined('end', d.end && buildEndereco(d.end)),
    ...onlyDefined('fone', d.fone),
    ...onlyDefined('email', d.email),
  };
}

function buildRtcInfoImovelNt004(i: RtcInfoImovelNt004): object {
  return {
    ...onlyDefined('inscImobFisc', i.inscImobFisc),
    ...buildImovelIdentificacao(i.identificacao),
  };
}

function buildImovelIdentificacao(i: ImovelIdentificacaoNt004): object {
  if ('cCIB' in i) return { cCIB: i.cCIB };
  return { end: buildEnderObraEvento(i.end) };
}

function buildRtcInfoImovelNt009(i: RtcInfoImovelNt009): object {
  return {
    cMun: i.cMun,
    ...onlyDefined('gLocacao', i.gLocacao && buildRtcLocacaoImovelNt009(i.gLocacao)),
    ...onlyDefined('gUnidImob', nonEmpty(i.gUnidImob)?.map(buildRtcUnidadeImobiliariaNt009)),
  };
}

function buildRtcLocacaoImovelNt009(l: RtcLocacaoImovelNt009): object {
  return {
    pCopropriedade: formatDecimal(l.pCopropriedade),
    vTotOper: formatDecimal(l.vTotOper),
    ...onlyDefined('vDescIncondTot', formatOptionalDecimal(l.vDescIncondTot)),
    ...onlyDefined('vDescCondTot', formatOptionalDecimal(l.vDescCondTot)),
    ...onlyDefined('dVencOrig', l.dVencOrig && formatDate(l.dVencOrig)),
  };
}

function buildRtcUnidadeImobiliariaNt009(u: RtcUnidadeImobiliariaNt009): object {
  return {
    ...onlyDefined('inscImobFisc', u.inscImobFisc),
    ...buildUnidadeImobiliariaIdentificacaoNt009(u.identificacao),
    ...onlyDefined(
      'gAjusteBCLocImoveis',
      nonEmpty(u.gAjusteBCLocImoveis)?.map(buildRtcValoresBCImoveisNt009),
    ),
  };
}

function buildUnidadeImobiliariaIdentificacaoNt009(
  i: UnidadeImobiliariaIdentificacaoNt009,
): object {
  if ('cCIB' in i) return { cCIB: i.cCIB };
  return { end: buildEnderImovelNt009(i.end) };
}

function buildEnderImovelNt009(e: EnderImovelNt009): object {
  return {
    CEP: e.CEP,
    xLgr: e.xLgr,
    nro: e.nro,
    ...onlyDefined('xCpl', e.xCpl),
    ...onlyDefined('xBairro', e.xBairro),
  };
}

function buildRtcValoresBCImoveisNt009(v: RtcValoresBCImoveisNt009): object {
  return {
    tpAjusteBCLocImoveis: v.tpAjusteBCLocImoveis,
    ...onlyDefined('xTpAjusteBCLocImoveis', v.xTpAjusteBCLocImoveis),
    vAjusteBCLocImoveis: formatDecimal(v.vAjusteBCLocImoveis),
  };
}

function buildRtcInfoBensMoveisNt009(b: RtcInfoBensMoveisNt009): object {
  return {
    cNCMBemMovel: b.cNCMBemMovel,
    xNCMBemMovel: b.xNCMBemMovel,
    qtdNCMBemMovel: b.qtdNCMBemMovel,
  };
}

function buildRtcInfoCondominiosNt009(c: RtcInfoCondominiosNt009): object {
  return {
    dVencOrig: formatDate(c.dVencOrig),
    gCobranca: c.gCobranca.map(buildRtcCobrancaCondominioNt009),
    ...onlyDefined('gDesconto', nonEmpty(c.gDesconto)?.map(buildRtcDescontoCondominioNt009)),
  };
}

function buildRtcCobrancaCondominioNt009(c: RtcCobrancaCondominioNt009): object {
  return {
    tpCobranca: c.tpCobranca,
    ...onlyDefined('xTpCobranca', c.xTpCobranca),
    vCobranca: formatDecimal(c.vCobranca),
    ...onlyDefined(
      'gDetCobranca',
      nonEmpty(c.gDetCobranca)?.map((d) => ({
        tpDetCobranca: d.tpDetCobranca,
        ...onlyDefined('xTpDetCobranca', d.xTpDetCobranca),
        vDetCobranca: formatDecimal(d.vDetCobranca),
      })),
    ),
  };
}

function buildRtcDescontoCondominioNt009(d: RtcDescontoCondominioNt009): object {
  return {
    // Ordem do XSD da versão 1.02 (NT 009 item 2.19): xTpDesconto antes de vDesconto.
    tpDesconto: d.tpDesconto,
    xTpDesconto: d.xTpDesconto,
    vDesconto: formatDecimal(d.vDesconto),
  };
}

function buildRtcInfoValoresIbsCbsNt009(v: RtcInfoValoresIbsCbsNt009): object {
  return { trib: buildRtcInfoTribIbsCbsNt009(v.trib) };
}

function buildRtcInfoTribIbsCbsNt009(t: RtcInfoTribIbsCbsNt009): object {
  return {
    CST: t.CST,
    cClassTrib: t.cClassTrib,
    ...onlyDefined('gIBSCBS', mapIfDefined(t.gIBSCBS, buildRtcInfoTributosSitClasNt009)),
  };
}

/** `undefined` quando o grupo ficaria vazio — `<gIBSCBS/>` não carrega nada e não volta no parse. */
function buildRtcInfoTributosSitClasNt009(s: RtcInfoTributosSitClasNt009): object | undefined {
  return nonEmptyGroup({
    ...onlyDefined('cCredPres', s.cCredPres),
    ...onlyDefined(
      'gTribRegular',
      s.gTribRegular && buildRtcInfoTributosTribRegular(s.gTribRegular),
    ),
    ...onlyDefined('gDif', s.gDif && buildRtcInfoTributosDif(s.gDif)),
  });
}

function buildRtcInfoValoresIbsCbsNt004(v: RtcInfoValoresIbsCbsNt004): object {
  return {
    ...onlyDefined('gReeRepRes', v.gReeRepRes && buildRtcInfoReeRepRes(v.gReeRepRes)),
    trib: buildRtcInfoTributosIbsCbs(v.trib),
  };
}

function buildRtcInfoReeRepRes(r: RtcInfoReeRepResNt004): object {
  return { documentos: r.documentos.map(buildRtcListaDoc) };
}

function buildRtcListaDoc(d: RtcListaDocNt004): object {
  return {
    ...buildRtcDocumentoReferenciado(d.documento),
    ...onlyDefined('fornec', d.fornec && buildRtcListaDocFornec(d.fornec)),
    dtEmiDoc: formatDate(d.dtEmiDoc),
    dtCompDoc: formatDate(d.dtCompDoc),
    tpReeRepRes: d.tpReeRepRes,
    ...onlyDefined('xTpReeRepRes', d.xTpReeRepRes),
    vlrReeRepRes: formatDecimal(d.vlrReeRepRes),
  };
}

function buildRtcDocumentoReferenciado(d: RtcDocumentoReferenciado): object {
  if ('dFeNacional' in d) return { dFeNacional: buildRtcListaDocDFe(d.dFeNacional) };
  if ('docFiscalOutro' in d)
    return { docFiscalOutro: buildRtcListaDocFiscalOutro(d.docFiscalOutro) };
  return { docOutro: buildRtcListaDocOutro(d.docOutro) };
}

function buildRtcListaDocDFe(d: RtcListaDocDFe): object {
  return {
    tipoChaveDFe: d.tipoChaveDFe,
    ...onlyDefined('xTipoChaveDFe', d.xTipoChaveDFe),
    chaveDFe: d.chaveDFe,
  };
}

function buildRtcListaDocFiscalOutro(d: RtcListaDocFiscalOutro): object {
  return {
    cMunDocFiscal: d.cMunDocFiscal,
    nDocFiscal: d.nDocFiscal,
    xDocFiscal: d.xDocFiscal,
  };
}

function buildRtcListaDocOutro(d: RtcListaDocOutro): object {
  return { nDoc: d.nDoc, xDoc: d.xDoc };
}

function buildRtcListaDocFornec(d: RtcListaDocFornec): object {
  return { ...buildIdentificador(d.identificador), xNome: d.xNome };
}

function buildRtcInfoTributosIbsCbs(t: RtcInfoTributosIbsCbsNt004): object {
  return { gIBSCBS: buildRtcInfoTributosSitClas(t.gIBSCBS) };
}

function buildRtcInfoTributosSitClas(s: RtcInfoTributosSitClasNt004): object {
  return {
    CST: s.CST,
    cClassTrib: s.cClassTrib,
    ...onlyDefined('cCredPres', s.cCredPres),
    ...onlyDefined(
      'gTribRegular',
      s.gTribRegular && buildRtcInfoTributosTribRegular(s.gTribRegular),
    ),
    ...onlyDefined('gDif', s.gDif && buildRtcInfoTributosDif(s.gDif)),
  };
}

function buildRtcInfoTributosTribRegular(r: RtcInfoTributosTribRegular): object {
  return { CSTReg: r.CSTReg, cClassTribReg: r.cClassTribReg };
}

function buildRtcInfoTributosDif(d: RtcInfoTributosDif): object {
  return {
    pDifUF: formatDecimal(d.pDifUF),
    pDifMun: formatDecimal(d.pDifMun),
    pDifCBS: formatDecimal(d.pDifCBS),
  };
}

function buildSignature(s: Signature): object {
  return {
    [`${ATTR_PREFIX}xmlns`]: DSIG_NS,
    SignedInfo: {
      Reference: {
        [`${ATTR_PREFIX}URI`]: s.referenceUri,
        DigestValue: s.digestValue,
      },
    },
    SignatureValue: s.signatureValue,
    KeyInfo: {
      X509Data: { X509Certificate: s.x509Certificate },
    },
  };
}

const BR_OFFSET_MS = -180 * 60_000;

/** Data inválida (chamador JS, `new Date('x')`) → erro tipado, não `RangeError`/`TypeError`. */
function toBrt(d: Date, tipo: 'TSData' | 'TSDateTimeUTC'): Date {
  if (typeof d?.getTime !== 'function' || Number.isNaN(d.getTime())) {
    throw new RuleViolationError(
      `data inválida: ${String(d)} — informe um Date válido — per ${tipo}`,
      tipo,
    );
  }
  return new Date(d.getTime() + BR_OFFSET_MS);
}

/** `TSDateTimeUTC` no fuso de Brasília (-03:00, sem horário de verão) — DPS e eventos. */
export function formatDateTime(d: Date): string {
  return `${toBrt(d, 'TSDateTimeUTC').toISOString().slice(0, 19)}-03:00`;
}

export function formatDate(d: Date): string {
  // Campos date-only (TSData): a data no fuso de Brasília (-03:00), como o resto
  // da lib (datetimes saem com offset -03:00). O parser ancora date-only em
  // meia-noite BR (coerceDateOnly), então o round-trip é estável.
  const iso = toBrt(d, 'TSData').toISOString();
  return iso.slice(0, 10);
}

/**
 * Formats a decimal per RTC v1.01 TSDec*V2 pattern: either the integer form
 * (`"0"`, `"42"`) or exactly two fraction digits (`"0.50"`, `"51.60"`). Os
 * patterns TSDec*V2 são **não-negativos e sem notação científica**; valores
 * negativos, `NaN`/`Infinity` ou ≥ 1e21 (que `toString()` emitiria como
 * `"1e+21"`) são rejeitados aqui com erro claro em vez de virar XML inválido.
 */
export function formatDecimal(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e21) {
    throw new RuleViolationError(
      `valor decimal inválido para o XML: ${n} — esperado número finito, não-negativo e < 1e21 (TSDec*V2)`,
      'TSDec',
    );
  }
  if (Number.isInteger(n)) return n.toString();
  return n.toFixed(2);
}

/**
 * Formata um decimal com sinal (`TSDec15V2Neg`): mesmo formato de
 * {@link formatDecimal}, com `-` na frente para negativos (`-0` vira `0`).
 */
function formatSignedDecimal(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) >= 1e21) {
    throw new RuleViolationError(
      `valor decimal inválido para o XML: ${n} — esperado número finito e de módulo < 1e21 (TSDec15V2Neg)`,
      'TSDec',
    );
  }
  const abs = formatDecimal(Math.abs(n));
  return n < 0 && Number(abs) !== 0 ? `-${abs}` : abs;
}

function formatOptionalDecimal(n: number | undefined): string | undefined {
  return n === undefined ? undefined : formatDecimal(n);
}

/** Arrays `minOccurs="0"` vazios são omitidos (equivalem à ausência do grupo). */
function nonEmpty<T>(arr: readonly T[] | undefined): readonly T[] | undefined {
  return arr && arr.length > 0 ? arr : undefined;
}

/**
 * Grupos com todos os filhos opcionais (`TCInfoAjusteBC`, `TCRTCInfoTributosSitClas`
 * do nt009) sem nenhum filho viram `undefined` e são omitidos, como os arrays
 * vazios: um elemento vazio não tem conteúdo fiscal e o parse o lê como ausente.
 */
function nonEmptyGroup(group: object): object | undefined {
  return Object.keys(group).length > 0 ? group : undefined;
}

function mapIfDefined<T, R>(value: T | undefined, fn: (v: T) => R): R | undefined {
  return value === undefined ? undefined : fn(value);
}

function onlyDefined<K extends string, V>(key: K, value: V | undefined): { readonly [P in K]?: V } {
  return value === undefined
    ? ({} as { readonly [P in K]?: V })
    : ({ [key]: value } as { readonly [P in K]: V });
}
