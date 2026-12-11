# open-nfse

Cliente TypeScript/Node.js para o **Padrão Nacional de NFS-e** (nfse.gov.br) — a API unificada da Receita Federal, obrigatória em todo o Brasil a partir de 1º de janeiro de 2026 (LC 214/2025). Fala direto na API oficial, sem gateway intermediário.

Suporta os **dois leiautes** que convivem na virada da NT 009/2026: `nt004` (vigente em produção, nos endpoints da versão 1.01) e `nt009` (NT 009, em produção desde 08/12/2026 como versão 1.02, na Sefin Nacional `v2`). A escolha é explícita — `layout` é obrigatório. Veja [Leiautes](./guide/layouts.md).

[npm](https://www.npmjs.com/package/open-nfse) · [GitHub](https://github.com/fm-s/open-nfse) · [Changelog](https://github.com/fm-s/open-nfse/blob/main/CHANGELOG.md)

## Instalar

```bash
npm install open-nfse
```

Requer Node.js 22.19+ e certificado digital A1 (ICP-Brasil) do CNPJ emitente. Vindo da 0.11? Veja [Migração 0.11 → 0.12](./guide/migracao-0.12.md).

## Exemplo mínimo

Setup do cliente com `DpsCounter` (gera `nDPS` atomicamente) e `RetryStore` (persiste transientes). As versões in-memory cobrem testes; em produção, implemente as duas interfaces sobre a persistência que você já usa — há um [exemplo com schema SQL](./guide/integracao.md). O `layout` fixa o leiaute do cliente (`NfseClient<'nt004'>` aqui) e as emissões só aceitam os tipos dele:

```typescript
import { readFileSync } from 'node:fs';
import {
  NfseClient, Ambiente,
  createInMemoryDpsCounter, createInMemoryRetryStore,
} from 'open-nfse';

const cliente = new NfseClient({
  layout: 'nt004', // obrigatório: 'nt004' (produção atual) ou 'nt009' (NT 009)
  ambiente: Ambiente.ProducaoRestrita,
  certificado: { pfx: readFileSync('./cert.pfx'), password: process.env.CERT_PASSWORD! },
  dpsCounter: createInMemoryDpsCounter(),
  retryStore: createInMemoryRetryStore(),
});
```

Emissão com resultado discriminado:

```typescript
import {
  OpcaoSimplesNacional, RegimeApuracaoSimplesNacional, RegimeEspecialTributacao,
  ReceitaRejectionError, UnreadableAuthorizedNfseError,
} from 'open-nfse';

try {
  const r = await cliente.emitir({
    emitente: {
      cnpj: '00574753000100',
      codMunicipio: '2111300',
      regime: {
        opSimpNac: OpcaoSimplesNacional.MeEpp,
        regApTribSN: RegimeApuracaoSimplesNacional.FederalEMunicipalPeloSN,
        regEspTrib: RegimeEspecialTributacao.Nenhum,
      },
    },
    serie: '1',
    servico: { cTribNac: '010101', cNBS: '115021000', descricao: 'Consultoria' },
    valores: { vServ: 1500.0, aliqIss: 2.5, pTotTribSN: 6.0 },
    tomador: { documento: { CNPJ: '11222333000181' }, nome: 'Acme Ltda' },
  });

  if (r.status === 'ok') {
    console.log('chave autorizada:', r.nfse.chaveAcesso);
  } else {
    // r.status === 'retry_pending' — já persistido no retryStore pela lib
    console.warn('pendente:', r.pending.id);
  }
} catch (err) {
  if (err instanceof UnreadableAuthorizedNfseError) {
    // autorizada, mas a resposta não virou DTO: guarde a chave e NÃO reemita
    console.error('autorizada, resposta ilegível:', err.chaveAcesso);
  } else if (err instanceof ReceitaRejectionError) {
    console.error(`rejeitada [${err.codigo}]: ${err.descricao}`);
  } else {
    throw err;
  }
}
```

No `nt009` o cliente é criado com `layout: 'nt009'` e a emissão aceita também `ibsCbs` (grupo IBS/CBS, que exige `servico.cNBS` — E0322) e `ajusteBC`; exemplo em [Começando](./guide/getting-started.md#a-mesma-nota-no-nt009) e detalhes em [Leiautes](./guide/layouts.md). Para o ciclo completo (persistência, cron de replay, bulk com counter+retry), veja [Emitir NFS-e](./guide/emitir.md).

## O que a lib cobre

| Escopo                                   | Página                                                |
|------------------------------------------|-------------------------------------------------------|
| Dois leiautes (`nt004` / `nt009`)        | [Leiautes](./guide/layouts.md)                            |
| Consulta por chave e distribuição por NSU| [Consultar NFS-e](./guide/consultar.md)                   |
| Emissão segura com counter + retry store | [Emitir NFS-e](./guide/emitir.md)                         |
| Cancelamento (101101) e substituição     | [Substituir e cancelar](./guide/substituir-cancelar.md)   |
| Validações XSD + Anexo I + CPF/CNPJ + CEP| [Validações](./guide/validacoes.md)                       |
| Parâmetros municipais com cache          | [Parâmetros municipais](./guide/parametros.md)            |
| DANFSe em PDF (modelos da NT 008 v1.03)  | [DANFSe](./guide/danfse.md)                               |
| Dublê em memória para testes             | [Testing](./guide/testing.md)                             |

**Operação:** [Integração em serviços](./guide/integracao.md) (schema SQL), [Erros tipados](./guide/erros.md), [Ambientes e endpoints](./guide/ambientes.md).

**Referência:** [API cheat sheet](./api-cheatsheet.md) · [API completa (TypeDoc)](/api/).

## Status

**v0.12.1** — dois leiautes simultâneos, `nt004` e `nt009` (NT 009/2026 releases 1 a 3, versão 1.02 dos leiautes, bundle de Produção Restrita `20261208`). O `nt009` serializa `versao="1.02"` e, em Produção, emite na Sefin Nacional da versão 1.02 (veja [Leiautes](./guide/layouts.md)). O DANFSe é gerado no modelo nacional "DANFSe v2.0" da NT 008 v1.02; a partir da 0.12.2, nos modelos da NT 008 v1.03 — "DANFSe v2.1" e, para as notas 99.02 a 99.05, "DANFSe Especial v1.0". A 0.12.2 também corrige o mTLS no Bun e exige o Bun 1.4 ou superior. Os tipos `*Nt009` e os inputs `destinatario`/`ajusteBC`/`ibsCbs` ainda podem mudar a cada bundle novo da NT 009, sempre em versão MINOR. Ciclo fiscal inteiro coberto nos dois leiautes. Foco até 1.0 é estabilização; a API pública ainda pode receber ajustes, sempre anunciados no CHANGELOG. Não afiliado à Receita Federal.
