import { SearchPage } from "./features/layout/SearchPage";
import { SupervisionPage } from "./features/admin/SupervisionPage";
import { DelegatedRosterPage } from "./features/admin/DelegatedRosterPage";
import { CoachPlanning } from "./features/today/CoachPlanning";
import { PlannerPage } from "./features/admin/PlannerPage";
import { CommunicationsPage } from "./features/communications/CommunicationsPage";
import { BackupsPage } from "./features/admin/BackupsPage";
import { VersionsPage } from "./features/admin/VersionsPage";
import { Navigate, Route, Routes } from "react-router";
import { AuthProvider } from "./features/auth/AuthContext";
import { ChangePasswordPage } from "./features/auth/ChangePasswordPage";
import { RequireAuth } from "./features/auth/guards";
import { LoginPage } from "./features/auth/LoginPage";
import { HelpPage } from "./features/help/HelpPage";
import { InstallPage } from "./features/install/InstallPage";
import { ExportsPage } from "./features/exports/ExportsPage";
import { HistoryPage } from "./features/history/HistoryPage";
import { GroupDetailPage } from "./features/groups/GroupDetailPage";
import { GroupsPage } from "./features/groups/GroupsPage";
import { Layout } from "./features/layout/Layout";
import { CalendarPage } from "./features/admin/CalendarPage";
import { PayrollPage } from "./features/admin/PayrollPage";
import { ClubPage } from "./features/admin/ClubPage";
import { AdminLayout } from "./features/admin/AdminLayout";
import { AuditPage } from "./features/admin/AuditPage";
import { DashboardPage } from "./features/admin/DashboardPage";
import { GroupsAdminPage } from "./features/admin/GroupsAdminPage";
import { LanesPage } from "./features/admin/LanesPage";
import { MemberFilesPage } from "./features/admin/MemberFilesPage";
import { PlanningPage } from "./features/admin/PlanningPage";
import { SeasonsPage } from "./features/admin/SeasonsPage";
import { UsersPage } from "./features/admin/UsersPage";
import { RollCallPage } from "./features/roll-call/RollCallPage";
import { TrainingsPage } from "./features/trainings/TrainingsPage";
import { TrialsPage } from "./features/trials/TrialsPage";
import { TodayPage } from "./features/today/TodayPage";
import { ProfilePage } from "./features/layout/ProfilePage";

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/connexion" element={<LoginPage />} />
        <Route element={<RequireAuth allowPasswordChange />}>
          <Route path="/mot-de-passe" element={<ChangePasswordPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route element={<Layout />}>
            <Route index element={<TodayPage />} />
            <Route path="appel/:sessionId" element={<RollCallPage />} />
            <Route path="groupes" element={<GroupsPage />} />
            <Route path="groupes/:groupId" element={<GroupDetailPage />} />
            <Route path="entrainements" element={<TrainingsPage />} />
            <Route path="essais" element={<TrialsPage />} />
            <Route path="historique" element={<HistoryPage />} />
            <Route path="messages" element={<CommunicationsPage />} />
            <Route path="exports" element={<ExportsPage />} />
            <Route path="recherche" element={<SearchPage />} />
            <Route path="profil" element={<ProfilePage />} />
            <Route path="aide" element={<HelpPage />} />
            <Route path="installation" element={<InstallPage />} />
            <Route path="planning" element={<CoachPlanning />} />
            <Route path="admin" element={<AdminLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="prevision" element={<PlannerPage />} />
              <Route path="planning" element={<PlanningPage />} />
              <Route path="lignes" element={<LanesPage />} />
              <Route path="dossiers" element={<MemberFilesPage />} />
              <Route path="effectifs" element={<DelegatedRosterPage />} />
              <Route path="entraineurs" element={<UsersPage />} />
              <Route path="groupes" element={<GroupsAdminPage />} />
              <Route path="saisons" element={<SeasonsPage />} />
              <Route path="fermetures" element={<CalendarPage key="closures" />} />
              <Route path="alertes" element={<CalendarPage key="alerts" alerts />} />
              <Route path="tresorerie" element={<PayrollPage />} />
              <Route path="club" element={<ClubPage />} />
              <Route path="sauvegardes" element={<BackupsPage />} />
              <Route path="versions" element={<VersionsPage />} />
              <Route path="supervision" element={<SupervisionPage />} />
              <Route path="journal" element={<AuditPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
