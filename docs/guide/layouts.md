# Leiautes: `nt004` e `nt009`

A NFS-e Padrão Nacional ganha um leiaute novo com a NT 009/2026, com produção em **08/12/2026** como **versão 1.02** dos leiautes, em endpoints novos que convivem com os atuais (versão 1.01, NT 004) durante a transição. Como NFS-e e DPS nos dois formatos convivem por muito tempo, a lib suporta **dois leiautes ao mesmo tempo**, identificados por `Layout`:

| `layout`  | O que é | Bundle XSD | Pasta |
|-----------|---------|------------|-------|
| `'nt004'` | Leiaute vigente em produção: NT 004 v2.0 + `tpRetPisCofins` (NT 007) + CNPJ alfanumérico | `20260727` | `schemas/1.01/` |
| `'nt009'` | NT 009 releases 1 a 3, versão 1.02 dos leiautes (`vAjusteBC` no lugar de `vDedRed`/`gReeRepRes`, `finNFSe` e `indDest`/`dest` na raiz da DPS, CST/cClassTrib reposicionados, imóvel reestruturado, bens móveis, `comExt` refatorado, grupo de condomínio, `emitRepres` na NFS-e e no evento, chave de acesso com série da DPS + código alfanumérico) | `esquemas-xsd-producao-restrita-20261208` | `schemas/1.02-nt009/` |

O que distingue os dois é a estrutura do XML, a versão e os endpoints:

| `layout`  | `versao` da DPS e do pedido de evento | Endpoints de emissão (Sefin) e de compartilhamento (ADN) |
|-----------|---------------------------------------|---------------------------------------------------------|
| `'nt004'` | `1.01` | Atuais (`AMBIENTE_ENDPOINTS`), que seguem com os schemas da NT 004 durante a transição |
| `'nt009'` | `1.02` (o XSD da 1.02 só aceita esse valor) | Em Produção: novos, da versão 1.02 — **URLs ainda não publicadas**: até lá, os atuais (que rejeitam a DPS `versao="1.02"`) ou os informados em `endpoints`. Em Produção Restrita: os atuais |

O cliente escolhe os endpoints pelo próprio `layout`; DANFSe e parâmetros municipais não mudam. `LAYOUTS` exporta a lista (`readonly ['nt004', 'nt009']`).

::: warning Pendente: URLs dos endpoints 1.02 de Produção
O pacote XSD da versão 1.02 foi publicado no Portal da NFS-e em 08/12/2026 (bundle `esquemas-xsd-producao-restrita-20261208`, com os Anexos I e II `v1-02-20261208`), e é ele que o `nt009` segue: a DPS e o pedido de evento saem com `versao="1.02"`. As **URLs dos endpoints 1.02 de Produção** (Sefin e ADN) ainda não foram publicadas. Sem elas, um cliente `nt009` em `Ambiente.Producao` usa os endpoints atuais (1.01) — que seguem com os schemas da NT 004 e **rejeitam** a DPS `versao="1.02"` — e o construtor do `NfseClient` loga `warn` `nfse.endpoints.pendentes`. Em Produção Restrita não há endpoints novos anunciados: os releases da NT 009 são implantados nos endpoints atuais, e o aviso não aparece.

Quando o Portal publicar as URLs, `NfseClientConfig.endpoints` aponta o cliente `nt009` para elas, sem esperar um release da lib. O override é campo a campo (só o informado muda; `undefined` ou string vazia contam como campo omitido), e o `warn` só deixa de ser logado com `sefin` **e** `adn` informados — com um só, ele lista o que falta em `pendentes`:

```ts
const cliente = new NfseClient({
  layout: 'nt009',
  ambiente: Ambiente.Producao,
  certificado: { pfx, password },
  endpoints: {
    sefin: '<URL da Sefin 1.02>', // emissão, eventos, consulta por chave e por DPS
    adn: '<URL do ADN 1.02>',     // distribuição por NSU
  },
});
```

As URLs entram na tabela interna da lib em uma versão seguinte; a partir dela o override deixa de ser necessário.
:::

