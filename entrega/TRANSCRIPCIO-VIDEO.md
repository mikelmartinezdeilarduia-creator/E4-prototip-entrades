# Subtítols del vídeo E4-demo.mp4 (3:13, sense àudio)

**0:04** Prototip del projecte E4: API de venda d'entrades amb web mínima, Node.js i SQLite.

**0:10** Dades fictícies i pagament simulat. Tot s'executa en un laboratori local.

**0:15** Demostrem dos requisits: R03, el servidor ignora el preu que envia el navegador…

**0:22** …i R04, no es venen més entrades de les disponibles, ni amb peticions simultànies.

**0:29** Web en mode secure. El tram «Primera tanda» està esgotat i el seu botó, desactivat.

**0:35** Comprem una entrada «Anticipada».

**0:38** L'API cobra l'import oficial, 18,00 €, emet l'entrada i l'estoc baixa de 2 a 1.

**0:45** L'objecte MODES d'app.js defineix tres variants de la mateixa API: vulnerable, race i secure.

**0:53** Així repetim exactament les mateixes proves abans i després de la correcció.

**0:59** En mode secure, import = tarifa oficial de la BD × quantitat.

**1:04** Si el client envia un altre preu, s'ignora i queda registrat al log.

**1:10** La reserva d'estoc és un UPDATE condicional (estoc >= quantitat) dins d'una transacció, abans de cobrar.

**1:19** Si no s'actualitza cap fila, l'API respon 409.

**1:23** La variant no atòmica llegeix l'estoc, espera la passarel·la i escriu el valor antic:

**1:30** aquí hi ha la condició de carrera.

**1:32** Prova real de R03: enviem a l'API vulnerable (port 3001) una compra manipulada…

**1:41** …amb price_cents = 1 i total_cents = 0, com si la interceptéssim amb un proxy.

**1:48** La compra es confirma per 0,00 € i la base de dades ho registra així.

**1:54** La mateixa petició, ara contra l'API segura (port 3003).

**2:00** Es registren 18,00 €, el preu oficial, i el log desa l'esdeveniment preu_client_ignorat.

**2:07** Per a R04, reiniciem les dades i llancem la bateria de proves contra la versió vulnerable.

**2:15** El tram esgotat es ven (estoc −1) i 3 peticions simultànies per a 2 places confirmen 3 compres.

**2:22** Un JSON mal format retorna la traça interna i la versió de Node.

**2:26** La mateixa bateria, ara contra la versió segura.

**2:30** Tram esgotat → 409 sense entrada. Concurrència → 2 confirmades i 1 rebutjada, estoc final 0.

**2:40** Els errors ja no mostren informació interna: 6 de 6 controls correctes.

**2:46** Finalment, les deu proves de regressió automàtiques.

**2:51** 10/10 proves superades: el comportament coincideix amb el disseny E2.

**3:00** Pendent: PostgreSQL, HTTPS i segmentació en VLAN.
