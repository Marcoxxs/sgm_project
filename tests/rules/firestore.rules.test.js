import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp,
  updateDoc, writeBatch,
} from "firebase/firestore";

const [emulatorHost, emulatorPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");

let environment;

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

// Sem agregados persistidos: accessCount/totalSeconds não existem mais e são
// rejeitados por keys().hasOnly nas regras de people.
const visitorPerson = (overrides = {}) => ({
  type: "visitor",
  name: "Pessoa de Teste",
  nameNormalized: "pessoa de teste",
  registration: null,
  visitorCode: "VIS-0001",
  course: null,
  academicPeriod: null,
  courseShift: null,
  active: true,
  lastAccessAt: null,
  lastLabId: null,
  lastPcNumber: null,
  lastSessionId: null,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  createdBy: "active-monitor",
  updatedBy: "active-monitor",
  ...overrides,
});

const studentPerson = (overrides = {}) => ({
  ...visitorPerson(),
  type: "student",
  name: "Aluno de Teste",
  nameNormalized: "aluno de teste",
  registration: "000123",
  visitorCode: null,
  course: "ciencias-da-computacao",
  academicPeriod: 3,
  courseShift: "manha",
  ...overrides,
});

const visitorSnapshot = () => ({ type: "visitor", course: null, academicPeriod: null, courseShift: null });
const studentSnapshot = (overrides = {}) => ({
  type: "student", course: "ciencias-da-computacao", academicPeriod: 3, courseShift: "manha", ...overrides,
});

const sessionPayload = (overrides = {}) => ({
  personId: "person-1",
  personName: "Pessoa de Teste",
  personIdentifier: "VIS-0001",
  personAcademicSnapshot: visitorSnapshot(),
  labId: "delta",
  computerId: "delta_01",
  pcNumber: 1,
  status: "active",
  startedAt: serverTimestamp(),
  endedAt: null,
  startedBy: "active-monitor",
  endedBy: null,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const maintenanceEventData = (overrides = {}) => ({
  computerId: "carnauba_01",
  labId: "carnauba",
  pcNumber: 1,
  action: "entered",
  timestamp: serverTimestamp(),
  actorUid: "active-monitor",
  ...overrides,
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const oneMinuteAgo = Timestamp.fromMillis(Date.now() - 60_000);
    const twoMinutesAgo = Timestamp.fromMillis(Date.now() - 120_000);

    await setDoc(doc(db, "monitors/active-monitor"), { name: "Monitor Ativo", active: true });
    await setDoc(doc(db, "monitors/inactive-monitor"), { name: "Monitor Inativo", active: false });
    await setDoc(doc(db, "people/person-1"), visitorPerson());
    await setDoc(doc(db, "personKeys/visitor_VIS-0001"), {
      personId: "person-1", kind: "visitor", identifier: "VIS-0001", createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, "people/student-1"), studentPerson());
    await setDoc(doc(db, "personKeys/student_000123"), {
      personId: "student-1", kind: "student", identifier: "000123", createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, "computers/delta_01"), {
      labId: "delta", pcNumber: 1, status: "available", activeSessionId: null, lastMaintenanceEventId: null,
    });
    await setDoc(doc(db, "computers/delta_02"), {
      labId: "delta", pcNumber: 2, status: "occupied", activeSessionId: "session-active", lastMaintenanceEventId: null,
    });
    await setDoc(doc(db, "computers/delta_03"), {
      labId: "delta", pcNumber: 3, status: "maintenance", activeSessionId: null, lastMaintenanceEventId: null,
    });
    await setDoc(doc(db, "computers/carnauba_01"), {
      labId: "carnauba", pcNumber: 1, status: "available", activeSessionId: null, lastMaintenanceEventId: null,
    });
    await setDoc(doc(db, "sessions/session-active"), sessionPayload({
      personId: "person-2", personName: "Outra Pessoa", personIdentifier: "VIS-0002",
      computerId: "delta_02", pcNumber: 2, status: "active", startedAt: oneMinuteAgo,
    }));
    await setDoc(doc(db, "sessions/session-closed"), sessionPayload({
      status: "closed", startedAt: twoMinutesAgo, endedAt: oneMinuteAgo, endedBy: "active-monitor",
    }));
    await setDoc(doc(db, "counters/visitorCode"), {
      value: 1, visitorCode: "VIS-0001", personId: "person-1", updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, "desconhecida/documento"), { title: "Nota", body: "Teste" });
  });
});

const monitorDatabase = (uid = "active-monitor") => environment.authenticatedContext(uid).firestore();
const anonymousDatabase = () => environment.unauthenticatedContext().firestore();

async function commit(db, operations) {
  const batch = writeBatch(db);
  operations(batch);
  return batch.commit();
}

function updateLastAccess(batch, db, personId, sessionId, overrides = {}) {
  batch.update(doc(db, "people", personId), {
    lastSessionId: sessionId, lastAccessAt: serverTimestamp(), lastLabId: "delta", lastPcNumber: 1,
    updatedAt: serverTimestamp(), updatedBy: "active-monitor", ...overrides,
  });
}

describe("autorização de monitores", () => {
  it("nega leitura para usuário não autenticado", async () => {
    const db = anonymousDatabase();

    await assertFails(getDoc(doc(db, "monitors/active-monitor")));
    await assertFails(getDoc(doc(db, "people/person-1")));
    await assertFails(getDoc(doc(db, "computers/delta_01")));
  });

  it("permite ao monitor ler somente o próprio documento", async () => {
    const db = monitorDatabase();

    await assertSucceeds(getDoc(doc(db, "monitors/active-monitor")));
    await assertFails(getDoc(doc(db, "monitors/inactive-monitor")));
  });

  it("permite ao monitor desativado ler o próprio documento, mas mantém os dados operacionais bloqueados", async () => {
    const db = monitorDatabase("inactive-monitor");

    const snapshot = await assertSucceeds(getDoc(doc(db, "monitors/inactive-monitor")));
    expect(snapshot.data().active).toBe(false);
    await assertFails(getDoc(doc(db, "people/person-1")));
    await assertFails(getDoc(doc(db, "computers/delta_01")));
    await assertFails(getDoc(doc(db, "activePersons/person-1")));
  });

  it("nega a listagem da coleção de monitores", async () => {
    const db = monitorDatabase();

    await assertFails(getDocs(collection(db, "monitors")));
  });

  it("impede criação, alteração e exclusão de documentos de monitor", async () => {
    const db = monitorDatabase();

    await assertFails(setDoc(doc(db, "monitors/new-monitor"), { name: "Invasor", active: true }));
    await assertFails(setDoc(doc(db, "monitors/active-monitor"), { name: "Trocado", active: true }));
    await assertFails(updateDoc(doc(db, "monitors/active-monitor"), { active: false }));
    await assertFails(deleteDoc(doc(db, "monitors/active-monitor")));
  });
});

describe("leitura operacional", () => {
  it("permite ao monitor ativo ler as coleções operacionais", async () => {
    const db = monitorDatabase();

    await assertSucceeds(getDoc(doc(db, "people/person-1")));
    await assertSucceeds(getDoc(doc(db, "computers/delta_01")));
    await assertSucceeds(getDoc(doc(db, "sessions/session-closed")));
    await assertSucceeds(getDoc(doc(db, "personKeys/visitor_VIS-0001")));
    await assertSucceeds(getDoc(doc(db, "counters/visitorCode")));
    await assertSucceeds(getDocs(collection(db, "sessions")));
  });

  it("bloqueia coleções desconhecidas para monitor ativo", async () => {
    const db = monitorDatabase();

    await assertFails(getDoc(doc(db, "desconhecida/documento")));
    await assertFails(getDocs(collection(db, "desconhecida")));
    await assertFails(setDoc(doc(db, "desconhecida/documento"), { qualquer: "valor" }));
  });
});

describe("cadastro de pessoas e unicidade", () => {
  it("cria visitante e chave de unicidade atomicamente", async () => {
    const db = monitorDatabase();

    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "people/novo-visitante"), visitorPerson({ visitorCode: "VIS-0002" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0002"), {
        personId: "novo-visitante", kind: "visitor", identifier: "VIS-0002", createdAt: serverTimestamp(),
      });
      batch.set(doc(db, "counters/visitorCode"), {
        value: 2, visitorCode: "VIS-0002", personId: "novo-visitante", updatedAt: serverTimestamp(),
      }, { merge: true });
    }));
  });

  it("cria aluno preservando a matrícula como string", async () => {
    const db = monitorDatabase();

    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "people/novo-aluno"), studentPerson({ registration: "000999", name: "Aluno Novo", nameNormalized: "aluno novo" }));
      batch.set(doc(db, "personKeys/student_000999"), {
        personId: "novo-aluno", kind: "student", identifier: "000999", createdAt: serverTimestamp(),
      });
    }));
  });

  it("rejeita pessoa sem chave de unicidade e chave apontando para outra pessoa", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/sem-chave"), visitorPerson({ visitorCode: "VIS-0003" }));
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/chave-errada"), visitorPerson({ visitorCode: "VIS-0003" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0003"), {
        personId: "person-1", kind: "visitor", identifier: "VIS-0003", createdAt: serverTimestamp(),
      });
    }));
  });

  it("rejeita matrícula duplicada, curso inválido, período fora da faixa e nome vazio", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/duplicada"), studentPerson({ registration: "000123" }));
      batch.set(doc(db, "personKeys/student_000123"), {
        personId: "duplicada", kind: "student", identifier: "000123", createdAt: serverTimestamp(),
      });
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/curso-invalido"), studentPerson({ registration: "000124", course: "curso-inventado" }));
      batch.set(doc(db, "personKeys/student_000124"), {
        personId: "curso-invalido", kind: "student", identifier: "000124", createdAt: serverTimestamp(),
      });
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/periodo-invalido"), studentPerson({ registration: "000125", academicPeriod: 11 }));
      batch.set(doc(db, "personKeys/student_000125"), {
        personId: "periodo-invalido", kind: "student", identifier: "000125", createdAt: serverTimestamp(),
      });
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/sem-nome"), visitorPerson({ visitorCode: "VIS-0004", name: "", nameNormalized: "" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0004"), {
        personId: "sem-nome", kind: "visitor", identifier: "VIS-0004", createdAt: serverTimestamp(),
      });
    }));
  });

  it("rejeita autoatribuição de autor no cadastro", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/autor-falso"), visitorPerson({ visitorCode: "VIS-0005", createdBy: "outro-monitor" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0005"), {
        personId: "autor-falso", kind: "visitor", identifier: "VIS-0005", createdAt: serverTimestamp(),
      });
    }));
  });

  it("impede exclusão de pessoas e alteração direta de chaves", async () => {
    const db = monitorDatabase();

    await assertFails(deleteDoc(doc(db, "people/person-1")));
    await assertFails(updateDoc(doc(db, "personKeys/visitor_VIS-0001"), { personId: "student-1" }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "personKeys/visitor_VIS-0009"), {
        personId: "person-1", kind: "visitor", identifier: "VIS-0009", createdAt: serverTimestamp(),
      });
    }));
  });

  it("move a matrícula em transação e libera a chave antiga", async () => {
    const db = monitorDatabase();

    await assertSucceeds(commit(db, (batch) => {
      batch.update(doc(db, "people/student-1"), {
        registration: "000456", updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "personKeys/student_000456"), {
        personId: "student-1", kind: "student", identifier: "000456", createdAt: serverTimestamp(),
      });
      batch.delete(doc(db, "personKeys/student_000123"));
    }));
  });

  it("rejeita troca de matrícula sem mover a chave", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "people/student-1"), {
      registration: "000456", updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(updateDoc(doc(db, "people/student-1"), {
      visitorCode: "VIS-0009", updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });
});

