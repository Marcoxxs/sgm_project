import { createComputers } from "../../domain/sessions/labs.js";

// Inicialização administrativa e idempotente dos 39 computadores.
// Nunca é executada automaticamente pelo app: apenas pelo script
// `npm run seed:labs`, com credenciais administrativas.
export const canonicalComputerIds = Object.freeze(createComputers().map(({ id }) => id));

export function computerSeedData(computer, timestamp) {
  return {
    labId: computer.labId,
    pcNumber: computer.number,
    status: "available",
    activeSessionId: null,
    // Identificador auxiliar do último evento de manutenção, exigido pelas regras
    // para vincular atomicamente evento e transição do computador.
    lastMaintenanceEventId: null,
    updatedAt: timestamp,
  };
}

// `listExistingIds` e `createComputer` são adaptadores: o script usa o Admin SDK
// e os testes usam o mesmo adaptador contra o emulador. Computadores existentes
// nunca são sobrescritos, por isso uma reinicialização não altera estados,
// não encerra sessões e não retira computadores da manutenção.
export async function seedLabComputers({ listExistingIds, createComputer, buildData }) {
  const existing = new Set(await listExistingIds());
  const created = [];
  for (const computer of createComputers()) {
    if (existing.has(computer.id)) continue;
    await createComputer(computer.id, buildData ? buildData(computer) : computerSeedData(computer));
    created.push(computer.id);
  }
  return Object.freeze({
    created: Object.freeze(created),
    skipped: canonicalComputerIds.length - created.length,
    total: canonicalComputerIds.length,
  });
}
