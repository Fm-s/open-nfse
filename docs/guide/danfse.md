# DANFSe — PDF da nota

O DANFSe (Documento Auxiliar da NFS-e) é gerado **localmente** pela lib com `pdfkit` + QR code, sem network. Funciona com NFS-e dos dois leiautes (`nt004` e `nt009`) — veja [o que o PDF local cobre](#layout-do-pdf-local).

::: warning NT 008/2026 — API oficial de geração suspensa desde 03/08/2026
A geração do DANFSe passou a ser responsabilidade dos sistemas emissores. Desde a v0.10.1 o default de `gerarDanfse` é `'local'`. As estratégias `'online'`/`'auto'` e o `consultarDanfse` seguem na API só por compatibilidade, estão deprecated e cada uso loga `danfse.online.deprecated`. Com o endpoint suspenso, `'online'` e `consultarDanfse` falham sempre; `'auto'` paga um round-trip perdido e só cai no renderer local se a falha for transiente (rede, timeout, 5xx) — se o ADN responder 4xx (ex.: 404), lança. A emissão manual pelo Portal Nacional não muda.
:::

## `cliente.gerarDanfse(nfse)` — default `local`

```typescript
const r = await cliente.emitir(params);
if (r.status === 'ok') {
  const pdf = await cliente.gerarDanfse(r.nfse.nfse);
  await fs.writeFile(`nfse-${r.nfse.chaveAcesso}.pdf`, pdf);
}
```

### Estratégias deprecated (`'auto'` / `'online'`)

O caminho antigo continua selecionável, mas não use em código novo:

```typescript
// Só ADN — lança se falhar (sem fallback). Endpoint suspenso desde 03/08/2026:
await cliente.gerarDanfse(nfse, { strategy: 'online' });

// Online-first com fallback local só em transientes (NetworkError/Timeout/5xx).
// Com o endpoint suspenso, toda chamada paga um round-trip perdido; se o ADN
// responder 4xx em vez de falhar de forma transiente, lança em vez de cair no local:
await cliente.gerarDanfse(nfse, { strategy: 'auto' });
```

No caminho online, erros permanentes sobem: `ForbiddenError` (CNPJ sem acesso à nota), `UnauthorizedError` (certificado expirado/inválido), `NotFoundError` (chave inexistente) e `InvalidChaveAcessoError` (formato errado) **não** caem para local — mascará-los com um PDF local degradado esconderia um problema real.

### Opções de layout

```typescript
await cliente.gerarDanfse(nfse, {
  strategy: 'local',
  urlConsultaPublica: 'https://minha.prefeitura.gov.br/consulta',  // override do QR + link
  ambiente: Ambiente.ProducaoRestrita,                              // watermark HOMOLOGAÇÃO + URL default de Produção Restrita
  observacoes: 'Pagamento via PIX. Data limite: 10/04/2026.',       // aparece em "Outras informações"
});
```

Sem `urlConsultaPublica`, o QR aponta para o portal de consulta do ambiente (`ambiente` default: `Ambiente.Producao`). No modo `online` (deprecated) essas opções são ignoradas — a Receita usa o template próprio dela.

## `cliente.consultarDanfse(chave)` — só online (deprecated, endpoint suspenso)

Baixava o PDF oficial do ADN a partir só da chave. Com o endpoint suspenso desde 03/08/2026, falha sempre; para notas que você só tem pela chave, faça `fetchByChave(chave)` e passe `resultado.nfse` ao `gerarDanfse`. O comportamento de erro, para quem ainda tem a chamada no código:

```typescript
try {
  const pdf = await cliente.consultarDanfse('21113002200574753000100000000000146726037032711025');
  await fs.writeFile('nfse.pdf', pdf);
} catch (err) {
  if (err instanceof InvalidChaveAcessoError) console.error('Chave com formato inválido');
  if (err instanceof NotFoundError) console.error('Chave não existe na Receita');
  if (err instanceof ForbiddenError) console.error('CNPJ do cert não autorizado a consultar');
  throw err;
}
```

Sem fallback — erros lançam.

::: tip Validação upfront
`consultarDanfse` valida a chave antes de tocar a rede e lança `InvalidChaveAcessoError` se ela estiver fora do formato — mesma checagem de `fetchByChave`, que aceita as duas formas dos XSDs oficiais para o CNPJ alfanumérico (`TSChaveNFSe` e a regra de formação de `TSIdNFSe`) e a chave do release 3 da NT 009 (código aleatório alfanumérico nas posições 46–49). Protege contra round-trips desperdiçados e input injection via URL.
:::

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
9. **Autorização** — chave formatada, cStat, dhProc, verAplic, nDFSe

Watermark **HOMOLOGAÇÃO** em vermelho translúcido quando `ambiente: Ambiente.ProducaoRestrita`.

### Os dois leiautes

O renderer recebe a união `NFSe` e usa os campos que existem nos dois leiautes; campos que o `nt009` tornou opcionais (nome do tomador, `xLocalidadeIncid`, `gIBS`/`gCBS` do `totCIBS`, a alíquota do ISSQN quando faltam `pAliqAplic` e o grupo `valores/trib` da DPS) saem como `—` quando ausentes. Os grupos novos do `nt009` — ajuste da BC (`vAjusteBC`, `vCalcAjusteBCISSQN`), imóvel/locação, bens móveis e a classificação `CST`/`cClassTrib` do IBS/CBS — **não** aparecem no PDF; nem as deduções/reduções e reembolsos do `nt004` (`vDedRed`, `gReeRepRes`). Isso faz parte da adequação pendente à NT 008 (abaixo).

## Trade-offs conhecidos

- **Template ainda não segue o leiaute nacional único "DANFSe v2.0" da NT 008/2026.** O renderer atual cobre os campos principais do leiaute antigo (identificação, prestador, tomador, serviço, valores, totais IBS/CBS, QR Code), mas o leiaute v2.0 exige blocos que ainda não renderizamos: destinatário e intermediário, tributação municipal (ISSQN) detalhada, tributação federal (IRRF/PIS/COFINS), IBS/CBS por alíquotas efetivas (`vIBSMun`/`vIBSUF`/`pCBS`...), textos de supressão com redação oficial, watermarks CANCELADA/SUBSTITUÍDA e canhoto. A adequação está no roadmap (`specs/standards-watch.md`).
- **Sem logo de município nem brasão RFB** — a lib não carrega ativos visuais. Consumidores que queiram podem parsear o XML e gerar PDF próprio com a identidade visual que precisam.
- **Fontes Helvetica built-in do PDF** — universal mas genéricas. Fontes embedadas customizadas ficam para melhoria futura.
- **CNPJ alfanumérico não recebe a máscara `00.000.000/0000-00`** — o formatador conta só os dígitos, então a máscara é pensada para CNPJ/CPF numéricos. Um CNPJ com letras costuma sair como veio, mas com exatamente 3 letras (11 dígitos restantes) sai com máscara de CPF e sem as letras. Confira o PDF se o prestador ou o tomador tiver CNPJ alfanumérico.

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
