import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  DollarSign,
  AlertTriangle,
  Tag,
  Send,
  Calendar,
  ArrowRight,
  Layers,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Customer, Invoice, PaymentMethod, ShopSettings } from '../../types/solar';
import { Modal } from '../common/Modal';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { allocateLumpSumPayment, LumpSumAllocationLine } from '../../utils/reconciliation';
import { openWhatsApp } from '../../utils/sendDirect';

interface LumpSumPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer | null;
  invoices: Invoice[];
  settings: ShopSettings;
  onApplyLumpSum: (
    customerId: string,
    allocations: LumpSumAllocationLine[],
    unappliedAdvance: number,
    meta: {
      date: string;
      method: PaymentMethod;
      referenceNo: string;
      notes: string;
    }
  ) => void;
}

export const LumpSumPaymentModal: React.FC<LumpSumPaymentModalProps> = ({
  isOpen,
  onClose,
  customer,
  invoices,
  settings,
  onApplyLumpSum,
}) => {
  const [cashAmount, setCashAmount] = useState<number>(0);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [method, setMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [notes, setNotes] = useState<string>('Lump-sum customer payment');
  const [discountReason, setDiscountReason] = useState<string>('');
  const [confirmAdvance, setConfirmAdvance] = useState<boolean>(false);
  const [sendWhatsApp, setSendWhatsApp] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const pendingInvoices = useMemo(() => {
    if (!customer) return [];
    return invoices.filter((i) => i.customerId === customer.id && i.type !== 'QUOTATION' && i.balanceDue > 0.01);
  }, [customer, invoices]);

  const pendingInvoiceCount = pendingInvoices.length;

  const totalPending = useMemo(() => {
    return Math.round(
      pendingInvoices.reduce((s, i) => s + (Number(i.balanceDue) || 0), 0) * 100
    ) / 100;
  }, [pendingInvoices]);

  useEffect(() => {
    if (isOpen && customer) {
      setCashAmount(totalPending);
      setDiscountAmount(0);
      setDate(new Date().toISOString().split('T')[0]);
      setMethod('BANK_TRANSFER');
      setReferenceNo('');
      setNotes('Lump-sum payment (oldest invoices first)');
      setDiscountReason('');
      setConfirmAdvance(false);
      setErrorMsg('');
    }
  }, [isOpen, customer, totalPending]);

  const preview = useMemo(() => {
    if (!customer) {
      return { lines: [], totalAppliedCash: 0, totalAppliedDiscount: 0, unappliedAdvance: 0 };
    }
    return allocateLumpSumPayment(customer.id, invoices, cashAmount, discountAmount);
  }, [customer, invoices, cashAmount, discountAmount]);

  if (!customer) return null;

  const newTotalPending = Math.max(
    0,
    Math.round((totalPending - preview.totalAppliedCash - preview.totalAppliedDiscount) * 100) / 100
  );

  const clearedLinesCount = preview.lines.filter((l) => l.remainingAfter <= 0.01).length;
  const partialLine = preview.lines.find((l) => l.remainingAfter > 0.01);
  const allocationSummaryText = (() => {
    if (preview.lines.length === 0) return '';
    if (clearedLinesCount === preview.lines.length && newTotalPending === 0) {
      return `Fully clears all ${clearedLinesCount} pending invoice${clearedLinesCount === 1 ? '' : 's'} — account balance becomes 0.`;
    }
    if (clearedLinesCount > 0 && partialLine) {
      return `Fully clears ${clearedLinesCount} older invoice${clearedLinesCount === 1 ? '' : 's'} and leaves ${formatCurrency(partialLine.remainingAfter, settings.currency, settings.currencyPosition)} on ${partialLine.invoiceNumber}.`;
    }
    if (clearedLinesCount > 0) {
      return `Fully clears ${clearedLinesCount} older invoice${clearedLinesCount === 1 ? '' : 's'}.`;
    }
    if (partialLine) {
      return `Reduces ${partialLine.invoiceNumber} from ${formatCurrency(partialLine.currentBalance, settings.currency, settings.currencyPosition)} to ${formatCurrency(partialLine.remainingAfter, settings.currency, settings.currencyPosition)}.`;
    }
    return '';
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if ((cashAmount || 0) <= 0 && (discountAmount || 0) <= 0) {
      setErrorMsg('Please enter a cash/transfer amount or a settlement discount.');
      return;
    }

    if ((discountAmount || 0) > 0 && !discountReason.trim()) {
      setErrorMsg('Please enter a short reason for the settlement discount / waiver.');
      return;
    }

    if (preview.unappliedAdvance > 0.01 && !confirmAdvance) {
      setErrorMsg('Please confirm recording the extra amount as advance credit.');
      return;
    }

    const finalNotes =
      discountAmount > 0 && discountReason.trim()
        ? `${notes.trim() || 'Lump-sum payment'} — Discount reason: ${discountReason.trim()}`
        : notes.trim() || 'Lump-sum payment';

    onApplyLumpSum(customer.id, preview.lines, preview.unappliedAdvance, {
      date,
      method,
      referenceNo: referenceNo.trim(),
      notes: finalNotes,
    });

    if (newTotalPending === 0 && totalPending > 0) {
      try {
        confetti({ particleCount: 55, spread: 70, origin: { y: 0.6 } });
      } catch {}
    }

    if (sendWhatsApp && (customer.whatsapp || customer.phone)) {
      const linesText = preview.lines
        .map(
          (l) =>
            `• ${l.invoiceNumber}: ${formatCurrency(l.cashApplied, settings.currency, settings.currencyPosition)}` +
            (l.discountApplied > 0 ? ` + Disc ${formatCurrency(l.discountApplied, settings.currency, settings.currencyPosition)}` : '') +
            ` → ${l.remainingAfter > 0 ? `Due ${formatCurrency(l.remainingAfter, settings.currency, settings.currencyPosition)}` : 'PAID ✅'}`
        )
        .join('\n');

      const msg =
        `*Payment Receipt — ${settings.shopName}*\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `Dear *${customer.name}*,\n` +
        `We received *${formatCurrency(cashAmount, settings.currency, settings.currencyPosition)}* on ${formatDate(date)} (${method.replace(/_/g, ' ')}).\n` +
        (discountAmount > 0
          ? `Settlement Discount: ${formatCurrency(discountAmount, settings.currency, settings.currencyPosition)} (${discountReason.trim()})\n`
          : '') +
        (referenceNo.trim() ? `Ref #: ${referenceNo.trim()}\n` : '') +
        `\n*Applied to Invoices (Oldest First):*\n${linesText || '• Stored as Advance Credit'}\n` +
        (preview.unappliedAdvance > 0.01
          ? `\nAdvance Credit Saved: *${formatCurrency(preview.unappliedAdvance, settings.currency, settings.currencyPosition)}*\n`
          : '') +
        `\n*Remaining Account Balance: ${formatCurrency(newTotalPending, settings.currency, settings.currencyPosition)}*\n` +
        `Thank you for your business! ☀️\n${settings.phone}`;
      openWhatsApp(customer.whatsapp || customer.phone, msg);
    }

    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Receive Lump-Sum Payment (Oldest First)"
      subtitle={`Automatically distributes one payment across ${customer.name}'s pending invoices`}
      maxWidth="2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {/* Account Overview */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Current Total Pending Balance
            </span>
            <p className="text-lg font-black font-mono text-rose-600">
              {formatCurrency(totalPending, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-slate-500 font-semibold">
              across {pendingInvoiceCount} pending invoice{pendingInvoiceCount === 1 ? '' : 's'}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Balance After Payment
            </span>
            <p className={`text-lg font-black font-mono ${newTotalPending === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
              {newTotalPending === 0 ? '0 (ALL CLEAR)' : formatCurrency(newTotalPending, settings.currency, settings.currencyPosition)}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-rose-800 font-semibold">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Inputs */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
              Amount Received ({settings.currency}) *
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={cashAmount}
              onChange={(e) => {
                setCashAmount(parseFloat(e.target.value) || 0);
                setConfirmAdvance(false);
                setErrorMsg('');
              }}
              className="mt-1 w-full rounded-lg border border-emerald-400 bg-white px-3 py-2 text-base font-black font-mono text-emerald-700 focus:border-emerald-600 focus:outline-none"
              required
            />
            {totalPending > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                {[
                  { label: 'Full Balance', value: totalPending },
                  { label: '50%', value: Math.round(totalPending * 0.5) },
                  { label: '25%', value: Math.round(totalPending * 0.25) },
                  ...(totalPending >= 1000
                    ? [{ label: 'Round Down 1k', value: Math.floor(totalPending / 1000) * 1000 }]
                    : []),
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setCashAmount(preset.value);
                      setConfirmAdvance(false);
                      setErrorMsg('');
                    }}
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold border transition-colors cursor-pointer ${
                      Math.abs(cashAmount - preset.value) < 0.01
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1">
              <Tag className="h-3 w-3 text-amber-600" />
              Discount / Waiver
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={discountAmount}
              onChange={(e) => {
                setDiscountAmount(parseFloat(e.target.value) || 0);
                setErrorMsg('');
              }}
              className="mt-1 w-full rounded-lg border border-amber-300 bg-amber-50/50 px-3 py-2 text-base font-black font-mono text-amber-900 focus:border-amber-500 focus:outline-none"
              placeholder="0"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
              <Calendar className="h-3 w-3 text-slate-400" />
              Payment Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        {discountAmount > 0 && (
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
              Discount / Waiver Reason * (Required for audit trail)
            </label>
            <input
              type="text"
              value={discountReason}
              onChange={(e) => {
                setDiscountReason(e.target.value);
                setErrorMsg('');
              }}
              placeholder="e.g. Cash settlement rounding, loyalty waiver, faulty panel adjustment..."
              className="mt-1 w-full rounded-lg border border-amber-400 bg-amber-50/60 px-3 py-1.5 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
              required
            />
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <span className="text-[9px] text-amber-800 font-semibold">Quick reason:</span>
              {['Rounding', 'Goodwill', 'Early Pay', 'Bulk Deal'].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => {
                    setDiscountReason(reason);
                    setErrorMsg('');
                  }}
                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold border transition-colors cursor-pointer ${
                    discountReason === reason
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Method</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-amber-500 focus:outline-none"
            >
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CASH">Cash in Hand</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CREDIT_CARD">Card</option>
              <option value="ONLINE">Online</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Reference / Trx #</label>
            <input
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="Optional reference"
              className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Payment notes"
              className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Live FIFO Allocation Preview */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between bg-slate-50 px-3 py-2 border-b border-slate-200">
            <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-amber-600" />
              <span>Automatic Invoice Allocation Preview (Oldest First)</span>
            </span>
            <span className="text-[10px] font-semibold text-slate-500">
              {preview.lines.length} invoice{preview.lines.length === 1 ? '' : 's'} affected
            </span>
          </div>

          {allocationSummaryText && (
            <div className="bg-emerald-50/80 border-b border-emerald-100 px-3 py-1.5 text-[11px] font-semibold text-emerald-900">
              {allocationSummaryText}
            </div>
          )}

          {preview.lines.length === 0 ? (
            <p className="p-3 text-center text-[11px] text-slate-500">
              No pending invoices to allocate. Any payment will be recorded as advance credit.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-48 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="py-1.5 px-2.5">Invoice #</th>
                    <th className="py-1.5 px-2.5">Date</th>
                    <th className="py-1.5 px-2.5 text-right">Due Now</th>
                    <th className="py-1.5 px-2.5 text-right">Cash Applied</th>
                    <th className="py-1.5 px-2.5 text-right">Disc</th>
                    <th className="py-1.5 px-2.5 text-right">Left After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {preview.lines.map((line) => (
                    <tr key={line.invoiceId} className="hover:bg-emerald-50/40">
                      <td className="py-1.5 px-2.5 font-bold text-slate-900">{line.invoiceNumber}</td>
                      <td className="py-1.5 px-2.5 text-slate-500 font-sans">{formatDate(line.date)}</td>
                      <td className="py-1.5 px-2.5 text-right text-slate-700">
                        {formatCurrency(line.currentBalance, settings.currency, settings.currencyPosition)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-bold text-emerald-700">
                        -{formatCurrency(line.cashApplied, settings.currency, settings.currencyPosition)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right text-amber-700">
                        {line.discountApplied > 0
                          ? `-${formatCurrency(line.discountApplied, settings.currency, settings.currencyPosition)}`
                          : '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-bold">
                        {line.remainingAfter === 0 ? (
                          <span className="text-emerald-700">PAID</span>
                        ) : (
                          <span className="text-rose-600 inline-flex items-center gap-0.5">
                            <ArrowRight className="h-2.5 w-2.5" />
                            {formatCurrency(line.remainingAfter, settings.currency, settings.currencyPosition)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Overpayment / Advance Warning */}
        {preview.unappliedAdvance > 0.01 && (
          <div className="rounded-lg border border-amber-400 bg-amber-50 p-3 space-y-2">
            <div className="flex items-start gap-2 text-amber-950">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  Extra {formatCurrency(preview.unappliedAdvance, settings.currency, settings.currencyPosition)} exceeds all pending bills
                </p>
                <p className="text-[11px] text-amber-900">
                  This excess amount will be recorded as an <strong>Advance Credit</strong> on {customer.name}'s ledger so it is clearly tracked.
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-[11px] font-bold text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmAdvance}
                onChange={(e) => {
                  setConfirmAdvance(e.target.checked);
                  setErrorMsg('');
                }}
                className="rounded border-amber-500 text-amber-600"
              />
              <span>Yes, record the extra amount as customer advance credit</span>
            </label>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900 cursor-pointer">
            <input
              type="checkbox"
              checked={sendWhatsApp}
              onChange={(e) => setSendWhatsApp(e.target.checked)}
              className="rounded border-emerald-400 text-emerald-600"
            />
            <span>Send WhatsApp receipt summary after saving</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Apply Payment</span>
              {sendWhatsApp ? <Send className="h-3 w-3" /> : <DollarSign className="h-3 w-3" />}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
