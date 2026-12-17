// API REST de compra d'entrades + interfície web mínima.
// Tres modes per poder repetir les MATEIXES proves abans i després de corregir (E2, apartat 2):
//   vulnerable : confia en el preu del client, no torna a comprovar l'estoc, errors amb traça
//   race       : preu i estoc correctes, però lectura-comprovació-escriptura no atòmica (només R3 obert)
//   secure     : tots els controls de l'E2 aplicats
import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { cobrarSimulat } from './gateway.js';

export const MODES = {
  vulnerable: { trustClientPrice: true,  checkStock: false, atomicStock: false, verboseErrors: true  },
  race:       { trustClientPrice: false, checkStock: true,  atomicStock: false, verboseErrors: false },
  secure:     { trustClientPrice: false, checkStock: true,  atomicStock: true,  verboseErrors: false },
};

const MAX_QUANTITAT = 6;
const MAX_BODY = 4 * 1024;

class PublicError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export function createApp({ db, log, mode = 'secure', lab = false, gatewayLatencyMs = 60, indexHtml }) {
  const cfg = MODES[mode];
  if (!cfg) throw new Error(`Mode desconegut: ${mode}`);
  const html = indexHtml ?? readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

  const q = {
    trams: db.prepare(`SELECT t.id, t.nom, t.preu_cents, t.estoc, e.nom AS esdeveniment, e.data
                       FROM trams t JOIN esdeveniments e ON e.id = t.esdeveniment_id ORDER BY t.id`),
    tram: db.prepare('SELECT id, nom, preu_cents, estoc FROM trams WHERE id = ?'),
    reservaAtomica: db.prepare('UPDATE trams SET estoc = estoc - ? WHERE id = ? AND estoc >= ?'),
    restaNoAtomica: db.prepare('UPDATE trams SET estoc = ? WHERE id = ?'),
    retornaEstoc: db.prepare('UPDATE trams SET estoc = estoc + ? WHERE id = ?'),
    novaCompra: db.prepare(`INSERT INTO compres (tram_id, quantitat, import_cents, estat) VALUES (?, ?, ?, 'pendent')`),
    tancaCompra: db.prepare('UPDATE compres SET estat = ?, codi_entrada = ?, transaccio_pag = ? WHERE id = ?'),
    compres: db.prepare('SELECT * FROM compres ORDER BY id'),
  };

  // ---------- validació d'entrada ----------
  function parsePurchase(body) {
    let data;
    try { data = JSON.parse(body); }
    catch (e) {
      // En mode vulnerable deixem que l'excepció arribi al gestor amb tot el detall.
      if (cfg.verboseErrors) throw e;
      throw new PublicError(400, 'peticio_invalida', 'El cos de la petició no és JSON vàlid.');
    }
    if (cfg.verboseErrors) return data; // la variant vulnerable no valida tipus
    if (typeof data !== 'object' || data === null) throw new PublicError(400, 'peticio_invalida', 'Format no vàlid.');
    const tramId = data.tram_id, quantitat = data.quantity;
    if (!Number.isInteger(tramId) || tramId <= 0) throw new PublicError(400, 'peticio_invalida', 'tram_id ha de ser un enter positiu.');
    if (!Number.isInteger(quantitat) || quantitat < 1 || quantitat > MAX_QUANTITAT)
      throw new PublicError(400, 'peticio_invalida', `quantity ha de ser un enter entre 1 i ${MAX_QUANTITAT}.`);
    return data;
  }

  // ---------- compra ----------
  async function comprar(data, ctx) {
    const tramId = data.tram_id, quantitat = data.quantity;
    const tram = q.tram.get(tramId);
    if (!tram) throw new PublicError(404, 'tram_inexistent', 'El tram no existeix.');

    // Import: R1 / R03
    let importCents;
    if (cfg.trustClientPrice) {
      // VULNERABLE: el navegador decideix quant es cobra.
      importCents = data.total_cents ?? (data.price_cents ?? tram.preu_cents) * quantitat;
    } else {
      importCents = tram.preu_cents * quantitat; // tarifa oficial × quantitat
      if (data.price_cents !== undefined || data.total_cents !== undefined) {
        const enviat = data.total_cents ?? data.price_cents;
        if (enviat !== importCents && enviat !== tram.preu_cents)
          log('warn', 'preu_client_ignorat', { ...ctx, tram_id: tramId, enviat, oficial_cents: importCents });
      }
    }

    let compraId;
    if (cfg.atomicStock) {
      // SEGUR (R2 + R3): reserva condicional i registre en una sola transacció ABANS del cobrament.
      db.exec('BEGIN IMMEDIATE');
      try {
        const r = q.reservaAtomica.run(quantitat, tramId, quantitat);
        if (r.changes === 0) {
          db.exec('ROLLBACK');
          log('warn', 'compra_rebutjada_sense_estoc', { ...ctx, tram_id: tramId, quantitat });
          throw new PublicError(409, 'sense_estoc', 'No queden prou entrades en aquest tram.');
        }
        compraId = Number(q.novaCompra.run(tramId, quantitat, importCents).lastInsertRowid);
        db.exec('COMMIT');
      } catch (e) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw e;
      }
    } else {
      // NO ATÒMIC: llegeix, (potser) comprova, espera el pagament i després escriu.
      const estocLlegit = tram.estoc;
      if (cfg.checkStock && estocLlegit < quantitat) {
        log('warn', 'compra_rebutjada_sense_estoc', { ...ctx, tram_id: tramId, quantitat });
        throw new PublicError(409, 'sense_estoc', 'No queden prou entrades en aquest tram.');
      }
      compraId = Number(q.novaCompra.run(tramId, quantitat, importCents).lastInsertRowid);
      ctx._estocLlegit = estocLlegit;
    }

