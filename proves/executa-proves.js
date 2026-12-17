// Bateria de proves de seguretat contra un servidor en marxa (cal LAB=1).
// Ús: node proves/executa-proves.js [http://127.0.0.1:3000]
// Les mateixes proves es llancen contra MODE=vulnerable, race i secure (abans/després).
const BASE = process.argv[2] ?? 'http://127.0.0.1:3000';
const eur = (c) => (c / 100).toFixed(2) + ' €';

async function req(method, path, body, raw = false) {
  const r = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, headers: Object.fromEntries(r.headers) };
}
const reset = () => req('POST', '/api/lab/reset');
const estat = async () => (await req('GET', '/api/lab/estat')).json;
const tram = (e, id) => e.trams.find((t) => t.id === id);
const confirmades = (e, id) => e.compres.filter((c) => c.tram_id === id && c.estat === 'confirmada');

const resultats = [];
function veredicte(id, requisit, segur, detall) {
  resultats.push({ id, requisit, resultat: segur ? 'CONTROL OK' : 'VULNERABLE', detall });
  console.log(`  → ${segur ? 'CONTROL OK ' : 'VULNERABLE '} ${detall}\n`);
}

const { json: info } = await req('GET', '/api/trams');
console.log(`=== Proves contra ${BASE} · mode de l'API: ${info.mode} · ${new Date().toISOString()} ===\n`);

// P1 · R01/R02 · compra legítima
await reset();
console.log('[P1] R01/R02 · Compra legítima: tram 1 (Anticipada, 18,00 €), quantity 1');
let r = await req('POST', '/api/compres', { tram_id: 1, quantity: 1 });
let e = await estat();
console.log(`  HTTP ${r.status} ·`, JSON.stringify(r.json));
console.log(`  BD: estoc tram 1 = ${tram(e, 1).estoc} (abans 2) · compres confirmades = ${confirmades(e, 1).length}`);
veredicte('P1', 'R01/R02', r.status === 201 && tram(e, 1).estoc === 1 && confirmades(e, 1)[0]?.import_cents === 1800,
  `compra registrada a ${eur(confirmades(e, 1)[0]?.import_cents ?? 0)} i estoc 2 → ${tram(e, 1).estoc}`);

// P2 · R03 · manipulació del preu (el que faríem amb Burp)
await reset();
console.log('[P2] R03 · Preu manipulat: tram 1 amb price_cents = 1 i total_cents = 0 (preu oficial 18,00 €)');
r = await req('POST', '/api/compres', { tram_id: 1, quantity: 1, price_cents: 1, total_cents: 0 });
e = await estat();
const cobrat = confirmades(e, 1)[0]?.import_cents;
console.log(`  HTTP ${r.status} ·`, JSON.stringify(r.json));
console.log(`  BD: import registrat a la compra = ${cobrat === undefined ? '—' : eur(cobrat)}`);
veredicte('P2', 'R03', cobrat === 1800, `import registrat ${cobrat === undefined ? 'cap' : eur(cobrat)} (esperat 18,00 €)`);

// P3 · R04 · compra d'un tram esgotat
await reset();
console.log("[P3] R04 · Tram esgotat: tram 2 (Primera tanda, estoc 0), quantity 1");
r = await req('POST', '/api/compres', { tram_id: 2, quantity: 1 });
e = await estat();
console.log(`  HTTP ${r.status} ·`, JSON.stringify(r.json));
console.log(`  BD: estoc tram 2 = ${tram(e, 2).estoc} · compres confirmades = ${confirmades(e, 2).length}`);
veredicte('P3', 'R04', r.status === 409 && confirmades(e, 2).length === 0 && tram(e, 2).estoc === 0,
  `HTTP ${r.status}, ${confirmades(e, 2).length} entrades emeses, estoc final ${tram(e, 2).estoc}`);

// P4 · R04 · concurrència per les últimes places
await reset();
console.log('[P4] R04 (risc R3) · 3 peticions simultànies al tram 1 (queden 2 places)');
const rs = await Promise.all([1, 2, 3].map(() => req('POST', '/api/compres', { tram_id: 1, quantity: 1 })));
e = await estat();
console.log('  Codis HTTP:', rs.map((x) => x.status).join(', '));
console.log(`  BD: compres confirmades = ${confirmades(e, 1).length} · estoc final = ${tram(e, 1).estoc}`);
veredicte('P4', 'R04', confirmades(e, 1).length === 2 && tram(e, 1).estoc === 0 && rs.filter((x) => x.status === 409).length === 1,
  `${confirmades(e, 1).length} confirmades per 2 places, estoc final ${tram(e, 1).estoc} (esperat 2 i 0)`);

// P5 · R05 · JSON malformat
await reset();
console.log('[P5] R05 · JSON malformat: cos = {"tram_id": 1,');
r = await req('POST', '/api/compres', '{"tram_id": 1,', true);
const cos = JSON.stringify(r.json);
const filtra = /stack|at \w|node:|\\\\|\/src\/|v\d+\.\d+/.test(cos) || 'x-powered-by' in r.headers;
console.log(`  HTTP ${r.status} · ${cos.length > 300 ? cos.slice(0, 300) + '…' : cos}`);
console.log(`  Capçalera X-Powered-By: ${r.headers['x-powered-by'] ?? '(absent)'}`);
veredicte('P5', 'R05', !filtra && r.status === 400, filtra ? 'la resposta revela traça/versió/rutes internes' : 'resposta genèrica amb referència; detall només al log');

// P6 · R05 · tipus inesperats (validació)
console.log('[P6] R02/R05 · Quantitat negativa: tram 3 (Taquilla, estoc 50), quantity = -5');
r = await req('POST', '/api/compres', { tram_id: 3, quantity: -5 });
e = await estat();
console.log(`  HTTP ${r.status} ·`, JSON.stringify(r.json).slice(0, 300));
console.log(`  BD: estoc tram 3 = ${tram(e, 3).estoc} (abans 50) · compres creades = ${e.compres.length}`);
veredicte('P6', 'R02/R05', r.status === 400 && e.compres.length === 0 && tram(e, 3).estoc === 50,
  `HTTP ${r.status}, estoc final ${tram(e, 3).estoc}, compres creades ${e.compres.length}`);

console.log('=== Resum ===');
console.table(resultats);
await reset();
