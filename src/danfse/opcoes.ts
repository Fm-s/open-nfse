/**
 * Opções de `gerarDanfse`. Todas opcionais: sem nenhuma, o DANFSe sai no modelo
 * da NT 008 v1.03 que cabe à nota ("DANFSe v2.1" ou "DANFSe Especial v1.0"),
 * com a Helvetica embutida, sem canhoto e sem marca d'água.
 */
export interface GerarDanfseOptions {
  /**
   * Marca d'água "CANCELADA" / "SUBSTITUÍDA" (NT 008, item 2.5). O XML da NFS-e
   * não carrega essa situação — ela vem da aplicação; a lib não a deduz de
   * `cStat` nem de `subst/chSubstda`.
   */
  readonly situacao?: 'cancelada' | 'substituida';
  /** Imprime o bloco opcional de canhoto no pé da página. Padrão: `false`. */
  readonly canhoto?: boolean;
  /**
   * Nome do município a partir do código IBGE de 7 dígitos. Chamada uma vez
   * para cada endereço nacional lido da DPS — tomador, destinatário,
   * intermediário e, quando não é ele o emitente da nota, o prestador. Sem a
   * função (ou se ela não devolver um texto), o campo sai como `- / UF`.
   */
  readonly nomeMunicipio?: (codigoIbge: string) => string | undefined;
  /**
   * Arquivos de fonte (TrueType/OpenType) no lugar da Helvetica embutida. A
   * NT 008 (item 2.4) pede Arial nos títulos e Microsoft Sans Serif nos
   * conteúdos — fontes proprietárias, que a lib não distribui. Cada face é
   * opcional; a que faltar continua em Helvetica.
   */
  readonly fontes?: {
    /** Arial normal — marca d'água. */
    readonly titulo?: Uint8Array;
    /** Arial negrito — títulos de bloco e de campo, cabeçalho. */
    readonly tituloNegrito?: Uint8Array;
    /** Microsoft Sans Serif — conteúdo dos campos. */
    readonly conteudo?: Uint8Array;
  };
}
