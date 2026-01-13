export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type Logger = {
  debug: (obj: Record<string, unknown>, msg?: string) => void;
  info: (obj: Record<string, unknown>, msg?: string) => void;
  warn: (obj: Record<string, unknown>, msg?: string) => void;
  error: (obj: Record<string, unknown>, msg?: string) => void;
  child: (bindings: Record<string, unknown>) => Logger;
};

function emit(level: LogLevel, obj: Record<string, unknown>, msg?: string): void {
  const line = {
    ts: new Date().toISOString(),
    level,
    msg: msg ?? '',
    ...obj,
  };
  // Pino-style: one JSON object per line.
  // This is index-friendly and works great with log aggregation.
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(line));
}

export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  const base = { ...bindings };
  return {
    debug: (obj, msg) => emit('debug', { ...base, ...obj }, msg),
    info: (obj, msg) => emit('info', { ...base, ...obj }, msg),
    warn: (obj, msg) => emit('warn', { ...base, ...obj }, msg),
    error: (obj, msg) => emit('error', { ...base, ...obj }, msg),
    child: (b) => createLogger({ ...base, ...b }),
  };
}



