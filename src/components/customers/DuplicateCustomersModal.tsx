import React, { useState } from 'react';
import {
  Users,
  CheckCircle2,
  GitMerge,
  XCircle,
  Phone,
  AlertTriangle,
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../../types/solar';
import { Modal } from '../common/Modal';
import { formatCurrency } from '../../utils/formatters';
import { DuplicateCustomerGroup } from '../../utils/reconciliation';

interface DuplicateCustomersModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: DuplicateCustomerGroup[];
  settings: ShopSettings;
  onMergeGroup: (keepCustomerId: string, mergeCustomerIds: string[]) => void;
  onDismissGroup: (group: DuplicateCustomerGroup) => void;
}

export const DuplicateCustomersModal: React.FC<DuplicateCustomersModalProps> = ({
  isOpen,
  onClose,
  groups,
  settings,
  onMergeGroup,
  onDismissGroup,
}) => {
  const [selectedKeepByGroup, setSelectedKeepByGroup] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string>('');

  const showNotice = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 3500);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Duplicate Customer Detection & Merge"
      subtitle="Combine split accounts (e.g. matching phones or similar names) without losing any invoices or payments"
      maxWidth="3xl"
    >
      <div className="space-y-4 text-xs">
        {feedback && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 font-bold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Select which profile to <strong>Keep</strong> as the primary account and click <strong>Merge Into Selected</strong>. All invoices, quotations, and payment receipts from the other profile(s) are safely moved to it. If they are two different people, click <strong>Not Duplicate</strong> to hide the alert.
          </span>
        </div>

        {groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center rounded-xl border border-emerald-200 bg-emerald-50/50">
            <CheckCircle2 className="h-8 w-8 text-emerald-600 mb-2" />
            <p className="font-bold text-emerald-900">No potential duplicate customers found</p>
            <p className="text-[11px] text-emerald-700 mt-0.5">
              All client accounts look unique by phone number and name.
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {groups.map((group) => {
              const keepId =
                selectedKeepByGroup[group.key] &&
                group.customers.some((c) => c.customer.id === selectedKeepByGroup[group.key])
                  ? selectedKeepByGroup[group.key]
                  : group.customers[0].customer.id;
              const mergeIds = group.customers
                .map((c) => c.customer.id)
                .filter((id) => id !== keepId);
              const keepEntry = group.customers.find((c) => c.customer.id === keepId)!;

              const combinedInvoiced = group.customers.reduce((s, c) => s + c.totalInvoiced, 0);
              const combinedPaid = group.customers.reduce((s, c) => s + c.totalPaid, 0);
              const combinedBalance = group.customers.reduce((s, c) => s + c.balanceDue, 0);
              const combinedInvoices = group.customers.reduce((s, c) => s + c.invoiceCount, 0);

              return (
                <div
                  key={group.key}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3.5 py-2 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-amber-600" />
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          group.reason === 'SAME_PHONE'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {group.reason === 'SAME_PHONE' ? 'Same Phone' : 'Similar Name'}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-700">{group.detail}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDismissGroup(group);
                          showNotice('Marked as separate customers.');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white hover:bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 cursor-pointer"
                      >
                        <XCircle className="h-3 w-3 text-slate-500" />
                        <span>Not Duplicate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onMergeGroup(keepId, mergeIds);
                          showNotice(`Merged ${mergeIds.length + 1} profiles into "${keepEntry.customer.name}".`);
                        }}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        <GitMerge className="h-3 w-3" />
                        <span>Merge Into Selected</span>
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {group.customers.map((entry) => {
                      const isKeep = entry.customer.id === keepId;
                      return (
                        <label
                          key={entry.customer.id}
                          className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors ${
                            isKeep ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="radio"
                              name={`keep-${group.key}`}
                              checked={isKeep}
                              onChange={() =>
                                setSelectedKeepByGroup((prev) => ({
                                  ...prev,
                                  [group.key]: entry.customer.id,
                                }))
                              }
                              className="text-emerald-600 focus:ring-emerald-500"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-slate-900 truncate">
                                  {entry.customer.name}
                                </span>
                                {isKeep && (
                                  <span className="rounded bg-emerald-600 px-1.5 py-0.2 text-[9px] font-bold text-white uppercase">
                                    Keep Primary
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 flex items-center gap-2 mt-0.5">
                                <span className="inline-flex items-center gap-0.5 font-mono">
                                  <Phone className="h-2.5 w-2.5" />
                                  {entry.customer.phone || 'No phone'}
                                </span>
                                {entry.customer.city && <span>• {entry.customer.city}</span>}
                                <span>• {entry.invoiceCount} invoice{entry.invoiceCount === 1 ? '' : 's'}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 text-right font-mono text-[11px] shrink-0">
                            <div>
                              <span className="block text-[9px] font-sans uppercase text-slate-400">Billed</span>
                              <span className="font-semibold text-slate-800">
                                {formatCurrency(entry.totalInvoiced, settings.currency, settings.currencyPosition)}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[9px] font-sans uppercase text-slate-400">Paid</span>
                              <span className="font-semibold text-emerald-700">
                                {formatCurrency(entry.totalPaid, settings.currency, settings.currencyPosition)}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[9px] font-sans uppercase text-slate-400">Due</span>
                              <span className={`font-bold ${entry.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                {formatCurrency(entry.balanceDue, settings.currency, settings.currencyPosition)}
                              </span>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="bg-slate-50/70 px-3.5 py-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600">
                    <span>
                      After merge into <strong>{keepEntry.customer.name}</strong> ({combinedInvoices} invoices):
                    </span>
                    <span className="font-mono font-bold text-slate-800">
                      Billed {formatCurrency(combinedInvoiced, settings.currency, settings.currencyPosition)} · Paid{' '}
                      <span className="text-emerald-700">{formatCurrency(combinedPaid, settings.currency, settings.currencyPosition)}</span> · Due{' '}
                      <span className={combinedBalance > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                        {formatCurrency(combinedBalance, settings.currency, settings.currencyPosition)}
                      </span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
};
