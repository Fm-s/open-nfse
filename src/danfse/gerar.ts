import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { ValidationError } from '../errors/validation.js';
import type { NFSe } from '../nfse/domain.js';
import { LOGO_NFSE_PNG_BASE64 } from './_logo-nfse.generated.js';
import { desenharDanfse, type FaceDanfse, type RelatorioDesenho } from './desenho.js';
import { paraWinAnsi } from './formato.js';
import { type DanfseModelo, montarModeloDanfse, type OpcoesModeloDanfse } from './modelo.js';

export interface GerarDanfseOptions extends OpcoesModeloDanfse {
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

/** Lançada quando uma entrada de `fontes` não é um arquivo de fonte que o pdfkit consiga ler. */
export class InvalidDanfseFontError extends ValidationError {
  constructor(
    /** Face de `GerarDanfseOptions.fontes` com o arquivo inválido. */
    public readonly face: 'titulo' | 'tituloNegrito' | 'conteudo',
    options?: { cause?: unknown },
  ) {
    super(`fontes.${face} não é um arquivo de fonte válido (TrueType/OpenType)`, options);
  }
}

/**
 * Gera o DANFSe (Documento Auxiliar da NFS-e) em PDF a partir de uma `NFSe`
 * tipada — geralmente a resposta de `cliente.emitir()` ou `fetchByChave()` —,
 * no modelo nacional único **"DANFSe v2.0" da NT 008 v1.02** (Anexo I): uma
 * página A4, com cabeçalho, identificação e QR Code, prestador, tomador,
 * destinatário, intermediário, serviço, tributação municipal, federal e
 * IBS/CBS, valor total e informações complementares.
 *
 * Aceita notas dos dois layouts (`nt004` e `nt009`). Offline: não toca a rede
 * nem o certificado. A marcação de homologação vem do `tpAmb` da própria
 * nota; a marca d'água de cancelada/substituída vem de `options.situacao`,
 * porque o XML da NFS-e não carrega essa situação.
 */
export async function gerarDanfse(nfse: NFSe, options?: GerarDanfseOptions): Promise<Buffer> {
  return (await renderizarDanfse(nfse, options)).pdf;
}

/** @internal exportada só para os testes — não faz parte da API pública. */
export async function renderizarDanfse(
  nfse: NFSe,
  opcoesInformadas?: GerarDanfseOptions,
): Promise<{ pdf: Buffer; relatorio: RelatorioDesenho; modelo: DanfseModelo }> {
  // `null` de um chamador JS vale como opções ausentes.
  const options: GerarDanfseOptions = opcoesInformadas ?? {};
  const modelo = montarModeloDanfse(nfse, options);
  const qr = QRCode.create(modelo.urlQrCode, { errorCorrectionLevel: 'M' });

  return await new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      autoFirstPage: false,
      info: {
        Title: `DANFSe ${modelo.identificacao.chave}`,
        Subject: 'Documento Auxiliar da NFS-e',
      },
    });
    const chunks: Buffer[] = [];
    let relatorio: RelatorioDesenho | undefined;
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => {
      if (relatorio) resolve({ pdf: Buffer.concat(chunks), relatorio, modelo });
    });

    try {
      doc.addPage();
      // NT 008, item 2.2: o DANFSe tem, obrigatoriamente, uma única página.
      let segundaPagina = false;
      doc.on('pageAdded', () => {
        segundaPagina = true;
      });

      const { nomes, fornecidas } = registrarFontes(doc, options.fontes);
      relatorio = desenharDanfse(doc, modelo, {
        fontes: nomes,
        logoPng: Buffer.from(LOGO_NFSE_PNG_BASE64, 'base64'),
        qr: { tamanho: qr.modules.size, modulos: qr.modules.data },
        preparar: (texto, face) =>
          fornecidas.has(face) ? semControles(texto) : paraWinAnsi(texto),
      });
      if (segundaPagina) throw new Error('DANFSe: o desenho tentou abrir uma segunda página');
      doc.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

type Doc = InstanceType<typeof PDFDocument>;

const FONTES_EMBUTIDAS: Readonly<Record<FaceDanfse, string>> = {
  titulo: 'Helvetica',
  tituloNegrito: 'Helvetica-Bold',
  conteudo: 'Helvetica',
};

function registrarFontes(
  doc: Doc,
  fontes: GerarDanfseOptions['fontes'],
): { nomes: Record<FaceDanfse, string>; fornecidas: Set<FaceDanfse> } {
  const nomes = { ...FONTES_EMBUTIDAS };
  const fornecidas = new Set<FaceDanfse>();
  for (const face of ['titulo', 'tituloNegrito', 'conteudo'] as const) {
    const bytes = fontes?.[face];
    if (bytes === undefined || bytes === null) continue;
    const nome = `danfse-${face}`;
    try {
      doc.registerFont(nome, Buffer.from(bytes));
      doc.font(nome); // o pdfkit só lê o arquivo aqui
    } catch (cause) {
      throw new InvalidDanfseFontError(face, { cause });
    }
    nomes[face] = nome;
    fornecidas.add(face);
  }
  return { nomes, fornecidas };
}

/** Para fontes do chamador: só normaliza quebras de linha, tabs e caracteres de controle. */
function semControles(texto: string): string {
  return (
    texto
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, ' ')
      // biome-ignore lint/suspicious/noControlCharactersInRegex: remover os controles é o propósito
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
  );
}
