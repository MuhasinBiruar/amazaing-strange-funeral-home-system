'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArchiveRestore,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardClock,
  FileSignature,
  History,
  Inbox,
  Loader2,
  UserPlus,
  UserStar,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthProvider';
import type {
  AccessPage,
  DashboardOverview,
  DashboardPending,
  DashboardUpcoming,
} from 'shared';
import { getDashboardOverview } from '@/services/dashboardService';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';
import PillBadge from '@/components/pillBadge';

const modules: {
  name: string;
  description: string;
  icon: LucideIcon;
  routeTo: string;
  /** Access flag required to see this module. */
  accessPage?: AccessPage;
  /** Restricted to admins regardless of `access` flags. */
  adminOnly?: boolean;
}[] = [
  {
    name: 'Intake & Profiling',
    description: 'Start a new client profile',
    icon: UserPlus,
    routeTo: '/dashboard/intake',
    accessPage: 'intake_page',
  },
  {
    name: 'Case Management',
    description: 'Create or manage cases',
    icon: FileSignature,
    routeTo: '/dashboard/case-management',
    accessPage: 'case_page',
  },
  {
    name: 'Special Cases',
    description: 'LGU, life plan & cold storage',
    icon: ClipboardClock,
    routeTo: '/dashboard/special-cases',
    accessPage: 'special_case_page',
  },
  {
    name: 'Inventory',
    description: 'Stock, deliveries and audits',
    icon: ClipboardCheck,
    routeTo: '/dashboard/inventory',
    accessPage: 'inventory_page',
  },
  {
    name: 'Financials',
    description: 'Payments and balances',
    icon: Wallet,
    routeTo: '/dashboard/financials',
    accessPage: 'financial_page',
  },
  {
    name: 'Administrator',
    description: 'Accounts, logs and settings',
    icon: UserStar,
    routeTo: '/dashboard/admin',
    adminOnly: true,
  },
  {
    name: 'Deleted Items',
    description: 'Restore deleted records',
    icon: ArchiveRestore,
    routeTo: '/dashboard/deleted-items',
    adminOnly: true,
  },
];

/** Who may see each kind of pending request and upcoming date. */
const PENDING_ACCESS: Record<DashboardPending['kind'], AccessPage[]> = {
  document: ['case_page'],
  unsigned_contract: ['case_page'],
  reimbursement: ['financial_page', 'special_case_page'],
  discrepancy: ['inventory_page'],
};

const UPCOMING_ACCESS: Record<DashboardUpcoming['kind'], AccessPage[]> = {
  burial: ['case_page'],
  lgu_release: ['financial_page', 'special_case_page'],
  cold_storage: ['special_case_page', 'case_page'],
};

const UPCOMING_LABELS: Record<DashboardUpcoming['kind'], string> = {
  burial: 'Burial',
  lgu_release: 'LGU release',
  cold_storage: 'Cold storage',
};

function relativeDay(date: Date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days < 0 ? `${-days} days ago` : `In ${days} days`;
}

function Tile({
  label,
  value,
  detail,
  href,
  tone = 'default',
}: {
  label: string;
  value: string;
  detail?: string;
  href: string;
  tone?: 'default' | 'warning' | 'danger';
}) {
  const valueColor =
    tone === 'danger'
      ? 'text-red-600'
      : tone === 'warning'
        ? 'text-amber-600'
        : 'text-gray-900';
  return (
    <Link
      href={href}
      className="rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/30"
    >
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
        {label}
      </p>
      <p className={`mt-1 text-2xl font-bold ${valueColor}`}>{value}</p>
      {detail && <p className="mt-0.5 text-xs text-gray-500">{detail}</p>}
    </Link>
  );
}

function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * A dashboard section that starts collapsed to keep the page clean; the
 * header shows how many items it holds. Each viewer's open/closed choice is
 * remembered in this browser.
 */
