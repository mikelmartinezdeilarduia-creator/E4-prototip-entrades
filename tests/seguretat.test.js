// Proves de regressió automàtiques (node --test). Arrenquen un servidor HTTP real en un port efímer
// per a cada mode i comproven resposta + estat de la base de dades.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb, resetDb } from '../src/db.js';
import { createApp } from '../src/app.js';

async function arrenca(mode) {
  const db = openDb(':memory:');
  resetDb(db);
  const logs = [];
  const log = (level, event, data) => logs.push({ level, event, ...data });
  const srv = createServer(createApp({ db, log, mode, lab: true, gatewayLatencyMs: 30 }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = async (body, raw = false) => {
    const r = await fetch(base + '/api/compres', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw ? body : JSON.stringify(body) });
    return { status: r.status, json: await r.json(), headers: r.headers };
  };
  const estoc = (id) => db.prepare('SELECT estoc FROM trams WHERE id = ?').get(id).estoc;
  const compres = (id) => db.prepare("SELECT * FROM compres WHERE tram_id = ? AND estat = 'confirmada'").all(id);
  return { db, srv, post, estoc, compres, logs, reset: () => resetDb(db) };
}

describe('mode secure (després de la correcció)', () => {
  let s;
  before(async () => { s = await arrenca('secure'); });
  after(() => s.srv.close());

  test('R01/R02 compra legítima: 201, entrada emesa, estoc 2 → 1', async () => {
    s.reset();
    const r = await s.post({ tram_id: 1, quantity: 1 });
    assert.equal(r.status, 201);
    assert.match(r.json.entrada, /^ENT-[0-9A-F]{8}$/);
    assert.equal(s.estoc(1), 1);
    assert.equal(s.compres(1).length, 1);
  });

  test('R03 price_cents=1 / total_cents=0 → es registra el preu oficial 18,00 €', async () => {
    s.reset();
    const r = await s.post({ tram_id: 1, quantity: 1, price_cents: 1, total_cents: 0 });
    assert.equal(r.status, 201);
    assert.equal(r.json.import_cents, 1800);
    assert.equal(s.compres(1)[0].import_cents, 1800);
    assert.ok(s.logs.some((l) => l.event === 'preu_client_ignorat'));
  });

  test('R04 tram esgotat → 409 i cap entrada', async () => {
    s.reset();
    const r = await s.post({ tram_id: 2, quantity: 1 });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'sense_estoc');
    assert.equal(s.compres(2).length, 0);
    assert.equal(s.estoc(2), 0);
  });

  test('R04/R3 tres peticions simultànies per 2 places → 2 confirmades, 1 rebutjada, estoc 0', async () => {
    s.reset();
    const rs = await Promise.all([1, 2, 3].map(() => s.post({ tram_id: 1, quantity: 1 })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 201, 409]);
    assert.equal(s.compres(1).length, 2);
    assert.equal(s.estoc(1), 0);
  });

  test('R05 JSON malformat → 400 genèric, sense traça; detall només al log', async () => {
    s.reset();
    const r = await s.post('{"tram_id": 1,', true);
    assert.equal(r.status, 400);
    assert.deepEqual(Object.keys(r.json).sort(), ['error', 'missatge', 'ref']);
    assert.doesNotMatch(JSON.stringify(r.json), /stack|node:|SyntaxError|v\d+\./);
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  test('R02/R05 quantitat negativa o no entera → 400 i estoc intacte', async () => {
    s.reset();
    for (const quantity of [-5, 0, 1.5, '2', 99]) {
      const r = await s.post({ tram_id: 3, quantity });
      assert.equal(r.status, 400, `quantity=${JSON.stringify(quantity)}`);
    }
    assert.equal(s.estoc(3), 50);
  });
});

describe('mode vulnerable (abans de la correcció) — les proves HAN de detectar la fallada', () => {
  let s;
  before(async () => { s = await arrenca('vulnerable'); });
  after(() => s.srv.close());

  test('R03 falla: es registra l\'import enviat pel client', async () => {
    s.reset();
    await s.post({ tram_id: 1, quantity: 1, price_cents: 1, total_cents: 0 });
    assert.equal(s.compres(1)[0].import_cents, 0);
  });
  test('R04 falla: es ven una entrada d\'un tram esgotat', async () => {
    s.reset();
    const r = await s.post({ tram_id: 2, quantity: 1 });
    assert.equal(r.status, 201);
    assert.equal(s.estoc(2), -1);
  });
  test('R05 falla: la resposta conté la traça', async () => {
    const r = await s.post('{"tram_id": 1,', true);
    assert.equal(r.status, 500);
    assert.ok(r.json.stack);
  });
});

describe('mode race — preu i estoc comprovats però no atòmics', () => {
  let s;
  before(async () => { s = await arrenca('race'); });
  after(() => s.srv.close());

  test('R3 falla: 3 compres confirmades per 2 places', async () => {
    s.reset();
    const rs = await Promise.all([1, 2, 3].map(() => s.post({ tram_id: 1, quantity: 1 })));
    assert.equal(rs.filter((r) => r.status === 201).length, 3);
    assert.equal(s.compres(1).length, 3);
    assert.equal(s.estoc(1), 1); // lost update: l'estoc ni tan sols reflecteix les vendes
  });
});
