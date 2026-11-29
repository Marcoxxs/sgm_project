import {
  collection, getDocsFromServer, limit, orderBy, query, startAfter, Timestamp, where,
} from "firebase/firestore";
import { prepareAnalyticsFilters } from "../../domain/analytics/calendar";
import { calculateSessionAnalytics } from "../../domain/analytics/sessionAnalytics";
import { getFirebaseServices } from "../firebase/app";

const DEFAULT_PAGE_SIZE = 250;
const DEFAULT_MAX_SESSIONS = 15_000;

function sessionData(document) {
  const { personId, labId, pcNumber, status, startedAt, endedAt, personAcademicSnapshot } = document.data();
  return {
    id: document.id, personId, labId, pcNumber, status,
    startedAt: startedAt instanceof Timestamp ? startedAt.toMillis() : null,
    endedAt: endedAt instanceof Timestamp ? endedAt.toMillis() : null,
    personAcademicSnapshot: { type: personAcademicSnapshot?.type, course: personAcademicSnapshot?.course },
  };
}

async function readSessions(db, filters, pageSize, maxSessions) {
  const sessions = collection(db, "sessions");
  const start = Timestamp.fromMillis(filters.start);
  const end = Timestamp.fromMillis(filters.end);
  const queries = [
    query(sessions, where("startedAt", ">=", start), where("startedAt", "<", end), orderBy("startedAt")),
    query(sessions, where("endedAt", ">", start), where("startedAt", "<", start),
      orderBy("endedAt"), orderBy("startedAt")),
  ];

  const records = [];
  for (const base of queries) {
    let cursor = null;
    for (;;) {
      // A leitura de um documento adicional distingue o limite exato do truncamento.
      const size = Math.min(pageSize, maxSessions - records.length + 1);
      const page = await getDocsFromServer(query(base, ...(cursor ? [startAfter(cursor)] : []), limit(size)));
      if (records.length + page.size > maxSessions) return null;
      records.push(...page.docs.map(sessionData));
      if (page.size < size) break;
      cursor = page.docs.at(-1);
    }
  }
  return records;
}

export function createFirestoreAnalyticsRepository({
  firestore, calendar, pageSize = DEFAULT_PAGE_SIZE, maxSessions = DEFAULT_MAX_SESSIONS,
} = {}) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > DEFAULT_PAGE_SIZE ||
      !Number.isSafeInteger(maxSessions) || maxSessions < 1 || maxSessions > DEFAULT_MAX_SESSIONS) {
    throw new RangeError("Informe limites de paginação analítica válidos.");
  }

  return {
    async load(filters, { onStateChange } = {}) {
      onStateChange?.({ status: "loading" });
      let result;
      try {
        const prepared = prepareAnalyticsFilters(filters, calendar);
        const records = await readSessions(firestore ?? getFirebaseServices().db, prepared, pageSize, maxSessions);
        if (records === null) {
          result = { status: "incomplete", maxSessions };
        } else {
          const analytics = calculateSessionAnalytics(records, prepared);
          result = { status: analytics.accessCount || analytics.durationSessionCount ? "ready" : "empty", analytics };
        }
      } catch (error) {
        result = error instanceof RangeError
          ? { status: "error", code: "invalid-filters", message: error.message }
          : { status: "error", code: error?.code ?? "unknown" };
      }
      onStateChange?.(result);
      return result;
    },
  };
}
