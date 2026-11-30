import { collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, startAfter } from "firebase/firestore";
import { NoteOperationError, validateNote } from "../../domain/notes/notes";
import { getFirebaseServices } from "../firebase/app";

const PAGE_SIZE = 20;

function mapNote(document) {
  const { title, body, color, authorUid, authorDisplayName, createdAt, updatedAt } = document.data();
  return {
    id: document.id, title, body, color, authorUid, authorDisplayName,
    createdAt: createdAt.toMillis(),
    edited: !updatedAt.isEqual(createdAt),
    version: updatedAt,
  };
}

function validDraft(input) {
  const { draft, errors } = validateNote(input);
  const firstError = Object.values(errors)[0];
  if (firstError) throw new NoteOperationError(firstError);
  return draft;
}

export function createFirestoreNotesRepository({ firestore, auth } = {}) {
  const database = () => firestore ?? getFirebaseServices().db;
  const notes = () => collection(database(), "notes");

  function activeUid() {
    const uid = (auth ?? getFirebaseServices().auth).currentUser?.uid;
    if (!uid) throw new NoteOperationError("Entre novamente como monitor para continuar.");
    return uid;
  }

  async function changeNote(note, write) {
    const uid = activeUid();
    const reference = doc(notes(), note.id);
    await runTransaction(database(), async (transaction) => {
      const current = await transaction.get(reference);
      if (!current.exists()) throw new NoteOperationError("A anotação já foi removida.");
      const { authorUid, updatedAt } = current.data();
      if (authorUid !== uid) throw new NoteOperationError("Somente o autor pode alterar ou excluir esta anotação.");
      if (!updatedAt.isEqual(note.version)) {
        throw new NoteOperationError("A anotação mudou em outra sessão. Feche esta janela e abra a versão atualizada.");
      }
      write(transaction, reference);
    });
  }

  return {
    watchPage(cursor, onPage, onError) {
      const constraints = [orderBy("createdAt", "desc"), ...(cursor ? [startAfter(cursor)] : []), limit(PAGE_SIZE + 1)];
      return onSnapshot(query(notes(), ...constraints), { includeMetadataChanges: true }, (snapshot) => {
        // O cache inicial e as escritas pendentes não confirmam a lista nem o cursor.
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const documents = snapshot.docs.slice(0, PAGE_SIZE);
        try {
          onPage({
            notes: documents.map(mapNote),
            nextCursor: snapshot.size > PAGE_SIZE ? documents.at(-1) : null,
          });
        } catch (error) {
          onError(error);
        }
      }, onError);
    },

    async create(input) {
      const draft = validDraft(input);
      const uid = activeUid();
      const db = database();
      const reference = doc(notes());
      await runTransaction(db, async (transaction) => {
        const monitor = await transaction.get(doc(db, "monitors", uid));
        const { active, name } = monitor.data() ?? {};
        if (active !== true || typeof name !== "string" || !name.trim()) {
          throw new NoteOperationError("Seu cadastro de monitor ativo precisa ter um nome para publicar anotações.");
        }
        transaction.set(reference, {
          ...draft, authorUid: uid, authorDisplayName: name,
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
      });
      return reference.id;
    },

    async update(note, input) {
      const draft = validDraft(input);
      await changeNote(note, (transaction, reference) => {
        transaction.update(reference, { ...draft, updatedAt: serverTimestamp() });
      });
    },

    async remove(note) {
      await changeNote(note, (transaction, reference) => transaction.delete(reference));
    },
  };
}
