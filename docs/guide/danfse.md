# DANFSe — PDF da nota

O DANFSe (Documento Auxiliar da NFS-e) é gerado **localmente** pela lib com `pdfkit` + QR code, sem network. Funciona com NFS-e dos dois leiautes (`nt004` e `nt009`) — veja [o que o PDF local cobre](#layout-do-pdf-local).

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

### Opções de layout

```typescript
await cliente.gerarDanfse(nfse, {
  urlConsultaPublica: 'https://minha.prefeitura.gov.br/consulta',  // override do QR + link
  ambiente: Ambiente.ProducaoRestrita,                              // força a marcação de homologação (normalmente vem do tpAmb da nota)
  observacoes: 'Pagamento via PIX. Data limite: 10/04/2026.',       // aparece em "Outras informações"
});
```

Sem `urlConsultaPublica`, o QR e o link apontam para a Consulta Pública do Portal Nacional, no endereço fixado pela NT 008 (item 2.4.3): `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=<chave>` — ou o mesmo caminho em `www.producaorestrita.nfse.gov.br` quando a nota é de homologação. Com `urlConsultaPublica`, apontam para `<url>?chave=<chave>`.

O ambiente vem da própria nota (`infDPS/tpAmb`), não do cliente nem de um default: uma NFS-e com `tpAmb = 2` sempre sai marcada como homologação. `ambiente: Ambiente.ProducaoRestrita` força a marcação numa nota `tpAmb = 1`; `Ambiente.Producao` não a remove de uma nota de homologação.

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
import { gerarDanfse } from 'open-nfse';
import { parseNfseXml } from 'open-nfse';

const nfse = parseNfseXml(xmlFromDatabase);   // NFSe — detecta nt004/nt009 sozinho
const pdf = await gerarDanfse(nfse, { observacoes: '...' });
```

Útil pra regerar DANFSe a partir do XML salvo no seu banco (ver [integração](./integracao.md#minimo)) sem precisar de cliente configurado. Notas `nt004` antigas e `nt009` novas passam pelo mesmo caminho.

## Layout do PDF local

A4 portrait, uma página, com os seguintes blocos:

1. **Cabeçalho** — "DANFS-e", chave de acesso (50 caracteres agrupados em 4), nº NFS-e, protocolo
2. **Prestador de Serviços** — CNPJ/CPF, IM, razão social, endereço completo
3. **Tomador de Serviços** — documento (CNPJ/CPF/NIF/cNaoNIF), nome, endereço (ou "não identificado")
4. **Descrição do Serviço** — cTribNac, cNBS, cTribMun, local de incidência, discriminação longa
5. **Valores** — vServ, BC, alíquota, vISSQN, retenções + **valor líquido em destaque**
6. **IBS/CBS** — quando presente (Reforma Tributária 2026+)
7. **Outras Informações** — quando `observacoes` foi passado
8. **Consulta da Autenticidade** — QR code + URL do portal público
9. **Autorização** — chave formatada, cStat, dhProc (`DD/MM/AAAA hh:mm:ss`, horário de Brasília), verAplic, nDFSe

Notas de homologação (`tpAmb = 2`) levam **"NFS-e SEM VALIDADE JURÍDICA"** em vermelho no cabeçalho, como manda a NT 008.

### Os dois leiautes

O renderer recebe a união `NFSe` e usa os campos que existem nos dois leiautes; campos que o `nt009` tornou opcionais (nome do tomador, `xLocalidadeIncid`, `gIBS`/`gCBS` do `totCIBS`, a alíquota do ISSQN quando faltam `pAliqAplic` e o grupo `valores/trib` da DPS) saem como `—` quando ausentes. Os grupos novos do `nt009` — ajuste da BC (`vAjusteBC`, `vCalcAjusteBCISSQN`), imóvel/locação, bens móveis e a classificação `CST`/`cClassTrib` do IBS/CBS — **não** aparecem no PDF; nem as deduções/reduções e reembolsos do `nt004` (`vDedRed`, `gReeRepRes`). Isso faz parte da adequação pendente à NT 008 (abaixo).

## Trade-offs conhecidos

- **Template ainda não segue o leiaute nacional único "DANFSe v2.0" da NT 008/2026.** O renderer atual cobre os campos principais do leiaute antigo (identificação, prestador, tomador, serviço, valores, totais IBS/CBS, QR Code), mas o leiaute v2.0 exige blocos que ainda não renderizamos: destinatário e intermediário, tributação municipal (ISSQN) detalhada, tributação federal (IRRF/PIS/COFINS), IBS/CBS por alíquotas efetivas (`vIBSMun`/`vIBSUF`/`pCBS`...), textos de supressão com redação oficial, watermarks CANCELADA/SUBSTITUÍDA e canhoto. A adequação está no roadmap (`specs/standards-watch.md`).
- **Sem logo de município nem brasão RFB** — a lib não carrega ativos visuais. Consumidores que queiram podem parsear o XML e gerar PDF próprio com a identidade visual que precisam.
- **Fontes Helvetica built-in do PDF** — universal mas genéricas. Fontes embedadas customizadas ficam para melhoria futura.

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
