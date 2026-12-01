import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { AuthProvider } from "./auth/AuthContext";
import AppRoutes from "./routes";
import { firebaseAuthService } from "./services/firebase/authService";
import theme from "./theme";

export default function App({
  repository,
  analyticsRepository,
  notesRepository,
  authService = firebaseAuthService,
}) {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider authService={authService}>
        <AppRoutes repository={repository} analyticsRepository={analyticsRepository} notesRepository={notesRepository} />
      </AuthProvider>
    </ThemeProvider>
  );
}
