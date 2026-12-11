import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('undici/index.js');
  vi.resetModules();
});

describe('undici (ponto único de import)', () => {
  it('exporta o undici real, com Agent que despacha e fecha', async () => {
    const { Agent } = await import('./undici.js');
    const agent = new Agent();
    expect(typeof agent.dispatch).toBe('function');
    await agent.close();
  });

  it('falha no import quando o runtime entrega um Agent sem dispatch (stub do Bun)', async () => {
    vi.resetModules();
    vi.doMock('undici/index.js', () => ({ Agent: class {}, errors: {}, request: () => {} }));
    await expect(import('./undici.js')).rejects.toThrow(/não é o pacote real/);
  });
});
