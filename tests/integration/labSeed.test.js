import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { canonicalComputerIds, computerSeedData, seedLabComputers } from "../../src/services/firestore/labSeed";

let adminApp;
let db;
const projectId = process.env.GCLOUD_PROJECT ?? "demo-sgmlab";

beforeAll(() => {
  adminApp = initializeApp({ projectId }, "lab-seed-tests");
  db = getFirestore(adminApp);
});

afterAll(async () => {
  await deleteApp(adminApp);
});

async function clearComputers() {
  const snapshot = await db.collection("computers").get();
  const batch = db.batch();
  snapshot.docs.forEach((document) => batch.delete(document.ref));
  await batch.commit();
}

function adapter() {
  return {
    listExistingIds: async () => (await db.collection("computers").get()).docs.map((document) => document.id),
    createComputer: async (id, data) => {
      await db.collection("computers").doc(id).create({ ...data, updatedAt: FieldValue.serverTimestamp() });
    },
    buildData: (computer) => computerSeedData(computer, FieldValue.serverTimestamp()),
  };
}

beforeEach(clearComputers);

describe("inicialização administrativa dos laboratórios", () => {
  it("cria exatamente os 39 computadores canônicos", async () => {
    const result = await seedLabComputers(adapter());
    expect(result.created).toHaveLength(39);
    expect(result.total).toBe(39);
    expect(canonicalComputerIds).toHaveLength(39);
    expect(canonicalComputerIds).toContain("delta_15");
    expect(canonicalComputerIds).toContain("carnauba_24");

    const snapshot = await db.collection("computers").get();
    expect(snapshot.size).toBe(39);
    const delta = snapshot.docs.filter((document) => document.data().labId === "delta");
    const carnauba = snapshot.docs.filter((document) => document.data().labId === "carnauba");
    expect(delta).toHaveLength(15);
    expect(carnauba).toHaveLength(24);
    expect(snapshot.docs.every((document) => document.data().status === "available")).toBe(true);
  });

  it("é idempotente e não sobrescreve estados, sessões ou manutenção", async () => {
    await seedLabComputers(adapter());
    await db.collection("computers").doc("delta_01").update({
      status: "maintenance",
    });
    await db.collection("computers").doc("delta_02").update({
      status: "occupied",
      activeSessionId: "session-existente",
    });

    const second = await seedLabComputers(adapter());
    expect(second.created).toEqual([]);
    expect(second.skipped).toBe(39);

    const maintenance = await db.collection("computers").doc("delta_01").get();
    const occupied = await db.collection("computers").doc("delta_02").get();
    expect(maintenance.data().status).toBe("maintenance");
    expect(occupied.data()).toMatchObject({ status: "occupied", activeSessionId: "session-existente" });

    const snapshot = await db.collection("computers").get();
    expect(snapshot.size).toBe(39);
  });

  it("não cria computadores fora da configuração física", async () => {
    await seedLabComputers(adapter());
    const snapshot = await db.collection("computers").get();
    expect(snapshot.docs.map((document) => document.id).sort()).toEqual([...canonicalComputerIds].sort());
  });
});
