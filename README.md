# E4 · Prototip: fallades de lògica de negoci en una API de venda d'entrades

Projecte intermodular ASIX · Ciberseguretat — Mikel Martínez i Miguel Vázquez.

Laboratori local amb **interfície web mínima + API REST (Node.js) + base de dades SQLite**. Dades fictícies i pagament simulat. Sense dependències externes (només Node.js ≥ 24, que porta `node:sqlite`).

## Estructura

| Ruta | Què hi ha |
|---|---|
| `src/app.js` | API REST i els tres modes (`vulnerable`, `race`, `secure`). Controls R03, R04, R05. |
| `src/db.js` | Esquema (`esdeveniments`, `trams`, `compres`) i dades inicials fixes. |
| `src/gateway.js` | Passarel·la de pagament simulada (latència 60 ms). |
| `src/logger.js` | Log tècnic local JSON (`logs/api-<mode>.log`). |
| `src/server.js` | Arrencada amb variables d'entorn. |
| `public/index.html` | Interfície de compra. |
| `tests/seguretat.test.js` | 10 proves de regressió automàtiques (`npm test`). |
| `proves/executa-proves.js` | Bateria P1–P6 contra un servidor en marxa (abans/després). |
| `evidencies/` | EV01–EV06. |

## Modes

| Mode | Preu (R03) | Estoc esgotat (R04) | Concurrència (R3) | Errors (R05) |
|---|---|---|---|---|
| `vulnerable` | accepta `price_cents`/`total_cents` del client | no es comprova | no atòmic | traça + versió |
| `race` | tarifa de la BD | es comprova | **no atòmic** (llegeix → cobra → escriu) | genèrics |
| `secure` | tarifa de la BD × quantitat | 409 | `UPDATE … WHERE estoc >= ?` + `INSERT` en una transacció | genèrics + log |

## Execució

```powershell
$env:MODE='secure'; $env:LAB='1'; $env:PORT='3000'; node src/server.js
```
Obrir http://127.0.0.1:3000. En una altra consola:
```powershell
node proves/executa-proves.js http://127.0.0.1:3000
```
```powershell
npm test
```
Per escoltar des de la VM Kali (Burp), afegir `$env:HOST='0.0.0.0'` i obrir només el port al tallafoc del laboratori. `LAB=1` activa `/api/lab/estat` i `/api/lab/reset`: **només per al laboratori**.

## Prova manual amb Burp Suite (R03)
1. Navegador configurat amb el proxy de Burp (127.0.0.1:8080), *Intercept on*.
2. Comprar 1 entrada «Anticipada». Burp captura `POST /api/compres` amb `{"tram_id":1,"quantity":1,"price_cents":1800,"total_cents":1800}`.
3. Canviar `price_cents` a `1` i `total_cents` a `0` → *Forward*.
4. `vulnerable`: la resposta i la BD mostren `import_cents: 0`. `secure`: `import_cents: 1800` i el log registra `preu_client_ignorat`.
5. Comprovar la BD: `GET /api/lab/estat`.

Alternativa sense Burp:
```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:3000/api/compres -ContentType 'application/json' -Body '{"tram_id":1,"quantity":1,"price_cents":1,"total_cents":0}'
```