::: warning Preview
O `nt009` acompanha o último bundle de **Produção Restrita** (hoje o `20261208`: versão 1.02, releases 1 a 3). Os tipos `*Nt009` e os inputs `destinatario`/`ajusteBC`/`ibsCbs` ainda podem mudar a cada bundle novo da NT 009 (o release 4, do Simples Nacional, está previsto para 24/12/2026 e ainda não tem XSD), sempre em versão MINOR anunciada no CHANGELOG.
:::

## Como escolher

`layout` é **obrigatório** e explícito. Não há default nem seleção automática por data: cada adiamento de cronograma exigiria um release da lib.

```ts
const cliente = new NfseClient({
  layout: 'nt004',            // ou 'nt009'
  ambiente: Ambiente.Producao,
  certificado: { pfx, password },
});
// cliente: NfseClient<'nt004'>
```

O cliente é genérico no layout (`NfseClient<'nt004'>`), e a emissão é tipada por ele. Em `emitirDpsPronta`/`emitirEmLote`/`substituir`, uma DPS de outro layout não compila (o `layout` do DTO discrimina); em `emitir`, o compilador barra os inputs do `nt009` (`ajusteBC`, `ibsCbs`) num cliente `nt004` — em literais e em objetos já tipados como `EmitirParams<'nt009'>` (no `nt004` esses campos são `never`); em runtime (JS ou cast), eles lançam `LayoutMismatchError` (com `field`). Para JS puro (ou casts), a checagem acontece em runtime: valor fora de `LAYOUTS` lança `InvalidLayoutError`; uma DPS de outro layout lança `LayoutMismatchError` **antes** de consumir o contador, assinar ou fazer qualquer I/O (`emitirEmLote` valida o lote inteiro antes do primeiro item).

Funções livres seguem a mesma regra: as que recebem DTO leem `dps.layout`; as que recebem XML cru exigem `{ layout }`:

```ts
const dps = buildDps({ layout: 'nt009', /* ... */ });   // DpsFor<'nt009'>
await validateDpsXml(xml, { layout: 'nt009' });
await validatePedRegEventoXml(xml, { layout: 'nt009' });
await validateEventoXml(xml, { layout: 'nt009' });
```

## Transição a partir de 08/12/2026 {#transicao-1-02}

A NT 009 (releases 1, 2 e 3) entra em produção em **08/12/2026** (data adiada de 07/12), nos endpoints novos da versão 1.02. Os endpoints atuais (1.01) **continuam funcionando** durante a transição, com os schemas da NT 004; a data de desligamento será divulgada em nova Nota Técnica, e o CGNFS-e recomenda a adequação até **01/01/2027** (notícia de 04/12/2026, atualizada em 07/12). Um cliente `nt004` segue emitindo normalmente nesse período.

Para migrar, **crie um novo cliente** com `layout: 'nt009'` (o `layout` não muda em um cliente existente). Antes, valide o fluxo em Produção Restrita. Em Produção, o cliente `nt009` só emite nos endpoints da versão 1.02: enquanto a lib não traz as URLs, informe-as em `endpoints` (aviso acima).

