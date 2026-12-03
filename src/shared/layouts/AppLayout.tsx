import React, { useState, useEffect } from 'react';
import { Outlet, useNavigate, Link, useLocation } from 'react-router-dom';
import { Bell, Settings, ChevronDown, User, CreditCard, LogOut, BarChart3, FileText, Search, Zap, Building2, Menu } from 'lucide-react';
import { Breadcrumb } from '@/shared/navigation/Breadcrumb';
import { Sidebar } from '@/components/Sidebar/Sidebar';
import { useResponsiveSidebar } from '@/hooks/useResponsiveSidebar';
import { useAuth } from '@/app/providers';
import { useWorkspace } from '@/context/WorkspaceContext';

import { Web1ThemeProvider, useWeb1Theme } from '@/context/Web1ThemeContext';
import { ROUTES } from '@/shared/constants/routes';
import { env } from '@/shared/constants/env';
import { billingService } from '@/features/billing/services/billing.service';
import { ErrorBoundary } from '@/shared/ui/error';

const getInitials = (name?: string) => {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'U';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

export const AppLayoutContent: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const { activeWorkspace, serviceMode } = useWorkspace();

  useWeb1Theme();
  const [profileOpen, setProfileOpen] = useState(false);
  const {
    sidebarCollapsed,
    toggleSidebar,
    mobileNavOpen,
    setMobileNavOpen,
    closeMobileNav,
  } = useResponsiveSidebar();

  // Contract Theme Adaptation:
  // - Contract 1 (PLATFORM-BASED MODERNIZATION / SELF_SERVICE): Clean pure white background (#FFFFFF)
  // - Contract 2 (MANAGED MODERNIZATION SERVICES / WE_CONVERT_FOR_YOU): Web 2 corporate background (#F8FAFC)
  const isManaged = activeWorkspace === 'MANAGED' || serviceMode === 'WE_CONVERT_FOR_YOU';
  const appBgColor = isManaged ? '#F8FAFC' : '#FFFFFF';

  useEffect(() => {
    document.documentElement.style.setProperty('--alsm-bg', appBgColor);
    document.documentElement.style.setProperty('--web1-bg-main', appBgColor);
    document.body.style.backgroundColor = appBgColor;
  }, [appBgColor]);

  // ─── Enterprise status detection ──────────────────────────
  const [isEnterprise, setIsEnterprise] = useState(false);
  const [isEnterpriseSuspended, setIsEnterpriseSuspended] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Check quote request status
        const quote = await billingService.getMyQuoteRequest();
        if (!cancelled && quote?.status === 'SUSPENDED') {
          setIsEnterprise(false);
          setIsEnterpriseSuspended(true);
          return;
        }
        if (!cancelled && (quote?.status === 'APPROVED' || quote?.status === 'CLOSED')) {
          setIsEnterprise(true);
          setIsEnterpriseSuspended(false);
          return;
        }
        // Also check current subscription tier
        const sub = await billingService.getCurrentSubscription();
        if (!cancelled && sub) {
          const tier = 'planTier' in sub && sub.planTier
            ? sub.planTier
            : 'tier' in sub
              ? sub.tier
              : 'plan' in sub
                ? sub.plan
                : '';
          if (typeof tier === 'string' && tier.toLowerCase().includes('enterprise')) {
            setIsEnterprise(true);
            setIsEnterpriseSuspended(false);
          }
        }
      } catch {
        // Silently ignore — default to showing Upgrade
      }
    })();
    return () => { cancelled = true; };
  }, [location.pathname]);

  React.useEffect(() => {
    const match = location.pathname.match(/^\/projects\/([^/]+)/);
    if (match && match[1] && match[1] !== 'create' && match[1] !== 'new') {
      localStorage.setItem('last_active_project_id', match[1]);
    }
  }, [location.pathname]);

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      const userPortalUrl = env.userPortalUrl;
      const callbackUrl = `${window.location.origin}/auth/callback`;
      window.location.href = `${userPortalUrl}/login?returnTo=${encodeURIComponent(callbackUrl)}`;
    }
  };

  return (
    <div
      className={`min-h-screen flex font-sans transition-colors ${
        isManaged ? 'bg-[#F8FAFC]' : 'bg-white'
      }`}
      style={{
        backgroundColor: appBgColor,
        color: '#0F172A',
        '--sidebar-width': sidebarCollapsed ? '4rem' : '15rem',
        '--app-header-height': '64px',
      } as React.CSSProperties}
    >
      {/* Dynamic Dark Navy Sidebar */}
      <Sidebar
        isCollapsed={sidebarCollapsed}
        onToggle={toggleSidebar}
        onLogout={handleLogout}
        mobileOpen={mobileNavOpen}
        onCloseMobile={closeMobileNav}
      />

      {/* Main Container (Header + Content Area, NO FOOTER) */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header matching PoC design */}
        <header
          className="sticky top-0 z-40 bg-white border-b border-[#E2E8F0] px-4 sm:px-6 lg:px-8 flex items-center justify-between shadow-2xs gap-2 sm:gap-4 box-border h-[var(--app-header-height,64px)] min-h-[var(--app-header-height,64px)]"
          style={{
            height: 'var(--app-header-height, 64px)',
            minHeight: 'var(--app-header-height, 64px)',
            boxSizing: 'border-box',
          }}
        >
          {/* Left: Mobile Menu Toggle, Dynamic Breadcrumb & Workspace Mode Badge */}
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="lg:hidden p-1.5 -ml-1 text-[#475569] hover:text-[#244A70] hover:bg-[#F1F5F9] rounded-md transition-colors cursor-pointer shrink-0"
              aria-label="Open Navigation Menu"
              aria-expanded={mobileNavOpen}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 truncate">
              <Breadcrumb />
            </div>

            {/* Mode Badge (Strictly 2 Types: Platform-Based vs Managed Services) */}
            <div className="hidden xl:flex items-center ml-2 border-l border-[#E2E8F0] pl-3 shrink-0">
              {activeWorkspace === 'MANAGED' || serviceMode === 'WE_CONVERT_FOR_YOU' ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#EEF1F6] text-[#244A70] border border-[#DCE3EC]">
                  <Building2 className="w-3.5 h-3.5 text-[#244A70]" />
                  <span>MANAGED MODERNIZATION SERVICES</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#EEF1F6] text-[#244A70] border border-[#DCE3EC]">
                  <Zap className="w-3.5 h-3.5 text-[#244A70]" />
                  <span>PLATFORM-BASED MODERNIZATION</span>
                </div>
              )}
            </div>
          </div>

          {/* Center: HorizonX-inspired Prominent Global Search */}
          <div className="hidden md:flex items-center justify-center flex-1 max-w-sm mx-2">
            <div className="w-full relative flex items-center bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#CBD5E1] rounded-lg px-3 py-1.5 text-xs text-[#64748B] focus-within:bg-white focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/15 transition-all">
              <Search className="w-4 h-4 text-[#64748B] mr-2 shrink-0" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search projects, screens, commands..."
                className="w-full bg-transparent border-none p-0 text-xs text-[#0F172A] placeholder-[#64748B] focus:outline-none"
              />
              <kbd className="hidden lg:inline-flex items-center bg-white border border-[#E2E8F0] rounded px-1.5 py-0.5 text-[10px] font-mono text-[#64748B] shadow-2xs shrink-0 ml-2">
                Ctrl K
              </kbd>
            </div>
          </div>

          {/* Right: Notifications, Avatar, Upgrade Button */}
          <div className="flex items-center space-x-3 text-xs text-[#475569] shrink-0">
            {/* Notifications with badge count */}
            <button
              type="button"
              className="p-2 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg transition-colors relative cursor-pointer"
              title="Notifications"
              aria-label="View system notifications"
            >
              <Bell className="w-4.5 h-4.5" aria-hidden="true" />
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#244A70] text-white text-[9px] font-extrabold flex items-center justify-center">
                2
              </span>
            </button>

            {/* Account Settings button */}
            <button
              type="button"
              onClick={() => navigate(ROUTES.ACCOUNT.PASSWORD)}
              className="p-2 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
              title="Account Settings"
              aria-label="Account settings"
            >
              <Settings className="w-4.5 h-4.5" aria-hidden="true" />
            </button>

            {/* User Profile Avatar & Dropdown */}
            <div className="relative border-l border-[#E2E8F0] pl-3">
              <button
                onClick={() => setProfileOpen(!profileOpen)}
                className="flex items-center space-x-2 p-1 rounded-lg hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                aria-label="User account menu"
              >
                <div className="w-7 h-7 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] font-bold flex items-center justify-center text-xs shadow-2xs">
                  {getInitials(user?.fullName)}
                </div>
                <span className="hidden sm:inline font-semibold text-[#0F172A]">{user?.fullName || 'User'}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white border border-[#D9E2EC] rounded-xl shadow-lg py-1.5 z-50 text-xs">
                  <div className="px-3.5 py-2 border-b border-[#E5EAF0]">
                    <p className="font-semibold text-[#091E42] truncate">{user?.fullName || 'User Account'}</p>
                    <p className="text-[10px] text-[#6B778C] truncate">{user?.email || 'poc@alsm.io'}</p>
                  </div>
                  {isEnterprise ? (
                    <button
                      onClick={() => {
                        setProfileOpen(false);
                        navigate(ROUTES.BILLING.USAGE);
                      }}
                      className="w-full text-left px-3.5 py-2 text-[#42526E] hover:bg-[#F7F9FC] font-medium transition-colors flex items-center space-x-2"
                    >
                      <BarChart3 className="w-4 h-4 text-emerald-500" />
                      <span>Service Usage</span>
                    </button>
                  ) : isEnterpriseSuspended ? (
                    <button
                      onClick={() => {
                        setProfileOpen(false);
                        navigate(ROUTES.BILLING.UPGRADE_ENTERPRISE);
                      }}
                      className="w-full text-left px-3.5 py-2 text-rose-700 hover:bg-rose-50 font-medium transition-colors flex items-center space-x-2"
                    >
                      <CreditCard className="w-4 h-4 text-rose-500" />
                      <span>Enterprise Access Suspended</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setProfileOpen(false);
                        navigate(ROUTES.BILLING.USAGE);
                      }}
                      className="w-full text-left px-3.5 py-2 text-[#42526E] hover:bg-[#F7F9FC] font-medium transition-colors flex items-center space-x-2"
                    >
                      <BarChart3 className="w-4 h-4 text-emerald-500" />
                      <span>Service Usage &amp; Quotas</span>
                    </button>
                  )}
                  <Link
                    to={ROUTES.ACCOUNT.PASSWORD}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center space-x-2 px-3.5 py-2 text-[#42526E] hover:bg-[#F7F9FC] font-medium transition-colors"
                  >
                    <User className="w-4 h-4 text-slate-400" />
                    <span>Account Settings</span>
                  </Link>
                  <Link
                    to={ROUTES.BILLING.SUBSCRIPTION}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center space-x-2 px-3.5 py-2 text-[#42526E] hover:bg-[#F7F9FC] font-medium transition-colors"
                  >
                    <CreditCard className="w-4 h-4 text-slate-400" />
                    <span>Subscription</span>
                  </Link>
                  <Link
                    to={ROUTES.BILLING.INVOICES}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center space-x-2 px-3.5 py-2 text-[#42526E] hover:bg-[#F7F9FC] font-medium transition-colors"
                  >
                    <FileText className="w-4 h-4 text-slate-400" />
                    <span>Invoices & Billing</span>
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="w-full text-left flex items-center space-x-2 px-3.5 py-2 text-rose-600 hover:bg-rose-50 font-medium transition-colors border-t border-[#E2E8F0]"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>

            {/* Upgrade Button — removed in Web 3 Partner Workspace since user is already in Web 3 */}
          </div>
        </header>

        {/* Content Area */}
        <main
          className={`flex-1 w-full min-w-0 p-4 sm:p-6 lg:p-8 transition-colors ${
            isManaged ? 'bg-[#F8FAFC]' : 'bg-white'
          }`}
          style={{
            backgroundColor: appBgColor,
          }}
        >
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
};

export const AppLayout: React.FC = () => (
  <Web1ThemeProvider>
    <AppLayoutContent />
  </Web1ThemeProvider>
);

export default AppLayout;