    // Passarel·la simulada: rep l'import calculat (pel servidor en mode segur).
    const pag = await cobrarSimulat(importCents, { latencyMs: gatewayLatencyMs });

    if (!cfg.atomicStock) {
      // Escriu l'estoc a partir del valor llegit abans de l'espera → lost update.
      q.restaNoAtomica.run(ctx._estocLlegit - quantitat, tramId);
    }

    if (!pag.aprovat) {
      if (cfg.atomicStock) q.retornaEstoc.run(quantitat, tramId);
      q.tancaCompra.run('rebutjada', null, null, compraId);
      log('warn', 'pagament_rebutjat', { ...ctx, compra_id: compraId, motiu: pag.motiu });
      throw new PublicError(402, 'pagament_rebutjat', 'La passarel·la simulada ha rebutjat el pagament.');
    }
    const codi = 'ENT-' + randomBytes(4).toString('hex').toUpperCase();
    q.tancaCompra.run('confirmada', codi, pag.transaccio, compraId);
    log('info', 'compra_confirmada', { ...ctx, compra_id: compraId, tram_id: tramId, quantitat, import_cents: importCents });
    return { compra_id: compraId, tram: tram.nom, quantitat, import_cents: importCents, entrada: codi, transaccio: pag.transaccio };
  }

  // ---------- HTTP ----------
  function send(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(cfg.verboseErrors ? { 'X-Powered-By': `Node.js ${process.version}`, 'X-Lab-Mode': mode } : {}),
    });
    res.end(body);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { reject(new PublicError(413, 'peticio_massa_gran', 'Cos massa gran.')); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  return async function handler(req, res) {
    const ctx = { req_id: randomUUID().slice(0, 8), ip: req.socket.remoteAddress, metode: req.method, ruta: req.url };
    try {
      const url = new URL(req.url, 'http://lab');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'" });
        return res.end(html);
      }
      if (req.method === 'GET' && url.pathname === '/api/trams') return send(res, 200, { mode, trams: q.trams.all() });
      if (req.method === 'POST' && url.pathname === '/api/compres') {
        const data = parsePurchase(await readBody(req));
        return send(res, 201, await comprar(data, ctx));
      }
      // Endpoints només de laboratori (LAB=1): consultar l'estat de la BD i reiniciar dades fictícies.
      if (lab && req.method === 'GET' && url.pathname === '/api/lab/estat') return send(res, 200, { mode, trams: q.trams.all(), compres: q.compres.all() });
      if (lab && req.method === 'POST' && url.pathname === '/api/lab/reset') {
        const { resetDb } = await import('./db.js'); resetDb(db);
        log('info', 'lab_reset', ctx); return send(res, 200, { ok: true });
      }
      throw new PublicError(404, 'no_trobat', 'Recurs no trobat.');
    } catch (err) {
      if (err instanceof PublicError) {
        if (err.status >= 400 && err.status < 500 && err.code === 'peticio_invalida') log('warn', 'peticio_invalida', { ...ctx, detall: err.message });
        return send(res, err.status, { error: err.code, missatge: err.message, ref: ctx.req_id });
      }
      // Error inesperat
      log('error', 'error_intern', { ...ctx, nom: err.name, missatge: err.message, stack: err.stack });
      if (cfg.verboseErrors) {
        // VULNERABLE (R4): exposa traça, rutes i versió.
        return send(res, 500, { error: err.name, message: err.message, stack: err.stack, node: process.version, cwd: process.cwd() });
      }
      return send(res, 500, { error: 'error_intern', missatge: "S'ha produït un error. Consulta la referència amb suport.", ref: ctx.req_id });
    }
  };
}
