import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch,
} from "firebase/firestore";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFirestoreNotesRepository } from "../../src/services/repositories/firestoreNotesRepository";

const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const author = "notes-author";
const reader = "notes-reader";
const inactive = "notes-inactive";
const authorName = "Monitora Autora";
const noteDraft = { title: "Plantão", body: "Manter o laboratório organizado.", color: "white" };
let environment;
const listeners = [];

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: process.env.GCLOUD_PROJECT ?? "demo-sgmlab",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host, port: Number(port) },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "monitors", author), { name: authorName, active: true });
    batch.set(doc(db, "monitors", reader), { name: "Monitor Leitor", active: true });
    batch.set(doc(db, "monitors", inactive), { name: "Monitor Inativo", active: false });
    batch.set(doc(db, "monitors", "notes-blank-name"), { name: " \u00a0 ", active: true });
    await batch.commit();
  });
});

afterEach(() => listeners.splice(0).forEach((unsubscribe) => unsubscribe()));

afterAll(async () => {
  await environment?.cleanup();
});

function dbFor(uid) {
  return uid ? environment.authenticatedContext(uid).firestore() : environment.unauthenticatedContext().firestore();
}

function noteData(overrides = {}) {
  return { ...noteDraft, authorUid: author, authorDisplayName: authorName,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...overrides };
}

function repositoryFor(uid) {
  return createFirestoreNotesRepository({ firestore: dbFor(uid), auth: { currentUser: { uid } } });
}

function watch(repository, cursor = null) {
  const state = { value: null, error: null };
  const unsubscribe = repository.watchPage(cursor, (page) => { state.value = page; }, (error) => { state.error = error; });
  listeners.push(unsubscribe);
  return { state, unsubscribe };
}

