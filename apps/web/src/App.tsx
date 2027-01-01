import { SearchPage } from "./features/layout/SearchPage";
import { SupervisionPage } from "./features/admin/SupervisionPage";
import { AbsencesPage } from "./features/history/AbsencesPage";
import { SeasonReportsPage } from "./features/history/SeasonReports";
import { EnrollmentPage } from "./features/admin/EnrollmentPage";
import { MorePage, SettingsPage } from "./features/layout/MorePage";
import { Replacements } from "./features/communications/Replacements";
import { PlannerPage } from "./features/admin/PlannerPage";
import { CommunicationsPage } from "./features/communications/CommunicationsPage";
import { BackupsPage } from "./features/admin/BackupsPage";
import { VersionsPage } from "./features/admin/VersionsPage";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { AuthProvider } from "./features/auth/AuthContext";
import { ChangePasswordPage } from "./features/auth/ChangePasswordPage";
import { RequireAuth } from "./features/auth/guards";
import { LoginPage } from "./features/auth/LoginPage";
import { HelpPage } from "./features/help/HelpPage";
import { InstallPage } from "./features/install/InstallPage";
import { HistoryPage } from "./features/history/HistoryPage";
import { GroupsPage } from "./features/groups/GroupsPage";
import { Layout } from "./features/layout/Layout";
import { CalendarPage } from "./features/admin/CalendarPage";
import { PayrollPage } from "./features/admin/PayrollPage";
import { ClubPage } from "./features/admin/ClubPage";
import { AdminLayout } from "./features/admin/AdminLayout";
import { AuditPage } from "./features/admin/AuditPage";
import { LanesPage } from "./features/admin/LanesPage";
import { MemberFilesPage } from "./features/admin/MemberFilesPage";
import { PlanningPage } from "./features/planning/PlanningPage";
import { SeasonsPage } from "./features/admin/SeasonsPage";
import { UsersPage } from "./features/admin/UsersPage";
import { RollCallPage } from "./features/roll-call/RollCallPage";
import { TrainingsPage } from "./features/trainings/TrainingsPage";
import { TrialsPage } from "./features/trials/TrialsPage";
import { TodayPage } from "./features/today/TodayPage";
import { ProfilePage } from "./features/layout/ProfilePage";

/** Addresses of the versions before 2.40, still in notifications and bookmarks. */
function Moved({ to }: { to: string }) {
  return <Navigate to={to + useLocation().search} replace />;
}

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
            <Route path="groupes/:groupId?" element={<GroupsPage />} />
            <Route path="entrainements" element={<TrainingsPage />} />
            <Route path="essais" element={<TrialsPage />} />
            <Route path="historique" element={<HistoryPage />} />
            <Route path="historique/absences" element={<AbsencesPage />} />
            <Route path="historique/saison" element={<SeasonReportsPage />} />
            <Route path="messages" element={<CommunicationsPage />} />
            <Route path="remplacements" element={<Replacements />} />
            <Route path="recherche" element={<SearchPage />} />
            <Route path="profil/:panel?" element={<ProfilePage />} />
            <Route path="aide" element={<HelpPage />} />
            <Route path="installation" element={<InstallPage />} />
            <Route path="planning" element={<PlanningPage />} />
            <Route path="plus" element={<MorePage />} />
            <Route path="reglages" element={<SettingsPage />} />
            <Route path="exports" element={<Moved to="/historique" />} />
            <Route path="admin/planning" element={<Moved to="/planning" />} />
            <Route path="admin/groupes" element={<Moved to="/groupes" />} />
            <Route path="admin/effectifs" element={<Moved to="/groupes" />} />
            <Route path="admin" element={<AdminLayout />}>
              <Route path="prevision" element={<PlannerPage />} />
              <Route path="lignes" element={<LanesPage />} />
              <Route path="dossiers" element={<MemberFilesPage />} />
              <Route path="entraineurs" element={<UsersPage />} />
              <Route path="inscriptions" element={<EnrollmentPage />} />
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