Atenção às pendências: o `RetryStore` guarda o XML já assinado — emissões e pedidos de cancelamento, cada um com a `versao` do seu layout — e o replay o reenvia como está, pelos endpoints do cliente que roda o replay. A lib não converte entre layouts. Drene as pendências `nt004` com um cliente `nt004`, que continua nos endpoints 1.01; um cliente `nt009` as mandaria aos endpoints 1.02, cujo XSD só aceita `versao="1.02"`. `PendingEvent.layout?` registra o layout de origem; uma emissão de outro layout que o do cliente gera `warn` `nfse.replay.layout_divergente`. Se mesmo assim uma emissão pendente for rejeitada por schema, o replay consulta `GET /dps/{idDps}` antes de apagar a entrada: se a DPS já tinha virado NFS-e (timeout depois do commit), o item volta como `success_emission` com `reconciledFrom`; se não (404), vira `failed_permanent` e a emissão precisa ser refeita, com novo `nDPS`; qualquer outra falha da consulta mantém a entrada (`still_pending`). Um cancelamento pendente não tem essa reconciliação: rejeitado, sai como `failed_permanent`. O roteiro está em [Migração 0.11 → 0.12](./migracao-0.12.md#virada-retrystore).

## O que a versão 1.02 traz no `nt009` {#versao-1-02}

O bundle `20261208` consolida os releases 1 a 3 da NT 009. Em relação ao bundle anterior (`20261124`, release 2), muda o seguinte — quem vem da `0.12.0-rc.2` tem o passo a passo em [Migração — da `rc.2` para a `0.12.0`](./migracao-0.12.md#rc2-final):

- **`versao="1.02"`** na DPS e no pedido de registro de evento (`pedRegEvento`). O `TVerNFSe` do XSD da 1.02 só aceita `1.02`; o `nt004` segue em `1.01`. `buildDps` preenche a `versao` pelo `layout`; numa DPS montada à mão, use `VERSAO_DO_LAYOUT[layout]` (exportado; `'1.02'` no `nt009`). Uma DPS com `versao` que o XSD do layout não aceita lança `RuleViolationError` (`rule: 'TVerNFSe'`) antes da serialização — no cliente real (mesmo com `skipValidation`) e no `NfseClientFake`.
- **Chave de acesso do release 3** (NT 009 v1.02, item 2.17): a chave da NFS-e leva a série da DPS (5 posições, 41–45) seguida de um código aleatório **alfanumérico** de 4 posições (46–49) e do DV, no lugar do código numérico de 9. As leituras por chave (`fetchByChave`, `consultarDanfse`, `NfseClientFake`) aceitam o formato novo e o antigo, nos dois layouts. Os guards que espelham o XSD seguem o layout:
  - no `nt009`, `subst/chSubstda` segue o `TSChaveNFSe` da 1.02 (`[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]` — inscrição nas posições 10–23, o que também corrige a inconsistência do XSD anterior) e o `Id` do pedido de evento segue o `TSIdPedRegEvt` da 1.02; os dois aceitam a chave nova e a antiga;
  - no `nt004`, os guards mantêm os patterns da 1.01 e **rejeitam** uma chave do release 3 com letra no código aleatório — cancelar ou substituir uma NFS-e com essa chave exige um cliente `nt009`.
- **`emitRepres`** (item 2.18): `InfNFSeNt009.emitRepres?` e `InfEvento.emitRepres?`, do tipo `EmitRepresNt009` — `{ indRepresentacao, identificador }`, com `indRepresentacao: IndicadorRepresentacaoNt009` (`RepresentanteLegal = '1'`, `CnpjRaiz = '2'`, `Procurador = '3'`) e `identificador: { CNPJ } | { CPF }`. É gerado pela Sefin só quando a nota ou o evento foi emitido por representante legal ou procurador; o contribuinte nunca o envia.
- **`InfoValoresNt009.trib` é opcional** (`minOccurs="0"` no XSD da 1.02). `buildDps` sempre preenche o grupo; quem lê uma NFS-e ou DPS `nt009` precisa tratar `undefined`.
- **Grupo de desconto do condomínio** (`RtcDescontoCondominioNt009`, `gDesconto`; item 2.19): a ordem no XML passa a ser `tpDesconto`, `xTpDesconto`, `vDesconto`. Os campos do DTO são os mesmos.
- **`gAjusteBCLocImoveis`** (`RtcUnidadeImobiliariaNt009`): no máximo 10 ocorrências (eram 1000).
- **E0903**: `ibsCbs.tpOper` é obrigatório só quando `tpEnteGov` é informado (veja [Inputs de alto nível](#inputs-de-alto-nivel-do-nt009)).

```ts
import { IndicadorRepresentacaoNt009, parseNfseXml } from 'open-nfse';

const nfse = parseNfseXml(xml, { logger });
if (nfse.layout === 'nt009') {
  const repres = nfse.infNFSe.emitRepres; // só em emissão por representação
  if (repres?.indRepresentacao === IndicadorRepresentacaoNt009.Procurador) {
    const id = repres.identificador;
    const documento = 'CNPJ' in id ? id.CNPJ : id.CPF;
  }
  const tribMun = nfse.infNFSe.DPS.infDPS.valores.trib?.tribMun; // `trib` pode faltar
}
```

## Leitura: os dois leiautes, sem perda

NFS-e emitidas no leiaute antigo continuam chegando por `fetchByChave`/`fetchByNsu` depois da virada. O parser **detecta o layout** pelo elemento `infDPS/finNFSe` (filho direto de `infDPS`; obrigatório no `nt009`, inexistente no `nt004`) e devolve o DTO correspondente, com todos os campos acessíveis. A NFS-e herda o layout da DPS que ela embute:

```ts
import { parseNfseXml } from 'open-nfse';

const nfse = parseNfseXml(xml, { logger });
if (nfse.layout === 'nt009') {
  nfse.infNFSe.DPS.infDPS.finNFSe;      // NfseNt009
} else {
  nfse.infNFSe.DPS.infDPS.valores.vDedRed;  // NfseNt004
}
```

`layout` no DTO é um campo **sintético**: nunca é serializado. O parser é leniente e sem perdas — um campo exclusivo do outro layout é ignorado com um `warn` (`nfse.parse.unexpected_field`), não lançado; um valor que o XSD do layout aceita, mas que o Anexo I sempre rejeita (nt009: `cMotivoEmisTI` 2–4 pela E0031, `chNFSeRej` pela E0034), é **mantido** no DTO com um `warn` `nfse.parse.rule_violation` (`{ layout, field, path, value, rule }`). A emissão continua barrando esses valores (`RuleViolationError`). Métodos de leitura devolvem a união `NFSe`, independentemente do `layout` do cliente.

## Tipos

A regra de nomes:

- **Igual nos dois XSDs → nome sem sufixo** (`InfoPrestador`, `CServ`, `RtcInfoDest`, `TribMunicipal`, …).
- **Mudou entre os bundles → um tipo por layout**: `InfDPSNt004`/`InfDPSNt009`, `InfoValoresNt004`/`InfoValoresNt009`, `RtcInfoIbsCbsNt004`/`…Nt009`, `InfNFSeNt004`/`…Nt009`, `ValoresNFSeNt004`/`…Nt009`, `ServNt004`/`…Nt009`, `ComExteriorNt004`/`…Nt009`, `AtvEventoNt004`/`…Nt009`, o enum `ModoPrestacaoNt004`/`…Nt009`, entre outros.
- **Só existe em um layout → sufixo desse layout**: `InfoDedRedNt004`, `RtcInfoReeRepResNt004` e os enums `TipoDedRedNt004`/`TipoReembolsoRepasseNt004` (grupos que o `nt009` removeu); `InfoAjusteBCNt009`, `AjusteBCIssqnNt009`, `RtcInfoBensMoveisNt009`, `RtcLocacaoImovelNt009`, `RtcInfoCondominiosNt009`, `EmitRepresNt009`, os enums `TipoAjusteBCNt009`/`TipoAjusteBCLocImoveisNt009`/`TipoCobrancaCondominioNt009`/`IndicadorRepresentacaoNt009` e os inputs do `buildDps` (`AjusteBCInputNt009`, `IbsCbsInputNt009`, …).

Não há alias sem sufixo para nenhum tipo que mudou. A lista completa de renomeações está na [migração](./migracao-0.12.md#tipos-renomeados).

`DPS = DpsNt004 | DpsNt009` e `NFSe = NfseNt004 | NfseNt009` são uniões discriminadas pelo `layout`; `DpsFor<L>` e `NfseFor<L>` resolvem o membro de um layout (`BuildDpsParamsFor<L>`, idem para os parâmetros do `buildDps`). Os tipos da emissão são genéricos no layout e, sem argumento, viram a união: `EmitirParams<L>`, `EmitirResult<L>`, `NfseEmitResult<L>`, `EmitLoteItem<L>`/`EmitLoteResult<L>`, `SubstituirParams<L>`/`SubstituirResult<L>`. Num `NfseClient<'nt009'>` (ou `NfseClientFake<'nt009'>`/`NfseClientLike<'nt009'>`), a NFS-e devolvida pela emissão já vem tipada como `NfseNt009`. O `ReplayItem` continua com a união, porque o `RetryStore` pode guardar pendentes de outro layout.

## Inputs de alto nível do `nt009`

`buildDps` e `emitir` aceitam, **só no `nt009`**, três inputs declarativos (sem cálculo de tributo — o cálculo do IBS/CBS é do Sefin):

- `destinatario` (`DestinatarioInputNt009` — sem `inscricaoMunicipal`, que não existe em `TCRTCInfoDest`): destinatário do serviço, quando distinto do tomador. Fica na **raiz** dos params, como o `infDPS/dest` do XSD. O `indDest`, obrigatório em toda DPS `nt009` (com ou sem `ibsCbs`), é derivado: com `destinatario`, destinatário distinto; sem ele, o tomador é o destinatário;
- `ajusteBC` (`AjusteBCInputNt009`): ajuste da base de cálculo do ISSQN (percentual **ou** valor) e documentos de ajuste (`DocumentoAjusteBCInputNt009`, tipo `TipoAjusteBCNt009`);
- `ibsCbs` (`IbsCbsInputNt009`): classificação (`ClassificacaoIbsCbsInputNt009`: `CST`, `cClassTrib`, crédito presumido, tributação regular, diferimento), NFS-e referenciadas, imóvel (`ImovelInputNt009`, `UnidadeImobiliariaInputNt009`) e bens móveis (`BemMovelInputNt009`).

Comércio exterior (`comExt`), atividade de evento (`atvEvento`), `vAjusteBCIBSCBSComExt` e o grupo de condomínio (`IBSCBS/condominios`) não têm input de alto nível: monte `InfDPSNt009` manualmente e use `emitirDpsPronta`. As regras do condomínio (E0975–E0987, E0438, E0456, E0457, E0927) **não** são checadas pela lib — ficam com a SEFIN.

```ts
import { buildDps, OpcaoSimplesNacional, RegimeEspecialTributacao } from 'open-nfse';

const dps = buildDps({
  layout: 'nt009',
  emitente: {
    cnpj: '00574753000100',
    codMunicipio: '2111300',
    // Ajuste da BC do ISSQN por percentual/valor: Não Optante (ou ME/EPP fora do SN), sem regime especial.
    regime: {
      opSimpNac: OpcaoSimplesNacional.NaoOptante,
      regEspTrib: RegimeEspecialTributacao.Nenhum,
    },
  },
  serie: '1',
  nDPS: '42',
  // cNBS é obrigatório quando o grupo IBSCBS vai na DPS (E0322); 01.01 → NBS 1.1502.10.00 (Anexo VIII).
  servico: { cTribNac: '010101', cNBS: '115021000', descricao: 'Desenvolvimento de sistemas' },
  valores: { vServ: 1500, pTotTrib: { pTotTribFed: 13.45, pTotTribEst: 0, pTotTribMun: 5 } },
  tomador: {
    documento: { CNPJ: '11222333000181' },
    nome: 'Acme Ltda',
    endereco: {
      codMunicipio: '3550308', cep: '01310100',
      logradouro: 'Avenida Paulista', numero: '1578', bairro: 'Bela Vista',
    },
  },
  ajusteBC: { issqn: { percentual: 10 } },
  // 01.01 → cClassTrib 000001 e cIndOp 100301 (domicílio do adquirente = tomador), Anexo VIII.
  ibsCbs: { classificacao: { CST: '000', cClassTrib: '000001' }, cIndOp: '100301' },
});
```

`finNFSe` é preenchido com `'0'` (único valor aceito por ora). As regras de rejeição **fechadas** do Anexo I `20261208` — as que dependem só dos inputs — são checadas antes de montar a DPS e lançam `RuleViolationError` com o código da regra — entre elas E0313 (MEI sem `cTribMun`), as do ajuste de BC (E0435/E0436/E0445, E0453, E0462–E0465, E0467, E0469, E0470, E0472, E0476, E0479, E0492) e as do grupo IBS/CBS (E0903, E0905/E0906, E0915, E0936/E0937, E0939, E0940, E0949, E0959, E0963, E0966/E0967, E0970, E0974). As que dependem de cadastro, parametrização municipal ou da calculadora do IBS/CBS ficam com a SEFIN. A E0855 (IBS/CBS obrigatório para competência a partir de 01/10/2026) também não é checada: pela orientação do CGNFS-e de 07/08/2026, a omissão do grupo não rejeita a nota até 31/12/2026 (reafirmada em 29/10/2026, sem citar prazo final), e por isso as obrigatoriedades por serviço abaixo (E0937, E0963) só valem quando `ibsCbs` é informado. Pontos que mudam o uso:

- **`servico.cNBS` é obrigatório com `ibsCbs`** (E0322).
- **`ibsCbs.tpOper` é obrigatório só quando `ibsCbs.tpEnteGov` é informado** (E0903). Até o Anexo I `20261124` a regra também o exigia nos subitens 25.05, 15.09, 17.12 e 10.05; no Anexo I `20261208` essa lista saiu da E0903, e a E0904 passou a admitir `tpOper` fora da compra governamental só em 17.12 e 10.05. A E0904 não é checada pela lib.
- **Todo `cTribNac` 99.XX.XX exige `valores.tribISSQN: TipoTribISSQN.NaoIncidencia`** (`'4'`, E0532) — inclusive locação 99.03 e bens móveis 99.04.01; o default (`OperacaoTributavel`, `'1'`) lança.
- **Locação (99.03):** com `ibsCbs`, `ibsCbs.imovel.locacao` é obrigatório (E0937) e só é aceito nesse subitem (E0936). `vDescIncond`/`vDescCond` da DPS são derivados de `pCopropriedade × vDescIncondTot`/`vDescCondTot` (E0434/E0443; `pCopropriedade` em percentual, resultado em 2 casas com meio centavo para cima); desconto derivado zero não é emitido, e um derivado `>= vServ` lança (E0431/E0432). Fora da locação, `buildDps` não emite descontos. `vServ` deve ser `pCopropriedade × vTotOper`, com `vTotOper` = valor total da operação, não a parte do coproprietário — conferido pelo `buildDps` (E0433), que aceita o produto truncado ou arredondado para cima em centavos, já que o Anexo I não fixa o arredondamento.
- **Bens móveis (99.04.01):** com `ibsCbs`, `ibsCbs.bensMoveis` é obrigatório (E0963) e só é aceito nesse código (E0967), com `quantidade > 0` (E0974).

O ajuste de BC do ISSQN também tem regras de **contexto**. As que dependem do município de incidência — situação do convênio, parametrização do código de serviço, alíquota efetiva — só o Sefin consegue aplicar e **não** são checadas localmente: E0447 (alíquota efetiva abaixo de 2%), E0449/E0450 (convênio/parametrização, prestador fora do SN) e E0451/E0452/E0455 (ME/EPP com apuração pelo SN, admitido só em alguns subitens). Valem ainda as restrições de regime e de tributação: ISSQN não tributável (E0435), MEI (E0436), regime especial ≠ 0 (E0445) — essas três checadas localmente — e benefício municipal de isenção (E0448, só na SEFIN). Por isso o exemplo usa um prestador Não Optante: para um ME/EPP com `regApTribSN = 1` e `cTribNac` 01.01.01, qualquer ajuste por percentual/valor é rejeitado, com convênio ativo (E0455) ou não (E0452).

## Para quem mantém a lib

Adicionar um novo layout segue a receita do `CLAUDE.md` (bundle em `schemas/<versão>-<id>/`, diff estrutural, tipos com sufixo para o que mudou ou só existe no layout novo, regra de detecção, ruleset em `specs/ruleset/<id>/`, testes de round-trip, bump MINOR).
