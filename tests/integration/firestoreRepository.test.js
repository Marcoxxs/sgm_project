import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocs, onSnapshot, Timestamp, writeBatch } from "firebase/firestore";
import { createComputers } from "../../src/domain/sessions/labs";
import { createFirestoreAnalyticsRepository } from "../../src/services/repositories/firestoreAnalyticsRepository";
import { createFirestoreLabRepository } from "../../src/services/repositories/firestoreLabRepository";

const [emulatorHost, emulatorPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");

let environment;
const cleanups = [];

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: process.env.GCLOUD_PROJECT ?? "demo-sgmlab",
    firestore: {
      rules: readFileSync("firestore.rules", "utf8"),
      host: emulatorHost,
      port: Number(emulatorPort),
    },
  });
});

afterAll(async () => {
  await environment.cleanup();
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "monitors/monitor-a"), { name: "Monitor A", active: true });
    batch.set(doc(db, "monitors/monitor-b"), { name: "Monitor B", active: true });
    batch.set(doc(db, "monitors/monitor-inativo"), { name: "Monitor Inativo", active: false });
    for (const computer of createComputers()) {
      batch.set(doc(db, "computers", computer.id), {
        labId: computer.labId,
        pcNumber: computer.number,
        status: "available",
        activeSessionId: null,
        lastMaintenanceEventId: null,
      });
    }
    await batch.commit();
  });
});

afterEach(async () => {
  cleanups.splice(0).forEach((unsubscribe) => unsubscribe());
});

function waitFor(predicate, message = "condição não atingida", timeout = 8000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const check = () => {
      let value;
      try {
        value = predicate();
      } catch {
        value = false;
      }
      if (value) {
        resolve(value);
        return;
      }
      if (Date.now() - startedAt > timeout) {
        reject(new Error(message));
        return;
      }
      setTimeout(check, 25);
    };
    check();
  });
}

async function openRepository(uid = "monitor-a") {
  const repository = createFirestoreLabRepository({
    firestore: environment.authenticatedContext(uid).firestore(),
    auth: { currentUser: { uid } },
  });
  cleanups.push(repository.subscribe(() => {}));
  await waitFor(() => repository.getSnapshot().status === "ready", "repositório não sincronizou");
  return repository;
}

async function waitVisitorCounter(repository) {
  await waitFor(() => repository.isVisitorCounterReady(), "contador VIS não carregou");
}

function studentDraft(overrides = {}) {
  return {
    type: "student",
    name: "Ana Beatriz",
    registration: "000123",
    course: "ciencias-da-computacao",
    academicPeriod: "3",
    courseShift: "manha",
    ...overrides,
  };
}

it("o próprio monitor recebe desativação e remoção do cadastro em tempo real", async () => {
  const db = environment.authenticatedContext("monitor-a").firestore();
  const observed = [];
  const errors = [];
  cleanups.push(onSnapshot(doc(db, "monitors/monitor-a"), { includeMetadataChanges: true }, (snapshot) => {
    if (!snapshot.metadata.fromCache) observed.push(snapshot.data()?.active ?? null);
  }, (error) => errors.push(error)));
  await waitFor(() => observed.includes(true), "autorização inicial não chegou");
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    const ref = doc(adminDb, "monitors/monitor-a");
    await writeBatch(adminDb).update(ref, { active: false }).commit();
    await waitFor(() => observed.includes(false), "desativação não chegou");
    await writeBatch(adminDb).delete(ref).commit();
    await waitFor(() => observed.includes(null), "remoção não chegou");
  });
  expect(errors).toEqual([]);
});

