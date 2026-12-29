# open-nfse

Cliente TypeScript para emitir, consultar, cancelar e substituir NFS-e de Padrão Nacional direto na API oficial, sem gateway.

[![npm](https://img.shields.io/npm/v/open-nfse.svg)](https://www.npmjs.com/package/open-nfse)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-yellow.svg)](./LICENSE)

Documentação: [guia](https://fm-s.github.io/open-nfse/) · [referência rápida](https://fm-s.github.io/open-nfse/api-cheatsheet) · [API completa](https://fm-s.github.io/open-nfse/api/)

## Instalação

```bash
npm install open-nfse
```

| Requisito | |
|---|---|
| Node.js | 22.19 ou superior |
| Bun | 1.4 ou superior, a partir da versão 0.12.2. Em versões anteriores do Bun a biblioteca não carrega. |
| Certificado | A1 da ICP-Brasil (`.pfx` ou `.p12`) do CNPJ emitente |
| Cadastro | CNPJ habilitado no Emissor Nacional, em município que já emite pelo Padrão Nacional |

## Uso

```typescript
import { readFileSync } from 'node:fs';
import {
  Ambiente, NfseClient, ReceitaRejectionError, UnreadableAuthorizedNfseError,
  OpcaoSimplesNacional, RegimeApuracaoSimplesNacional, RegimeEspecialTributacao,
  createInMemoryDpsCounter, createInMemoryRetryStore,
} from 'open-nfse';

const cliente = new NfseClient({
  layout: 'nt004', // obrigatório: 'nt004' ou 'nt009'
  ambiente: Ambiente.ProducaoRestrita,
  certificado: { pfx: readFileSync('./cert.pfx'), password: process.env.CERT_PASSWORD! },
  dpsCounter: createInMemoryDpsCounter(), // numeração da DPS
  retryStore: createInMemoryRetryStore(), // emissões que ficaram pendentes
});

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

  if (r.status === 'ok') console.log('autorizada:', r.nfse.chaveAcesso);
  else console.warn('pendente:', r.pending.id);
} catch (err) {
  if (err instanceof ReceitaRejectionError) {
    console.error(`rejeitada [${err.codigo}]: ${err.descricao}`);
  } else if (err instanceof UnreadableAuthorizedNfseError) {
    console.error('autorizada, guarde a chave:', err.chaveAcesso);
  } else {
    throw err;
  }
}
```

A emissão termina de uma destas formas:

| Resultado | Significado | O que fazer |
|---|---|---|
| `status: 'ok'` | Nota autorizada | Guardar a nota, que vem em `r.nfse` |
| `status: 'retry_pending'` | Falha transitória de rede ou da Sefin. A DPS assinada ficou no `retryStore` | Chamar `cliente.replayPendingEvents()` periodicamente |
| `ReceitaRejectionError` | A Receita rejeitou a DPS | Corrigir os dados e emitir de novo |
| `UnreadableAuthorizedNfseError` | Nota autorizada, mas a resposta não pôde ser lida | Guardar a chave e não emitir de novo |

Em produção, implemente `dpsCounter` e `retryStore` sobre o seu banco de dados; as versões em memória servem para começar. O passo a passo está em [Emitir NFS-e](https://fm-s.github.io/open-nfse/guide/emitir), e há exemplos prontos para rodar em [`examples/`](./examples/).

## Recursos

| Recurso | Guia |
|---|---|
| Emissão, com controle da numeração da DPS e reenvio das pendências | [Emitir](https://fm-s.github.io/open-nfse/guide/emitir) |
| Consulta pela chave de acesso e distribuição de documentos por NSU | [Consultar](https://fm-s.github.io/open-nfse/guide/consultar) |
| Cancelamento e substituição | [Substituir e cancelar](https://fm-s.github.io/open-nfse/guide/substituir-cancelar) |
| DANFSe em PDF, gerado na própria aplicação nos modelos da NT 008 | [DANFSe](https://fm-s.github.io/open-nfse/guide/danfse) |
| Validação antes do envio: XSD, CPF/CNPJ, CEP e regras de rejeição do Anexo I | [Validações](https://fm-s.github.io/open-nfse/guide/validacoes) |
| Parâmetros municipais (alíquotas, benefícios, regimes especiais, retenções), com cache | [Parâmetros](https://fm-s.github.io/open-nfse/guide/parametros) |
| Erros tipados, uma classe para cada tipo de falha | [Erros](https://fm-s.github.io/open-nfse/guide/erros) |
| Cliente em memória para testes, sem rede e sem certificado | [Testes](https://fm-s.github.io/open-nfse/guide/testing) |

## Leiautes e ambientes

O Padrão Nacional tem dois leiautes em produção, cada um com a sua Sefin. A opção `layout` é obrigatória e não tem valor padrão.

| `layout` | Versão | Nota Técnica | Sefin Nacional em Produção |
|---|---|---|---|
| `'nt004'` | 1.01 | NT 004 e NT 007 | `sefin.nfse.gov.br/SefinNacional` |
| `'nt009'` | 1.02 | NT 009, releases 1 a 3 | `sefin.nfse.gov.br/v2` |

- O `nt004` segue aceito em Produção durante a transição. A data de desligamento ainda não foi divulgada.
- A Produção Restrita, o ambiente de testes, só aceita a versão 1.02. Teste lá com `layout: 'nt009'`.
- As consultas leem notas dos dois leiautes, qualquer que seja o `layout` do cliente.

Como escolher e como migrar de um para o outro: [Leiautes](https://fm-s.github.io/open-nfse/guide/layouts). Endereços de cada serviço: [Ambientes](https://fm-s.github.io/open-nfse/guide/ambientes).

## Versões

A versão estável é a 0.12.2. A 0.12.3 está em teste como `0.12.3-rc.1`: `npm install open-nfse@next`. As versões 0.11.x e anteriores estão descontinuadas no npm.

- O que mudou em cada versão: [CHANGELOG](./CHANGELOG.md).
- Como atualizar: [guia de migração](https://fm-s.github.io/open-nfse/guide/migracao-0.12).
- Antes da 1.0 a API ainda pode mudar. Toda mudança incompatível é anunciada no CHANGELOG.

A biblioteca acompanha os XSDs e as Notas Técnicas publicados no Portal da NFS-e. O registro das verificações e do que está por vir fica em [`specs/standards-watch.md`](./specs/standards-watch.md).

## Fora do escopo

- Banco de dados, fila e agendador. A biblioteca define as interfaces (`DpsCounter`, `RetryStore`, `ParametrosCache`) e a aplicação fornece o armazenamento.
- Registro de eventos além do cancelamento. Os demais tipos, como manifestação e eventos de ofício, são lidos quando chegam pela distribuição por NSU, mas não são enviados.
- Emissão por decisão administrativa ou judicial, que é o serviço do Emissor Público Web, e o Cadastro Nacional de Contribuintes (CNC).
- NFS-e Digi (NT 011), o modelo para plataformas e serviços digitais, que envia grandes volumes de operações em lotes Protocol Buffers. O leiaute ainda é preliminar.
- NF-e (nota de produto) e integrações com ERPs.

Ainda não implementado: consulta de um evento específico na Sefin e lista de eventos de uma nota no ADN.

## Contribuindo

Erros e sugestões: [issues](https://github.com/fm-s/open-nfse/issues). Antes de abrir um pull request, rode `npm run lint && npm run typecheck && npm test`. A organização interna da biblioteca está descrita em [Introdução](https://fm-s.github.io/open-nfse/guide/introducao) e [Princípios de design](https://fm-s.github.io/open-nfse/guide/principios).

## Licença

[MIT](./LICENSE). Biblioteca não oficial, sem vínculo com a Receita Federal. A conformidade fiscal das notas emitidas é responsabilidade de quem a utiliza.
