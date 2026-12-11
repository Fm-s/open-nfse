// Desenho dos dois modelos da NT 008 v1.03 — "DANFSe v2.1" (Anexo I) e "DANFSe
// Especial v1.0" (Anexo II) — com pdfkit, a partir do modelo de impressão já
// montado. Aqui não há regra fiscal: só posição, fonte e ajuste do texto ao
// espaço; títulos e rótulos que mudam entre os modelos vêm do próprio modelo.
//
// Uma página, sempre (item 2.2). Quando o conteúdo não cabe, o que cede, nesta
// ordem: o "Inf. Cont." das informações complementares (o único campo delas
// que a NT deixa abreviar, item 2.1.13); a descrição do serviço, até uma
// linha; as linhas de Endereço/E-mail das pessoas (nota 1: "poderá ser
// suprimida, ainda que existam dados"); as listas do modelo especial, abaixo
// do limite da NT e sempre terminadas em "(...)"; por fim, o resto das
// informações complementares. `planejar` decide antes de desenhar. As posições horizontais são fixas (as quatro colunas da NT 008); a
// vertical é um cursor, para que os blocos suprimidos (item 2.3) encolham e a
// "Descrição do Serviço" e as "Informações Complementares" dividam a altura
// que sobra. Nenhum texto é desenhado com quebra automática do pdfkit, então
// nenhuma chamada pode abrir uma segunda página.

import type PDFDocument from 'pdfkit';
import {
  ALTURA_BLOCO_SUPRIMIDO,
  ALTURA_LINHA_SIMPLES,
  BORDA_PAGINA,
  CABECALHO,
  CANHOTO,
  COLUNAS_X,
  CORES,
  CORPO,
  cm,
  ENTRELINHA_PT,
  ESPESSURA_DIVISORIA_PT,
  FONTE,
  IDENTIFICACAO,
  LARGURA_COLUNA,
  PAGINA,
  PASSO_LINHA,
  PASSO_LINHA_ALTA,
  RECUO,
} from './geometria.js';
import type { BlocoPessoa, BlocoSuprimido, DanfseModelo, ListaDanfse } from './modelo.js';

type Doc = InstanceType<typeof PDFDocument>;

/** NT 008, item 2.4: `titulo`/`tituloNegrito` = Arial; `conteudo` = Microsoft Sans Serif. */
export type FaceDanfse = 'titulo' | 'tituloNegrito' | 'conteudo';

export interface RecursosDesenho {
  /** Nome, no documento pdfkit, da fonte de cada face. */
  readonly fontes: Readonly<Record<FaceDanfse, string>>;
  readonly logoPng: Buffer;
  /** Matriz do QR Code (`modules.size` / `modules.data` do pacote `qrcode`). */
  readonly qr: { readonly tamanho: number; readonly modulos: Uint8Array };
  /** Deixa o texto seguro para a fonte da face (ver `paraWinAnsi`). */
  readonly preparar: (texto: string, face: FaceDanfse) => string;
}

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

interface Campo {
  readonly col: 0 | 1 | 2 | 3;
  readonly span?: 1 | 2 | 4;
  readonly rotulo: string;
  readonly valor: string;
  readonly sombreado?: boolean;
  readonly valorNegrito?: boolean;
}

/** Coluna de uma lista de registros do DANFSe Especial. */
interface ColunaDeLista {
  readonly col: 0 | 1 | 2 | 3;
  readonly span?: 1 | 2 | 3;
  readonly rotulo: string;
}

const LEGENDA_QR =
  'A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e';

const X = COLUNAS_X.map(cm);
const X_FIM = cm(CORPO.x + CORPO.largura);
const RECUO_PT = cm(RECUO);
const LARGURA_TOTAL_TEXTO = X_FIM - (X[0] ?? 0) - 2 * RECUO_PT;
/** Folga entre o fim de um texto livre e a divisória seguinte. */
const FOLGA_PT = 3;