describe("cadastros persistidos", () => {
  it("cadastra aluno preservando zeros à esquerda e recarrega de outra instância", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());

    expect(person).toMatchObject({ registration: "000123", course: "ciencias-da-computacao", academicPeriod: 3 });
    await waitFor(() => repository.getPersonById(person.id), "pessoa não apareceu na sincronização");

    const reloaded = await openRepository("monitor-b");
    await waitFor(() => reloaded.getPersonById(person.id), "pessoa não persistiu");
    expect(reloaded.getPersonById(person.id).registration).toBe("000123");
  });

  it("aceita os limites de nome, nome normalizado e matrícula no Firestore", async () => {
    const repository = await openRepository();
    const registration = "0".repeat(19) + "1";
    const person = await repository.createPerson(studentDraft({ name: "Á".repeat(120), registration }));
    await expect(repository.findPersonByIdentifier(registration)).resolves.toMatchObject({ id: person.id });
    await expect(repository.findPersonByIdentifier("999")).resolves.toBeNull();
    await expect(repository.createPerson(studentDraft({ name: "각".repeat(80) })))
      .resolves.toMatchObject({ name: "각".repeat(80) });
  });

  it("rejeita matrícula duplicada e cadastros simultâneos com a mesma matrícula", async () => {
    const repository = await openRepository();
    await repository.createPerson(studentDraft());
    await expect(repository.createPerson(studentDraft({ name: "Outra Pessoa" })))
      .rejects.toMatchObject({ fields: { registration: "Esta matrícula já está cadastrada." } });

    const second = await openRepository("monitor-b");
    const results = await Promise.allSettled([
      repository.createPerson(studentDraft({ registration: "000777", name: "Corrida A" })),
      second.createPerson(studentDraft({ registration: "000777", name: "Corrida B" })),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.filter(({ status }) => status === "rejected")).toHaveLength(1);
  });

  it("gera códigos VIS sequenciais e únicos sob cadastros simultâneos", async () => {
    const first = await openRepository();
    const second = await openRepository("monitor-b");
    await waitVisitorCounter(first);
    await waitVisitorCounter(second);

    const results = await Promise.allSettled([
      first.createPerson({ type: "visitor", name: "Visitante Um" }),
      second.createPerson({ type: "visitor", name: "Visitante Dois" }),
    ]);
    const failures = results.filter(({ status }) => status === "rejected");
    expect(failures).toHaveLength(0);
    expect(results.map(({ value }) => value.visitorCode).sort()).toEqual(["VIS-0001", "VIS-0002"]);
  });

  it("edita a matrícula movendo a chave de unicidade e preserva o histórico", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());
    cleanups.push(repository.watchPersonHistory(person.id));

    await repository.startSession("delta_01", person.id);
    await repository.endSession("delta_01");
    const updated = await repository.updatePerson(person.id, { registration: "000456", name: "Ana Souza" });
    expect(updated.id).toBe(person.id);
    expect(updated.registration).toBe("000456");
    await waitFor(() => repository.getPersonById(person.id)?.registration === "000456");

    const history = repository.getPersonHistory(person.id);
    expect(history).toHaveLength(1);
    expect(history[0].personIdentifier).toBe("000123");
    expect(history[0].status).toBe("closed");

    await expect(repository.createPerson(studentDraft({ registration: "000123" })))
      .resolves.toMatchObject({ registration: "000123" });
  });
});

