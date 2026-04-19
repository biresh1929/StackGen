import pino from 'pino';

// pino-pretty formats logs with colors, timestamps, and level labels in the terminal.
// Falls back to plain JSON if pino-pretty isn't installed (shouldn't happen, but safe).
const transport = (() => {
  try {
    require.resolve('pino-pretty');
    return pino.transport({
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss',   // e.g. 14:32:01
        ignore: 'pid,hostname',
        messageFormat: '{msg}',
        levelFirst: false,
      }
    });
  } catch {
    return undefined;
  }
})();

const pinoLogger = pino(
  {
    level: process.env.LOG_LEVEL ?? 'info',
    base: undefined,                // omit pid/hostname from every line
  },
  transport
);

// ── Public API ────────────────────────────────────────────────────────────────
// Keeps the same shape as the old logger so existing call sites work unchanged,
// but also exposes the raw pino instance for structured calls.

export const logger = pinoLogger;

export const log = {
  info:    (msg: string, data?: object) => pinoLogger.info(data ?? {}, msg),
  success: (msg: string, data?: object) => pinoLogger.info({ ...data, ok: true }, `✓ ${msg}`),
  warn:    (msg: string, data?: object) => pinoLogger.warn(data ?? {}, msg),
  error:   (msg: string, data?: object) => pinoLogger.error(data ?? {}, msg),
  debug:   (msg: string, data?: object) => pinoLogger.debug(data ?? {}, msg),
  dim:     (msg: string)                => pinoLogger.debug({}, msg),

  // Structured helpers for common patterns
  request: (method: string, path: string, statusCode: number, ms: number) =>
    pinoLogger.info({ method, path, statusCode, ms }, `${method} ${path} → ${statusCode} (${ms}ms)`),

  ws: (event: string, data?: object) =>
    pinoLogger.info({ ws: true, ...data }, `[WS] ${event}`),

  docker: (msg: string, data?: object) =>
    pinoLogger.info({ docker: true, ...data }, `[Docker] ${msg}`),

  phase: (phase: string, data?: object) =>
    pinoLogger.info({ phase, ...data }, `[${phase.toUpperCase()}] ${data ? JSON.stringify(data) : ''}`),
};
