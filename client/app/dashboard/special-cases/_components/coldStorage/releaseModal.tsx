'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Snowflake, X } from 'lucide-react';
import {
  COLD_STORAGE_OUTCOME_LABELS,
  coldStorageOutcomeEnum,
  type ColdStorageOutcome,
  type ColdStorageRow,
} from 'shared';
import LoadingButton from '@/components/loadingButton';
import { fieldClass, labelClass } from '@/components/formStyles';
import { releaseFromColdStorage } from '@/services/coldStorageService';
import { toDateInputValue } from '@/utils/toDateInputValue';

/** Records how a body left cold storage. */
export default function ReleaseModal({
  stay,
  onClose,
  onReleased,
}: {
  stay: ColdStorageRow;
  onClose: () => void;
  onReleased: () => void;
}) {
  const [outcome, setOutcome] = useState<ColdStorageOutcome>(
    stay.days_left !== null && stay.days_left < 0 ? 'turned_over' : 'claimed',
  );
  const [enddate, setEnddate] = useState(() => toDateInputValue(new Date()));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function save() {
    setIsSaving(true);
    setError(null);
    try {
      await releaseFromColdStorage(stay.storageid, {
        outcome,
        enddate: enddate || undefined,
        notes: notes.trim() || null,
      });
      onReleased();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setIsSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Release from cold storage"
        className="bg-white rounded-xl shadow-lg max-w-md w-full p-6 space-y-4 animate-in zoom-in-95 duration-200"
      >
        <div className="flex justify-between items-start">
          <div className="flex items-center gap-3 text-sky-600">
            <Snowflake size={22} />
            <h3 className="text-lg font-bold text-gray-900">
              Release {stay.deceased_name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 disabled:opacity-40 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div>
          <label htmlFor="release-outcome" className={labelClass}>
            What happened
          </label>
          <select
            id="release-outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as ColdStorageOutcome)}
            className={`${fieldClass} cursor-pointer`}
          >
            {coldStorageOutcomeEnum.options.map((o) => (
              <option key={o} value={o}>
                {COLD_STORAGE_OUTCOME_LABELS[o]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="release-date" className={labelClass}>
            Date
          </label>
          <input
            id="release-date"
            type="date"
            value={enddate}
            onChange={(e) => setEnddate(e.target.value)}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="release-notes" className={labelClass}>
            Notes <span className="text-gray-400">(optional)</span>
          </label>
          <textarea
            id="release-notes"
            value={notes}
            maxLength={500}
            rows={2}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Claimed by the brother; ID checked."
            className={fieldClass}
          />
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="flex-1 py-2 text-sm font-bold text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <LoadingButton
            type="button"
            onClick={save}
            isLoading={isSaving}
            label="Release"
            loadingLabel="Saving..."
            className="flex-1 py-2 text-sm font-bold text-white rounded-lg bg-indigo-600 hover:bg-indigo-700 transition disabled:opacity-50 cursor-pointer"
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