describe("sessões e manutenção", () => {
  it("inicia e encerra sessão atomicamente, liberando o computador", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());

    await repository.startSession("delta_01", person.id);
    await waitFor(() => repository.getSnapshot().computers.find(({ id }) => id === "delta_01")?.status === "occupied");
    expect(repository.getSnapshot().sessions).toHaveLength(1);

    await repository.endSession("delta_01");
    await waitFor(() => repository.getSnapshot().computers.find(({ id }) => id === "delta_01")?.status === "available");
    await waitFor(() => repository.getSnapshot().sessions.length === 0, "sessão encerrada ainda listada como ativa");
    await expect(repository.endSession("delta_01")).rejects.toThrow(/Nenhuma sessão/);
  });

  it("impede dois monitores de ocuparem o mesmo computador", async () => {
    const first = await openRepository();
    const second = await openRepository("monitor-b");
    const alice = await first.createPerson(studentDraft({ registration: "000111", name: "Alice" }));
    const bob = await second.createPerson(studentDraft({ registration: "000222", name: "Bob" }));
    await waitFor(() => first.getPersonById(alice.id) && second.getPersonById(bob.id));

    const results = await Promise.allSettled([
      first.startSession("delta_01", alice.id),
      second.startSession("delta_01", bob.id),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.filter(({ status }) => status === "rejected")).toHaveLength(1);
  });

  it("impede a mesma pessoa de ter duas sessões, inclusive em laboratórios diferentes", async () => {
    const first = await openRepository();
    const second = await openRepository("monitor-b");
    const person = await first.createPerson(studentDraft());
    await waitFor(() => second.getPersonById(person.id));

    const results = await Promise.allSettled([
      first.startSession("delta_01", person.id),
      second.startSession("carnauba_01", person.id),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.filter(({ status }) => status === "rejected")).toHaveLength(1);
  });

  it("bloqueia manutenção durante sessão ativa e registra entrada e saída", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());
    await repository.startSession("delta_02", person.id);
    await waitFor(() => repository.getSnapshot().computers.find(({ id }) => id === "delta_02")?.status === "occupied");

    await expect(repository.enterMaintenance("delta_02")).rejects.toThrow(/Encerre a sessão/);
    await repository.endSession("delta_02");
    await waitFor(() => repository.getSnapshot().computers.find(({ id }) => id === "delta_02")?.status === "available");

    await repository.enterMaintenance("delta_02");
    await waitFor(() => repository.getSnapshot().computers.find(({ id }) => id === "delta_02")?.status === "maintenance");
    await expect(repository.enterMaintenance("delta_02")).rejects.toThrow(/já está em manutenção/);
    await repository.exitMaintenance("delta_02");
    await waitFor(() => repository.getSnapshot().computers.find(({ id }) => id === "delta_02")?.status === "available");

    await environment.withSecurityRulesDisabled(async (context) => {
      const events = await getDocs(collection(context.firestore(), "maintenanceEvents"));
      expect(events.docs.map((event) => event.data().action).sort()).toEqual(["entered", "exited"]);
      const exitEvent = events.docs.find((event) => event.data().action === "exited");
      const computer = await getDocs(collection(context.firestore(), "computers"));
      const delta02 = computer.docs.find((entry) => entry.id === "delta_02").data();
      expect(delta02.lastMaintenanceEventId).toBe(exitEvent.id);
      expect(delta02.status).toBe("available");
    });
  });

  it("sincroniza dois clientes e deriva a duração dos timestamps do servidor", async () => {
    const first = await openRepository();
    const second = await openRepository("monitor-b");
    const person = await first.createPerson(studentDraft());
    cleanups.push(first.watchPersonHistory(person.id));
    await waitFor(() => second.getPersonById(person.id));

    await first.startSession("carnauba_03", person.id);
    await waitFor(() => second.getSnapshot().computers.find(({ id }) => id === "carnauba_03")?.status === "occupied", "segundo cliente não sincronizou");
    await first.endSession("carnauba_03");

    await waitFor(
      () => first.getPersonHistory(person.id)[0]?.status === "closed",
      "histórico não refletiu o encerramento",
    );
    const session = first.getPersonHistory(person.id)[0];
    expect(session.status).toBe("closed");
    expect(Number.isFinite(session.startedAt)).toBe(true);
    expect(Number.isFinite(session.endedAt)).toBe(true);
    expect(session.endedAt).toBeGreaterThanOrEqual(session.startedAt);
    expect(session.durationSeconds).toBeUndefined();

    await waitFor(
      () => first.getPersonUsage(person.id).accessCount === 1,
      "totais não carregaram",
    );
    const usage = first.getPersonUsage(person.id);
    expect(usage.totalSeconds).toBe(Math.floor((session.endedAt - session.startedAt) / 1000));
  });

  it("publica novos snapshots ao abrir o histórico e os totais de uma sessão já encerrada", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());
    await repository.startSession("delta_01", person.id);
    await repository.endSession("delta_01");
    await waitFor(() => repository.getPersonById(person.id)?.lastSessionId
      && repository.getSnapshot().sessions.length === 0);

    // Mesmo contrato de useSyncExternalStore: a notificação só provoca leitura
    // dos detalhes quando getSnapshot devolve uma referência diferente.
    let snapshot = repository.getSnapshot();
    let visibleUsage = repository.getPersonUsage(person.id);
    cleanups.push(repository.subscribe(() => {
      const next = repository.getSnapshot();
      if (Object.is(next, snapshot)) return;
      snapshot = next;
      visibleUsage = repository.getPersonUsage(person.id);
    }));
    cleanups.push(repository.watchPersonHistory(person.id));

    expect(visibleUsage).toMatchObject({ historyReady: false, totalsStatus: "loading" });
    await waitFor(() => visibleUsage.history[0]?.status === "closed"
      && visibleUsage.totalsStatus === "ready", "os detalhes não atualizaram após as consultas");
    expect(visibleUsage).toMatchObject({ historyReady: true, accessCount: 1 });
    const [session] = visibleUsage.history;
    expect(session.personId).toBe(person.id);
    expect(visibleUsage.totalSeconds).toBe(Math.floor((session.endedAt - session.startedAt) / 1000));
    expect(repository.getSnapshot()).toBe(snapshot);
  });

  it("encerra em um único commit, sem duplicar duração em tentativas repetidas", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());
    cleanups.push(repository.watchPersonHistory(person.id));

    await repository.startSession("delta_04", person.id);
    await repository.endSession("delta_04");

    // Nenhuma segunda escrita consolida duração ou total: os timestamps do
    // servidor são a fonte definitiva e a duração é derivada na leitura.
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const sessions = await getDocs(collection(db, "sessions"));
      expect(sessions.docs).toHaveLength(1);
      expect(sessions.docs[0].data().durationSeconds).toBeUndefined();
      expect(sessions.docs[0].data().endedAt).toBeTruthy();
      const stored = await getDocs(collection(db, "people"));
      const record = stored.docs.find((entry) => entry.id === person.id).data();
      expect(record.totalSeconds).toBeUndefined();
      expect(record.accessCount).toBeUndefined();
      expect(record.lastSessionId).toBe(sessions.docs[0].id);
    });

    await expect(repository.endSession("delta_04")).rejects.toThrow(/Nenhuma sessão/);
    await waitFor(() => repository.getPersonUsage(person.id).accessCount === 1);
    const usage = repository.getPersonUsage(person.id);
    expect(usage.history[0].status).toBe("closed");
    expect(usage.totalSeconds).toBeGreaterThanOrEqual(0);
  });

  it("encerra sessões concorrentes de computadores diferentes sem perder agregados", async () => {
    const first = await openRepository();
    const second = await openRepository("monitor-b");
    const alice = await first.createPerson(studentDraft({ registration: "000311", name: "Alice Lima" }));
    const bob = await second.createPerson(studentDraft({ registration: "000322", name: "Bob Souza" }));
    await waitFor(() => first.getPersonById(bob.id) && second.getPersonById(alice.id));
    cleanups.push(first.watchPersonHistory(alice.id));
    cleanups.push(second.watchPersonHistory(bob.id));

    await first.startSession("carnauba_05", alice.id);
    await second.startSession("carnauba_06", bob.id);
    const results = await Promise.allSettled([
      first.endSession("carnauba_05"),
      second.endSession("carnauba_06"),
    ]);
    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);

    await waitFor(() => first.getPersonUsage(alice.id).accessCount === 1);
    await waitFor(() => second.getPersonUsage(bob.id).accessCount === 1);
    expect(first.getPersonUsage(alice.id).history[0].status).toBe("closed");
    expect(second.getPersonUsage(bob.id).history[0].status).toBe("closed");
  });

  it("consulta todo o histórico individual com mais de 100 sessões", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft({ registration: "000777", name: "Histórico Longo" }));
    const total = 120;

    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const base = Date.now() - total * 120_000;
      for (let index = 0; index < total; index += 1) {
        const startedAt = Timestamp.fromMillis(base + index * 120_000);
        const endedAt = Timestamp.fromMillis(base + index * 120_000 + 60_000);
        await writeBatch(db).set(doc(db, "sessions", `historico-${String(index).padStart(3, "0")}`), {
          personId: person.id,
          personName: person.name,
          personIdentifier: person.registration,
          personAcademicSnapshot: {
            type: "student",
            course: "ciencias-da-computacao",
            academicPeriod: 3,
            courseShift: "manha",
          },
          labId: "delta",
          computerId: "delta_05",
          pcNumber: 5,
          status: "closed",
          startedAt,
          endedAt,
          durationSeconds: 9999, // Campo legado ignorado no cálculo.
          startedBy: "monitor-a",
          endedBy: "monitor-a",
          createdAt: startedAt,
          updatedAt: endedAt,
        }).commit();
      }
    });

    cleanups.push(repository.watchPersonHistory(person.id));
    await waitFor(() => repository.getPersonHistory(person.id).length === 25, "primeira página não carregou");
    expect(repository.hasMorePersonHistory(person.id)).toBe(true);

    let guard = 0;
    while (repository.hasMorePersonHistory(person.id) && guard < 20) {
      await repository.loadMorePersonHistory(person.id);
      guard += 1;
    }

    const history = repository.getPersonHistory(person.id);
    expect(guard).toBeGreaterThan(0);
    expect(history).toHaveLength(total);
    expect(new Set(history.map(({ id }) => id)).size).toBe(total);
    for (let index = 1; index < history.length; index += 1) {
      expect(history[index - 1].startedAt).toBeGreaterThanOrEqual(history[index].startedAt);
    }

    // Totais sobre o histórico completo, não apenas sobre a página carregada.
    await waitFor(() => repository.getPersonUsage(person.id).accessCount === total);
    const usage = repository.getPersonUsage(person.id);
    expect(usage.totalSeconds).toBe(total * 60);
  });

  it("calcula o tempo com 15.000 sessões e o omite se existir mais uma", async () => {
    const repository = await openRepository();
    const person = await repository.createPerson(studentDraft());
    const limit = 15_000;
    const base = Date.now() - (limit + 1) * 120_000;
    const session = (index) => ({
      personId: person.id,
      status: "closed",
      startedAt: Timestamp.fromMillis(base + index * 120_000),
      endedAt: Timestamp.fromMillis(base + index * 120_000 + 60_000),
    });

    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (let first = 0; first < limit; first += 500) {
        const batch = writeBatch(db);
        for (let index = first; index < first + 500; index += 1) {
          batch.set(doc(db, "sessions", `limite-${index}`), session(index));
        }
        await batch.commit();
      }
    });

    cleanups.push(repository.watchPersonHistory(person.id));
    await waitFor(() => repository.getPersonUsage(person.id).totalsStatus === "ready", "total no limite", 60_000);
    expect(repository.getPersonUsage(person.id)).toMatchObject({
      accessCount: limit, totalSeconds: limit * 60,
    });

    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await writeBatch(db).set(doc(db, "sessions", "limite-extra"), session(limit)).commit();
    });

    await waitFor(
      () => repository.getPersonUsage(person.id).totalsStatus === "limit-exceeded",
      "limite de duração não detectado",
      60_000,
    );
    expect(repository.getPersonUsage(person.id)).toMatchObject({
      accessCount: limit + 1, totalSeconds: null,
    });
    const history = repository.getPersonHistory(person.id);
    expect(history[0].id).toBe("limite-extra");
    expect(repository.hasMorePersonHistory(person.id)).toBe(true);
    await repository.loadMorePersonHistory(person.id);
    expect(repository.getPersonHistory(person.id).length).toBeGreaterThan(history.length);
  }, 150_000);
});

