import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { getFirebaseServices } from "./app";
import { firebaseConfiguration } from "./config";

// A coleção monitors é a única fonte de autorização: pertencer ao Firebase Authentication
// não garante acesso ao SGMLab. A criação/ativação é feita por administração confiável.
function observeMonitor(uid, onMonitor, onError) {
  const { db } = getFirebaseServices();
  let serverConfirmed = false;
  const timeout = setTimeout(() => onError({ code: "unavailable" }), 8000);
  let unsubscribe;
  try {
    unsubscribe = onSnapshot(doc(db, "monitors", uid), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {
        if (serverConfirmed) onError({ code: "unavailable" });
        return;
      }
      serverConfirmed = true;
      clearTimeout(timeout);
      onMonitor(snapshot.exists() ? snapshot.data() : null);
    }, (error) => {
      clearTimeout(timeout);
      onError(error);
    });
  } catch (error) {
    clearTimeout(timeout);
    throw error;
  }
  return () => {
    clearTimeout(timeout);
    unsubscribe();
  };
}

export const firebaseAuthService = Object.freeze({
  getConfiguration: () => ({
    configured: firebaseConfiguration.configured,
    missing: firebaseConfiguration.missing,
  }),

  observe(listener) {
    return onAuthStateChanged(getFirebaseServices().auth, listener);
  },

  async signIn(email, password) {
    const { auth } = getFirebaseServices();
    await signInWithEmailAndPassword(auth, email.trim(), password);
  },

  async signOut() {
    const { auth } = getFirebaseServices();
    await signOut(auth);
  },

  observeMonitor,
});
