// Desenho do DANFSe v2.0 com pdfkit, a partir do modelo de impressão já
// montado. Aqui não há regra fiscal: só posição, fonte e ajuste do texto ao
// espaço. As posições horizontais são fixas (as quatro colunas da NT 008); a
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
import type { BlocoPessoa, BlocoSuprimido, DanfseModelo } from './modelo.js';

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

/** O que precisou ser encurtado para o documento caber em uma página. */
export interface RelatorioDesenho {
  readonly descricaoServicoReduzida: boolean;
  readonly informacoesComplementaresReduzidas: boolean;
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
  let maisBaixo = 0;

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

  /** Bloco reduzido ao texto fixo das notas 2, 3 e 4. */
  const blocoSuprimido = (texto: string, y: number): number => {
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
    escrever('DANFSe v2.0', xTitulo, topo + 1.5, 'tituloNegrito', t, centro);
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
    escrever(c.ambienteGerador, xDireita, cm(d.yAmbienteGerador), 'conteudo', FONTE.ambiente, {
      largura: larguraDireita,
    });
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
    extras: { comInscricao: boolean; prestador?: DanfseModelo['prestador'] },
  ): number => {
    if ('suprimido' in bloco) return blocoSuprimido(bloco.suprimido, y);
    divisoria(y);
    tituloDoBloco(titulo, y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, rotulo: 'CNPJ / CPF / NIF', valor: bloco.documento },
        ...(extras.comInscricao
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
    cursor = linha(
      [
        { col: 0, span: 2, rotulo: 'Endereço', valor: bloco.endereco },
        { col: 2, span: 2, rotulo: 'E-mail', valor: bloco.email },
      ],
      cursor,
    );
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
  const alturaAbaixoDaDescricao = (): number => {
    const anterior = fase;
    fase = 'medida';
    const altura = total(ibsCbs(federal(issqn(0)))) + cm(ALTURA_LINHA_SIMPLES);
    fase = anterior;
    return altura;
  };

  const servico = (y: number, fim: number): { y: number; reduzida: boolean } => {
    const s = modelo.servico;
    divisoria(y);
    tituloDoBloco('SERVIÇO PRESTADO', y, cm(PASSO_LINHA));
    let cursor = linha(
      [
        { col: 1, rotulo: 'Código de Tributação Nacional / Municipal', valor: s.codigos },
        { col: 2, rotulo: 'Código da NBS', valor: s.nbs },
        { col: 3, rotulo: 'Local da Prestação / Sigla UF / País', valor: s.localPrestacao },
      ],
      y,
    );

    // Descrição do código de tributação: sem rótulo, até duas linhas.
    usar('conteudo', FONTE.conteudo);
    const tributacao = quebrar(
      recursos.preparar(s.descricaoTributacao, 'conteudo').replace(/\n/g, ' '),
      LARGURA_TOTAL_TEXTO,
    );
    escreverLinhas(tributacao, cursor + 1, 2);
    cursor += Math.min(tributacao.length, 2) * ENTRELINHA_PT + FOLGA_PT;

    escrever(
      'Descrição do Serviço',
      xDaColuna(0) + RECUO_PT,
      cursor,
      'tituloNegrito',
      FONTE.rotuloCampo,
    );
    cursor += FONTE.rotuloCampo + 2.5;

    // Item 2.3 / design §8.3: a descrição leva o que precisa, desde que sobre a
    // reserva das Informações Complementares (linha de totais + duas linhas).
    usar('conteudo', FONTE.conteudo);
    const linhas = quebrar(
      recursos.preparar(s.descricaoServico, 'conteudo').trim(),
      LARGURA_TOTAL_TEXTO,
    );
    const livre = fim - cursor - alturaAbaixoDaDescricao() - 2 * FOLGA_PT;
    const reserva = 3 * ENTRELINHA_PT;
    const maximo = Math.max(1, Math.floor((livre - reserva) / ENTRELINHA_PT));
    const reduzida = escreverLinhas(linhas, cursor, maximo);
    cursor += Math.min(linhas.length, maximo) * ENTRELINHA_PT + FOLGA_PT;
    return { y: cursor, reduzida };
  };

  const issqn = (y: number): number => {
    const b = modelo.issqn;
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
          { col: 2, rotulo: 'Total Deduções/Reduções', valor: b.beneficio.deducoesReducoes },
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
        { col: 0, rotulo: 'Exclusões e Reduções da Base de Cálculo', valor: i.exclusoesReducoes },
        { col: 1, rotulo: 'Base de Cálculo Após Exclusões e Reduções', valor: i.baseCalculo },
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

  const total = (y: number): number => {
    const t = modelo.total;
    divisoria(y);
    tituloDoBloco('VALOR TOTAL DA NFS-E', y, cm(PASSO_LINHA_ALTA));
    const cursor = linha(
      [
        { col: 1, rotulo: 'Valor da Operação / Serviço', valor: t.valorServico },
        { col: 2, rotulo: 'Desconto Incondicionado', valor: t.descontoIncondicionado },
        { col: 3, rotulo: 'Desconto Condicionado', valor: t.descontoCondicionado },
      ],
      y,
      PASSO_LINHA_ALTA,
    );
    return linha(
      [
        { col: 0, rotulo: 'Total das Retenções (ISSQN / Federais)', valor: t.totalRetencoes },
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

  /** Ocupa o que sobrar até `fim`; a linha de totais (nota 10) sempre é impressa. */
  const informacoesComplementares = (y: number, fim: number): boolean => {
    const info = modelo.informacoesComplementares;
    divisoria(y);
    tituloDoBloco('INFORMAÇÕES COMPLEMENTARES', y, cm(ALTURA_LINHA_SIMPLES));
    const topo = y + cm(ALTURA_LINHA_SIMPLES) + 1;

    usar('conteudo', FONTE.conteudo);
    const totais = quebrar(
      recursos.preparar(info.totaisAproximados, 'conteudo'),
      LARGURA_TOTAL_TEXTO,
    );
    const texto = info.texto
      ? quebrar(recursos.preparar(info.texto, 'conteudo'), LARGURA_TOTAL_TEXTO)
      : [];
    const cabem = Math.floor((fim - topo - FOLGA_PT) / ENTRELINHA_PT);
    const maximoTexto = Math.max(0, cabem - totais.length);
    const reduzidas = escreverLinhas(texto, topo, maximoTexto);
    escreverLinhas(
      totais,
      topo + Math.min(texto.length, maximoTexto) * ENTRELINHA_PT,
      totais.length,
    );
    return reduzidas;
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

  const montar = (): RelatorioDesenho => {
    cabecalho();
    let y = identificacao();
    y = pessoa('PRESTADOR / FORNECEDOR', modelo.prestador, y, {
      comInscricao: true,
      prestador: modelo.prestador,
    });
    y = pessoa('TOMADOR / ADQUIRENTE', modelo.tomador, y, { comInscricao: true });
    y = pessoa('DESTINATÁRIO DA OPERAÇÃO', modelo.destinatario, y, { comInscricao: false });
    y = pessoa('INTERMEDIÁRIO DA OPERAÇÃO', modelo.intermediario, y, { comInscricao: true });
    const descricao = servico(y, fimDoCorpo);
    y = issqn(descricao.y);
    y = federal(y);
    y = ibsCbs(y);
    y = total(y);
    const complementoReduzido = informacoesComplementares(y, fimDoCorpo);
    const fimDoConteudoPt = maisBaixo;
    if (modelo.canhoto) canhoto(modelo.canhoto.numeroEChave);
    return {
      descricaoServicoReduzida: descricao.reduzida,
      informacoesComplementaresReduzidas: complementoReduzido,
      encurtados,
      fimDoConteudoPt,
    };
  };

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
