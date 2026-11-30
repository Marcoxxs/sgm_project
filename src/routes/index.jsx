import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={(
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          )}
        >
          <Route index element={<HomePage repository={repository} />} />
          <Route path="/cadastros" element={<RegistrationPage repository={repository} />} />
          <Route path="/registros" element={<RecordsPage repository={repository} />} />
          <Route path="/dashboard" element={<DashboardPage repository={analyticsRepository} />} />
          <Route path="/anotacoes" element={<NotesPage repository={notesRepository} />} />
          <Route path="/registros/:personId" element={<PersonDetailsPage repository={repository} />} />
          <Route path="/ajuda" element={<HelpPage />} />
          <Route path="/laboratorio" element={<Navigate to="/" replace />} />
          <Route path="*" element={<SectionPage label="Página não encontrada" description="Confira o endereço ou escolha uma seção no menu." />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
