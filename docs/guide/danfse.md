# DANFSe — PDF da nota

O DANFSe (Documento Auxiliar da NFS-e) é gerado **localmente** pela lib, nos dois modelos nacionais da **[NT 008 v1.03.01](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/nt-008-se-cgnfse-danfse-20261215-v-1-03-01.pdf)**: o **"DANFSe v2.1"** (Anexo I, o modelo padrão) e o **"DANFSe Especial v1.0"** (Anexo II), das notas dos novos fatos geradores (`cTribNac` 99.02 a 99.05). A lib escolhe o modelo pela própria nota. Os dois são uma página A4 com cabeçalho, identificação e QR Code, as partes da operação (prestador, tomador, destinatário, intermediário), o serviço ou a operação, a tributação, o Simples Nacional, o valor total e as informações complementares. Funciona com NFS-e dos dois leiautes (`nt004` e `nt009`), sem rede e sem certificado.

::: warning NT 008/2026 — API oficial de geração suspensa desde 03/08/2026
A geração do DANFSe passou a ser responsabilidade dos sistemas emissores. O caminho online da lib — as estratégias `'online'`/`'auto'` do `gerarDanfse` e o `consultarDanfse` — dependia dessa API e foi **removido**: `gerarDanfse` sempre renderiza localmente. A emissão manual pelo Portal Nacional não muda.
:::

