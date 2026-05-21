/** Timestamped logger with named tags. */
const ts = () => new Date().toISOString().slice(11, 23);

export const log = {
  info: (tag: string, msg: string, ...rest: unknown[]) =>
    console.log(`${ts()} [${tag}] ${msg}`, ...rest),
  warn: (tag: string, msg: string, ...rest: unknown[]) =>
    console.warn(`${ts()} [${tag}] ${msg}`, ...rest),
  error: (tag: string, msg: string, ...rest: unknown[]) =>
    console.error(`${ts()} [${tag}] ${msg}`, ...rest),
  debug: (tag: string, msg: string, ...rest: unknown[]) => {
    if (process.env.LOG_TICK === "1") console.log(`${ts()} [${tag}] ${msg}`, ...rest);
  },
};
