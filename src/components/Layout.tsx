import React, { useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Building2,
  Eye,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  Sun,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useIntegrations } from '../context/IntegrationContext';
import { useRentalStore, type NavTab } from '../context/RentalStore';
import { useTheme } from '../context/ThemeContext';
import { shouldShowGlobalRecordPayment } from '../utils/headerActions';

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  badgeTone?: 'danger' | 'warning' | 'neutral';
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    state,
    workspaceRole,
    viewerAccessStatus,
    canToggleViewerPreview,
    viewerPreviewMode,
    setViewerPreviewMode,
    isReadOnlyViewer,
    activeTab,
    setActiveTab,
    summaryMetrics,
    dueScheduledNotifications,
    setOpenRecordPaymentModal,
    setPreselectedTenantForPayment,
    cloudSyncError,
    isRetryingCloudSync,
    clearCloudSyncError,
    retryCloudSync,
  } = useRentalStore();
  const { gmailUser, disconnectGmail } = useIntegrations();

  const { resolvedTheme, toggleTheme, textScale, setTextScale } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const failedNotificationsCount = state.notifications.filter(
    (n) => n.status === 'Failed' || n.status === 'Exhausted / Action Required'
  ).length;
  const attentionNotificationsCount = failedNotificationsCount + dueScheduledNotifications.length;
  const managerInitials =
    state.property.managerName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'PM';

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: LayoutDashboard },
    { id: 'units-tenants', label: 'Units & Tenants', shortLabel: 'Tenants', icon: Building2 },
    { id: 'payments', label: 'Payments', shortLabel: 'Payments', icon: Banknote },
    {
      id: 'arrears-promises',
      label: 'Arrears & Promises',
      shortLabel: 'Arrears',
      icon: AlertTriangle,
      badge: summaryMetrics.overdueTenantCount > 0 ? summaryMetrics.overdueTenantCount : undefined,
      badgeTone: 'danger',
    },
    {
      id: 'receipts',
      label: 'Receipt Queue',
      shortLabel: 'Receipts',
      icon: FileCheck2,
      badge: summaryMetrics.pendingReceiptCount > 0 ? summaryMetrics.pendingReceiptCount : undefined,
      badgeTone: summaryMetrics.overdueReceiptCount > 0 ? 'danger' : 'warning',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      shortLabel: 'Alerts',
      icon: Bell,
      badge: attentionNotificationsCount > 0 ? attentionNotificationsCount : undefined,
      badgeTone: failedNotificationsCount > 0 ? 'danger' : 'warning',
    },
    { id: 'sms-activity', label: 'SMS Activity Log', shortLabel: 'SMS Log', icon: MessageSquareText },
    { id: 'commissions', label: 'Lawyer Commission', shortLabel: 'Lawyer', icon: Scale },
    { id: 'expenses', label: 'Expenses & Repairs', shortLabel: 'Expenses', icon: Wrench },
    { id: 'import', label: 'Data Import', shortLabel: 'Import', icon: Upload },
    { id: 'settings', label: 'Settings & Audit', shortLabel: 'Settings', icon: Settings },
  ];

  const primaryBottomTabs: NavItem[] = [
    navItems[0], // Overview
    navItems[1], // Units & Tenants
    navItems[3], // Arrears & Promises
    navItems[6], // SMS Activity Log
  ];

  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];
  const isMoreTabActive = !primaryBottomTabs.some((t) => t.id === activeTab);
  const showGlobalRecordPayment = shouldShowGlobalRecordPayment(activeTab);

  const handleSelectNav = (id: NavTab) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  const handleOpenQuickPayment = () => {
    setPreselectedTenantForPayment(null);
    setOpenRecordPaymentModal(true);
  };

  const sidebarContent = (
    <div
      className="flex flex-col h-full backdrop-blur-2xl border-r"
      style={{
        backgroundColor: 'var(--bg-glass-sidebar)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <div
        className="px-5 pt-5 pb-4 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="min-w-0">
          <h1 className="hig-headline text-[var(--ink-primary)] tracking-[-0.02em]">PropLedger</h1>
          <p className="hig-caption mt-0.5 truncate">{state.property.name}</p>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden hig-touch-icon"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Primary navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-[0.875rem] font-medium transition-all duration-200 ease-out active:scale-[0.985] ${
                isActive
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-[var(--border-hairline)]'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                    isActive ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-tertiary)]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className="ml-2 px-2 py-0.5 text-[0.75rem] font-mono-nums font-semibold rounded-md shrink-0"
                  style={{
                    backgroundColor:
                      item.badgeTone === 'danger'
                        ? 'var(--status-danger-bg)'
                        : item.badgeTone === 'warning'
                        ? 'var(--status-warning-bg)'
                        : 'var(--status-neutral-bg)',
                    color:
                      item.badgeTone === 'danger'
                        ? 'var(--status-danger-ink)'
                        : item.badgeTone === 'warning'
                        ? 'var(--status-warning-ink)'
                        : 'var(--status-neutral-ink)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Mobile Drawer Quick Display Settings */}
      <div
        className="lg:hidden px-4 py-3 border-t space-y-2.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="hig-caption">Text Size</span>
          <div className="hig-segmented" role="group" aria-label="Text size">
            {(['standard', 'large', 'xlarge'] as const).map((scale) => (
              <button
                key={scale}
                type="button"
                data-active={textScale === scale}
                onClick={() => setTextScale(scale)}
                className="hig-segmented-item !min-h-[36px] !px-2.5 !text-[0.75rem]"
              >
                {scale === 'standard' ? 'A' : scale === 'large' ? 'A+' : 'A++'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Manager Profile & Appearance Footer */}
      <div
        className="p-3.5 border-t flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[var(--accent)] text-white flex items-center justify-center text-[0.75rem] font-semibold shrink-0">
            {managerInitials}
          </div>
          <div className="min-w-0">
            <p className="text-[0.875rem] font-semibold text-[var(--ink-primary)] truncate">
              {state.property.managerName}
            </p>
            <p className="text-[0.75rem] font-medium text-[var(--ink-tertiary)] truncate">
              Property Manager · Admin
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className="hig-touch-icon shrink-0"
          aria-label={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          title={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-[18px] h-[18px]" />
          ) : (
            <Moon className="w-[18px] h-[18px]" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex overflow-x-hidden">
      {/* Desktop Persistent Sidebar (Admin Mode Only) */}
      {!isReadOnlyViewer && (
        <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile / Tablet Slide-Over All-Destinations Drawer (Admin Mode Only) */}
      {!isReadOnlyViewer && mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/35 backdrop-blur-[4px] transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="relative w-[290px] max-w-[85vw] h-full z-10"
            style={{ boxShadow: 'var(--shadow-sheet)' }}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Workspace Canvas */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Frosted Top Navigation Bar (52px mobile / 64px desktop) */}
        <header
          className="sticky top-0 z-30 h-[52px] lg:h-16 backdrop-blur-xl border-b px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!isReadOnlyViewer && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden hig-touch-icon -ml-1.5"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div className="flex items-center gap-2 min-w-0">
              {isReadOnlyViewer ? (
                <>
                  <span className="font-semibold text-[0.9375rem] text-[var(--ink-primary)] whitespace-nowrap">
                    PropLedger
                  </span>
                  <span className="text-[var(--ink-tertiary)] opacity-45" aria-hidden="true">
                    /
                  </span>
                  <h2 className="text-[0.9375rem] sm:text-[1.0625rem] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] truncate">
                    {viewerAccessStatus === 'checking' ||
                    viewerAccessStatus === 'sign-in-required' ||
                    viewerAccessStatus === 'unauthorized'
                      ? 'Shared Portfolio'
                      : state.property.name}
                  </h2>
                  <span
                    className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[0.75rem] font-semibold shrink-0"
                    style={{
                      backgroundColor: 'var(--status-neutral-bg)',
                      color: 'var(--status-neutral-ink)',
                    }}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Read-Only View</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="hidden sm:inline text-[0.875rem] font-medium text-[var(--ink-tertiary)] whitespace-nowrap">
                    {state.property.name}
                  </span>
                  <span
                    className="hidden sm:inline text-[var(--ink-tertiary)] opacity-45"
                    aria-hidden="true"
                  >
                    /
                  </span>
                  <h2 className="text-[1rem] sm:text-[1.0625rem] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] truncate">
                    {currentNav.label}
                  </h2>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {!isReadOnlyViewer && state.settings.globalNotificationsPaused && (
              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                className="hidden md:inline-flex items-center min-h-[44px] px-3 rounded-xl text-[0.8125rem] font-semibold whitespace-nowrap shrink-0 transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--status-warning-bg)',
                  color: 'var(--status-warning-ink)',
                }}
              >
                Notifications Paused
              </button>
            )}

            {workspaceRole === 'admin' && canToggleViewerPreview && (
              <button
                type="button"
                onClick={() => setViewerPreviewMode(!viewerPreviewMode)}
                className="hig-btn-secondary !min-h-[38px] !px-2.5 sm:!px-3 !text-[0.8125rem] whitespace-nowrap shrink-0"
                aria-label={viewerPreviewMode ? 'Exit Read-Only Preview' : 'Read-Only View'}
                title={
                  viewerPreviewMode
                    ? 'Return to full Admin Workspace'
                    : 'Preview non-administrative Read-Only View'
                }
              >
                <Eye className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {viewerPreviewMode ? 'Exit Read-Only Preview' : 'Read-Only View'}
                </span>
              </button>
            )}

            {workspaceRole === 'viewer' && gmailUser && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden md:inline text-[0.75rem] text-[var(--ink-tertiary)] truncate max-w-[180px]">
                  {gmailUser.email}
                </span>
                <button
                  type="button"
                  onClick={() => void disconnectGmail()}
                  className="hig-btn-secondary !min-h-[38px] !px-2.5 !text-[0.8125rem] whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              className="hig-touch-icon"
              aria-label={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-[18px] h-[18px]" />
              ) : (
                <Moon className="w-[18px] h-[18px]" />
              )}
            </button>

            {!isReadOnlyViewer && showGlobalRecordPayment && (
              <button
                type="button"
                onClick={handleOpenQuickPayment}
                className="hig-btn-primary !px-3 sm:!px-4 whitespace-nowrap shrink-0"
                aria-label="Record Payment"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden xs:inline sm:inline">Record Payment</span>
                <span className="xs:hidden sm:hidden">Pay</span>
              </button>
            )}
          </div>
        </header>

        {/* Breathable Content Container with bottom tab bar clearance */}
        <main
          className={`flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-5 ${
            isReadOnlyViewer ? 'pb-10 lg:py-8' : 'pb-24 lg:py-8'
          } max-w-[1440px] w-full mx-auto`}
        >
          {cloudSyncError && (
            <div
              role="alert"
              className="mb-5 p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--status-warning-bg)',
                borderColor: 'color-mix(in srgb, var(--status-warning-ink) 30%, transparent)',
                color: 'var(--status-warning-ink)',
              }}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[0.875rem] font-semibold">
                    Cloud sync needs attention
                  </p>
                  <p className="text-[0.8125rem] opacity-90">
                    {cloudSyncError.message}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!isReadOnlyViewer && cloudSyncError.isPermissionError && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="hig-btn-secondary !min-h-[36px] !px-3 !text-[0.8125rem]"
                  >
                    Account Settings
                  </button>
                )}
                <button
                  type="button"
                  disabled={isRetryingCloudSync}
                  onClick={() => void retryCloudSync()}
                  className="hig-btn-primary !min-h-[36px] !px-3 !text-[0.8125rem] inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRetryingCloudSync ? 'animate-spin' : ''}`} />
                  <span>{isRetryingCloudSync ? 'Syncing…' : 'Retry Sync'}</span>
                </button>
                <button
                  type="button"
                  onClick={clearCloudSyncError}
                  aria-label="Dismiss cloud sync warning"
                  className="hig-touch-icon !min-h-[36px] !min-w-[36px]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Apple HIG Fixed Mobile Bottom Tab Bar (< 1024px) — Admin Mode Only */}
      {!isReadOnlyViewer && (
        <nav
          aria-label="Quick mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-2xl pb-safe"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="grid grid-cols-5 items-center h-[54px] max-w-xl mx-auto px-1">
            {primaryBottomTabs.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl transition-colors duration-200 active:scale-95 ${
                    isActive ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-tertiary)]'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="w-[20px] h-[20px]" />
                    {item.badge !== undefined && (
                      <span
                        className="absolute -top-1.5 -right-3.5 min-w-[17px] h-[17px] px-1 rounded-full text-[0.625rem] font-mono-nums font-bold flex items-center justify-center leading-none ring-2 ring-[var(--bg-surface)]"
                        style={{
                          backgroundColor: 'var(--status-danger-ink)',
                          color: '#FFFFFF',
                        }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[0.6875rem] font-medium tracking-[-0.01em] truncate max-w-full">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="More views and display settings"
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl transition-colors duration-200 active:scale-95 ${
                isMoreTabActive ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-tertiary)]'
              }`}
            >
              <Menu className="w-[20px] h-[20px]" />
              <span className="text-[0.6875rem] font-medium tracking-[-0.01em]">More</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
