'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Snowflake, X } from 'lucide-react';
import { coldStorageSettingsSchema } from 'shared';
import LoadingButton from '@/components/loadingButton';
import { fieldClass, labelClass } from '@/components/formStyles';
import {
  getColdStorageSettings,
  saveColdStorageSettings,
} from '@/services/coldStorageService';

/**
 * Admin settings for cold storage: how many refrigeration slots there are
 * and how many days a body may stay before it's turned over to the LGU.
 */
export default function ColdStorageSettingsModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const [capacity, setCapacity] = useState('');
  const [turnoverdays, setTurnoverdays] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getColdStorageSettings(controller.signal)
      .then((settings) => {
        setCapacity(String(settings.capacity));
        setTurnoverdays(String(settings.turnoverdays));
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Failed to load cold storage settings:', err);
        setError('Could not load the settings.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function save() {
    const parsed = coldStorageSettingsSchema.safeParse({
      capacity: Number(capacity),
      turnoverdays: Number(turnoverdays),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setIsSaving(true);
    setError(null);
    setIsSaved(false);
    try {
      await saveColdStorageSettings(parsed.data);
      setIsSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setIsSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cold storage settings"
        className="bg-white rounded-xl shadow-lg max-w-md w-full p-6 space-y-4"
      >
        <div className="flex justify-between items-start">
          <div className="flex items-center gap-3 text-sky-600">
            <Snowflake size={22} />
            <h3 className="text-lg font-bold text-gray-900">
              Cold storage settings
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 size={14} className="animate-spin" /> Loading...
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cold-capacity" className={labelClass}>
                Refrigeration slots
              </label>
              <input
                id="cold-capacity"
                type="number"
                min={1}
                step={1}
                value={capacity}
                onChange={(e) => {
                  setCapacity(e.target.value);
                  setIsSaved(false);
                }}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="cold-days" className={labelClass}>
                Days before LGU turnover
              </label>
              <input
                id="cold-days"
                type="number"
                min={1}
                step={1}
                value={turnoverdays}
                onChange={(e) => {
                  setTurnoverdays(e.target.value);
                  setIsSaved(false);
                }}
                className={fieldClass}
              />
            </div>
          </div>
        )}

        <p className="text-xs text-gray-500">
          A new number of days applies to bodies placed in storage from now
          on; bodies already in storage keep their deadline.
        </p>

        {error && <p className="text-xs text-red-600">{error}</p>}
        {isSaved && !error && (
          <p className="text-xs text-emerald-600">Saved.</p>
        )}

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 text-sm font-bold text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition cursor-pointer"
          >
            Close
          </button>
          <LoadingButton
            type="button"
            onClick={save}
            isLoading={isSaving}
            disabled={isLoading}
            label="Save"
            loadingLabel="Saving..."
            className="flex-1 py-2 text-sm font-bold text-white rounded-lg bg-indigo-600 hover:bg-indigo-700 transition disabled:opacity-50 cursor-pointer"
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
