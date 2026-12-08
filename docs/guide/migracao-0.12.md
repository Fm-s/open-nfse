# Migração 0.11 → 0.12

A `0.12.0` introduz o suporte a dois leiautes (`nt004` e `nt009`; veja [Leiautes](./layouts.md)). É uma versão com **breaking changes**. Quem testou as release candidates deve ler também [Da rc.1 para a rc.2](#rc1-rc2) e [Da rc.2 para a 0.12.0](#rc2-final): a final adota o pacote XSD da versão 1.02 e traz quebras no `nt009` e nas funções de baixo nível de evento.

## Checklist

1. Passe `layout` ao construir o cliente.
2. Passe `layout` ao chamar `buildDps`.
3. Passe `{ layout }` às funções de validação de XSD e, se você usa as funções de baixo nível de evento, a `buildCancelamentoXml`, `buildSubstituicaoXml`, `buildEventoPedidoId` e à função livre `cancelar` ([código](#rc2-final)).
4. Troque os nomes de tipos e enums que ganharam sufixo ([seção 4](#tipos-renomeados)).
5. Use `NfseClientFake({ layout })` nos testes.
6. Se você escreveu `NfseClientLike` próprio, revise a nova assinatura genérica.
7. DTOs de `DPS` persistidos na 0.11 (sem `layout`) precisam de `layout: 'nt004'` antes de voltar à lib.
8. `EmitirParams` sem argumento virou a união dos dois layouts: `interface X extends EmitirParams` (ou `BuildDpsParams`) não compila mais, e uma variável/retorno anotado `EmitirParams` não é aceito por um `NfseClient<'nt004'>` — use `EmitirParams<'nt004'>` / `BuildDpsParamsNt004` ([seção 1](#emitirparams-virou-alias-condicional)).
9. Ao trocar para o `nt009`, drene o `RetryStore` com o cliente `nt004` antes ([seção 7](#virada-retrystore)). O `nt009` vai para os endpoints novos da versão 1.02; o `nt004` segue nos atuais (1.01) durante a transição.
10. Revise os pré-checks novos de `cancelar`/`substituir`, os status novos (`success_unreadable`, `success_emission_unreadable`), o tratamento de `UnreadableAuthorizedNfseError` e as mudanças do `NfseClientFake` ([seção 6](#outras-mudancas)) — valem também no `nt004`.
11. Se você decodificava referências de caractere (`&#231;`) nos DTOs por conta própria, remova esse passo: o parser agora decodifica.
12. Vindo da `0.12.0-rc.2` com um cliente `nt009`: drene o `RetryStore` **antes** de atualizar, passe `layout` às funções de baixo nível de evento e trate `InfoValoresNt009.trib` como opcional ([Da rc.2 para a 0.12.0](#rc2-final)).

Para quem continua em produção no leiaute atual, escolha `'nt004'` em tudo: os XMLs enviados e o fluxo de emissão são os da 0.11, **com** os pré-checks locais, os resultados novos e as mudanças do fake listados na [seção 6](#outras-mudancas).

## 1. `NfseClient` exige `layout`

```ts
// antes (0.11)
const cliente = new NfseClient({ ambiente, certificado });

// depois (0.12)
const cliente = new NfseClient({ layout: 'nt004', ambiente, certificado });
// NfseClient<'nt004'>: emitir/emitirDpsPronta/emitirEmLote/substituir só aceitam tipos nt004
```

`EmitirParams<L>` não tem campo `layout` (vem da config). Valor inválido lança `InvalidLayoutError`; DPS de outro layout, `LayoutMismatchError`.

### `EmitirParams` virou alias condicional

Na 0.11, `EmitirParams` era uma `interface`; na 0.12 é um alias condicional distribuído por layout (`EmitirParams<L extends Layout = Layout>`). Sem argumento ele é uma união, e o TypeScript não deixa uma interface estendê-la (`TS2312: An interface can only extend an object type…`):

```ts
// antes (0.11) — não compila mais na 0.12
interface EmitirPedidoParams extends EmitirParams {
  readonly pedidoId: string;
}

// depois (0.12) — fixe o layout…
interface EmitirPedidoParams extends EmitirParams<'nt004'> {
  readonly dryRun?: false;
  readonly pedidoId: string;
}
// …ou use interseção (também serve para código genérico no layout)
type EmitirPedidoParams<L extends Layout = 'nt004'> = EmitirParams<L> & {
  readonly dryRun?: false;
  readonly pedidoId: string;
};

async function emitirPedido<L extends Layout>(cliente: NfseClient<L>, p: EmitirPedidoParams<L>) {
  return cliente.emitir(p); // Promise<EmitirResult<L>>
}
```

O `readonly dryRun?: false` é necessário para o valor ser aceito por `cliente.emitir(p)`: `EmitirParams` declara `dryRun?: boolean`, e os overloads de `emitir` pedem `dryRun: true` (→ `DpsDryRunResult`) **ou** `dryRun?: false` (→ `EmitirResult`) — um `boolean` aberto não casa com nenhum dos dois (`TS2769`). Para um tipo de preview, use `readonly dryRun: true`.

Fixe o layout também em anotações simples: um valor tipado `EmitirParams` (sem argumento — a única forma na 0.11) é a união, e um `NfseClient<'nt004'>` rejeita a união porque os inputs exclusivos do `nt009` (`destinatario`, `ajusteBC`, `ibsCbs`) são `never` nos params do `nt004`:

```ts
// antes (0.11)
function paramsParaEmissao(p: Pedido): EmitirParams { /* … */ }
// depois (0.12) — TS2769 com `EmitirParams` sem argumento num cliente nt004
function paramsParaEmissao(p: Pedido): EmitirParams<'nt004'> { /* … */ }
```

## 2. `buildDps` exige `layout`

```ts
// antes
const dps = buildDps({ emitente, serie: '1', nDPS: '42', servico, valores });

// depois
const dps = buildDps({ layout: 'nt004', emitente, serie: '1', nDPS: '42', servico, valores });
```

O retorno é `DpsNt004` (`DpsNt009` com `layout: 'nt009'`). Os inputs novos (`destinatario`, `ajusteBC`, `ibsCbs`) existem só com `layout: 'nt009'`.

`BuildDpsParams` deixou de ser `interface` e virou a união `BuildDpsParamsNt004 | BuildDpsParamsNt009` (`BuildDpsParamsFor<L>` escolhe um membro). Como no `EmitirParams`, uma `interface` que estendia `BuildDpsParams` passa a estender `BuildDpsParamsNt004`.

### DPS persistidas na 0.11

Uma `DPS` montada e guardada (banco, fila, JSON) na 0.11 não tem o campo `layout`. Na 0.12, `buildDpsXml`, `emitirDpsPronta`/`emitirEmLote`/`substituir` e os coletores (`collectIdentifiersFromDps`, `collectCepsFromDps`) lançam `InvalidLayoutError` para uma DPS sem `layout`. Ao reidratar, acrescente o layout em que ela foi montada — na 0.11 só existia o `nt004`:

```ts
const dps: DpsNt004 = { ...(JSON.parse(salvo) as Omit<DpsNt004, 'layout'>), layout: 'nt004' };
```

Datas guardadas como string continuam precisando voltar a `Date`, como na 0.11. `PendingEmission`/`PendingEvent` já persistidos não precisam de migração: guardam XML assinado, e o `layout?` deles é opcional.

## 3. Validadores de XSD exigem `{ layout }`

```ts
// antes
await validateDpsXml(xml);
await validateEventoXml(xml);

// depois
await validateDpsXml(xml, { layout: 'nt004' });
await validateEventoXml(xml, { layout: 'nt004' });
await validatePedRegEventoXml(xml, { layout: 'nt004' });
```

## 4. Tipos renomeados {#tipos-renomeados}

Tipos que mudam entre os layouts — ou que só existem em um deles — ganharam sufixo, **sem alias sem sufixo**. Todos os nomes exportados pela 0.11 que mudaram:

| 0.11 | 0.12 |
|------|------|
| `InfDPS` | `InfDPSNt004` / `InfDPSNt009` |
| `InfNFSe` | `InfNFSeNt004` / `InfNFSeNt009` |
| `InfoPessoa` | `InfoPessoaNt004` / `InfoPessoaNt009` |
| `InfoValores` | `InfoValoresNt004` / `InfoValoresNt009` |
| `ValoresNFSe` | `ValoresNFSeNt004` / `ValoresNFSeNt009` |
| `RtcIbsCbs` | `RtcIbsCbsNt004` / `RtcIbsCbsNt009` |
| `RtcInfoIbsCbs` | `RtcInfoIbsCbsNt004` / `RtcInfoIbsCbsNt009` |
| `RtcInfoImovel` | `RtcInfoImovelNt004` / `RtcInfoImovelNt009` |
| `RtcInfoTributosSitClas` | `RtcInfoTributosSitClasNt004` / `RtcInfoTributosSitClasNt009` |
| `RtcInfoValoresIbsCbs` | `RtcInfoValoresIbsCbsNt004` / `RtcInfoValoresIbsCbsNt009` |
| `RtcTotalCIbs` | `RtcTotalCIbsNt004` / `RtcTotalCIbsNt009` |
| `RtcValoresIbsCbs` | `RtcValoresIbsCbsNt004` / `RtcValoresIbsCbsNt009` |
| `Serv` | `ServNt004` / `ServNt009` |
| `ComExterior` | `ComExteriorNt004` / `ComExteriorNt009` |
| `AtvEvento` | `AtvEventoNt004` / `AtvEventoNt009` |
| `ModoPrestacao` (enum) | `ModoPrestacaoNt004` / `ModoPrestacaoNt009` (no `nt009`, `3` e `4` mudam de significado e entra o `5`) |
| `RtcInfoTributosIbsCbs` | `RtcInfoTributosIbsCbsNt004` (no `nt009`, `CST`/`cClassTrib` sobem para `RtcInfoTribIbsCbsNt009`) |
| `InfoDedRed` | `InfoDedRedNt004` |
| `DocDedRed` | `DocDedRedNt004` |
| `ListaDocDedRed` | `ListaDocDedRedNt004` |
| `ReferenciaDocDedRed` | `ReferenciaDocDedRedNt004` |
| `DocNFNFS` | `DocNFNFSNt004` |
| `DocOutNFSe` | `DocOutNFSeNt004` |
| `ImovelIdentificacao` | `ImovelIdentificacaoNt004` |
| `RtcInfoReeRepRes` | `RtcInfoReeRepResNt004` |
| `RtcListaDoc` | `RtcListaDocNt004` |
| `TipoDedRed` (enum) | `TipoDedRedNt004` |
| `TipoReembolsoRepasse` (enum) | `TipoReembolsoRepasseNt004` |

Os que só ganharam a versão `Nt004` correspondem a grupos que o `nt009` removeu (`vDedRed`, `gReeRepRes`) ou reestruturou (imóvel). Os tipos novos do `nt009` já nascem com sufixo (`InfoAjusteBCNt009`, `RtcLocacaoImovelNt009`, `TipoAjusteBCNt009`, `AjusteBCInputNt009`, …; veja [Leiautes](./layouts.md#tipos)).

`DPS` e `NFSe` agora são uniões (`DpsNt004 | DpsNt009`, `NfseNt004 | NfseNt009`) com o discriminante sintético `layout`. Estreite com `if (nfse.layout === 'nt004')`. Para tipar por layout use `DpsFor<L>` / `NfseFor<L>`. Se o seu código acessa `vDedRed`, `gReeRepRes` etc., ele agora precisa estreitar para `nt004`.

## 5. `NfseClientFake` e `NfseClientLike`

```ts
// antes
const fake = new NfseClientFake();
// depois
const fake = new NfseClientFake({ layout: 'nt004' });          // ambiente continua opcional
const fake9 = new NfseClientFake({ layout: 'nt009', ambiente: TipoAmbiente.Homologacao });
```

`NfseClientLike<L = Layout>` é genérico; sem argumento aceita qualquer cliente, então serviços só de leitura não precisam escolher.

## 6. Outras mudanças {#outras-mudancas}

- `parseNfseXml(xml, { logger? })` lê os dois leiautes; campos do outro leiaute geram `warn` `nfse.parse.unexpected_field` (e são ignorados); valores aceitos pelo XSD mas sempre rejeitados pelo Anexo I (nt009: E0031, E0034) são mantidos, com `warn` `nfse.parse.rule_violation`.
- `cancelar` (função livre) ganhou `layout` **obrigatório** ao final; `substituir` (função livre) ganhou `layout?` e, depois dele, `logger?` (recebe os `warn` do parser da substituta). `buildCancelamentoXml` e `buildSubstituicaoXml` exigem `{ layout }` no segundo argumento, e `buildEventoPedidoId`, `layout` nos params: ele define a `versao` do pedido e o pattern da chave no `Id` ([antes/depois](#rc2-final)). Pelo `NfseClient` nada muda.
- `PendingEvent.layout?` (opcional, observabilidade) — dados já persistidos continuam válidos.
- Novos enums `TipoAjusteBCNt009`, `TipoAjusteBCLocImoveisNt009` e `IndicadorRepresentacaoNt009` (este com o tipo `EmitRepresNt009`, só de leitura — veja [Leiautes](./layouts.md#versao-1-02)), novos erros `InvalidLayoutError` e `LayoutMismatchError` (com `field` opcional).

**Pré-checks novos em `cancelar`/`substituir` (os dois leiautes, antes de qualquer I/O):**

- `xMotivo` segue o pattern de `TSString` (base de `TSMotivo`): só U+0020–U+00FF, sem espaço nas pontas. Travessão `–`, aspas curvas, tab ou quebra de linha (o caso comum de texto colado de editor) lançam `RuleViolationError` (`rule: 'TSMotivo'`) — na 0.11 iam à Sefin e voltavam como rejeição de schema. `xMotivo` ausente ou não-string (chamador JS) também vira `RuleViolationError('TSMotivo')`, não `TypeError`.
- `substituir`: um `infDPS.subst` já preenchido na `novaDps` precisa ser idêntico a `chaveOriginal`/`cMotivo`/`xMotivo` — divergência lança `RuleViolationError` (`rule: 'infDPS/subst'`); na 0.11 o `subst` da DPS era enviado em silêncio. A chave substituída é checada contra o `TSChaveNFSe` do layout da DPS (`rule: 'TSChaveNFSe'`) e contra o `infDPS.Id` da substituta — Cód.Mun./Tipo de Inscrição/Inscrição iguais (`rule: 'E0042'`) — e um `infDPS.Id` fora de `TSIdDPS` lança `InvalidDpsIdError`.

**Resultados de emissão e replay:**

- Novo erro `UnreadableAuthorizedNfseError`: NFS-e **autorizada** cuja resposta a lib não conseguiu interpretar (falha de decodificação/parse, NFS-e de outro layout que a DPS enviada — `cause` = `LayoutMismatchError` — ou `201` com `chaveAcesso` mas sem `nfseXmlGZipB64`). Carrega `chaveAcesso`/`idDps`/`xmlNfse?`/`alertas` — persista e **não reemita**; nunca é transiente nem vai ao `RetryStore`. Na 0.11 essa falha saía como um erro genérico, sem a chave e com o `nDPS` já consumido. `emitir`/`emitirDpsPronta`/`substituir` lançam; `emitirEmLote` devolve o item novo `success_unreadable` (conta em `successCount` e não aborta o lote com `stopOnError`); o replay, o item novo `success_emission_unreadable` (e remove a entrada). Um `switch` exaustivo sobre `EmitLoteItem['status']` ou `ReplayItem['status']` precisa dos `case` novos.
- `POST /nfse` sem corpo → `NetworkError` (transiente: `emitir`/`substituir` devolvem `retry_pending` e o replay reconcilia). Vale para um `201` e também para um `400` vazio — o status não chega ao parser do corpo. `fetchDpsStatus` com `200` sem `chaveAcesso` também lança `NetworkError`.
- `success_emission` do `ReplayItem` ganhou `reconciledFrom?`: o replay agora reconcilia rejeições permanentes de emissão (E0014 — série/número já existe; E1235 depois da virada de layout) via `GET /dps/{idDps}` e não apaga mais uma emissão sem saber se a nota existe — só o `404` leva a `failed_permanent`; qualquer outra falha da consulta mantém a entrada (`still_pending`). Os casos estão na [seção 7](#virada-retrystore).
- Resultados de emissão tipados pelo layout do cliente: em `NfseClient<'nt009'>`, `emitir`/`emitirDpsPronta`/`emitirEmLote`/`substituir` devolvem `NfseNt009` (`NfseEmitResult<L>`, `EmitirResult<L>`, `EmitLoteItem<L>`/`EmitLoteResult<L>`, `SubstituirResult<L>`; sem argumento, a união). O `ReplayItem` segue com a união — o store pode ter pendentes de outro layout.

**Leitura e `verAplic`:**

- O parser XML agora decodifica referências de caractere numéricas (`&#231;`/`&#xE7;` → `ç`) em textos e atributos, nos dois leiautes. Na 0.11 elas chegavam literais nos DTOs (`xNome: 'Concei&#231;&#227;o'`) e, ao reserializar o DTO, viravam `&amp;#231;`. Quem decodificava por conta própria deve remover esse passo. `&amp;#231;` continua sendo o texto `&#231;`; entidades HTML (`&nbsp;`) ficam literais. O piso de `fast-xml-parser` subiu para `^5.11.2`.
- `fetchByChave`, `consultarDanfse` e o `NfseClientFake` aceitam, além do pattern de `TSChaveNFSe`, a chave na regra de formação de `TSIdNFSe` (CNPJ alfanumérico nas posições 10–23) — a chave real de um CNPJ alfanumérico com letra no 12º caractere não casa com o `TSChaveNFSe` da 1.01 — e a chave do release 3 da NT 009 (código aleatório alfanumérico nas posições 46–49).
- `verAplic` default (correção): na forma literal da 0.11 (`open-nfse/<versão>`), `0.12.0-rc.1` passaria dos 20 chars do `TSVerAplic` e todo `buildDps` lançaria. Agora o pré-release convencional é compactado (`0.12.0-rc.1` → `open-nfse/0.12.0rc1`), cai para o prefixo `onfse/` quando não cabe e, como último recurso, para `onfse#<hash>` (nunca trunca nem lança). Versões estáveis não mudam (`open-nfse/0.12.0`). Só importa se você lê o `verAplic` das notas emitidas.

**`NfseClientFake` e `synthNfse`** (testes que afirmavam o comportamento antigo do fake podem quebrar):

- Os guards offline do real rodam **antes** da falha programada, que não é consumida por eles nem pelo `dryRun`: os do `buildDps` em `emitir`, o DV de CPF/CNPJ em `emitirDpsPronta`/`emitirEmLote`/`substituir` (honrando `skipCpfCnpjValidation`), os de `cancelar` (motivo, `TSMotivo`, chave e `verAplic` do pedido) e os de `substituir` acima (mais a E0078: `cMotivo` 99 exige `xMotivo`). O fake reusa as funções do cliente real, não cópias.
- `substituir` com `failNextEmit({ kind: 'transient' })` devolve `retry_pending` (como o real) em vez de lançar `TimeoutError`; a original fica intacta. A DPS substituta guardada carrega o `infDPS.subst`, como a enviada pelo real.
- `emitirEmLote` honra `stopOnError`: depois da primeira falha, as DPS restantes voltam como `skipped`.
- As chaves sintetizadas seguem a regra de formação de `TSIdNFSe` a partir do `infDPS.Id` (`synthChaveAcesso(seq, cnpj, idDps?)`), então passam na E0042 ao serem substituídas.
- `synthNfse` calcula `infNFSe.valores` pelas fórmulas do Anexo I (`vBC` com os ajustes da BC, `vISSQN = vBC × pAliq`, `vTotalRet`, e `vLiq` subtraindo ISSQN/PIS/COFINS **só quando retidos** — na 0.11 o ISSQN era sempre subtraído) e lança `InvalidLayoutError` para DPS sem `layout`.
- Os resultados de emissão do fake são estreitados pelo layout como no real (`NfseClientFake<'nt009'>` / `NfseClientLike<'nt009'>` → `NfseNt009`).

## Da `rc.1` para a `rc.2` {#rc1-rc2}

A `0.12.0-rc.2` adota o **release 2 da NT 009** (bundle `esquemas-xsd-producao-restrita-20261124`). Só o `nt009` muda de comportamento; quem ainda não usou a `rc.1` pode pular esta seção — as tabelas acima já estão atualizadas.

- **`destinatario` saiu de `ibsCbs`**: em `buildDps`/`emitir` passe-o na raiz dos params (`{ layout: 'nt009', destinatario, ibsCbs }`). O `indDest` continua derivado e agora é emitido em toda DPS `nt009`, com ou sem `ibsCbs`.
- **DTO de baixo nível**: `InfDPSNt009.indDest` (obrigatório) e `InfDPSNt009.dest?` substituem `IBSCBS.indDest`/`IBSCBS.dest`. Uma DPS `nt009` montada à mão no formato da `rc.1` lança `LayoutMismatchError` (`field: 'infDPS.IBSCBS.indDest'`).
- **Renomes**: `Serv` → `ServNt004`/`ServNt009`; `ComExterior` → `ComExteriorNt004`/`ComExteriorNt009`; `AtvEvento` → `AtvEventoNt004`/`AtvEventoNt009`; `ModoPrestacao` → `ModoPrestacaoNt004`/`ModoPrestacaoNt009`.
- **`ComExteriorNt009`**: sem `vServMoeda`; `nDI`/`nRE` → `nDUIMP`/`nDUE`; novos `nFatura?`, `vFatura?`, `nContCambio?`. Em `ModoPrestacaoNt009`, `'3'` é Movimento Temporário de Pessoas Físicas e `'4'` é Consumo no Exterior.
- **Pendências `nt009` no `RetryStore`** gravadas pela `rc.1` em Produção Restrita têm o XML no formato antigo e serão rejeitadas por schema no replay; descarte-as (o ambiente não tem efeito fiscal).
- Caminhos de `collectIdentifiersFromDps`/`collectCepsFromDps` para o destinatário `nt009`: `infDPS.dest…`.

## Da `rc.2` para a `0.12.0` {#rc2-final}

A `0.12.0` final adota o **pacote XSD da versão 1.02** (bundle `esquemas-xsd-producao-restrita-20261208`, NT 009 releases 1 a 3, com os Anexos I e II `v1-02-20261208`) no lugar do bundle `20261124`. No XML enviado, só o `nt009` muda. As quebras de assinatura ficam nas funções de baixo nível de evento, nos dois layouts; os métodos de `NfseClient` e `NfseClientFake` não mudam, porque passam o próprio layout. O que o bundle traz está em [Leiautes](./layouts.md#versao-1-02).

**`versao="1.02"` no `nt009`.** A DPS e o pedido de registro de evento (`pedRegEvento`) do `nt009` passam a sair com `versao="1.02"`; o `nt004` segue em `1.01`. O XSD da 1.02 só aceita `1.02`: uma DPS `nt009` montada pela `rc.2` (`versao="1.01"`) — o XML guardado ou o DTO persistido — é rejeitada: o DTO lança `RuleViolationError` (`rule: 'TVerNFSe'`) antes da serialização, no cliente real e no `NfseClientFake`. Remonte-a com `buildDps` ou, num DTO montado à mão, use `versao: VERSAO_DO_LAYOUT.nt009` (`'1.02'`; a constante passou a ser exportada).

**Funções de baixo nível de evento exigem `layout`.** Ele define o atributo `versao` do pedido e o pattern da chave no `Id`; ausente ou desconhecido, lança `InvalidLayoutError`.

```ts
// antes (rc.2)
buildCancelamentoXml(params);
buildSubstituicaoXml(params);
buildEventoPedidoId({ chaveAcesso, tipoEvento: '101101' });
await cancelar(httpClient, certificate, retryPolicy, params);           // layout era opcional

// depois (0.12.0) — 'nt004' ou 'nt009'
buildCancelamentoXml(params, { layout: 'nt009' });
buildSubstituicaoXml(params, { layout: 'nt009' });
buildEventoPedidoId({ layout: 'nt009', chaveAcesso, tipoEvento: '101101' });
await cancelar(httpClient, certificate, retryPolicy, params, 'nt009');  // layout obrigatório
```

`cliente.cancelar(...)` e `cliente.substituir(...)` continuam iguais.

**`InfoValoresNt009.trib` é opcional** (`minOccurs="0"` no XSD da 1.02). `buildDps` sempre preenche o grupo; o código que lê uma NFS-e ou DPS `nt009` precisa tratar `undefined`:

```ts
// antes (rc.2)
const pAliq = nfse.infNFSe.DPS.infDPS.valores.trib.tribMun.pAliq;
// depois (0.12.0) — nfse: NfseNt009
const pAliq = nfse.infNFSe.DPS.infDPS.valores.trib?.tribMun.pAliq;
```

**Demais mudanças do `nt009`:**

- **Chave de acesso do release 3** (NT 009 v1.02, item 2.17): série da DPS (posições 41–45) + código aleatório **alfanumérico** (46–49) + DV. As leituras (`fetchByChave`, `consultarDanfse`, `NfseClientFake`) já a aceitavam. Agora os guards do `nt009` que espelham o XSD também aceitam: `subst/chSubstda` (o `TSChaveNFSe` da 1.02 é `[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]`, com a inscrição nas posições 10–23) e o `Id` do pedido de evento (`TSIdPedRegEvt`). Os guards do `nt004` mantêm os patterns da 1.01 e rejeitam uma chave do release 3 com letra no código aleatório.
- **Grupo de desconto do condomínio** (`RtcDescontoCondominioNt009`, `gDesconto`; item 2.19): a ordem no XML passa a ser `tpDesconto`, `xTpDesconto`, `vDesconto`. Os campos do DTO não mudam. `gAjusteBCLocImoveis` aceita no máximo 10 ocorrências (eram 1000).
- **Guard E0903** (`buildDps`/`emitir`): `ibsCbs.tpOper` passa a ser exigido só quando `tpEnteGov` é informado. Até o Anexo I `20261124` também era exigido nos subitens 25.05, 15.09, 17.12 e 10.05; no Anexo I `20261208` a lista saiu da E0903, e a E0904 admite `tpOper` fora da compra governamental só em 17.12 e 10.05 (a E0904 não é checada pela lib).
- **Pendências `nt009` no `RetryStore`**: as entradas gravadas pela `rc.2` com um cliente `nt009` carregam XML assinado com `versao="1.01"`, que o schema da 1.02 rejeita. Drene o store com `replayPendingEvents` **antes** de atualizar. O que sobrar é reenviado como está: uma emissão rejeitada por schema passa pela reconciliação via `GET /dps/{idDps}` (os casos estão no item 4 da [seção 7](#virada-retrystore)); um cancelamento rejeitado sai como `failed_permanent`. Pendências de um cliente `nt004` não são afetadas.

## 7. Virada para o `nt009`: drenar o `RetryStore` {#virada-retrystore}

A NT 009 (releases 1, 2 e 3) entra em produção em **08/12/2026** (data adiada de 07/12) como **versão 1.02** dos leiautes, em **endpoints novos** de emissão da Sefin e de compartilhamento do ADN. Os endpoints atuais (1.01) continuam funcionando durante a transição, com os schemas da NT 004; a data de desligamento será divulgada em nova Nota Técnica, e o CGNFS-e recomenda a adequação até 01/01/2027 ([notícia de 04/12/2026, atualizada em 07/12](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-da-nota-tecnica-009-entram-em-producao-em-07-de-dezembro)). Na lib, o endpoint segue o `layout` do cliente: `nt004` nos atuais, `nt009` nos da 1.02. As URLs de Produção da 1.02 ainda não foram publicadas; quando saírem, informe-as em `endpoints` (veja [Leiautes](./layouts.md)).

Não há mais um prazo de virada para o `nt004`: um cliente `nt004` segue emitindo e drenando suas pendências enquanto os endpoints 1.01 estiverem no ar. O `RetryStore` guarda o XML **já assinado** de cada emissão ou cancelamento pendente, e o replay o reenvia como está, pelos endpoints do cliente que o roda: uma pendência `nt004` reenviada por um cliente `nt009` iria aos endpoints 1.02, que esperam o leiaute novo, e pode ser rejeitada por schema (E1235). Isso vale também para os cancelamentos: o pedido de evento leva a `versao` do layout (`1.01` no `nt004`, `1.02` no `nt009`), e o XSD da 1.02 só aceita `1.02`.

**Roteiro:**

1. **Antes de trocar o cliente** (e antes do desligamento dos endpoints 1.01, ainda sem data — confira o portal da NFS-e), pare de emitir e de cancelar com o cliente `nt004` e drene o store com ele mesmo:

   ```ts
   const nt004 = new NfseClient({ layout: 'nt004', ambiente, certificado, retryStore });
   for (;;) {
     const items = await nt004.replayPendingEvents();
     // trate os itens como no cron (success_emission → nfse_autorizadas, etc.)
     const pendentes = await retryStore.list(); // emissões e cancelamentos
     if (pendentes.length === 0) break;
     await new Promise((r) => setTimeout(r, 60_000)); // ainda há pendentes: espere e repita
   }
   await nt004.close();
   ```

   Uma entrada que fica em `still_pending` com `warn` `nfse.replay.reconcile_failed` (401/403/400 no `GET /dps`; veja o item 4) não sai sozinha, e o laço não termina: acompanhe os `warn` e investigue antes do prazo.

2. **Comece com folga de pelo menos 1h.** Entradas com `notBefore` no futuro (429 com `Retry-After`; a policy default limita a espera a 1h) são **puladas sem aparecer no resultado** — por isso o laço acima olha o `store.list()`, não os itens. Se o prazo apertar, regrave a entrada sem `notBefore` (`const { notBefore, ...e } = entry; await retryStore.save(e)`) e rode o replay de novo — o SEFIN pode devolver outro 429.
3. **Só então** crie o cliente `nt009` (o `layout` não muda num cliente existente) e volte a emitir.
4. **Sobrou alguma emissão `nt004`?** O replay com o cliente `nt009` gera `warn` `nfse.replay.layout_divergente` e reenvia o XML. Na rejeição (E1235), a lib consulta `GET /dps/{idDps}` antes de apagar a entrada:
   - a DPS já tinha virado NFS-e (o POST original deu timeout depois do commit) → a lib baixa a nota (`GET /nfse/{chave}`) e devolve `success_emission` com a NFS-e e `reconciledFrom` = a rejeição. **Não reemita.**
   - a DPS já tinha virado NFS-e, mas a nota baixada é ilegível ou o `GET /nfse/{chave}` falha de forma permanente → `success_emission_unreadable`, com a chave no `UnreadableAuthorizedNfseError`. A nota existe: **não reemita.** (Falha transiente nesse download → `still_pending`.)
   - a NFS-e achada embute **outra** DPS (série/nDPS reaproveitados) → `failed_permanent` + `warn` `nfse.replay.reconcile_mismatch`: trate como o 404 abaixo.
   - 404 em **Produção** (ou com `endpoints.sefin` sobrescrito) → `still_pending` + `warn` `nfse.replay.reconcile_outro_layout`: o `nt009` consulta a Sefin dele, e a DPS `nt004` foi enviada à Sefin 1.01 — o 404 não prova que a nota não existe. A entrada fica no store até ser drenada por um cliente `nt004`, que segue funcionando nos endpoints 1.01.
   - 404 em **Produção Restrita** (os dois layouts usam a mesma Sefin) → `failed_permanent`: nenhuma nota saiu dessa DPS. Refaça a emissão com o cliente `nt009` (novo `nDPS` do counter). O `id` do item é `emission:<idDps>`; se você precisa de `serie`/`nDPS`/`emitenteCnpj` para remontar, leia-os do `store.list()` **antes** do replay.
   - falha transiente na consulta → `still_pending`; a entrada fica para a próxima passada.
   - outra falha na consulta (401/403/400) → também `still_pending` + `warn` `nfse.replay.reconcile_failed` (corpo malformado conta como transiente → `reconcile_pending`): a entrada fica até a consulta decidir. Investigue (permissão do certificado no `GET /dps`, proxy) em vez de reemitir.

5. **Sobrou algum cancelamento `nt004`?** O cliente `nt009` reenvia o pedido `versao="1.01"` como está — sem o `warn` de layout divergente (ele só existe para emissões) e sem reconciliação: rejeitado, o item sai como `failed_permanent` e a entrada é removida. Confira se a NFS-e já está cancelada (eventos pela distribuição por NSU) e, se não estiver, chame `cancelar` de novo.

A mesma reconciliação vale fora da virada: um re-POST rejeitado com E0014 (série/número já existe) de uma DPS que o SEFIN autorizou antes do timeout volta como `success_emission`, não como falha.
