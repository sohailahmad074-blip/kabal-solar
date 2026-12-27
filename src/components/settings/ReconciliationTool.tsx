import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Wrench,
  RotateCcw,
  Users,
  FileText,
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../../types/solar';
import { auditInvoicesAndCustomers } from '../../utils/reconciliation';
import { formatCurrency } from '../../utils/formatters';

interface ReconciliationToolProps {
  customers: Customer[];
  invoices: Invoice[];
  settings: ShopSettings;
  onFixInvoiceRestoreFull: (invoiceId: string) => void;
  onFixInvoiceRecalculate: (invoiceId: string) => void;
  onFixAllDiscrepancies: (mode: 'RECALC_ALL' | 'CLEAR_ZERO_PAID_DISCOUNTS') => void;
  onSyncCustomerBalances: () => void;
}

export const ReconciliationTool: React.FC<ReconciliationToolProps> = ({
  customers,
  invoices,
  settings,
  onFixInvoiceRestoreFull,
  onFixInvoiceRecalculate,
  onFixAllDiscrepancies,
  onSyncCustomerBalances,
}) => {
  const [feedback, setFeedback] = useState<string>('');

  const report = useMemo(
    () => auditInvoicesAndCustomers(customers, invoices),
    [customers, invoices]
  );

  const hasAnyIssue =
    report.invoiceIssues.length > 0 ||
    report.customerDiscrepancies.length > 0 ||
    report.unlinkedInvoicesCount > 0 ||
    report.missingCustomersCount > 0;

  const showNotice = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 4000);
  };

  const zeroPaidDiscountsCount = report.invoiceIssues.filter(
    (i) => i.paidAmount <= 0 && (i.effectiveDiscount > 0.01 || i.hiddenReduction > 0.01)
  ).length;

  const unexplainedCount = report.invoiceIssues.filter((i) =>
    i.issueTypes.includes('UNEXPLAINED_DRIFT')
  ).length;

  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50/40 p-3.5 space-y-3 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200 pb-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
            <Wrench className="h-4 w-4 text-amber-600" />
            <span>Balance & Discount Reconciliation Tool</span>
          </h3>
          <p className="text-[11px] text-amber-900/80">
            Detects invoices with hidden settlement discounts, unexplained balance reductions (e.g. Grand Total &ne; Paid + Balance), and out-of-sync customer balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {unexplainedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onFixAllDiscrepancies('RECALC_ALL');
                showNotice('Recalculated all drifted invoice balances and synced customers.');
              }}
              className="flex items-center gap-1 rounded bg-amber-500 hover:bg-amber-600 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Remove All Adj & Restore Bills ({unexplainedCount})</span>
            </button>
          )}

          {zeroPaidDiscountsCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onFixAllDiscrepancies('CLEAR_ZERO_PAID_DISCOUNTS');
                showNotice('Removed hidden discounts on unpaid invoices and restored full balances.');
              }}
              className="flex items-center gap-1 rounded bg-rose-600 hover:bg-rose-700 px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Restore Unpaid Full Bills ({zeroPaidDiscountsCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onSyncCustomerBalances();
              showNotice('All customer balances recalculated and synced with commercial invoices.');
            }}
            className="flex items-center gap-1 rounded bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-amber-300 transition-colors cursor-pointer"
          >
            <Users className="h-3 w-3" />
            <span>Sync All Customers</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-1.5 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        <div className="rounded border border-slate-200 bg-white p-2">
          <span className="text-[10px] font-bold uppercase text-slate-500">Flagged Invoices</span>
          <p className={`text-base font-black font-mono ${report.invoiceIssues.length > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {report.invoiceIssues.length}
          </p>
        </div>
        <div className="rounded border border-slate-200 bg-white p-2">
          <span className="text-[10px] font-bold uppercase text-slate-500">Hidden Discounts / Adj.</span>
          <p className={`text-base font-black font-mono ${report.totalHiddenReduction > 0.01 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {formatCurrency(report.totalHiddenReduction, settings.currency, settings.currencyPosition)}
          </p>
        </div>
        <div className="rounded border border-slate-200 bg-white p-2">
          <span className="text-[10px] font-bold uppercase text-slate-500">Out-of-Sync Customers</span>
          <p className={`text-base font-black font-mono ${report.customerDiscrepancies.length > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {report.customerDiscrepancies.length}
          </p>
        </div>
        <div className="rounded border border-slate-200 bg-white p-2">
          <span className="text-[10px] font-bold uppercase text-slate-500">Unlinked Invoices</span>
          <p className={`text-base font-black font-mono ${report.unlinkedInvoicesCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {report.unlinkedInvoicesCount}
          </p>
        </div>
      </div>

      {!hasAnyIssue && (
        <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>All commercial invoices and customer balances are fully reconciled with zero drift.</span>
        </div>
      )}

      {/* Invoice Issues Table */}
      {report.invoiceIssues.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
            <FileText className="h-3.5 w-3.5 text-amber-600" />
            <span>Invoices with Settlement Discounts, Balance Drift, or Status Mismatch</span>
          </div>
          <div className="overflow-x-auto rounded border border-slate-200 bg-white">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                <tr>
                  <th className="py-1.5 px-2">Invoice #</th>
                  <th className="py-1.5 px-2">Customer</th>
                  <th className="py-1.5 px-2 text-right">Grand Total</th>
                  <th className="py-1.5 px-2 text-right">Paid</th>
                  <th className="py-1.5 px-2 text-right">Discount / Gap</th>
                  <th className="py-1.5 px-2 text-right">Balance Due</th>
                  <th className="py-1.5 px-2">Issue</th>
                  <th className="py-1.5 px-2 text-right">Fix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.invoiceIssues.map((issue) => (
                  <tr key={issue.invoiceId} className="hover:bg-amber-50/40">
                    <td className="py-1.5 px-2 font-mono font-bold text-slate-900">{issue.invoiceNumber}</td>
                    <td className="py-1.5 px-2 text-slate-700">{issue.customerName}</td>
                    <td className="py-1.5 px-2 text-right font-mono text-slate-900">
                      {formatCurrency(issue.grandTotal, settings.currency, settings.currencyPosition)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-emerald-700">
                      {formatCurrency(issue.paidAmount, settings.currency, settings.currencyPosition)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-semibold text-amber-800">
                      {issue.hiddenReduction > 0.01
                        ? `-${formatCurrency(issue.hiddenReduction, settings.currency, settings.currencyPosition)}`
                        : issue.effectiveDiscount > 0.01
                        ? `-${formatCurrency(issue.effectiveDiscount, settings.currency, settings.currencyPosition)}`
                        : '—'}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold text-rose-600">
                      {formatCurrency(issue.balanceDue, settings.currency, settings.currencyPosition)}
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="flex flex-wrap gap-1">
                        {issue.issueTypes.includes('UNEXPLAINED_DRIFT') && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-800">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Drift {issue.unexplainedDrift > 0 ? `+${issue.unexplainedDrift}` : issue.unexplainedDrift}
                          </span>
                        )}
                        {issue.issueTypes.includes('PARTIAL_ZERO_PAID') && (
                          <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[9px] font-bold text-rose-700">
                            PARTIAL / 0 Paid
                          </span>
                        )}
                        {issue.issueTypes.includes('HIDDEN_DISCOUNT') && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                            Settlement Disc
                          </span>
                        )}
                        {issue.issueTypes.includes('DISCOUNT_FIELD_MISMATCH') && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700">
                            Field Sync
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onFixInvoiceRecalculate(issue.invoiceId);
                            showNotice(`Recalculated ${issue.invoiceNumber}.`);
                          }}
                          className="rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 cursor-pointer"
                          title="Sync settlementDiscountTotal from payment records and recalculate balance due"
                        >
                          Recalc
                        </button>
                        {(issue.hiddenReduction > 0.01 || issue.effectiveDiscount > 0.01) && (
                          <button
                            type="button"
                            onClick={() => {
                              onFixInvoiceRestoreFull(issue.invoiceId);
                              showNotice(`Removed discount/adjustment on ${issue.invoiceNumber} and restored full balance.`);
                            }}
                            className="rounded bg-rose-600 hover:bg-rose-700 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                            title="Remove settlement discount/adjustment and set Balance Due = Grand Total - Paid"
                          >
                            Restore Full
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer Discrepancies Table */}
      {report.customerDiscrepancies.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
            <Users className="h-3.5 w-3.5 text-rose-600" />
            <span>Customers Out of Sync with Commercial Invoices ({report.customerDiscrepancies.length})</span>
          </div>
          <div className="overflow-x-auto rounded border border-slate-200 bg-white">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                <tr>
                  <th className="py-1.5 px-2">Customer</th>
                  <th className="py-1.5 px-2 text-center">Invoices</th>
                  <th className="py-1.5 px-2 text-right">Stored Balance</th>
                  <th className="py-1.5 px-2 text-right">Invoice Sum Due</th>
                  <th className="py-1.5 px-2 text-right">Total &minus; Paid &minus; Disc</th>
                  <th className="py-1.5 px-2 text-right">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.customerDiscrepancies.slice(0, 50).map((cd) => (
                  <tr key={cd.customerId} className="hover:bg-rose-50/30">
                    <td className="py-1.5 px-2 font-semibold text-slate-900">{cd.customerName}</td>
                    <td className="py-1.5 px-2 text-center text-slate-600">{cd.invoiceCount}</td>
                    <td className="py-1.5 px-2 text-right font-mono text-slate-700">
                      {formatCurrency(cd.storedBalance, settings.currency, settings.currencyPosition)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-700">
                      {formatCurrency(cd.expectedBalance, settings.currency, settings.currencyPosition)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-slate-700">
                      {formatCurrency(cd.formulaBalance, settings.currency, settings.currencyPosition)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold text-rose-600">
                      {cd.balanceDiff > 0 ? '+' : ''}
                      {formatCurrency(cd.balanceDiff, settings.currency, settings.currencyPosition)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
