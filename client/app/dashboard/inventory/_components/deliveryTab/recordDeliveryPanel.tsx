'use client';

import { useEffect, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import {
  createCasketDeliveryBatchQuerySchema,
  createFormalinDeliveryQuerySchema,
  type CasketInventory,
  type FormalinInventory,
} from 'shared';
import SidePanel from '@/components/sidePanel';
import { useSidePanel } from '@/components/sidePanel/useSidePanel';
import LoadingButton from '@/components/loadingButton';
import { fieldClass, labelClass } from '@/components/formStyles';
import CasketSelector from './casketSelector';
import { getFormalinInventory } from '@/services/formalinInventoryService';
import {
  createCasketDeliveryBatch,
  createFormalinDelivery,
} from '@/services/deliveryService';
import { formatCurrency } from '@/utils/format';
import type { DeliveryType } from '.';
import { toDateInputValue } from '@/utils/toDateInputValue';

const formatLiters = (value: number) =>
  `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} L`;

/** One casket on the delivery, with what was received and paid for it. */
interface CasketLine {
  casket: CasketInventory;
  quantity: string;
  totalPaid: string;
}

/**
 * Slide-in panel for recording an incoming delivery, which also adds the
 * quantity received to stock. A casket delivery can list several caskets
 * (one line each) under one date and supplier reference number.
 *
 * @param onSaved Called after a successful save with the server's low-stock
 * warning(s), if stock is still at or below its minimum.
 */
export default function RecordDeliveryPanel({
  type,
  onClose,
  onSaved,
}: {
  type: DeliveryType;
  onClose: () => void;
  onSaved: (warning: string | null) => void;
}) {
  const { isShown, requestClose } = useSidePanel(onClose);

  // Casket stock is loaded by `CasketSelector`; only formalin is loaded here.
  const [formalin, setFormalin] = useState<FormalinInventory | null>(null);
  const [isLoadingFormalin, setIsLoadingFormalin] = useState(
    type === 'formalin',
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const [lines, setLines] = useState<CasketLine[]>([]);
  const [referenceno, setReferenceno] = useState('');
  const [quantity, setQuantity] = useState('');
  const [totalPaid, setTotalPaid] = useState('');
  const [deliverydate, setDeliverydate] = useState(() =>
    toDateInputValue(new Date()),
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (type !== 'formalin') return;

    const controller = new AbortController();
    getFormalinInventory(controller.signal)
      .then(setFormalin)
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Failed to load formalin stock:', err);
        setLoadError(
          'Could not load formalin stock. Close the panel and try again.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingFormalin(false);
      });

    return () => controller.abort();
  }, [type]);

  const quantityNumber = Number(quantity);
  const totalPaidNumber = Number(totalPaid);
  const hasQuantity = quantity !== '' && quantityNumber > 0;
  const unitCost =
    hasQuantity && totalPaid !== '' ? totalPaidNumber / quantityNumber : null;

  const linesTotal = lines.reduce(
    (sum, line) => sum + (Number(line.totalPaid) || 0),
    0,
  );

  function addCasket(casket: CasketInventory) {
    setError(null);
    setLines((prev) =>
      prev.some((line) => line.casket.casketid === casket.casketid)
        ? prev
        : [...prev, { casket, quantity: '', totalPaid: '' }],
    );
  }

  function updateLine(casketid: number, patch: Partial<CasketLine>) {
    setLines((prev) =>
      prev.map((line) =>
        line.casket.casketid === casketid ? { ...line, ...patch } : line,
      ),
    );
  }

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    let save: () => Promise<string | null>;
    if (type === 'casket') {
      const result = createCasketDeliveryBatchQuerySchema.safeParse({
        deliverydate,
        referenceno: referenceno.trim() || null,
        items: lines.map((line) => ({
          casketid: line.casket.casketid,
          quantityreceived: Number(line.quantity),
          totalamountpaid: Number(line.totalPaid),
        })),
      });
      if (!result.success) {
        setError(result.error.issues[0].message);
        return;
      }
      save = async () => {
        const { warnings } = await createCasketDeliveryBatch(result.data);
        return warnings.length > 0 ? warnings.join(' ') : null;
      };
    } else {
      const result = createFormalinDeliveryQuerySchema.safeParse({
        quantityreceived: quantityNumber,
        deliverydate,
        totalamountpaid: totalPaidNumber,
      });
      if (!result.success) {
        setError(result.error.issues[0].message);
        return;
      }
      save = async () => (await createFormalinDelivery(result.data)).warning;
    }

    setIsSaving(true);
    try {
      onSaved(await save());
    } catch (err) {
      setIsSaving(false);
      setError(
        err instanceof Error ? err.message : 'Failed to record delivery.',
      );
    }
  }

  const noun = type === 'casket' ? 'Casket' : 'Formalin';

  return (
    <SidePanel
      shown={isShown}
      onRequestClose={requestClose}
      ariaLabel={`Record ${noun.toLowerCase()} delivery`}
      badge="NEW DELIVERY"
      badgeClassName="bg-orange-100 text-orange-800"
      title={`Record ${noun} Delivery`}
      subtitle="The quantity received is added to stock."
    >
      <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="delivery-date" className={labelClass}>
                Delivery date
              </label>
              <input
                id="delivery-date"
                type="date"
                required
                value={deliverydate}
                onChange={(e) => setDeliverydate(e.target.value)}
                className={fieldClass}
              />
            </div>
            {type === 'casket' && (
              <div>
                <label htmlFor="delivery-reference" className={labelClass}>
                  Supplier ref. no.{' '}
                  <span className="text-gray-400">(optional)</span>
                </label>
                <input
                  id="delivery-reference"
                  value={referenceno}
                  maxLength={100}
                  onChange={(e) => setReferenceno(e.target.value)}
                  placeholder="e.g. DR-10482"
                  className={fieldClass}
                />
              </div>
            )}
          </div>

          {type === 'casket' ? (
            <>
              <div>
                <CasketSelector selected={null} onChange={addCasket} />
                <p className="mt-1.5 text-xs text-gray-500">
                  Pick each casket in this delivery; it&apos;s added below.
                </p>
              </div>

              {lines.length === 0 ? (
                <p className="rounded-md border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-400">
                  No caskets added yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {lines.map((line) => {
                    const lineQuantity = Number(line.quantity);
                    const lineUnit =
                      lineQuantity > 0 && line.totalPaid !== ''
                        ? Number(line.totalPaid) / lineQuantity
                        : null;
                    return (
                      <li
                        key={line.casket.casketid}
                        className="rounded-md border border-gray-200 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-gray-900">
                              {line.casket.caskettype}
                            </p>
                            <p className="text-xs text-gray-500">
                              Stock: {line.casket.currentstock}
                              {lineQuantity > 0 &&
                                Number.isInteger(lineQuantity) &&
                                ` → ${line.casket.currentstock + lineQuantity}`}{' '}
                              (minimum {line.casket.minimumthreshold})
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setLines((prev) =>
                                prev.filter(
                                  (l) =>
                                    l.casket.casketid !== line.casket.casketid,
                                ),
                              )
                            }
                            className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label={`Remove ${line.casket.caskettype}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor={`qty-${line.casket.casketid}`}
                              className={labelClass}
                            >
                              Quantity received
                            </label>
                            <input
                              id={`qty-${line.casket.casketid}`}
                              type="number"
                              required
                              min={1}
                              step={1}
                              value={line.quantity}
                              onChange={(e) =>
                                updateLine(line.casket.casketid, {
                                  quantity: e.target.value,
                                })
                              }
                              className={fieldClass}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`paid-${line.casket.casketid}`}
                              className={labelClass}
                            >
                              Amount paid (PHP)
                            </label>
                            <input
                              id={`paid-${line.casket.casketid}`}
                              type="number"
                              required
                              min="0"
                              step="0.01"
                              value={line.totalPaid}
                              onChange={(e) =>
                                updateLine(line.casket.casketid, {
                                  totalPaid: e.target.value,
                                })
                              }
                              className={fieldClass}
                            />
                          </div>
                        </div>
                        {lineUnit !== null && Number.isFinite(lineUnit) && (
                          <p className="text-xs text-gray-500">
                            {formatCurrency(lineUnit)} per casket
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {lines.length > 0 && (
                <p className="text-sm text-gray-700">
                  {lines.length} {lines.length === 1 ? 'casket' : 'caskets'} ·
                  Total paid{' '}
                  <span className="font-medium">
                    {formatCurrency(linesTotal)}
                  </span>
                </p>
              )}
            </>
          ) : (
            <>
              {isLoadingFormalin ? (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <Loader2 size={16} className="animate-spin text-indigo-600" />
                  Loading...
                </div>
              ) : loadError ? (
                <p className="text-sm text-red-600">{loadError}</p>
              ) : (
                formalin && (
                  <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-600">
                    Current stock:{' '}
                    <span className="font-medium text-gray-900">
                      {formatLiters(formalin.currentstock)}
                    </span>
                    {hasQuantity && (
                      <>
                        {' → '}
                        <span className="font-medium text-gray-900">
                          {formatLiters(formalin.currentstock + quantityNumber)}
                        </span>
                      </>
                    )}
                    <span className="block text-xs text-gray-500 mt-0.5">
                      Minimum {formatLiters(formalin.minimumthreshold)}
                    </span>
                  </div>
                )
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="delivery-quantity" className={labelClass}>
                    Liters received
                  </label>
                  <input
                    id="delivery-quantity"
                    type="number"
                    required
                    min={0.01}
                    step={0.01}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label htmlFor="delivery-total" className={labelClass}>
                    Total amount paid (PHP)
                  </label>
                  <input
                    id="delivery-total"
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={totalPaid}
                    onChange={(e) => setTotalPaid(e.target.value)}
                    className={fieldClass}
                  />
                </div>
              </div>
              {unitCost !== null && Number.isFinite(unitCost) && (
                <p className="text-xs text-gray-500">
                  {formatCurrency(unitCost)} per liter
                </p>
              )}
            </>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <footer className="px-5 py-4 border-t border-gray-200 shrink-0">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="text-sm border border-gray-200 rounded-lg px-4 py-2 text-gray-600 hover:bg-gray-50 cursor-pointer"
            >
              Cancel
            </button>
            <LoadingButton
              type="submit"
              isLoading={isSaving}
              disabled={
                type === 'formalin'
                  ? isLoadingFormalin || loadError !== null
                  : lines.length === 0
              }
              label="Save delivery"
              loadingLabel="Saving..."
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white text-sm font-medium px-4 py-2 hover:bg-indigo-700 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            />
          </div>
        </footer>
      </form>
    </SidePanel>
  );
}