describe("regras do mural", () => {
  it("permite ao monitor ativo criar e compartilhar a nota com outro monitor ativo", async () => {
    const db = dbFor(author);
    const reference = doc(db, "notes", "shared");
    await assertSucceeds(setDoc(reference, noteData({ title: "A".repeat(100), body: "B".repeat(2000), color: "lilac" })));
    const otherDb = dbFor(reader);
    await assertSucceeds(getDoc(doc(otherDb, "notes", "shared")));
    const page = await assertSucceeds(getDocs(query(collection(otherDb, "notes"), limit(21))));
    expect(page.size).toBe(1);
    await assertFails(getDocs(collection(otherDb, "notes")));
    await assertFails(getDocs(query(collection(otherDb, "notes"), limit(22))));
  });

  it("valida caracteres Unicode nos limites", async () => {
    const db = dbFor(author);
    await assertSucceeds(setDoc(doc(db, "notes", "accented"),
      noteData({ title: "é".repeat(100), body: "á".repeat(2000) })));
    await assertSucceeds(setDoc(doc(db, "notes", "emoji"),
      noteData({ title: "🙂".repeat(100) })));
    await assertFails(setDoc(doc(db, "notes", "too-many-emoji"),
      noteData({ title: "🙂".repeat(101) })));
  });

  it.each([null, inactive, "notes-without-monitor"])("nega leituras e escritas ao usuário %s", async (uid) => {
    await assertSucceeds(setDoc(doc(dbFor(author), "notes", "protected"), noteData()));
    const db = dbFor(uid);
    const reference = doc(db, "notes", "protected");
    await assertFails(getDoc(reference));
    await assertFails(getDocs(query(collection(db, "notes"), limit(21))));
    await assertFails(setDoc(doc(db, "notes", "new"), noteData({ authorUid: uid })));
    await assertFails(updateDoc(reference, { title: "Alteração", updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(reference));
  });

  it("rejeita edição e exclusão de outro monitor ativo", async () => {
    await assertSucceeds(setDoc(doc(dbFor(author), "notes", "owned"), noteData()));
    const other = doc(dbFor(reader), "notes", "owned");
    await assertFails(updateDoc(other, { title: "Alteração", updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(other));
  });

  it.each([
    ["uid falsificado", { authorUid: reader }],
    ["nome falsificado", { authorDisplayName: "Outro nome" }],
    ["título vazio", { title: "" }],
    ["título com apenas espaços", { title: "\u00a0\t" }],
    ["conteúdo vazio", { body: "" }],
    ["conteúdo com apenas espaços", { body: " \n\t " }],
    ["espaços nas extremidades", { body: " Conteúdo" }],
    ["título longo", { title: "T".repeat(101) }],
    ["conteúdo longo", { body: "B".repeat(2001) }],
    ["título com tipo incorreto", { title: 123 }],
    ["conteúdo com tipo incorreto", { body: ["texto"] }],
    ["cor arbitrária", { color: "#FFF4CC" }],
    ["cor com tipo incorreto", { color: 5 }],
    ["campo extra", { authorEmail: "teste@example.test" }],
    ["criação arbitrária", { createdAt: Timestamp.fromMillis(1) }],
    ["atualização arbitrária", { updatedAt: Timestamp.fromMillis(1) }],
  ])("rejeita criação com %s", async (_, overrides) => {
    const reference = doc(dbFor(author), "notes", "invalid");
    await assertFails(setDoc(reference, noteData(overrides)));
  });

  it("exige um nome não vazio mesmo quando coincide com o cadastro", async () => {
    const reference = doc(dbFor("notes-blank-name"), "notes", "invalid-name");
    await assertFails(setDoc(reference, noteData({ authorUid: "notes-blank-name", authorDisplayName: " \u00a0 " })));
  });

  it("exige todos os campos do documento", async () => {
    const incomplete = noteData();
    delete incomplete.color;
    await assertFails(setDoc(doc(dbFor(author), "notes", "incomplete"), incomplete));
  });

  it("permite alterações pelo autor e protege nomes, criação, limites e atualização", async () => {
    const reference = doc(dbFor(author), "notes", "owner-edit");
    await assertSucceeds(setDoc(reference, noteData()));
    const update = { title: "Plantão revisado", body: "Linha um\nLinha dois", color: "pink", updatedAt: serverTimestamp() };
    for (const invalid of [
      { authorUid: reader }, { authorDisplayName: "Nome alterado" }, { createdAt: serverTimestamp() },
      { updatedAt: Timestamp.fromMillis(1) }, { body: "\t" }, { title: "A".repeat(101) },
      { color: "red" }, { priority: 1 },
    ]) {
      await assertFails(updateDoc(reference, { ...update, ...invalid }));
    }
    await assertFails(updateDoc(reference, { title: "Sem timestamp" }));
    await assertSucceeds(updateDoc(reference, update));
    await assertSucceeds(deleteDoc(reference));
  });
});

describe("repositório de anotações", () => {
  it("sincroniza criação, edição e exclusão entre dois monitores e preserva autoria e criação", async () => {
    const first = repositoryFor(author);
    const second = repositoryFor(reader);
    const own = watch(first);
    const other = watch(second);
    await vi.waitFor(() => expect(other.state.value?.notes).toEqual([]), { timeout: 5000 });

    const id = await first.create({ title: "  Recado  ", body: "  Linha um\nLinha dois  ", color: "yellow" });
    await vi.waitFor(() => {
      expect(own.state.value?.notes[0]?.id).toBe(id);
      expect(other.state.value?.notes[0]?.id).toBe(id);
    }, { timeout: 5000 });
    const original = own.state.value.notes[0];
    expect(original).toMatchObject({
      id, title: "Recado", body: "Linha um\nLinha dois", color: "yellow",
      authorUid: author, authorDisplayName: authorName, edited: false,
    });
    await expect(second.update(original, noteDraft)).rejects.toThrow(/Somente o autor/);
    await expect(second.remove(original)).rejects.toThrow(/Somente o autor/);

    await environment.withSecurityRulesDisabled((context) =>
      updateDoc(doc(context.firestore(), "monitors", author), { name: "Nome novo" }));
    await first.update(original, { ...noteDraft, title: "Recado atualizado", color: "green" });
    await vi.waitFor(() => expect(other.state.value?.notes[0]?.title).toBe("Recado atualizado"), { timeout: 5000 });
    const edited = other.state.value.notes[0];
    expect(edited).toMatchObject({ id, authorUid: author, authorDisplayName: authorName, edited: true, createdAt: original.createdAt });
    await expect(first.update(original, noteDraft)).rejects.toThrow(/mudou em outra sessão/);
    await expect(first.remove(original)).rejects.toThrow(/mudou em outra sessão/);

    await first.remove(edited);
    await vi.waitFor(() => expect(other.state.value?.notes).toEqual([]), { timeout: 5000 });
    expect(other.state.error).toBeNull();
  });

  it("limita e ordena páginas por criação, inclusive quando há timestamps iguais", async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const batch = writeBatch(db);
      for (let index = 0; index < 23; index += 1) {
        const timestamp = Timestamp.fromMillis(index < 2 ? 1000 : 2000);
        batch.set(doc(db, "notes", `note-${String(index).padStart(2, "0")}`),
          noteData({ createdAt: timestamp, updatedAt: timestamp }));
      }
      await batch.commit();
    });

    const repository = repositoryFor(reader);
    const first = watch(repository);
    await vi.waitFor(() => expect(first.state.value?.notes).toHaveLength(20), { timeout: 5000 });
    const recent = first.state.value;
    expect(recent.notes[0].id).toBe("note-22");
    expect(recent.notes.at(-1).id).toBe("note-03");
    expect(recent.nextCursor).toBeTruthy();

    first.unsubscribe();
    const second = watch(repository, recent.nextCursor);
    await vi.waitFor(() => expect(second.state.value?.notes).toHaveLength(3), { timeout: 5000 });
    expect(second.state.value.notes.map(({ id }) => id)).toEqual(["note-02", "note-01", "note-00"]);
    expect(second.state.value.nextCursor).toBeNull();
  });
});
