// Tipos do desenho que aparecem nas declarações públicas. Ficam fora de
// `desenho.ts` porque ele importa os tipos do pdfkit (`@types/pdfkit`, só de
// desenvolvimento): um consumidor com `skipLibCheck: false` não compilaria.

/** NT 008, item 2.4: `titulo`/`tituloNegrito` = Arial; `conteudo` = Microsoft Sans Serif. */
export type FaceDanfse = 'titulo' | 'tituloNegrito' | 'conteudo';

/** Blocos de pessoa, na ordem em que perdem a linha de Endereço/E-mail. */
export type PessoaDoDanfse = 'intermediario' | 'destinatario' | 'tomador' | 'prestador';
/** Listas do modelo especial, na ordem em que são cortadas abaixo do limite da NT. */
export type ListaDoEspecial = 'descontos' | 'cobrancas' | 'bensMoveis' | 'imoveis';

/** O que precisou ser encurtado para o documento caber em uma página. */
export interface RelatorioDesenho {
  /** Títulos dos blocos desenhados, na ordem; um bloco suprimido entra pelo seu texto fixo. */
  readonly blocos: readonly string[];
  readonly descricaoServicoReduzida: boolean;
  /** O "Inf. Cont." perdeu linhas, ou — em último caso — as demais partes foram cortadas. */
  readonly informacoesComplementaresReduzidas: boolean;
  /** Blocos que ficaram sem a linha de Endereço/E-mail (nota 1). */
  readonly enderecosSuprimidos: readonly PessoaDoDanfse[];
  /** Listas do modelo especial cortadas abaixo do limite da NT. */
  readonly listasReduzidas: readonly ListaDoEspecial[];
  /** Textos de uma linha que não couberam na largura do campo e receberam reticências. */
  readonly encurtados: readonly string[];
  /** Ponto mais baixo (em pontos, a partir do topo) ocupado pelo corpo, sem o canhoto. */
  readonly fimDoConteudoPt: number;
}
