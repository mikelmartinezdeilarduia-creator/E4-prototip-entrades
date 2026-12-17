// Arrencada: MODE=secure|race|vulnerable  HOST=127.0.0.1  PORT=3000  LAB=1  DB=data/entrades.db
import { createServer } from 'node:http';
import { openDb, resetDb } from './db.js';
import { createLogger } from './logger.js';
import { createApp } from './app.js';

const MODE = process.env.MODE ?? 'secure';
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 3000);
const LAB = process.env.LAB === '1';
const DB = process.env.DB ?? `data/entrades-${MODE}.db`;

const db = openDb(DB);
resetDb(db); // cada arrencada parteix de les dades fictícies fixes
const log = createLogger(process.env.LOG ?? `logs/api-${MODE}.log`);
const app = createApp({ db, log, mode: MODE, lab: LAB });

createServer(app).listen(PORT, HOST, () => {
  log('info', 'servidor_iniciat', { mode: MODE, host: HOST, port: PORT, lab: LAB, db: DB });
});
