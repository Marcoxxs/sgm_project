import {
  collection, doc, getCountFromServer, getDoc, getDocFromServer, getDocsFromServer, limit, onSnapshot,
  orderBy, query, runTransaction, serverTimestamp, startAfter, where,
} from "firebase/firestore";
import { academicCatalog } from "../../domain/people/academicCatalog";
import {
  isRegistration, isVisitorCode, normalizeIdentifier, normalizePerson,
  PersonValidationError, validatePerson,
} from "../../domain/people/people";
import { closedDurationSeconds, summarizePersonRecord } from "../../domain/people/personUsage";
import {
  createComputers, LabOperationError, validateSessionStart,
} from "../../domain/sessions/labs";
import { getFirebaseServices } from "../firebase/app";

const PEOPLE = "people";
const COMPUTERS = "computers";
const SESSIONS = "sessions";
const MAINTENANCE_EVENTS = "maintenanceEvents";
const PERSON_KEYS = "personKeys";
const ACTIVE_PERSONS = "activePersons";
const COUNTERS = "counters";
const VISITOR_COUNTER = "visitorCode";

// Histórico individual em páginas por cursor, das sessões mais recentes para as
// mais antigas. Não existe limite definitivo de documentos: `loadMorePersonHistory`
// avança até o fim do histórico da pessoa.
const HISTORY_PAGE_SIZE = 25;
// Varredura dos totais: 300 documentos por página, somando durações derivadas dos
// timestamps. Serve apenas para os totais da pessoa aberta em Registros.
const TOTALS_PAGE_SIZE = 300;
const TOTALS_MAX_PAGES = 50;

const SYNC_ERROR_MESSAGE = "Não foi possível sincronizar os dados com o Cloud Firestore.";

function toMillis(value) {
  if (value == null) return null;
  if (typeof value === "number") return value;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  return null;
}

function friendlyError(error) {
  if (error instanceof LabOperationError || error instanceof PersonValidationError) return error;
  const wrap = (message) => {
    const wrapped = new LabOperationError(message);
    wrapped.cause = error;
    return wrapped;
  };
  switch (error?.code) {
    case "unavailable":
    case "deadline-exceeded":
      return wrap("Sem conexão com o Cloud Firestore. A operação não foi concluída; verifique a rede e tente novamente.");
    case "permission-denied":
      return wrap("O Firestore recusou a operação. Confirme se sua autorização de monitor continua ativa.");
    case "aborted":
    case "failed-precondition":
      return wrap("A operação foi interrompida por outra atualização simultânea. Tente novamente.");
    case "not-found":
      return wrap("O registro não foi encontrado. Atualize a página e tente novamente.");
    default:
      return error;
  }
}

function syncErrorMessage(error) {
  if (error?.code === "permission-denied") {
    return "O Firestore recusou a leitura dos dados. Verifique se sua autorização de monitor está ativa.";
  }
  if (error?.code === "unavailable") {
    return "Sem conexão com o Cloud Firestore. Os dados podem estar desatualizados.";
  }
  return SYNC_ERROR_MESSAGE;
}

function sessionQueryErrorMessage(error) {
  if (error?.code === "failed-precondition") {
    return "O Firestore não pôde executar a consulta de sessões. Verifique se os índices necessários estão ativos.";
  }
  return syncErrorMessage(error);
}

function mapPerson(id, data) {
  return Object.freeze({
    id,
    type: data.type,
    name: data.name,
    nameNormalized: data.nameNormalized,
    registration: data.registration ?? null,
    visitorCode: data.visitorCode ?? null,
    course: data.course ?? null,
    academicPeriod: data.academicPeriod ?? null,
    courseShift: data.courseShift ?? null,
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
    active: data.active !== false,
    lastAccessAt: toMillis(data.lastAccessAt),
    lastLabId: data.lastLabId ?? null,
    lastPcNumber: Number.isInteger(data.lastPcNumber) ? data.lastPcNumber : null,
    lastSessionId: data.lastSessionId ?? null,
  });
}

