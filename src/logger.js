// Log tècnic local (JSON per línia). El detall intern queda aquí, mai a la resposta HTTP (R05 / risc R4).
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function createLogger(file = 'logs/api.log', { echo = true } = {}) {
  if (file) mkdirSync(dirname(file), { recursive: true });
  return function log(level, event, data = {}) {
    const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
    if (file) appendFileSync(file, line + '\n');
    if (echo) console.log(line);
  };
}
