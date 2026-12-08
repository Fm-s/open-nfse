/**
 * Pré-validação da chave de acesso de 50 posições nas leituras (`fetchByChave`,
 * `consultarDanfse`, `NfseClientFake`). É independente do layout do cliente e
 * aceita as formas de todos os XSDs oficiais. No bundle do `nt004`
 * (RTC v1.01-20260727) os tipos divergem sobre onde fica o CNPJ alfanumérico:
 *
 * - `TSChaveNFSe`: `[0-9]{6}[0-9A-Z]{14}[0-9]{30}` — alfanumérico nas posições 7–20;
 * - `TSIdNFSe` sem o "NFS" (e `TSIdPedRegEvt`): `[0-9]{9}[0-9A-Z]{14}[0-9]{27}` —
 *   a regra de formação real (Cód.Mun.(7) + Amb.Ger.(1) + Tipo Insc.(1) +
 *   Inscrição(14) + …), alfanumérico nas posições 10–23.
 *
 * Uma chave real de CNPJ alfanumérico com letra no 12º caractere do CNPJ só
 * casa com a segunda forma; rejeitá-la localmente impediria ler uma NFS-e
 * existente. Onde o XSD exige `TSChaveNFSe` num campo enviado (ex.:
 * `subst/chSubstda`), o guard correspondente espelha o XSD **do layout**.
 *
 * **NT 009 release 3 (item 2.17; Produção Restrita em 07/12/2026, Produção em
 * 08/12/2026):** a chave passa
 * a ser Cód.Mun.(7) + Amb.Ger.(1) + Tipo Insc.(1) + Inscrição(14) + nNFSe(13) +
 * AnoMes(4) + **Série da DPS(5) + Cód. Aleat.(4)** + DV(1). O código aleatório
 * deixa de ter 9 dígitos e passa a ter 4 posições **alfanuméricas** (46–49). As
 * duas formas acima aceitam letras nessas posições — as chaves antigas (só
 * dígitos ali) continuam válidas. No bundle do `nt009` (versão 1.02, `20261208`)
 * `TSChaveNFSe` e `TSIdNFSe` passaram a ter o mesmo corpo,
 * `[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]` — a segunda alternativa abaixo.
 */
export const REGEX_CHAVE_ACESSO =
  /^(?:[0-9]{6}[0-9A-Z]{14}[0-9]{25}|[0-9]{9}[0-9A-Z]{14}[0-9]{22})[0-9A-Z]{4}[0-9]$/;
