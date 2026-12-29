# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.12.3-rc.1] — 2026-12-29

Candidata a versão, publicada na dist-tag `next`: `npm install open-nfse@next`. O `latest` continua na 0.12.2. Os testes usam respostas simuladas; a emissão e o cancelamento ainda não foram exercitados contra a Sefin real nesta versão.

Versão de correções. Nenhuma assinatura muda; entram dois erros novos e um status novo no `ReplayItem`. Mudam o DANFSe (um total do ISSQN e a linha de PIS/COFINS), o replay, que deixa de perder operações em vários casos de borda, e o `emitir`, que recusa antes do envio notas que a Sefin sempre rejeita — veja a [migração](https://fm-s.github.io/open-nfse/guide/migracao-0.12#de-0-12-2).

### Added

- **`UnreadableRegisteredEventoError`** — o cancelamento foi **registrado**, mas a lib não conseguiu ler a resposta. Carrega `chaveAcesso` e `xmlEvento`. Antes saía o erro cru do parser (ou `failed_permanent` no replay), como se o cancelamento tivesse falhado. Nunca é transiente. No replay vira o status novo **`success_unreadable`**: um `switch` exaustivo sobre `ReplayItem.status` precisa do caso novo para compilar.
- **`RetryStoreSaveError`** — falha transiente cujo pendente o `RetryStore` não conseguiu gravar. Carrega `pending` (com o XML assinado e, na emissão, `idDps`/`nDPS`), `originalError` e, em `cause`, o erro do store. Antes subia só o erro do banco, sem indicar qual DPS tinha sido enviada. `MissingRetryStoreError` também passa a trazer `pending` e `cause`.
- **`ReplayItem.storeError?`** — falha do `RetryStore` ao gravar ou remover a entrada durante o replay (log `nfse.replay.store_error`).

### Fixed

- **Replay e cancelamento — operações que se perdiam ou saíam como falha:**
  - Resposta vazia do `POST` de evento virava `TypeError`: o `cancelar` não gravava a pendência e o replay a apagava. Agora é `NetworkError`, transiente, como na emissão.
  - Evento recusado com 401 ou 403 no replay (certificado ou credenciamento) apagava a entrada. Agora fica em `still_pending`, com `warn` `nfse.replay.evento_nao_autorizado`.
  - Uma falha do `RetryStore` no meio da varredura rejeitava o `replayPendingEvents` inteiro e descartava as notas já autorizadas nela; e um `delete` que falhava logo após o sucesso transformava o item em `failed_permanent`. Agora cada item sai com o status real e o erro do store em `storeError`.
  - Em Produção, uma emissão de outro layout era apagada quando a Sefin do cliente tinha uma nota alheia com o mesmo `infDPS.Id`. Agora fica em `still_pending`, como no 404. Fora da Sefin dela, a entrada também não é mais regravada: o `notBefore` novo adiava o cliente do layout certo.
  - Cancelamentos `nt009` gravados pelas RCs da 0.12.0 (`versao="1.01"`) voltam a ser reenviados; nenhum cliente os drenaria.
  - `GET /nfse/{chave}` vazio ou incompleto na reconciliação: vazio mantém a entrada; incompleto preserva a chave obtida no `GET /dps`.
- **Certificado A1 com a cadeia no `.pfx`** — a lib usava o primeiro certificado do arquivo, que pode ser o da AC. Agora usa o que corresponde à chave privada (entre vários da mesma chave, o de validade mais longa) e lança `InvalidCertificateError` se não houver. Arquivo acima do limite de iterações do `node-forge` deixa de ser reportado como senha incorreta.
- **Um `logger` que lança não derruba mais a operação**, e uma `RetryPolicy` que devolve algo diferente de uma `Date` válida cai em `undefined` com `warn`, em vez de ir para o store.
- **`dCompet` omitido segue o `dhEmi`** informado. O default era o dia corrente, e uma emissão com `dhEmi` retroativo era rejeitada (E0015).
- Data inválida na DPS ou no evento lança `RuleViolationError` (`TSData`/`TSDateTimeUTC`) em vez de `RangeError`; MEI com `cTribMun: ''` no `nt009` não cai mais na E0313; um `DpsCounter` que devolve número, comum em SQL, é aceito.
- **`NfseClientFake`** — numera o `nDPS` em sequência (saía 1, 3, 5) e recusa valor negativo ou data inválida, como o cliente real.
- **Tipos** — o pacote compila com `skipLibCheck: false` sem `@types/pdfkit` instalado.

- **DANFSe — "Total de Ajustes (Deduções/Reduções)" do bloco do ISSQN pela NT 008 v1.03.01** (datada de 15/12/2026, publicada no Portal em 17/12/2026; [PDF](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/nt-008-se-cgnfse-danfse-20261215-v-1-03-01.pdf)). A nova versão só corrige a fórmula desse campo: `vAjusteBCISSQN + vCalcAjusteBCISSQN`, **sem** o ajuste do IBS/CBS. A API não muda; o valor impresso muda em parte das notas `nt009`: o `vCalcAjusteBCIBSCBS` sai da soma, e o ajuste informado na DPS (`vAjusteBCISSQN`) e o calculado pela Sefin (`vCalcAjusteBCISSQN`, do percentual ou dos documentos) passam a ser somados — antes a lib imprimia o calculado e só usava o informado na falta dele, embora o Anexo I (regra E1295) some os dois no `vBC`. As notas `nt004` imprimem o mesmo valor de antes. O DANFSe continua sendo "DANFSe v2.1"; o resto da NT 008 v1.03.01 é igual à v1.03.
- **DANFSe — a linha de PIS/COFINS sai até a competência de fevereiro de 2027**, nos dois modelos. A nota 7 da NT 008 v1.03.01 a limita ao fim de 2026, mas o STF manteve o PIS e a COFINS em vigor até 28/02/2027 (ADI 8053, decisão de 21/12/2026). A lib segue o que está em vigor e se afasta do texto da NT; sem a correção, as notas de janeiro e fevereiro sairiam sem a linha. A partir de março de 2027 ela deixa de ser impressa.
- **`replayPendingEvents` não reenvia mais um pedido de evento de outro layout.** Um cancelamento pendente gravado por um cliente `nt004` (`versao="1.01"`) e drenado por um cliente `nt009` (ou o inverso) era reenviado à Sefin do cliente, recusado por schema (E1235) e **apagado do `RetryStore` como `failed_permanent`**, com o cancelamento ainda por fazer. Agora a entrada fica: o item volta como `still_pending`, com `LayoutMismatchError` (`expected` = layout do cliente, `received` = o do pedido) e `warn` `nfse.replay.evento_outro_layout`, até ser drenada por um cliente do layout dela — como já acontecia com as emissões de outro layout. O layout do pedido vem da `versao` do XML. O pedido não é reassinado em outra versão: não se sabe se a Sefin 1.02 aceita eventos de notas emitidas na 1.01. A entrada não é regravada (`attempts` e `notBefore` ficam como estavam), para não adiar o reenvio pelo cliente certo quando os dois layouts compartilham o store.
- A mensagem do `LayoutMismatchError` sem `field` passa a dizer "Documento do layout…" no lugar de "DPS do layout…", porque também vale para pedidos de evento.
- **`emitir` recusa com `RuleViolationError` as notas que a Sefin sempre rejeitava** por faltar um grupo que o input de alto nível não tem. O erro sai antes de consumir o `nDPS` e de tocar a rede (também no `dryRun` e no `NfseClientFake`):
  - `tribISSQN: '3'`, exportação (`E0330`, grupo `comExt`); `tribISSQN: '2'`, imunidade (`E0592`, `tpImunidade`); `tpRetISSQN: '3'`, retenção pelo intermediário (`E0264`, `interm`);
  - serviços de obra (`E0370`), do item 12 — e do subitem 17.10 no `nt009` — (`E0390`, `atvEvento`) e, no `nt009`, condomínios 99.05 (`E0975`).

  O `buildDps` continua aceitando todas: acrescente o grupo à DPS devolvida e envie com `emitirDpsPronta` ([exemplo](https://fm-s.github.io/open-nfse/guide/migracao-0.12#de-0-12-2)). Na exportação, a E0590 costuma exigir também o `cPaisResult`.

### Security

- **`node-forge` passa a exigir `^1.5.0`** (era `^1.4.4`), que corrige avisos de segurança de gravidade alta ([GHSA-4f2g-8g52-xpr2](https://github.com/advisories/GHSA-4f2g-8g52-xpr2) e outros). A lib só usa o `node-forge` para abrir o `.pfx` do próprio usuário, e não a validação de cadeia, a emissão de certificados nem o HTTP que os avisos cobrem. As assinaturas não mudam.

## [0.12.2] — 2026-12-11

O DANFSe local passa a seguir a **NT 008 v1.03** (datada de 02/12/2026, publicada no Portal da NFS-e em 11/12/2026; [PDF](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/nt-008-se-cgnfse-danfse-v1-03.pdf)): o modelo padrão vira o **"DANFSe v2.1"** (Anexo I) e as notas dos novos fatos geradores (`cTribNac` 99.02 a 99.05) passam a sair no **"DANFSe Especial v1.0"** (Anexo II). A NT não traz prazo de adequação.

**A API não muda**: `gerarDanfse(nfse, options?)`, `GerarDanfseOptions` (`situacao`, `canhoto`, `nomeMunicipio`, `fontes`) e `InvalidDanfseFontError` são os mesmos da 0.12.1. **O conteúdo do PDF muda** — quem compara o DANFSe gerado com um arquivo de referência vai ver as diferenças listadas abaixo. No Node.js, emissão, eventos e leitura não mudam.

Fora do DANFSe, a versão corrige o **mTLS no Bun** — contribuição de [@Geraldojrcg](https://github.com/Geraldojrcg) ([#6](https://github.com/Fm-s/open-nfse/pull/6)). Exige o **Bun 1.4 ou superior** (veja [Problemas conhecidos](./README.md#problemas-conhecidos) no README).

### Added

- **"DANFSe Especial v1.0"** (NT 008 v1.03, seção 3 e Anexo II) para as notas com `cTribNac` 99.02 a 99.05. O modelo é escolhido pela própria nota — não há opção; o 99.01 segue no modelo padrão. Em relação ao padrão:
  - cabeçalho com o título "DANFSe Especial v1.0" e a expressão "Operação Não Sujeita ao ISSQN";
  - sem o bloco "Tributação Municipal (ISSQN)" e sem o campo "Indicador Municipal (Inscrição)" em nenhum participante;
  - blocos "Fornecedor" e "Adquirente", e "Operação / Fornecimento" no lugar de "Serviço Prestado";
  - blocos "Imóveis Objeto da Operação" (`IBSCBS/imovel`), "Bens Móveis Objeto da Operação" (`IBSCBS/bensMoveis`) e "Operações de Condomínios" (`IBSCBS/condominios`), impressos quando a DPS traz o grupo. As listas saem com um registro por linha, até 5 (unidades do imóvel, cobranças, descontos) ou 10 (bens móveis); havendo mais, a linha seguinte traz `(...)` (notas 5 e 6 do item 3.4.1);
  - Tributação Federal, IBS/CBS, Simples Nacional, canhoto e marcas d'água como no padrão.

  Uma nota `nt004` com esses códigos sai no mesmo modelo, com o que o XSD dela consegue preencher (sem os blocos de bens móveis e de condomínios).

### Changed

- **`gerarDanfse` gera o "DANFSe v2.1"** (NT 008 v1.03, seção 2 e Anexo I) no lugar do "DANFSe v2.0", para notas `nt004` e `nt009`. O que muda no PDF:
  - Cabeçalho: título "DANFSe v2.1".
  - Prestador: campo novo "Reg. Apur. Tributária pelo SN para IBS/CBS".
  - Serviço prestado: linha nova "Código da Atividade do Simples Nacional", suprimida quando não há dado (nota 6).
  - Bloco novo "Simples Nacional", entre "Tributação IBS / CBS" e "Valor Total da NFS-e"; não é impresso quando o prestador é não optante (`opSimpNac = 1`, item 2.3.3).
  - Tributação municipal: "Total de Ajustes (Deduções/Reduções)" (era "Total Deduções/Reduções"); no `nt009`, o valor soma o ajuste da base do ISSQN e o `vCalcAjusteBCIBSCBS`.
  - IBS/CBS: "Ajustes da Base de Cálculo" e "Base de Cálculo Após Ajustes" (eram "Exclusões e Reduções da Base de Cálculo" e "Base de Cálculo Após Exclusões e Reduções"). No `nt009`, os ajustes são `vDescIncond + vCalcAjusteBCIBSCBS + vISSQN + vPis + vCofins + vAjusteBCIBSCBSComExt`; o `vCalcAjusteBCLocImoveis` só entra na soma do DANFSe Especial (que não tem o `vISSQN`). Nos dois layouts o valor sai **sem sinal**, mesmo quando a soma é negativa.
  - Valor total: quando a DPS não tem o grupo `IBSCBS`, "Valor Líquido da NFS-e + IBS/CBS" repete o `vLiq` (antes, um traço).
  - Informações complementares: ordem e rótulos da v1.03 — `Inf. Obra - Cód. Obra` / `Inf. Obra - CIB` / `Inf. Obra - CEP` / `Inf. Obra - CEP Ext.` (no lugar de `Cod. Obra`) e, novos, `Inf. Imóvel - CIB` / `Inf. Imóvel - CEP`. As partes saem por completo e só o `Inf. Cont.` (`xInfComp`) é abreviado para caber (item 2.1.13); antes, o texto inteiro era cortado pelo fim.
  - "Totais Aproximados dos Tributos" de quem informa a alíquota única do Simples Nacional: `Alíquota no Simples Nacional: x,xx %` (era `Simples Nacional: x,xx %`).

  O [guia](https://fm-s.github.io/open-nfse/guide/danfse#conformidade-com-a-nt-008) lista o que segue a NT ao pé da letra e o que é interpretação da lib.
- **Continua sendo sempre uma página** (item 2.2), agora com mais conteúdo. Quando não cabe, a lib reduz nesta ordem: o `Inf. Cont.` perde linhas; depois a descrição do serviço (ou da operação); depois as linhas de Endereço/E-mail dos blocos de intermediário, destinatário, tomador e prestador, que a nota 1 da NT permite suprimir; por fim as listas do DANFSe Especial, sempre terminadas em `(...)`.
- `specs/ruleset/nt009/` regenerado do Anexo I `v1-02-20261210` (publicado em 10/12/2026), que só corrige textos de descrição do `20261208` ("destdor" no lugar de "tomador"); as regras são as mesmas. Não vai no pacote npm.

### Fixed

- **mTLS no Bun (1.4 ou superior)** — contribuição de [@Geraldojrcg](https://github.com/Geraldojrcg) ([#6](https://github.com/Fm-s/open-nfse/pull/6)).

### Pendente (release 4 da NT 009)

Os campos do Simples Nacional que o "DANFSe v2.1" imprime — `regApIBSCBSSN`, `cAtvSN`, `vReceitaBrutaSN` e o grupo `gTribSN` — não estão em nenhum XSD publicado: são do release 4 da NT 009, previsto para 24/12/2026. Até a lib adotar esse bundle, nos dois modelos:

- "Reg. Apur. Tributária pelo SN para IBS/CBS" sai com um traço;
- a linha "Código da Atividade do Simples Nacional" não é impressa;
- o bloco "Simples Nacional" de um optante traz só "Receita Bruta no Simples Nacional: -" (a linha de alíquotas e valores do IBS e da CBS fica suprimida).

## [0.12.1] — 2026-12-10

O `nt009` passa a emitir em **Produção**: a Sefin Nacional da versão 1.02 foi publicada em 08/12/2026 e está na lib. O DANFSe local passa a seguir o modelo nacional único **"DANFSe v2.0"** da NT 008 v1.02, e o caminho online — dependente da API oficial suspensa em 03/08/2026 — sai. A consulta de DF-e ganha a consulta por CPF e o tipo de consulta do manual do ADN v1.1. O requisito de Node.js declarado pelo pacote é corrigido.

**Atenção: apesar do número de patch, esta versão tem mudanças incompatíveis no DANFSe** (seções "Changed (breaking)" e "Removed (breaking)"). Emissão, eventos e leitura não mudam de API.

### Added

- **`nt009` em Produção — Sefin Nacional da versão 1.02.** As URLs do "Ambiente 2 · v1.02" saíram no Portal em 08/12/2026 ([notícia do CGNFS-e](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-em-producao)). Um cliente `nt009` em `Ambiente.Producao` passa a emitir, registrar eventos e consultar em **`https://sefin.nfse.gov.br/v2`** — base lida do Swagger de Produção em 09/12/2026, com as mesmas rotas e o mesmo contrato da Sefin 1.01 (`specs/sefin-nacional-v2.openapi.json`). Na 0.12.0 esse cliente caía na Sefin 1.01, que rejeita a DPS `versao="1.02"`. O `nt004` segue em `…/SefinNacional`, e a Produção Restrita não muda (um ambiente só). Fecha a pendência da 0.12.0 ([#4](https://github.com/Fm-s/open-nfse/issues/4)).
- **Guard E0010 — faixa da série** (`buildDps`/`emitir`, nos dois layouts): a série da DPS precisa estar entre 1 e 49999, a faixa da emissão com aplicativo próprio no Anexo I; 50000 a 89999 são dos emissores móvel e web, e a série 0 não existe. Fora da faixa, `RuleViolationError` (`rule: 'E0010'`) antes de consumir o `nDPS`, assinar ou enviar. Antes, a rejeição só vinha da Sefin, com o `nDPS` já gasto. Uma DPS pronta (`emitirDpsPronta`) não passa por esse guard.
- **`fetchByNsu` — consulta por CPF e tipo de consulta** (manual do ADN para contribuintes v1.1, de 03/11/2026): `cpfConsulta` em `FetchByNsuParams`/`FetchByNsuOptions`, para consultar outra inscrição mediante procuração eletrônica; informado junto de `cnpjConsulta`, a lib lança `RuleViolationError` (`rule: 'E2244'`) antes de tocar a rede. `NsuQueryResult.tipoConsulta?` (novo enum `TipoConsultaDistribuicao`: `InscricaoCertificado`, `CnpjBase`, `Procuracao`) diz como o ADN autorizou a consulta.
- **`GerarDanfseOptions.situacao`** (`'cancelada' | 'substituida'`): marca d'água "CANCELADA" / "SUBSTITUÍDA" da NT 008 (item 2.5). O XML da NFS-e não carrega essa situação — ela vem da aplicação; a lib não a deduz de `cStat` nem de `subst/chSubstda`.
- **`GerarDanfseOptions.canhoto`**: imprime o bloco opcional de canhoto (padrão: não).
- **`GerarDanfseOptions.nomeMunicipio`**: função `(codigoIbge) => nome` para o campo "Município / Sigla UF" dos endereços informados na DPS (tomador, destinatário, intermediário e, quando não é o emitente, o prestador), que no XML só trazem o código IBGE. A sigla da UF sai do próprio código; sem a função, o campo é impresso como `- / UF`. O guia mostra como baixar a tabela do IBGE e carregá-la.
- **`GerarDanfseOptions.fontes`**: arquivos TrueType/OpenType (`titulo`, `tituloNegrito`, `conteudo`) no lugar da Helvetica embutida, para quem tem as fontes da NT (Arial e Microsoft Sans Serif) licenciadas. Arquivo inválido lança o novo **`InvalidDanfseFontError`** (com `face`).

### Changed (breaking)

- **`gerarDanfse` gera o modelo "DANFSe v2.0" da NT 008 v1.02**, no lugar do layout próprio da lib: uma página A4 com cabeçalho (logomarca da NFS-e), identificação e QR Code, prestador, tomador, destinatário, intermediário, serviço, tributação municipal, federal e IBS/CBS, valor total e informações complementares, com os textos de supressão das notas 2 a 4, a linha de "Totais Aproximados dos Tributos" e as regras de truncamento da NT. Vale para notas `nt004` e `nt009` (os campos renomeados da versão 1.02 caem nos mesmos quadros). O [guia](https://fm-s.github.io/open-nfse/guide/danfse#conformidade-com-a-nt-008) lista o que segue a NT ao pé da letra, o que é interpretação da lib e o que difere (fontes, nome do município sem lookup, QR Code de homologação).
- `NfseClient.gerarDanfse` não carrega mais o certificado nem abre o dispatcher mTLS: é offline puro. Após `close()` segue lançando `ClientClosedError`.

### Changed

- **Só a Sefin muda com o layout.** O "ADN v2" publicado junto com a Sefin 1.02 (`adn.nfse.gov.br/v2`) é a API de **recepção** usada pelos municípios (`POST /DFe`), não a de distribuição: a API do ADN para contribuintes não tem endereço por versão (`adn.nfse.gov.br/v2/contribuintes` responde 404), e o `fetchByNsu` segue em `adn.nfse.gov.br/contribuintes` nos dois layouts. A 0.12.0 previa um ADN próprio do `nt009`; isso não existe.
- O aviso `nfse.endpoints.pendentes` deixa de existir: não há mais URL pendente. `NfseClientConfig.endpoints` continua disponível para sobrescrever uma URL (proxy, endereço publicado antes de um release).
- `specs/`: Swaggers oficiais de Produção de 09/12/2026 — `sefin-nacional-v2.openapi.json`, `adn-recepcao-v2.openapi.json` e `adn-contribuinte.openapi.json` atualizado (`cpfConsulta`, `TipoConsulta`, `GET /DFe/PrimeiroNSU/{data}`).

### Removed (breaking)

- **Opções `observacoes`, `urlConsultaPublica` e `ambiente` de `GerarDanfseOptions`.** A NT 008 não admite conteúdo fora do XML da nota e fixa o endereço do QR Code; a marcação de homologação ("NFS-e SEM VALIDADE JURÍDICA") vem só do `infDPS/tpAmb` da própria nota.
- **Caminho online do DANFSe.** A NT 008/2026 suspendeu a API oficial de geração em 03/08/2026; o caminho estava deprecated desde a v0.10.1 e falhava sempre. Saíram:
  - `NfseClient.consultarDanfse(chave)`, `NfseClientFake.consultarDanfse(chave)` e a função `consultarDanfse(httpClient, chave)` exportada pelo pacote. Para uma nota que você só tem pela chave: `fetchByChave(chave)` e depois `gerarDanfse(resultado.nfse)`.
  - A opção `strategy` (`'auto' | 'online' | 'local'`) de `gerarDanfse`, no cliente e no fake — só existe o renderer local. Em TypeScript, passar `strategy` deixa de compilar; em JavaScript o campo é ignorado.
  - `AmbienteEndpoints.danfse` (e as URLs correspondentes em `AMBIENTE_ENDPOINTS`); `endpoints: { danfse }` no `NfseClientConfig` deixa de compilar e é ignorado em runtime.
  - Os logs `danfse.online.deprecated` e `danfse.online.fallback`.

### Fixed

- **`fetchDpsStatus` / `existsDpsStatus` e a reconciliação do replay voltam a funcionar** ([#4](https://github.com/Fm-s/open-nfse/issues/4), relato de @yago-fenix). A Sefin Nacional atual (SefinNacional_1.8.0, release 3 da NT 009) só aceita em `GET`/`HEAD /dps/{id}` os **42 caracteres** do Id, sem o prefixo `DPS`: com o `infDPS.Id` completo responde `400 E2400 "O ID da DPS deve conter 42 números"`. A lib mandava o Id completo — a consulta falhava com `HttpStatusError` 400 e o replay nunca conseguia reconciliar uma emissão. Agora a consulta vai pela forma de 42 caracteres; um 400/404 dela é confirmado pela forma completa antes de valer (uma Sefin que ainda só aceite o prefixo não gera um "não encontrada" falso). A API não muda: `idDps` continua sendo o `infDPS.Id` de 45 caracteres, e é ele que volta em `DpsStatusResult.idDps`. Conferido em Produção Restrita em 09/12/2026.
- **`engines.node` passa a declarar `>=22.19.0`.** O pacote declarava `>=20`, mas o `undici` 8 (dependência desde a `0.11.1`) exige Node.js 22.19 ou mais novo. Em Node 20, o `npm install` passa a avisar (ou a falhar, com `engine-strict`) em vez de a lib quebrar em runtime.
- README, documentação e exemplos: o requisito é **Node.js 22.19+** (diziam 20+).
- README e documentação: `DpsCounter` e `RetryStore` são interfaces para a persistência que o consumidor já usa — os textos diziam "produção usa Postgres", que é só o banco dos exemplos.
- **QR Code do DANFSe** codifica o endereço da Consulta Pública fixado pela NT 008 (item 2.4.3): `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=<chave>` (em homologação, `www.producaorestrita.nfse.gov.br`). O endereço antigo (`adn.nfse.gov.br/contribuintes/consulta?chave=`) é um host mTLS, que o tomador não consegue abrir.
- **CNPJ alfanumérico** (IN RFB nº 2.229/2024) sai no DANFSe com a máscara `00.000.000/0000-00` e com as letras. Antes o formatador contava só os dígitos: um CNPJ com 3 letras saía com máscara de CPF, sem as letras.
- **Datas e horas do DANFSe** saem como `DD/MM/AAAA hh:mm:ss` no horário de Brasília (formato da NT 008). Antes a data do processamento saía em UTC, três horas à frente do `dhProc` do XML — uma nota processada à noite aparecia com a data do dia seguinte.

### Produção Restrita — o que mudou por lá

- **A Produção Restrita só aceita a versão 1.02 desde o release 3 (07/12/2026).** É um ambiente só, nos hosts de sempre, e uma DPS `nt004` (`versao="1.01"`) é rejeitada com `E1235` (`TVerNFSe`). Para testar em Produção Restrita, use `layout: 'nt009'`; o `nt004` só emite em Produção. Os exemplos (`examples/emit-nfse`) passam a usar `nt009` por padrão.
- Ciclo conferido em Produção Restrita com esta versão, layout `nt009`, em 09/12/2026: `emitir` (NFS-e `versao="1.02"`, chave do release 3), `fetchByChave`, `fetchDpsStatus`/`existsDpsStatus`, `gerarDanfse`, `cancelar` e `fetchByNsu` (com `tipoConsulta`).
- Série da DPS: a emissão por API usa as séries 1 a 49999; as faixas acima são dos emissores oficiais e a Sefin rejeita com `E0010` — a lib passa a conferir (veja "Added").

### Não verificado

- A Produção não foi exercitada: a URL `sefin.nfse.gov.br/v2` vem do Swagger oficial, e o formato do Id em `/dps/{id}` foi conferido só em Produção Restrita (a consulta em duas formas cobre os dois comportamentos).
- Em Produção, cada Sefin recebe as DPS da sua versão. Não há informação oficial sobre a Sefin 1.02 devolver, em `GET /nfse/{chave}` ou `GET /dps/{id}`, notas emitidas na Sefin 1.01, nem o contrário — consulte uma nota com um cliente do layout em que ela foi emitida. O replay já não trata o 404 de outra Sefin como prova de que a nota não existe (`nfse.replay.reconcile_outro_layout`, desde a 0.12.0).
- `GET /DFe/PrimeiroNSU/{data}` (primeiro NSU do contribuinte numa data), presente no Swagger do ADN, não está embrulhado pela lib.

## [0.12.0] — 2026-12-08

Versão final da 0.12, com os dois layouts (`nt004` e `nt009`); passa a ser a `latest` no lugar da 0.11.x. As mudanças em relação à 0.11 (inclusive os **breaking changes**, como o `layout` obrigatório) estão nas entradas `0.12.0-rc.1` e `0.12.0-rc.2` abaixo e no [guia de migração](https://fm-s.github.io/open-nfse/guide/migracao-0.12); esta entrada lista o que mudou desde a `rc.2`.

O layout `nt009` passa a seguir a **versão 1.02 dos leiautes** (NT 009 releases 1, 2 e 3): bundle `esquemas-xsd-producao-restrita-20261208` e Anexos I e II `v1-02-20261208`, publicados no Portal da NFS-e em 08/12/2026. A NT 009 entra em produção em **08/12/2026** (adiada de 07/12) em **endpoints novos** de emissão da Sefin Nacional e de compartilhamento do ADN; os endpoints atuais (1.01) continuam funcionando durante a transição, com os schemas da NT 004 ([notícia do CGNFS-e de 04/12/2026, atualizada em 07/12](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-da-nota-tecnica-009-entram-em-producao-em-07-de-dezembro)). As **URLs dos endpoints 1.02 de Produção ainda não foram publicadas**: veja **Pendente**. O `nt004` não muda de comportamento.

### Changed (breaking — só em relação à `0.12.0-rc.2`)

- **O `nt009` serializa `versao="1.02"`** na DPS e no pedido de registro de evento (`TVerNFSe` do bundle `20261208` só aceita `1.02`); o `nt004` segue em `1.01`. Uma DPS `nt009` gerada pela `rc.2` é rejeitada pelo XSD deste bundle. Pendências `nt009` gravadas no `RetryStore` pela `rc.2` levam o XML assinado com `versao="1.01"`: drene o store antes de atualizar.
- **Builders de evento exigem o `layout`**: `buildCancelamentoXml(params, { layout })`, `buildSubstituicaoXml(params, { layout })` e `buildEventoPedidoId({ layout, chaveAcesso, tipoEvento })` — o layout define o atributo `versao` do pedido e o pattern da chave no `Id`. Na função livre `cancelar(httpClient, certificate, retryPolicy, params, layout)` o `layout` também passou a ser obrigatório. Valor ausente ou desconhecido lança `InvalidLayoutError`. `NfseClient.cancelar`/`substituir` e o `NfseClientFake` não mudam (usam o layout do cliente).
- **`InfoValoresNt009.trib` é opcional** (`minOccurs="0"` no XSD da 1.02). `buildDps` continua preenchendo o grupo; quem lê `infDPS.valores.trib` de um documento `nt009` precisa tratar a ausência. O `NfseClientFake` e o DANFSe local já tratam.
- **Guard E0903** (`buildDps`/`emitir`, `nt009`): `ibsCbs.tpOper` só é exigido com `tpEnteGov` informado. No Anexo I `20261208` a lista de subitens (25.05, 15.09, 17.12, 10.05) saiu da E0903, e a E0904 passou a admitir `tpOper` fora da compra governamental só em 17.12 e 10.05; o guard antigo exigia o campo em casos que a Sefin agora rejeita.
- `gDesconto` do grupo de condomínio (`RtcDescontoCondominioNt009`) é serializado na ordem `tpDesconto`, `xTpDesconto`, `vDesconto` (NT 009 item 2.19). O DTO não muda.
- `schemas/1.01-nt009/` virou `schemas/1.02-nt009/` (arquivos `*_v1.02.xsd`); o validador WASM foi regenerado e localiza o XSD raiz de cada layout pelo prefixo.

### Added

- **Chave de acesso do release 3** (NT 009 v1.02, item 2.17): a chave passa a levar a série da DPS (5) e um código aleatório **alfanumérico** de 4 posições no lugar do código numérico de 9. `fetchByChave`, `consultarDanfse` e o `NfseClientFake` aceitam `[0-9A-Z]` nas posições 46–49; chaves antigas continuam válidas. No `nt009`, os guards que espelham o XSD — `subst/chSubstda` (`TSChaveNFSe`) e o `Id` do pedido de evento (`TSIdPedRegEvt`) — aceitam a chave nova, com a inscrição nas posições 10–23; no `nt004` seguem os patterns da 1.01.
- **`emitRepres`** (NT 009 item 2.18): `InfNFSeNt009.emitRepres?` e `InfEvento.emitRepres?` (`EmitRepresNt009`: `indRepresentacao` + CNPJ ou CPF do representante; enum `IndicadorRepresentacaoNt009`). Gerado pela Sefin Nacional quando a nota ou o evento é emitido por representante legal ou procurador. A leitura é leniente — as fontes oficiais divergem no nome do indicador (`indRepresentacao` no XSD, `indRepres` na NT, `indReprentacao` nos Anexos; os três são lidos), e um grupo fora do esperado é ignorado em vez de tornar ilegível uma nota ou um evento já registrado. Num documento `nt004` o grupo é ignorado com `warn` `nfse.parse.unexpected_field`.
- **Endpoints por layout**: o `NfseClient` escolhe os endpoints pelo próprio `layout`: `nt004` nos atuais (1.01), `nt009` nos da 1.02 em Produção (Sefin e ADN; DANFSe e parâmetros municipais não mudam). Enquanto as URLs 1.02 estão pendentes, o `nt009` usa os atuais e, em Produção, o construtor loga `warn` `nfse.endpoints.pendentes`. Em Produção Restrita o `nt009` segue nos endpoints atuais.
- **`NfseClientConfig.endpoints?: Partial<AmbienteEndpoints>`**: sobrescreve URLs base campo a campo — quando o Portal publicar as URLs 1.02, `endpoints: { sefin, adn }` aponta o cliente `nt009` para elas sem esperar um release da lib O `warn` lista em `pendentes` o que falta (`'sefin'`, `'adn'`) e só deixa de ser logado com os dois informados; `undefined` ou string vazia no override contam como campo omitido.
- A `versao` de cada layout vem de uma fonte única, `VERSAO_DO_LAYOUT` (exportada; usada por `buildDps`, builders de evento, `synthNfse` e `NfseClientFake`); um teste amarra a versão de cada layout ao `TVerNFSe` do bundle embarcado. Uma DPS com `versao` fora do `TVerNFSe` do seu layout lança `RuleViolationError` (`rule: 'TVerNFSe'`) antes da serialização, no cliente real (mesmo com `skipValidation`) e no fake.
- **Replay entre layouts**: como cada layout tem a sua Sefin em Produção, o 404 do `GET /dps` não apaga mais a emissão pendente de **outro** layout quando os dois não compartilham a Sefin (Produção, ou `endpoints.sefin` sobrescrito) — o item fica `still_pending` com `warn` `nfse.replay.reconcile_outro_layout`, até ser drenado por um cliente do layout da entrada. Entradas antigas sem `layout` são classificadas pelo XML. Um XML pendente com `versao` diferente da do layout do cliente gera `warn` `nfse.replay.versao_divergente`.
- `NfseClientFake`: no `nt009`, a chave sintetizada tem a forma do release 3 (série da DPS + código com letra nas posições 46–49); o evento sintetizado leva a `versao` do layout.
- **Ruleset `specs/ruleset/nt009/`** regenerado dos Anexos I e II `v1-02-20261208`: 18 regras novas no Anexo I (E1291 de `emitRepres`; condomínio: E0438, E0456, E0457, E0927, E0975–E0987) e 14 com texto alterado (E1263 com a formação nova do Id da NFS-e; exceções de MEI/ME-EPP em E0016, E0037, E0038, E0084, E0116, E0119, E0228, E0231, E0287, E0289 e E0312; E0903/E0904); no Anexo II, a E0718 saiu e a assinatura por representação entrou em E0812/E0815.
- Guias: o `nt004` não é mais tratado como rejeitado na virada — segue nos endpoints 1.01 durante a transição; o roteiro de drenagem do `RetryStore` continua valendo, sem prazo de 07/12.
- README: nova seção "Migrando da 0.11", com o checklist para seguir no `nt004`. O [guia de migração](https://fm-s.github.io/open-nfse/guide/migracao-0.12) passa a cobrir só 0.11 → 0.12: as seções sobre as release candidates saíram (as diferenças entre `rc.1`, `rc.2` e a final ficam nas entradas deste CHANGELOG), e o antes/depois das funções de baixo nível de evento foi para a seção 3.

### Fixed

- **`idDps` de `NfseEmitResult` e de `UnreadableAuthorizedNfseError` passa a ser o `infDPS.Id` da DPS enviada.** No `POST /nfse` a SEFIN devolve no campo `idDps` do corpo o Id da **NFS-e** (`NFS` + chave, 53 chars), e a lib repassava esse valor; quem o persistia para reconciliar via `GET /dps/{id}` gravava um Id que não é de DPS. `emitDpsPronta`, `emitDpsProntaSeguro`, `emitir` e o replay (`replayPendingEvents`, com o `idDps` do pendente) usam o Id da DPS que já conhecem, em vez do campo do corpo. ([#2](https://github.com/Fm-s/open-nfse/issues/2))

### Não coberto (fica com a SEFIN)

- Regras de condomínio do Anexo I `20261208` (E0975–E0987, E0438, E0456, E0457, E0927): o grupo `condominios` só existe nos tipos de baixo nível (`InfDPSNt009`), sem input em `buildDps`.
- E0904 (`tpOper` fora da compra governamental e dos subitens 17.12/10.05): depende da correspondência NBS ↔ LC 116.

### Pendente (próximas versões)

- **URLs dos endpoints 1.02 de Produção** (Sefin e ADN) na tabela interna de endpoints por layout. Até lá, em Produção o `nt009` cai nos endpoints atuais, que rejeitam a DPS `versao="1.02"`; `NfseClientConfig.endpoints` cobre o intervalo entre a publicação das URLs e o release que as embarcar.
- Sample capturado de uma NFS-e da versão 1.02 em `specs/samples/` (as fixtures `nt009` são sintéticas, validadas contra o XSD).
- Release 4 (Simples Nacional, previsto para 24/12/2026: `cAtvSN`, `regApIBSCBSSN`, `gTribSN`, `opSimpNac=4`) ainda sem XSD.

## [0.12.0-rc.2] — 2026-11-27

Release candidate (dist-tag `next`). O layout `nt009` passa a seguir o **release 2 da NT 009/2026** — bundle `esquemas-xsd-producao-restrita-20261124` e Anexo I `v1-01-20261124`, em Produção Restrita desde 24/11/2026. A produção da NT 009 foi adiada de 01/12 para **07/12/2026** (cronograma do CGNFS-e de 25/11/2026). O `nt004` não muda de comportamento; só três tipos e um enum dele foram renomeados. Uma DPS `nt009` gerada pela `rc.1` é rejeitada pelo XSD deste bundle (falta o `indDest` na raiz) — veja o [guia de migração](https://fm-s.github.io/open-nfse/guide/migracao-0.12).

### Changed (breaking — só em relação à `0.12.0-rc.1`, exceto os renomes)

- **`indDest`/`dest` saíram do grupo `IBSCBS` e foram para a raiz da DPS `nt009`** (NT 009 item 2.11): `InfDPSNt009.indDest` é **obrigatório** em toda DPS (com ou sem `IBSCBS`), serializado após `toma`; `InfDPSNt009.dest?` vem em seguida. `RtcInfoIbsCbsNt009` não tem mais os dois campos.
- **`buildDps`/`emitir` (`nt009`): `destinatario` saiu de `ibsCbs` e foi para a raiz dos params** (`BuildDpsParamsNt009.destinatario`). O `indDest` continua derivado da presença dele e agora é emitido sempre. Num cliente/params `nt004`, `destinatario` é `never` no tipo e `LayoutMismatchError` em runtime.
- **`Serv`, `ComExterior` e `AtvEvento` ganharam sufixo** (passaram a diferir entre os XSDs): `ServNt004`/`ServNt009`, `ComExteriorNt004`/`ComExteriorNt009`, `AtvEventoNt004`/`AtvEventoNt009`. Sem alias sem sufixo.
- **`ModoPrestacao` → `ModoPrestacaoNt004` / `ModoPrestacaoNt009`.** No `nt009` o `TSModoPrestacao` ganhou o `5` (consumo concomitante) e os códigos `3`/`4` mudaram de significado: `3` = Movimento Temporário de Pessoas Físicas, `4` = Consumo no Exterior.
- **`ComExteriorNt009`** (NT 009 item 2.12): sem `vServMoeda`; `nDI`/`nRE` → `nDUIMP` (15 chars) / `nDUE` (14 chars); novos `nFatura?`, `vFatura?` e `nContCambio?`.
- `collectIdentifiersFromDps`/`collectCepsFromDps`: no `nt009` o destinatário sai com o caminho `infDPS.dest…` (antes `infDPS.IBSCBS.dest…`).

### Added

- **`schemas/1.01-nt009/`** atualizado para o bundle `20261124` (só `tiposComplexos` e `tiposSimples` mudaram); validador WASM regenerado.
- **Campos novos do `nt009`**: `AtvEventoNt009.cMun?` (item 2.14), `InfoAjusteBCNt009.vAjusteBCIBSCBSComExt?` (item 2.13 — `TSDec15V2Neg`, aceita negativo), `InfNFSeNt009.verCalcIBSCBS?` (item 2.9, gerado pela Sefin) e o grupo `RtcInfoIbsCbsNt009.condominios?` (`RtcInfoCondominiosNt009`, `RtcCobrancaCondominioNt009`, `RtcDetCobrancaCondominioNt009`, `RtcDescontoCondominioNt009`; enums `TipoCobrancaCondominioNt009`, `TipoDetCobrancaCondominioNt009`, `TipoDescontoCondominioNt009`). O grupo de condomínio já está no XSD, mas suas regras de negócio (item 2.15) são do release 3 — por isso não há input de alto nível para ele em `buildDps`.
- **Guard E0915** em `buildDps`/`emitir` (`nt009`): com a prestação em águas marítimas (`cLocPrestacao = 0000000`), `ibsCbs.cIndOp` informado precisa ser um dos nove códigos `10XXXX` listados na regra.
- Parser e guard de emissão conhecem os campos novos como exclusivos de cada layout (`nfse.parse.unexpected_field` / `LayoutMismatchError` com `field`), inclusive `IBSCBS/indDest` e `IBSCBS/dest` num documento `nt009`.
- **Ruleset `specs/ruleset/nt009/`** regenerado do Anexo I `20261124`: 17 regras novas (E0163, E0179, E0244, E0245, E0295, E0335, E0393–E0395, E0500, E0501, E0641, E0915, E0921, E0922, E0924, E1293) e 7 removidas (E0423, E0656, E0659, E0661, E0663, E0665, E0960). As regras que a lib checa não mudaram de conteúdo.

### Dependencies

- `fast-xml-parser` ≥ 5.12.1 (GHSA-474x-hrwr-fgx4) e `node-forge` ≥ 1.4.4 (GHSA-6889-vf6x-f3g5, GHSA-w4xr-hqv8-ch44, GHSA-6cv4-p8m7-4r25, GHSA-j8rw-jp99-435v). A lib não usa os caminhos afetados (`stopNodes`; Ed25519/TLS/HTTP do forge); a faixa mínima subiu para que instalações novas já venham corrigidas.

### Não coberto (fica com a SEFIN)

- E0393/E0394 (`atvEvento/cMun`) e E0500/E0501 (`vAjusteBCIBSCBSComExt`): os campos só existem nos tipos de baixo nível (`InfDPSNt009`), sem input em `buildDps`.
- E0244/E0245/E0921/E0922/E0924 (município/CEP × cadastro CNPJ/CPF) e E0335 (moeda × tabela do BCB): dependem de cadastros externos.

## [0.12.0-rc.1] — 2026-11-03

Release candidate (dist-tag `next`). Suporte a **dois leiautes simultâneos**: `nt004` (produção atual, bundle 20260727) e `nt009` (**NT 009/2026 release 1**, bundle `esquemas_prod_restrita_20261020`, produção em 01/12/2026). Os tipos e inputs `nt009` podem mudar entre RCs até a `0.12.0` final. Quem fica no `nt004` envia os mesmos XMLs da 0.11, mas recebe os pré-checks, resultados e mudanças do fake marcados como breaking abaixo — veja o [guia de migração](https://fm-s.github.io/open-nfse/guide/migracao-0.12).

### Changed (breaking)

**Layout explícito e tipos por layout**

- **`layout: 'nt004' | 'nt009'` é obrigatório**, sem default nem seleção por data, em `new NfseClient({ layout })`, `new NfseClientFake({ layout, ambiente? })` e `buildDps({ layout, … })`. `buildDps` tem overloads por layout (retorna `DpsNt004`/`DpsNt009`, com checagem de propriedades extras nos literais).
- **Validadores XSD exigem `{ layout }`**: `validateDpsXml`, `validatePedRegEventoXml`, `validateEventoXml`.
- **`NfseClient<L>` é genérico**: `emitir`, `emitirDpsPronta`, `emitirEmLote` e `substituir` só aceitam os tipos do layout do client em tempo de compilação; `EmitirParams<L>` não tem campo `layout` e virou alias condicional (`interface X extends EmitirParams` sem argumento não compila — use `EmitirParams<'nt004'>` com `dryRun?: false`). Em runtime, `InvalidLayoutError` (valor desconhecido) e `LayoutMismatchError` (DPS ≠ config, ou `ajusteBC`/`ibsCbs` num cliente `nt004`, com `field`; lançado antes de consumir contador/assinar/fazer I/O — em `emitir`, também antes de pedir o certificado ao provider; `emitirEmLote` valida o lote antes do primeiro item). Em `emitir`, o compilador barra `ajusteBC`/`ibsCbs` num cliente `nt004` também quando vêm de uma variável tipada (`EmitirParams<'nt004'>` declara os dois como `never`), então `EmitirParams<'nt009'>`/`EmitirParams` (união) não compilam num cliente `nt004`. `NfseClientLike<L = Layout>` e `NfseClientFake<L>` seguem o mesmo genérico.
- **Resultados de emissão estreitados pelo layout**: `NfseEmitResult<L>`, `EmitirResult<L>`, `EmitLoteItem<L>`/`EmitLoteResult<L>` e `SubstituirResult<L>` usam `NfseFor<L>`/`DpsFor<L>` — `NfseClient<'nt009'>`, `NfseClientFake<'nt009'>` e `NfseClientLike<'nt009'>` devolvem `NfseNt009`. Sem argumento, continuam a união; `ReplayItem` segue com a união (o store pode ter pendentes de outro layout).
- **`DPS`/`NFSe` viram uniões** (`DpsNt004 | DpsNt009`, `NfseNt004 | NfseNt009`) discriminadas pelo campo sintético `layout` (nunca serializado). Uma `DPS` sem `layout` — por exemplo, um DTO persistido na 0.11 — lança `InvalidLayoutError` em `buildDpsXml`, `emitirDpsPronta`/`emitirEmLote`/`substituir`, `collectIdentifiersFromDps`/`collectCepsFromDps` e `synthNfse`: acrescente `layout: 'nt004'` ao reidratar.
- **Tipos que diferem entre os leiautes ou só existem em um deles ganharam sufixo, sem alias sem sufixo:**
  - nos dois leiautes (`…Nt004` / `…Nt009`): `InfDPS`, `InfNFSe`, `InfoPessoa`, `InfoValores`, `ValoresNFSe`, `RtcIbsCbs`, `RtcInfoIbsCbs`, `RtcInfoImovel`, `RtcInfoTributosSitClas`, `RtcInfoValoresIbsCbs`, `RtcTotalCIbs`, `RtcValoresIbsCbs`;
  - só no `nt004` (`…Nt004`): `InfoDedRed`, `ListaDocDedRed`, `DocDedRed`, `ReferenciaDocDedRed`, `DocNFNFS`, `DocOutNFSe`, `ImovelIdentificacao`, `RtcInfoReeRepRes`, `RtcInfoTributosIbsCbs`, `RtcListaDoc` e os enums `TipoDedRed` → `TipoDedRedNt004`, `TipoReembolsoRepasse` → `TipoReembolsoRepasseNt004`.

**Emissão e replay**

- **NFS-e autorizada nunca vira falha.** O parsing da NFS-e devolvida roda fora do caminho de retry: falha de decodificação/parse, NFS-e de layout diferente da DPS enviada (`cause` = `LayoutMismatchError`) ou `201` com `chaveAcesso` mas sem `nfseXmlGZipB64` lançam o novo **`UnreadableAuthorizedNfseError`** (nota **autorizada**: carrega `chaveAcesso`, `idDps`, `xmlNfse?`, `alertas` e metadados; nunca transiente, nunca vai ao `RetryStore` — persista e **não reemita**). Na 0.11 essa falha saía como erro genérico permanente, sem a chave, com o `nDPS` já consumido. `emitir`/`emitirDpsPronta`/`substituir` lançam; `emitirEmLote` devolve o novo item **`success_unreadable`** (conta em `successCount`, não aborta com `stopOnError`); o replay devolve o novo item **`success_emission_unreadable`** e remove a entrada. `switch` exaustivo sobre `EmitLoteItem['status']`/`ReplayItem['status']` precisa dos `case` novos.
- **Resposta do `POST /nfse` sem corpo → `NetworkError` (transiente)** em vez de `TypeError`. O status não chega ao parser do corpo, então vale para um `201` e também para um `400` vazio (este volta a ser rejeitado no replay e é reconciliado): `emitir`/`substituir` persistem `retry_pending` e o replay reconcilia via `GET /dps/{id}`. `fetchDpsStatus` com `200` sem `chaveAcesso` também lança `NetworkError`.
- **Replay reconcilia rejeições permanentes de emissão via `GET /dps/{idDps}` antes de apagar a entrada.** Um re-POST de DPS já autorizada (timeout depois do commit) volta como E0014 (série/número já existe) ou, depois da virada de layout, E1235 (schema). Resultado da consulta:
  - NFS-e encontrada → baixa via `GET /nfse/{chave}` (requisições extras), `info` `nfse.replay.reconciled` e `success_emission` com o novo campo **`reconciledFrom?`** (a rejeição) em vez de `failed_permanent`;
  - NFS-e encontrada, mas que embute **outra** DPS (compara `SignatureValue`, decodificando referências numéricas como `&#13;`; ou `dhEmi` sem assinatura) → `failed_permanent` + `warn` `nfse.replay.reconcile_mismatch`;
  - `404` → `failed_permanent`;
  - **qualquer outra falha da consulta** → `still_pending`, entrada mantida (transiente ou corpo malformado: `warn` `nfse.replay.reconcile_pending`; 401/403/400: `warn` `nfse.replay.reconcile_failed`) — nunca se apaga sem saber se a nota existe.

  `error` `nfse.emit.authorized_unreadable` só é logado depois de confirmar que a NFS-e é da DPS pendente — exceto quando `GET /dps` acha a nota mas o `GET /nfse/{chave}` falha de forma permanente: sem XML para comparar, a resposta do `GET /dps` é aceita e o item sai como `success_emission_unreadable` com a chave. Emissão de layout diferente do cliente gera `warn` `nfse.replay.layout_divergente`. Antes de trocar o cliente para `nt009`, drene o `RetryStore` com o cliente `nt004` ([roteiro](https://fm-s.github.io/open-nfse/guide/migracao-0.12)).

**Eventos**

- **Pré-checks novos em `cancelar`/`substituir`** (os dois leiautes, antes de qualquer I/O): `xMotivo` segue o pattern de `TSString` (U+0020–U+00FF, sem espaço nas pontas; travessão/aspas curvas lançam `RuleViolationError` `TSMotivo` em vez de ir à Sefin); `xMotivo` não-string (ou ausente, em `cancelar`) → `RuleViolationError('TSMotivo')`, não `TypeError`. Em `substituir`: `infDPS.subst` já presente precisa ser idêntico aos params (`rule: 'infDPS/subst'`; antes era enviado em silêncio), a chave substituída é checada contra `TSChaveNFSe` e contra o `infDPS.Id` (**E0042**: Cód.Mun./Tipo de Inscrição/Inscrição), e `infDPS.Id` fora de `TSIdDPS` → `InvalidDpsIdError`.

**Testes (`open-nfse/testing`)**

- **`NfseClientFake`** roda os guards offline do real **antes** da falha programada, que não é consumida por eles nem pelo `dryRun` (`buildDps` em `emitir`; DV de CPF/CNPJ em `emitirDpsPronta`/`emitirEmLote`/`substituir`, honrando `skipCpfCnpjValidation`; motivo, `TSMotivo`, chave e `verAplic` do pedido em `cancelar`; `TSMotivo`/E0078/`TSChaveNFSe`/E0042 em `substituir`). `substituir` com falha transiente programada devolve `retry_pending` (antes lançava `TimeoutError`) e deixa a original intacta; a DPS substituta carrega `infDPS.subst`; `emitirEmLote` honra `stopOnError` (DPS restantes como `skipped`).
- **`synthNfse`** calcula `infNFSe.valores` pelas fórmulas do Anexo I — `vCalcDR`/`vCalcAjusteBCISSQN` (sem a glosa de saúde, tipo 105, no nt009), `vBC`, `vISSQN = vBC × pAliq`, `vTotalRet`, `vLiq` subtraindo ISSQN/PIS/COFINS **só quando retidos** (antes o ISSQN era sempre subtraído) — e, no nt009 com `IBSCBS`, `totCIBS.vTotNF = vLiq`. **`synthChaveAcesso(seq, cnpj, idDps?)`**: com o Id da DPS, segue a regra de formação de `TSIdNFSe` (o fake passa o Id, então suas chaves mudam de formato e passam na E0042).

### Added

- **`Layout`, `LAYOUTS`, `InvalidLayoutError`, `LayoutMismatchError`** (com `field?`), `DpsFor<L>`, `NfseFor<L>`, `DpsNt004`/`DpsNt009`, `NfseNt004`/`NfseNt009`, `BuildDpsParamsNt004`/`BuildDpsParamsNt009`/`BuildDpsParamsBase`/`BuildDpsParamsFor<L>`, **`UnreadableAuthorizedNfseError`** / `UnreadableAuthorizedNfseErrorOptions`.
- **`schemas/1.01-nt009/`** (verbatim `esquemas_prod_restrita_20261020`); a validação XSD (WASM) usa o bundle do layout pedido.
- **Tipos, enums e serialização `nt009`**: `vAjusteBC`, `finNFSe` na raiz da `infDPS`, `trib` (`CST`/`cClassTrib`/`gIBSCBS?`), imóvel reestruturado (`gLocacao`, `gUnidImob`), `bensMoveis`, campos da NFS-e que passam a opcionais, `xDescServ` após `cIntContrib`. Tipos novos `AjusteBCIssqnNt009`, `InfoAjusteBCNt009`, `ListaDocAjusteBCNt009`, `DocAjusteBCNt009`, `RtcInfoTribIbsCbsNt009`, `RtcInfoBensMoveisNt009`, `EnderImovelNt009`, `RtcLocacaoImovelNt009`, `RtcUnidadeImobiliariaNt009`, `UnidadeImobiliariaIdentificacaoNt009`, `RtcValoresBCImoveisNt009`; enums `TipoAjusteBCNt009` e `TipoAjusteBCLocImoveisNt009`. Grupos opcionais vazios (`vAjusteBC`, `gIBSCBS`) não são serializados.
- **Contrato de layout único**: a tabela de campos de cada layout (derivada do diff dos XSDs e conferida por teste) alimenta o guard da emissão e os avisos do parser; DTO híbrido (campo do outro layout) lança `LayoutMismatchError` com `field`. No nt009, `chNFSeRej` preenchido (**E0034**) e `cMotivoEmisTI` ausente ou ≠ 1 com `tpEmit` 2/3 (**E0031**) lançam `RuleViolationError` na emissão.
- **Parser lê os dois leiautes sem perda**, detectando por `infDPS/finNFSe`; campos do outro layout geram `warn` `nfse.parse.unexpected_field` (com `path`) e são ignorados; valores que o XSD aceita mas o Anexo I sempre rejeita (nt009: E0031, E0034) são mantidos com `warn` `nfse.parse.rule_violation`. `parseNfseXml(xml, { logger? })` (opções exportadas como `ParseNfseXmlOptions`); o logger do cliente chega ao parser em `fetchByChave`, `emitir`, `emitirDpsPronta`, `emitirEmLote`, `substituir` e no replay.
- **Inputs de alto nível do `nt009` em `buildDps`/`emitir`**: `ajusteBC` (`AjusteBCInputNt009`, `DocumentoAjusteBCInputNt009`) e `ibsCbs` (`IbsCbsInputNt009`, `ClassificacaoIbsCbsInputNt009`, `DestinatarioInputNt009`, `ImovelInputNt009`, `UnidadeImobiliariaInputNt009`, `BemMovelInputNt009`), com as regras **fechadas** do Anexo I `20261020` (as que dependem só dos inputs) checadas antes de montar a DPS, lançando `RuleViolationError` com o código:
  - gerais: **E0313** (MEI não informa `cTribMun`), **E0322** (`ibsCbs` exige `cNBS`), **E0532** por layout (nt004: só 99.01.01; nt009: todo 99.XX.XX exige `tribISSQN: '4'`);
  - ajuste de BC: **E0435/E0436/E0445, E0453, E0462–E0465, E0467, E0469, E0470, E0472, E0476, E0479, E0492** (fornecedor exige endereço);
  - IBS/CBS: **E0903, E0905/E0906, E0936/E0937, E0939, E0940, E0949, E0959, E0963, E0966/E0967, E0970, E0974**;
  - locação 99.03: `vServ = pCopropriedade × vTotOper` conferido (**E0433**, aceita o produto truncado ou arredondado para cima em centavos); `vDescIncond`/`vDescCond` derivados de `pCopropriedade` (**E0434/E0443**, arredondamento half-up; derivado `>= vServ` lança **E0431/E0432**).

  Os guards comparam valores e datas como o serializer os emite. DV de fornecedor/destinatário e texto do E0424 conforme o Anexo I de cada layout. `DestinatarioInputNt009` não aceita `inscricaoMunicipal` (ausente em `TCRTCInfoDest`).
- `cancelar` (função livre) aceita `layout?` opcional ao final (gravado no `PendingEvent`); `substituir` (função livre) aceita `layout?` e `logger?`. Pelo `NfseClient` nada muda.
- `PendingEvent.layout?` (observabilidade; entradas persistidas na 0.11 continuam válidas).
- `gerarDanfse` (renderer local) aceita NFS-e `nt009`: campos que ficaram opcionais (`xNome` do tomador, `xLocalidadeIncid`, `gIBS`/`gCBS`) saem como `—`.
- `specs/ruleset/nt009/` e `scripts/extract-ruleset.py --layout`. O extrator lê a regra da coluna E quando a D é um preâmbulo mesclado (E0427–E0429 nt004; E0427–E0429/E0433 nt009 saíam com o preâmbulo no lugar da fórmula), grava o preâmbulo no novo campo `contexto` e os dumps `_raw/` ganham `hiddenCols`.

### Fixed

- **`tpAmb` segue o `ambiente` do cliente.** Em `NfseClient.emitir`/`cancelar` (e no `NfseClientFake`), o `tpAmb` omitido agora vem do `ambiente`: `Ambiente.Producao` → `'1'`, `Ambiente.ProducaoRestrita` → `'2'`. Antes o default era sempre `'2'` (Homologação), então toda emissão/cancelamento em produção sem `tpAmb` explícito era rejeitado (E0006/E1845). Um `tpAmb` explícito continua prevalecendo; `buildDps` e a free function `cancelar` (sem cliente) mantêm o default `'2'`.
- **Referências de caractere numéricas são decodificadas** (`&#231;`/`&#xE7;` → `ç`), nos dois layouts, em textos e atributos. Antes chegavam literais nos DTOs (ex.: `xNome: 'Concei&#231;&#227;o'`) — e, ao reserializar o DTO, viravam `&amp;#231;`. O parser usa um decoder próprio de uma passada (as 5 entidades predefinidas + referências numéricas): `&amp;#231;` continua sendo o texto `&#231;`, referências a code points inválidos no XML e entidades HTML (`&nbsp;`) ficam literais, entidades de DOCTYPE não são expandidas e CDATA não é tocado. Quem contornava o bug decodificando por conta própria deve remover esse passo. Piso de `fast-xml-parser` sobe para `^5.11.2`.
- **Chave de CNPJ alfanumérico na regra de formação**: `fetchByChave`, `consultarDanfse` e o `NfseClientFake` aceitam também a chave no formato de `TSIdNFSe` (CNPJ alfanumérico nas posições 10–23). Os XSDs oficiais divergem (`TSChaveNFSe` só aceita letras nas posições 7–20), e a chave real de um CNPJ alfanumérico com letra no 12º caractere era recusada com `InvalidChaveAcessoError`. O guard de `subst/chSubstda` continua espelhando `TSChaveNFSe`, que é o que a Sefin valida no campo.
- **`verAplic` default cabe no `TSVerAplic` (20 chars) em pré-releases.** Na forma antiga (`open-nfse/<versão>` literal), `0.12.0-rc.1` daria 21 chars e todo `buildDps` lançaria `RuleViolationError('TSVerAplic')`. Agora o pré-release convencional é compactado colado ao core (`0.12.0-rc.1` → `open-nfse/0.12.0rc1`, `1.0.0-beta.2` → `open-nfse/1.0.0b2`), outros pré-releases ficam literais (`0.12.1-0` → `open-nfse/0.12.1-0`), o prefixo curto `onfse/` entra quando o longo não cabe e, em último caso, `onfse#<14 hex do SHA-256>` — injetivo na prática, nunca trunca e nunca lança no import (num bundle ESM a versão lida pode ser a do app hospedeiro). Versões estáveis não mudam (`open-nfse/0.12.0`).

### Docs

- Guias novos [Leiautes](https://fm-s.github.io/open-nfse/guide/layouts) e [Migração 0.11 → 0.12](https://fm-s.github.io/open-nfse/guide/migracao-0.12) (com o roteiro para drenar o `RetryStore` antes da virada de 01/12); `CLAUDE.md` com invariantes de layout e a receita para novos layouts.
- Exemplos válidos pelas regras: `cNBS` real (115021000) em vez de `123456789` (E0316), `ibsCbs`/`cNBS` no exemplo `nt009`, `ajusteBC` com prestador Não Optante; o exemplo de lote (`emitir.md` §5 e `examples/emit-nfse/emit-bulk.ts`) compila na 0.12 e trata a NFS-e autorizada ilegível. As promessas de "dedup por `infDPS.Id` / replay idempotente" foram trocadas pelo que acontece (re-POST com o mesmo Id + reconciliação via `GET /dps/{id}`). Guia de testes: serviços tipados com `NfseClientLike<L>` e os limites da NFS-e sintetizada. Erros, cheatsheet e substituir/cancelar cobrem os status e erros novos e os códigos do 105102 do contribuinte (E0813, E0845) conforme o Anexo II.

## [0.11.1] — 2026-10-31

Patch de segurança de dependências de runtime. Sem mudança de API.

### Security

- **`undici` 8.10.0 → 8.12.3** (piso do `package.json` sobe para `^8.12.3`). Corrige 22 advisories, entre eles bypass de validação de certificado TLS quando opções `tls` são passadas ao `Agent` (GHSA-2m5v-pch6-74hx), cache poisoning e vários DoS em descompressão/WebSocket. A lib passa o certificado mTLS via `connect` (não `tls`), então o bypass não se aplicava ao uso interno — mas consumidores que injetam o próprio `dispatcher` podem ser afetados.
- **`node-forge` 1.4.0 → 1.4.2** (piso sobe para `^1.4.2`). Corrige 12 advisories, entre eles a falsificação do MAC de PKCS#12 com contagem de iterações zero (GHSA-jc66-7q78-782g): um PFX forjado "abria" com qualquer senha em `pkcs12FromAsn1`, usado no carregamento do certificado A1. Relevante para aplicações que aceitam upload de certificado de terceiros.
- Dev: `vitest`/`@vitest/coverage-v8` 4.1.12 e `npm audit fix` em dependências transitivas de build/docs. Restam advisories só de dev na cadeia `vitepress` 1.x (`vite`/`esbuild`, correção apenas no vitepress 2) e `typedoc` → `minimatch` (sem correção publicada).

## [0.11.0] — 2026-08-24

Adoção do bundle XSD oficial **`esquemas-nfse-rtc-v1-01-20260727`** (CNPJ alfanumérico), em produção na SEFIN Nacional desde **10/08/2026** conforme o log oficial de Atualizações e Implantações do portal gov.br/nfse. Mesma versão de leiaute (RTC v1.01); mudam apenas patterns de tipos simples.

### Changed

- **`schemas/1.01/` atualizado para o bundle 20260727** e `_rtc-schemas.generated.ts` regenerado. A validação XSD local (WASM) agora aceita **CNPJ alfanumérico** (IN RFB nº 2.229/2024) em `TSCNPJ` (`[0-9A-Z]{14}`), nos Ids (`TSIdDPS`, `TSIdPedRegEvt`, `TSIdEvento`) e nas chaves (`TSChaveNFSe`, `TSChaveNFe`) — fecha o gap anunciado na v0.10.0 ("passa no DV mas é rejeitado no XSD").
- **Validadores locais espelham os novos patterns**: `buildDpsId` aceita CNPJ alfanumérico (CPF segue numérico, `tpInsc=1`); `buildEventoPedidoId` valida a chave pelo recorte do `TSIdPedRegEvt` (posição 9 = tpInsc `1|2`, inscrição alfanumérica só quando `2`); `fetchByChave`/`consultarDanfse`/`gerarDanfse` e `fetchDpsStatus`/`existsDpsStatus` aceitam chave/Id com CNPJ alfanumérico; `NfseClientFake` idem.
- Serialização de XML (DPS e eventos) migrada do `XMLBuilder` do `fast-xml-parser` (deprecated na v5.11) para o pacote sucessor **`fast-xml-builder`** (nova dependência de runtime, mesmo autor). Mesmas opções, saída byte a byte idêntica — verificada por comparação A/B e pela suíte (round-trip, XSD, assinatura). O `fast-xml-parser` permanece para o parsing (`XMLParser`).
- Toolchain de dev atualizado: biome 2.5, vitest 4.1, TypeScript 6.0; `npm audit fix` (undici 8.10, runtime). Sem impacto na API pública.

### Changed (breaking)

- **Séries 90000–99999 agora são rejeitadas** (`buildDpsId` e XSD): o bundle 20260727 **corrigiu oficialmente** o pattern quebrado do `TSSerieDPS` para `[0-9]{1,4}|[0-8][0-9]{4}` — a faixa 9xxxx nunca foi aceita pela SEFIN (E1235); a lib só deixava passar por causa da deviation libxml-compat local, agora removida.

### Notes

- **Prazos oficiais de agosto/2026** (sem impacto de código): Resolução CGSN nº 191 (04/08) prorroga a obrigatoriedade de emissão pelo Emissor Nacional para o **Simples Nacional de 01/09 para 01/11/2026**; orientação CGNFS-e de 07/08 — a **ausência dos grupos IBS/CBS não rejeita** o documento até **31/12/2026** (destaque obrigatório escalonado: 01/10/2026, 01/12/2026 e 01/01/2027 conforme o caso).

## [0.10.1] — 2026-07-25

Adequação à **NT 008/2026** (v1.02, 14/07/2026): a API oficial de geração do DANFSe será suspensa em **03/08/2026** — a geração passa a ser responsabilidade dos sistemas emissores.

### Changed

- **`gerarDanfse` agora usa `strategy: 'local'` por default** (antes `'auto'`, online-first). O renderer local (pdfkit + QR code) não toca a rede. Quem depende do PDF oficial do ADN pode passar `strategy: 'auto' | 'online'` explicitamente até a suspensão do endpoint.

### Deprecated

- **`consultarDanfse` e as estratégias `'auto'`/`'online'` de `gerarDanfse`** — após 03/08/2026 o endpoint do ADN falha sempre (`'auto'` passa a pagar um round-trip perdido por chamada antes do fallback). Cada uso loga `danfse.online.deprecated` no logger configurado. A adequação do renderer local ao novo leiaute nacional único da NT 008 (multi-tributo, regras visuais, paridade com o XML) fica para uma versão futura — acompanhamento em `specs/standards-watch.md`.

## [0.10.0] — 2026-07-25

Consolidação da documentação técnica oficial em `specs/ruleset/` (ruleset agent-friendly, rastreável à fonte) e auditoria de conformidade do `src/` contra ela. Correções derivadas:

### Changed (breaking)

- **`substituir()` agora emite apenas a DPS com `<subst>`.** O evento **105102 (Cancelamento por Substituição)** é gerado pelo **Sistema Nacional NFS-e** (`autor=MEmis`), de forma atômica com a emissão, ao receber a DPS substituta via `POST /nfse`. A lib **não** registra mais um pedRegEvento 105102 pelo contribuinte — era redundante (evento único → E0845) e com autor/assinante inválidos (E0813/E2032). Ref.: Manual dos Contribuintes — API Sistema Nacional NFS-e v1.2 §1.3.2.
  - `SubstituirResult` deixa de ser a união de 5 estados (`ok`/`retry_pending`/`rolled_back`/`rollback_pending`/`rollback_failed`) e passa a ter a **mesma forma de `EmitirResult`**: `{ status:'ok', novaNfse }` ou `{ status:'retry_pending', pending, error }` (falha transiente no `POST /nfse` persistida no `retryStore` para replay via `replayPendingEvents`, dedup por `infDPS.Id`). Rejeição **permanente** lança. Sem rollback (há um único write).
  - `SubstituirParams` perde `autor`/`tpAmb`/`verAplic`/`dhEvento` (não há mais evento nem rollback); **mantém** `retryStore`/`isTransient` (resiliência a transientes) e ganha as opções de emissão (`skipValidation`/`skipCepValidation`/`skipCpfCnpjValidation`/`cepValidator`). A free function `substituir` mantém o parâmetro `retryPolicy`.
  - Novo helper interno `emitDpsProntaSeguro` (emite uma DPS já pronta com persistência de transiente no `RetryStore`) — usado por `substituir`.
  - `buildSubstituicaoXml` marcado `@deprecated` — mantido como representação de baixo nível do evento (leitura/inspeção/XSD), não para envio pelo contribuinte.

- **`buildDps`: o choice `totTrib` agora é selecionado conforme o regime** (`opSimpNac`), aplicando E0710/E0712/E0713. Antes o builder fixava `indTotTrib='0'` para todos — válido só para MEI; Não Optante e ME/EPP (os casos mais comuns) recebiam DPS rejeitada (E0713/E0712) e queimavam `nDPS`.
  - `ValoresInput` ganha **`vTotTrib`** e **`pTotTrib`** (`{ ...Fed, ...Est, ...Mun }`, Lei da Transparência / IBPT) — os membros válidos para **Não Optante**.
  - Seleção: MEI → `indTotTrib='0'` (default); ME/EPP → `pTotTribSN`; Não Optante → `vTotTrib`/`pTotTrib`. Combinação inválida regime×membro lança `RuleViolationError` em vez de gerar DPS rejeitável. **Breaking:** Não Optante/ME/EPP sem um membro de `totTrib` agora lançam (antes saíam com `indTotTrib='0'`).

### Added

- **CNPJ alfanumérico (IN RFB nº 2.229/2024, vigente desde julho/2026):** `validateCnpj` aceita o novo formato — 12 posições `[A-Z0-9]` + 2 dígitos verificadores sempre numéricos, com DV calculado pelo valor ASCII − 48 de cada caractere (dígitos mantêm 0–9; A=17 … Z=42). CNPJs 100% numéricos seguem válidos sem mudança; minúsculas e letras nas posições de DV são rejeitadas com `reason: 'format'`. **Atenção:** o leiaute da DPS só passa a aceitar CNPJ alfanumérico com a NT 009/2026 (campos N → C) — até lá, um CNPJ com letras passa no DV mas é rejeitado na validação XSD da emissão.

### Added — guardas fail-fast de emissão (`buildDps`)

Pré-checagem local de regras de rejeição fechadas que o XSD não expressa (evita consumir `nDPS` num round-trip que a SEFIN rejeitaria):

- **Alíquota/tributação ISSQN:** **E0595** (aliqIss > 5%), **E0600** (aliqIss para MEI), **E0602** (aliqIss com tribISSQN imune/exportação/não-incidência), **E0580** (retenção de ISSQN com tribISSQN 2/3/4).
- **Regime/serviço:** **E0162** (regApTribSN para Não Optante/MEI), **E0315** (cTribMun `'000'`), **E1402** (cTribNac 200101 + cLocPrestacao `'0000000'`).
- **B2 — E0424:** `vReceb` rejeitado (buildDps usa `tpEmit=1`; vReceb só vale com `tpEmit=3`).
- **DV (E0080/E0096/E0188/E0206):** `buildDps` valida o dígito verificador de CPF/CNPJ do emitente e do tomador (novo `skipCpfCnpjValidation` em `BuildDpsParams`; `emitir` repassa a flag). Fecha o gap do caminho offline `buildDps`+`buildDpsXml`.

### Fixed

- **B3 — fuso de campos date-only:** `dCompet`, `dtEmiDoc`, `dtCompDoc`, `dtIni`, `dtFim` (`TSData`) passam a ser ancorados na meia-noite de **Brasília (-03:00)** na leitura (`coerceDateOnly`), não na meia-noite UTC. Eliminava um off-by-one (dia anterior) ao ler a data com acessores locais em fuso BR e tornava o round-trip build→parse instável. `dhEmi`/`dhProc` (datetime com offset) não mudam.

## [0.9.1] — 2026-05-29

### Segunda auditoria de conformidade contra `schemas/1.01/` (sem mudança de schema)

O bundle oficial não mudou desde a v0.9.0 (`nfse-esquemas_xsd-v1-01-20260209`, idêntico byte-a-byte ao que já está em `schemas/1.01/`, salvo a deviation documentada do `TSSerieDPS`). Esta release é uma varredura multi-agente campo-a-campo que **confirmou a lib conformante** — sem nenhum desvio que gere XML inválido ou rejeição da SEFIN — e corrigiu os desvios remanescentes de precisão de tipo e da documentação. Cada achado foi verificado contra o XSD **e** o código.

### Added

- **`RegimeEspecialTributacao.Outros = '9'`** — valor de `TSRegEspTrib` (0–6 mais 9) que faltava no enum. Como `regEspTrib` é obrigatório no prestador da DPS, um contribuinte sob regime "Outros" não conseguia informar o valor válido pela API tipada. (única correção com impacto de emissão.)
- **Novos enums para campos antes `string`:** `SituacaoNfse` (`InfNFSe.cStat`, `TStat`: 100/102/103/107), `IndicadorDestinatario` (`indDest`, `TSRTCIndDest`: 0/1), `MecanismoApoioComExPrestador` (`mecAFComexP`, `TSMecAFComExPrest`: 00–08) e `MecanismoApoioComExTomador` (`mecAFComexT`, `TSMecAFComExToma`: 00–26). Membros e valores derivados das `<xs:documentation>` oficiais. Exportados na raiz.
- **`IdentificadorEmitente`** (`{ CNPJ } | { CPF }`) — `TCEmitente` admite apenas CNPJ/CPF, ao contrário de `IdentificadorPessoa` (4 variantes, com `NIF`/`cNaoNIF`). Exportado.
- **`enums-conformance.test.ts`** — trava os valores de fio dos enums acima contra `tiposSimples_v1.01.xsd`.

### Changed

- **`Emitente.identificador`: `IdentificadorPessoa` → `IdentificadorEmitente`** — afina o tipo (caminho de leitura) ao `<xs:choice>` de `TCEmitente`. Parser dedicado `parseIdentificadorEmitente` (rejeita `NIF`/`cNaoNIF` sob `<emit>`).
- **`InfNFSe.cStat`, `RtcInfoIbsCbs.indDest`, `ComExterior.mecAFComexP`/`mecAFComexT`: `string` → enums** correspondentes. Tightening de tipo, runtime-compatível (os enums são string); quem **monta** `indDest`/`mecAFComex*` com string crua passa a usar o membro do enum.
- **`InfEvento.verAplic` agora obrigatório** — `TCInfEvento` exige `verAplic` (sem `minOccurs`); o parser passa a usar `requireText`, consistente com o `InfPedRegEvento.verAplic` interno que já era obrigatório.
- **Ordem dos campos de `e305102`** (`DetalheEvento`) alinhada à sequência `TE305102` (`codEvento` antes de `xMotivo`). Cosmético — o parse é por nome de elemento.

### Fixed (documentação — `api-cheatsheet.md`)

- **`TipoAmbiente`** estava listado com `Producao='1'`/`Homologacao='2'` (que pertencem a `TipoAmbienteDps`); os valores reais são `'PRODUCAO'`/`'HOMOLOGACAO'`.
- **`cancelar`/`substituir` (funções livres)** documentadas sem o 3º argumento `retryPolicy: RetryPolicy` — seguir a assinatura antiga passaria o `params` onde se espera a policy.
- **`StatusDistribuicao`** citava o membro `DocumentosLocalizados`; o nome real é `DocumentosEncontrados` (valor `'DOCUMENTOS_LOCALIZADOS'`).
- **`SubstituirResult`** listava 4 estados; são 5 (faltava `'rollback_failed'`); nota do método ajustada de "4 estados" para "5 estados".
- **`fetchDpsStatus`/`existsDpsStatus`** ausentes da tabela de Leitura, apesar de públicos no cliente, no fake e como funções livres.

## [0.9.0] — 2026-05-28

### Auditoria campo-a-campo contra o XSD oficial `schemas/1.01/`

Correções de divergências entre os tipos/serialização/parsing da lib e o schema oficial:

- **Eventos de rejeição/anulação (parser):** `parse-event.ts` esperava wrappers `<infRej>` (202205/203206/204207) e `<infAnRej>` (205208) que **não existem** no XSD — `cMotivo`/`xMotivo`/`CPFAgTrib`/`idEvManifRej` são filhos diretos. O parser lançava `InvalidXmlError` em **todo** evento de rejeição/anulação real. Achatado para casar com o schema; tipos `DetalheEvento` correspondentes achatados.
- **`<lsadppu>` e `<explRod>` removidos:** não existem no RTC v1.01 (resíduo do layout v1.00). `buildServ` os emitia → XML inválido. Removidas as interfaces `LocacaoSublocacao`/`ExploracaoRodoviaria`, os campos `Serv.lsadppu`/`Serv.explRod`, a serialização e o parsing. **Breaking.**
- **Campos `minOccurs="0"` que eram lidos como obrigatórios** (lançavam em NFS-e válida): `RtcIbsCbs.pRedutor` (o mais comum — só existe em compra governamental), `RtcTotalIbsUF.vDifUF`, `RtcTotalIbsMun.vDifMun`, `RtcTotalCbs.vDifCBS`, `RtcInfoIbsCbs.indFinal`. Agora opcionais no domínio, parseados com `optionalNumber`/`optionalText`, e `indFinal` emitido condicionalmente.
- **`xOutInf` movido de `ValoresNFSe` para `InfNFSe`:** no XSD é filho direto de `TCInfNFSe` (após `valores`), não de `TCValoresNFSe` — antes nunca era lido. **Breaking** (acesso passa de `nfse.valores.xOutInf` para `nfse.xOutInf`).
- **Enums incompletos:** `VinculoPrestacao` ganhou `9` (Desconhecido); `TipoDedRed` ganhou `3` (Produção Externa), `4` (Reembolso de despesas), `9` (Profissional parceiro) — valores válidos no XSD que eram rejeitados pela tipagem.
- **`nDPS` sem zero à esquerda:** `REGEX_NDPS` aceitava `0` inicial, mas `TSNumDPS` (`<nDPS>`) exige primeiro dígito 1-9 — apertado para falhar localmente com mensagem clara em vez de rejeição da SEFIN.
- **Novos enums (type-safety) para campos antes `string`:** `TipoEnteGovernamental` (`tpEnteGov`, `TSRTCTpEnteGov`), `TipoReembolsoRepasse` (`tpReeRepRes`, `TSRTCTpReeRepRes`), `TipoChaveDFe` (`tipoChaveDFe`, `TSRTCTipoChaveDFe`) — domínios fechados do XSD agora tipados. **Breaking** para quem atribuía strings arbitrárias a esses campos.
- **`formatDecimal` endurecido:** rejeita `NaN`/`Infinity`, negativos e valores ≥ 1e21 (que `toString()` emitiria em notação científica) com `RuleViolationError` claro, em vez de gerar XML que viola os patterns `TSDec*V2` (não-negativos, sem notação científica).
- **`verAplic` valida o pattern `TSString`:** além do comprimento (1–20), agora rejeita espaço/controle nas pontas e caracteres não-imprimíveis (`[!-ÿ][ -ÿ]*[!-ÿ]|[!-ÿ]`), batendo com `TSVerAplic`.

### Schema oficial + PIS/COFINS (NT SE/CGNFS-e nº 007, em produção desde 2026-02-09)

- **Migração para os schemas oficiais `schemas/1.01/`** — o conjunto curado `schemas/rtc-v1.01/` (≈NT-004) foi removido; o validador WASM passa a ser gerado dos XSDs oficiais. Única deviation: `TSSerieDPS` tinha pattern com `^`/`$` literais (`^0{0,4}\d{1,5}$`), inválido como âncora em XSD 1.0 e rejeitado pelo libxml — corrigido para `0{0,4}\d{1,5}`.
- **`CST` (PIS/COFINS) completo** — antes só `00`–`09` (e `07` rotulado errado como "Tributável da Contribuição"); agora o domínio completo da NT-007 (`00`–`09`, `49`, `50`–`56`, `60`–`67`, `70`–`75`, `98`, `99`), com `07 = Isenta`. **Breaking:** `CST.TributavelDaContribuicao` → `CST.IsentaDaContribuicao`.
- **`TipoRetPisCofins` expandido** — antes só `1`/`2` (`Retido`/`NaoRetido`); agora `0`–`9` com semântica de CSLL. **Breaking:** `TipoRetPisCofins.Retido`/`.NaoRetido` → `.PisCofinsRetidos`/`.PisCofinsNaoRetidos` (+ novos membros).
- **`xDesc` do evento 105102 corrigido** — emitia `"Cancelamento de NFS-e por Substituicao"` (sem acento), rejeitado pela enumeração oficial; agora `"Cancelamento de NFS-e por Substituição"`.

### Consistência da API (relatório de auditoria interno)

Inclui breaking renames pré-1.0 — quem usa os nomes antigos recebe erro de TypeScript apontando o call site.

### Changed (breaking)

- **`cliente.fetchDanfse` → `cliente.consultarDanfse`** (e a função livre `fetchDanfse` → `consultarDanfse`). Unifica as operações de DANFSe em verbos PT (`gerarDanfse` + `consultarDanfse`); remove o conflito PT/EN sobre o mesmo substantivo.
- **`EmitManyOptions` → `EmitLoteOptions`** — unifica o stem `EmitLote*` (método `emitirEmLote`, `EmitLoteResult`, `EmitLoteItem`, `EmitLoteOptions`).
- **`InvalidIdDpsError` → `InvalidDpsIdError`** — corrige a ordem `DpsId` (consistente com `buildDpsId` e os erros `Invalid*ParamError`).
- **`Aliquota.dataInicio`/`dataFim` → `dataInicioVigencia`/`dataFimVigencia`** e **`RegimeEspecial.dataInicio`/`dataFim` → `dataInicioVigencia`/`dataFimVigencia`** — padroniza a nomenclatura de janela de vigência com os outros structs de parâmetros municipais.
- **`Beneficio.tipoBeneficio: string` → `TipoBeneficioMunicipal`** — passa a usar o enum existente (design principle #4).
- **`ServicoInput.cNBS` agora é opcional** e `CServ.cNBS` deixa de ser serializado quando ausente. O XSD local foi ajustado para `minOccurs="0"`: a NT04 declara o elemento sem `minOccurs`, mas a SEFIN não rejeita DPS sem `cNBS`. Alinha o tipo, o builder e o validador (antes contradiziam-se).

### Added

- **Estado terminal `'rollback_failed'` em `substituir`** — quando o rollback automático (101101) falha **permanentemente**, o resultado é `rollback_failed` e nada é persistido no `RetryStore` (modelo "RetryStore = só transientes"). Antes o pendente era gravado mesmo em erro permanente. A máquina passa de 4 para 5 estados.
- **`AMBIENTE_ENDPOINTS` e `parsePfx` exportados** no barrel (`open-nfse`) — antes eram referenciados em exemplos da doc mas não exportados.

### Fixed

- **`pendingEventId` inclui `kind` na chave** (`chave:tipoEvento:kind`) — um cancelamento manual e um rollback de substituição da mesma NFS-e (ambos `101101`) deixam de colidir no `RetryStore` (last-writer-wins descartava um deles silenciosamente).
- **Parsing da resposta de `POST /nfse` centralizado** em `parsePostResponseOrThrow` — elimina três cópias divergentes (mensagem de erro inconsistente entre `emitDpsPronta` / `emitSeguro` / `replayEmission`).
- **Documentação alinhada ao código 0.8.6** — varredura de `nPedRegEvento` (dedup de eventos é `(chave, tipoEvento)`), versão nos cabeçalhos de README/CLAUDE, exemplos que não compilavam (`AMBIENTE_ENDPOINTS`, `parsePfx`, casing de `TipoDocumento`), JSDoc de `getRetryAfterMs` (`Math.ceil`), e hierarquia de erros (subárvore HTTP de 4 níveis).
- **Fidelidade do `NfseClientFake`** — `replayPendingEvents(override?)` retorna `ReplayItem[]`, `consultarDanfse`/`gerarDanfse` com `options`/`strategy`, `fetchByNsu` usa `FetchByNsuParams`.

## [0.8.6] — 2026-05-28

Compatibilidade com **Anexo II SEFIN_ADN v1.00-20251226** (publicado 2025-12-27) — cancelamento e substituição emitiam o `Id` e o corpo de `infPedReg` no formato antigo, que a SEFIN passou a rejeitar em produção com `E1235: Falha no esquema XML do DF-e — The Pattern constraint failed`. O erro vinha disfarçado como `[UNKNOWN]: Corpo de erro sem mensagens reconhecíveis` porque o parser de erro também estava desalinhado com o shape real do envelope.

### Fixed

- **`PRE` Id do `infPedReg` agora tem 59 chars (sem `nPedRegEvento`)** — antes era `PRE` + chave(50) + tipoEvento(6) + nPedRegEvento(3) = 62 chars (`PRE[0-9]{59}`); agora é `PRE` + chave(50) + tipoEvento(6) = 59 chars (`PRE[0-9]{56}`). Cancelamentos em produção pararam de funcionar quando a SEFIN ativou o novo schema.
- **Elemento `<nPedRegEvento>` removido do corpo do `infPedReg`** — o `TCInfPedReg` atualizado não aceita mais o elemento na sequência. Mantê-lo causava a mesma rejeição.
- **`receitaRejectionFromResponseErro` aceita `erro` como array** — o Swagger oficial declara `erro` como objeto único (`MensagemProcessamento`), mas o SEFIN devolve eventos rejeitados com `erro` como array. Sem isso, qualquer rejeição de evento caía no fallback `[UNKNOWN]`. A forma de objeto continua sendo aceita (GETs de NFS-e usam o shape antigo).

### Removed

- **`nPedRegEvento`** removido de `CancelarParams`, `SubstituirParams`, `BuildCancelamentoXmlParams`, `BuildSubstituicaoXmlParams`, `BuildEventoPedidoIdParams`, `PendingEventoCancelamento`, `InfPedRegEvento`. Quem passava esse campo recebe um erro de TypeScript apontando o call site. Pre-1.0 breaking change.
- **`pendingEventId(chaveNfse, tipoEvento, nPedRegEvento)` virou `pendingEventId(chaveNfse, tipoEvento)`** — SEFIN agora deduplica por `(chave + tipoEvento)`.

### Changed

- **`LIB_VERSION` lido em runtime do `package.json`** via `import.meta.url` + `node:fs` — antes era hardcoded e dessincronizava a cada release (bug histórico já chamado em 0.8.3, regredido em 0.8.4/0.8.5). Sem mais drift; `verAplic` no XML reflete a versão real instalada.
- **`schemas/rtc-v1.01/`** atualizado: `TSIdPedRefEvt` agora tem `maxLength=59` e pattern `PRE[0-9]{56}`; `TCInfPedReg` não tem mais `nPedRegEvento` na sequência. `_rtc-schemas.generated.ts` regenerado a partir dos XSDs atualizados.

### Migration

- Chamadas a `cliente.cancelar({ ... nPedRegEvento, ... })` ou `cliente.substituir({ ... nPedRegEvento, ... })`: remova o parâmetro. TS aponta o call site.
- Chamadas a `buildEventoPedidoId({ chaveAcesso, tipoEvento, nPedRegEvento })`: remova o terceiro campo.
- **Pendentes no `RetryStore` salvos antes da 0.8.6**: o XML persistido usa o `Id` de 62 chars e será rejeitado em produção como `E1235`. Limpe esses pendentes antes do upgrade ou aceite a perda — `replayPendingEvents` os marcará como falha permanente.

## [0.8.5] — 2026-05-28

Endurecimento de footguns no builder de DPS. Três regras fiscais que antes só apareciam como rejeição da SEFIN viram erros locais de tempo de build.

### Fixed

- **`buildDps` enviava `xNome` do prestador** quando `EmitenteInput.nome` era preenchido — SEFIN rejeita com "O nome ou razão social do prestador não deve ser informado quando o emitente da DPS for o próprio prestador" (a lib sempre usa `tpEmit='1'`, e nesse cenário a SEFIN preenche `xNome`/endereço a partir do cadastro do CNPJ). O comentário em `buildInfoPrestador` já cobria `end`, mas `xNome` continuava sendo inserido. Agora o builder nunca emite `prest.xNome` nem `prest.end`.

### Added

- **`RuleViolationError('TCRegTrib')` quando `opSimpNac=MeEpp` sem `regApTribSN`** — XSD trata `regApTribSN` como opcional, mas a SEFIN rejeita após round-trip. Fail-fast em `buildDps` evita queimar `nDPS` do counter por uma regra fiscal que dá pra checar offline.
- **`RuleViolationError('aliqIss')` quando `aliqIss` está em `(0, 0.5)`** — quase sempre erro de fração-vs-percentual (`0.025` em vez de `2.5`). Sem a guarda, `(0.025).toFixed(2) === '0.03'` seria aceito pelo XSD (matches `TSDec1V2`) e pela SEFIN — a nota sairia válida com **0,03%** de ISS em vez dos 2,5% pretendidos. `aliqIss === 0` (alíquota zero legítima) continua aceito.

### Removed

- **`EmitenteInput.nome` e `EmitenteInput.endereco`** — campos só servem quando `tpEmit ≠ '1'`, mas a lib sempre usa `tpEmit='1'`. Eram footguns: o type signature sugeria que tinham efeito, e `nome` causava a rejeição descrita acima. Quem preenchia esses campos deve removê-los do call site (o TypeScript apontará). Os dados aparecem no `NFSe` retornado, populados pela SEFIN a partir do cadastro.

### Changed

- **JSDoc de `BuildDpsParams.nDPS` e `EmitirParams.nDPS`**: alerta explícito contra zeros à esquerda (`'1'` e `'00001'` geram `Id`s distintos para o mesmo sequencial).
- **JSDoc de `BuildDpsParams.dCompet`**: removido "truncada em UTC" (default é `new Date()` — hoje — e callers que backdatam `dhEmi` precisam informar `dCompet` explicitamente).
- **JSDoc de `ValoresInput.aliqIss`**: ênfase em "percentual" com exemplo negativo (`NÃO 0.025`) e referência à nova guarda.

### Migration

- Se você passava `nome` ou `endereco` em `emitente`: remova. A SEFIN já preenchia esses dados a partir do cadastro; a única diferença é que agora a tentativa de informá-los falha em compile-time em vez de virar rejeição em runtime.
- Se você usava `opSimpNac=MeEpp`: confirme que `regApTribSN` está preenchido com um valor de `RegimeApuracaoSimplesNacional` (`'1'` Federal+Municipal pelo SN, `'2'` Federal pelo SN + Municipal fora, `'3'` Federal e Municipal fora). Sem ele, `buildDps` agora lança antes da emissão.
- Se você passava `aliqIss` em fração (ex: `0.05` querendo 5%): troque para percentual (`5`). Use `aliqIss=0` para alíquota zero explícita.

## [0.8.4] — 2026-05-27

Correções de conformidade XSD. Auditoria completa dos tipos, enums e serialização contra os schemas RTC v1.01.

### Fixed

- **`buildDps` incluía endereço nacional do prestador** quando `tpEmit='1'` (prestador é o emitente) — SEFIN rejeita esse campo nesse cenário. O builder agora omite `prest.end` (somente via `buildDps`; construção manual de `InfDPS` não é afetada).
- **`ModoPrestacao` labels `'3'` e `'4'` estavam trocados** — `'3'` era `MovimentoTemporarioPF` mas o XSD diz "Presença Comercial no Exterior"; `'4'` era `ConsumoNoExterior` mas é "Movimento Temporário de PF". Corrigido para `PresencaComercialExterior = '3'` e `MovimentoTemporarioPF = '4'`.
- **`TipoEmissao` tinha valor inválido `'3'`** e label errado em `'2'` (`ContingenciaOffline`). O XSD `TSTipoEmissao` só define `'1'` (Normal) e `'2'` (Transcrição de leiaute municipal). Removido `'3'`, renomeado `'2'` para `TranscricaoLeiauteMunicipal`.
- **`AmbienteGerador.Outros = '3'` inválido** para contexto de NFS-e — `TSAmbGeradorNFSe` só aceita `'1'` e `'2'`. Removido. (`'3'` é válido apenas para `TSAmbGeradorEvt`, que já tem enum próprio `AmbienteGeradorEvento`.)
- **`EnderecoSimples` / `EnderObraEvento` modelavam `xs:choice` como dois opcionais** — permitia `CEP` e `endExt` simultaneamente, ou nenhum dos dois. Agora são discriminated unions (`EnderecoSimplesLocalidade`, `EnderObraEventoLocalidade`).
- **`EnderecoSimples` emitia `cPais` dentro de `endExt`** — `TCEnderExtSimples` não tem esse campo (só `TCEnderExt` tem). Novo tipo `EnderecoExteriorSimples` sem `cPais`.
- **`BeneficioMunicipal` modelava `vRedBCBM` / `pRedBCBM` como opcionais independentes** — XSD é `xs:choice` (no máximo um). Agora é union type.
- **`formatDate` usava UTC enquanto `formatDateTime` usava BRT** — `dCompet` podia sair como o dia seguinte quando emitido após 21h BRT (00h+ UTC). Ambos agora usam BRT via helper compartilhado `toBrt`.

### Changed

- **Novos tipos exportados**: `EnderecoSimplesLocalidade`, `EnderObraEventoLocalidade`, `EnderecoExteriorSimples`.

## [0.8.3] — 2026-05-27

### Fixed

- **`buildDpsId` usava dígito de tipo de inscrição invertido** — CNPJ gerava `1` e CPF gerava `2`, quando o correto (confirmado por XMLs reais da Produção Restrita) é CNPJ = `2`, CPF = `1`. Causava rejeição E0004 ("Conteúdo do identificador informado na DPS difere da concatenação dos campos correspondentes") em toda emissão via `buildDps`.
- **Parsing de erros SEFIN ignorava PascalCase** — o SEFIN Nacional retorna `Codigo`/`Descricao` (PascalCase) em itens de `erros`, mas `receitaRejectionFromPostError`, `receitaRejectionFromResponseErro` e `normalizeAlerta` só liam `codigo`/`descricao` (camelCase). Resultado: rejeições legítimas caíam no fallback genérico "Corpo de erro sem mensagens reconhecíveis" em vez de produzir `ReceitaRejectionError` tipado com código e descrição corretos.
- **`version.ts` desatualizado** — `LIB_VERSION` estava preso em `0.7.3` desde a v0.8.0, fazendo `verAplic` no XML da DPS sair como `open-nfse/0.7.3` em vez da versão real.

## [0.8.2] — 2026-05-27

### Fixed

- **Fallback de erro agora inclui o corpo original do SEFIN** no `JSON.stringify` quando nenhuma mensagem é reconhecida — facilita diagnóstico de formatos inesperados.

## [0.8.1] — 2026-05-27

### Fixed

- **`buildDps` agora aceita `pTotTribSN`** em `ValoresInput`. Contribuintes do Simples Nacional não conseguiam informar a alíquota aproximada via builder — o campo era ignorado e `indTotTrib: '0'` era sempre aplicado. Agora `valores: { vServ: 1500, pTotTribSN: 6 }` gera `{ pTotTribSN: 6 }` no `totTrib` da DPS.

## [0.8.0] — 2026-05-12

429-aware retry pipeline com `RetryPolicy` pluggable. Emissões e eventos que recebem rate-limit agora persistem no `RetryStore` e são retentados automaticamente, respeitando o cabeçalho `Retry-After` e máximos defensivos. Nenhuma quebra de API pública.

### Added

- **`TooManyRequestsError` (HTTP 429)** tipado, com `getRetryAfterMs()` na classe pai `HttpStatusError` que lê o cabeçalho `Retry-After` em ambas as formas RFC 7231 (delta-seconds ou HTTP-date). Aceita também segundos decimais (`12.5` → 12s) como tolerância a desvios comuns de servidores.
- **`RetryPolicy`** — interface pluggable que decide *quando* um erro transiente deve ser retentado. Default `createDefaultRetryPolicy()` respeita `Retry-After`, com fallback de 60s para 429/503 sem header e cap de 1h para valores absurdos. Recebe opcionalmente um `RetryContext` com `attempt` e `firstAttemptAt` — permite policies customizadas implementarem backoff exponencial / linear / com jitter baseado em histórico.
- **`RetryContext`** — interface com `attempt: number` (tentativas até agora, ≥1) e `firstAttemptAt: Date` (primeira persistência). Passada ao `computeNotBefore` em todos os caminhos internos.
- **Campos opcionais `notBefore?: Date` e `attempts?: number`** em `PendingBase`. `replayPendingEvents` pula entradas com `notBefore > now`, incrementa `attempts` a cada replay transiente, e passa o contador ao `RetryPolicy`.
- **`retryPolicy?: RetryPolicy`** em `NfseClientConfig` para customização global do cliente. Sempre embrulhada por um wrapper defensivo internamente — exceções em `computeNotBefore` são capturadas, logadas como `warn`, e o `notBefore` cai para `undefined`. Garante que uma policy customizada com bug não mascare o erro fiscal original.

### Changed

- **`defaultIsTransient` agora classifica `TooManyRequestsError` como transiente** — emissões e eventos que recebem 429 viram `status: 'retry_pending'` em vez de lançar erro.
- **Arquivos movidos**: `src/eventos/retry-store.ts` → `src/retry/store.ts` e `src/eventos/classify-error.ts` → `src/retry/transient.ts`. Re-exports públicos preservados em `open-nfse`.

### Fixed

- **Eventos persistidos no `RetryStore` agora carregam XML assinado** (bug pré-existente desde 0.7.2). `cancelar()` / `substituir()` antes guardavam o XML pré-assinatura como `xmlAssinado` quando o POST falhava transitoriamente; o `replayPendingEvents` então enviava XML sem `<Signature>` ao SEFIN com `xmlJaAssinado: true`, levando à rejeição imediata e à perda do evento (entrada deletada como falha permanente). O fluxo de emissão (`emitir`) sempre persistiu assinado e não foi afetado. Tornou-se urgente em 0.8.0 porque 429 agora roteia pelo mesmo pipeline.
- **`replayPendingEvents` resgata entradas legadas sem `<Signature>`** — detecta XML não-assinado de eventos persistidos por 0.7.2/0.7.3 (pré-fix), re-assina com o certificado configurado antes de fazer o POST, e emite um `logger.warn` com a `id` da entrada para que o consumidor saiba que tinha dado legado. Sem isso, usuários atualizando de 0.7.x perderiam eventos pendentes silenciosamente no primeiro replay pós-upgrade.
- **`getRetryAfterMs()` arredonda decimais para cima** (Math.ceil) em vez de truncar. Servidores que enviam `Retry-After: 1.5` provavelmente querem dizer "no mínimo 1,5s"; arredondar para cima (2s) é mais conservador do que truncar para 1s, e em uma API fiscal a chance de re-trigger 429 por sub-wait é pior do que esperar 500ms a mais.

### Migration

- Consumidores usando `createInMemoryRetryStore()` ou a interface `RetryStore` em código próprio: nenhuma mudança necessária. O novo campo `notBefore` é opcional.
- Consumidores com store em banco: adicione coluna `not_before TIMESTAMP NULL` (ou equivalente). Linhas existentes ficam com `NULL` → elegíveis imediatamente no próximo sweep, comportamento idêntico ao anterior.
- **Configure um `retryStore` se ainda não tiver feito.** Antes desta versão, um 429 lançava `HttpStatusError(429)` direto pro caller. Agora 429 é classificado como transiente: se não houver `retryStore` configurado, a lib lança `MissingRetryStoreError` em vez de devolver `retry_pending`. Sem `retryStore` o `nDPS` ainda é consumido — então rodar emissão em produção sem store deixou de ser uma opção segura.
- **Remova retry loops próprios em volta de `emitir()` para 429 / 5xx.** Cada `emitir()` consome um `nDPS` antes do POST; um wrapper externo que recapta e retenta queima números da série e cria buracos permanentes no sequencial. A lib já persiste o pendente no `RetryStore` e dedupica server-side via `infDPS.Id` — use `replayPendingEvents()` (tipicamente num cron a cada 1–5 min) para retomar.

## [0.7.3] — 2026-04-20

Hardening pós-review. Tipagem mais precisa para eventos, enforcement local de regras que só apareciam no servidor. Nenhuma quebra de API pública.

### Added

- **`TipoEventoNfse`** ganhou `EventoSistemico467201` e `EventoSistemico907201` — dois códigos declarados no enum OpenAPI de `GET /nfse/{chave}/eventos/{tipoEvento}/{numSeqEvento}` mas não presentes no `TSTipoEvento` da XSD. Parser cai no fallback `unknown` ao recebê-los (shape interno não publicada).
- **Enums para justificativas e motivos de evento** — antes tratados como `string` livre no parser:
  - `JustificativaAnaliseFiscalCancelamento` (evento 101103: `1`/`2`/`9`)
  - `JustificativaAnaliseFiscalCancelamentoDeferido` (evento 105104: `1`)
  - `JustificativaAnaliseFiscalCancelamentoIndeferido` (evento 105105: `1`/`2`)
  - `MotivoRejeicaoNfse` (eventos 202205/203206/204207, em `infRej.cMotivo`: `1`..`5`/`9`)
- **`src/version.ts`** — exporta `LIB_VERSION` e `DEFAULT_VER_APLIC`, usados pelos builders. Bumpado junto com `package.json` no release.

### Changed

- **`verAplic` default dinâmico** — `buildDps` e `buildCancelamentoXml`/`buildSubstituicaoXml` agora emitem `open-nfse/<versão-corrente>` ao invés do legacy hardcoded `open-nfse/0.2`. Builders também enforçam `TSVerAplic` maxLength=20 localmente, lançando `RuleViolationError` com rule `TSVerAplic` antes do wire.
- **`TSMotivo` minLength=15 enforçado localmente** em `cancelar` e `substituir`. `xMotivo` com menos de 15 caracteres agora lança `RuleViolationError` com rule `TSMotivo` — evita round-trip + rejeição server-side. Anteriormente só o check E0078 (não-vazio) rodava.
- **`parseEventoXml` typing**: campos `cMotivo` agora retornam tipos enum específicos ao invés de `string` livre. Consumidores que narrow via `detalhe.e202205.infRej.cMotivo` ganham exhaustividade em switch statements.

### Removed

- **Dead code path em `parse-event.ts`** — o primeiro fallback loop que iterava `EVENTO_ELEMENT_TO_TIPO` era unreachable (todos os 16 tipos já são capturados por `if` blocks tipados acima). O verdadeiro fallback (pattern `/^e\d{6}$/`) continua em vigor para variantes futuras.

### Docs

- **Scope fence** — `CLAUDE.md` e `README.md` agora marcam `POST /decisao-judicial/nfse` como out-of-scope (backs the Emissor Público Web UI per Guia v1.2 §4.3, não é uma API de contribuinte). README ganhou seção "Backlog" para os dois endpoints ainda worth-wrapping antes de 1.0.

### Tests

- Regression para `TSMotivo` minLength=15 em `cancelar`/`substituir`.
- Regression para os novos enums em `parse-event.test.ts` (confirmação/rejeição/ofício).
- Existing tests com `xMotivo` curtos (< 15 chars) atualizados para passar o novo gate.

## [0.7.2] — 2026-04-20

Correções guiadas pela auditoria v1.2 contra o Manual do Contribuinte + XSDs RTC v1.01. Cobertura de eventos completa, classificação de erros mais precisa, dois endpoints novos para reconciliação, sem quebra de API pública.

### Added

- **Cobertura completa de tipos de evento no parser.** `TipoEventoNfse` agora tem as 16 entradas do `TSTipoEvento` (era só 5). `parseEventoXml` parseia todos os tipos definidos em `tiposEventos_v1.01.xsd`: cancelamento (101101, 105102), análise fiscal (101103, 105104, 105105), confirmações P/T/I e tácita (202201, 203202, 204203, 205204), rejeições P/T/I (202205, 203206, 204207), anulação de rejeição (205208), e eventos por ofício (305101, 305102, 305103). `DetalheEvento` ganhou uma variante fallback `{ unknown: { elementName, tipoEvento, raw } }` para tipos futuros. **Antes:** `fetchByNsu` quebraria ao distribuir qualquer evento fora de 101101/105102 — a nota do prestador ficava invisível quando o tomador confirmava.
- **`NfseClient.fetchDpsStatus(idDps)`** e **`NfseClient.existsDpsStatus(idDps)`** — wrappers para `GET /dps/{id}` e `HEAD /dps/{id}`. Uso primário: reconciliação pós-timeout. Quando um `emitir()` não retornou e você persistiu o `idDps`, essas chamadas revelam se a Receita chegou a gerar a NFS-e — evita reemissão duplicada.
- **`validatePedRegEventoXml(xml)`** e **`validateEventoXml(xml)`** — valida pedRegEvento / evento contra os XSDs correspondentes. Paridade com `validateDpsXml`.
- **`RuleViolationError`** — classe concreta para violações de regra de negócio locais (Manual v1.2 / Anexo I), com campo `rule` opcional (e.g., `'E0078'`). Herda de `ValidationError`.
- **`InvalidIdDpsError`** — separado de `InvalidDpsIdParamError` (que cobre params do `buildDpsId`). Usado quando o `idDps` completo está fora do pattern `DPS\d{42}`.
- **`InfoEventoRejeicao` e `InfoEventoAnulacaoRejeicao`** — types exportados para narrow dos eventos de rejeição (202205/203206/204207/205208).
- **`HttpClient.head(path)`** — método para requests HEAD, usado por `existsDpsStatus`.

### Changed

- **`defaultIsTransient` agora classifica `E1217` e `E1206` como transientes.** Per Anexo I: `E1217` ("Serviço paralisado para manutenção") e `E1206` ("Certificado de Transmissão — Erro de acesso a LCR") são os únicos dois códigos de rejeição que são genuinamente intermitentes — antes iam para o caller como falha dura, agora vão para o `RetryStore` e são retentados pelo cron.
- **Pré-check de `cMotivo=99` em `cancelar()` e `substituir()`** (rule E0078). Se `cMotivo=99` com `xMotivo` ausente ou whitespace-only, lança `RuleViolationError` antes de ir para a rede — evita queima de `nDPS` num emit que seria rejeitado pelo SEFIN.

### Fixed

- `parseEventoXml` lançava `InvalidXmlError('evento sem detalhe reconhecido')` em qualquer tipo de evento diferente de 101101/105102, quebrando `fetchByNsu` para NFS-e onde o tomador confirmou ou rejeitou a nota.

### Tests

- Testes para cada novo tipo de evento parseado (confirmação, rejeição, ofício, fallback unknown).
- Testes para classificação transiente de `E1217`/`E1206`.
- Testes para pré-check E0078 em `cancelar` e `substituir`.
- Testes validando XSD contra DPS assinada (regression guard para xml-crypto) e contra pedRegEvento assinado (101101 e 105102).
- Testes para `fetchDpsStatus` (happy path + validação de formato do idDps).

### Docs

- `docs/guide/consultar.md` — nota sobre **NSU ser por município-ator** (Anexo IV): a mesma NFS-e gera múltiplos NSUs, CNPJ matriz não vê eventos roteados para filial.
- `docs/guide/substituir-cancelar.md` — regras de prazo municipal (E0050/E0822), precheck E0078, seção sobre transient codes E1217/E1206.
- `docs/guide/parametros.md` — avisos de cache curta para município suspenso (E2003/E2004) e IM potencialmente revogada (E0023/E0025).
- `docs/guide/emitir.md` — nota sobre IBS/CBS só a partir de `dCompet ≥ 2026-01-01` (E0850); seção "Reconciliação pós-timeout" com `fetchDpsStatus` e `existsDpsStatus`.
- `docs/guide/erros.md` — hierarquia atualizada com `InvalidIdDpsError` + `RuleViolationError`; seção explícita sobre o classificador transiente/permanente.
- `README.md` — seção "Escopo explícito" listando o que é suportado, o que é out-of-scope (CNC, decisão judicial, emissão de eventos não-cancelamento, POSTs admin de parâmetros).

## [0.7.1] — 2026-04-17

Endurecimento pós-auditoria interna (race conditions, validação de input, caps defensivos) + reescrita completa da documentação. Nenhuma quebra de API pública.

### Added

- `ClientClosedError` exportado da raiz — lançado quando qualquer método é chamado em um `NfseClient` após `close()`. Cliente é single-shot; instancie um novo para reconectar.
- `NfseClient` agora é **race-safe** na primeira chamada: `ensureState()` cacheia o promise em voo, evitando que chamadas concorrentes construam dois `Agent` mTLS e vazem o primeiro.
- `close()` agora é **idempotente** e **mid-flight-safe**: chamar durante um `ensureState()` em voo dispara `ClientClosedError` e libera o dispatcher recém-construído sem vazar.
- **Reescrita completa da documentação**: nova landing `docs/index.md` sem hero, novo `api-cheatsheet.md` (1 linha por API pública, 222 linhas), sidebar com seção "Referência". Guides compactados: `principios.md` −68%, `erros.md` −50%, `substituir-cancelar.md` −53%, `emitir.md` −43%, `integracao.md` −42%. README cortado de 312 → 137 linhas.

### Changed

- **`NfseClient.gerarDanfse('auto')`** restringiu o fallback para local apenas em erros transientes (`NetworkError`, `TimeoutError`, `ServerError`/5xx). Erros permanentes (`ForbiddenError`, `UnauthorizedError`, `NotFoundError`, `InvalidChaveAcessoError`) agora **propagam** — antes um cert expirado, CNPJ sem permissão ou chave inexistente era mascarado por um PDF local degradado, escondendo o problema real.

### Fixed

- `NfseClient.fetchDanfse(chave)` agora valida `/^\d{50}$/` e lança `InvalidChaveAcessoError` antes de tocar a rede, espelhando o comportamento de `fetchByChave`. Anteriormente qualquer string era passada ao ADN.
- `fetchByNsu` agora lança `NetworkError` quando o corpo do response 400/404 não traz o campo `StatusProcessamento` — protege contra proxy/WAF na frente do ADN respondendo com payload genérico, que antes era silenciosamente parseado como "nenhum documento".
- HTTP client passou a ler o response body em chunks e aborta se passar de **10 MB** — proteção contra proxies mal configurados devolvendo HTML/JSON gigantes.
- Descompressão GZip agora usa `maxOutputLength: 50 MB` — defesa contra gzip-bomb (e.g. 1 KB → 1 GB) em responses corrompidas.

### Docs

- `docs/guide/erros.md`: `ClientClosedError` adicionado à hierarquia.
- `docs/guide/principios.md`: hierarquia de erros atualizada.
- `docs/guide/danfse.md`: warning explícito sobre quais erros sobem vs. caem para local no modo `'auto'`.
- `docs/guide/consultar.md`: nota sobre a guarda de `StatusProcessamento` no ADN.
- `docs/guide/integracao.md`: caps de 10 MB / 50 MB documentados em "Considerações de produção".
- Regressions tests cobrindo: fechamento idempotente, `ClientClosedError` pós-close, race de `ensureState`, validação de chave em `fetchDanfse`, fallback narrow em `gerarDanfse('auto')`.

## [0.7.0] — 2026-04-17

DANFSe — PDF do documento fiscal auxiliar, com modo **online-first + fallback local**. Último feature antes da fase de estabilização pré-1.0.

### Added

- `NfseClient.gerarDanfse(nfse, options?)` — default tenta o PDF oficial do ADN e cai pro renderer local em qualquer falha. Log `danfse.online.fallback` no logger para rastreabilidade.
- `options.strategy: 'auto' | 'online' | 'local'` — controla o comportamento:
  - `auto` (default): online com fallback local
  - `online`: só ADN, lança se falhar
  - `local`: só renderer local, zero rede
- `NfseClient.fetchDanfse(chave)` — baixa o PDF oficial direto. Sem fallback.
- `gerarDanfse(nfse, options?)` standalone — função pura, reexportada da raiz. Útil pra regerar DANFSe a partir de XML persistido.
- **`HttpClient.getPdf(path)`** — novo método para GETs binários (bypass do `JSON.parse`). Mantém mTLS, timeout, `acceptedStatuses`.
- `GerarDanfseOptions`: `urlConsultaPublica`, `ambiente`, `observacoes` — aplicam no modo local.

### Layout do PDF local

A4 portrait, uma página:
- Cabeçalho com chave + nº NFS-e + protocolo
- Prestador + tomador (ou "não identificado") com endereços formatados
- Descrição do serviço (cTribNac, cNBS, cTribMun)
- Valores (ISS, retenções, IBS/CBS quando presente) com **valor líquido em destaque**
- QR Code + URL para o portal público de consulta
- Watermark **HOMOLOGAÇÃO** vermelho translúcido quando `ambiente: ProducaoRestrita`
- Autorização: chave formatada, cStat, dhProc, verAplic, nDFSe

### Fake

- `NfseClientFake.gerarDanfse(nfse)` — gera PDF local (mesma lib, mesmo layout). Útil pra snapshot tests.
- `NfseClientFake.fetchDanfse(chave)` — se a chave foi seedada, renderiza localmente; senão retorna um PDF dummy `%PDF-1.4\nFake DANFSe for {chave}\n%%EOF\n` — facilita asserções sobre chamadas sem comparar bytes.

### Dependencies

- `+ pdfkit ^0.18` (runtime) — geração de PDF
- `+ qrcode ^1.5` (runtime) — QR code
- `+ @types/pdfkit` + `@types/qrcode` (dev)

### Shipped

- **326 testes** (era 321). 5 novos cobrindo: PDF válido com magic bytes, título no /Info dict, opções `observacoes`/`ambiente`/`urlConsultaPublica`.
- Nova página [docs/guide/danfse.md](https://fm-s.github.io/open-nfse/guide/danfse).

### Trade-offs

- **Layout local não é pixel-perfect** com o template oficial. Cobre todos os campos obrigatórios mas margens/tipografia diferem. Pra fidelidade total, use `strategy: 'online'`.
- **Sem logo/brasão** — a lib não carrega ativos visuais. Consumers que queiram marca própria geram PDF próprio a partir do XML.
- **Fontes Helvetica built-in** — universal mas genéricas. Fontes custom ficam para melhoria futura.

[0.7.0]: https://github.com/fm-s/open-nfse/compare/v0.6.0...v0.7.0

## [0.6.0] — 2026-04-17

`NfseClientFake` — dublê em memória para consumidores testarem seus serviços sem abrir conexão com SEFIN/ADN.

### Added

- **`open-nfse/testing` subpath** — `import { NfseClientFake, type NfseClientLike } from 'open-nfse/testing'`.
- `NfseClientFake` com **mesma superfície pública** de `NfseClient`: fetchByChave, fetchByNsu, emitir, emitirDpsPronta, emitirEmLote, cancelar, substituir, replayPendingEvents, consultar* (6 métodos), close.
- `fake.seed.*` API fluente para pré-popular estado:
  - `seed.nfse(chave, result)`
  - `seed.dfe(documentos[])`
  - `seed.aliquota/historicoAliquotas/beneficio/convenio/regimesEspeciais/retencoes(...)`
- `fake.failNextEmit({ kind: 'rejection'|'transient', ... })` e `failNextCancel(...)` — programa uma falha que é **consumida** pela próxima chamada relevante.
- `fake.reset()` — limpa todo estado (seeds + failures + emissões/eventos registrados).
- **Getters de introspecção** (read-only): `emittedChaves`, `cancelledChaves`, `substituidas`, `eventosRegistrados` — para assertions nos testes.
- `synthChaveAcesso(sequential, cnpj)` e `synthNfse(dps, chave, ambiente)` — helpers de síntese expostos caso o consumidor queira compor resultados customizados.
- `NfseClientLike = NfseClient | NfseClientFake` — tipo para suas dependências.
- Nova página [docs/guide/testing.md](https://fm-s.github.io/open-nfse/guide/testing).

### Shipped

- **321 testes** (era 304). 17 novos cobrindo: emit (ok/rejection/transient/dryRun/counter increment), fetchByChave (seeded/404/malformed), fetchByNsu (empty/seeded), cancelar (ok/rejection), substituir (state tracking), parâmetros seeded, `reset()`.

### Limitações deliberadas

- **Não valida XMLDSig** na NFS-e sintetizada (valores `FAKE_*`).
- `replayPendingEvents()` retorna `[]` — para testar replay de verdade use `NfseClient` + `MockAgent` de undici.
- `failNextCancel({kind:'transient'})` lança `TimeoutError` direto (não persiste em store).

Esses limites são intencionais — o fake é para testar **o código do consumidor**, não o fluxo interno de retry da lib.

[0.6.0]: https://github.com/fm-s/open-nfse/compare/v0.5.0...v0.6.0

## [0.5.0] — 2026-04-17

Parâmetros municipais — cliente tipado para a API `/parametrizacao` do ADN com cache pluggable. Fecha o lado de leitura: emit + consulta de NFS-e + distribuição de DF-e + parâmetros.

### Added

- `NfseClient.consultarAliquota(codMunicipio, codServico, competencia)` — alíquota vigente.
- `NfseClient.consultarHistoricoAliquotas(codMunicipio, codServico)` — histórico completo (passado + futuro).
- `NfseClient.consultarBeneficio(codMunicipio, numeroBeneficio, competencia)` — benefício fiscal (imunidade, redução de BC, alíquota diferenciada).
- `NfseClient.consultarConvenio(codMunicipio)` — status do convênio + emissor nacional + MAN.
- `NfseClient.consultarRegimesEspeciais(codMunicipio, codServico, competencia)` — Simples Nacional / MEI / Sociedade profissional / etc.
- `NfseClient.consultarRetencoes(codMunicipio, competencia)` — configuração de retenções (art. 6º LC 116 + municipais).
- `ParametrosCache` interface pluggable + `createInMemoryParametrosCache()` default.
- `NfseClientConfig.parametrosCache` — override com Redis/Memcached/etc.
- `ConsultaOptions` — `useCache?`, `ttlMs?`, `cache?` per-call overrides.
- `DEFAULT_TTL_MS` — TTLs sensatos por tipo de consulta (6h alíquota, 24h histórico, 1h benefício, 12h regimes/retenções, 24h convênio).
- Novos tipos tipados: `Aliquota`, `Beneficio`, `BeneficioServico`, `BeneficioInscricao`, `ParametrosConvenio`, `RegimeEspecial`, `Retencoes` + mais.

### Shipped

- 304 testes (era 290). Novos 14: cache (memory + TTL expiry) + fetch functions (cada endpoint cobrindo happy path, 404 com body, cache hit, override de competência Date vs string).
- Nova página de guia [docs/guide/parametros.md](https://fm-s.github.io/open-nfse/guide/parametros).

### Notes

- O ADN retorna `TipoAmbiente` como **integer** aqui (diferente de ADN Contribuintes que usa string). Normalizado em `1|2` no tipo público.
- `TipoConvenio` tem um campo ruim no wire (`tipoConvenioDeserializationSetter`) — normalizado para `tipoConvenio` no DTO público.
- Apenas os endpoints GET foram expostos. Os POST de mutação de parâmetros são usados por prefeituras, não por contribuintes — fora do escopo.

[0.5.0]: https://github.com/fm-s/open-nfse/compare/v0.4.0...v0.5.0

## [0.4.0] — 2026-04-17

Emissão segura com `DpsCounter` + tratamento transiente via `RetryStore`. Garante que uma DPS quebrada nunca queima um número da série, e que falhas de rede ficam persistidas para replay idempotente.

### Added

- `DpsCounter` interface + `createInMemoryDpsCounter()` default + `MissingDpsCounterError`. Contrato atômico (`UPDATE ... RETURNING` ou equivalente) para gerar `nDPS`. Schema SQL de backing em [docs/guide/integracao.md](https://fm-s.github.io/open-nfse/guide/integracao).
- `NfseClient.emitir(params)` **com nova semântica**: recebe `EmitirParams` (BuildDpsParams sem `nDPS`). Fluxo: validações offline (CPF/CNPJ → XSD → CEP) → `counter.next()` → build+sign+POST → resultado discriminado.
- `NfseClient.cancelar(params)` **alinhado com `emitir`**: retorna `CancelarResult` discriminado. Transientes vão pro `RetryStore` (`status: 'retry_pending'`), rejeições permanentes lançam `ReceitaRejectionError`. `PendingEventKind` ganha `'cancelamento_simples'`. Antes qualquer falha virava throw — agora falhas de rede/5xx persistem para replay idempotente.
- `EmitirResult` — discriminated union `{ status: 'ok', nfse } | { status: 'retry_pending', pending }`. Erros permanentes lançam; transientes viram `retry_pending` persistido no `RetryStore`.
- `PendingEvent` agora é union discriminado sobre `kind`: `'emission' | 'cancelamento_por_substituicao' | 'rollback_cancelamento'`. Emissões pendentes guardam `idDps`, `emitenteCnpj`, `serie`, `nDPS` + XML assinado.
- `replayPendingEvents` roteia por `kind`: emissões vão pra `/nfse`, eventos pra `/nfse/{chave}/eventos`. SEFIN deduplica via `infDPS.Id` (emissão) ou `{chave, tipoEvento, nPedReg}` (evento) — replay é sempre idempotente.
- `pendingEmissionId(idDps)` + `isPendingEmission` / `isPendingEventoCancelamento` type guards.
- `ReplayItem` ganha variante `'success_emission'` para replay de emissões bem-sucedidas.
- `NfseClientConfig.dpsCounter` — obrigatório para usar `emitir(params)` (escape hatch `emitirDpsPronta(dps)` preservado).

### Changed — Breaking

- **`NfseClient.emitir` assinatura mudou**: `emitir(dps: DPS)` → `emitir(params: EmitirParams)`. Recebe params de alto nível (estilo `buildDps`), não uma `DPS` pré-montada.
- **Retorno mudou** — `emitir` e `cancelar` agora retornam `{ status: 'ok', ... } | { status: 'retry_pending', ... }`. Rejeições permanentes ainda lançam. Migre:
  ```ts
  // v0.3:
  const r = await cliente.cancelar({...});
  r.evento.infEvento...
  // v0.4:
  const r = await cliente.cancelar({...});
  if (r.status === 'ok') r.evento.evento.infEvento...
  ```
- **Método antigo renomeado**: `emitirDpsPronta(dps)` preserva 100% da semântica anterior para quem já pré-monta a DPS. Migre assim:
  ```ts
  // v0.3:
  await cliente.emitir(dps);
  // v0.4:
  await cliente.emitirDpsPronta(dps);  // mesma semântica
  // ou o novo fluxo:
  await cliente.emitir(params);         // usa DpsCounter + RetryStore
  ```
- **`PendingEvent.xmlPedidoAssinado` → `xmlAssinado`** — renomeado para refletir que agora é compartilhado entre emissões e eventos.
- **`PendingEvent` é union discriminado** — `chaveNfse`/`tipoEvento`/`nPedRegEvento` só existem em itens de evento (não em emissões). Use `isPendingEmission`/`isPendingEventoCancelamento` para narrow.

### Não-breaking

- **`emitirEmLote` inalterado** — ainda recebe `DPS[]` e delega a `emitirDpsPronta`.
- Todos os exemplos em `examples/` seguem funcionando (usam `emitirDpsPronta` internamente via `emitirEmLote`).

### Shipped

- **288 testes** (era 277). Nova cobertura: `DpsCounter` (memória), `emitSeguro` com 10 cenários discriminando cada estado (ok, retry_pending transient, throw permanent, dryRun sem queimar número, counter chamado só após validações).
- Site de docs atualizado (breve — ver PR seguinte).

[Unreleased]: https://github.com/fm-s/open-nfse/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/fm-s/open-nfse/compare/v0.3.0...v0.4.0

## [0.3.0] — 2026-04-17

Eventos (cancelamento + substituição) com compensação automática e persistência pluggable de pendentes. Mais: validações pré-envio (XSD + CPF/CNPJ + CEP), `buildDps` ergonômico, site de documentação (VitePress + TypeDoc) para GitHub Pages.

### Added

- `NfseClient.cancelar(params)` — evento 101101. Constrói `<pedRegEvento>`, assina, gzip+b64, POSTa em `/nfse/{chave}/eventos`, parseia `<evento>` retornado. Lança `ReceitaRejectionError` em rejeição.
- `NfseClient.substituir(params)` — emite a nova DPS (com `<subst>` auto-preenchido) e cancela a original via 105102. Retorna `SubstituirResult` discriminado com 4 estados: `ok`, `retry_pending`, `rolled_back`, `rollback_pending`. Lança apenas na falha do step 1 (emit).
- `NfseClient.replayPendingEvents(store?)` — cron-friendly: itera o `RetryStore`, re-POSTa cada pendente (SEFIN deduplica via `{chave, tipoEvento, nPedRegEvento}`), remove em sucesso, mantém em falha transiente, remove + reporta em falha permanente.
- `RetryStore` interface + `createInMemoryRetryStore()` default. Backend de produção é responsabilidade do consumidor; exemplo PostgreSQL em [`docs/guide/integracao.md`](https://fm-s.github.io/open-nfse/guide/integracao).
- `buildCancelamentoXml`, `buildSubstituicaoXml` — construtores de `<pedRegEvento>` para 101101 e 105102. Expostos para uso standalone.
- `buildEventoPedidoId` — ID do pedido (`PRE[0-9]{59}` per `TSIdPedRefEvt`).
- `signPedRegEventoXml` — assina eventos; compartilha `signXmlElement` (genérico, refatorado de `signDpsXml`) em `src/xml/sign.ts`.
- `parseEventoXml` + `postEvento` — parsing e wiring HTTP para eventos.
- `buildDps(params)` — helper ergonômico que constrói uma `DPS` completa a partir de ~10 campos semânticos (emitente, serie/nDPS, servico, valores, tomador opcional). Preenche todo o boilerplate RTC v1.01 com defaults razoáveis.
- `validateDpsXml(xml)` — validação XSD local (RTC v1.01, via `xmllint-wasm`). Lança `XsdValidationError` com `violations[]` carrying `message` + `line`. `scripts/generate-schemas.mjs` inlina os 10 XSDs em `src/nfse/_rtc-schemas.generated.ts` para empacotamento no npm tarball.
- `validateCpf(cpf)` / `validateCnpj(cnpj)` — dígito verificador (algoritmo oficial da Receita). Typed `InvalidCpfError` / `InvalidCnpjError` com `reason: 'format' | 'check_digit' | 'known_invalid'`.
- `createViaCepValidator({ cache?, timeoutMs?, dispatcher? })` + `CepValidator` interface — lookup de CEP contra ViaCEP por default, com cache em memória e provider pluggable (BrasilAPI, banco local, mock). Typed `InvalidCepError` com `reason: 'format' | 'not_found' | 'api_unavailable'`.
- `collectCepsFromDps` / `collectIdentifiersFromDps` — extratores que caminham pela DPS e retornam todos os CEPs / CNPJ / CPF (para dashboards e pre-checks).
- `EmitOptions.skipValidation` / `skipCepValidation` / `skipCpfCnpjValidation` + `EmitOptions.cepValidator` override. Validações são **opt-out**: ligadas por default, surfam falhas locais antes do round-trip com a Receita.
- `NfseClientConfig.cepValidator` e `NfseClientConfig.retryStore` — defaults no nível do cliente.
- **Novos enums**: `TipoEventoNfse`, `AmbienteGeradorEvento`, `JustificativaCancelamento`.
- **Site de documentação** em [`fm-s.github.io/open-nfse`](https://fm-s.github.io/open-nfse/). VitePress + TypeDoc + GH Actions deploy automático. 10 guias escritos + API reference auto-gerada.

### Changed

- **Mudança de comportamento em `buildDpsXml`**: `dhEmi` agora é emitido em horário de Brasília (`-03:00`) sem milissegundos, conforme `TSDateTimeUTC` pattern. Antes era `Z` com `.000`, o que a RTC rejeita. Descoberto pela nova validação XSD.
- `signDpsXml` agora delega para `signXmlElement` (genérico) em `src/xml/sign.ts`. Comportamento idêntico; `DpsAlreadySignedError` preservado para back-compat. O mesmo signer atende eventos via `signPedRegEventoXml`.
- `ensureState()` do `NfseClient` carrega o certificado mesmo quando dispatcher é injetado — assinatura de DPS/evento precisa do par key/cert independentemente do transporte.
- **Removed**: `ROADMAP.md` — roadmap agora fica no [site de docs](https://fm-s.github.io/open-nfse/) e no CHANGELOG.

### Dependencies

- `+ xmllint-wasm ^5.2.0` (runtime) — validação XSD.
- `+ vitepress ^1.6.4` (dev) — site de docs.
- `+ typedoc ^0.28.19`, `typedoc-plugin-markdown ^4.11.0`, `typedoc-vitepress-theme ^1.1.2` (dev) — API reference.

### Shipped

- **277 testes** (era 192). Nova cobertura: event-id, event XML builder, event parser, RetryStore in-memory, 4-state `substituir` machine (todas as ramificações via MockAgent), CEP validator, CPF/CNPJ DV, XSD validator.
- **9 arquivos novos** em `src/eventos/` (ID, builder, signer, parser, post, retry-store, classify-error, cancelar com substituir, testes).
- **Guias**: `docs/guide/` cobre introdução, getting-started, princípios, consultar, emitir, substituir-cancelar, validações, integração (schema SQL completo), erros, ambientes.
- Exemplo atualizado em `examples/emit-nfse/` usando `buildDps`.

### Not yet implemented (roadmap)

- DANFSe (PDF) local — v0.4
- Parâmetros municipais com cache — v0.5
- `NfseClientFake` em `open-nfse/testing` — v0.6

## [0.2.0] — 2026-04-17

Emissão síncrona. Pipeline completa de DTO → XML assinado → `POST /nfse` → NFS-e autorizada, com dry-run e emissão em lote. Leitura (v0.1) permanece inalterada.

### Added

- `NfseClient.emitir(dps)` — emissão síncrona. Monta o XML, assina com XMLDSig (RSA-SHA256 + exc-c14n + enveloped-signature), comprime em GZip+Base64 e envia ao SEFIN Nacional. Retorna `NfseEmitResult` com `chaveAcesso`, `idDps`, `xmlNfse` bruto, `nfse` já parseada, `alertas`, e metadados do processamento.
- `NfseClient.emitir(dps, { dryRun: true })` — mesma pipeline sem enviar. Retorna `DpsDryRunResult` com `xmlDpsAssinado` e `xmlDpsGZipB64` prontos para preview, inspeção offline ou testes locais.
- `NfseClient.emitirEmLote(dpsList, options?)` — emissão concorrente de múltiplas DPS (o SEFIN não tem endpoint de batch, a paralelização é no cliente). Configurável por `concurrency` (default `4`) e `stopOnError` (default `false` — coleta sucessos e falhas individuais). Cada item vira um `EmitLoteItem` com `status: 'success' | 'failure' | 'skipped'` preservando a ordem de entrada.
- `buildDpsId({ cLocEmi, tipoInsc, inscricaoFederal, serie, nDPS })` — gera o identificador de 45 posições conforme `TSIdDPS` da RTC v1.01 (`"DPS"` + cMun(7) + tpInsc(1) + inscFed(14, CPF zero-padded) + serie(5) + nDPS(15)). Valida cada campo e lança `InvalidDpsIdParamError` com o campo e valor ofensor.
- `buildDpsXml(dps, options?)` — inverso do parser. Serializa o DTO `DPS` em XML canônico matching the XSD sequence ordering; mantém `xmlns` em `<DPS>` e `<Signature>`, trata todos os `xs:choice` (Identificador, LocPrest, EnderecoLocalidade, TribTotal, InfoDedRed, ReferenciaDocDedRed, ImovelIdentificacao), formata datas (`dhEmi` → ISO UTC, `dCompet` → `YYYY-MM-DD`), decimais per `TSDec*V2` (integer ou 2 casas fixas), e omite campos `undefined`. Opção `includeXmlDeclaration` (default `true`).
- `signDpsXml(xml, certificate)` — assina um DPS XML com um `A1Certificate`. Algoritmo RSA-SHA256, canonicalização exc-c14n, transforms `enveloped-signature` + `exc-c14n`, digest SHA-256, Reference URI apontando para `#<infDPS.Id>`, KeyInfo com `<X509Certificate>` incorporado. Lança `InvalidXmlError` se o Id faltar e `DpsAlreadySignedError` se já houver Signature.
- `ReceitaRejectionError` reestruturado para carregar dados estruturados: `mensagens: MensagemProcessamento[]` (lista completa), acessores `codigo`/`descricao`/`complemento` sobre a primeira mensagem, `idDps`, `tipoAmbiente` (mapeado), `versaoAplicativo`, `dataHoraProcessamento`. Message do `Error` inclui `(+N erro(s))` quando há múltiplas.
- Factories `receitaRejectionFromPostError(body)` e `receitaRejectionFromResponseErro(body)` — traduzem os dois formatos de corpo do SEFIN (`NFSePostResponseErro` com array `erros` vs `ResponseErro` com campo único `erro`) em `ReceitaRejectionError` tipado. Retornam `undefined` quando o corpo não carrega mensagens reconhecíveis, permitindo que o caller decida o fallback.
- `examples/emit-nfse/` — exemplo runnable com dois scripts (`npm start` para emissão única, `npm run bulk` para emissão em lote com concorrência configurável). Dry-run por default; envio real atrás de `NFSE_CONFIRMA_EMISSAO=yes`.
- Nova dependência runtime: [`xml-crypto`](https://www.npmjs.com/package/xml-crypto) para XMLDSig (implementar `exc-c14n` à mão é um footgun conhecido).

### Changed

- **Breaking (pre-1.0):** `ReceitaRejectionError(code, reason)` foi substituído por `ReceitaRejectionError({ mensagens, idDps?, tipoAmbiente?, ... })`. Campos `code`/`reason` foram renomeados para `codigo`/`descricao` (consistente com o vocabulário fiscal PT-BR do resto da lib). Em v0.1 a classe existia mas não era instanciada por nenhum caller real — o impacto em consumidores deve ser nulo.
- `NfseClient.ensureState()` agora sempre carrega o certificado, mesmo quando o consumidor injeta um `dispatcher` custom. A assinatura do DPS precisa do par key/cert independentemente do transporte. Quando o dispatcher é custom, apenas o `Agent` mTLS é pulado.
- `NfseClient` exporta novos tipos: `DpsDryRunResult`, `EmitLoteItem`, `EmitLoteResult`, `EmitManyOptions`, `EmitOptions`, `NfseEmitResult`, `MensagemProcessamento`, `ReceitaRejectionErrorOptions`, `RawNfsePostErrorBody`, `RawResponseErroBody`, `BuildDpsIdParams`, `BuildDpsXmlOptions`, `TipoInscricaoEmitente`.

### Shipped

- 192 testes automatizados (era 122 em v0.1). Nova cobertura do XMLDSig via `xml-crypto` + `@xmldom/xmldom`, do ciclo completo emit → receive via `undici.MockAgent`, e do worker pool concorrente com `HttpClient.post` instrumentado.
- A pipeline `buildDpsXml` → `signDpsXml` → `gzipBase64Encode` → `POST /nfse` → `parseNfseXml` faz round-trip com o fixture real (`specs/samples/21113002200574753000100000000000146726037032711025.xml`).

### Not yet implemented (roadmap)

- Validação XSD local antes do envio (planejado como enhancement em v0.2.x).
- Eventos — cancelamento, substituição, manifestação (v0.3).
- DANFSe — geração local do PDF (v0.4).
- Parâmetros municipais com cache (v0.5).
- `NfseClientFake` para testes de consumidores (v0.6).

## [0.1.0] — 2026-04-16

First release. Reads-only scope: `fetchByChave` + `fetchByNsu` + full RTC v1.01 XML parsing to typed DTOs.

### Added

- `NfseClient` façade with lazy mTLS dispatcher construction, `fetchByChave(chave)`, `fetchByNsu({ ultimoNsu, cnpjConsulta?, lote? })`, `close()`.
- `Ambiente` enum (`ProducaoRestrita` | `Producao`) resolving to per-service endpoints (`sefin`, `adn`, `danfse`, `parametrosMunicipais`).
- `fetchByChave` — `GET /nfse/{chaveAcesso}` on SEFIN Nacional. Returns `NfseQueryResult` with raw `xmlNfse` string **and** fully parsed `nfse: NFSe` object.
- `fetchByNsu` — `GET /DFe/{NSU}` on ADN Contribuintes, with `ultimoNsu` cursor derived from the returned batch for pagination.
- `parseNfseXml(xml)` — standalone parser turning any RTC v1.01 NFS-e XML into the typed `NFSe` domain.
- **Full NFS-e domain model (RTC v1.01)**: ~70 interfaces covering emitente, prestador, tomador, intermediário, serviço (com variants `comExt` / `obra` / `lsadppu` / `atvEvento` / `explRod` / `infoCompl`), endereços (nacional + exterior + obra), substituição, dedução/redução, tributação municipal + federal + total, and the complete IBS/CBS tree on both NFS-e side (server-computed totals) and DPS side (emitente-declared).
- **30 enums**: `AmbienteGerador`, `TipoEmissao`, `OpcaoSimplesNacional`, `RegimeEspecialTributacao`, `TipoTribISSQN`, `TipoImunidadeISSQN`, `CST`, `JustificativaSubstituicao`, `ModoPrestacao`, `FinalidadeNFSe`, `TipoOperacao`, and 19 more — derived directly from the XSDs.
- **Discriminated unions** for XSD `xs:choice` groups: `IdentificadorPessoa` (CNPJ / CPF / NIF / cNaoNIF), `EnderecoLocalidade` (nacional / exterior), `LocPrest` (município / país), `TribTotal` (4 variants), `InfoDedRed` (3 variants), `ReferenciaDocDedRed` (6 variants), `RtcDocumentoReferenciado`, `AtvEventoIdentificacao`, `InfoObraIdentificacao`, `ImovelIdentificacao`.
- Certificate handling — `PfxCertificateInput` (simple `{ pfx, password }`) and `CertificateProvider` interface (pluggable); file and buffer providers with eager validation (throws typed errors at parse time for wrong password, invalid format, or expired cert).
- HTTP layer — `HttpClient` using undici with mTLS; JSON-first transport; typed errors for network (`NetworkError`), timeout (`TimeoutError`), generic status (`HttpStatusError`), and specialized 401 (`UnauthorizedError`), 403 (`ForbiddenError`), 404 (`NotFoundError`), 5xx (`ServerError`).
- `HttpClient.get/post` accept `RequestOptions.acceptedStatuses: number[]` — statuses in that list are returned as parsed bodies instead of thrown as errors. Used by `fetchByNsu` to handle ADN's pattern of returning **400/404 with the full `NsuQueryResult` body** (rejeição / nenhum documento). Normal consumers don't see `NotFoundError` from `fetchByNsu` on "caught up" — they see `status === 'NENHUM_DOCUMENTO_LOCALIZADO'`.
- **HTTP/1.1 forced on the mTLS dispatcher.** SEFIN Nacional rejects HTTP/2 with `HTTP_1_1_REQUIRED`; without `allowH2: false` + `ALPNProtocols: ['http/1.1']`, undici would hang silently. Discovered during integration testing against Produção Restrita.
- Error hierarchy — `Error` → `OpenNfseError` → `HttpError` / `CertificateError` / `ValidationError` / `ReceitaRejectionError` → concrete classes.
- `Logger` interface with `debug`/`info`/`warn`/`error` methods; `HttpClient` emits structured `http.request` / `http.response` events with `method`, `url`, `status`, `latencyMs`.
- Encoding helpers — `gzipBase64Encode` / `gzipBase64Decode` / `gzipBase64DecodeToText` (GZip + Base64 over `zlib`).
- Low-level XML parser (`src/xml/parser.ts`) using `fast-xml-parser`, namespace-stripped, values preserved as strings.

### Scope shipped

- 122 automated tests; statement coverage 94%, function coverage 95%.
- Real captured NFS-e sample (Simples Nacional, São Luís/MA) as integration fixture.
- Reference material in `schemas/rtc-v1.01/` (10 XSDs, NT04 RTC) and `specs/*.openapi.json` (SEFIN Nacional, ADN Contribuinte, ADN DANFSe).

### Not yet implemented (roadmap)

- Emissão síncrona — `cliente.emitir(...)` (v0.2).
- Eventos — cancelamento, substituição, manifestação (v0.3).
- DANFSe — geração local do PDF (v0.4).
- Parâmetros municipais com cache (v0.5).
- `NfseClientFake` para testes de consumidores (v0.6).

[0.3.0]: https://github.com/fm-s/open-nfse/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/fm-s/open-nfse/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/fm-s/open-nfse/releases/tag/v0.1.0