'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArchiveRestore,
  ClipboardList,
  Snowflake,
  UserPlus,
} from 'lucide-react';
import ColdStorageSettingsModal from './_components/coldStorageSettingsModal';
import StaffPanel from './_components/staffPanel';
import AuditLogPanel from './_components/auditLogPanel';
import DataTable from '@/components/dataTable';
import { getStaffList } from '@/services/staffService';
import type { GetStaffRow } from 'shared';
import {
  COLUMNS,
  DEFAULT_FILTERS,
  FILTERS,
  type Filters,
  ColumnKey,
} from './_components/staffTable/constants';
import type { PanelMode } from './_components/staffPanel/types';
import { useInfoModal } from '@/components/infoModal/useInfoModal';
import { useAuth } from '@/contexts/AuthProvider';

export default function AdminPage() {
  const { isSuperadmin } = useAuth();

  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const { infoModal, showInfo } = useInfoModal();

  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(false);
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [isColdStorageOpen, setIsColdStorageOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<PanelMode>('edit');

  return (
    <div className="flex-1 bg-gray-50 flex flex-col">
      <main className="flex-1 w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-block bg-orange-100 text-orange-800 text-xs font-semibold px-2.5 py-0.5 rounded mb-2">
              ADMIN
            </span>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-gray-900">
              Staff Management
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Create and manage staff accounts and permissions.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/dashboard/deleted-items"
              className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-sm font-medium px-4 py-2 hover:bg-gray-100 transition cursor-pointer"
            >
              <ArchiveRestore size={16} />
              Deleted Items
            </Link>
            <button
              type="button"
              onClick={() => setIsColdStorageOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-sm font-medium px-4 py-2 hover:bg-gray-100 transition cursor-pointer"
            >
              <Snowflake size={16} />
              Cold Storage
            </button>
            <button
              type="button"
              onClick={() => setIsAuditLogOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-sm font-medium px-4 py-2 hover:bg-gray-100 transition cursor-pointer"
            >
              <ClipboardList size={16} />
              View Audit Log
            </button>
            <button
              type="button"
              onClick={() => {
                setPanelMode('create');
                setIsPanelOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white text-sm font-medium px-4 py-2 hover:bg-indigo-700 transition cursor-pointer"
            >
              <UserPlus size={16} />
              Create Account
            </button>
          </div>
        </div>

        <DataTable<GetStaffRow, ColumnKey, Filters>
          title="Staff"
          exportFileName="staff"
          countLabel={(total) => `${total} members`}
          searchPlaceholder="Search staff..."
          filters={FILTERS}
          defaultFilters={DEFAULT_FILTERS}
          columns={COLUMNS}
          rowKey={(r) => r.id}
          defaultSortBy="role"
          defaultSortOrder="asc"
          fetchData={({ filters, ...params }) =>
            getStaffList({
              ...params,
              isActive: filters.isActive ?? undefined,
              role: filters.role ?? undefined,
            })
          }
          onRowClick={(row) => {
            if (row.role === 'superadmin' && !isSuperadmin) {
              showInfo({
                title: 'Restricted',
                message: 'Only a superadmin can modify this account.',
                severity: 'warning',
              });
              return;
            }

            setSelectedStaffId(row.id);
            setPanelMode('edit');
            setIsPanelOpen(true);
          }}
          isRowSelected={(r) => r.id === selectedStaffId}
          emptyMessage="No staff accounts found."
          loadErrorMessage="Could not load staff. Try again."
          refreshKey={refreshKey}
          bodyOffsetClassName="top-12"
        />
      </main>

      {isPanelOpen && (
        <StaffPanel
          mode={panelMode}
          staffId={selectedStaffId}
          onClose={() => setIsPanelOpen(false)}
          onSave={() => setRefreshKey((k) => k + 1)}
          showInfo={showInfo}
        />
      )}
      {isAuditLogOpen && (
        <AuditLogPanel onClose={() => setIsAuditLogOpen(false)} />
      )}
      {isColdStorageOpen && (
        <ColdStorageSettingsModal onClose={() => setIsColdStorageOpen(false)} />
      )}
      {infoModal}
    </div>
  );
}
