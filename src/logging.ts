export type LogContext = Record<string, unknown>;

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
}

/**
 * Isola a lib de um `Logger` do consumidor que lança: uma exceção de log no
 * meio de um POST não pode virar falha da operação (nem esconder a chave de uma
 * nota já autorizada). O `NfseClient` embrulha o logger configurado uma vez.
 *
 * @internal
 */
export function makeSafeLogger(inner: Logger): Logger {
  const seguro =
    (nivel: keyof Logger) =>
    (message: string, context?: LogContext): void => {
      try {
        inner[nivel](message, context);
      } catch {
        /* o logger falhou: não há onde registrar */
      }
    };
  return {
    debug: seguro('debug'),
    info: seguro('info'),
    warn: seguro('warn'),
    error: seguro('error'),
  };
}

export const noopLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};
