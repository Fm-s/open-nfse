import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Agent, errors, request } from './undici.js';

const SRC = join(import.meta.dirname, '..');
const ENTRADA = join('http', 'undici.ts');
/** `import { X } from 'undici'` em tempo de execução; `import type` não conta. */
const IMPORT_EM_RUNTIME = /^\s*(import|export)\s+(?!type\b)[^;]*?from\s+['"]undici['"]/m;

async function arquivosDaLib(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true });
  const arquivos = await Promise.all(
    entradas.map((entrada) => {
      const caminho = join(dir, entrada.name);
      if (entrada.isDirectory()) return arquivosDaLib(caminho);
      const ehFonte = entrada.name.endsWith('.ts') && !entrada.name.endsWith('.test.ts');
      return Promise.resolve(ehFonte ? [caminho] : []);
    }),
  );
  return arquivos.flat();
}

describe('undici (ponto único de import)', () => {
  it('exporta o undici real, com Agent que despacha e fecha', async () => {
    const agent = new Agent();
    expect(typeof agent.dispatch).toBe('function');
    expect(typeof agent.close).toBe('function');
    expect(typeof request).toBe('function');
    expect(typeof errors.ConnectTimeoutError).toBe('function');
    await agent.close();
  });

  it("nenhum módulo da lib importa 'undici' em runtime fora de http/undici.ts", async () => {
    const proibidos: string[] = [];
    for (const arquivo of await arquivosDaLib(SRC)) {
      const caminho = relative(SRC, arquivo);
      if (caminho === ENTRADA) continue;
      if (IMPORT_EM_RUNTIME.test(await readFile(arquivo, 'utf8'))) proibidos.push(caminho);
    }
    // Sob o Bun, `from 'undici'` é um stub sem mTLS: use './http/undici.js'.
    expect(proibidos).toEqual([]);
  });
});
