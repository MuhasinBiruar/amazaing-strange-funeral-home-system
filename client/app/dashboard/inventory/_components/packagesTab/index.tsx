'use client';

import { useEffect, useState } from 'react';
import { Ban, Pencil, Plus, RotateCcw } from 'lucide-react';
import { packageSchema, type PackageWithCasket } from 'shared';
import DataTable from '@/components/dataTable';
import type {
  DataTableColumn,
  FilterDef,
  NumberRangeValue,
} from '@/components/dataTable/types';
import {
  discontinuePackage,
  getPackages,
  reactivatePackage,
} from '@/services/packageService';
import PillBadge from '@/components/pillBadge';
import ReasonModal from '@/components/reasonModal';
import { useInfoModal } from '@/components/infoModal/useInfoModal';
import { getCasketInventory } from '@/services/casketInventoryService';
import { formatCurrency } from '@/utils/format';
import PackagePanel from './packagePanel';

type ColumnKey =
  | 'packagename'
  | 'packagetype'
  | 'price'
  | 'caskettype'
  | 'discontinuedat'
  | 'manage';

type Filters = {
  packagetype: PackageWithCasket['packagetype'] | null;
  /** A casket id, `'none'` for packages without a casket, or `null` for all. */
  casket: number | 'none' | null;
  price: NumberRangeValue;
  status: 'active' | 'discontinued' | null;
};

const DEFAULT_FILTERS: Filters = {
  packagetype: null,
  casket: null,
  price: { min: null, max: null },
  status: 'active',
};

function matchesFilters(p: PackageWithCasket, f: Filters) {
  if (f.packagetype && p.packagetype !== f.packagetype) return false;
  if (f.casket === 'none' && p.casketid != null) return false;
  if (typeof f.casket === 'number' && p.casketid !== f.casket) return false;
  if (f.price.min !== null && p.price < f.price.min) return false;
  if (f.price.max !== null && p.price > f.price.max) return false;
  if (f.status === 'active' && p.discontinuedat !== null) return false;
  if (f.status === 'discontinued' && p.discontinuedat === null) return false;
  return true;
}