export function desenharDanfse(
  doc: Doc,
  modelo: DanfseModelo,
  recursos: RecursosDesenho,
): RelatorioDesenho {
  // O desenho roda em duas fases com as mesmas posições: primeiro os fundos
  // sombreados, depois a marca d'água, por fim linhas e textos. Assim a marca
  // d'água fica atrás do conteúdo (que continua legível) e na frente dos
  // sombreados (que não a recortam).
  // A fase `medida` não desenha nada: serve para medir a altura dos blocos.
  let fase: 'medida' | 'fundo' | 'frente' = 'fundo';
  const encurtados: string[] = [];
  const blocos: string[] = [];
  let maisBaixo = 0;
  /** Reduções decididas por `planejar`; vazio = nada foi reduzido. */
  const plano = {
    semEndereco: new Set<PessoaDoDanfse>(),
    limite: {
      descontos: Number.POSITIVE_INFINITY,
      cobrancas: Number.POSITIVE_INFINITY,
      bensMoveis: Number.POSITIVE_INFINITY,
      imoveis: Number.POSITIVE_INFINITY,
    } satisfies Record<ListaDoEspecial, number> as Record<ListaDoEspecial, number>,
    cortarDemais: false,
  };

  // ---------------------------------------------------------------- primitivas
  const xDaColuna = (col: number): number => X[col] ?? X_FIM;
  const larguraDaCelula = (col: number, span: number): number =>
    (col + span < X.length ? xDaColuna(col + span) : X_FIM) - xDaColuna(col);

  const usar = (face: FaceDanfse, tamanho: number): void => {
    doc.font(recursos.fontes[face]).fontSize(tamanho);
  };

  /** Encurta com reticências até caber na largura (fonte já selecionada). */
  const caber = (texto: string, largura: number): string => {
    if (doc.widthOfString(texto) <= largura) return texto;
    let corte = texto;
    while (corte.length > 0 && doc.widthOfString(`${corte}...`) > largura) {
      corte = corte.slice(0, -1);
    }
    return `${corte.trimEnd()}...`;
  };

  /** Uma linha de texto, sem quebra: o que não cabe na largura vira reticências. */
  const escrever = (
    texto: string,
    x: number,
    y: number,
    face: FaceDanfse,
    tamanho: number,
    opcoes: { largura?: number; cor?: string; centralizar?: boolean } = {},
  ): void => {
    if (fase !== 'frente') return;
    usar(face, tamanho);
    const preparado = recursos.preparar(texto, face).replace(/\n/g, ' ');
    const linha = opcoes.largura === undefined ? preparado : caber(preparado, opcoes.largura);
    if (linha !== preparado) encurtados.push(texto);
    const dx =
      opcoes.centralizar && opcoes.largura !== undefined
        ? (opcoes.largura - doc.widthOfString(linha)) / 2
        : 0;
    doc.fillColor(opcoes.cor ?? CORES.texto).text(linha, x + dx, y, { lineBreak: false });
    maisBaixo = Math.max(maisBaixo, y + doc.currentLineHeight());
  };

  /** Quebra o texto em linhas que cabem na largura (fonte já selecionada); `\n` é respeitado. */
  const quebrar = (texto: string, largura: number): string[] => {
    const linhas: string[] = [];
    for (const paragrafo of texto.split('\n')) {
      let atual = '';
      for (const palavra of paragrafo.split(' ')) {
        const tentativa = atual ? `${atual} ${palavra}` : palavra;
        if (doc.widthOfString(tentativa) <= largura) {
          atual = tentativa;
          continue;
        }
        if (atual) linhas.push(atual);
        // Palavra maior que a linha (texto sem espaços): quebra por caracteres.
        let resto = palavra;
        while (doc.widthOfString(resto) > largura) {
          let n = Math.max(1, Math.floor((resto.length * largura) / doc.widthOfString(resto)));
          while (n > 1 && doc.widthOfString(resto.slice(0, n)) > largura) n--;
          linhas.push(resto.slice(0, n));
          resto = resto.slice(n);
        }
        atual = resto;
      }
      linhas.push(atual);
    }
    return linhas;
  };

  /**
   * Texto livre em várias linhas dentro de uma altura: o que não cabe é cortado
   * e a última linha termina em reticências. Devolve se houve corte.
   */
  const escreverLinhas = (linhas: string[], y: number, maximo: number): boolean => {
    usar('conteudo', FONTE.conteudo);
    const cortou = linhas.length > maximo;
    if (fase !== 'frente') return cortou;
    const visiveis = cortou ? linhas.slice(0, Math.max(maximo, 0)) : linhas;
    if (visiveis.length > 0) {
      maisBaixo = Math.max(
        maisBaixo,
        y + (visiveis.length - 1) * ENTRELINHA_PT + doc.currentLineHeight(),
      );
    }
    visiveis.forEach((linha, i) => {
      const ultimaCortada = cortou && i === visiveis.length - 1;
      const texto = ultimaCortada ? caber(`${linha}...`, LARGURA_TOTAL_TEXTO) : linha;
      const final = ultimaCortada && !texto.endsWith('...') ? `${texto}...` : texto;
      doc
        .fillColor(CORES.texto)
        .text(final, xDaColuna(0) + RECUO_PT, y + i * ENTRELINHA_PT, { lineBreak: false });
    });
    return cortou;
  };

  const sombrear = (x: number, y: number, largura: number, altura: number): void => {
    if (fase !== 'fundo') return;
    doc.rect(x, y, largura, altura).fill(CORES.sombra);
  };

  const divisoria = (y: number): void => {
    if (fase !== 'frente') return;
    doc
      .lineWidth(ESPESSURA_DIVISORIA_PT)
      .strokeColor(CORES.texto)
      .moveTo(xDaColuna(0), y)
      .lineTo(X_FIM, y)
      .stroke();
  };

  /** Título do bloco: primeira célula da primeira linha, sombreada (itens 2.2.3 e 2.4.1). */
  const tituloDoBloco = (titulo: string, y: number, altura: number): void => {
    if (fase === 'frente') blocos.push(titulo);
    sombrear(xDaColuna(0), y, cm(LARGURA_COLUNA), altura);
    escrever(titulo, xDaColuna(0) + RECUO_PT, y + 2, 'tituloNegrito', FONTE.tituloBloco, {
      largura: cm(LARGURA_COLUNA) - 2 * RECUO_PT,
    });
  };

  /** Rótulo em cima, valor embaixo (itens 2.4.2 e 2.4.4). */
  const campo = (c: Campo, y: number, altura: number, tamanhoRotulo: number): void => {
    const x = xDaColuna(c.col);
    const largura = larguraDaCelula(c.col, c.span ?? 1);
    if (c.sombreado) sombrear(x, y, largura, altura);
    const util = largura - 2 * RECUO_PT;
    escrever(c.rotulo, x + RECUO_PT, y + 2, 'tituloNegrito', tamanhoRotulo, { largura: util });
    escrever(
      c.valor,
      x + RECUO_PT,
      y + 3.5 + tamanhoRotulo,
      c.valorNegrito ? 'tituloNegrito' : 'conteudo',
      FONTE.conteudo,
      { largura: util },
    );
  };

  /** Uma linha de campos de um bloco. */
  const linha = (campos: readonly Campo[], y: number, passo = PASSO_LINHA): number => {
    for (const c of campos) campo(c, y, cm(passo), FONTE.rotuloCampo);
    return y + cm(passo);
  };

  /**
   * Linha cujas células trazem uma lista (notas 5 e 6 do item 3.4.1): o rótulo
   * de cada coluna e, abaixo, um registro por linha de texto. A lista cortada —
   * pelo limite da NT ou pelo `limite` daqui — termina com "(...)" em todas as
   * colunas, como nos exemplos do item 3.4.1.1.
   */
  const linhaDeLista = (
    colunas: readonly ColunaDeLista[],
    lista: ListaDanfse,
    y: number,
    limite: number,
  ): number => {
    const registros = lista.registros.slice(0, Math.max(1, limite));
    const cortada = lista.haMais || registros.length < lista.registros.length;
    const linhas = cortada ? [...registros, colunas.map(() => '(...)')] : registros;
    colunas.forEach((c, i) => {
      const x = xDaColuna(c.col) + RECUO_PT;
      const util = larguraDaCelula(c.col, c.span ?? 1) - 2 * RECUO_PT;
      escrever(c.rotulo, x, y + 2, 'tituloNegrito', FONTE.rotuloCampo, { largura: util });
      linhas.forEach((registro, n) => {
        escrever(
          registro[i] ?? '',
          x,
          y + 3.5 + FONTE.rotuloCampo + n * ENTRELINHA_PT,
          'conteudo',
          FONTE.conteudo,
          { largura: util },
        );
      });
    });
    return y + cm(PASSO_LINHA) + (linhas.length - 1) * ENTRELINHA_PT;
  };

  /** Bloco reduzido ao texto fixo das notas 2, 3 e 4. */
  const blocoSuprimido = (texto: string, y: number): number => {
    if (fase === 'frente') blocos.push(texto);
    divisoria(y);
    const altura = cm(ALTURA_BLOCO_SUPRIMIDO);
    sombrear(xDaColuna(0), y, X_FIM - xDaColuna(0), altura);
    escrever(texto, xDaColuna(0) + RECUO_PT, y + 1.5, 'tituloNegrito', FONTE.tituloBloco, {
      largura: LARGURA_TOTAL_TEXTO,
    });
    return y + altura;
  };

  // ------------------------------------------------------------------- blocos
  const cabecalho = (): void => {
    const c = modelo.cabecalho;
    const topo = cm(CABECALHO.y);
    sombrear(xDaColuna(0), topo, X_FIM - xDaColuna(0), cm(CABECALHO.altura));
    if (fase === 'frente')
      doc.image(recursos.logoPng, cm(CABECALHO.logo.x), cm(CABECALHO.logo.y), {
        fit: [cm(CABECALHO.logo.largura), cm(CABECALHO.logo.altura)],
      });

    const xTitulo = cm(CABECALHO.titulo.x);
    const larguraTitulo = cm(CABECALHO.titulo.largura);
    const centro = { largura: larguraTitulo, centralizar: true };
    const t = FONTE.tituloCabecalho;
    escrever(c.titulo, xTitulo, topo + 1.5, 'tituloNegrito', t, centro);
    escrever('Documento Auxiliar da NFS-e', xTitulo, topo + 11.5, 'tituloNegrito', t, centro);
    if (c.semValidadeJuridica) {
      // Item 2.4.3: negrito, 9 pontos, vermelho sólido, abaixo do título.
      escrever('NFS-e SEM VALIDADE JURÍDICA', xTitulo, topo + 21.5, 'tituloNegrito', t, {
        ...centro,
        cor: CORES.vermelho,
      });
    }

    const xDireita = cm(CABECALHO.direita.x) + RECUO_PT;
    const larguraDireita = cm(CABECALHO.direita.largura) - 2 * RECUO_PT;
    const d = CABECALHO.direita;
    if (c.municipio !== undefined && fase === 'frente') {
      // Até 37 caracteres num campo de 0,64 cm de altura: cabe em duas linhas
      // de 8 pontos, como no desenho do Anexo I — a UF não pode se perder.
      usar('conteudo', FONTE.municipio);
      const linhas = quebrar(recursos.preparar(c.municipio, 'conteudo'), larguraDireita);
      const segunda = linhas.slice(1).join(' ');
      const visiveis = [linhas[0] ?? '', ...(segunda ? [caber(segunda, larguraDireita)] : [])];
      if (linhas.length > 2) encurtados.push(c.municipio);
      visiveis.forEach((texto, i) => {
        doc
          .fillColor(CORES.texto)
          .text(texto, xDireita, cm(d.yMunicipio) + 0.5 + i * 8.8, { lineBreak: false });
      });
    }
    if (c.naoSujeitaIssqn !== undefined) {
      // Item 3.4: no canto direito, em formato normal, 8 pontos.
      escrever(c.naoSujeitaIssqn, xDireita, cm(d.yMunicipio) + 0.5, 'conteudo', FONTE.municipio, {
        largura: larguraDireita,
      });
    }
    if (c.ambienteGerador !== undefined) {
      escrever(c.ambienteGerador, xDireita, cm(d.yAmbienteGerador), 'conteudo', FONTE.ambiente, {
        largura: larguraDireita,
      });
    }
    escrever(c.tipoAmbiente, xDireita, cm(d.yTipoAmbiente), 'conteudo', FONTE.ambiente, {
      largura: larguraDireita,
    });
  };

  const qrCode = (): void => {
    if (fase !== 'frente') return;
    const { tamanho, modulos } = recursos.qr;
    const x0 = cm(IDENTIFICACAO.qr.x);
    const y0 = cm(IDENTIFICACAO.qr.y);
    const modulo = cm(IDENTIFICACAO.qr.lado) / tamanho;
    for (let l = 0; l < tamanho; l++) {
      for (let c = 0; c < tamanho; c++) {
        if (!modulos[l * tamanho + c]) continue;
        // Junta os módulos escuros consecutivos da linha num só retângulo.
        let fim = c;
        while (fim + 1 < tamanho && modulos[l * tamanho + fim + 1]) fim++;
        doc.rect(x0 + c * modulo, y0 + l * modulo, (fim - c + 1) * modulo, modulo);
        c = fim;
      }
    }
    doc.fill(CORES.texto);

    usar('conteudo', FONTE.legendaQr);
    const largura = cm(IDENTIFICACAO.legendaQr.largura);
    const linhas = quebrar(recursos.preparar(LEGENDA_QR, 'conteudo'), largura);
    linhas.forEach((texto, i) => {
      doc
        .fillColor(CORES.texto)
        .text(texto, cm(IDENTIFICACAO.legendaQr.x), cm(IDENTIFICACAO.legendaQr.y) + i * 6.6, {
          lineBreak: false,
        });
    });
  };

  const identificacao = (): number => {
    const id = modelo.identificacao;
    const altura = cm(PASSO_LINHA_ALTA);
    const t = FONTE.rotuloIdentificacao;
    campo(
      { col: 0, span: 2, rotulo: 'CHAVE DE ACESSO DA NFS-E', valor: id.chave },
      cm(IDENTIFICACAO.yChave),
      altura,
      t,
    );
    const linhas: Campo[][] = [
      [
        { col: 0, rotulo: 'NÚMERO DA NFS-E', valor: id.numeroNfse },
        { col: 1, rotulo: 'COMPETÊNCIA DA NFS-E', valor: id.competencia },
        { col: 2, rotulo: 'DATA E HORA DA EMISSÃO DA NFS-E', valor: id.emissaoNfse },
      ],
      [
        { col: 0, rotulo: 'NÚMERO DA DPS', valor: id.numeroDps },
        { col: 1, rotulo: 'SÉRIE DA DPS', valor: id.serieDps },
        { col: 2, rotulo: 'DATA E HORA DA EMISSÃO DA DPS', valor: id.emissaoDps },
      ],
      [
        // Item 2.2.3: o campo "Emitente da NFS-e" é sombreado.
        { col: 0, rotulo: 'EMITENTE DA NFS-E', valor: id.emitente, sombreado: true },
        { col: 1, rotulo: 'SITUAÇÃO DA NFS-E', valor: id.situacao },
        { col: 2, rotulo: 'FINALIDADE', valor: id.finalidade },
      ],
    ];
    linhas.forEach((campos, i) => {
      for (const c of campos) campo(c, cm(IDENTIFICACAO.yLinhas[i] ?? 0), altura, t);
    });
    qrCode();
    return cm(IDENTIFICACAO.fim);
  };

  const pessoa = (
    titulo: string,
    bloco: BlocoPessoa | BlocoSuprimido,
    y: number,
    extras: {
      quem: PessoaDoDanfse;
      comInscricao: boolean;
      prestador?: DanfseModelo['prestador'];
    },
  ): number => {
    if ('suprimido' in bloco) return blocoSuprimido(bloco.suprimido, y);
    divisoria(y);
    tituloDoBloco(titulo, y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, rotulo: 'CNPJ / CPF / NIF', valor: bloco.documento },
        // O destinatário não tem o campo; no modelo especial ninguém tem (item 3.1).
        ...(extras.comInscricao && bloco.inscricaoMunicipal !== undefined
          ? [
              {
                col: 2,
                rotulo: 'Indicador Municipal (Inscrição)',
                valor: bloco.inscricaoMunicipal,
              } as const,
            ]
          : []),
        { col: 3, rotulo: 'Telefone', valor: bloco.telefone },
      ],
      y,
    );
    cursor = linha(
      [
        { col: 0, span: 2, rotulo: 'Nome / Nome Empresarial', valor: bloco.nome },
        { col: 2, rotulo: 'Município / Sigla UF', valor: bloco.municipioUf },
        { col: 3, rotulo: 'Código IBGE / CEP', valor: bloco.ibgeCep },
      ],
      cursor,
    );
    // Nota 1: a linha pode ser suprimida, ainda que a nota traga os dados.
    if (!plano.semEndereco.has(extras.quem)) {
      cursor = linha(
        [
          { col: 0, span: 2, rotulo: 'Endereço', valor: bloco.endereco },
          { col: 2, span: 2, rotulo: 'E-mail', valor: bloco.email },
        ],
        cursor,
      );
    }
    if (extras.prestador) {
      cursor = linha(
        [
          {
            col: 0,
            rotulo: 'Simples Nacional na Data de Competência',
            valor: extras.prestador.simplesNacional,
          },
          {
            col: 1,
            span: 2,
            rotulo: 'Regime de Apuração Tributária pelo SN',
            valor: extras.prestador.regimeApuracaoSN,
          },
          {
            col: 3,
            rotulo: 'Reg. Apur. Tributária pelo SN para IBS/CBS',
            valor: extras.prestador.regimeApuracaoIbsCbsSN,
          },
        ],
        cursor,
      );
    }
    return cursor;
  };

  /**
   * Altura dos blocos fixos que ficam abaixo da "Descrição do Serviço", medida
   * com as próprias funções de desenho (fase `medida`), para que uma linha a
   * mais num bloco nunca fique fora da conta.
   */
  const alturaAbaixoDaDescricao = (): number =>
    medir(() => aposADescricao(0) + cm(ALTURA_LINHA_SIMPLES));

  /** Roda as funções de desenho sem desenhar, só para saber onde o cursor vai parar. */
  const medir = (medida: () => number): number => {
    const anterior = fase;
    fase = 'medida';
    try {
      return medida();
    } finally {
      fase = anterior;
    }
  };

  let linhasFixasDoComplemento: { demais: string[]; totais: string[] } | undefined;
  /** Linhas das partes do complemento que não se abreviam (item 2.1.13) e da linha de totais. */
  const linhasDoComplemento = (): { demais: string[]; totais: string[] } => {
    if (linhasFixasDoComplemento === undefined) {
      const info = modelo.informacoesComplementares;
      usar('conteudo', FONTE.conteudo);
      linhasFixasDoComplemento = {
        demais: info.demais
          ? quebrar(recursos.preparar(info.demais, 'conteudo'), LARGURA_TOTAL_TEXTO)
          : [],
        totais: quebrar(recursos.preparar(info.totaisAproximados, 'conteudo'), LARGURA_TOTAL_TEXTO),
      };
    }
    return linhasFixasDoComplemento;
  };
  /** Linhas que as informações complementares não cedem à descrição do serviço. */
  const pisoDoComplemento = (): number => {
    const { demais, totais } = linhasDoComplemento();
    return totais.length + (plano.cortarDemais ? 0 : demais.length);
  };

  /** `minimo`: só mede o bloco com a descrição em uma linha (para `planejar`). */
  const servico = (y: number, fim: number, minimo = false): { y: number; reduzida: boolean } => {
    const s = modelo.servico;
    divisoria(y);
    tituloDoBloco(s.titulo, y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, rotulo: s.rotuloCodigos, valor: s.codigos },
        { col: 2, rotulo: 'Código da NBS', valor: s.nbs },
        { col: 3, rotulo: s.rotuloLocal, valor: s.localPrestacao },
      ],
      y,
    );

    if (s.descricaoNbs === undefined) {
      // Descrição do código de tributação: sem rótulo, até duas linhas.
      usar('conteudo', FONTE.conteudo);
      const tributacao = quebrar(
        recursos.preparar(s.descricaoTributacao, 'conteudo').replace(/\n/g, ' '),
        LARGURA_TOTAL_TEXTO,
      );
      escreverLinhas(tributacao, cursor + 1, 2);
      cursor += Math.min(tributacao.length, 2) * ENTRELINHA_PT + FOLGA_PT;
    } else {
      // Anexo II: descrição do código nacional à esquerda e da NBS à direita,
      // sem rótulo, uma linha cada.
      const metade = larguraDaCelula(0, 2) - 2 * RECUO_PT;
      escrever(
        s.descricaoTributacao,
        xDaColuna(0) + RECUO_PT,
        cursor + 1,
        'conteudo',
        FONTE.conteudo,
        {
          largura: metade,
        },
      );
      escrever(s.descricaoNbs, xDaColuna(2) + RECUO_PT, cursor + 1, 'conteudo', FONTE.conteudo, {
        largura: metade,
      });
      cursor += ENTRELINHA_PT + FOLGA_PT;
    }

    if (s.atividadeSN !== undefined) {
      cursor = linha(
        [
          {
            col: 0,
            span: 4,
            rotulo: 'Código da Atividade do Simples Nacional',
            valor: s.atividadeSN,
          },
        ],
        cursor,
      );
    }

    escrever(
      s.rotuloDescricao,
      xDaColuna(0) + RECUO_PT,
      cursor,
      'tituloNegrito',
      FONTE.rotuloCampo,
    );
    cursor += FONTE.rotuloCampo + 2.5;

    if (minimo) return { y: cursor + ENTRELINHA_PT + FOLGA_PT, reduzida: false };

    // A descrição leva o que precisa, desde que sobre o piso das Informações
    // Complementares: a linha de totais e as partes que não se abreviam.
    usar('conteudo', FONTE.conteudo);
    const linhas = quebrar(
      recursos.preparar(s.descricaoServico, 'conteudo').trim(),
      LARGURA_TOTAL_TEXTO,
    );
    const livre = fim - cursor - alturaAbaixoDaDescricao() - 2 * FOLGA_PT - 1;
    // No último recurso de `planejar` (`cortarDemais`) nem o mínimo coube: a
    // descrição fica em uma linha e toda a sobra vai para o complemento.
    const maximo = plano.cortarDemais
      ? 1
      : Math.max(1, Math.floor(livre / ENTRELINHA_PT) - pisoDoComplemento());
    const reduzida = escreverLinhas(linhas, cursor, maximo);
    cursor += Math.min(linhas.length, maximo) * ENTRELINHA_PT + FOLGA_PT;
    return { y: cursor, reduzida };
  };

  const issqn = (y: number): number => {
    const b = modelo.issqn;
    // O modelo especial não tem o bloco (item 3.1).
    if (b === undefined) return y;
    if ('suprimido' in b) return blocoSuprimido(b.suprimido, y);
    divisoria(y);
    tituloDoBloco('TRIBUTAÇÃO MUNICIPAL (ISSQN)', y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, rotulo: 'Tipo de Tributação do ISSQN', valor: b.tipoTributacao },
        {
          col: 2,
          span: 2,
          rotulo: 'Município / Sigla UF / País de Incidência do ISSQN',
          valor: b.localIncidencia,
        },
      ],
      y,
    );
    cursor = linha(
      [
        { col: 0, rotulo: 'Regime Especial de Tributação do ISSQN', valor: b.regimeEspecial },
        { col: 1, rotulo: 'Tipo de Imunidade do ISSQN', valor: b.tipoImunidade },
        { col: 2, rotulo: 'Suspensão da Exigibilidade do ISSQN', valor: b.suspensao },
        { col: 3, rotulo: 'Número Processo Suspensão', valor: b.numeroProcesso },
      ],
      cursor,
    );
    if (b.beneficio) {
      cursor = linha(
        [
          { col: 0, rotulo: 'Benefício Municipal', valor: b.beneficio.tipo },
          { col: 1, rotulo: 'Cálculo do BM', valor: b.beneficio.calculo },
          {
            col: 2,
            rotulo: 'Total de Ajustes (Deduções/Reduções)',
            valor: b.beneficio.totalAjustes,
          },
          {
            col: 3,
            rotulo: 'Desconto Incondicionado',
            valor: b.beneficio.descontoIncondicionado,
          },
        ],
        cursor,
      );
    }
    return linha(
      [
        { col: 0, rotulo: 'BC ISSQN', valor: b.baseCalculo },
        { col: 1, rotulo: 'Alíquota Aplicada', valor: b.aliquota },
        { col: 2, rotulo: 'Retenção do ISSQN', valor: b.retencao },
        { col: 3, rotulo: 'ISSQN Apurado', valor: b.issqnApurado },
      ],
      cursor,
    );
  };

  const federal = (y: number): number => {
    const f = modelo.federal;
    divisoria(y);
    tituloDoBloco('TRIBUTAÇÃO FEDERAL (EXCETO CBS)', y, cm(PASSO_LINHA));
    const cursor = linha(
      [
        { col: 1, rotulo: 'IRRF', valor: f.irrf },
        { col: 2, rotulo: 'Contribuição Previdenciária - Retida', valor: f.cp },
        { col: 3, rotulo: 'Contribuições Sociais - Retidas', valor: f.contribSociais },
      ],
      y,
    );
    if (!f.linhaPisCofins) return cursor;
    return linha(
      [
        { col: 0, rotulo: 'PIS - Débito Apuração Própria', valor: f.linhaPisCofins.pis },
        { col: 1, rotulo: 'COFINS - Débito Apuração Própria', valor: f.linhaPisCofins.cofins },
        {
          col: 2,
          span: 2,
          rotulo: 'Descrição Contrib. Sociais - Retidas',
          valor: f.linhaPisCofins.descricao,
        },
      ],
      cursor,
    );
  };

  const ibsCbs = (y: number): number => {
    const i = modelo.ibsCbs;
    divisoria(y);
    tituloDoBloco('TRIBUTAÇÃO IBS / CBS', y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, rotulo: 'CST / cClassTrib', valor: i.cstClassTrib },
        {
          col: 2,
          span: 2,
          rotulo:
            'Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF',
          valor: i.indicadorOperacao,
        },
      ],
      y,
    );
    cursor = linha(
      [
        { col: 0, rotulo: 'Ajustes da Base de Cálculo', valor: i.ajustesBaseCalculo },
        { col: 1, rotulo: 'Base de Cálculo Após Ajustes', valor: i.baseCalculo },
        { col: 2, rotulo: 'Red. Alíquota IBS / Red. Alíquota CBS', valor: i.reducoesAliquota },
        { col: 3, rotulo: 'Alíquota - IBS UF / IBS Mun', valor: i.aliquotaIbs },
      ],
      cursor,
    );
    cursor = linha(
      [
        { col: 0, rotulo: 'Alíq. Efetiva Municipal - IBS', valor: i.aliqEfetivaMun },
        { col: 1, rotulo: 'Valor Apurado Municipal - IBS', valor: i.valorMun },
        { col: 2, rotulo: 'Alíq. Efetiva Estadual - IBS', valor: i.aliqEfetivaUf },
        { col: 3, rotulo: 'Valor Apurado Estadual - IBS', valor: i.valorUf },
      ],
      cursor,
    );
    return linha(
      [
        { col: 0, rotulo: 'Valor Total Apurado - IBS', valor: i.valorTotalIbs },
        { col: 1, rotulo: 'Alíquota - CBS', valor: i.aliquotaCbs },
        { col: 2, rotulo: 'Alíquota Efetiva - CBS', valor: i.aliqEfetivaCbs },
        { col: 3, rotulo: 'Valor Total Apurado - CBS', valor: i.valorTotalCbs },
      ],
      cursor,
    );
  };

  const colunasDeTresCampos = (tipo: string, descricao: string, valor: string): ColunaDeLista[] => [
    { col: 0, rotulo: tipo },
    { col: 1, span: 2, rotulo: descricao },
    { col: 3, rotulo: valor },
  ];

  /** Item 3.1.2 — só no modelo especial. */
  const imoveis = (y: number): number => {
    const b = modelo.imoveis;
    if (b === undefined) return y;
    divisoria(y);
    tituloDoBloco('IMÓVEIS OBJETO DA OPERAÇÃO', y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, span: 2, rotulo: 'Código IBGE / Município / Sigla UF', valor: b.municipio },
        { col: 3, rotulo: 'Data de Vencimento Original', valor: b.vencimentoOriginal },
      ],
      y,
    );
    if (b.locacao) {
      cursor = linha(
        [
          { col: 0, rotulo: 'Percentual de Copropriedade', valor: b.locacao.copropriedade },
          {
            col: 1,
            rotulo: 'Valor Total da Operação com Bem Imóvel',
            valor: b.locacao.valorOperacao,
          },
          {
            col: 2,
            rotulo: 'Valor Total do Desconto Incondicionado',
            valor: b.locacao.descontoIncondicionado,
          },
          {
            col: 3,
            rotulo: 'Valor Total do Desconto Condicionado',
            valor: b.locacao.descontoCondicionado,
          },
        ],
        cursor,
      );
    }
    if (b.unidades) {
      cursor = linhaDeLista(
        [
          { col: 0, span: 3, rotulo: 'CIB(s) / Endereço(s)' },
          { col: 3, rotulo: 'Inscrição(ões) Imobiliária(s)' },
        ],
        b.unidades,
        cursor,
        plano.limite.imoveis,
      );
    }
    return cursor;
  };

  /** Item 3.1.3 — só no modelo especial. */
  const bensMoveis = (y: number): number => {
    const b = modelo.bensMoveis;
    if (b === undefined) return y;
    divisoria(y);
    // No Anexo II o título ocupa uma linha só dele.
    tituloDoBloco('BENS MÓVEIS OBJETO DA OPERAÇÃO', y, cm(ALTURA_LINHA_SIMPLES));
    return linhaDeLista(
      colunasDeTresCampos(
        'Código NCM do(s) Bem(ns) Móvel(is)',
        'Descrição do(s) Bem(ns) Móvel(is)',
        'Quantidade do(s) Bem(ns) Móvel(is)',
      ),
      b.itens,
      y + cm(ALTURA_LINHA_SIMPLES),
      plano.limite.bensMoveis,
    );
  };

  /** Item 3.1.4 — só no modelo especial. */
  const condominios = (y: number): number => {
    const b = modelo.condominios;
    if (b === undefined) return y;
    divisoria(y);
    tituloDoBloco('OPERAÇÕES DE CONDOMÍNIOS', y, cm(PASSO_LINHA));
    let cursor = linha(
      [{ col: 3, rotulo: 'Data de Vencimento Original', valor: b.vencimentoOriginal }],
      y,
    );
    cursor = linhaDeLista(
      colunasDeTresCampos(
        'Tipo(s) de Cobrança',
        'Descrição do(s) Tipo(s) de Cobrança',
        'Valor da(s) Cobrança(s)',
      ),
      b.cobrancas,
      cursor,
      plano.limite.cobrancas,
    );
    if (b.descontos) {
      cursor = linhaDeLista(
        colunasDeTresCampos(
          'Tipo(s) de Desconto',
          'Descrição do(s) Tipo(s) de Desconto',
          'Valor do(s) Desconto(s)',
        ),
        b.descontos,
        cursor,
        plano.limite.descontos,
      );
    }
    return cursor;
  };

  /** Item 2.1.11; ausente para o não optante (item 2.3.3). */
  const simplesNacional = (y: number): number => {
    const sn = modelo.simplesNacional;
    if (sn === undefined) return y;
    divisoria(y);
    tituloDoBloco('SIMPLES NACIONAL', y, cm(PASSO_LINHA));
    const cursor = linha(
      [{ col: 1, rotulo: 'Receita Bruta no Simples Nacional', valor: sn.receitaBruta }],
      y,
    );
    const a = sn.linhaAliquotas;
    if (a === undefined) return cursor;
    return linha(
      [
        { col: 0, rotulo: 'Alíq. Total do IBS no Simples Nacional', valor: a.aliquotaIbs },
        { col: 1, rotulo: 'Valor Apurado do IBS no Simples Nacional', valor: a.valorIbs },
        { col: 2, rotulo: 'Alíq. da CBS no Simples Nacional', valor: a.aliquotaCbs },
        { col: 3, rotulo: 'Valor Apurado da CBS no Simples Nacional', valor: a.valorCbs },
      ],
      cursor,
    );
  };

  const total = (y: number): number => {
    const t = modelo.total;
    divisoria(y);
    tituloDoBloco('VALOR TOTAL DA NFS-E', y, cm(PASSO_LINHA_ALTA));
    const cursor = linha(
      [
        { col: 1, rotulo: modelo.rotulos.valorServico, valor: t.valorServico },
        { col: 2, rotulo: 'Desconto Incondicionado', valor: t.descontoIncondicionado },
        { col: 3, rotulo: 'Desconto Condicionado', valor: t.descontoCondicionado },
      ],
      y,
      PASSO_LINHA_ALTA,
    );
    return linha(
      [
        { col: 0, rotulo: modelo.rotulos.totalRetencoes, valor: t.totalRetencoes },
        { col: 1, rotulo: 'Valor Líquido da NFS-e', valor: t.valorLiquido },
        { col: 2, rotulo: 'Total do IBS/CBS', valor: t.totalIbsCbs },
        {
          // Item 2.2.3: o campo "Valor Líquido da NFS-e + IBS/CBS" é sombreado.
          col: 3,
          rotulo: 'Valor Líquido da NFS-e + IBS/CBS',
          valor: t.valorLiquidoMaisIbsCbs,
          sombreado: true,
          valorNegrito: true,
        },
      ],
      cursor,
      PASSO_LINHA_ALTA,
    );
  };

  /** Blocos entre a descrição do serviço e as informações complementares. */
  const aposADescricao = (y: number): number =>
    total(simplesNacional(ibsCbs(federal(condominios(bensMoveis(imoveis(issqn(y))))))));

  /**
   * Texto do complemento para `maximo` linhas. Se não couber inteiro, só o
   * "Inf. Cont." é abreviado (item 2.1.13): fica o maior trecho dele que deixa
   * as demais partes inteiras; sem espaço nem para isso, ele sai.
   */
  const textoDoComplemento = (maximo: number): { linhas: string[]; reduzido: boolean } => {
    const { infCont, demais } = modelo.informacoesComplementares;
    usar('conteudo', FONTE.conteudo);
    const quebrarPartes = (cont: string): string[] => {
      const unido = [cont, demais].filter(Boolean).join(' | ');
      return unido ? quebrar(recursos.preparar(unido, 'conteudo'), LARGURA_TOTAL_TEXTO) : [];
    };
    const inteiro = quebrarPartes(infCont);
    if (inteiro.length <= maximo || infCont === '') return { linhas: inteiro, reduzido: false };

    // Busca binária pelo maior corte do "Inf. Cont." que cabe; abaixo do rótulo
    // mais um caractere não há o que imprimir.
    let menor = infCont.indexOf(': ') + 3;
    let maior = infCont.length - 1;
    let melhor = quebrarPartes('');
    while (menor <= maior) {
      const meio = Math.floor((menor + maior) / 2);
      const tentativa = quebrarPartes(`${infCont.slice(0, meio).trimEnd()}...`);
      if (tentativa.length <= maximo) {
        melhor = tentativa;
        menor = meio + 1;
      } else {
        maior = meio - 1;
      }
    }
    return { linhas: melhor, reduzido: true };
  };

  /** Ocupa o que sobrar até `fim`; a linha de totais (nota 12) sempre é impressa. */
  const informacoesComplementares = (y: number, fim: number): boolean => {
    divisoria(y);
    tituloDoBloco('INFORMAÇÕES COMPLEMENTARES', y, cm(ALTURA_LINHA_SIMPLES));
    const topo = y + cm(ALTURA_LINHA_SIMPLES) + 1;

    const { totais } = linhasDoComplemento();
    const cabem = Math.floor((fim - topo - FOLGA_PT) / ENTRELINHA_PT);
    const maximoTexto = Math.max(0, cabem - totais.length);
    const { linhas, reduzido } = textoDoComplemento(maximoTexto);
    // Só corta aqui quando `planejar` chegou ao último recurso (`cortarDemais`).
    const cortado = escreverLinhas(linhas, topo, maximoTexto);
    escreverLinhas(
      totais,
      topo + Math.min(linhas.length, maximoTexto) * ENTRELINHA_PT,
      totais.length,
    );
    return reduzido || cortado;
  };

  const canhoto = (numeroEChave: string): void => {
    if (fase !== 'frente') return;
    const y = cm(CANHOTO.y);
    const altura = cm(CANHOTO.altura);
    doc
      .lineWidth(ESPESSURA_DIVISORIA_PT)
      .strokeColor(CORES.texto)
      .rect(xDaColuna(0), y, X_FIM - xDaColuna(0), altura)
      .stroke();
    for (const col of [1, 2]) {
      doc
        .moveTo(xDaColuna(col), y)
        .lineTo(xDaColuna(col), y + altura)
        .stroke();
    }
    const t = FONTE.tituloBloco;
    campo({ col: 0, rotulo: 'DATA CIENTIFICAÇÃO', valor: '' }, y, altura, t);
    campo({ col: 1, rotulo: 'IDENTIFICAÇÃO E ASSINATURA', valor: '' }, y, altura, t);
    campo({ col: 2, span: 2, rotulo: 'Nº NFS-E / CHAVE NFS-E', valor: numeroEChave }, y, altura, t);
  };

  /** Item 2.5: na diagonal, formato normal, no mínimo 50 pontos, cinza K35. */
  const marcaDagua = (texto: string): void => {
    const cx = cm(PAGINA.largura) / 2;
    const cy = cm(PAGINA.altura) / 2;
    doc.save();
    usar('titulo', FONTE.marcaDagua);
    const preparado = recursos.preparar(texto, 'titulo');
    const largura = doc.widthOfString(preparado);
    doc
      .rotate(-45, { origin: [cx, cy] })
      .fillColor(CORES.marcaDagua)
      .text(preparado, cx - largura / 2, cy - FONTE.marcaDagua / 2, { lineBreak: false });
    doc.restore();
  };

  // ----------------------------------------------------------------- montagem
  const fimDoCorpo = modelo.canhoto ? cm(CANHOTO.y) - 2 * FOLGA_PT : cm(CORPO.fim);

  const pessoas = (inicio: number): number => {
    let y = pessoa(modelo.rotulos.prestador, modelo.prestador, inicio, {
      quem: 'prestador',
      comInscricao: true,
      prestador: modelo.prestador,
    });
    y = pessoa(modelo.rotulos.tomador, modelo.tomador, y, { quem: 'tomador', comInscricao: true });
    y = pessoa('DESTINATÁRIO DA OPERAÇÃO', modelo.destinatario, y, {
      quem: 'destinatario',
      comInscricao: false,
    });
    return pessoa('INTERMEDIÁRIO DA OPERAÇÃO', modelo.intermediario, y, {
      quem: 'intermediario',
      comInscricao: true,
    });
  };

  /** Quanto o conteúdo mínimo (descrição em uma linha, complemento no piso) passa do fim do corpo. */
  const excesso = (): number =>
    medir(() => {
      const y = aposADescricao(servico(pessoas(cm(IDENTIFICACAO.fim)), fimDoCorpo, true).y);
      const complemento =
        cm(ALTURA_LINHA_SIMPLES) + 1 + pisoDoComplemento() * ENTRELINHA_PT + FOLGA_PT;
      return y + complemento - fimDoCorpo;
    });

  /** Linhas de texto de uma lista impressa com até `limite` registros, contado o "(...)". */
  const linhasDaLista = (lista: ListaDanfse, limite: number): number =>
    limite + (lista.haMais || limite < lista.registros.length ? 1 : 0);

  /**
   * Decide, antes de desenhar, o que é reduzido para o documento caber — na
   * ordem do comentário do topo do arquivo. O "Inf. Cont." e a descrição cedem
   * no próprio desenho; aqui ficam as reduções que mudam a altura dos blocos.
   */
  const planejar = (): void => {
    const blocosDePessoa: [PessoaDoDanfse, BlocoPessoa | BlocoSuprimido][] = [
      ['intermediario', modelo.intermediario],
      ['destinatario', modelo.destinatario],
      ['tomador', modelo.tomador],
      ['prestador', modelo.prestador],
    ];
    for (const [quem, bloco] of blocosDePessoa) {
      if (excesso() <= 0) return;
      if (!('suprimido' in bloco)) plano.semEndereco.add(quem);
    }
    const listas: [ListaDoEspecial, ListaDanfse | undefined][] = [
      ['descontos', modelo.condominios?.descontos],
      ['cobrancas', modelo.condominios?.cobrancas],
      ['bensMoveis', modelo.bensMoveis?.itens],
      ['imoveis', modelo.imoveis?.unidades],
    ];
    for (const [qual, lista] of listas) {
      if (!lista) continue;
      let atual = lista.registros.length;
      for (let n = atual - 1; n >= 1 && excesso() > 0; n--) {
        // Cortar um registro só vale se a lista, com o "(...)", ficar mais curta.
        if (linhasDaLista(lista, n) < linhasDaLista(lista, atual)) {
          atual = n;
          plano.limite[qual] = n;
        }
      }
    }
    if (excesso() > 0) plano.cortarDemais = true;
  };

  const montar = (): RelatorioDesenho => {
    cabecalho();
    const descricao = servico(pessoas(identificacao()), fimDoCorpo);
    const y = aposADescricao(descricao.y);
    const complementoReduzido = informacoesComplementares(y, fimDoCorpo);
    const fimDoConteudoPt = maisBaixo;
    if (modelo.canhoto) canhoto(modelo.canhoto.numeroEChave);
    return {
      blocos,
      descricaoServicoReduzida: descricao.reduzida,
      informacoesComplementaresReduzidas: complementoReduzido,
      enderecosSuprimidos: [...plano.semEndereco],
      listasReduzidas: (['descontos', 'cobrancas', 'bensMoveis', 'imoveis'] as const).filter(
        (qual) => Number.isFinite(plano.limite[qual]),
      ),
      encurtados,
      fimDoConteudoPt,
    };
  };

  planejar();
  montar();
  if (modelo.marcaDagua) marcaDagua(modelo.marcaDagua);
  fase = 'frente';
  const relatorio = montar();

  // Item 2.2.3: borda da página de 1 ponto.
  const margem = cm(BORDA_PAGINA.margem);
  doc
    .lineWidth(BORDA_PAGINA.espessuraPt)
    .strokeColor(CORES.texto)
    .rect(margem, margem, cm(PAGINA.largura) - 2 * margem, cm(PAGINA.altura) - 2 * margem)
    .stroke();

  return relatorio;
}
