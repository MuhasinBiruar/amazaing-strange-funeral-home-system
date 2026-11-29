'use client';

import { useEffect, useState } from 'react';
import { Plus, Snowflake } from 'lucide-react';
import {
  COLD_STORAGE_OUTCOME_LABELS,
  type ColdStorageRow,
  type ColdStorageSummary,
} from 'shared';
import DataTable from '@/components/dataTable';
import type {
  DataTableColumn,
  DateRangeValue,
  FilterDef,
} from '@/components/dataTable/types';
import PillBadge from '@/components/pillBadge';
import {
  getColdStorage,
  getColdStorageSummary,
} from '@/services/coldStorageService';
import { formatDate } from '@/utils/format';
import PlaceInColdStoragePanel from './placePanel';
import ReleaseModal from './releaseModal';

type ColumnKey = keyof ColdStorageRow | 'actions';

type Filters = {
  state: 'open' | 'closed' | 'all';
  dateRange: DateRangeValue;
};

const DEFAULT_FILTERS: Filters = {
  state: 'open',
  dateRange: { from: null, to: null },
};

const FILTERS: FilterDef<Filters>[] = [
  {
    type: 'select',
    key: 'state',
    options: [
      { label: 'In storage', value: 'open' },
      { label: 'Released', value: 'closed' },
      { label: 'All', value: 'all' },
    ],
  },
  { type: 'dateRange', key: 'dateRange', label: 'Filter by date placed' },
];

function daysLeftLabel(days: number) {
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'Due today';
  return `${days} day${days === 1 ? '' : 's'} left`;
}

/**
 * Bodies kept in cold storage (often unidentified ones brought in by police)
 * with how long each may stay before it's turned over to the LGU, and how
 * many refrigeration slots are free.
 */
export default function ColdStorageTab() {
  const [summary, setSummary] = useState<ColdStorageSummary | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isPlacing, setIsPlacing] = useState(false);
  const [releasing, setReleasing] = useState<ColdStorageRow | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getColdStorageSummary(controller.signal)
      .then(setSummary)
      .catch((error) => {
        if (!controller.signal.aborted)
          console.error('Failed to load cold storage summary:', error);
      });
    return () => controller.abort();
  }, [refreshKey]);

  const refresh = () => setRefreshKey((k) => k + 1);
  const isFull = summary !== null && summary.occupied >= summary.capacity;

  const columns: DataTableColumn<ColdStorageRow, ColumnKey>[] = [
    {
      key: 'deceased_name',
      label: 'Deceased',
      widthClassName: 'w-56',
      cellClassName: 'px-5 py-3 text-gray-900 wrap-break-word',
      render: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          {row.deceased_name}
          {row.isunidentified && (
            <PillBadge variant="warning">Unidentified</PillBadge>
          )}
        </span>
      ),
      exportValue: (row) =>
        `${row.deceased_name}${row.isunidentified ? ' (unidentified)' : ''}`,
    },
    {
      key: 'lguname',
      label: 'LGU',
      widthClassName: 'w-36',
      render: (row) => row.lguname ?? '—',
    },
    {
      key: 'startdate',
      label: 'Placed',
      widthClassName: 'w-32',
      render: (row) => formatDate(row.startdate),
    },
    {
      key: 'turnoverdeadline',
      label: 'Turnover deadline',
      widthClassName: 'w-44',
      render: (row) =>
        row.days_left === null ? (
          formatDate(row.turnoverdeadline)
        ) : (
          <span className="flex flex-col items-center gap-1">
            {formatDate(row.turnoverdeadline)}
            <PillBadge
              variant={
                row.days_left < 0
                  ? 'error'
                  : row.days_left <= 3
                    ? 'warning'
                    : 'gray'
              }
            >
              {daysLeftLabel(row.days_left)}
            </PillBadge>
          </span>
        ),
      exportValue: (row) => formatDate(row.turnoverdeadline),
    },
    {
      key: 'outcome',
      label: 'Released',
      widthClassName: 'w-44',
      render: (row) =>
        row.outcome
          ? `${COLD_STORAGE_OUTCOME_LABELS[row.outcome]} · ${formatDate(row.enddate)}`
          : '—',
    },
    {
      key: 'notes',
      label: 'Notes',
      widthClassName: 'w-52',
      cellClassName: 'px-5 py-3 text-gray-500 wrap-break-word',
      render: (row) => row.notes ?? '—',
    },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      exportable: false,
      widthClassName: 'w-28',
      render: (row) =>
        row.enddate === null ? (
          <button
            type="button"
            onClick={() => setReleasing(row)}
            className="rounded border border-indigo-200 px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 cursor-pointer"
          >
            Release
          </button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="flex items-center gap-2 font-medium text-gray-900">
            <Snowflake size={16} className="text-sky-600" />
            {summary
              ? `${summary.occupied} of ${summary.capacity} slots used`
              : 'Loading...'}
          </span>
          {summary && (
            <>
              <span className="text-gray-500">
                Turnover after {summary.turnoverdays} days
              </span>
              {summary.overdue > 0 && (
                <PillBadge variant="error">
                  {summary.overdue} overdue
                </PillBadge>
              )}
              {summary.duesoon > 0 && (
                <PillBadge variant="warning">
                  {summary.duesoon} due within 3 days
                </PillBadge>
              )}
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsPlacing(true)}
          disabled={!summary || isFull}
          title={isFull ? 'Cold storage is full' : undefined}
          className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <Plus size={16} />
          Place in cold storage
        </button>
      </div>

      <DataTable<ColdStorageRow, ColumnKey, Filters>
        title="Cold storage"
        exportFileName="cold-storage"
        countLabel={(total) => `${total} ${total === 1 ? 'body' : 'bodies'}`}
        searchPlaceholder="Search name, case no., notes..."
        filters={FILTERS}
        defaultFilters={DEFAULT_FILTERS}
        columns={columns}
        rowKey={(row) => row.storageid}
        defaultSortBy="turnoverdeadline"
        defaultSortOrder="asc"
        refreshKey={refreshKey}
        fetchData={({ filters, ...params }) =>
          getColdStorage({
            ...params,
            sortBy: params.sortBy === 'actions' ? 'turnoverdeadline' : params.sortBy,
            state: filters.state,
            startDate: filters.dateRange.from ?? undefined,
            endDate: filters.dateRange.to ?? undefined,
          })
        }
        emptyMessage="No bodies in cold storage."
        loadErrorMessage="Could not load cold storage. Try again."
      />

      {isPlacing && summary && (
        <PlaceInColdStoragePanel
          turnoverdays={summary.turnoverdays}
          onClose={() => setIsPlacing(false)}
          onSaved={refresh}
        />
      )}

      {releasing && (
        <ReleaseModal
          stay={releasing}
          onClose={() => setReleasing(null)}
          onReleased={() => {
            setReleasing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
