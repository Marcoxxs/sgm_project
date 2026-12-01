import { useMemo } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { createFirestoreLabRepository } from "../services/repositories/firestoreLabRepository";
import RequireAuth from "../auth/RequireAuth";
import AppLayout from "../components/AppLayout";
import DashboardPage from "../pages/DashboardPage";
import HelpPage from "../pages/HelpPage";
import LoginPage from "../pages/LoginPage";
import NotesPage from "../pages/NotesPage";
import PersonDetailsPage from "../pages/PersonDetailsPage";
import RecordsPage from "../pages/RecordsPage";
import RegistrationPage from "../pages/RegistrationPage";
import HomePage from "../pages/HomePage";
import SectionPage from "../pages/SectionPage";

export default function AppRoutes({ repository, analyticsRepository, notesRepository }) {
  const { status, user } = useAuth();
  const monitorId = status === "authorized" ? user.uid : null;
  // Cada sessão autorizada tem seu próprio estado operacional em memória.
  const activeRepository = useMemo(() => {
    return repository ?? (monitorId ? createFirestoreLabRepository() : null);
  }, [repository, monitorId]);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={(
            <RequireAuth>
              <AppLayout key={monitorId} />
            </RequireAuth>
          )}
        >
          <Route index element={<HomePage repository={activeRepository} />} />
          <Route path="/cadastros" element={<RegistrationPage repository={activeRepository} />} />
          <Route path="/registros" element={<RecordsPage repository={activeRepository} />} />
          <Route path="/dashboard" element={<DashboardPage repository={analyticsRepository} />} />
          <Route path="/anotacoes" element={<NotesPage repository={notesRepository} />} />
          <Route path="/registros/:personId" element={<PersonDetailsPage repository={activeRepository} />} />
          <Route path="/ajuda" element={<HelpPage />} />
          <Route path="/laboratorio" element={<Navigate to="/" replace />} />
          <Route path="*" element={<SectionPage label="Página não encontrada" description="Confira o endereço ou escolha uma seção no menu." />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