describe("falhas de conexão e autorização", () => {
  it("mantém estado de erro sem simular sucesso para usuário sem autenticação", async () => {
    const repository = createFirestoreLabRepository({
      firestore: environment.unauthenticatedContext().firestore(),
      auth: { currentUser: null },
    });
    cleanups.push(repository.subscribe(() => {}));
    await waitFor(() => repository.getSnapshot().status === "error", "esperava estado de erro");
    await expect(repository.createPerson({ type: "visitor", name: "Sem Acesso" })).rejects.toThrow();
  });

  it("bloqueia operações de monitor inativo", async () => {
    const inactive = createFirestoreLabRepository({
      firestore: environment.authenticatedContext("monitor-inativo").firestore(),
      auth: { currentUser: { uid: "monitor-inativo" } },
    });
    cleanups.push(inactive.subscribe(() => {}));
    await waitFor(() => inactive.getSnapshot().status === "error", "monitor inativo deveria falhar");
    await expect(inactive.startSession("delta_01", "pessoa")).rejects.toThrow();
  });
});

describe("consultas de utilização em Firestore", () => {
  const filters = { period: { kind: "custom", startDate: "2026-12-01", endDate: "2026-12-01" } };
  const hour = 3_600_000;
  const timestamp = (value) => Timestamp.fromMillis(Date.parse(`${value}-03:00`));

  function analyticsRepository(uid, options) {
    const context = uid ? environment.authenticatedContext(uid) : environment.unauthenticatedContext();
    return createFirestoreAnalyticsRepository({ firestore: context.firestore(), ...options });
  }

  async function setupSessions() {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const batch = writeBatch(db);
      const put = (id, start, end, fields) => batch.set(doc(db, "sessions", id), {
        personId: "p1", labId: "delta", pcNumber: 1, status: end ? "closed" : "active",
        personAcademicSnapshot: { type: "student", course: "curso-no-acesso" },
        startedAt: timestamp(start), endedAt: end ? timestamp(end) : null,
        ...fields,
      });
      put("before-overlap", "2026-11-30T23:00", "2026-12-01T01:00");
      put("ends-at-start", "2026-11-30T23:00", "2026-12-01T00:00");
      put("before-active", "2026-11-28T10:00", null);
      put("exact-start", "2026-12-01T00:00", "2026-12-01T01:00");
      put("same-start", "2026-12-01T00:00", null, { personId: "p2" });
      put("at-end", "2026-12-02T00:00", "2026-12-02T01:00");
      await batch.commit();
    });
  }

  it("diferencia carregamento, vazio e filtros inválidos", async () => {
    const repository = analyticsRepository("monitor-a");
    const states = [];
    const result = await repository.load(filters, { onStateChange: (state) => states.push(state.status) });
    expect(states).toEqual(["loading", "empty"]);
    expect(result).toMatchObject({
      status: "empty", analytics: { accessCount: 0, totalMilliseconds: 0, averageMilliseconds: 0 },
    });
    await expect(repository.load({ ...filters, usageShift: "madrugada" }))
      .resolves.toMatchObject({ status: "error", code: "invalid-filters" });
  });

  it("pagina empates de timestamp e inclui somente sobreposições positivas antes do período", async () => {
    await setupSessions();
    const repository = analyticsRepository("monitor-a", { pageSize: 1, maxSessions: 3 });
    const result = await repository.load({ ...filters, course: "curso-no-acesso", labId: "delta" });
    expect(result).toMatchObject({
      status: "ready",
      analytics: {
        accessCount: 2, distinctPersonCount: 2, durationSessionCount: 2,
        totalMilliseconds: 2 * hour, averageMilliseconds: hour,
        usageByPersonType: [
          { type: "student", accessCount: 2, distinctPersonCount: 2, totalMilliseconds: 2 * hour },
          { type: "visitor", accessCount: 0, distinctPersonCount: 0, totalMilliseconds: 0 },
          { type: "unknown", accessCount: 0, distinctPersonCount: 0, totalMilliseconds: 0 },
        ],
      },
    });
    await expect(repository.load({ ...filters, course: "outro-curso" }))
      .resolves.toMatchObject({ status: "empty", analytics: { accessCount: 0, totalMilliseconds: 0 } });
  });

  it("preserva frações do Timestamp e divide a duração na meia-noite de Fortaleza", async () => {
    const midnightSeconds = Date.parse("2026-11-29T03:00:00Z") / 1000;
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const batch = writeBatch(db);
      batch.set(doc(db, "sessions/midnight"), {
        personId: "p1", labId: "delta", pcNumber: 8, status: "closed",
        startedAt: new Timestamp(midnightSeconds - 1, 750_250_000),
        endedAt: new Timestamp(midnightSeconds, 250_750_000),
      });
      await batch.commit();
    });

    const repository = analyticsRepository("monitor-a");
    const november = { period: { kind: "month", date: "2026-11-29" } };
    const { status, analytics } = await repository.load(november);
    expect(status).toBe("ready");
    expect(analytics.accessByWeekday[5]).toEqual({ day: "sab", accessCount: 1 });
    expect(analytics.totalMilliseconds).toBe(500.5);
    expect(analytics.usageByHour[23].totalMilliseconds).toBe(249.75);
    expect(analytics.usageByHour[0].totalMilliseconds).toBe(250.75);

    await expect(repository.load({
      period: { kind: "custom", startDate: "2026-11-29", endDate: "2026-11-29" },
    })).resolves.toMatchObject({
      status: "ready", analytics: { accessCount: 0, durationSessionCount: 1, totalMilliseconds: 250.75 },
    });
  });

  it("expõe o limite excedido sem devolver estatísticas parciais", async () => {
    await setupSessions();
    const repository = analyticsRepository("monitor-a", { pageSize: 1, maxSessions: 2 });
    await expect(repository.load(filters)).resolves.toEqual({ status: "incomplete", maxSessions: 2 });
  });

  it.each([null, "monitor-inativo", "usuario-sem-monitor"])("recusa consulta de %s", async (uid) => {
    await expect(analyticsRepository(uid).load(filters))
      .resolves.toEqual({ status: "error", code: "permission-denied" });
  });
});
