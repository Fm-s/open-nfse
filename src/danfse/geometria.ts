// Medidas do DANFSe — NT 008 v1.03, itens 2.2 (formulário), 2.4 (fontes)
// e 2.4.5 (tamanho e posição dos campos). Tudo em centímetros, como na NT;
// `cm()` converte para pontos do PDF. A disposição dos campos segue o desenho
// dos Anexos I e II, que são os modelos obrigatórios (itens 2.2.4 e 3.2).

/** Centímetros → pontos (1 pol = 2,54 cm = 72 pt). */
export function cm(valor: number): number {
  return (valor * 72) / 2.54;
}

/** Item 2.2.1 — A4, retrato. */
export const PAGINA = { largura: 21.0, altura: 29.7 } as const;

/** Item 2.2.3 — borda da página de 1 ponto; item 2.2.2 — margem de 0,15 a 0,20 cm. */
export const BORDA_PAGINA = { margem: 0.2, espessuraPt: 1 } as const;

/** Item 2.4.5 — corpo impresso: 20,40 cm de largura a partir de 0,30 cm da margem. */
export const CORPO = { x: 0.3, y: 0.3, largura: 20.4, fim: 29.4 } as const;

/** Item 2.4.5 — as quatro colunas dos campos (posição "Esq.") e a largura mínima de cada uma. */
export const COLUNAS_X = [0.3, 5.41, 10.51, 15.62] as const;
export const LARGURA_COLUNA = 5.09;

/** Recuo do texto dentro da célula. */
export const RECUO = 0.05;

/**
 * Passo vertical das linhas de campos. A NT dá 0,63 cm de altura por campo e
 * posiciona linhas consecutivas a ~0,645 cm (4,34 → 4,98 → 5,62 → 6,28 → 6,92).
 */
export const PASSO_LINHA = 0.645;
/** Blocos de identificação, valor total e canhoto: campos de 0,67 cm (passo ~0,69). */
export const PASSO_LINHA_ALTA = 0.69;
/** Notas 2, 3 e 4 — bloco suprimido: altura mínima de 0,32 cm. */
export const ALTURA_BLOCO_SUPRIMIDO = 0.36;

/** Item 2.4.5 — cabeçalho. */
export const CABECALHO = {
  y: 0.3,
  altura: 1.16,
  logo: { x: 0.49, y: 0.44, largura: 4.0, altura: 0.85 },
  titulo: { x: 5.41, largura: 10.19 },
  direita: {
    x: 15.62,
    largura: 5.09,
    yMunicipio: 0.3,
    yAmbienteGerador: 0.97,
    yTipoAmbiente: 1.22,
  },
} as const;

/** Item 2.4.5 — dados da NFS-e (identificação), com o QR Code à direita. */
export const IDENTIFICACAO = {
  yChave: 1.48,
  yLinhas: [2.27, 2.96, 3.65],
  fim: 4.34,
  qr: { x: 17.48, y: 1.67, lado: 1.52 },
  legendaQr: { x: 15.8, y: 3.36, largura: 4.72 },
} as const;

/** Linha da descrição do código de tributação (0,38 cm) e título de "Informações Complementares" (0,39 cm). */
export const ALTURA_LINHA_SIMPLES = 0.4;

/** Item 2.4.5 — canhoto, ancorado ao pé da página. */
export const CANHOTO = { y: 28.1, altura: 0.67 } as const;

/** Item 2.2.3 — linhas divisórias de meio ponto. */
export const ESPESSURA_DIVISORIA_PT = 0.5;

export const CORES = {
  /** Item 2.4 — preto sólido (K100). */
  texto: '#000000',
  /** Item 2.2.3 — sombreamento cinza claro (5% de densidade). */
  sombra: '#F2F2F2',
  /** Item 2.4.3 — vermelho sólido (M100/Y100). */
  vermelho: '#FF0000',
  /** Item 2.5 — marca d'água em cinza K35. */
  marcaDagua: '#A6A6A6',
} as const;

/** Itens 2.4.1 a 2.4.4 — tamanhos de fonte, em pontos. */
export const FONTE = {
  tituloBloco: 7,
  rotuloCampo: 6,
  rotuloIdentificacao: 7,
  conteudo: 7,
  tituloCabecalho: 9,
  municipio: 8,
  ambiente: 6,
  legendaQr: 6,
  /** Item 2.5 — marca d'água de no mínimo 50 pontos. */
  marcaDagua: 60,
} as const;

/** Entrelinha do conteúdo de 7 pontos. */
export const ENTRELINHA_PT = 8.2;