function mapComputer(id, data) {
  return Object.freeze({
    id,
    labId: data.labId,
    number: data.pcNumber,
    status: data.status,
    activeSessionId: data.activeSessionId ?? null,
    updatedAt: toMillis(data.updatedAt),
  });
}

function mapSession(id, data) {
  return Object.freeze({
    id,
    personId: data.personId,
    personName: data.personName,
    personIdentifier: data.personIdentifier,
    personAcademicSnapshot: Object.freeze({ ...(data.personAcademicSnapshot ?? {}) }),
    labId: data.labId,
    computerId: data.computerId,
    pcNumber: data.pcNumber,
    status: data.status,
    startedAt: toMillis(data.startedAt),
    endedAt: toMillis(data.endedAt),
    startedBy: data.startedBy ?? null,
    endedBy: data.endedBy ?? null,
  });
}

function createSnapshot(state) {
  return Object.freeze({
    status: state.status,
    error: state.error,
    peopleStatus: state.peopleStatus,
    computers: Object.freeze(state.computers),
    people: Object.freeze(state.people),
    sessions: Object.freeze(state.sessions),
    maintenanceEvents: Object.freeze([]),
  });
}

const sortByNumber = (first, second) => first.labId.localeCompare(second.labId) || first.number - second.number;
const sortByName = (first, second) => String(first.nameNormalized).localeCompare(String(second.nameNormalized));
const sortByStart = (first, second) => (second.startedAt ?? 0) - (first.startedAt ?? 0);

