import React, { lazy } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';

import AppLayout from '@/shared/layouts/AppLayout';
import PublicLayout from '@/shared/layouts/PublicLayout';
import AccountSettingsLayout from '@/shared/layouts/AccountSettingsLayout';
import { GuestRoute, ProtectedRoute, RoleGuard, CapabilityGuard, ContractStatusGuard, PasswordCallbackPage, AuthCallbackPage } from './guards';
import {
  AccessDeniedPage,
  NotFoundPage,
  ServerErrorPage,
  ServiceUnavailablePage,
  SessionExpiredPage,
} from '@/shared/pages';
import { ErrorBoundaryFallback } from '@/shared/ui/error';

function lazyNamed<K extends string, T extends Record<K, React.ComponentType<any>>>(
  loader: () => Promise<T>,
  exportName: K,
) {
  return lazy(() => loader().then((mod) => ({ default: mod[exportName] })));
}

// Feature Modules (lazy-loaded per route)
const NotificationsPage = lazyNamed(() => import('@/features/notifications/pages/NotificationsPage'), 'NotificationsPage');
const LandingPage = lazyNamed(() => import('@/features/auth'), 'LandingPage');
const RegisterPage = lazyNamed(() => import('@/features/auth'), 'RegisterPage');
const LoginPage = lazyNamed(() => import('@/features/auth'), 'LoginPage');
const PasswordRecoveryPage = lazyNamed(() => import('@/features/auth'), 'PasswordRecoveryPage');
const FaqPage = lazyNamed(() => import('@/features/auth'), 'FaqPage');
const ContactPage = lazyNamed(() => import('@/features/auth'), 'ContactPage');
const ResetPasswordPage = lazyNamed(() => import('@/features/auth'), 'ResetPasswordPage');
const VerifyEmailPage = lazyNamed(() => import('@/features/auth'), 'VerifyEmailPage');
const DocsPage = lazyNamed(() => import('@/features/docs'), 'DocsPage');
const WorkspaceDocsPage = lazyNamed(() => import('@/features/docs'), 'WorkspaceDocsPage');

const ProfileInfoPage = lazyNamed(() => import('@/features/account'), 'ProfileInfoPage');
const PreferencesPage = lazyNamed(() => import('@/features/account'), 'PreferencesPage');
const ChangePasswordPage = lazyNamed(() => import('@/features/account'), 'ChangePasswordPage');
const TwoFactorAuthenticationPage = lazyNamed(() => import('@/features/account'), 'TwoFactorAuthenticationPage');
const ActiveSessionsPage = lazyNamed(() => import('@/features/account'), 'ActiveSessionsPage');

const ModernizationDashboardPage = lazyNamed(() => import('@/features/projects'), 'ModernizationDashboardPage');
const AdaptiveDashboardPage = lazyNamed(() => import('@/features/projects'), 'AdaptiveDashboardPage');
const ProjectsListPage = lazyNamed(() => import('@/features/projects'), 'ProjectsListPage');
const ProjectOverviewPage = lazyNamed(() => import('@/features/projects'), 'ProjectOverviewPage');
const AdaptiveProjectDetailPage = lazyNamed(() => import('@/features/projects'), 'AdaptiveProjectDetailPage');
const CreateProjectPage = lazyNamed(() => import('@/features/projects'), 'CreateProjectPage');
const DeleteProjectPage = lazyNamed(() => import('@/features/projects'), 'DeleteProjectPage');
const ProjectFilesPage = lazyNamed(() => import('@/features/projects'), 'ProjectFilesPage');

const UploadSourcePage = lazyNamed(() => import('@/features/screens'), 'UploadSourcePage');
const ScreensListPage = lazyNamed(() => import('@/features/screens'), 'ScreensListPage');

