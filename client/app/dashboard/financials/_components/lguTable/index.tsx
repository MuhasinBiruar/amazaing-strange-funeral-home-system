'use client';

import { useState } from 'react';
import DataTable from '@/components/dataTable';
import { formatCurrency, formatDate, titleCase } from '@/utils/format';
import type {
  DataTableColumn,
  DateRangeValue,
  FilterDef,
} from '@/components/dataTable/types';
import { getLguCases } from '@/services/lguCasesService';
import type { GetLguCasesRow } from 'shared';
import EditLguCasePanel from './editLguCasePanel';
import ReimbursementStatusPill from '@/components/reimbursementStatusPill';
import ServiceStatusPill from '@/components/serviceStatusPill';
import ServiceStatusLegend from '@/components/serviceStatusLegend';

type ColumnKey = keyof GetLguCasesRow;

type Filters = {
  status: GetLguCasesRow['reimbursementstatus'] | null;
  dateRange: DateRangeValue;
};

const DEFAULT_FILTERS: Filters = {
  status: null,
  dateRange: { from: null, to: null },
};

const FILTERS: FilterDef<Filters>[] = [
  {
    type: 'select',
    key: 'status',
    options: [
      { label: 'All statuses', value: null },
      { label: 'Pending', value: 'pending' },
      { label: 'Approved', value: 'approved' },
      { label: 'Released', value: 'released' },
      { label: 'Rejected', value: 'rejected' },
    ],
  },
  {
    type: 'dateRange',
    key: 'dateRange',
    label: 'Filter by date created',
  },
];

export default function LguTable({
  initialSearch,
}: {
  /** Prefills the search, e.g. from a notification link. */
  initialSearch?: string;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [editing, setEditing] = useState<GetLguCasesRow | null>(null);

  const columns: DataTableColumn<GetLguCasesRow, ColumnKey>[] = [
    {
      key: 'deceased_name',
      label: 'Deceased name',
      widthClassName: 'w-50',
      cellClassName: 'px-5 py-3 text-gray-900 wrap-break-word',
      render: (l) => l.deceased_name,
    },
    {
      key: 'lguname',
      label: 'LGU',
      widthClassName: 'w-40',
      cellClassName: 'px-5 py-3 text-gray-500 wrap-break-word',
      render: (l) => l.lguname ?? '—',
    },
    {
      key: 'reimbursementstatus',
      label: 'Reimbursement status',
      widthClassName: 'w-40',
      render: (l) => (
        <span title={l.rejectionreason ?? undefined}>
          <ReimbursementStatusPill status={l.reimbursementstatus} />
          {l.rejectionreason && (
            <span className="mt-1 block max-w-40 truncate text-xs text-red-600">
              {l.rejectionreason}
            </span>
          )}
        </span>
      ),
      exportValue: (l) =>
        l.rejectionreason
          ? `${titleCase(l.reimbursementstatus)}: ${l.rejectionreason}`
          : titleCase(l.reimbursementstatus),
    },
    {
      key: 'datecreated',
      label: 'Taken in',
      widthClassName: 'w-32',
      render: (l) => formatDate(l.datecreated),
    },
    {
      key: 'documentssubmitteddate',
      label: 'Docs submitted',
      widthClassName: 'w-32',
      render: (l) => formatDate(l.documentssubmitteddate),
    },
    {
      key: 'expectedreleasedate',
      label: 'Release (expected / actual)',
      widthClassName: 'w-44',
      render: (l) =>
        l.actualreleasedate ? (
          <span className="text-emerald-700">
            {formatDate(l.actualreleasedate)}
          </span>
        ) : (
          formatDate(l.expectedreleasedate)
        ),
      exportValue: (l) =>
        l.actualreleasedate
          ? `Released ${formatDate(l.actualreleasedate)}`
          : `Expected ${formatDate(l.expectedreleasedate)}`,
    },
    {
      key: 'reimbursementamount',
      label: 'Reimbursement amount',
      widthClassName: 'w-40',
      render: (l) => formatCurrency(l.reimbursementamount),
    },
    {
      key: 'servicestatus',
      label: 'Service status',
      widthClassName: 'w-32',
      render: (l) => <ServiceStatusPill status={l.servicestatus} />,
      exportValue: (l) => titleCase(l.servicestatus),
    },
    {
      key: 'lgucaseid',
      label: 'Actions',
      exportable: false,
      widthClassName: 'w-28',
      render: (row) => (
        <button
          type="button"
          onClick={() => setEditing(row)}
          className="text-indigo-600 hover:text-indigo-700 hover:underline cursor-pointer text-sm font-medium"
        >
          Edit
        </button>
      ),
    },
  ];

  return (
    <>
      <DataTable<GetLguCasesRow, ColumnKey, Filters>
        title="LGU reimbursement log"
        exportFileName="lgu-reimbursements"
        countLabel={(total) => `${total} cases`}
        searchPlaceholder="Search by deceased name or case ID..."
        initialSearch={initialSearch}
        filters={FILTERS}
        defaultFilters={DEFAULT_FILTERS}
        columns={columns}
        bodyOffsetClassName="top-17.25"
        rowKey={(l) => l.lgucaseid}
        deletable={(l) => ({ entitytype: 'case', id: l.caseid })}
        defaultSortBy="deceased_name"
        defaultSortOrder="desc"
        fetchData={({ filters, ...params }) =>
          getLguCases({
            ...params,
            status: filters.status ?? undefined,
            startDate: filters.dateRange.from ?? undefined,
            endDate: filters.dateRange.to ?? undefined,
          })
        }
        emptyMessage="No LGU cases match your search."
        legend={<ServiceStatusLegend plans={['LGU']} />}
        loadErrorMessage="Could not load LGU cases. Try again."
        refreshKey={refreshKey}
      />

      {editing && (
        <EditLguCasePanel
          lguCase={editing}
          onClose={() => setEditing(null)}
          onSuccess={() => setRefreshKey((k) => k + 1)}
        />
      )}
    </>
  );
}