function Panel({
  id,
  title,
  icon: Icon,
  count,
  alertCount = 0,
  children,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  /** Items inside, shown on the header so it's useful while collapsed. */
  count?: number;
  /** Items needing urgent attention (e.g. overdue), shown in red. */
  alertCount?: number;
  children: React.ReactNode;
}) {
  const storageKey = `dashboard-panel:${id}`;
  // The server render (no storage) is always collapsed; the browser then
  // uses the remembered choice.
  const stored = useSyncExternalStore(
    subscribeToStorage,
    () => readStorage(storageKey),
    () => null,
  );
  const [choice, setChoice] = useState<boolean | null>(null);
  const isOpen = choice ?? stored === 'open';

  function toggle() {
    const next = !isOpen;
    setChoice(next);
    try {
      localStorage.setItem(storageKey, next ? 'open' : 'closed');
    } catch {
      // Storage can be blocked; the choice just isn't remembered.
    }
  }

  const contentId = `${storageKey}-content`;

  return (
    <section className="rounded-lg border border-gray-200 bg-white shadow-sm">
      <h2>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={contentId}
          className={`flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-gray-800 hover:bg-gray-50 cursor-pointer ${
            isOpen ? 'border-b border-gray-100 rounded-t-lg' : 'rounded-lg'
          }`}
        >
          <Icon size={16} className="text-indigo-600" />
          <span className="flex-1">{title}</span>
          {alertCount > 0 && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
              {alertCount} overdue
            </span>
          )}
          {count !== undefined && (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
              {count}
            </span>
          )}
          <span className="text-xs font-medium text-indigo-600">
            {isOpen ? 'Hide' : 'Show'}
          </span>
          <ChevronDown
            size={16}
            className={`text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </h2>
      {isOpen && <div id={contentId}>{children}</div>}
    </section>
  );
}

export default function DashboardPage() {
  const { isAdmin, access } = useAuth();
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getDashboardOverview(controller.signal)
      .then(setOverview)
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error('Failed to load the dashboard:', error);
        setLoadError('Could not load the overview. Refresh to try again.');
      });
    return () => controller.abort();
  }, []);

  // Admins bypass every per-page access flag, mirroring PageGuard.
  const can = (pages: AccessPage[]) =>
    isAdmin || pages.some((page) => !!access?.[page]);

  const visibleModules = modules.filter((module) => {
    if (module.adminOnly) return isAdmin;
    return !module.accessPage || can([module.accessPage]);
  });

  const summary = overview?.summary;
  const pending =
    overview?.pending.filter((p) => can(PENDING_ACCESS[p.kind])) ?? [];
  const upcoming =
    overview?.upcoming.filter((u) => can(UPCOMING_ACCESS[u.kind])) ?? [];

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <header>
          <span className="mb-2 inline-block rounded bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-800">
            STAFF WORKSPACE
          </span>
          <h1 className="font-serif text-3xl font-bold text-gray-900">
            Today&apos;s overview
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            What needs attention now, and what&apos;s coming up.
          </p>
        </header>

        {loadError && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {loadError}
          </p>
        )}

        {!overview && !loadError && (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 size={16} className="animate-spin" /> Loading overview...
          </div>
        )}

        {summary && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {can(['case_page']) && (
              <>
                <Tile
                  label="Open cases"
                  value={String(summary.openCases)}
                  detail={`${summary.newCasesThisMonth} new this month`}
                  href="/dashboard/case-management"
                />
                <Tile
                  label="Documents to verify"
                  value={String(summary.documentsToVerify)}
                  tone={summary.documentsToVerify > 0 ? 'warning' : 'default'}
                  href="/dashboard/case-management"
                />
                <Tile
                  label="Unsigned contracts"
                  value={String(summary.unsignedContracts)}
                  detail="Physical copy not signed"
                  tone={summary.unsignedContracts > 0 ? 'warning' : 'default'}
                  href="/dashboard/case-management"
                />
              </>
            )}
            {can(['financial_page']) && (
              <Tile
                label="Outstanding balance"
                value={formatCurrency(summary.outstandingBalance)}
                detail="Direct and life plan top-ups"
                href="/dashboard/financials"
              />
            )}
            {can(['financial_page', 'special_case_page']) && (
              <Tile
                label="LGU reimbursements due"
                value={String(summary.pendingReimbursements)}
                detail={formatCurrency(summary.pendingReimbursementAmount)}
                href="/dashboard/financials?tab=lgu"
              />
            )}
            {can(['special_case_page']) && (
              <Tile
                label="Cold storage"
                value={`${summary.coldStorageOccupied}/${summary.coldStorageCapacity}`}
                detail="Slots used"
                tone={
                  summary.coldStorageOccupied >= summary.coldStorageCapacity
                    ? 'danger'
                    : 'default'
                }
                href="/dashboard/special-cases?tab=coldstorage"
              />
            )}
            {can(['inventory_page']) && (
              <>
                <Tile
                  label="Low-stock caskets"
                  value={String(summary.lowStockCaskets)}
                  tone={summary.lowStockCaskets > 0 ? 'danger' : 'default'}
                  href="/dashboard/inventory"
                />
                <Tile
                  label="Formalin"
                  value={`${summary.formalinStock.toLocaleString('en-US', { maximumFractionDigits: 2 })} L`}
                  detail={`Minimum ${summary.formalinMinimum} L`}
                  tone={
                    summary.formalinStock <= summary.formalinMinimum
                      ? 'danger'
                      : 'default'
                  }
                  href="/dashboard/inventory"
                />
                <Tile
                  label="Open discrepancies"
                  value={String(summary.unresolvedDiscrepancies)}
                  tone={
                    summary.unresolvedDiscrepancies > 0 ? 'danger' : 'default'
                  }
                  href="/dashboard/inventory?tab=audit"
                />
              </>
            )}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {overview && (
              <Panel
                id="upcoming"
                title="Upcoming (next 30 days)"
                icon={CalendarClock}
                count={upcoming.length}
                alertCount={upcoming.filter((u) => u.overdue).length}
              >
                {upcoming.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-gray-400">
                    Nothing scheduled in the next 30 days.
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {upcoming.map((item) => (
                      <li key={`${item.kind}-${item.link}-${item.title}-${item.date.toISOString()}`}>
                        <Link
                          href={item.link}
                          className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50"
                        >
                          <div className="w-24 shrink-0">
                            <p
                              className={`text-sm font-medium ${item.overdue ? 'text-red-600' : 'text-gray-900'}`}
                            >
                              {formatDate(item.date)}
                            </p>
                            <p
                              className={`text-xs ${item.overdue ? 'text-red-500' : 'text-gray-400'}`}
                            >
                              {item.overdue ? 'Overdue' : relativeDay(item.date)}
                            </p>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-gray-800">
                              {item.title}
                            </p>
                            <p className="truncate text-xs text-gray-500">
                              {item.detail}
                            </p>
                          </div>
                          <PillBadge
                            variant={
                              item.kind === 'burial'
                                ? 'indigo'
                                : item.kind === 'lgu_release'
                                  ? 'warning'
                                  : 'info'
                            }
                          >
                            {UPCOMING_LABELS[item.kind]}
                          </PillBadge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}

            {overview && (
              <Panel
                id="pending"
                title="Waiting on you"
                icon={Inbox}
                count={pending.length}
              >
                {pending.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-gray-400">
                    Nothing is waiting. All caught up.
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {pending.map((item, index) => (
                      <li key={`${item.kind}-${index}`}>
                        <Link
                          href={item.link}
                          className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-gray-800">
                              {item.title}
                            </p>
                            <p className="truncate text-xs text-gray-500">
                              {item.detail}
                            </p>
                          </div>
                          {item.date && (
                            <span className="shrink-0 text-xs text-gray-400">
                              {formatDate(item.date)}
                            </span>
                          )}
                          <ChevronRight
                            size={16}
                            className="shrink-0 text-gray-300"
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </div>

          <div className="space-y-6">
            <Panel id="modules" title="Go to" icon={ChevronRight}>
              <ul className="divide-y divide-gray-100">
                {visibleModules.map(
                  ({ name, description, icon: Icon, routeTo }) => (
                    <li key={name}>
                      <Link
                        href={routeTo}
                        className="group flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                          <Icon size={16} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-gray-800">
                            {name}
                          </span>
                          <span className="block text-xs text-gray-500">
                            {description}
                          </span>
                        </span>
                        <ChevronRight
                          size={16}
                          className="text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500"
                        />
                      </Link>
                    </li>
                  ),
                )}
              </ul>
            </Panel>

            {overview && (
              <Panel
                id="activity"
                title={isAdmin ? 'Recent activity' : 'Your recent activity'}
                icon={History}
              >
                {overview.recentActions.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-gray-400">
                    No recent activity.
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {overview.recentActions.map((action) => (
                      <li key={action.auditlogid} className="px-4 py-2.5">
                        <p className="text-sm text-gray-700">
                          {action.action}
                        </p>
                        <p className="mt-0.5 text-xs text-gray-400">
                          {formatDateTime(action.actiondate)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
