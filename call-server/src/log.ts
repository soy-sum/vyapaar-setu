// One-line JSON logs. Never pass a key here; phone numbers go through maskPhone first.

export interface Log {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
}

const SECRET_NAMES = /key|token|secret|authorization|password/i;

function clean(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, SECRET_NAMES.test(name) ? "[hidden]" : value]));
}

export const consoleLog: Log = {
  info: (message, fields) => console.log(JSON.stringify({ t: new Date().toISOString(), level: "info", message, ...clean(fields) })),
  warn: (message, fields) => console.warn(JSON.stringify({ t: new Date().toISOString(), level: "warn", message, ...clean(fields) })),
};

export const silentLog: Log = { info: () => {}, warn: () => {} };
