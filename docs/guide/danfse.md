# DANFSe — PDF da nota

O DANFSe (Documento Auxiliar da NFS-e) é gerado **localmente** pela lib, no modelo nacional único **"DANFSe v2.0" da NT 008 v1.02** (Anexo I): uma página A4 com cabeçalho, identificação e QR Code, prestador, tomador, destinatário, intermediário, serviço, tributação municipal, federal e IBS/CBS, valor total e informações complementares. Funciona com NFS-e dos dois leiautes (`nt004` e `nt009`), sem rede e sem certificado.

::: warning NT 008/2026 — API oficial de geração suspensa desde 03/08/2026
A geração do DANFSe passou a ser responsabilidade dos sistemas emissores. O caminho online da lib — as estratégias `'online'`/`'auto'` do `gerarDanfse` e o `consultarDanfse` — dependia dessa API e foi **removido**: `gerarDanfse` sempre renderiza localmente. A emissão manual pelo Portal Nacional não muda.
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

Os blocos, na ordem do Anexo I da NT 008:

1. **Cabeçalho** — logomarca da NFS-e, "DANFSe v2.0 / Documento Auxiliar da NFS-e", município do emitente, ambiente gerador e tipo de ambiente.
2. **Identificação** — chave de acesso (50 caracteres em bloco único), número, competência e data/hora da NFS-e, número, série e data/hora da DPS, emitente, situação (`cStat`) e finalidade; à direita, o QR Code da Consulta Pública.
3. **Prestador / Fornecedor** — documento, inscrição municipal, telefone, nome, município/UF, código IBGE/CEP, endereço, e-mail, Simples Nacional e regime de apuração.
4. **Tomador / Adquirente**, **Destinatário da Operação** e **Intermediário da Operação** — os mesmos dados de identificação.
5. **Serviço Prestado** — códigos de tributação nacional/municipal, NBS, local da prestação, descrição do código e descrição do serviço.
6. **Tributação Municipal (ISSQN)**, **Tributação Federal (exceto CBS)** e **Tributação IBS / CBS**.
7. **Valor Total da NFS-e** — operação, descontos, retenções, valor líquido, total de IBS/CBS e valor líquido + IBS/CBS.
8. **Informações Complementares** — com a linha obrigatória de "Totais Aproximados dos Tributos" (Lei nº 12.741/2012).
9. **Canhoto** — só com `canhoto: true`.

Campo sem informação no XML sai como traço (`-`). Datas e horas saem no horário de Brasília.

Um bloco que não se aplica à nota é reduzido ao texto fixo da NT 008:

| Situação | Texto |
|---|---|
| Nota sem tomador | `TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e` |
| Destinatário é o tomador (`indDest = 0`) | `O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO` |
| Nota sem destinatário | `DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e` |
| Nota sem intermediário | `INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e` |
| Operação sem incidência do ISSQN | `TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN` |

O DANFSe tem **sempre uma página**. A "Descrição do Serviço" ocupa as linhas de que precisa e as "Informações Complementares" ficam com o resto; quando a página enche, o texto que não cabe recebe reticências (`...`).

## Conformidade com a NT 008

O PDF segue o modelo "DANFSe v2.0" da NT 008 v1.02 (Anexo I). Três grupos de pontos para você conhecer:

**Segue o texto da NT**

- Marcação "NFS-e SEM VALIDADE JURÍDICA" só a partir do `tpAmb` da nota.
- Sigla da UF tirada do código IBGE (os dois primeiros dígitos são a UF na tabela do IBGE).
- Linha "Regime Especial de Tributação" sempre impressa; linha "Benefício Municipal" suprimida quando vazia (nota 5).
- Linha de PIS/COFINS impressa só para competência até 2026 (nota 6); o bloco federal continua.
- `tpRetPisCofins = 1`: PIS/COFINS somados às contribuições sociais retidas e zerados no débito próprio.
- Uma única página; textos longos recebem reticências; a linha de "Totais Aproximados dos Tributos" é sempre impressa.
- CEP com a máscara `nn.nnn-nnn`.
- Disposição dos campos pelo desenho do Anexo I, que é o modelo obrigatório; onde a tabela de posições do item 2.4.5 diverge do desenho (linhas do ISSQN, "Regime de Apuração Tributária pelo SN"), vale o desenho.

**Interpretação da lib (a NT não define)**

- Nome, endereço e contatos de quem emitiu a nota (o prestador, quando `tpEmit = 1`) vêm de `infNFSe/emit` — a regra E0121 proíbe o nome do prestador na DPS nesse caso. A lib só usa o `emit` para a parte que tem o mesmo CNPJ/CPF dele.
- O bloco do ISSQN vira "OPERAÇÃO NÃO SUJEITA AO ISSQN" quando a nota não tem o grupo de tributação municipal ou `tribISSQN = 4`.
- "Totais Aproximados" do Simples Nacional (alíquota única: `Simples Nacional: x,xx %`) e de quem optou por não informar (traços).
- Quando a página enche, as Informações Complementares são reduzidas antes da Descrição do Serviço.
- No cabeçalho, ambiente gerador e tipo de ambiente saem com código e descrição (`2 - Sistema Nacional da NFS-e`); a NT dimensiona o campo só para o código.
- Notas `nt009` (versão 1.02): a NT 008 v1.02 foi escrita sobre os campos da 1.01; os campos renomeados caem nos mesmos quadros. Grupos sem quadro no modelo — representante, bens móveis, condomínio, locação, comércio exterior — não são impressos.
- Notas dos fatos geradores 99.02–99.05 saem no modelo padrão até a publicação do "DANFSe Especial".

**Difere do texto da NT**

- **Fontes:** sem a opção `fontes`, o PDF usa Helvetica no lugar de Arial e Microsoft Sans Serif. Veja [Fontes](#fontes).
- **Nome do município** nos endereços informados na DPS (tomador, destinatário, intermediário; prestador quando não é o emitente): sem a opção `nomeMunicipio`, sai `- / UF`. Veja [Nome do município](#nome-do-municipio-tabela-do-ibge).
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

A função é síncrona e chamada uma vez para cada endereço nacional lido da DPS: tomador, destinatário, intermediário e — quando a nota foi emitida pelo tomador ou pelo intermediário — o prestador. São no máximo quatro chamadas por PDF. Se devolver `undefined`, lançar, ou devolver algo que não seja texto, o campo sai como `- / UF` e o PDF é gerado normalmente. Não faça a consulta à API do IBGE dentro da função: gere o arquivo antes.

O município de **quem emitiu a nota**, o local da prestação e os municípios de incidência do ISSQN e do IBS/CBS **não** dependem dessa função: a Sefin Nacional já devolve esses nomes na própria NFS-e.

## Limites conhecidos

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
