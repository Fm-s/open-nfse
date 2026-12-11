# `specs/ruleset/` — ruleset consolidado de emissão, cancelamento e substituição

Destilação **agent-friendly** da documentação técnica oficial da **NFS-e Padrão Nacional**
(nfse.gov.br) para as três operações que esta biblioteca implementa: **emissão**,
**cancelamento** e **substituição**. Material de **referência** — vive sob `specs/`, não vai
no tarball npm (`files: ["dist"]`).

Gerado em 2026-05-29 a partir de `.superpowers/oficial/documentacao-atual/` (+ `rtc/NT-008` para o
DANFSe). Os dados tabulares (leiautes, regras de negócio, códigos de rejeição, matriz de
eventos, IndOp) foram **extraídos deterministicamente célula a célula** — zero paráfrase de
LLM — por `scripts/extract-ruleset.py`. As narrativas `.md` foram escritas e **verificadas
adversarialmente** contra esses extratos.

## Como um agente deve usar isto

1. **Leia o `.md`** da operação (`emissao.md`, `eventos.md`, `tributos.md`, `transporte.md`,
   `danfse.md`) — é um digest navegável com as regras críticas e ponteiros.
2. **Consulte o `.json`** correspondente para o detalhe campo-a-campo / regra-a-regra.
   Use `jq`/`python3` — os arquivos são grandes.
3. **Cheque a procedência** em `_raw/` se precisar do texto exato da célula de origem.

```bash
# todas as regras de rejeição que tocam o campo "cTribNac"
jq '.negocio[] | select(.campo=="cTribNac")' specs/ruleset/emissao.regras.json
# o que é permitido após um "Cancelamento de NFS-e" já existir
jq '.[] | select(.preExistente|test("Cancelamento de NFS-e$")) | {req:.requisitadoCodigo, .marcador}' \
   specs/ruleset/eventos.sequencia.json
```

## Mapa de arquivos e procedência

| Arquivo | Conteúdo | Linhas | Fonte oficial |
|---|---|---:|---|
| `emissao.md` | Narrativa: fluxo DPS→NFS-e, grupos do infDPS, regras críticas | — | Anexo I |
| `emissao.campos.json` | Leiaute de campos DPS/NFS-e | 416 | Anexo I · `LEIAUTE DPS_NFS-e` |
| `emissao.regras.json` | `{ recepcao: 16, negocio: 440 }` regras + códigos (428 distintos) | 456 | Anexo I · `RN DPS_NFS-e` + `RN_RECEPCAO_DPS` |
| `eventos.md` | Narrativa: modelo de eventos, ids, 101101/105102, máquina de estados | — | Anexo II |
| `eventos.tipos.json` | Catálogo dos 16 tipos de evento | 16 | Anexo II · `TIPO EVENTOS DE NFSe` |
| `eventos.campos.json` | Leiaute do evento/pedRegEvento | 85 | Anexo II · `LEIAUTE EVENTO_PED.REG.EVENTO` |
| `eventos.regras.json` | Regras de negócio dos eventos + códigos | 58 | Anexo II · `RN EVENTO_PED.REG.EVENTO` |
| `eventos.sequencia.json` | Matriz evento×evento (células) | 600 | Anexo II · `RN EVENTOSxEVENTOS` |
| `tributos.md` | Narrativa: IBS/CBS/ISSQN, cClassTrib/CST, IndOp, local de incidência | — | Anexo I + C |
| `tributos.indop.json` | Catálogo IndOp IBS/CBS | 30 | Anexo C · `IndOp` |
| `transporte.md` | Narrativa: 2 base URLs, endpoints, envelope, XMLDSig, NSU | — | Manuais contribuinte + OpenAPI |
| `danfse.md` | Narrativa: layout + QR-code do DANFSe | — | RTC · NT-008 |
| `_raw/*.json` | Dumps lossless por planilha (procedência); `hiddenCols` lista as colunas ocultas (substituídas) | — | todas acima |

## Versões das fontes

RTC **v1.01** · Anexo I **v1.01 2026-02-09** · Anexo II **v1.01 2026-01-22** ·
Anexo C **v1.01 2026-01-22** · NT-008 **2026-05-05**.