::: tip Modelos da NT 008 v1.03 — a partir da 0.12.2
Até a 0.12.1 a lib gerava o "DANFSe v2.0" da NT 008 v1.02, inclusive para as notas 99.02 a 99.05. A assinatura de `gerarDanfse` e as opções são as mesmas: só o conteúdo do PDF muda. Veja a [migração](./migracao-0.12.md#de-0-12-1). A 0.12.3 adota a v1.03.01, que só corrige a fórmula do "Total de Ajustes (Deduções/Reduções)" do ISSQN.
:::

## `cliente.gerarDanfse(nfse)`

```typescript
const r = await cliente.emitir(params);
if (r.status === 'ok') {
  const pdf = await cliente.gerarDanfse(r.nfse.nfse);
  await fs.writeFile(`nfse-${r.nfse.chaveAcesso}.pdf`, pdf);
}
```

Não toca a rede nem carrega o certificado — é o mesmo renderer da função standalone `gerarDanfse` (abaixo).

### Opções

Todas opcionais:

| Opção | O que faz |
|---|---|
| `situacao` | `'cancelada'` ou `'substituida'`: desenha a marca d'água da NT 008 (item 2.5). |
| `canhoto` | `true` imprime o bloco opcional de canhoto no pé da página. Padrão: `false`. |
| `nomeMunicipio` | Função que devolve o nome de um município a partir do código IBGE — veja [Nome do município](#nome-do-municipio-tabela-do-ibge). |
| `fontes` | Arquivos de fonte no lugar da Helvetica embutida — veja [Fontes](#fontes). |

```typescript
const pdf = await cliente.gerarDanfse(nfse, {
  situacao: 'cancelada',
  canhoto: true,
});
```

**De onde vem a situação.** O XML da NFS-e não diz se a nota foi cancelada ou substituída — isso acontece depois, por evento. Quem sabe é a sua aplicação: marque a nota como cancelada quando `cliente.cancelar()` devolver `ok`, e como substituída quando `cliente.substituir()` emitir a nota nova. A lib **não** deduz a situação do `cStat` (102 e 103 são "Decisão Judicial" e "Avulsa") nem do `chSubstda` (que fica na nota que substitui, não na substituída).

**Homologação.** Uma nota com `tpAmb = 2` sai sempre com "NFS-e SEM VALIDADE JURÍDICA" em vermelho no cabeçalho. Não há opção para ligar ou desligar: vem da própria nota.

## A partir só da chave

Para uma nota que você só tem pela chave de acesso, busque o XML e renderize:

```typescript
const { nfse } = await cliente.fetchByChave('21113002200574753000100000000000146726037032711025');
const pdf = await cliente.gerarDanfse(nfse);
await fs.writeFile('nfse.pdf', pdf);
```

`fetchByChave` valida a chave antes de tocar a rede (`InvalidChaveAcessoError`) e lança `NotFoundError`/`ForbiddenError` como em qualquer consulta — veja [Consultar NFS-e](./consultar.md).

## `gerarDanfse(nfse)` standalone — função pura

Exportada pra quem não quer depender do `NfseClient`:

```typescript
import { gerarDanfse, parseNfseXml } from 'open-nfse';

const nfse = parseNfseXml(xmlFromDatabase);   // NFSe — detecta nt004/nt009 sozinho
const pdf = await gerarDanfse(nfse, { canhoto: true });
```

Útil pra regerar DANFSe a partir do XML salvo no seu banco (ver [integração](./integracao.md#minimo)) sem precisar de cliente configurado. Notas `nt004` antigas e `nt009` novas passam pelo mesmo caminho.

## O que é impresso

### Qual modelo é usado

O modelo sai do código de tributação nacional da nota (`infDPS/serv/cServ/cTribNac`):

| `cTribNac` | Modelo |
|---|---|
| 99.02, 99.03, 99.04 e 99.05 — os novos fatos geradores do IBS e da CBS | **DANFSe Especial v1.0** (Anexo II) |
| qualquer outro, inclusive 99.01 | **DANFSe v2.1** (Anexo I) |

Não há opção para escolher o modelo, e a regra não olha o leiaute: vale para notas `nt004` e `nt009`.

### DANFSe v2.1 — modelo padrão

Os blocos, na ordem do Anexo I da NT 008:

1. **Cabeçalho** — logomarca da NFS-e, "DANFSe v2.1 / Documento Auxiliar da NFS-e", município do emitente, ambiente gerador e tipo de ambiente.
2. **Identificação** — chave de acesso (50 caracteres em bloco único), número, competência e data/hora da NFS-e, número, série e data/hora da DPS, emitente, situação (`cStat`) e finalidade; à direita, o QR Code da Consulta Pública.
3. **Prestador / Fornecedor** — documento, inscrição municipal, telefone, nome, município/UF, código IBGE/CEP, endereço, e-mail, Simples Nacional, regime de apuração e "Reg. Apur. Tributária pelo SN para IBS/CBS".
4. **Tomador / Adquirente**, **Destinatário da Operação** e **Intermediário da Operação** — os mesmos dados de identificação.
5. **Serviço Prestado** — códigos de tributação nacional/municipal, NBS, local da prestação, descrição do código, "Código da Atividade do Simples Nacional" e descrição do serviço.
6. **Tributação Municipal (ISSQN)**, **Tributação Federal (exceto CBS)** e **Tributação IBS / CBS**.
7. **Simples Nacional** — receita bruta e, na segunda linha, alíquotas e valores apurados do IBS e da CBS no Simples Nacional. Só para prestador optante.
8. **Valor Total da NFS-e** — operação, descontos, retenções, valor líquido, total de IBS/CBS e valor líquido + IBS/CBS.
9. **Informações Complementares** — as partes abaixo e a linha obrigatória de "Totais Aproximados dos Tributos" (Lei nº 12.741/2012).
10. **Canhoto** — só com `canhoto: true`.

As Informações Complementares juntam o que a nota tiver, nesta ordem, separado por ` | `:

| Rótulo | Origem |
|---|---|
| `Inf. Cont.` | `serv/infoCompl/xInfComp` |
| `NFS-e Subst.` | `subst/chSubstda` |
| `Doc. Ref.` | `serv/infoCompl/docRef` |
| `Inf. Obra - Cód. Obra`, `Inf. Obra - CIB`, `Inf. Obra - CEP` ou `Inf. Obra - CEP Ext.` | a identificação que o grupo `serv/obra` trouxer |
| `Inf. Imóvel - CIB` ou `Inf. Imóvel - CEP` | grupo `IBSCBS/imovel` |
| `Insc. Imob.` | `inscImobFisc` da obra e do imóvel |
| `Cod. Evt.` | `serv/atvEvento`, `idAtvEvt` |
| `Doc. Tec.` | `serv/infoCompl/idDocTec` |
| `Núm. Ped.` | `serv/infoCompl/xPed` |
| `Item Ped.` | `serv/infoCompl/gItemPed/xItemPed` |
| `Inf. A. T. Mun.` | `infNFSe/xOutInf` |

Todas as partes saem por inteiro; só o `Inf. Cont.` é abreviado (com `...`) quando o conjunto passa do tamanho do campo.

### DANFSe Especial v1.0

Para as notas 99.02 a 99.05. Os blocos, na ordem do Anexo II da NT 008:

1. **Cabeçalho** — logomarca da NFS-e, "DANFSe Especial v1.0 / Documento Auxiliar da NFS-e", "Operação Não Sujeita ao ISSQN" e tipo de ambiente. Sem município do emitente e sem ambiente gerador.
2. **Identificação** — a mesma do modelo padrão, com o QR Code.
3. **Fornecedor**, **Adquirente**, **Destinatário da Operação** e **Intermediário da Operação** — os dados do modelo padrão, sem o "Indicador Municipal (Inscrição)".
4. **Operação / Fornecimento** — código de tributação nacional, NBS, local da operação, descrição do código e descrição da NBS lado a lado, "Código da Atividade do Simples Nacional" e descrição da operação.
5. **Imóveis Objeto da Operação** — quando a DPS tem o grupo `IBSCBS/imovel`: código IBGE/município/UF e data de vencimento original; percentual de copropriedade, valor total da operação e dos descontos (linha suprimida quando não há `gLocacao`, caso das notas 99.05); CIB ou endereço e inscrição imobiliária de cada unidade, **até 5**.
6. **Bens Móveis Objeto da Operação** — quando a DPS tem o grupo `IBSCBS/bensMoveis`: código NCM, descrição e quantidade de cada bem, **até 10**.
7. **Operações de Condomínios** — quando a DPS tem o grupo `IBSCBS/condominios`: data de vencimento original; tipo, descrição e valor de cada cobrança, **até 5**; tipo, descrição e valor de cada desconto, **até 5** (linha suprimida quando não há desconto). A coluna de tipo traz a descrição oficial do código; a de descrição, o `xTpCobranca`/`xTpDesconto` da nota.
8. **Tributação Federal (exceto CBS)**, **Tributação IBS / CBS** e **Simples Nacional** — como no modelo padrão. Não há bloco do ISSQN.
9. **Valor Total da NFS-e** — "Valor da Oper. / Fornecimento", descontos, "Total das Retenções Federais", valor líquido, total de IBS/CBS e valor líquido + IBS/CBS.
10. **Informações Complementares** — `Inf. Cont.`, `NFS-e Subst.`, `Doc. Ref.`, `Doc. Tec.`, `Núm. Ped.` e `Item Ped.`, e a linha de "Totais Aproximados dos Tributos".
11. **Canhoto** — só com `canhoto: true`.

Nas listas (unidades do imóvel, bens móveis, cobranças e descontos) cada registro ocupa uma linha. Quando a nota tem mais registros que o limite, saem os primeiros e, na linha seguinte, `(...)` em cada coluna da lista. Registro sem valor em uma coluna sai com traço.

### Nos dois modelos

Campo sem informação no XML sai como traço (`-`). Datas e horas saem no horário de Brasília.

Um bloco que não se aplica à nota é reduzido ao texto fixo da NT 008:

| Situação | Texto |
|---|---|
| Nota sem tomador | `TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e` |
| Destinatário é o tomador (`indDest = 0`) | `O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO` |
| Nota sem destinatário | `DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e` |
| Nota sem intermediário | `INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e` |
| Operação sem incidência do ISSQN | `TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN` |

No DANFSe Especial não existe o bloco do ISSQN nem a última linha da tabela: a condição já está no cabeçalho ("Operação Não Sujeita ao ISSQN"). O bloco "Simples Nacional" não é reduzido a um texto: quando o prestador não é optante (`opSimpNac = 1`), ele simplesmente não é impresso.

### Uma página, sempre {#uma-pagina}

O DANFSe tem **sempre uma página**, nos dois modelos. A "Descrição do Serviço" (no Especial, "Descrição da Operação") ocupa as linhas de que precisa e as "Informações Complementares" ficam com o resto. Quando o conteúdo não cabe, a lib reduz nesta ordem, e só até caber:

1. o `Inf. Cont.` perde linhas, terminando em `...`, até sumir;
2. a descrição do serviço ou da operação encolhe, até uma linha, também com `...`;
3. a linha de Endereço/E-mail sai dos blocos de pessoa, um por vez: intermediário, destinatário, tomador/adquirente, prestador/fornecedor;
4. no DANFSe Especial, as listas ficam com menos registros que o limite da NT, de baixo para cima — descontos e cobranças do condomínio, bens móveis, unidades do imóvel —, sempre terminadas em `(...)` e com ao menos um registro cada.

As outras partes das Informações Complementares e a linha de "Totais Aproximados dos Tributos" são as últimas a ceder: só se tudo isso não bastar o restante do texto complementar é cortado no fim, com `...`.

## Conformidade com a NT 008

O PDF segue os modelos "DANFSe v2.1" (Anexo I) e "DANFSe Especial v1.0" (Anexo II) da NT 008 v1.03.01, de 15/12/2026 (a v1.03, de 02/12/2026, com a fórmula do "Total de Ajustes" corrigida). Quatro grupos de pontos para você conhecer. Os números de nota são os do item 2.4.5 da NT (modelo padrão), salvo indicação.

**Segue o texto da NT**

- Marcação "NFS-e SEM VALIDADE JURÍDICA" só a partir do `tpAmb` da nota.
- Sigla da UF tirada do código IBGE (os dois primeiros dígitos são a UF na tabela do IBGE).
- Linha "Regime Especial de Tributação" sempre impressa; linha "Benefício Municipal" suprimida quando vazia (nota 6).
- Linha de PIS/COFINS impressa só para competência até fevereiro de 2027; o bloco federal continua. A NT 008 (nota 7) ainda diz "até o final do ano-calendário de 2026", mas o STF manteve o PIS e a COFINS em vigor até 28/02/2027 (ADI 8053, decisão de 21/12/2026).
- `tpRetPisCofins = 1`: PIS/COFINS somados às contribuições sociais retidas e zerados no débito próprio.
- "Total de Ajustes (Deduções/Reduções)" do ISSQN: `vRedBCBM + vAjusteBCISSQN + vCalcAjusteBCISSQN`, sem o ajuste do IBS/CBS (v1.03.01). O ajuste informado na DPS e o calculado pela Sefin (do percentual ou dos documentos) se somam, como no `vBC` (regra E1295 do Anexo I).
- "Ajustes da Base de Cálculo" do IBS/CBS: a soma inclui o `vAjusteBCIBSCBSComExt` e é impressa **sem sinal**, mesmo quando o resultado é negativo. No modelo padrão: `vDescIncond + vCalcAjusteBCIBSCBS + vISSQN + vPis + vCofins + vAjusteBCIBSCBSComExt`. No Especial sai o `vISSQN` e entra o `vCalcAjusteBCLocImoveis`.
- "Valor Líquido da NFS-e + IBS/CBS" repete o `vLiq` quando a DPS não tem o grupo `IBSCBS`.
- Bloco "Simples Nacional" ausente quando o prestador não é optante (item 2.3.3 e nota 5); a segunda linha do bloco é suprimida quando nenhum dos seus campos tem dado (nota 6).
- Informações Complementares na ordem e com os rótulos da NT (notas 8 a 11), separadas por ` | `; todas as partes por inteiro, só o `xInfComp` (`Inf. Cont.`) abreviado.
- DANFSe Especial (item 3): sem bloco do ISSQN e sem "Indicador Municipal (Inscrição)" em nenhuma das partes; listas com até 5 registros (unidades do imóvel, cobranças, descontos) ou 10 (bens móveis) e `(...)` na linha seguinte quando há mais (notas 5 e 6 do item 3.4.1); linhas sem dado suprimidas (nota 7 do item 3.4.1).
- Uma única página; textos longos recebem reticências; a linha de "Totais Aproximados dos Tributos" é sempre impressa.
- A linha de Endereço/E-mail dos blocos de pessoa pode ser suprimida mesmo havendo dados (nota 1) — a lib só faz isso quando [a página não comporta](#uma-pagina).
- CEP com a máscara `nn.nnn-nnn`; NCM com a máscara `nnnn.nn.nn`.
- Disposição dos campos pelo desenho dos Anexos I e II, que são os modelos obrigatórios; onde a tabela de posições (itens 2.4.5 e 3.4.1) diverge do desenho — linhas do ISSQN, "Regime de Apuração Tributária pelo SN", "Local da Operação" do Especial —, vale o desenho.

**Interpretação da lib (a NT não define)**

- Nome, endereço e contatos de quem emitiu a nota (o prestador, quando `tpEmit = 1`) vêm de `infNFSe/emit` — a regra E0121 proíbe o nome do prestador na DPS nesse caso. A lib só usa o `emit` para a parte que tem o mesmo CNPJ/CPF dele.
- No modelo padrão, o bloco do ISSQN vira "OPERAÇÃO NÃO SUJEITA AO ISSQN" quando a nota não tem o grupo de tributação municipal ou `tribISSQN = 4`.
- O modelo é escolhido pelos quatro primeiros dígitos do `cTribNac` (99.02 a 99.05 → Especial), sem olhar o leiaute. Uma nota `nt004` com um desses códigos sai num Especial reduzido ao que o XSD dela tem: o bloco do imóvel traz traços no município e na data de vencimento, não tem a linha de copropriedade e valores e lista a única unidade; os blocos de bens móveis e de condomínios não existem.
- Título do Especial: `DANFSe Especial v1.0`, como o item 3.4 da NT o escreve; o desenho do Anexo II traz `DANFSe Especial – v1.0`. A regra de "vale o desenho" é para a posição dos campos, não para um texto que a NT cita literalmente.
- "Totais Aproximados" do Simples Nacional: a alíquota única sai depois do prefixo da Lei nº 12.741/2012 — `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Alíquota no Simples Nacional: x,xx %`; o texto da nota 12 também pode ser lido como a forma curta, sem o prefixo. Quem optou por não informar sai com traços.
- `vCalcAjusteBCLocImoveis` entra só na soma "Ajustes da Base de Cálculo" do DANFSe Especial. No modelo padrão fica fora dela e do "Total de Ajustes (Deduções/Reduções)" — leitura literal das tabelas da NT.
- Notas `nt004` (versão 1.01): a NT 008 v1.03 descreve só os campos da versão 1.02. Para o `nt004` vale o mapeamento de campos que a lib já usava, sob os rótulos novos. O "Total de Ajustes" do ISSQN é `vRedBCBM + (vCalcDR ou vDR) + vCalcReeRepRes`, como na fórmula do `vBC` do XSD 1.01; a soma do IBS/CBS mantém os componentes de antes e também sai sem sinal.
- Nota com mais de uma unidade imobiliária (`nt009`) no modelo padrão: uma parte `Inf. Imóvel` por unidade, e as inscrições imobiliárias (da obra e das unidades) em um `Insc. Imob.` só, separadas por vírgula. Os itens de pedido também vão separados por vírgula em um `Item Ped.`.
- Tamanho das Informações Complementares: 2.000 caracteres. Se as outras partes sozinhas passarem disso, o `Inf. Cont.` é descartado e o texto restante é cortado em 2.000 caracteres, com `...`.
- Ordem de ajuste quando a página não comporta o conteúdo ([acima](#uma-pagina)): o `Inf. Cont.` é o primeiro a ser reduzido; a descrição e as linhas de Endereço/E-mail cedem antes de qualquer outra parte das Informações Complementares, e antes de uma lista do Especial ficar abaixo do limite da NT.
- Grupos sem campo nos modelos não são impressos: o representante (`emitRepres`), o comércio exterior (só o `vAjusteBCIBSCBSComExt` aparece, dentro da soma dos ajustes) e o detalhamento das cobranças de condomínio (`gDetCobranca`). Bens móveis, condomínios e locação só têm quadro no DANFSe Especial.
- No cabeçalho, ambiente gerador e tipo de ambiente saem com código e descrição (`2 - Sistema Nacional da NFS-e`); a NT dimensiona o campo só para o código.

**Aguarda o release 4 da NT 009**

O "DANFSe v2.1" e o Especial imprimem quatro informações do Simples Nacional que ainda não estão em nenhum XSD publicado: são do release 4 da NT 009, previsto para 15/01/2027. A lib não imprime valor de campo que o XSD não tem. Até adotar esse bundle:

| No DANFSe | Campo da NFS-e | Como sai hoje |
|---|---|---|
| "Reg. Apur. Tributária pelo SN para IBS/CBS", no bloco do prestador | `prest/regTrib/regApIBSCBSSN` | traço |
| Linha "Código da Atividade do Simples Nacional" | `serv/cServ/cAtvSN` | suprimida (nota 6) |
| "Receita Bruta no Simples Nacional" | `infNFSe/IBSCBS/valores/vReceitaBrutaSN` | traço |
| Alíquotas e valores apurados do IBS e da CBS no Simples Nacional | `infNFSe/IBSCBS/totCIBS/gTribSN` | linha suprimida (nota 6) |

Na prática, o bloco "Simples Nacional" de um prestador optante (`opSimpNac` 2 ou 3) sai só com o título e `Receita Bruta no Simples Nacional: -`; para não optante, o bloco não existe. Imprimir o bloco e o campo do prestador com traço, em vez de escondê-los até o XSD chegar, é escolha da lib: segue o desenho do Anexo I e a leitura literal das notas 5, 6 e 14.

**Difere do texto da NT**

- **Fontes:** sem a opção `fontes`, o PDF usa Helvetica no lugar de Arial e Microsoft Sans Serif. Veja [Fontes](#fontes).
- **Nome do município** nos endereços informados na DPS (tomador, destinatário, intermediário; prestador quando não é o emitente) e no bloco do imóvel do DANFSe Especial: sem a opção `nomeMunicipio`, o nome sai como traço (`- / UF`). Veja [Nome do município](#nome-do-municipio-tabela-do-ibge).
- **QR Code em homologação:** aponta para a Consulta Pública de Produção Restrita (`www.producaorestrita.nfse.gov.br`); a NT só cita o endereço de produção, `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=<chave>`.

## Fontes

A NT 008 pede **Arial** nos títulos e **Microsoft Sans Serif** nos conteúdos. As duas são proprietárias (Microsoft/Monotype) e a lib não as distribui. Por padrão o PDF usa a Helvetica embutida no PDF, que tem as mesmas métricas da Arial.

Para usar as fontes da NT, passe os arquivos `.ttf` de uma cópia licenciada:

| Sistema | Arial | Arial Negrito | Microsoft Sans Serif |
|---|---|---|---|
| Windows | `C:\Windows\Fonts\arial.ttf` | `C:\Windows\Fonts\arialbd.ttf` | `C:\Windows\Fonts\micross.ttf` |
| macOS | `/System/Library/Fonts/Supplemental/Arial.ttf` | `/System/Library/Fonts/Supplemental/Arial Bold.ttf` | `/System/Library/Fonts/Supplemental/Microsoft Sans Serif.ttf` |
| Linux | não acompanham o sistema — o pacote `ttf-mscorefonts-installer` (Debian/Ubuntu) traz a Arial; a Microsoft Sans Serif precisa de licença própria | | |

Licenciamento e detalhes de cada fonte: [Arial](https://learn.microsoft.com/typography/font-list/arial), [Microsoft Sans Serif](https://learn.microsoft.com/typography/font-list/microsoft-sans-serif), [perguntas frequentes sobre redistribuição](https://learn.microsoft.com/typography/fonts/font-faq). Em servidor (Linux, contêiner), confira se a sua licença cobre o uso fora da máquina de origem.

```typescript
import { readFile } from 'node:fs/promises';
import { gerarDanfse } from 'open-nfse';

const pasta = 'C:/Windows/Fonts'; // ou a pasta onde você guarda as fontes licenciadas
const [titulo, tituloNegrito, conteudo] = await Promise.all([
  readFile(`${pasta}/arial.ttf`),   // marca d'água
  readFile(`${pasta}/arialbd.ttf`), // títulos de bloco e de campo, cabeçalho
  readFile(`${pasta}/micross.ttf`), // conteúdo dos campos
]);

const pdf = await gerarDanfse(nfse, { fontes: { titulo, tituloNegrito, conteudo } });
```

Carregue os arquivos uma vez na subida da aplicação e reaproveite os `Buffer`s. Cada face é opcional: a que faltar continua em Helvetica. Um arquivo que não é uma fonte TrueType/OpenType lança `InvalidDanfseFontError`, com a face (`titulo`, `tituloNegrito` ou `conteudo`) em `err.face`.

**Alternativa aberta.** Se você não tem as fontes licenciadas, mas quer embutir uma fonte de verdade no PDF (em vez da Helvetica padrão do leitor), use [Liberation Sans](https://github.com/liberationfonts/liberation-fonts/releases) (licença SIL OFL) ou [Arimo](https://fonts.google.com/specimen/Arimo) (Apache 2.0) — as duas têm as métricas da Arial. Não são as fontes da NT.

```typescript
const pasta = './fontes/liberation';
const pdf = await gerarDanfse(nfse, {
  fontes: {
    titulo: await readFile(`${pasta}/LiberationSans-Regular.ttf`),
    tituloNegrito: await readFile(`${pasta}/LiberationSans-Bold.ttf`),
    conteudo: await readFile(`${pasta}/LiberationSans-Regular.ttf`),
  },
});
```

Com a Helvetica embutida, caracteres que ela não codifica (emoji, setas, alfabetos fora do latino) saem como `?`; acentos decompostos são recompostos antes. Com uma fonte sua, o texto vai como está e sai o que a fonte tiver.

## Nome do município (tabela do IBGE)

O XML da NFS-e traz só o **código IBGE** (7 dígitos) nos endereços informados na DPS — tomador, destinatário, intermediário e, quando não é ele quem emite a nota, o prestador; a NT 008 pede o **nome** do município. A lib não embarca a tabela (5.571 municípios, que o IBGE atualiza): você fornece uma função que devolve o nome a partir do código. A sigla da UF a lib tira do próprio código.

**Onde baixar.** O IBGE publica a tabela pela API de localidades, em JSON, neste endereço:

```
https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado
```

Cada item traz `municipio-id` (o código de 7 dígitos) e `municipio-nome`. A documentação da API e a mesma tabela em planilha ("Códigos dos Municípios") estão no site do IBGE.

**1. Baixe uma vez** e guarde só o que interessa (cerca de 140 KB):

```typescript
// scripts/baixar-municipios.ts — rode de novo quando o IBGE criar/renomear municípios
import { writeFile } from 'node:fs/promises';

const url = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado';
const lista = (await (await fetch(url)).json()) as {
  'municipio-id': number;
  'municipio-nome': string;
}[];

const municipios = Object.fromEntries(
  lista.map((m) => [String(m['municipio-id']), m['municipio-nome']]),
);
await writeFile('municipios-ibge.json', JSON.stringify(municipios));
```

**2. Carregue e use** na geração do DANFSe:

```typescript
import { readFile } from 'node:fs/promises';
import { gerarDanfse } from 'open-nfse';

// Uma vez, na subida da aplicação.
const municipios: Record<string, string> = JSON.parse(
  await readFile('municipios-ibge.json', 'utf8'),
);

const pdf = await gerarDanfse(nfse, {
  nomeMunicipio: (codigoIbge) => municipios[codigoIbge],
});
```

A função é síncrona e chamada uma vez para cada endereço nacional lido da DPS: tomador, destinatário, intermediário e — quando a nota foi emitida pelo tomador ou pelo intermediário — o prestador. São no máximo quatro chamadas por PDF; no DANFSe Especial, o município do bloco "Imóveis Objeto da Operação" (`IBSCBS/imovel/cMun`) também passa por ela. Se devolver `undefined`, lançar, ou devolver algo que não seja texto, o campo sai como `- / UF` e o PDF é gerado normalmente. Não faça a consulta à API do IBGE dentro da função: gere o arquivo antes.

O município de **quem emitiu a nota**, o local da prestação e os municípios de incidência do ISSQN e do IBS/CBS **não** dependem dessa função: a Sefin Nacional já devolve esses nomes na própria NFS-e.

## Limites conhecidos

- **Campos do Simples Nacional do release 4 da NT 009** — saem como traço ou têm a linha suprimida até o XSD trazê-los; veja [Conformidade com a NT 008](#conformidade-com-a-nt-008).
- **Sem brasão nem dados da prefeitura no cabeçalho** — a NT 008 não os prevê.
- **Data/hora da DPS no horário de Brasília** — o DTO guarda o instante, sem o offset que veio no XML; uma DPS emitida com outro fuso sai convertida.
- **Decimais em `number`** — os valores são os do DTO, formatados com duas casas.

## Salvando + anexando em email

Fluxo comum: emitir → gerar PDF → enviar pro tomador.

```typescript
const r = await cliente.emitir(params);
if (r.status !== 'ok') throw new Error('emissão falhou');

const pdf = await cliente.gerarDanfse(r.nfse.nfse);

await mailer.send({
  to: tomador.email,
  subject: `NFS-e ${r.nfse.nfse.infNFSe.nNFSe}`,
  text: 'Segue o DANFSe da nota emitida.',
  attachments: [
    {
      filename: `nfse-${r.nfse.chaveAcesso}.pdf`,
      content: pdf,
      contentType: 'application/pdf',
    },
  ],
});
```
