// Formatadores do DANFSe (NT 008 v1.03, itens 2.4.5 e 3.4.1). Funções puras: recebem o
// valor do DTO e devolvem o texto impresso. Campo sem informação vira traço
// (nota 12 da NT).

export const TRACO = '-';

/** Texto aparado; ausente ou em branco vira traço. */
export function texto(valor: string | undefined): string {
  const aparado = valor?.trim();
  return aparado ? aparado : TRACO;
}

/**
 * Máscara de CNPJ (`00.000.000/0000-00`) ou CPF (`000.000.000-00`). O CNPJ
 * pode ser alfanumérico (IN RFB nº 2.229/2024; `TSCNPJ` = `[0-9A-Z]{14}`): as
 * letras fazem parte do número e são mantidas. Valor que não é nem um nem
 * outro volta como veio.
 */
export function formatCnpjCpf(valor: string): string {
  const v = valor.replace(/[./\-\s]/g, '').toUpperCase();
  if (/^[0-9A-Z]{14}$/.test(v)) {
    return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12)}`;
  }
  if (/^[0-9]{11}$/.test(v)) {
    return `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9)}`;
  }
  return valor;
}

const DATA_HORA_BRASILIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function partesEmBrasilia(valor: Date | undefined): Record<string, string> | undefined {
  // Um DTO que passou por JSON traz as datas como texto ISO: aceita, em vez de
  // imprimir um traço no lugar de uma data que existe.
  const bruto: unknown = valor;
  const data =
    bruto instanceof Date
      ? bruto
      : typeof bruto === 'string' || typeof bruto === 'number'
        ? new Date(bruto)
        : undefined;
  if (data === undefined || Number.isNaN(data.getTime())) return undefined;
  const partes: Record<string, string> = {};
  for (const { type, value } of DATA_HORA_BRASILIA.formatToParts(data)) partes[type] = value;
  return partes;
}

/**
 * `DD/MM/AAAA` no horário de Brasília. Os campos date-only do DTO (`dCompet`)
 * são ancorados na meia-noite de Brasília pelo parser.
 */
export function formatData(data: Date | undefined): string {
  const p = partesEmBrasilia(data);
  return p ? `${p.day}/${p.month}/${p.year}` : TRACO;
}

/**
 * `DD/MM/AAAA hh:mm:ss` no horário de Brasília. O DTO guarda um instante
 * (`Date`), sem o offset que veio no XML; a Sefin Nacional registra `dhProc`
 * em `-03:00`, então o horário de Brasília reproduz o valor do documento.
 */
export function formatDataHora(data: Date | undefined): string {
  const p = partesEmBrasilia(data);
  return p ? `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}` : TRACO;
}

const DUAS_CASAS = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Duas casas, sem o sinal de um zero negativo (`-0` ou valor que arredonda para zero). */
function duasCasas(valor: number): string {
  const formatado = DUAS_CASAS.format(valor);
  return formatado === '-0,00' ? '0,00' : formatado;
}

/** `R$ 1.234,56`. */
export function formatMoeda(valor: number | undefined): string {
  return valor === undefined ? TRACO : `R$ ${duasCasas(valor)}`;
}

/** `12,34 %`. */
export function formatPercentual(valor: number | undefined): string {
  return valor === undefined ? TRACO : `${duasCasas(valor)} %`;
}

/** CEP na máscara da NT 008 (`nn.nnn-nnn`); código postal do exterior volta como veio. */
export function formatCep(cep: string | undefined): string {
  if (cep === undefined) return TRACO;
  return /^[0-9]{8}$/.test(cep) ? `${cep.slice(0, 2)}.${cep.slice(2, 5)}-${cep.slice(5)}` : cep;
}

/** `(nn) nnnnn-nnnn` / `(nn) nnnn-nnnn`; outros tamanhos (DDI, ramal) voltam como vieram. */
export function formatTelefone(fone: string | undefined): string {
  if (fone === undefined) return TRACO;
  if (/^[0-9]{11}$/.test(fone)) return `(${fone.slice(0, 2)}) ${fone.slice(2, 7)}-${fone.slice(7)}`;
  if (/^[0-9]{10}$/.test(fone)) return `(${fone.slice(0, 2)}) ${fone.slice(2, 6)}-${fone.slice(6)}`;
  return texto(fone);
}

/** Código de tributação nacional: `nn.nn.nn`. */
export function formatCodTribNac(codigo: string): string {
  return /^[0-9]{6}$/.test(codigo)
    ? `${codigo.slice(0, 2)}.${codigo.slice(2, 4)}.${codigo.slice(4)}`
    : codigo;
}

/** Código da NBS: `n.nnnn.nn.nn`. */
export function formatNbs(codigo: string | undefined): string {
  if (codigo === undefined) return TRACO;
  return /^[0-9]{9}$/.test(codigo)
    ? `${codigo.slice(0, 1)}.${codigo.slice(1, 5)}.${codigo.slice(5, 7)}.${codigo.slice(7)}`
    : codigo;
}

/** NCM na máscara da NT 008 (`nnnn.nn.nn`, item 3.4.1); outros tamanhos voltam como vieram. */
export function formatNcm(codigo: string | undefined): string {
  if (codigo === undefined) return TRACO;
  return /^[0-9]{8}$/.test(codigo)
    ? `${codigo.slice(0, 4)}.${codigo.slice(4, 6)}.${codigo.slice(6)}`
    : codigo;
}

/** Texto acima do limite é cortado em `limite - 3` e recebe reticências (NT 008, item 2.4.5). */
export function truncar(valor: string, limite: number): string {
  return valor.length > limite ? `${valor.slice(0, limite - 3)}...` : valor;
}

/**
 * Soma as parcelas presentes, arredondada a 2 casas; `undefined` quando
 * nenhuma parcela existe (o campo sai como traço, não como zero).
 */
export function somar(...parcelas: (number | undefined)[]): number | undefined {
  const presentes = parcelas.filter((p): p is number => p !== undefined);
  if (presentes.length === 0) return undefined;
  const total = Math.round(presentes.reduce((soma, p) => soma + p, 0) * 100) / 100;
  // `-0 === 0`: devolve o zero positivo.
  return total === 0 ? 0 : total;
}

// Tabela do IBGE: os dois primeiros dígitos do código do município são a UF.
const UF_POR_CODIGO_IBGE: Readonly<Record<string, string>> = {
  '11': 'RO',
  '12': 'AC',
  '13': 'AM',
  '14': 'RR',
  '15': 'PA',
  '16': 'AP',
  '17': 'TO',
  '21': 'MA',
  '22': 'PI',
  '23': 'CE',
  '24': 'RN',
  '25': 'PB',
  '26': 'PE',
  '27': 'AL',
  '28': 'SE',
  '29': 'BA',
  '31': 'MG',
  '32': 'ES',
  '33': 'RJ',
  '35': 'SP',
  '41': 'PR',
  '42': 'SC',
  '43': 'RS',
  '50': 'MS',
  '51': 'MT',
  '52': 'GO',
  '53': 'DF',
};

/** Sigla da UF de um código de município do IBGE (7 dígitos). */
export function ufDoCodigoIbge(codigo: string | undefined): string | undefined {
  return codigo === undefined ? undefined : UF_POR_CODIGO_IBGE[codigo.slice(0, 2)];
}

// Caracteres do WinAnsi (CP1252) fora da faixa Latin-1 — os únicos, além de
// U+0020–U+007E e U+00A1–U+00FF, que as fontes embutidas do PDF codificam.
const EXTRAS_WIN_ANSI = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/**
 * Deixa o texto seguro para as fontes embutidas do PDF: acentos decompostos
 * são recompostos (NFC), tab e espaço não-separável viram espaço, quebras de
 * linha são normalizadas para `\n`, caracteres de controle e de largura zero
 * somem e o que a fonte não codifica vira `?`.
 */
export function paraWinAnsi(valor: string): string {
  let saida = '';
  for (const caractere of valor.normalize('NFC').replace(/\r\n?/g, '\n')) {
    const codigo = caractere.codePointAt(0) ?? 0;
    if (caractere === '\n') saida += '\n';
    else if ((codigo >= 0x200b && codigo <= 0x200d) || codigo === 0xfeff) continue;
    else if (caractere === '\t' || codigo === 0xa0) saida += ' ';
    else if (codigo < 0x20 || (codigo >= 0x7f && codigo <= 0x9f)) continue;
    else if (codigo <= 0x7e || (codigo >= 0xa1 && codigo <= 0xff)) saida += caractere;
    else saida += EXTRAS_WIN_ANSI.has(caractere) ? caractere : '?';
  }
  return saida;
}

/** Quebras de linha e sequências de espaços viram um espaço só. */
export function semQuebras(valor: string): string {
  return valor.replace(/\s+/g, ' ').trim();
}