## Esquemas JSON

**Campos** (`*.campos.json`) — uma entrada por linha do leiaute:
`seq, caminho, campo, ele, tipo, ocorrencia, tamanho, descricao, notas, fonte`.
`ele`: `Raiz` · `G` (grupo) · `E` (elemento) · `A` (atributo) · `ID` · `CE`/`CG` (escolha).

**Regras** (`*.regras.json`) — uma entrada por regra de negócio:
`seq, caminho, campo, regra, contexto, aplic, efeito, codErro, msgErro, nivel, execSefin, execAdn, sefinDecisao, adnDecisao, obs, fonte`.
`efeito`: `Rej.` (rejeita) · `Alerta` · `-`. `execSefin`/`execAdn` (bool): qual motor roda a
regra (marcador `V` na planilha). `emissao.regras.json` agrupa `{ recepcao, negocio }`; as
linhas de `recepcao` sem `codErro` são títulos de seção (campo `secao`). `regra` é sempre o
texto da própria linha; `contexto` só vem preenchido quando a planilha traz, na coluna D
mesclada verticalmente, um preâmbulo comum a várias linhas (ex.: definições de `vDR`/`vCalcDR`
antes de E0427–E0429 e, no nt009, E0433) e a regra da linha na coluna E — nas demais é `null`
(as `recepcao` não têm o campo).

**Sequência** (`eventos.sequencia.json`) — uma entrada por célula da matriz:
`preExistenteSeq, preExistente, preExistenteSub, bloco, requisitado, requisitadoCodigo,
condicaoOficio, marcador, permitido, fonte`.
`bloco`: `pedido` (14 eventos requisitáveis) · `bloqueio-oficio` · `desbloqueio-oficio`.
Legenda do `marcador`: **`V`** = permitido (`permitido: true`) · **`X`** = proibido
(`false`) · **`X/V`** = condicional (`permitido: "condicional"` — depende do autor/condições).

**IndOp** (`tributos.indop.json`):
`codIndOp, artigo, tipoOperacao, localOperacao, caracteristicaFornecimento, grupo, seq,
localFornecimentoIdentificar, campoLeiaute, fonte`.

### Campo `fonte`

Toda linha rastreia sua origem: `Anexo!PLANILHA:rN` (linha `N` da planilha) — ou
`...:rNcM` para células da matriz evento×evento. Ex.: `AnexoI!RN DPS_NFS-e:r5`.

## Convenção de códigos de erro

Códigos `E####` (ex.: `E1263`, `E1827`). Famílias observadas: `E0xxx`/`E1xxx` (recepção e
negócio da DPS), `E18xx`/`E08xx` (eventos), `E12xx` (certificado de transmissão e área de
dados). A lista completa e fiel está nos `*.regras.json` — não há lista canônica separada
porque ela **é** o JSON.

## Escopo — fora (alinhado ao `CLAUDE.md`)

Esta biblioteca é cliente do **contribuinte** para emissão/cancelamento/substituição.
Deliberadamente **não** consolidamos, embora estejam em `.superpowers/oficial/`:

- Manuais de **municípios** + Anexos III/IV/V (CNC, painel administrativo municipal).
- `guia-emissorpubliconacionalweb` (UI web do Emissor Público).
- `manual-contribuintes-...-decisao-administrativa-e-judicial` (endpoint `/decisao-judicial`,
  fora de escopo no `CLAUDE.md`).

Listas-referência grandes ficam por ponteiro (não inline): **NBS** (Anexo B), **municípios
IBGE / países ISO-2** (Anexo A).

## Layout `nt009` (`specs/ruleset/nt009/`)