describe("agregados de pessoas (auditoria adversarial)", () => {
  it("rejeita escrever accessCount ou totalSeconds diretamente", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "people/person-1"), {
      accessCount: 1, updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(updateDoc(doc(db, "people/person-1"), {
      totalSeconds: 3600, updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/agregado-falso"), visitorPerson({ visitorCode: "VIS-0006", accessCount: 10 }));
      batch.set(doc(db, "personKeys/visitor_VIS-0006"), {
        personId: "agregado-falso", kind: "visitor", identifier: "VIS-0006", createdAt: serverTimestamp(),
      });
      batch.set(doc(db, "counters/visitorCode"), {
        value: 2, visitorCode: "VIS-0006", personId: "agregado-falso", updatedAt: serverTimestamp(),
      }, { merge: true });
    }));
  });

  it("aceita edição cadastral que não altera a projeção de último acesso", async () => {
    const db = monitorDatabase();

    await assertSucceeds(updateDoc(doc(db, "people/person-1"), {
      name: "Pessoa Renomeada", nameNormalized: "pessoa renomeada",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });

  it("bloqueia edição legada e permite editar após limpeza administrativa", async () => {
    const db = monitorDatabase();
    const edit = {
      name: "Pessoa Renomeada", nameNormalized: "pessoa renomeada",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    };
    await environment.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), "people/person-1"), { accessCount: 2, totalSeconds: 60 });
    });
    const person = doc(db, "people/person-1");
    expect((await assertSucceeds(getDoc(person))).data().accessCount).toBe(2);
    await assertFails(updateDoc(person, edit));
    await assertFails(updateDoc(person, { ...edit, totalSeconds: 3600 }));

    await environment.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), "people/person-1"), {
        accessCount: deleteField(), totalSeconds: deleteField(),
      });
    });
    await assertSucceeds(updateDoc(person, edit));
  });

  it("rejeita projeção de último acesso forjada sem sessão nova", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "people/person-1"), {
      lastAccessAt: serverTimestamp(), lastLabId: "delta", lastPcNumber: 1,
      lastSessionId: "session-closed", updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(updateDoc(doc(db, "people/person-1"), {
      lastAccessAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });
});