// Repositório operacional do SGMLab sobre o Cloud Firestore.
// - Leituras: listeners em tempo real para computadores, pessoas e sessões ativas.
// - Escritas: sempre transacionais, com timestamps do servidor.
// - Nenhuma operação em memória é usada como sucesso simulado.
export function createFirestoreLabRepository({ firestore, auth } = {}) {
  const academicOptions = Object.freeze({
    courses: Object.freeze([...academicCatalog.courses]),
    shifts: Object.freeze([...academicCatalog.shifts]),
    periods: Object.freeze([...(academicCatalog.periods ?? [])]),
  });

  const listeners = new Set();
  const people = new Map();
  const computers = new Map();
  const activeSessions = new Map();
  const histories = new Map();
  const historyErrors = new Map();
  const historyWatches = new Map();
  const personTotals = new Map();
  let visitorCounter = null;
  let loaded = { computers: false, people: false, sessions: false };
  const emptyState = { status: "idle", error: "", computers: [], people: [], sessions: [], peopleStatus: "loading" };
  let state = emptyState;
  let snapshot = createSnapshot(state);
  let started = false;
  let stopTimer = null;
  let peopleLoadTimeout = null;
  let unsubscribers = [];

  function services() {
    if (firestore && auth) return { db: firestore, auth };
    const resolved = getFirebaseServices();
    return { db: resolved.db, auth: resolved.auth };
  }

  function currentUid() {
    const { auth: authInstance } = services();
    return authInstance?.currentUser?.uid ?? null;
  }

  function rebuildState(changes = {}) {
    state = {
      ...state,
      ...changes,
      computers: [...computers.values()].sort(sortByNumber),
      people: [...people.values()].sort(sortByName),
      sessions: [...activeSessions.values()].sort(sortByStart),
    };
  }

  function notify() {
    // O React só relê os dados auxiliares quando o snapshot muda de referência.
    snapshot = createSnapshot(state);
    listeners.forEach((listener) => listener());
  }

  function publish(changes) {
    rebuildState(changes);
    notify();
  }

  function computeStatus() {
    if (state.error) return "error";
    return loaded.computers && loaded.people && loaded.sessions ? "ready" : "loading";
  }

  function settleLoaded(source) {
    loaded = { ...loaded, [source]: true };
    publish({ status: computeStatus() });
  }

  function failSync(error) {
    publish({ status: "error", error: syncErrorMessage(error) });
  }

  function startListeners() {
    const { db } = services();
    peopleLoadTimeout = setTimeout(() => {
      publish({ peopleStatus: "unconfirmed" });
    }, 8000);
    unsubscribers = [
      onSnapshot(collection(db, COMPUTERS), (result) => {
        computers.clear();
        result.forEach((entry) => computers.set(entry.id, mapComputer(entry.id, entry.data())));
        settleLoaded("computers");
      }, failSync),
      onSnapshot(collection(db, PEOPLE), { includeMetadataChanges: true }, (result) => {
        people.clear();
        result.forEach((entry) => people.set(entry.id, mapPerson(entry.id, entry.data())));
        if (!result.metadata.fromCache) {
          clearTimeout(peopleLoadTimeout);
          state = { ...state, peopleStatus: "ready" };
        } else if (state.peopleStatus === "ready") {
          state = { ...state, peopleStatus: "unconfirmed" };
        }
        settleLoaded("people");
      }, (error) => {
        clearTimeout(peopleLoadTimeout);
        state = { ...state, peopleStatus: error.code === "permission-denied" ? "forbidden" : "error" };
        failSync(error);
      }),
      onSnapshot(query(collection(db, SESSIONS), where("status", "==", "active")), (result) => {
        activeSessions.clear();
        result.forEach((entry) => activeSessions.set(entry.id, mapSession(entry.id, entry.data())));
        settleLoaded("sessions");
      }, failSync),
      onSnapshot(doc(db, COUNTERS, VISITOR_COUNTER), (result) => {
        visitorCounter = result.exists() ? Number(result.data().value) || 0 : 0;
        notify();
      }, (error) => {
        // O contador é auxiliar: uma falha aqui não bloqueia os mapas dos laboratórios.
        visitorCounter = null;
        state = { ...state, error: state.error || syncErrorMessage(error) };
        notify();
      }),
    ];
  }

  function stopListeners() {
    clearTimeout(peopleLoadTimeout);
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    unsubscribers = [];
    people.clear();
    computers.clear();
    activeSessions.clear();
    histories.clear();
    historyErrors.clear();
    personTotals.clear();
    visitorCounter = null;
    loaded = { computers: false, people: false, sessions: false };
    state = emptyState;
    snapshot = createSnapshot(state);
    started = false;
  }

  function start() {
    if (started) return;
    started = true;
    rebuildState({ status: "loading", error: "" });
    snapshot = createSnapshot(state);
    startListeners();
  }

  function stop() {
    if (stopTimer) return;
    stopTimer = setTimeout(() => {
      stopTimer = null;
      if (listeners.size === 0 && started) stopListeners();
    }, 0);
  }

  function subscribe(listener) {
    listeners.add(listener);
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    start();
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) stop();
    };
  }

  function findPerson(personId) {
    return people.get(personId) ?? null;
  }

  function isRegistrationTaken(value, exceptId) {
    const registration = normalizeIdentifier(value);
    return snapshot.people.some((person) => person.registration === registration && person.id !== exceptId);
  }

  async function guarded(operation) {
    try {
      return await operation();
    } catch (error) {
      throw friendlyError(error);
    }
  }

  function personRecord(draft, type, visitorCode, uid, now) {
    return {
      type,
      name: draft.name,
      nameNormalized: draft.nameNormalized,
      registration: type === "student" ? draft.registration : null,
      visitorCode,
      course: type === "student" ? draft.course : null,
      academicPeriod: type === "student" ? Number(draft.academicPeriod) : null,
      courseShift: type === "student" ? draft.courseShift : null,
      active: true,
      lastAccessAt: null,
      lastLabId: null,
      lastPcNumber: null,
      lastSessionId: null,
      createdAt: now,
      updatedAt: now,
      createdBy: uid,
      updatedBy: uid,
    };
  }

  function retryableConflict() {
    const conflict = new Error("visitor-code-conflict");
    conflict.code = "visitor-code-conflict";
    return conflict;
  }

  // O código VIS é alocado pelo contador em transação. Se dois monitores lerem
  // o mesmo valor, a chave de unicidade impede o commit duplicado e o Firestore
  // devolve permission-denied em vez de repetir a transação: nesse caso
  // relemos o contador e tentamos novamente, sem nunca reutilizar o código.
  async function createVisitor(draft, uid, db) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await runTransaction(db, async (transaction) => {
          const counterRef = doc(db, COUNTERS, VISITOR_COUNTER);
          const counter = await transaction.get(counterRef);
          const next = (counter.exists() ? Number(counter.data().value) || 0 : 0) + 1;
          if (next > 9999) throw new LabOperationError("A sequência de códigos VIS-XXXX foi esgotada.");
          const visitorCode = `VIS-${String(next).padStart(4, "0")}`;
          const keyRef = doc(db, PERSON_KEYS, `visitor_${visitorCode}`);
          const key = await transaction.get(keyRef);
          if (key.exists()) throw retryableConflict();
          const personRef = doc(collection(db, PEOPLE));
          const now = serverTimestamp();
          // O contador guarda o código emitido e a pessoa correspondente para que
          // as regras vinculem o incremento ao cadastro criado no mesmo commit.
          transaction.set(counterRef, {
            value: next, visitorCode, personId: personRef.id, updatedAt: now,
          }, { merge: true });
          transaction.set(keyRef, {
            personId: personRef.id, kind: "visitor", identifier: visitorCode, createdAt: now,
          });
          const record = personRecord(draft, "visitor", visitorCode, uid, now);
          transaction.set(personRef, record);
          return { record, personId: personRef.id };
        });
      } catch (error) {
        const conflict = error?.code === "visitor-code-conflict" || error?.code === "permission-denied";
        if (!conflict || attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
      }
    }
    throw new LabOperationError("Não foi possível gerar um código VIS exclusivo. Tente novamente.");
  }

  async function createStudent(draft, uid, db) {
    try {
      return await runTransaction(db, async (transaction) => {
        const keyRef = doc(db, PERSON_KEYS, `student_${draft.registration}`);
        const key = await transaction.get(keyRef);
        if (key.exists()) {
          throw new PersonValidationError({ registration: "Esta matrícula já está cadastrada." });
        }
        const personRef = doc(collection(db, PEOPLE));
        const now = serverTimestamp();
        transaction.set(keyRef, {
          personId: personRef.id, kind: "student", identifier: draft.registration, createdAt: now,
        });
        const record = personRecord(draft, "student", null, uid, now);
        transaction.set(personRef, record);
        return { record, personId: personRef.id };
      });
    } catch (error) {
      if (error?.code === "permission-denied") {
        const key = await getDoc(doc(db, PERSON_KEYS, `student_${draft.registration}`));
        if (key.exists()) {
          throw new PersonValidationError({ registration: "Esta matrícula já está cadastrada." });
        }
      }
      throw error;
    }
  }

  function validateDraft(input, existing) {
    const type = existing?.type ?? input.type;
    if (type !== "student" && type !== "visitor") {
      throw new LabOperationError("Selecione Aluno ou Visitante.");
    }
    const draft = normalizePerson({ ...input, type });
    const errors = validatePerson(draft, academicOptions);
    if (Object.keys(errors).length) throw new PersonValidationError(errors);
    return { type, draft };
  }

  return {
    subscribe,
    getSnapshot: () => snapshot,
    retry() {
      stopListeners();
      start();
    },

    academicOptions,
    getPersonById: (personId) => findPerson(personId),
    listPeople: () => snapshot.people,
    listPersonSummaries: () => snapshot.people.map(summarizePersonRecord),
    getNextVisitorCode: () => (visitorCounter == null ? null : `VIS-${String(visitorCounter + 1).padStart(4, "0")}`),
    isVisitorCounterReady: () => visitorCounter != null,

    isRegistrationTaken,

    getPersonHistory(personId) {
      return histories.get(personId) ?? [];
    },

    getPersonHistoryError(personId) {
      return historyErrors.get(personId) ?? "";
    },

    getPersonUsage(personId) {
      const person = findPerson(personId);
      if (!person) return null;
      const entry = historyWatches.get(personId);
      const history = entry ? entry.sessions : [];
      const totals = personTotals.get(personId) ?? null;
      return {
        person,
        history,
        historyReady: entry?.ready === true,
        lastSession: history[0] ?? summarizePersonRecord(person).lastSession,
        accessCount: totals?.count ?? null,
        totalSeconds: totals?.totalSeconds ?? null,
        totalsStatus: totals?.status ?? "idle",
        totalsError: totals?.error ?? "",
      };
    },

    hasMorePersonHistory: (personId) => historyWatches.get(personId)?.hasMore === true,
    isLoadingPersonHistory: (personId) => historyWatches.get(personId)?.loading === true,
    loadMorePersonHistory: (personId) => loadHistoryPage(personId),

    // O histórico é carregado em páginas por cursor: a primeira página é um
    // listener em tempo real e as seguintes são lidas sob demanda, sem limite
    // definitivo de documentos e sem carregar todo o histórico de uma vez.
    watchPersonHistory(personId) {
      if (!personId) return () => {};
      const existing = historyWatches.get(personId);
      if (existing) {
        existing.references += 1;
        return () => releaseHistory(personId);
      }
      const { db } = services();
      const entry = {
        sessions: [],
        ready: false,
        cursor: null,
        hasMore: false,
        loadedBeyondFirst: false,
        loading: false,
        references: 1,
        generation: 0,
        signature: "",
        unsubscribe: null,
      };
      historyWatches.set(personId, entry);
      histories.set(personId, Object.freeze([]));
      entry.unsubscribe = onSnapshot(query(
        collection(db, SESSIONS),
        where("personId", "==", personId),
        orderBy("startedAt", "desc"),
        limit(HISTORY_PAGE_SIZE),
      ), { includeMetadataChanges: true }, (result) => {
        // Uma resposta inicial do cache não confirma que a pessoa não tem sessões.
        if (!entry.ready && result.metadata.fromCache) return;
        entry.ready = true;
        entry.sessions = mergeSessions(
          entry.sessions,
          result.docs.map((document) => mapSession(document.id, document.data())),
        );
        if (!entry.loadedBeyondFirst) {
          entry.hasMore = result.size === HISTORY_PAGE_SIZE;
          if (result.docs.length > 0) entry.cursor = result.docs[result.docs.length - 1];
        }
        histories.set(personId, Object.freeze(entry.sessions));
        historyErrors.delete(personId);
        const signature = historySignature(entry.sessions);
        notify();
        // Os totais são recalculados a partir do histórico completo sempre que o
        // conjunto de sessões (ou o estado delas) muda, nunca a partir da página.
        if (signature !== entry.signature) {
          entry.signature = signature;
          refreshPersonTotals(personId, entry);
        }
      }, (error) => {
        historyErrors.set(personId, sessionQueryErrorMessage(error));
        notify();
      });
      refreshPersonTotals(personId, entry);
      return () => releaseHistory(personId);
    },

    findPersonByIdentifier(value) {
      const identifier = normalizeIdentifier(value);
      if (!isRegistration(identifier) && !isVisitorCode(identifier)) {
        throw new LabOperationError("Informe uma matrícula numérica ou um código de visitante no formato VIS-0001.");
      }
      return guarded(async () => {
        const { db } = services();
        const keyId = `${isRegistration(identifier) ? "student" : "visitor"}_${identifier}`;
        const key = await getDocFromServer(doc(db, PERSON_KEYS, keyId));
        if (!key.exists()) return null;
        const result = await getDocFromServer(doc(db, PEOPLE, key.data().personId));
        if (!result.exists() || result.data().active === false) return null;
        return mapPerson(result.id, result.data());
      });
    },

    createPerson(input) {
      const { type, draft } = validateDraft(input);
      if (type === "student" && isRegistrationTaken(draft.registration)) {
        throw new PersonValidationError({ registration: "Esta matrícula já está cadastrada." });
      }
      return guarded(async () => {
        const { db } = services();
        const uid = currentUid();
        const created = type === "student"
          ? await createStudent(draft, uid, db)
          : await createVisitor(draft, uid, db);
        return mapPerson(created.personId, { ...created.record, createdAt: Date.now(), updatedAt: Date.now() });
      });
    },

    updatePerson(personId, input) {
      return guarded(async () => {
        const { db } = services();
        const uid = currentUid();
        return runTransaction(db, async (transaction) => {
          const personRef = doc(db, PEOPLE, personId);
          const stored = await transaction.get(personRef);
          if (!stored.exists()) throw new LabOperationError("Pessoa não encontrada no cadastro.");
          const current = stored.data();
          const { type, draft } = validateDraft({ ...current, ...input, type: current.type });
          let keyUpdate = null;
          if (type === "student" && draft.registration !== current.registration) {
            const newKeyRef = doc(db, PERSON_KEYS, `student_${draft.registration}`);
            const existingKey = await transaction.get(newKeyRef);
            if (existingKey.exists()) {
              throw new PersonValidationError({ registration: "Esta matrícula já está cadastrada." });
            }
            keyUpdate = {
              newKeyRef,
              oldKeyRef: doc(db, PERSON_KEYS, `student_${current.registration}`),
            };
          }
          const changes = {
            name: draft.name,
            nameNormalized: draft.nameNormalized,
            ...(type === "student" && {
              registration: draft.registration,
              course: draft.course,
              academicPeriod: Number(draft.academicPeriod),
              courseShift: draft.courseShift,
            }),
            updatedAt: serverTimestamp(),
            updatedBy: uid,
          };
          transaction.update(personRef, changes);
          if (keyUpdate) {
            transaction.set(keyUpdate.newKeyRef, {
              personId, kind: "student", identifier: draft.registration, createdAt: serverTimestamp(),
            });
            transaction.delete(keyUpdate.oldKeyRef);
          }
          return mapPerson(personId, { ...current, ...changes, updatedAt: Date.now() });
        });
      });
    },

    startSession(computerId, personId) {
      return guarded(async () => {
        const { db } = services();
        const uid = currentUid();
        return runTransaction(db, async (transaction) => {
          const computerRef = doc(db, COMPUTERS, computerId);
          const personRef = doc(db, PEOPLE, personId);
          const activeRef = doc(db, ACTIVE_PERSONS, personId);
          const [computerSnapshot, personSnapshot, activeSnapshot] = await Promise.all([
            transaction.get(computerRef),
            transaction.get(personRef),
            transaction.get(activeRef),
          ]);
          if (!computerSnapshot.exists()) throw new LabOperationError("Computador não encontrado.");
          const computer = computerSnapshot.data();
          validateSessionStart({ status: computer.status });
          if (!personSnapshot.exists() || personSnapshot.data().active === false) {
            throw new LabOperationError("Pessoa não encontrada no cadastro.");
          }
          if (activeSnapshot.exists()) {
            throw new LabOperationError("Esta pessoa já possui uma sessão ativa.");
          }
          const person = personSnapshot.data();
          const sessionRef = doc(collection(db, SESSIONS));
          const now = serverTimestamp();
          transaction.set(sessionRef, {
            personId,
            personName: person.name,
            personIdentifier: person.registration ?? person.visitorCode,
            personAcademicSnapshot: {
              type: person.type,
              course: person.course ?? null,
              academicPeriod: person.academicPeriod ?? null,
              courseShift: person.courseShift ?? null,
            },
            labId: computer.labId,
            computerId,
            pcNumber: computer.pcNumber,
            status: "active",
            startedAt: now,
            endedAt: null,
            startedBy: uid,
            endedBy: null,
            createdAt: now,
            updatedAt: now,
          });
          transaction.update(computerRef, {
            status: "occupied",
            activeSessionId: sessionRef.id,
            updatedAt: now,
            updatedBy: uid,
          });
          transaction.set(activeRef, {
            personId,
            sessionId: sessionRef.id,
            computerId,
            startedAt: now,
          });
          transaction.update(personRef, {
            lastAccessAt: now,
            lastLabId: computer.labId,
            lastPcNumber: computer.pcNumber,
            lastSessionId: sessionRef.id,
            updatedAt: now,
            updatedBy: uid,
          });
          return { id: sessionRef.id };
        });
      });
    },

    endSession(computerId) {
      return guarded(async () => {
        const { db } = services();
        const uid = currentUid();
        const closed = await runTransaction(db, async (transaction) => {
          const computerRef = doc(db, COMPUTERS, computerId);
          const computerSnapshot = await transaction.get(computerRef);
          if (!computerSnapshot.exists()) throw new LabOperationError("Computador não encontrado.");
          const computer = computerSnapshot.data();
          if (!computer.activeSessionId) throw new LabOperationError("Nenhuma sessão foi iniciada neste computador.");
          const sessionRef = doc(db, SESSIONS, computer.activeSessionId);
          const sessionSnapshot = await transaction.get(sessionRef);
          if (!sessionSnapshot.exists() || sessionSnapshot.data().status !== "active") {
            throw new LabOperationError("Nenhuma sessão foi iniciada neste computador.");
          }
          const session = sessionSnapshot.data();
          const activeRef = doc(db, ACTIVE_PERSONS, session.personId);
          const activeSnapshot = await transaction.get(activeRef);
          if (activeSnapshot.exists() && activeSnapshot.data().sessionId !== sessionRef.id) {
            throw new LabOperationError("A sessão ativa desta pessoa não corresponde a este computador.");
          }
          const now = serverTimestamp();
          transaction.update(sessionRef, {
            status: "closed", endedAt: now, endedBy: uid, updatedAt: now,
          });
          transaction.update(computerRef, {
            status: "available", activeSessionId: null, updatedAt: now, updatedBy: uid,
          });
          if (activeSnapshot.exists()) transaction.delete(activeRef);
          return { sessionId: sessionRef.id, personId: session.personId };
        });
        // Não existe segunda escrita: endedAt/startedAt são os dados definitivos e
        // a duração é derivada deles na leitura. Um erro de conexão aqui só pode
        // deixar a sessão ativa (transação não commitada), nunca um total defasado.
        return closed;
      });
    },

    enterMaintenance: (computerId) => setMaintenance(computerId, true),
    exitMaintenance: (computerId) => setMaintenance(computerId, false),
  };

  function mergeSessions(current, incoming) {
    const byId = new Map(current.map((session) => [session.id, session]));
    incoming.forEach((session) => byId.set(session.id, session));
    return [...byId.values()].sort(sortByStart);
  }

  function historySignature(sessions) {
    return sessions.map((session) => `${session.id}:${session.status}`).join("|");
  }

  // Totais de utilização independentes da página carregada: a contagem vem de uma
  // agregação e a soma das durações percorre o histórico da pessoa até o limite operacional.
  function refreshPersonTotals(personId, entry) {
    const generation = entry.generation + 1;
    entry.generation = generation;
    personTotals.set(personId, { status: "loading", count: null, totalSeconds: null, error: "" });
    notify();
    (async () => {
      try {
        const { db } = services();
        const base = query(collection(db, SESSIONS), where("personId", "==", personId));
        const countResult = await getCountFromServer(base);
        const ordered = query(base, orderBy("startedAt", "desc"));
        let totalSeconds = 0;
        let cursor = null;
        let exceedsLimit = false;
        for (let page = 0; page < TOTALS_MAX_PAGES; page += 1) {
          const lastPage = page === TOTALS_MAX_PAGES - 1;
          const remaining = cursor ? query(ordered, startAfter(cursor)) : ordered;
          // Um documento extra na última página distingue o limite exato de uma soma incompleta.
          const result = await getDocsFromServer(query(remaining, limit(TOTALS_PAGE_SIZE + Number(lastPage))));
          if (result.size > TOTALS_PAGE_SIZE) {
            exceedsLimit = true;
            break;
          }
          result.docs.forEach((document) => {
            totalSeconds += closedDurationSeconds(mapSession(document.id, document.data()));
          });
          if (result.size < TOTALS_PAGE_SIZE) break;
          cursor = result.docs[result.docs.length - 1] ?? null;
          if (!cursor) break;
        }
        if (!historyWatches.has(personId) || entry.generation !== generation) return;
        personTotals.set(personId, {
          status: exceedsLimit ? "limit-exceeded" : "ready",
          count: countResult.data().count,
          totalSeconds: exceedsLimit ? null : totalSeconds,
          error: "",
        });
        notify();
      } catch (error) {
        if (!historyWatches.has(personId) || entry.generation !== generation) return;
        personTotals.set(personId, {
          status: "error", count: null, totalSeconds: null, error: sessionQueryErrorMessage(error),
        });
        notify();
      }
    })();
  }

  async function loadHistoryPage(personId) {
    const entry = historyWatches.get(personId);
    if (!entry || entry.loading || !entry.hasMore || !entry.cursor) return;
    entry.loading = true;
    notify();
    try {
      const { db } = services();
      const result = await getDocsFromServer(query(
        collection(db, SESSIONS),
        where("personId", "==", personId),
        orderBy("startedAt", "desc"),
        startAfter(entry.cursor),
        limit(HISTORY_PAGE_SIZE),
      ));
      if (historyWatches.get(personId) !== entry) return;
      entry.sessions = mergeSessions(
        entry.sessions,
        result.docs.map((document) => mapSession(document.id, document.data())),
      );
      entry.loadedBeyondFirst = true;
      entry.hasMore = result.size === HISTORY_PAGE_SIZE;
      if (result.docs.length > 0) entry.cursor = result.docs[result.docs.length - 1];
      histories.set(personId, Object.freeze(entry.sessions));
      historyErrors.delete(personId);
    } catch (error) {
      if (historyWatches.get(personId) === entry) {
        historyErrors.set(personId, sessionQueryErrorMessage(error));
      }
    } finally {
      entry.loading = false;
      if (historyWatches.get(personId) === entry) notify();
    }
  }

  function setMaintenance(computerId, entering) {
    return guarded(async () => {
      const { db } = services();
      const uid = currentUid();
      return runTransaction(db, async (transaction) => {
        const computerRef = doc(db, COMPUTERS, computerId);
        const computerSnapshot = await transaction.get(computerRef);
        if (!computerSnapshot.exists()) throw new LabOperationError("Computador não encontrado.");
        const computer = computerSnapshot.data();
        if (computer.status === "occupied") {
          throw new LabOperationError("Encerre a sessão antes de colocar o computador em manutenção.");
        }
        if (computer.status !== (entering ? "available" : "maintenance")) {
          throw new LabOperationError(entering
            ? "O computador já está em manutenção."
            : "O computador não está em manutenção.");
        }
        const now = serverTimestamp();
        // O ID do evento é gerado pelo SDK e gravado no computador para que as
        // regras liguem atomicamente o evento à transição de estado.
        const eventRef = doc(collection(db, MAINTENANCE_EVENTS));
        transaction.set(eventRef, {
          computerId,
          labId: computer.labId,
          pcNumber: computer.pcNumber,
          action: entering ? "entered" : "exited",
          timestamp: now,
          actorUid: uid,
        });
        transaction.update(computerRef, {
          status: entering ? "maintenance" : "available",
          activeSessionId: null,
          lastMaintenanceEventId: eventRef.id,
          updatedAt: now,
          updatedBy: uid,
        });
      });
    });
  }

  function releaseHistory(personId) {
    const watch = historyWatches.get(personId);
    if (!watch) return;
    watch.references -= 1;
    if (watch.references > 0) return;
    watch.generation += 1;
    watch.unsubscribe?.();
    historyWatches.delete(personId);
    histories.delete(personId);
    historyErrors.delete(personId);
    personTotals.delete(personId);
    notify();
  }
}

// Mantém a lista canônica disponível para o procedimento de inicialização
// administrativa, que nunca deve ser executado automaticamente pelo app.
export const canonicalComputers = Object.freeze(createComputers().map(Object.freeze));
