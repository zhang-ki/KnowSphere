import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AppShell } from './components/AppShell';
import { AppProvider, type AppProviderProps } from './context/AppContext';
import { DashboardPage } from './pages/DashboardPage';
import { KnowledgeBaseDetailPage } from './pages/KnowledgeBaseDetailPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OrganizationDetailPage } from './pages/OrganizationDetailPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { ResourceDetailPage } from './pages/ResourceDetailPage';
import { SessionDetailPage } from './pages/SessionDetailPage';
import { SessionsPage } from './pages/SessionsPage';
import { SpaceDetailPage } from './pages/SpaceDetailPage';
import { SpaceMembersPage } from './pages/SpaceMembersPage';
import { SpacesPage } from './pages/SpacesPage';
import { TaskDetailPage } from './pages/TaskDetailPage';
import { TasksPage } from './pages/TasksPage';

export function AppRoutes(): React.ReactElement {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="organizations" element={<OrganizationsPage />} />
        <Route path="organizations/:organizationId" element={<OrganizationDetailPage />} />
        <Route path="spaces" element={<SpacesPage />} />
        <Route path="spaces/:spaceId" element={<SpaceDetailPage />} />
        <Route path="spaces/:spaceId/members" element={<SpaceMembersPage />} />
        <Route
          path="spaces/:spaceId/knowledge-bases/:knowledgeBaseId"
          element={<KnowledgeBaseDetailPage />}
        />
        <Route
          path="spaces/:spaceId/knowledge-bases/:knowledgeBaseId/resources/:resourceId"
          element={<ResourceDetailPage />}
        />
        <Route path="spaces/:spaceId/sessions" element={<SessionsPage />} />
        <Route path="spaces/:spaceId/sessions/:sessionId" element={<SessionDetailPage />} />
        <Route path="spaces/:spaceId/tasks" element={<TasksPage />} />
        <Route path="spaces/:spaceId/tasks/:taskId" element={<TaskDetailPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export function App(props: Omit<AppProviderProps, 'children'>): React.ReactElement {
  return (
    <BrowserRouter>
      <AppProvider {...props}>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}

export default App;