describe("contador VIS", () => {
  it("rejeita redução, salto e alteração sem cadastro correspondente", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "counters/visitorCode"), {
      value: 1, visitorCode: "VIS-0001", personId: "person-1", updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, "counters/visitorCode"), {
      value: 3, visitorCode: "VIS-0003", personId: "person-1", updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, "counters/visitorCode"), {
      value: 2, visitorCode: "VIS-0999", personId: "person-1", updatedAt: serverTimestamp(),
    }));
    // Incremento isolado, sem criar o visitante VIS-0002.
    await assertFails(updateDoc(doc(db, "counters/visitorCode"), {
      value: 2, visitorCode: "VIS-0002", personId: "person-1", updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, "counters/outro"), {
      value: 2, visitorCode: "VIS-0002", personId: "person-1", updatedAt: serverTimestamp(),
    }));
  });

  it("rejeita visitante criado sem o incremento do contador", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/visitante-sem-contador"), visitorPerson({ visitorCode: "VIS-0002" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0002"), {
        personId: "visitante-sem-contador", kind: "visitor", identifier: "VIS-0002", createdAt: serverTimestamp(),
      });
    }));
  });

  it("exige que a chave VIS esteja vinculada ao contador", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/visitante-fora-do-contador"), visitorPerson({ visitorCode: "VIS-0002" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0002"), {
        personId: "visitante-fora-do-contador", kind: "visitor", identifier: "VIS-0002", createdAt: serverTimestamp(),
      });
      batch.set(doc(db, "counters/visitorCode"), {
        value: 2, visitorCode: "VIS-0002", personId: "outra-pessoa", updatedAt: serverTimestamp(),
      }, { merge: true });
    }));
  });

  it("cria o primeiro contador somente junto com o primeiro visitante", async () => {
    const db = monitorDatabase();

    await environment.withSecurityRulesDisabled(async (context) => {
      const admin = context.firestore();
      await deleteDoc(doc(admin, "counters/visitorCode"));
      await deleteDoc(doc(admin, "personKeys/visitor_VIS-0001"));
      await deleteDoc(doc(admin, "people/person-1"));
    });

    await assertFails(setDoc(doc(db, "counters/visitorCode"), {
      value: 1, visitorCode: "VIS-0001", personId: "person-1", updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "people/person-1"), visitorPerson());
      batch.set(doc(db, "personKeys/visitor_VIS-0001"), {
        personId: "person-1", kind: "visitor", identifier: "VIS-0001", createdAt: serverTimestamp(),
      });
      batch.set(doc(db, "counters/visitorCode"), {
        value: 1, visitorCode: "VIS-0001", personId: "person-1", updatedAt: serverTimestamp(),
      });
    }));
  });
});

