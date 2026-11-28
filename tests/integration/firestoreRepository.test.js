import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocs, writeBatch } from "firebase/firestore";
import { createComputers } from "../../src/domain/sessions/labs";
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
    expect(repository.getSnapshot().sessions).toHaveLength(0);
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
      expect(events.docs.map((event) => event.data().action)).toEqual(["entered", "exited"]);
    });
  });

  it("sincroniza dois clientes e calcula a duração pelos timestamps do servidor", async () => {
    const first = await openRepository();
    const second = await openRepository("monitor-b");
    const person = await first.createPerson(studentDraft());
    cleanups.push(first.watchPersonHistory(person.id));
    await waitFor(() => second.getPersonById(person.id));

    await first.startSession("carnauba_03", person.id);
    await waitFor(() => second.getSnapshot().computers.find(({ id }) => id === "carnauba_03")?.status === "occupied", "segundo cliente não sincronizou");
    await first.endSession("carnauba_03");

    await waitFor(() => first.getPersonHistory(person.id).length === 1, "histórico não carregou");
    const session = first.getPersonHistory(person.id)[0];
    expect(session.status).toBe("closed");
    expect(Number.isFinite(session.startedAt)).toBe(true);
    expect(Number.isFinite(session.endedAt)).toBe(true);
    expect(session.endedAt).toBeGreaterThanOrEqual(session.startedAt);
    if (Number.isFinite(session.durationSeconds)) {
      expect(session.durationSeconds).toBe(Math.floor((session.endedAt - session.startedAt) / 1000));
    }
    expect(first.getPersonById(person.id).accessCount).toBe(1);
  });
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