const ConvertScreenPage = lazyNamed(() => import('@/features/conversion/pages/ConvertScreenPage'), 'ConvertScreenPage');
const BulkConvertPage = lazyNamed(() => import('@/features/conversion/pages/BulkConvertPage'), 'BulkConvertPage');
const ResultInspectionPage = lazyNamed(() => import('@/features/conversion/pages/ResultInspectionPage'), 'ResultInspectionPage');
const VersionHistoryPage = lazyNamed(() => import('@/features/conversion/pages/VersionHistoryPage'), 'VersionHistoryPage');
const PreviewStudioPage = lazyNamed(() => import('@/features/conversion/pages/PreviewStudioPage'), 'PreviewStudioPage');
const FieldMappingPage = lazyNamed(() => import('@/features/conversion/pages/FieldMappingPage'), 'FieldMappingPage');
const MethodMappingPage = lazyNamed(() => import('@/features/conversion/pages/MethodMappingPage'), 'MethodMappingPage');
const ExportCodePage = lazyNamed(() => import('@/features/conversion/pages/ExportCodePage'), 'ExportCodePage');
const ReviewFindingsPage = lazyNamed(() => import('@/features/conversion/pages/ReviewFindingsPage'), 'ReviewFindingsPage');
const InitialQualityReviewPage = lazyNamed(() => import('@/features/conversion/pages/InitialQualityReviewPage'), 'InitialQualityReviewPage');

const WorkspaceContactPage = lazyNamed(() => import('@/features/contact'), 'WorkspaceContactPage');
const DiagnosticsPage = lazyNamed(() => import('@/features/diagnostics'), 'DiagnosticsPage');
const Web1WorkspacePreview = lazyNamed(() => import('@/features/preview/Web1WorkspacePreview'), 'Web1WorkspacePreview');

const InvoicesPage = lazyNamed(() => import('@/features/billing'), 'InvoicesPage');
const ContractsPage = lazyNamed(() => import('@/features/billing'), 'ContractsPage');
const RequestEnterprisePage = lazyNamed(() => import('@/features/billing'), 'RequestEnterprisePage');
const TrialActivationPage = lazyNamed(() => import('@/features/billing'), 'TrialActivationPage');
const UsageStatsPage = lazyNamed(() => import('@/features/billing'), 'UsageStatsPage');
const CreateContractWizardPage = lazyNamed(() => import('@/features/contracts/pages/CreateContractWizardPage'), 'CreateContractWizardPage');
const ContractDetailPage = lazyNamed(() => import('@/features/contracts/pages/ContractDetailPage'), 'ContractDetailPage');

const MeetingsPage = lazyNamed(() => import('@/features/meetings'), 'MeetingsPage');
const CreateMeetingRequestPage = lazyNamed(() => import('@/features/meetings'), 'CreateMeetingRequestPage');
const ConversationsPage = lazyNamed(() => import('@/features/conversations'), 'ConversationsPage');

const OrganizationProfilePage = lazyNamed(() => import('@/features/organization'), 'OrganizationProfilePage');
const OrganizationMembersPage = lazyNamed(() => import('@/features/organization'), 'OrganizationMembersPage');
const OrganizationProjectsPage = lazyNamed(() => import('@/features/organization'), 'OrganizationProjectsPage');
const OrganizationRolesPage = lazyNamed(() => import('@/features/organization'), 'OrganizationRolesPage');
const OrganizationAnalyticsPage = lazyNamed(() => import('@/features/organization'), 'OrganizationAnalyticsPage');
const OrganizationAuditLogsPage = lazyNamed(() => import('@/features/organization'), 'OrganizationAuditLogsPage');

const ManagedDashboardPage = lazyNamed(() => import('@/features/managed'), 'ManagedDashboardPage');
const ManagedProjectsListPage = lazyNamed(() => import('@/features/managed'), 'ManagedProjectsListPage');
const ManagedProjectDetailPage = lazyNamed(() => import('@/features/managed'), 'ManagedProjectDetailPage');

