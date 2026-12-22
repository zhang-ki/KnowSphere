import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/AppShell';
import { LoadingSkeleton } from './components/StatusFeedback';
import { AppProvider, type AppProviderProps } from './context/AppContext';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const KnowledgeBaseDetailPage = lazy(() =>
  import('./pages/KnowledgeBaseDetailPage').then((m) => ({ default: m.KnowledgeBaseDetailPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
const OrganizationDetailPage = lazy(() =>
  import('./pages/OrganizationDetailPage').then((m) => ({ default: m.OrganizationDetailPage }))
);
const OrganizationsPage = lazy(() =>
  import('./pages/OrganizationsPage').then((m) => ({ default: m.OrganizationsPage }))
);
const ResourceDetailPage = lazy(() =>
  import('./pages/ResourceDetailPage').then((m) => ({ default: m.ResourceDetailPage }))
);
const SessionDetailPage = lazy(() =>
  import('./pages/SessionDetailPage').then((m) => ({ default: m.SessionDetailPage }))
);
const SessionsPage = lazy(() =>
  import('./pages/SessionsPage').then((m) => ({ default: m.SessionsPage }))
);
const SpaceDetailPage = lazy(() =>
  import('./pages/SpaceDetailPage').then((m) => ({ default: m.SpaceDetailPage }))
);
const SpaceMembersPage = lazy(() =>
  import('./pages/SpaceMembersPage').then((m) => ({ default: m.SpaceMembersPage }))
);
const SpacesPage = lazy(() =>
  import('./pages/SpacesPage').then((m) => ({ default: m.SpacesPage }))
);
const TaskDetailPage = lazy(() =>
  import('./pages/TaskDetailPage').then((m) => ({ default: m.TaskDetailPage }))
);
const TasksPage = lazy(() =>
  import('./pages/TasksPage').then((m) => ({ default: m.TasksPage }))
);

function withRouteSuspense(element: React.ReactElement): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSkeleton label="正在加载页面模块..." rows={2} />}>
      {element}
    </Suspense>
  );
}

export function AppRoutes({ browserLocation }: { browserLocation?: Pick<Location, 'pathname'> }): React.ReactElement {
  return (
    <Routes>
      <Route element={<AppShell browserLocation={browserLocation} />}>
        <Route index element={withRouteSuspense(<DashboardPage />)} />
        <Route path="login" element={<Navigate to="/" replace />} />
        <Route path="organizations" element={withRouteSuspense(<OrganizationsPage />)} />
        <Route
          path="organizations/:organizationId"
          element={withRouteSuspense(<OrganizationDetailPage />)}
        />
        <Route path="spaces" element={withRouteSuspense(<SpacesPage />)} />
        <Route path="spaces/:spaceId" element={withRouteSuspense(<SpaceDetailPage />)} />
        <Route
          path="spaces/:spaceId/members"
          element={withRouteSuspense(<SpaceMembersPage />)}
        />
        <Route
          path="spaces/:spaceId/knowledge-bases/:knowledgeBaseId"
          element={withRouteSuspense(<KnowledgeBaseDetailPage />)}
        />
        <Route
          path="spaces/:spaceId/knowledge-bases/:knowledgeBaseId/resources/:resourceId"
          element={withRouteSuspense(<ResourceDetailPage />)}
        />
        <Route path="spaces/:spaceId/sessions" element={withRouteSuspense(<SessionsPage />)} />
        <Route
          path="spaces/:spaceId/sessions/:sessionId"
          element={withRouteSuspense(<SessionDetailPage />)}
        />
        <Route path="spaces/:spaceId/tasks" element={withRouteSuspense(<TasksPage />)} />
        <Route path="spaces/:spaceId/tasks/:taskId" element={withRouteSuspense(<TaskDetailPage />)} />
        <Route path="*" element={withRouteSuspense(<NotFoundPage />)} />
      </Route>
    </Routes>
  );
}

export function App(props: Omit<AppProviderProps, 'children'>): React.ReactElement {
  return (
    <BrowserRouter>
      <AppProvider {...props}>
        <AppRoutes browserLocation={window.location} />
      </AppProvider>
    </BrowserRouter>
  );
}

export default App;
