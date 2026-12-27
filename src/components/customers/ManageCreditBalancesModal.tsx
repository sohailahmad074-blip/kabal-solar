import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Trash2,
  Search,
  CheckCircle2,
  AlertTriangle,
  Wallet,
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../../types/solar';
import { Modal } from '../common/Modal';
import { formatCurrency } from '../../utils/formatters';
import { getAllCustomersWithCredit } from '../../utils/reconciliation';

interface ManageCreditBalancesModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: Customer[];
  invoices: Invoice[];
  settings: ShopSettings;
  onAdjustCredit: (customerIds: string[]) => void;
  onRemoveCredit: (customerIds: string[]) => void;
  onViewCustomerDetail?: (customer: Customer) => void;
}

export const ManageCreditBalancesModal: React.FC<ManageCreditBalancesModalProps> = ({
  isOpen,
  onClose,
  customers,
  invoices,
  settings,
  onAdjustCredit,
  onRemoveCredit,
  onViewCustomerDetail,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'CAN_ADJUST' | 'NO_PENDING'>('ALL');
  const [search, setSearch] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmBulkMode, setConfirmBulkMode] = useState<'ADJUST_ALL' | 'REMOVE_ALL' | null>(null);

  const items = useMemo(
    () => getAllCustomersWithCredit(customers, invoices),
    [customers, invoices]
  );

  const totalCreditAll = useMemo(
    () => Math.round(items.reduce((s, x) => s + x.summary.totalCredit, 0) * 100) / 100,
    [items]
  );

  const eligibleToAdjust = useMemo(
    () => items.filter((x) => x.summary.adjustableAmount > 0.01),
    [items]
  );

  const totalAdjustableAll = useMemo(
    () => Math.round(eligibleToAdjust.reduce((s, x) => s + x.summary.adjustableAmount, 0) * 100) / 100,
    [eligibleToAdjust]
  );

  const noPendingItems = useMemo(
    () => items.filter((x) => x.summary.adjustableAmount <= 0.01),
    [items]
  );

  const filteredItems = useMemo(() => {
    return items.filter(({ customer, summary }) => {
      if (filterMode === 'CAN_ADJUST' && summary.adjustableAmount <= 0.01) return false;
      if (filterMode === 'NO_PENDING' && summary.adjustableAmount > 0.01) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const refs = summary.overpaidInvoices.map((i) => i.invoiceNumber).join(' ');
        const hay = `${customer.name} ${customer.phone || ''} ${refs}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filterMode, search]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setConfirmRemoveId(null);
        setConfirmBulkMode(null);
        onClose();
      }}
      title="Manage Customer Credit Balances"
      subtitle="Choose to adjust each client's overpayment credit into their pending balance or remove it"
      maxWidth="4xl"
    >
      <div className="space-y-4 text-xs">
        {/* KPI Summary Strip */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
              Total Credit Balance
            </span>
            <p className="mt-0.5 text-lg font-black font-mono text-teal-900">
              {formatCurrency(totalCreditAll, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-teal-700">
              across {items.length} client{items.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              Can Adjust Into Pending
            </span>
            <p className="mt-0.5 text-lg font-black font-mono text-emerald-700">
              {formatCurrency(totalAdjustableAll, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-emerald-700">
              {eligibleToAdjust.length} client{eligibleToAdjust.length === 1 ? '' : 's'} also owe dues
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              No Pending Balance
            </span>
            <p className="mt-0.5 text-lg font-black font-mono text-slate-800">
              {noPendingItems.length} client{noPendingItems.length === 1 ? '' : 's'}
            </p>
            <p className="text-[10px] text-slate-500">
              credit only (can remove if duplicate/mistake)
            </p>
          </div>
        </div>

        {/* Bulk Action Bar */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
            {confirmBulkMode === 'ADJUST_ALL' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <span className="text-xs font-semibold text-emerald-950 flex items-center gap-1.5">
                  <ArrowRightLeft className="h-4 w-4 text-emerald-700 shrink-0" />
                  Apply{' '}
                  <strong className="font-mono">
                    {formatCurrency(totalAdjustableAll, settings.currency, settings.currencyPosition)}
                  </strong>{' '}
                  in credit toward pending bills for all {eligibleToAdjust.length} eligible client{eligibleToAdjust.length === 1 ? '' : 's'}?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onAdjustCredit(eligibleToAdjust.map((x) => x.customer.id));
                      setConfirmBulkMode(null);
                    }}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Yes, Adjust All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkMode(null)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : confirmBulkMode === 'REMOVE_ALL' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <span className="text-xs font-semibold text-rose-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  Remove{' '}
                  <strong className="font-mono">
                    {formatCurrency(totalCreditAll, settings.currency, settings.currencyPosition)}
                  </strong>{' '}
                  in excess credit across all {items.length} client{items.length === 1 ? '' : 's'}? (Billed amounts stay unchanged.)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveCredit(items.map((x) => x.customer.id));
                      setConfirmBulkMode(null);
                    }}
                    className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Yes, Remove All Credit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkMode(null)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span className="text-[11px] text-amber-950 font-medium">
                  <strong>Adjust</strong> moves credit into older pending bills. <strong>Remove</strong> clears duplicate/extra paid amounts down to the invoice total.
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {eligibleToAdjust.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkMode('ADJUST_ALL')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs cursor-pointer"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>Adjust All Eligible ({eligibleToAdjust.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmBulkMode('REMOVE_ALL')}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove All Credit</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Filters & Search */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-[11px]">
              <button
                type="button"
                onClick={() => setFilterMode('ALL')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                  filterMode === 'ALL' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('CAN_ADJUST')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                  filterMode === 'CAN_ADJUST' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-emerald-800'
                }`}
              >
                Can Adjust ({eligibleToAdjust.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('NO_PENDING')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                  filterMode === 'NO_PENDING' ? 'bg-slate-800 text-white shadow-2xs' : 'text-slate-700'
                }`}
              >
                No Pending ({noPendingItems.length})
              </button>
            </div>

            <div className="relative min-w-[200px] flex-1 sm:flex-none">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search client or INV #..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1 text-xs text-slate-800 focus:bg-white focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* List */}
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 p-8 text-center space-y-1.5">
            <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-emerald-900">All Credit Balances Cleared</p>
            <p className="text-xs text-emerald-700">No customers currently have overpayment or advance credit.</p>
          </div>
        ) : filteredItems.length === 0 ? (
          <p className="py-6 text-center text-slate-400">No matching clients for this filter.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-[380px] overflow-y-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                <tr>
                  <th className="py-2.5 px-3">Customer & Overpaid Bill(s)</th>
                  <th className="py-2.5 px-2.5 text-right">Credit Balance</th>
                  <th className="py-2.5 px-2.5 text-right">Pending Dues</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map(({ customer, summary }) => {
                  const isConfirmRemove = confirmRemoveId === customer.id;
                  const canAdjust = summary.adjustableAmount > 0.01;
                  return (
                    <tr key={customer.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (onViewCustomerDetail) {
                              onClose();
                              onViewCustomerDetail(customer);
                            }
                          }}
                          className="font-bold text-slate-900 hover:text-amber-700 text-left cursor-pointer"
                        >
                          {customer.name}
                        </button>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {summary.overpaidInvoices.map((inv) => (
                            <span
                              key={inv.invoiceId}
                              className="inline-flex items-center gap-1 rounded bg-teal-50 border border-teal-200 px-1.5 py-0.2 font-mono text-[9px] text-teal-800"
                            >
                              <Wallet className="h-2.5 w-2.5" />
                              {inv.invoiceNumber}: +{formatCurrency(inv.creditAmount, settings.currency, settings.currencyPosition)}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono font-black text-teal-800 whitespace-nowrap">
                        +{formatCurrency(summary.totalCredit, settings.currency, settings.currencyPosition)}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                        {summary.totalPending > 0.01 ? (
                          <div>
                            <span className="font-bold text-rose-600">
                              {formatCurrency(summary.totalPending, settings.currency, settings.currencyPosition)}
                            </span>
                            <div className="text-[9px] font-sans text-slate-500">
                              {summary.pendingInvoicesCount} pending bill{summary.pendingInvoicesCount === 1 ? '' : 's'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 font-sans text-[10px]">None</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {isConfirmRemove ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveCredit([customer.id]);
                                setConfirmRemoveId(null);
                              }}
                              className="rounded bg-rose-600 hover:bg-rose-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Confirm Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(null)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {canAdjust && (
                              <button
                                type="button"
                                onClick={() => onAdjustCredit([customer.id])}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                title={`Apply ${formatCurrency(summary.adjustableAmount, settings.currency, settings.currencyPosition)} credit to oldest pending invoice(s)`}
                              >
                                <ArrowRightLeft className="h-3 w-3" />
                                <span>
                                  Adjust {formatCurrency(summary.adjustableAmount, settings.currency, settings.currencyPosition)}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(customer.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[10px] font-bold text-rose-800 cursor-pointer"
                              title="Remove excess overpayment credit (clamp paid amount down to invoice total)"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => {
              setConfirmRemoveId(null);
              setConfirmBulkMode(null);
              onClose();
            }}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
};
