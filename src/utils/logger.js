import { config } from '../config/env.js';

const LEVELS = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };
const threshold = LEVELS[config.logLevel] ?? LEVELS.info;

const emit = (level, fn) => (...args) => {
  if (LEVELS[level] <= threshold) fn(`[${level}]`, ...args);
};

export const logger = {
  error: emit('error', console.error),
  warn: emit('warn', console.warn),
  info: emit('info', console.log),
  debug: emit('debug', console.log),
};
