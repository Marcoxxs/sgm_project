import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch,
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
  accessCount: 0,
  totalSeconds: 0,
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

const sessionPayload = (overrides = {}) => ({
  personId: "person-1",
  personName: "Pessoa de Teste",
  personIdentifier: "VIS-0001",
  personAcademicSnapshot: { type: "visitor", course: null, academicPeriod: null, courseShift: null },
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

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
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
      labId: "delta", pcNumber: 1, status: "available", activeSessionId: null,
    });
    await setDoc(doc(db, "computers/delta_02"), {
      labId: "delta", pcNumber: 2, status: "occupied", activeSessionId: "session-active",
    });
    await setDoc(doc(db, "computers/carnauba_01"), {
      labId: "carnauba", pcNumber: 1, status: "available", activeSessionId: null,
    });
    await setDoc(doc(db, "sessions/session-active"), sessionPayload({
      personId: "person-2", personName: "Outra Pessoa", personIdentifier: "VIS-0002",
      computerId: "delta_02", pcNumber: 2, status: "active",
    }));
    await setDoc(doc(db, "sessions/session-closed"), sessionPayload({
      status: "closed", endedAt: serverTimestamp(), endedBy: "active-monitor", durationSeconds: 60,
    }));
    await setDoc(doc(db, "counters/visitorCode"), { value: 1 });
    await setDoc(doc(db, "notes/note-1"), { title: "Nota", body: "Teste" });
  });
});

const monitorDatabase = (uid = "active-monitor") => environment.authenticatedContext(uid).firestore();
const anonymousDatabase = () => environment.unauthenticatedContext().firestore();

async function commit(db, operations) {
  const batch = writeBatch(db);
  operations(batch);
  return batch.commit();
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

    await assertFails(getDoc(doc(db, "notes/note-1")));
    await assertFails(getDocs(collection(db, "notes")));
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
      batch.set(doc(db, "counters/visitorCode"), { value: 2, updatedAt: serverTimestamp() }, { merge: true });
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

  it("rejeita autoatribuição de autor e de contadores no cadastro", async () => {
    const db = monitorDatabase();

    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/autor-falso"), visitorPerson({ visitorCode: "VIS-0005", createdBy: "outro-monitor" }));
      batch.set(doc(db, "personKeys/visitor_VIS-0005"), {
        personId: "autor-falso", kind: "visitor", identifier: "VIS-0005", createdAt: serverTimestamp(),
      });
    }));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "people/acesso-falso"), visitorPerson({ visitorCode: "VIS-0006", accessCount: 10 }));
      batch.set(doc(db, "personKeys/visitor_VIS-0006"), {
        personId: "acesso-falso", kind: "visitor", identifier: "VIS-0006", createdAt: serverTimestamp(),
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

  it("rejeita saltos nos agregados de acesso", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "people/person-1"), {
      accessCount: 5, updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertSucceeds(updateDoc(doc(db, "people/person-1"), {
      accessCount: 1, lastAccessAt: serverTimestamp(), lastLabId: "delta", lastPcNumber: 1,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });
});

describe("computadores", () => {
  it("permite ocupar o computador apenas com a sessão ativa correspondente", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "computers/delta_01"), {
      status: "occupied", activeSessionId: "session-inexistente",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertSucceeds(updateDoc(doc(db, "computers/delta_02"), {
      status: "occupied", activeSessionId: "session-active",
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });

  it("impede alterar laboratório, número ou criar/excluir computadores", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "computers/delta_01"), {
      labId: "carnauba", updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(setDoc(doc(db, "computers/delta_99"), {
      labId: "delta", pcNumber: 99, status: "available", activeSessionId: null,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
    await assertFails(deleteDoc(doc(db, "computers/delta_01")));
  });

  it("permite manutenção somente com a sessão liberada", async () => {
    const db = monitorDatabase();

    await assertSucceeds(updateDoc(doc(db, "computers/carnauba_01"), {
      status: "maintenance", activeSessionId: null,
      updatedAt: serverTimestamp(), updatedBy: "active-monitor",
    }));
  });
});

describe("sessões", () => {
  it("cria sessão somente com computador ocupado e vínculo de pessoa na mesma transação", async () => {
    const db = monitorDatabase();

    await assertFails(setDoc(doc(db, "sessions/nova-sem-computador"), sessionPayload()));
    await assertFails(commit(db, (batch) => {
      batch.set(doc(db, "sessions/nova-sem-pessoa-ativa"), sessionPayload());
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "nova-sem-pessoa-ativa",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "sessions/nova-sessao"), sessionPayload());
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "nova-sessao",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/person-1"), {
        personId: "person-1", sessionId: "nova-sessao", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    }));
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
      batch.update(doc(db, "computers/delta_01"), {
        status: "occupied", activeSessionId: "identificador-errado",
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
      batch.set(doc(db, "activePersons/person-1"), {
        personId: "person-1", sessionId: "identificador-errado", computerId: "delta_01", startedAt: serverTimestamp(),
      });
    }));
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

  it("protege sessões encerradas e permite apenas registrar a duração definitiva", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "sessions/session-closed"), {
      endedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(db, "sessions/session-closed"), {
      durationSeconds: 75,
    }));
    await assertFails(deleteDoc(doc(db, "sessions/session-closed")));
  });
});

describe("manutenção, contador e vínculos", () => {
  it("registra evento de manutenção apenas junto com a mudança de estado", async () => {
    const db = monitorDatabase();
    const event = {
      computerId: "carnauba_01", labId: "carnauba", pcNumber: 1, action: "entered",
      timestamp: serverTimestamp(), actorUid: "active-monitor",
    };

    await assertFails(setDoc(doc(db, "maintenanceEvents/sem-estado"), event));
    await assertSucceeds(commit(db, (batch) => {
      batch.set(doc(db, "maintenanceEvents/com-estado"), event);
      batch.update(doc(db, "computers/carnauba_01"), {
        status: "maintenance", activeSessionId: null,
        updatedAt: serverTimestamp(), updatedBy: "active-monitor",
      });
    }));
    await assertFails(deleteDoc(doc(db, "maintenanceEvents/com-estado")));
  });

  it("restringe o contador VIS a inteiros dentro da faixa e a monitores ativos", async () => {
    const db = monitorDatabase();

    await assertFails(updateDoc(doc(db, "counters/visitorCode"), { value: 0, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "counters/visitorCode"), { value: 10000, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "counters/visitorCode"), { value: "2", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "counters/outro"), { value: 2, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, "counters/visitorCode"), { value: 2, updatedAt: serverTimestamp() }));
  });

  it("protege o vínculo de sessão ativa por pessoa", async () => {
    const db = monitorDatabase();

    await assertFails(setDoc(doc(db, "activePersons/person-1"), {
      personId: "person-1", sessionId: "session-active", computerId: "delta_02", startedAt: serverTimestamp(),
    }));
    await assertFails(getDocs(collection(db, "activePersons")));
  });
});
