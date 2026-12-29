# Migração 0.11 → 0.12

A `0.12.0` introduz o suporte a dois leiautes (`nt004` e `nt009`; veja [Leiautes](./layouts.md)). É uma versão com **breaking changes**. Este guia cobre a migração a partir da 0.11; as release candidates (`0.12.0-rc.1` e `rc.2`) estão deprecated, e o que mudou entre elas e a final está nas entradas correspondentes do [CHANGELOG](https://github.com/Fm-s/open-nfse/blob/main/CHANGELOG.md).

::: tip Qual layout usar em produção
Para seguir emitindo como na 0.11, use `layout: 'nt004'`: é o mesmo XML, na mesma Sefin (versão 1.01), que continua no ar durante a transição. O `'nt009'` é o leiaute novo (NT 009, versão 1.02) e, em Produção, emite em outra Sefin (`sefin.nfse.gov.br/v2`) — **a partir da 0.12.1**. Na 0.12.0 um cliente `'nt009'` em Produção caía na Sefin 1.01 e era rejeitado, e cada `emitir` rejeitado já tinha consumido um `nDPS`. As leituras leem notas dos dois formatos, qualquer que seja o `layout` do cliente. Detalhes em [Leiautes](./layouts.md).
:::

::: warning A 0.12.1 muda o DANFSe
Apesar do número de patch, a 0.12.1 traz mudanças incompatíveis no DANFSe: `gerarDanfse` gera o modelo nacional "DANFSe v2.0" da NT 008 e perdeu as opções `strategy`, `observacoes`, `urlConsultaPublica` e `ambiente`; `consultarDanfse` e `endpoints.danfse` saíram. A partir da 0.12.2 o modelo passa a ser o "DANFSe v2.1" da NT 008 v1.03, com o "DANFSe Especial v1.0" para as notas 99.02 a 99.05 — sem mudança de código ([seção 9](#de-0-12-1)). Veja o [guia do DANFSe](./danfse.md).
:::

Já está na 0.12.0? Vá direto para a [seção 8](#de-0-12-0). Na 0.12.1? [Seção 9](#de-0-12-1). Na 0.12.2? [Seção 10](#de-0-12-2).

## Checklist

1. Passe `layout` ao construir o cliente.
2. Passe `layout` ao chamar `buildDps`.
3. Passe `{ layout }` às funções de validação de XSD e, se você usa as funções de baixo nível de evento, a `buildCancelamentoXml`, `buildSubstituicaoXml`, `buildEventoPedidoId` e à função livre `cancelar` ([seção 3](#eventos-baixo-nivel)).
4. Troque os nomes de tipos e enums que ganharam sufixo ([seção 4](#tipos-renomeados)).
5. Use `NfseClientFake({ layout })` nos testes.
6. Se você escreveu `NfseClientLike` próprio, revise a nova assinatura genérica.
7. DTOs de `DPS` persistidos na 0.11 (sem `layout`) precisam de `layout: 'nt004'` antes de voltar à lib.
8. `EmitirParams` sem argumento virou a união dos dois layouts: `interface X extends EmitirParams` (ou `BuildDpsParams`) não compila mais, e uma variável/retorno anotado `EmitirParams` não é aceito por um `NfseClient<'nt004'>` — use `EmitirParams<'nt004'>` / `BuildDpsParamsNt004` ([seção 1](#emitirparams-virou-alias-condicional)).
9. Ao trocar para o `nt009`, drene o `RetryStore` com o cliente `nt004` antes ([seção 7](#virada-retrystore)). Em Produção, o `nt009` emite na Sefin Nacional da versão 1.02 (`sefin.nfse.gov.br/v2`, na lib desde a 0.12.1); o `nt004` segue na atual (1.01) durante a transição.
10. Revise os pré-checks novos de `cancelar`/`substituir`, os status novos (`success_unreadable`, `success_emission_unreadable`), o tratamento de `UnreadableAuthorizedNfseError` e as mudanças do `NfseClientFake` ([seção 6](#outras-mudancas)) — valem também no `nt004`.
11. Se você decodificava referências de caractere (`&#231;`) nos DTOs por conta própria, remova esse passo: o parser agora decodifica.
12. Ajuste o uso do DANFSe e confira os demais pontos da 0.12.1 ([seção 8](#de-0-12-0)) — vale para quem vem da 0.11 e para quem já está na 0.12.0.
13. Se você compara ou guarda os PDFs do DANFSe, confira o que muda no conteúdo a partir da 0.12.2 ([seção 9](#de-0-12-1)); o código não muda.
14. Se você emite exportação de serviço ou tem cancelamentos pendentes no `RetryStore`, confira a [seção 10](#de-0-12-2).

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

### Funções de baixo nível de evento {#eventos-baixo-nivel}

Só para quem as chama direto — `cliente.cancelar(...)` e `cliente.substituir(...)` não mudam, porque usam o layout do cliente. O `layout` define o atributo `versao` do pedido (`1.01` no `nt004`, `1.02` no `nt009`) e o pattern da chave no `Id`; ausente ou desconhecido, lança `InvalidLayoutError`.

```ts
// antes (0.11)
buildCancelamentoXml(params);
buildSubstituicaoXml(params);
buildEventoPedidoId({ chaveAcesso, tipoEvento: '101101' });
await cancelar(httpClient, certificate, retryPolicy, params);

// depois (0.12) — 'nt004' ou 'nt009'
buildCancelamentoXml(params, { layout: 'nt004' });
buildSubstituicaoXml(params, { layout: 'nt004' });
buildEventoPedidoId({ layout: 'nt004', chaveAcesso, tipoEvento: '101101' });
await cancelar(httpClient, certificate, retryPolicy, params, 'nt004');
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
- `cancelar` (função livre) ganhou `layout` **obrigatório** ao final; `substituir` (função livre) ganhou `layout?` e, depois dele, `logger?` (recebe os `warn` do parser da substituta). `buildCancelamentoXml` e `buildSubstituicaoXml` exigem `{ layout }` no segundo argumento, e `buildEventoPedidoId`, `layout` nos params: ele define a `versao` do pedido e o pattern da chave no `Id` ([antes/depois](#eventos-baixo-nivel)). Pelo `NfseClient` nada muda.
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
- `fetchByChave` e o `NfseClientFake` aceitam, além do pattern de `TSChaveNFSe`, a chave na regra de formação de `TSIdNFSe` (CNPJ alfanumérico nas posições 10–23) — a chave real de um CNPJ alfanumérico com letra no 12º caractere não casa com o `TSChaveNFSe` da 1.01 — e a chave do release 3 da NT 009 (código aleatório alfanumérico nas posições 46–49).
- `verAplic` default (correção): na forma literal da 0.11 (`open-nfse/<versão>`), `0.12.0-rc.1` passaria dos 20 chars do `TSVerAplic` e todo `buildDps` lançaria. Agora o pré-release convencional é compactado (`0.12.0-rc.1` → `open-nfse/0.12.0rc1`), cai para o prefixo `onfse/` quando não cabe e, como último recurso, para `onfse#<hash>` (nunca trunca nem lança). Versões estáveis não mudam (`open-nfse/0.12.0`). Só importa se você lê o `verAplic` das notas emitidas.

**`NfseClientFake` e `synthNfse`** (testes que afirmavam o comportamento antigo do fake podem quebrar):

- Os guards offline do real rodam **antes** da falha programada, que não é consumida por eles nem pelo `dryRun`: os do `buildDps` em `emitir`, o DV de CPF/CNPJ em `emitirDpsPronta`/`emitirEmLote`/`substituir` (honrando `skipCpfCnpjValidation`), os de `cancelar` (motivo, `TSMotivo`, chave e `verAplic` do pedido) e os de `substituir` acima (mais a E0078: `cMotivo` 99 exige `xMotivo`). O fake reusa as funções do cliente real, não cópias.
- `substituir` com `failNextEmit({ kind: 'transient' })` devolve `retry_pending` (como o real) em vez de lançar `TimeoutError`; a original fica intacta. A DPS substituta guardada carrega o `infDPS.subst`, como a enviada pelo real.
- `emitirEmLote` honra `stopOnError`: depois da primeira falha, as DPS restantes voltam como `skipped`.
- As chaves sintetizadas seguem a regra de formação de `TSIdNFSe` a partir do `infDPS.Id` (`synthChaveAcesso(seq, cnpj, idDps?)`), então passam na E0042 ao serem substituídas.
- `synthNfse` calcula `infNFSe.valores` pelas fórmulas do Anexo I (`vBC` com os ajustes da BC, `vISSQN = vBC × pAliq`, `vTotalRet`, e `vLiq` subtraindo ISSQN/PIS/COFINS **só quando retidos** — na 0.11 o ISSQN era sempre subtraído) e lança `InvalidLayoutError` para DPS sem `layout`.
- Os resultados de emissão do fake são estreitados pelo layout como no real (`NfseClientFake<'nt009'>` / `NfseClientLike<'nt009'>` → `NfseNt009`).

## 7. Virada para o `nt009`: drenar o `RetryStore` {#virada-retrystore}

A NT 009 (releases 1, 2 e 3) está em produção desde **08/12/2026** como **versão 1.02** dos leiautes, num **endpoint novo de emissão** da Sefin Nacional (`sefin.nfse.gov.br/v2`). Os endpoints atuais (1.01) continuam funcionando durante a transição, com os schemas da NT 004; a data de desligamento será divulgada em nova Nota Técnica, e o CGNFS-e recomenda a adequação até 01/01/2027 ([notícia de 04/12/2026, atualizada em 07/12](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-da-nota-tecnica-009-entram-em-producao-em-07-de-dezembro)). Na lib, a Sefin segue o `layout` do cliente: `nt004` na atual, `nt009` na da versão 1.02 (desde a 0.12.1). O ADN para contribuintes e os parâmetros municipais são os mesmos nos dois (veja [Ambientes](./ambientes.md#endpoints-1-02)).

Não há mais um prazo de virada para o `nt004`: um cliente `nt004` segue emitindo e drenando suas pendências enquanto os endpoints 1.01 estiverem no ar. O `RetryStore` guarda o XML **já assinado** de cada emissão ou cancelamento pendente, e o replay o reenvia como está, pelos endpoints do cliente que o roda: uma pendência `nt004` reenviada por um cliente `nt009` iria aos endpoints 1.02, que esperam o leiaute novo, e pode ser rejeitada por schema (E1235). Os cancelamentos também levam a `versao` do layout (`1.01` no `nt004`, `1.02` no `nt009`), e o XSD da 1.02 só aceita `1.02`: o replay não reenvia um pedido de outro layout e o mantém no store (item 5 abaixo).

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
   - 404 em **Produção Restrita** (uma Sefin só para os dois layouts) → `failed_permanent`: nenhuma nota saiu dessa DPS. Refaça a emissão com o cliente `nt009` (novo `nDPS` do counter). O `id` do item é `emission:<idDps>`; se você precisa de `serie`/`nDPS`/`emitenteCnpj` para remontar, leia-os do `store.list()` **antes** do replay.
   - falha transiente na consulta → `still_pending`; a entrada fica para a próxima passada.
   - outra falha na consulta (401/403/400) → também `still_pending` + `warn` `nfse.replay.reconcile_failed` (corpo malformado conta como transiente → `reconcile_pending`): a entrada fica até a consulta decidir. Investigue (permissão do certificado no `GET /dps`, proxy) em vez de reemitir.

5. **Sobrou algum cancelamento `nt004`?** O cliente `nt009` não reenvia o pedido `versao="1.01"` (a Sefin 1.02 o recusaria por schema): o item volta como `still_pending`, com `LayoutMismatchError` e `warn` `nfse.replay.evento_outro_layout`, e a entrada fica no store. Drene-a com um cliente `nt004` enquanto os endpoints 1.01 estiverem no ar. Se não for mais possível, remova a entrada (`retryStore.delete(id)`), confira se a NFS-e já está cancelada (eventos pela distribuição por NSU) e, se não estiver, chame `cancelar` de novo com o cliente `nt009`. Até a 0.12.2, o pedido era reenviado, recusado e a entrada removida como `failed_permanent`.

A mesma reconciliação vale fora da virada: um re-POST rejeitado com E0014 (série/número já existe) de uma DPS que o SEFIN autorizou antes do timeout volta como `success_emission`, não como falha.

## 8. Da 0.12.0 para a 0.12.1 {#de-0-12-0}

A 0.12.1 tem número de patch, mas **muda o DANFSe de forma incompatível**. O resto é correção ou acréscimo.

### DANFSe (incompatível)

`gerarDanfse` passa a gerar o modelo nacional "DANFSe v2.0" da NT 008, e o caminho online — a API oficial foi suspensa em 03/08/2026 — sai.

| Na 0.12.0 | Na 0.12.1 |
|---|---|
| `cliente.consultarDanfse(chave)` | `const { nfse } = await cliente.fetchByChave(chave);` e depois `cliente.gerarDanfse(nfse)` |
| `gerarDanfse(nfse, { strategy: 'local' })` | `gerarDanfse(nfse)` — só existe o renderer local |
| `gerarDanfse(nfse, { strategy: 'auto' \| 'online' })` | removido (a API do ADN não existe mais) |
| `{ observacoes: '...' }` | removido — a NT 008 não admite conteúdo fora do XML da nota |
| `{ urlConsultaPublica: '...' }` | removido — o QR Code aponta sempre para a Consulta Pública nacional |
| `{ ambiente: Ambiente.ProducaoRestrita }` | removido — "NFS-e SEM VALIDADE JURÍDICA" vem do `tpAmb` da própria nota |
| `endpoints: { danfse: '...' }` no cliente | removido (`AmbienteEndpoints.danfse` não existe mais) |
| função livre `consultarDanfse(httpClient, chave)` | removida |

```ts
// antes (0.12.0)
const pdf = await cliente.gerarDanfse(nfse, {
  strategy: 'local',
  ambiente: Ambiente.ProducaoRestrita,
  observacoes: 'Pagamento via PIX',
});

// depois (0.12.1)
const pdf = await cliente.gerarDanfse(nfse, {
  situacao: notaFoiCancelada ? 'cancelada' : undefined, // marca d'água; a lib não deduz isso do XML
  nomeMunicipio: (codigoIbge) => municipios[codigoIbge], // nome do município do tomador etc.
});
```

O PDF mudou de aparência: é o modelo do Anexo I da NT 008, em uma página. As opções novas (`situacao`, `canhoto`, `nomeMunicipio`, `fontes`) e o que segue a NT ao pé da letra estão no [guia do DANFSe](./danfse.md). `NfseClientFake.consultarDanfse` também saiu.

### `nt009` em Produção

- A lib traz a Sefin Nacional da versão 1.02 (`https://sefin.nfse.gov.br/v2`): um cliente `nt009` em `Ambiente.Producao` emite lá sem configuração.
- **Se você passou `endpoints` para contornar a pendência da 0.12.0, remova.** Em especial, não aponte `endpoints.adn` para `adn.nfse.gov.br/v2`: esse é o ADN de recepção dos municípios, e o `fetchByNsu` deixaria de funcionar. O ADN para contribuintes é o mesmo nos dois layouts.
- O `warn` `nfse.endpoints.pendentes` não existe mais; remova alertas ou filtros que dependiam dele.

### Correções que mudam o que você observa

- **`fetchDpsStatus` / `existsDpsStatus` / replay:** na 0.12.0 a consulta `GET`/`HEAD /dps/{id}` falhava com HTTP 400 (E2400) na Sefin atual, e o replay não conseguia reconciliar uma emissão. Na 0.12.1 funciona; continue passando o `infDPS.Id` de 45 caracteres. Se você tratava esse 400 por conta própria, o tratamento deixa de ser acionado.
- **Série da DPS:** uma série fora de 1–49999 agora lança `RuleViolationError` (`rule: 'E0010'`) em `buildDps`/`emitir`, antes de consumir o `nDPS`. Antes, a rejeição vinha da Sefin.
- **Node.js:** o pacote declara `>=22.19.0` (já era o mínimo real desde a 0.11.1, por causa do `undici` 8).

### Acréscimos

- `fetchByNsu`: parâmetro `cpfConsulta` e `tipoConsulta` no resultado ([Consultar](./consultar.md)).

### Produção Restrita

Desde 07/12/2026 a Produção Restrita só aceita a versão 1.02: uma DPS `nt004` é rejeitada lá com `E1235`. Testes de emissão em Produção Restrita precisam de `layout: 'nt009'`, com série entre 1 e 49999.

## 9. Da 0.12.1 para a 0.12.2 {#de-0-12-1}

**Nenhuma mudança de código.** `gerarDanfse(nfse, options?)`, as opções (`situacao`, `canhoto`, `nomeMunicipio`, `fontes`) e o `InvalidDanfseFontError` são os mesmos. O que muda é o **conteúdo do PDF**: a lib passa a seguir a NT 008 v1.03 (de 02/12/2026), que trocou o "DANFSe v2.0" pelo "DANFSe v2.1" e criou o "DANFSe Especial v1.0".

### O que muda no PDF

- **Título** do cabeçalho: "DANFSe v2.1".
- **Bloco novo "Simples Nacional"**, entre "Tributação IBS / CBS" e "Valor Total da NFS-e" — só quando o prestador é optante.
- **Prestador:** campo novo "Reg. Apur. Tributária pelo SN para IBS/CBS".
- **Serviço:** linha nova "Código da Atividade do Simples Nacional".
- **Rótulos:** "Total de Ajustes (Deduções/Reduções)" no ISSQN; "Ajustes da Base de Cálculo" e "Base de Cálculo Após Ajustes" no IBS/CBS.
- **Valores:** a soma dos ajustes do IBS/CBS sai sem sinal; em notas `nt009` ela passa a incluir o `vAjusteBCIBSCBSComExt`, e o `vCalcAjusteBCLocImoveis` deixa as duas somas de ajustes do modelo padrão. "Valor Líquido da NFS-e + IBS/CBS" repete o valor líquido quando a nota não tem o grupo IBS/CBS (antes, traço).
- **Informações Complementares:** ordem e rótulos novos (`Inf. Obra - …`, `Inf. Imóvel - …`); só o `Inf. Cont.` (o `xInfComp`) é abreviado. Para o Simples Nacional, a linha de Totais Aproximados passa a trazer `Alíquota no Simples Nacional: x,xx %`.
- **Notas com `cTribNac` 99.02 a 99.05** saem no **DANFSe Especial v1.0**, outro modelo: sem bloco do ISSQN e sem Indicador Municipal, com os blocos "Fornecedor", "Adquirente", "Operação / Fornecimento", "Imóveis Objeto da Operação", "Bens Móveis Objeto da Operação" e "Operações de Condomínios". A lib escolhe o modelo pela nota; não há opção.
- **Quando a página enche**, a linha de Endereço/E-mail dos blocos de pessoa pode ser suprimida e, no Especial, as listas podem ser encurtadas (com `(...)`). O DANFSe continua com uma página.

Os campos do Simples Nacional que o v2.1 imprime ainda não estão em nenhum XSD publicado (são do release 4 da NT 009): por ora, o campo do prestador sai com traço, a linha do código da atividade é suprimida e o bloco "Simples Nacional" de um optante traz só `Receita Bruta no Simples Nacional: -`. Os detalhes estão no [guia do DANFSe](./danfse.md#conformidade-com-a-nt-008).

### O que conferir

- **Testes que comparam PDFs** (snapshot, hash, extração de texto) vão acusar diferença em todas as notas: regenere as referências depois de revisar um PDF de cada tipo de nota que você emite.
- **PDFs guardados:** um DANFSe regerado a partir do XML sai no modelo novo, diferente do arquivo que a 0.12.1 gerou para a mesma nota.
- **Notas 99.02 a 99.05:** confira o DANFSe Especial — é outra disposição de blocos, e o que você lia em posição fixa (por exemplo, o bloco do ISSQN) não existe nele.
- **Código que lê o texto do PDF** por rótulo: os rótulos listados acima mudaram.

### Bun

A 0.12.2 corrige o mTLS no Bun: até a 0.12.1 a lib não apresentava o certificado A1 e toda chamada à Sefin e ao ADN falhava com `NetworkError`. Com a correção, a lib passa a exigir o **Bun 1.4 ou superior** — no Bun anterior ao 1.4 o import da lib falha (no 1.3.9, com `TypeError: webidl.util.markAsUncloneable is not a function`). Quem passa o próprio `dispatcher` no Bun deve criá-lo a partir de `undici/index.js`, não de `undici`. No Node.js nada muda.

## 10. Da 0.12.2 para a 0.12.3 {#de-0-12-2}

Nenhuma assinatura muda. O que pode pedir ajuste:

- **`ReplayItem` tem um status novo**, `success_unreadable`: cancelamento registrado cuja resposta a lib não conseguiu ler. Trate como sucesso. Um `switch` exaustivo em TypeScript deixa de compilar até receber o caso. Itens podem trazer `storeError`, quando o `RetryStore` falhou ([Integração](./integracao.md#storeerror)).
- **`cancelar` pode lançar `UnreadableRegisteredEventoError`**: o cancelamento foi registrado; não repita.
- **Falha ao gravar o pendente** lança `RetryStoreSaveError`, com o `pending` completo, no lugar do erro do seu banco (agora em `cause`).
- **401/403 num cancelamento pendente** mantém a entrada em `still_pending`; antes, saía como `failed_permanent`.
- **`emitir` recusa antes do envio** notas que a Sefin sempre rejeitava por faltar um grupo que ele não recebe: exportação (`E0330`), imunidade (`E0592`), retenção pelo intermediário (`E0264`), obra (`E0370`), eventos do item 12 (`E0390`) e condomínios (`E0975`). Monte a DPS com `buildDps`, acrescente o grupo e envie com `emitirDpsPronta`. Quem já faz assim não precisa mudar nada. O DTO é somente leitura; copie com spread:

  ```typescript
  const dps = buildDps({ layout: 'nt004', /* ... */ }); // valores.tribISSQN: '3'
  const { infDPS } = dps;
  const { trib } = infDPS.valores;
  await cliente.emitirDpsPronta({
    ...dps,
    infDPS: {
      ...infDPS,
      serv: { ...infDPS.serv, comExt },
      // E0590: país do resultado, quando o serviço é prestado no Brasil e o ISSQN
      // é devido no estabelecimento do prestador (ou no do tomador, se ele está no
      // exterior ou sem endereço). Nos demais casos a E0591 proíbe o campo.
      valores: {
        ...infDPS.valores,
        trib: { ...trib, tribMun: { ...trib.tribMun, cPaisResult: 'US' } },
      },
    },
  });
  ```

  O tomador no exterior também é acrescentado assim (`infDPS.toma`).
- **`dCompet` omitido** é o dia do `dhEmi` informado, não mais o dia corrente.
- **Cancelamento pendente de outro layout:** `replayPendingEvents` não o reenvia mais. O item volta como `still_pending`, com `LayoutMismatchError`, e fica no `RetryStore` até ser drenado por um cliente do layout dele ([seção 7](#virada-retrystore)).
- **DANFSe:** o "Total de Ajustes (Deduções/Reduções)" do ISSQN segue a fórmula da NT 008 v1.03.01. O valor impresso muda só em notas `nt009` com ajuste da base de cálculo. A linha de PIS/COFINS continua saindo nas notas de competência janeiro e fevereiro de 2027 — até a 0.12.2, ela sumia em janeiro.
