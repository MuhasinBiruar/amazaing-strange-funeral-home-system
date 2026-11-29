import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import type { Contract, ContractAmendment } from 'shared';
import { fieldClass, labelClass } from '@/components/formStyles';
import LoadingButton from '@/components/loadingButton';
import PillBadge from '@/components/pillBadge';
import {
  createContractAmendment,
  getContract,
  getContractAmendments,
  updateContract,
} from '@/services/contractService';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';
import { toDateInputValue } from '@/utils/toDateInputValue';

/** `yyyy-mm-dd` of a date-only value, or `''`. */
const dateValue = (value: Date | null) =>
  value ? toDateInputValue(value) : '';

/**
 * The case's contract: its burial deadline, the signed physical copy (when
 * it was signed and where it's filed), and every change made after it was
 * agreed. The total only changes by recording a change with an amount.
 */
export default function ContractSection({
  contractid,
  onSaved,
}: {
  contractid: number;
  onSaved: () => void;
}) {
  const [contract, setContract] = useState<Contract | null>(null);
  const [amendments, setAmendments] = useState<ContractAmendment[]>([]);
  const [deadline, setDeadline] = useState('');
  const [physicalSigned, setPhysicalSigned] = useState('');
  const [location, setLocation] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const [isAmending, setIsAmending] = useState(false);
  const [amendDescription, setAmendDescription] = useState('');
  const [amendAmount, setAmendAmount] = useState('');
  const [amendError, setAmendError] = useState<string | null>(null);
  const [isSavingAmendment, setIsSavingAmendment] = useState(false);

  const applyContract = useCallback((result: Contract) => {
    setContract(result);
    setDeadline(dateValue(result.burialdatedeadline));
    setPhysicalSigned(dateValue(result.physicalsigneddate));
    setLocation(result.physicalcopylocation ?? '');
  }, []);

  const loadAmendments = useCallback(
    (signal?: AbortSignal) =>
      getContractAmendments(contractid, signal)
        .then(setAmendments)
        .catch((error) => {
          if (signal?.aborted) return;
          console.error('Failed to load contract changes:', error);
        }),
    [contractid],
  );

  useEffect(() => {
    const controller = new AbortController();

    getContract(contractid, controller.signal)
      .then(applyContract)
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error('Failed to load contract:', error);
        setLoadError('Could not load the contract.');
      });
    void loadAmendments(controller.signal);

    return () => controller.abort();
  }, [contractid, applyContract, loadAmendments]);

  const signedDate = contract ? dateValue(contract.signeddate) : '';
  const isChanged =
    contract !== null &&
    (deadline !== dateValue(contract.burialdatedeadline) ||
      physicalSigned !== dateValue(contract.physicalsigneddate) ||
      location.trim() !== (contract.physicalcopylocation ?? ''));

  async function handleSave() {
    if (!contract) return;
    if (!deadline) {
      setSaveError('Pick a burial deadline.');
      return;
    }
    if (deadline < signedDate) {
      setSaveError("The burial deadline can't be before the signed date.");
      return;
    }
    if (physicalSigned && physicalSigned < signedDate) {
      setSaveError(
        "The physical copy can't be signed before the contract was made.",
      );
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setIsSaved(false);

    try {
      const updated = await updateContract(contractid, {
        burialdatedeadline: deadline,
        physicalsigneddate: physicalSigned || null,
        physicalcopylocation: location.trim() || null,
      });
      applyContract(updated);
      setIsSaved(true);
      void loadAmendments();
      onSaved();
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : 'Could not save the contract. Try again.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleAmend() {
    const description = amendDescription.trim();
    const amount = amendAmount.trim() === '' ? 0 : Number(amendAmount);
    if (!description) {
      setAmendError('Describe the change.');
      return;
    }
    if (!Number.isFinite(amount)) {
      setAmendError('Enter a valid amount, or leave it blank.');
      return;
    }

    setIsSavingAmendment(true);
    setAmendError(null);
    try {
      const updated = await createContractAmendment(contractid, {
        description,
        amountchange: amount,
      });
      applyContract(updated);
      setIsAmending(false);
      setAmendDescription('');
      setAmendAmount('');
      void loadAmendments();
      onSaved();
    } catch (error) {
      setAmendError(
        error instanceof Error ? error.message : 'Could not save the change.',
      );
    } finally {
      setIsSavingAmendment(false);
    }
  }

  const amendAmountNumber = Number(amendAmount) || 0;

  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
        Contract
      </h3>

      {loadError && <p className="text-sm text-red-500">{loadError}</p>}

      {!contract && !loadError && (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 size={14} className="animate-spin" />
          Loading contract...
        </div>
      )}

      {contract && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className={labelClass}>Contract made</p>
              <p className="text-sm text-gray-700">
                {formatDate(contract.signeddate)}
              </p>
            </div>
            <div>
              <p className={labelClass}>Total</p>
              <p className="text-sm text-gray-700">
                {formatCurrency(contract.totalamount)}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="burialdatedeadline" className={labelClass}>
              Burial deadline
            </label>
            <input
              id="burialdatedeadline"
              type="date"
              min={signedDate}
              value={deadline}
              onChange={(e) => {
                setDeadline(e.target.value);
                setIsSaved(false);
                setSaveError(null);
              }}
              className={fieldClass}
            />
            <p className="text-xs text-gray-500 mt-1">
              The service status is updated to match the new deadline.
            </p>
          </div>

          <div className="rounded-md border border-gray-200 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-gray-800">
                Physical copy
              </p>
              {contract.physicalsigneddate ? (
                <PillBadge variant="success">
                  Signed {formatDate(contract.physicalsigneddate)}
                </PillBadge>
              ) : (
                <PillBadge variant="warning">Not yet signed</PillBadge>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="physicalsigneddate" className={labelClass}>
                  Date signed
                </label>
                <input
                  id="physicalsigneddate"
                  type="date"
                  min={signedDate}
                  value={physicalSigned}
                  onChange={(e) => {
                    setPhysicalSigned(e.target.value);
                    setIsSaved(false);
                    setSaveError(null);
                  }}
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor="physicalcopylocation" className={labelClass}>
                  Filed at <span className="text-gray-400">(optional)</span>
                </label>
                <input
                  id="physicalcopylocation"
                  value={location}
                  maxLength={255}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    setIsSaved(false);
                    setSaveError(null);
                  }}
                  placeholder="e.g. Cabinet B, 2026 folder"
                  className={fieldClass}
                />
              </div>
            </div>
            <p className="text-xs text-gray-500">
              Clear the date if the copy turns out not to be signed yet.
            </p>
          </div>

          {saveError && <p className="text-xs text-red-500">{saveError}</p>}
          {isSaved && !saveError && (
            <p className="text-xs text-emerald-600">Saved.</p>
          )}

          <LoadingButton
            type="button"
            isLoading={isSaving}
            onClick={handleSave}
            disabled={!isChanged}
            label="Save contract"
            loadingLabel="Saving..."
            className="flex items-center gap-1.5 text-sm bg-indigo-600 text-white rounded-md px-3 py-1.5 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          />

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-gray-800">
                Changes since the agreement
              </p>
              {!isAmending && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAmending(true);
                    setAmendError(null);
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                >
                  <Plus size={13} /> Record a change
                </button>
              )}
            </div>

            {isAmending && (
              <div className="rounded-md border border-indigo-100 bg-indigo-50/50 p-3 space-y-2">
                <div>
                  <label htmlFor="amend-description" className={labelClass}>
                    What changed
                  </label>
                  <textarea
                    id="amend-description"
                    value={amendDescription}
                    onChange={(e) => {
                      setAmendDescription(e.target.value);
                      setAmendError(null);
                    }}
                    rows={2}
                    maxLength={500}
                    placeholder="e.g. Added one more day of viewing."
                    className={fieldClass}
                    disabled={isSavingAmendment}
                  />
                </div>
                <div>
                  <label htmlFor="amend-amount" className={labelClass}>
                    Change to the total (PHP){' '}
                    <span className="text-gray-400">
                      (negative to lower it; blank if none)
                    </span>
                  </label>
                  <input
                    id="amend-amount"
                    type="number"
                    step="0.01"
                    value={amendAmount}
                    onChange={(e) => {
                      setAmendAmount(e.target.value);
                      setAmendError(null);
                    }}
                    placeholder="e.g. 2500"
                    className={fieldClass}
                    disabled={isSavingAmendment}
                  />
                  {amendAmountNumber !== 0 && (
                    <p className="mt-1 text-xs text-gray-500">
                      New total:{' '}
                      {formatCurrency(contract.totalamount + amendAmountNumber)}
                    </p>
                  )}
                </div>
                {amendError && (
                  <p className="text-xs text-red-500">{amendError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAmending(false);
                      setAmendDescription('');
                      setAmendAmount('');
                      setAmendError(null);
                    }}
                    disabled={isSavingAmendment}
                    className="rounded border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <LoadingButton
                    type="button"
                    isLoading={isSavingAmendment}
                    onClick={handleAmend}
                    disabled={!amendDescription.trim()}
                    label="Save change"
                    loadingLabel="Saving..."
                    className="flex items-center gap-1.5 rounded bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  />
                </div>
              </div>
            )}

            {amendments.length === 0 ? (
              <p className="text-xs text-gray-400">
                No changes since the contract was made.
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                {amendments.map((a) => (
                  <li key={a.amendmentid} className="px-3 py-2 text-xs">
                    <p className="text-gray-800">{a.description}</p>
                    <p className="mt-0.5 text-gray-400">
                      {formatDateTime(a.createdat)}
                      {a.createdby_name ? ` · ${a.createdby_name}` : ''}
                      {a.amountchange !== 0 &&
                        ` · ${a.amountchange > 0 ? '+' : '−'}${formatCurrency(Math.abs(a.amountchange))} (total ${formatCurrency(a.previoustotal)} → ${formatCurrency(a.newtotal)})`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
