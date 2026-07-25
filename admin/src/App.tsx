import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { DashboardLayout } from "./components/DashboardLayout";
import { LoadingPage } from "./components/ui";
import { isAuthenticated } from "./lib/auth";
import { PermRoute, PermRouteAny } from "./lib/permissions";
import { LoginPage } from "./pages/LoginPage";

const OverviewPage = lazy(() => import("./pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const GamesPage = lazy(() => import("./pages/GamesPage").then((m) => ({ default: m.GamesPage })));
const RoomsPage = lazy(() => import("./pages/RoomsPage").then((m) => ({ default: m.RoomsPage })));
const UsersPage = lazy(() => import("./pages/UsersPage").then((m) => ({ default: m.UsersPage })));
const MonitoringPage = lazy(() => import("./pages/MonitoringPage").then((m) => ({ default: m.MonitoringPage })));
const SecurityPage = lazy(() => import("./pages/SecurityPage").then((m) => ({ default: m.SecurityPage })));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const AdminsPage = lazy(() => import("./pages/AdminsPage").then((m) => ({ default: m.AdminsPage })));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));
const ActivityLogsPage = lazy(() => import("./pages/ActivityLogsPage").then((m) => ({ default: m.ActivityLogsPage })));
const HistoryPage = lazy(() => import("./pages/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const RegistrationReportPage = lazy(() =>
  import("./pages/RegistrationReportPage").then((m) => ({ default: m.RegistrationReportPage }))
);
const SmsGatewayPage = lazy(() => import("./pages/SmsGatewayPage").then((m) => ({ default: m.SmsGatewayPage })));
const VoiceEditorPage = lazy(() => import("./pages/VoiceEditorPage").then((m) => ({ default: m.VoiceEditorPage })));
const EditorPage = lazy(() => import("./pages/EditorPage").then((m) => ({ default: m.EditorPage })));
const MessagingPage = lazy(() => import("./pages/MessagingPage").then((m) => ({ default: m.MessagingPage })));
const BotManagementPage = lazy(() => import("./pages/BotManagementPage").then((m) => ({ default: m.BotManagementPage })));

function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!isAuthenticated()) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Page({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<LoadingPage />}>{children}</Suspense>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <DashboardLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Page><PermRoute permission="*.read"><OverviewPage /></PermRoute></Page>} />
        <Route path="monitoring" element={<Page><PermRoute permission="monitor.read"><MonitoringPage /></PermRoute></Page>} />
        <Route path="games" element={<Page><PermRoute permission="games.read"><GamesPage /></PermRoute></Page>} />
        <Route path="rooms" element={<Page><PermRoute permission="rooms.read"><RoomsPage /></PermRoute></Page>} />
        <Route path="users" element={<Page><PermRoute permission="users.read"><UsersPage /></PermRoute></Page>} />
        <Route path="registrations" element={<Page><PermRoute permission="users.read"><RegistrationReportPage /></PermRoute></Page>} />
        <Route path="wallet" element={<Navigate to="/analytics?tab=deposits" replace />} />
        <Route path="history" element={<Page><PermRoute permission="games.read"><HistoryPage /></PermRoute></Page>} />
        <Route path="security" element={<Page><PermRoute permission="*.read"><SecurityPage /></PermRoute></Page>} />
        <Route
          path="analytics"
          element={
            <Page>
              <PermRouteAny permissions={["analytics.read", "wallet.read"]}>
                <AnalyticsPage />
              </PermRouteAny>
            </Page>
          }
        />
        <Route path="sms-gateway" element={<Page><PermRoute permission="wallet.read"><SmsGatewayPage /></PermRoute></Page>} />
        <Route path="voice-editor" element={<Page><PermRoute permission="games.read"><VoiceEditorPage /></PermRoute></Page>} />
        <Route path="editor" element={<Page><PermRoute permission="*.read"><EditorPage /></PermRoute></Page>} />
        <Route path="messaging" element={<Page><PermRoute permission="broadcast.read"><MessagingPage /></PermRoute></Page>} />
        <Route path="bots" element={<Page><PermRoute permission="games.read"><BotManagementPage /></PermRoute></Page>} />
        <Route path="broadcasts" element={<Navigate to="/messaging?tab=campaigns" replace />} />
        <Route path="bot-messages" element={<Navigate to="/messaging?tab=templates" replace />} />
        <Route path="notifications" element={<Page><PermRoute permission="*.read"><NotificationsPage /></PermRoute></Page>} />
        <Route path="activity" element={<Page><PermRoute permission="*.read"><ActivityLogsPage /></PermRoute></Page>} />
        <Route path="settings" element={<Page><PermRoute permission="*.read"><SettingsPage /></PermRoute></Page>} />
        <Route path="admins" element={<Page><PermRoute permission="*.read"><AdminsPage /></PermRoute></Page>} />
        <Route path="profile" element={<Page><ProfilePage /></Page>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
