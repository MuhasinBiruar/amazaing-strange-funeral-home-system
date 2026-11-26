'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert, X } from 'lucide-react';
import { DELETION_REASON_MAX } from 'shared';
import LoadingButton from '@/components/loadingButton';

/**
 * Confirms an action that needs a written reason, e.g. discontinuing a
 * package or voiding a receipt.
 *
 * @param onConfirm Runs the action with the trimmed reason; throwing keeps
 * the modal open with the error shown.
 */
export default function ReasonModal({
  heading,
  description,
  label,
  placeholder,
  confirmLabel,
  loadingLabel = 'Saving...',
  onConfirm,
  onClose,
}: {
  heading: string;
  description: string;
  label: string;
  placeholder?: string;
  confirmLabel: string;
  loadingLabel?: string;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('Enter the reason.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onConfirm(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setIsSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        className="bg-white rounded-xl shadow-lg max-w-md w-full p-6 space-y-4 animate-in zoom-in-95 duration-200"
      >
        <div className="flex justify-between items-start">
          <div className="flex items-center gap-3 text-amber-600">
            <TriangleAlert size={24} />
            <h3 className="text-lg font-bold text-gray-900">{heading}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <p className="text-sm text-gray-600">{description}</p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleConfirm();
          }}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor="reason-modal-input"
              className="block text-sm text-gray-700 mb-1.5"
            >
              {label} <span className="text-gray-400">(required)</span>
            </label>
            <textarea
              id="reason-modal-input"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              disabled={isSaving}
              rows={3}
              maxLength={DELETION_REASON_MAX}
              placeholder={placeholder}
              autoFocus
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-amber-400 focus:border-amber-400"
            />
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="flex-1 py-2 text-sm font-bold text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Cancel
            </button>
            <LoadingButton
              type="submit"
              isLoading={isSaving}
              disabled={!reason.trim() || isSaving}
              label={confirmLabel}
              loadingLabel={loadingLabel}
              className="flex-1 py-2 text-sm font-bold text-white rounded-lg bg-amber-600 hover:bg-amber-700 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            />
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
