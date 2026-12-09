#!/usr/bin/env node
// Embute os ativos binários do DANFSe em um módulo TS, para que o pacote
// publicado (só `dist/`, build por `tsc`) não dependa de ler arquivos em runtime.
//
// Entrada: assets/danfse/logo-nfse-horizontal.png — a logomarca oficial da
// NFS-e exigida pela NT 008 (item 2.4.3), "Logo - NFS-e - Horizontal.png" da
// página "Logos da NFS-e" do Portal, reduzida para 400 px de largura
// (`sips -Z 400`); no DANFSe ela ocupa 4,00 × 0,85 cm.
//
// Uso: node scripts/generate-danfse-assets.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const origem = join(raiz, 'assets', 'danfse', 'logo-nfse-horizontal.png');
const destino = join(raiz, 'src', 'danfse', '_logo-nfse.generated.ts');

const base64 = readFileSync(origem).toString('base64');
writeFileSync(
  destino,
  `// GERADO por scripts/generate-danfse-assets.mjs — não edite à mão.
// Logomarca oficial da NFS-e (NT 008, item 2.4.3), PNG em base64.
export const LOGO_NFSE_PNG_BASE64 =
  '${base64}';
`,
);
console.log(`${destino}: ${base64.length} caracteres`);
