import { useMemo } from "react";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { AuthProvider } from "./auth/AuthContext";
import AppRoutes from "./routes";
import { firebaseAuthService } from "./services/firebase/authService";
import { firebaseConfiguration } from "./services/firebase/config";
import { createFirestoreLabRepository } from "./services/repositories/firestoreLabRepository";
import theme from "./theme";

export default function App({
  repository,
  analyticsRepository,
  notesRepository,
  authService = firebaseAuthService,
}) {
  // Em produção a persistência é sempre o Cloud Firestore. O repositório em
  // memória existe apenas para testes e nunca é usado como fallback silencioso.
  const firestoreRepository = useMemo(() => {
    if (repository || !firebaseConfiguration.configured) return null;
    return createFirestoreLabRepository();
  }, [repository]);
  const activeRepository = repository ?? firestoreRepository;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider authService={authService}>
        <AppRoutes repository={activeRepository} analyticsRepository={analyticsRepository} notesRepository={notesRepository} />
      </AuthProvider>
    </ThemeProvider>
  );
}