describe("computadores", () => {
  it("permite ocupar o computador apenas com a sessão ativa criada no mesmo commit", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "computers/delta_01"), {
      status: "occupied", activeSessionId: "session-inexistente",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(updateDoc(doc(db, "computers/delta_01"), {
      status: "occupied", activeSessionId: "session-closed",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "sessions/nova-sessao"), sessionPayload());
      updateLastAccess(batch, db, "person-1", "nova-sessao");
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "nova-sessao",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/person-1"), {
        personId: "person-1", sessionId: "nova-sessao", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    }));
  });

  it("rejeita estado inalterado, substituição de sessão e liberação sem encerramento", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "computers/delta_02"), {
      status: "occupied", activeSessionId: "session-active",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "sessions/outra-sessao"), sessionPayload({
        personId: "student-1", personName: "Aluno de Teste", personIdentifier: "000123",
        personAcademicSnapshot: studentSnapshot(), computerId: "delta_02", pcNumber: 2,
      }));
      batch.update(doc(db, "computers/delta_02"), {
        status: "occupied", activeSessionId: "outra-sessao",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      updateLastAccess(batch, db, "student-1", "outra-sessao", { lastPcNumber: 2 });
      batch.set(doc(db, "activePersons/student-1"), {
        personId: "student-1", sessionId: "outra-sessao", computerId: "delta_02", startedAt: serverTimestamp(),
      });
    }));
    await assertFails(updateDoc(doc(db, "computers/delta_02"), {
      status: "available", activeSessionId: null,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });

  it("impede computador ocupado entrar em manutenção", async () => {
    const db = monitorDatabase();
    const eventId = "evento-ocupado-01";
    const event = maintenanceEventData({ computerId: "delta_02", labId: "delta", pcNumber: 2 });

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", eventId), event);
      batch.update(doc(db, "computers/delta_02"), {
        status: "maintenance", activeSessionId: null, lastMaintenanceEventId: eventId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
  });

  it("impede alterar laboratório, número ou criar/excluir computadores", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "computers/delta_01"), {
      labId: "carnauba", updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(setDoc(doc(db, "computers/delta_99"), {
      labId: "delta", pcNumber: 99, status: "available", activeSessionId: null, lastMaintenanceEventId: null,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(deleteDoc(doc(db, "computers/delta_01")));
  });
});

describe("sessões", () => {
  it("cria sessão somente com computador ocupado e vínculo de pessoa na mesma transação", async () => {
    const db = monitorDatabase();

    await assertFails(setDoc(doc(db, "sessions/nova-sem-computador"), sessionPayload()));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "sessions/nova-sem-pessoa-ativa"), sessionPayload());
      updateLastAccess(batch, db, "person-1", "nova-sem-pessoa-ativa");
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "nova-sem-pessoa-ativa",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "sessions/nova-sessao"), sessionPayload());
      updateLastAccess(batch, db, "person-1", "nova-sessao");
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "nova-sessao",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/person-1"), {
        personId: "person-1", sessionId: "nova-sessao", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    }));
  });

  it("rejeita início atômico com a projeção da pessoa desatualizada", async () => {
    const db = monitorDatabase();
    const start = (projection) => commit(db, (batch) => {
      if (projection) updateLastAccess(batch, db, "person-1", "sem-projecao", projection);
      batch.set(doc(db, "sessions/sem-projecao"), sessionPayload());
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "sem-projecao",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/person-1"), {
        personId: "person-1", sessionId: "sem-projecao", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    });
    await assertFails(start());
    await assertFails(start({ lastSessionId: "session-closed" }));
    await assertFails(start({ lastAccessAt: Timestamp.fromMillis(0) }));
    await assertFails(start({ lastLabId: "carnauba" }));
    await assertFails(start({ lastPcNumber: 2 }));
    expect((await getDoc(doc(db, "computers/delta_01"))).data().status).toBe("available");
    expect((await getDoc(doc(db, "activePersons/person-1"))).exists()).toBe(false);
    expect((await getDoc(doc(db, "sessions/sem-projecao"))).exists()).toBe(false);
  });

  it("rejeita sessão para pessoa inexistente ou identificador divergente", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "sessions/pessoa-inexistente"), sessionPayload({ personId: "nao-existe" }));
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "pessoa-inexistente",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/nao-existe"), {
        personId: "nao-existe", sessionId: "pessoa-inexistente", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "sessions/identificador-errado"), sessionPayload({ personIdentifier: "VIS-9999" }));
      updateLastAccess(batch, db, "person-1", "identificador-errado");
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "identificador-errado",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/person-1"), {
        personId: "person-1", sessionId: "identificador-errado", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    }));
  });

  it("rejeita sessão em computador disponível ou em manutenção", async () => {
    const db = monitorDatabase();

    await assertFails(setDoc(doc(db, "sessions/delta-em-manutencao"), sessionPayload({
      computerId: "delta_03", pcNumber: 3,
    })));
    await assertFails(setDoc(doc(db, "sessions/delta-livre"), sessionPayload({
      computerId: "carnauba_01", pcNumber: 1, labId: "carnauba",
    })));
  });

  it("rejeita snapshot acadêmico falsificado em todos os campos", async () => {
    const db = monitorDatabase();
    const startStudentSession = (sessionId, snapshot) => commit(db, (batch) => {
      batch.set(doc(db, `sessions/${sessionId}`), sessionPayload({
        personId: "student-1",
        personName: "Aluno de Teste",
        personIdentifier: "000123",
        personAcademicSnapshot: snapshot,
        computerId: "delta_01",
        pcNumber: 1,
      }));
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: sessionId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      updateLastAccess(batch, db, "student-1", sessionId);
      batch.set(doc(db, "activePersons/student-1"), {
        personId: "student-1", sessionId, computerId: "delta_01", startedAt: serverTimestamp(),
      });
    });

    await assertFails(startStudentSession("snapshot-tipo", studentSnapshot({ type: "visitor" })));
    await assertFails(startStudentSession("snapshot-curso", studentSnapshot({ course: "direito" })));
    await assertFails(startStudentSession("snapshot-periodo", studentSnapshot({ academicPeriod: 7 })));
    await assertFails(startStudentSession("snapshot-turno", studentSnapshot({ courseShift: "noite" })));
    await assertFails(startStudentSession("snapshot-extra", { ...studentSnapshot(), name: "Aluno" }));
    await assertSucceeds(startStudentSession("snapshot-correto", studentSnapshot()));
  });

  it("encerra a sessão liberando computador e vínculo atomicamente", async () => {
    const db = monitorDatabase();

    await assertSucceeds(commit(db, (batch) => {
      batch.update(doc(db, "sessions/session-active"), {
        status: "closed", endedAt: serverTimestamp(), endedBy: "active-monitor", updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, "computers/delta_02"), {
        status: "available", activeSessionId: null,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
  });

  it("rejeita encerramento que não libera o computador", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "sessions/session-active"), {
      status: "closed", endedAt: serverTimestamp(), endedBy: "active-monitor", updatedAt: serverTimestamp(),
    }));
  });

  it("lê histórico legado e só encerra sessão legada após remover o campo de duração", async () => {
    const db = monitorDatabase();
    const setLegacyDuration = (path, durationSeconds) => environment.withSecurityRulesDisabled(
      (context) => updateDoc(doc(context.firestore(), path), { durationSeconds }),
    );
    await setLegacyDuration("sessions/session-closed", 9999);
    await setLegacyDuration("sessions/session-active", null);

    const closed = doc(db, "sessions/session-closed");
    expect((await assertSucceeds(getDoc(closed))).data().durationSeconds).toBe(9999);
    await assertFails(updateDoc(closed, { durationSeconds: deleteField() }));

    const closeActive = () => commit(db, (batch) => {
      batch.update(doc(db, "sessions/session-active"), {
        status: "closed", endedAt: serverTimestamp(), endedBy: "active-monitor", updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, "computers/delta_02"), {
        status: "available", activeSessionId: null, updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    });
    await assertFails(closeActive());
    await setLegacyDuration("sessions/session-active", deleteField());
    await assertSucceeds(closeActive());
  });

  it("mantém o histórico imutável: sem duração persistida e sem reescrita", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "sessions/session-closed"), {
      endedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, "sessions/session-closed"), {
      durationSeconds: 75,
    }));
    await assertFails(updateDoc(doc(db, "sessions/session-closed"), {
      durationSeconds: 60, endedAt: Timestamp.fromMillis(Date.now() - 60_000), updatedAt: serverTimestamp(),
    }));
    await assertFails(commit(db, (batch) => {
      batch.update(doc(db, "sessions/session-active"), {
        status: "closed", endedAt: serverTimestamp(), endedBy: "active-monitor",
        updatedAt: serverTimestamp(), durationSeconds: 60,
      });
      batch.update(doc(db, "computers/delta_02"), {
        status: "available", activeSessionId: null,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    await assertFails(deleteDoc(doc(db, "sessions/session-closed")));
  });
});

describe("manutenção", () => {
  it("exige evento vinculado e transição real para entrar e sair da manutenção", async () => {
    const db = monitorDatabase();
    const eventId = "evento-entrada-01";
    const event = maintenanceEventData();

    // Evento sozinho, sem alterar o computador.
    await assertFails(setDoc(doc(db, "maintenanceEvents", eventId), event));
    // Computador em manutenção sem o evento correspondente.
    await assertFails(updateDoc(doc(db, "computers/carnauba_01"), {
      status: "maintenance", activeSessionId: null, lastMaintenanceEventId: eventId,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    // Evento fictício: computador não mudou de estado.
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", eventId), event);
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "available", activeSessionId: null, lastMaintenanceEventId: eventId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    // Evento com ação divergente da transição.
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", eventId), { ...event, action: "exited" });
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "maintenance", activeSessionId: null, lastMaintenanceEventId: eventId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    // Par válido.
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", eventId), event);
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "maintenance", activeSessionId: null, lastMaintenanceEventId: eventId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    // Reutilizar o mesmo evento para outra transição.
    await assertFails(updateDoc(doc(db, "computers/carnauba_01"), {
      status: "available", activeSessionId: null, lastMaintenanceEventId: eventId,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(deleteDoc(doc(db, "maintenanceEvents", eventId)));
  });

  it("registra a saída da manutenção com um novo evento", async () => {
    const db = monitorDatabase();
    const enterId = "evento-entrada-02";

    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", enterId), maintenanceEventData());
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "maintenance", activeSessionId: null, lastMaintenanceEventId: enterId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    const exitId = "evento-saida-02";
    const exitEvent = maintenanceEventData({ action: "exited" });
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", exitId), { ...exitEvent, action: "entered" });
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "available", activeSessionId: null, lastMaintenanceEventId: exitId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents", exitId), exitEvent);
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "available", activeSessionId: null, lastMaintenanceEventId: exitId,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
  });
});

describe("vínculo de sessão ativa por pessoa", () => {
  it("protege o vínculo de sessão ativa por pessoa", async () => {
    const db = monitorDatabase();

    await assertFails(setDoc(doc(db, "activePersons/person-1"), {
      personId: "person-1", sessionId: "session-active", computerId: "delta_02", startedAt: serverTimestamp(),
    }));
    await assertFails(getDocs(collection(db, "activePersons")));
  });

  it("impede remover o vínculo sem encerrar a sessão e liberar o computador", async () => {
    const db = monitorDatabase();

    await environment.withSecurityRulesDisabled(async (context) => {
      const admin = context.firestore();
      await setDoc(doc(admin, "activePersons/person-2"), {
        personId: "person-2", sessionId: "session-active", computerId: "delta_02", startedAt: serverTimestamp(),
      });
    });
    await assertFails(deleteDoc(doc(db, "activePersons/person-2")));
    await assertSucceeds(commit(db, (batch) => {
      batch.update(doc(db, "sessions/session-active"), {
        status: "closed", endedAt: serverTimestamp(), endedBy: "active-monitor", updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, "computers/delta_02"), {
        status: "available", activeSessionId: null,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.delete(doc(db, "activePersons/person-2"));
    }));
  });
});