Mesmo conjunto de sidecars (`emissao.*`, `eventos.*`, `tributos.indop.json`, `_raw/`) e **as mesmas chaves JSON**, gerado a partir do Anexo I `v1-02-20261210` e do Anexo II `v1-02-20261208` de **Produção Restrita** (NT 009 releases 1 a 3, versão 1.02 dos leiautes; o Anexo I `20261210` só corrige textos de descrição do `20261208`, com as mesmas regras) + Anexo C prodrest `20260122`. A raiz de `specs/ruleset/` continua sendo o layout `nt004` (produção atual, `documentacao-atual`). Códigos de assinatura de evento renumerados no nt009 (ex.: E2032 → E1638; E1980–E1989 → E0714–E0717). A E1991 do nt004 (assinatura com o certificado do emitente do pedido), que era E0718 até o Anexo II `v1-01-20261020`, deu lugar no `20261208` a duas regras de assinatura que reusam os códigos E0812 e E0815 (certificado do autor do pedido ou representação válida) — por isso esses dois códigos aparecem duas vezes em `eventos.regras.json`.

Particularidades do Anexo I nt009: as abas de leiaute e de regras levam o sufixo da versão do leiaute (`LEIAUTE DPS_NFS-e 1.02`, `RN DPS_NFS-e 1.02`; eram `… 1.01` até o Anexo I `20261124`). A aba `RN DPS_NFS-e 1.02` tem dois trios de colunas SEFIN (prestador / tomador / decisão 102) com cabeçalhos idênticos — `K–M` (K, L e M **ocultas** na planilha, versão substituída) e `N–P` (visíveis, vigentes) — e um trio ADN (`Q–S`); o sidecar mantém o conjunto de chaves do nt004 usando o cenário **prestador** (`execSefin`/`execAdn`) e a **decisão 102** (`sefinDecisao`/`adnDecisao`) do trio SEFIN visível e do trio ADN — os demais cenários ficam no `_raw/` (use só as colunas visíveis — ex.: o cenário tomador vigente é a coluna `O`, não a `L`; o `hiddenCols` do dump marca `K–M`). O extrator recusa colunas ocultas. Abas novas (`AJUSTE_BC_REPERCUSSÃO`, `CÓDIGO_INDICADOR_OPERAÇÃO_IBS` — tabela cIndOp do Anexo VII v1.03.00 —, `RN_RECEP_PED.REG.EVENTO`) só em `_raw/`; `tributos.indop.json` continua vindo do Anexo C `20260122` (tabela anterior). No Anexo I `20261208` a aba de leiaute traz `finNFSe` e `indDest` na raiz de `infDPS`, o grupo `infNFSe/emitRepres` e o grupo `IBSCBS/condominios`, este com as regras do release 3 (E0975–E0987, E0438, E0456, E0457, E0927), que a lib não checa. A planilha diverge do XSD `20261208` em três pontos — `gAjusteBCLocImoveis` `0-1000` (XSD: `maxOccurs="10"`), `valores/trib` `1-1` (XSD: `minOccurs="0"`) e a ordem de `gDesconto` (planilha: `tpDesconto`, `vDesconto`, `xTpDesconto`; XSD: `tpDesconto`, `xTpDesconto`, `vDesconto`); a lib segue o XSD. No Anexo II `20261208`, as linhas 114–115 da aba `RN EVENTO_PED.REG.EVENTO` vêm replicadas para a direita sem cabeçalho; o extrator corta a aba na coluna 15 (`col_cap`) e falha se aparecer cabeçalho além dela.

## Regenerar

```bash
python3 scripts/extract-ruleset.py                 # layout nt004 (default) -> specs/ruleset/
python3 scripts/extract-ruleset.py --layout nt009  # layout nt009 -> specs/ruleset/nt009/
```

Os Anexos XLSX ficam em `.superpowers/oficial/` (gitignored): `documentacao-atual/` (nt004) e `producao-restrita/` (nt009).

Rode após a Receita atualizar qualquer Anexo (e atualize as versões acima). O script
imprime as contagens — confira contra a tabela deste README.

## Glossário rápido

**DPS** Declaração de Prestação de Serviços (o que o emitente envia) · **NFS-e** documento
autorizado · **DF-e** documentos fiscais eletrônicos (distribuição por NSU) · **pedRegEvento**
pedido de registro de evento · **cTribNac** código de tributação nacional do serviço ·
**cClassTrib** classificação tributária (RTC) · **IndOp** indicador do local da operação
(IBS/CBS) · **Sefin Nacional** host de emissão · **ADN** Ambiente de Dados Nacional
(distribuição/DANFSe/parâmetros).