const DeliverablesPage = lazyNamed(() => import('@/features/deliverables/pages/DeliverablesPage'), 'DeliverablesPage');
const DataMigrationPage = lazyNamed(() => import('@/features/data-migration/pages/DataMigrationPage'), 'DataMigrationPage');
const DownloadsPage = lazyNamed(() => import('@/features/downloads/pages/DownloadsPage'), 'DownloadsPage');
const ServiceCatalogPage = lazyNamed(() => import('@/features/catalog/pages/ServiceCatalogPage'), 'ServiceCatalogPage');

const ConversionRequestsListPage = lazyNamed(() => import('@/features/conversion-requests'), 'ConversionRequestsListPage');
const SubmitConversionRequestPage = lazyNamed(() => import('@/features/conversion-requests'), 'SubmitConversionRequestPage');
const ConversionRequestDetailPage = lazyNamed(() => import('@/features/conversion-requests'), 'ConversionRequestDetailPage');

export const router = createBrowserRouter([
  { path: '/auth/callback', element: <AuthCallbackPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
  { path: '/auth/password-callback', element: <PasswordCallbackPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
  { path: '/session-expired', element: <SessionExpiredPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
  { path: '/500', element: <ServerErrorPage fullPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
  { path: '/503', element: <ServiceUnavailablePage fullPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
  { path: '/forbidden', element: <AccessDeniedPage fullPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
  // Public Routes (Header & Layout for all visitors)
  {
    element: <PublicLayout />,
    errorElement: <ErrorBoundaryFallback fullPage />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/faq', element: <FaqPage /> },
      { path: '/docs', element: <DocsPage /> },
      { path: '/contact', element: <ContactPage /> },
    ],
  },

  // Guest-only Routes (login / register / password recovery / email verification)
  {
    element: <GuestRoute />,
    children: [
      { path: '/register', element: <RegisterPage /> },
      { path: '/verify-email', element: <VerifyEmailPage /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/forgot-password', element: <PasswordRecoveryPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
    ],
  },

  // Authenticated App Routes (Web 1 PoC Workspace)
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          // Adaptive Modernization Workspace Entry Points (Auto-switches based on Contract: Platform-Based vs Managed)
          { path: '/dashboard', element: <AdaptiveDashboardPage /> },
          { path: '/notifications', element: <NotificationsPage /> },
          { path: '/workspace-preview', element: <Web1WorkspacePreview /> },
          { path: '/workspace/docs', element: <WorkspaceDocsPage /> },

          { path: '/workspace/contact', element: <WorkspaceContactPage /> },
          { path: '/projects', element: <ProjectsListPage /> },
          { path: '/projects/:projectId', element: <AdaptiveProjectDetailPage /> },
          { path: '/projects/:id', element: <AdaptiveProjectDetailPage /> },

          // Legacy Self-Service Routes (Preserved for backwards-compatibility)
          { path: '/self-service-dashboard', element: <ModernizationDashboardPage /> },
          { path: '/self-service-projects', element: <ProjectsListPage /> },
          { path: '/self-service-projects/:projectId', element: <ProjectOverviewPage /> },

          // Account Security Nested Subroutes
          {
            element: <AccountSettingsLayout />,
            children: [
              { path: '/account', element: <Navigate to="/account/profile" replace /> },
              { path: '/account/profile', element: <ProfileInfoPage /> },
              { path: '/account/preferences', element: <PreferencesPage /> },
              { path: '/account/security', element: <Navigate to="/account/security/password" replace /> },
              { path: '/account/security/password', element: <ChangePasswordPage /> },
              { path: '/account/security/2fa', element: <TwoFactorAuthenticationPage /> },
              { path: '/account/security/sessions', element: <ActiveSessionsPage /> },
            ],
          },

          // Self-Service & Workspace Direct Routes
          { path: '/screens', element: <ScreensListPage /> },
          { path: '/project-files', element: <ProjectFilesPage /> },
          { path: '/conversion-results', element: <ResultInspectionPage /> },
          { path: '/diagnostics', element: <DiagnosticsPage /> },

          // Project & Conversion Pipeline Routes Guarded Against Suspended / Expired Contracts
          {
            element: <ContractStatusGuard allowSuspended={false} />,
            children: [
              { path: '/projects/new', element: <CreateProjectPage /> },
              { path: '/projects/:projectId/upload', element: <UploadSourcePage /> },
              {
                element: <CapabilityGuard capability="screen.convert" />,
                children: [
                  { path: '/projects/:projectId/screens/:screenId/convert', element: <ConvertScreenPage /> },
                  { path: '/projects/:projectId/screens/bulk-convert', element: <BulkConvertPage /> },
                ],
              },
              { path: '/projects/:projectId/delete', element: <DeleteProjectPage /> },
              { path: '/conversion-requests/new', element: <SubmitConversionRequestPage /> },
            ],
          },

          // Inspection & Review Pipeline Routes (Read-Safe for Analysis)
          { path: '/projects/:projectId/screens', element: <ScreensListPage /> },
          { path: '/projects/:projectId/screens/:screenId/result', element: <ResultInspectionPage /> },
          // UC-31: Review Initial Conversion Quality — allowed for standard users (USER, MEMBER, ENGINEER, ADMIN, OWNER, etc.)
          {
            element: <RoleGuard allowedRoles={['USER', 'MEMBER', 'ENGINEER', 'ADMIN', 'OWNER', 'ENTERPRISE_CUSTOMER', 'ENTERPRISE_ADMIN', 'PARTNER', 'ORGANIZATION_OWNER']} />,
            children: [
              { path: '/projects/:projectId/screens/:screenId/quality-review', element: <InitialQualityReviewPage /> },
            ],
          },
          { path: '/projects/:projectId/screens/:screenId/history', element: <VersionHistoryPage /> },
          { path: '/projects/:projectId/screens/:screenId/preview', element: <PreviewStudioPage /> },
          { path: '/projects/:projectId/screens/:screenId/review', element: <ReviewFindingsPage /> },
          // Conversion work. On managed contracts ALSM staff do it, so the API grants neither capability.
          {
            element: <CapabilityGuard capability="screen.view" />,
            children: [
              { path: '/conversion-history', element: <BulkConvertPage /> },
              { path: '/conversion-queue', element: <BulkConvertPage /> },
              { path: '/projects/:projectId/screens/:screenId/mapping', element: <FieldMappingPage /> },
              { path: '/projects/:projectId/screens/:screenId/method-mapping', element: <MethodMappingPage /> },
              { path: '/projects/:projectId/data-migration', element: <DataMigrationPage /> },
            ],
          },
          {
            element: <CapabilityGuard capability="code.export" />,
            children: [
              { path: '/projects/:projectId/export', element: <ExportCodePage /> },
            ],
          },
          { path: '/projects/:projectId/diagnostics', element: <DiagnosticsPage /> },

          // Billing & Enterprise Upgrade Routes (UC-32 & UC-35) & Invoices & Contracts (S25)
          { path: '/billing/usage', element: <UsageStatsPage /> },
          { path: '/billing/upgrade', element: <RequestEnterprisePage /> },
          { path: '/billing/trial', element: <TrialActivationPage /> },
          { path: '/billing/invoices', element: <InvoicesPage /> },
          { path: '/billing/contracts', element: <ContractsPage /> },
          { path: '/billing/contracts/new', element: <CreateContractWizardPage /> },
          { path: '/billing/contracts/:id', element: <ContractDetailPage /> },
          { path: '/contracts', element: <Navigate to="/billing/contracts" replace /> },
          { path: '/contracts/new', element: <Navigate to="/billing/contracts/new" replace /> },
          { path: '/contracts/:id', element: <ContractDetailPage /> },
          { path: '/quotas', element: <Navigate to="/billing/usage" replace /> },
          { path: '/subscription', element: <Navigate to="/billing/contracts" replace /> },
          { path: '/upgrade-plan', element: <Navigate to="/billing/upgrade" replace /> },

          // Communication & Meeting Routes
          { path: '/meetings', element: <MeetingsPage /> },
          { path: '/meetings/new', element: <CreateMeetingRequestPage /> },
          { path: '/meeting', element: <Navigate to="/meetings" replace /> },
          { path: '/meeting-requests', element: <MeetingsPage /> },
          { path: '/meeting-requests/new', element: <CreateMeetingRequestPage /> },
          { path: '/conversations', element: <ConversationsPage /> },
          { path: '/support-requests', element: <WorkspaceContactPage /> },

          // Managed Modernization Services (Turnkey Managed) Routes
          { path: '/managed-dashboard', element: <ManagedDashboardPage /> },
          { path: '/managed-projects', element: <ManagedProjectsListPage /> },
          { path: '/managed-projects/:id', element: <ManagedProjectDetailPage /> },
          { path: '/project-progress', element: <ManagedProjectsListPage /> },
          { path: '/service-catalog', element: <ServiceCatalogPage /> },
          {
            element: <CapabilityGuard capability="deliverable.view" />,
            children: [
              { path: '/deliverables', element: <DeliverablesPage /> },
              { path: '/deliverables-sign-off', element: <Navigate to="/deliverables" replace /> },
              { path: '/downloads', element: <DownloadsPage /> },
            ],
          },
          {
            element: <CapabilityGuard capability="conversion_request.view" />,
            children: [
              { path: '/conversion-requests', element: <ConversionRequestsListPage /> },
              { path: '/conversion-requests/:requestId', element: <ConversionRequestDetailPage /> },
            ],
          },

          // Enterprise Organisation Routes (WEB_3) Guarded by Organization Capability
          {
            element: (
              <CapabilityGuard
                capability={[
                  'organization.view',
                  'organization.members.view',
                  'project.view',
                ]}
              />
            ),
            children: [
              { path: '/settings/organization', element: <OrganizationProfilePage /> },
              { path: '/organization/profile', element: <Navigate to="/settings/organization" replace /> },
              { path: '/organisation/profile', element: <Navigate to="/settings/organization" replace /> },
              { path: '/account/company', element: <Navigate to="/settings/organization" replace /> },
              { path: '/account/company-profile', element: <Navigate to="/settings/organization" replace /> },
              { path: '/settings/team', element: <OrganizationMembersPage /> },
              { path: '/settings/teams', element: <Navigate to="/settings/team" replace /> },
              { path: '/settings/members', element: <OrganizationMembersPage /> },
              { path: '/organisation/members', element: <OrganizationMembersPage /> },
              { path: '/organization/members', element: <OrganizationMembersPage /> },
              { path: '/project-members', element: <Navigate to="/organization/members" replace /> },
              { path: '/organisation/teams', element: <Navigate to="/settings/team" replace /> },
              { path: '/organization/teams', element: <Navigate to="/settings/team" replace /> },
              { path: '/internal-teams', element: <Navigate to="/settings/team" replace /> },
              { path: '/organisation/projects', element: <OrganizationProjectsPage /> },
              { path: '/organization/projects', element: <OrganizationProjectsPage /> },
              { path: '/settings/roles', element: <OrganizationRolesPage /> },
              { path: '/organisation/roles', element: <OrganizationRolesPage /> },
              { path: '/organization/roles', element: <OrganizationRolesPage /> },
              { path: '/organisation/analytics', element: <OrganizationAnalyticsPage /> },
              { path: '/organization/analytics', element: <OrganizationAnalyticsPage /> },
              { path: '/organisation/audit-logs', element: <OrganizationAuditLogsPage /> },
              { path: '/organization/audit-logs', element: <OrganizationAuditLogsPage /> },
              { path: '/project-activity', element: <Navigate to="/organization/audit-logs" replace /> },
            ],
          },

          // Partner Portal Route Aliases
          { path: '/portal/dashboard', element: <Navigate to="/dashboard" replace /> },
          { path: '/portal/projects', element: <Navigate to="/projects" replace /> },
          { path: '/portal/downloads', element: <Navigate to="/downloads" replace /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },

  // Fallback Catch-all
  { path: '*', element: <NotFoundPage fullPage />, errorElement: <ErrorBoundaryFallback fullPage /> },
]);