export default function PackagesTab() {
  const [editing, setEditing] = useState<PackageWithCasket | null | undefined>(
    undefined,
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [discontinuing, setDiscontinuing] =
    useState<PackageWithCasket | null>(null);
  const { infoModal, showInfo } = useInfoModal();
  const [caskets, setCaskets] = useState<
    { casketid: number; caskettype: string }[]
  >([]);

  useEffect(() => {
    const controller = new AbortController();
    getCasketInventory(controller.signal)
      .then((rows) =>
        setCaskets(
          [...rows].sort((a, b) => a.caskettype.localeCompare(b.caskettype)),
        ),
      )
      .catch((error) => {
        if (!controller.signal.aborted)
          console.error('Failed to load caskets for the filter:', error);
      });
    return () => controller.abort();
  }, [refreshKey]);

  const filters: FilterDef<Filters>[] = [
    {
      type: 'select',
      key: 'packagetype',
      options: [
        { label: 'All types', value: null },
        ...packageSchema.shape.packagetype.options.map((type) => ({
          label: type,
          value: type,
        })),
      ],
    },
    {
      type: 'select',
      key: 'casket',
      options: [
        { label: 'All caskets', value: null },
        ...caskets.map((c) => ({ label: c.caskettype, value: c.casketid })),
        { label: 'No casket', value: 'none' },
      ],
    },
    { type: 'numberRange', key: 'price', label: 'Price', prefix: '₱' },
    {
      type: 'select',
      key: 'status',
      options: [
        { label: 'Available packages', value: 'active' },
        { label: 'Discontinued packages', value: 'discontinued' },
        { label: 'All packages', value: null },
      ],
    },
  ];

  async function reactivate(p: PackageWithCasket) {
    try {
      await reactivatePackage(p.packageid);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      await showInfo({
        title: "Couldn't make the package available",
        message: error instanceof Error ? error.message : 'Try again.',
        severity: 'error',
      });
    }
  }

  const columns: DataTableColumn<PackageWithCasket, ColumnKey>[] = [
    { key: 'packagename', label: 'Package', render: (p) => p.packagename },
    { key: 'packagetype', label: 'Type', render: (p) => p.packagetype },
    { key: 'price', label: 'Price', render: (p) => formatCurrency(p.price) },
    {
      key: 'caskettype',
      label: 'Casket',
      render: (p) => p.caskettype ?? '—',
    },
    {
      key: 'discontinuedat',
      label: 'Status',
      cellClassName: 'px-5 py-3 text-gray-500',
      render: (p) =>
        p.discontinuedat ? (
          <span title={p.discontinuedreason ?? undefined}>
            <PillBadge variant="gray">Discontinued</PillBadge>
            {p.discontinuedreason && (
              <span className="mt-1 block max-w-52 truncate text-xs text-gray-400">
                {p.discontinuedreason}
              </span>
            )}
          </span>
        ) : (
          <PillBadge variant="success">Available</PillBadge>
        ),
      exportValue: (p) =>
        p.discontinuedat
          ? `Discontinued: ${p.discontinuedreason ?? ''}`
          : 'Available',
    },
    {
      key: 'manage',
      label: 'Manage',
      sortable: false,
      exportable: false,
      render: (p) => (
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => setEditing(p)}
            className="p-1.5 rounded-md text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
            aria-label={`Edit ${p.packagename}`}
            title="Edit"
          >
            <Pencil size={15} />
          </button>
          {p.discontinuedat ? (
            <button
              type="button"
              onClick={() => void reactivate(p)}
              className="p-1.5 rounded-md text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 cursor-pointer"
              aria-label={`Make ${p.packagename} available again`}
              title="Make available again"
            >
              <RotateCcw size={15} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDiscontinuing(p)}
              className="p-1.5 rounded-md text-gray-400 hover:text-amber-600 hover:bg-amber-50 cursor-pointer"
              aria-label={`Discontinue ${p.packagename}`}
              title="Discontinue"
            >
              <Ban size={15} />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer"
        >
          <Plus size={16} /> Create package
        </button>
      </div>
      <DataTable<PackageWithCasket, ColumnKey, Filters>
        title="Packages"
        exportFileName="packages"
        countLabel={(total) => `${total} packages`}
        searchPlaceholder="Search packages..."
        filters={filters}
        defaultFilters={DEFAULT_FILTERS}
        columns={columns}
        rowKey={(p) => p.packageid}
        deletable={(p) => ({ entitytype: 'package', id: p.packageid })}
        defaultSortBy="packagename"
        defaultSortOrder="asc"
        fetchData={async ({
          page,
          limit,
          search,
          sortBy,
          sortOrder,
          filters: active,
          signal,
        }) => {
          const all = await getPackages(signal);
          const filtered = all.filter(
            (p) =>
              matchesFilters(p, active) &&
              (!search ||
                `${p.packagename} ${p.packagetype} ${p.caskettype ?? ''}`
                  .toLowerCase()
                  .includes(search.toLowerCase())),
          );
          const sorted = [...filtered].sort((a, b) => {
            const key = sortBy === 'manage' ? 'packagename' : sortBy;
            if (key === 'discontinuedat') {
              const comparison =
                Number(a.discontinuedat !== null) -
                Number(b.discontinuedat !== null);
              return sortOrder === 'asc' ? comparison : -comparison;
            }
            const left = a[key];
            const right = b[key];
            const comparison =
              typeof left === 'number' && typeof right === 'number'
                ? left - right
                : String(left ?? '').localeCompare(String(right ?? ''));
            return sortOrder === 'asc' ? comparison : -comparison;
          });
          return {
            data: sorted.slice((page - 1) * limit, page * limit),
            meta: {
              total: sorted.length,
              page,
              limit,
              totalPages: Math.ceil(sorted.length / limit),
            },
          };
        }}
        refreshKey={refreshKey}
        emptyMessage="No packages found."
        loadErrorMessage="Could not load packages. Try again."
      />
      {editing !== undefined && (
        <PackagePanel
          package={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            setRefreshKey((key) => key + 1);
          }}
        />
      )}
      {discontinuing && (
        <ReasonModal
          heading={`Discontinue ${discontinuing.packagename}?`}
          description="It stays on contracts that already use it but can't be picked for new contracts. You can make it available again later."
          label="Reason for discontinuing"
          placeholder="e.g. The supplier no longer makes this casket."
          confirmLabel="Discontinue"
          onConfirm={async (reason) => {
            await discontinuePackage(discontinuing.packageid, reason);
            setDiscontinuing(null);
            setRefreshKey((key) => key + 1);
          }}
          onClose={() => setDiscontinuing(null)}
        />
      )}
      {infoModal}
    </>
  );
}
