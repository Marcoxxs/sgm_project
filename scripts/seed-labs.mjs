// Inicialização administrativa dos 39 computadores do SGMLab.
//
// Execução contra o emulador (sem credenciais):
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-sgmlab npm run seed:labs
//
// Execução no projeto real (com Application Default Credentials):
//   gcloud auth application-default login
//   GCLOUD_PROJECT=sgmlab-uespi npm run seed:labs
//
// O script nunca sobrescreve documentos existentes e nunca é chamado pelo app.

import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  canonicalComputerIds, computerSeedData, seedLabComputers,
} from "../src/services/firestore/labSeed.js";

const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT || "demo-sgmlab";
const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const dryRun = process.argv.includes("--dry-run");

const app = getApps().length
  ? getApps()[0]
  : initializeApp(usingEmulator ? { projectId } : { projectId, credential: applicationDefault() });
const db = getFirestore(app);

async function listExistingIds() {
  const snapshot = await db.collection("computers").get();
  return snapshot.docs.map((document) => document.id);
}

async function createComputer(id, data) {
  if (dryRun) {
    console.log(`[dry-run] criaria computers/${id}`, data);
    return;
  }
  try {
    await db.collection("computers").doc(id).create({
      ...data,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    // Outro processo pode ter criado o mesmo documento entre a leitura e a escrita.
    if (error?.code === 6 || error?.code === "already-exists") return;
    throw error;
  }
}

const result = await seedLabComputers({
  listExistingIds,
  createComputer,
  buildData: (computer) => computerSeedData(computer, FieldValue.serverTimestamp()),
});

console.log(`Projeto: ${projectId}${usingEmulator ? " (emulador)" : ""}${dryRun ? " — dry-run" : ""}`);
console.log(`Computadores canônicos: ${result.total}`);
console.log(`Criados: ${result.created.length}${result.created.length ? ` → ${result.created.join(", ")}` : ""}`);
console.log(`Já existentes (preservados): ${result.skipped}`);
console.log(`IDs canônicos esperados: ${canonicalComputerIds.length}`);
