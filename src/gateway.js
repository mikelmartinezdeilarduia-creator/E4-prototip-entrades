// Passarel·la de pagament SIMULADA. No hi ha cap cobrament real ni dades de targeta.
// El retard imita la latència d'un proveïdor extern: és precisament la finestra
// on dues compres concurrents es poden encavalcar (risc R3).
import { randomUUID } from 'node:crypto';

export async function cobrarSimulat(importCents, { latencyMs = 60 } = {}) {
  await new Promise((r) => setTimeout(r, latencyMs));
  if (!Number.isInteger(importCents) || importCents < 0) {
    return { aprovat: false, motiu: 'import_invalid' };
  }
  return { aprovat: true, transaccio: 'SIM-' + randomUUID().slice(0, 8), import_cents: importCents };
}
