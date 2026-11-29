'use client';

import { useState } from 'react';
import type { Case } from 'shared';
import DataTable from '@/components/dataTable';
import type { DataTableColumn, FilterDef } from '@/components/dataTable/types';
import SidePanel from '@/components/sidePanel';
import { useSidePanel } from '@/components/sidePanel/useSidePanel';
import LoadingButton from '@/components/loadingButton';
import PillBadge from '@/components/pillBadge';
import PlanTypePill from '@/components/planTypePill';
import { fieldClass, labelClass } from '@/components/formStyles';
import { getCases } from '@/services/caseService';
import { placeInColdStorage } from '@/services/coldStorageService';
import { formatDate } from '@/utils/format';
import { toDateInputValue } from '@/utils/toDateInputValue';

type CaseColumn = 'deceased_name' | 'plantype' | 'datecreated';

type CaseFilters = { unidentifiedOnly: boolean | null };

const DEFAULT_FILTERS: CaseFilters = { unidentifiedOnly: null };

const FILTERS: FilterDef<CaseFilters>[] = [
  {
    type: 'select',
    key: 'unidentifiedOnly',
    options: [
      { label: 'All cases', value: null },
      { label: 'Unidentified only', value: true },
    ],
  },
];

/**
 * Places a case's body in cold storage. Lists every case not already in
 * storage, including ones still at intake (unidentified bodies usually have
 * no contract yet).
 */
export default function PlaceInColdStoragePanel({
  turnoverdays,
  onClose,
  onSaved,
}: {
  turnoverdays: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { isShown, requestClose } = useSidePanel(onClose);
  const [selected, setSelected] = useState<Case | null>(null);
  const [startdate, setStartdate] = useState(() =>
    toDateInputValue(new Date()),
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const deadline = (() => {
    if (!startdate) return null;
    const date = new Date(`${startdate}T00:00:00`);
    date.setDate(date.getDate() + turnoverdays);
    return date;
  })();

  const columns: DataTableColumn<Case, CaseColumn>[] = [
    {
      key: 'deceased_name',
      label: 'Deceased',
      render: (row) => (
        <span className="flex items-center gap-2">
          {row.deceased_name}
          {row.isunidentified && (
            <PillBadge variant="warning">Unidentified</PillBadge>
          )}
        </span>
      ),
      exportValue: (row) => row.deceased_name,
    },
    {
      key: 'plantype',
      label: 'Plan',
      render: (row) => <PlanTypePill plantype={row.plantype} />,
      exportValue: (row) => row.plantype,
    },
    {
      key: 'datecreated',
      label: 'Taken in',
      render: (row) => formatDate(row.datecreated),
    },
  ];

  async function save() {
    if (!selected) {
      setError('Select the case to place in cold storage.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await placeInColdStorage({
        caseid: selected.caseid,
        startdate: startdate || undefined,
        notes: notes.trim() || null,
      });
      onSaved();
      requestClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setIsSaving(false);
    }
  }

  return (
    <SidePanel
      shown={isShown}
      onRequestClose={requestClose}
      ariaLabel="Place in cold storage"
      badge="COLD STORAGE"
      badgeClassName="bg-sky-100 text-sky-800"
      title="Place in Cold Storage"
      subtitle={`Bodies are turned over to the LGU after ${turnoverdays} days unless claimed.`}
      widthClassName="sm:w-4xl"
    >
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Select case</h3>
          <p className="mt-1 text-xs text-gray-500">
            {selected
              ? `Selected: ${selected.deceased_name} (case #${selected.caseid})`
              : 'Register the body through Intake first if it has no case yet.'}
          </p>
        </div>
        <DataTable<Case, CaseColumn, CaseFilters>
          title="Cases"
          countLabel={(total) => `${total} cases`}
          searchPlaceholder="Search cases..."
          filters={FILTERS}
          defaultFilters={DEFAULT_FILTERS}
          columns={columns}
          rowKey={(row) => row.caseid}
          defaultSortBy="datecreated"
          defaultSortOrder="desc"
          pageSize={6}
          onRowClick={(row) => {
            setSelected(row);
            setError(null);
          }}
          isRowSelected={(row) => row.caseid === selected?.caseid}
          fetchData={({ filters, ...params }) =>
            getCases({
              ...params,
              sortBy: params.sortBy as never,
              includeUncontracted: true,
              notInColdStorage: true,
              unidentifiedOnly: filters.unidentifiedOnly ?? undefined,
            })
          }
          emptyMessage="No cases to place in cold storage."
          loadErrorMessage="Could not load cases. Try again."
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="cold-start" className={labelClass}>
              Placed in storage on
            </label>
            <input
              id="cold-start"
              type="date"
              value={startdate}
              onChange={(e) => setStartdate(e.target.value)}
              className={fieldClass}
            />
            {deadline && (
              <p className="mt-1 text-xs text-gray-500">
                Turnover deadline: {formatDate(deadline)}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="cold-notes" className={labelClass}>
              Notes <span className="text-gray-400">(optional)</span>
            </label>
            <input
              id="cold-notes"
              value={notes}
              maxLength={500}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Brought in by police, Brgy. 5"
              className={fieldClass}
            />
          </div>
        </div>

        {error && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <LoadingButton
          type="button"
          onClick={save}
          isLoading={isSaving}
          disabled={!selected}
          label="Place in cold storage"
          loadingLabel="Saving..."
          className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>
    </SidePanel>
  );
}
