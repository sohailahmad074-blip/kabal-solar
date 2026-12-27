import React, { useRef, useState } from 'react';
import {
  Printer,
  ArrowLeft,
  Sun,
  MapPin,
  Phone,
  Mail,
  Zap,
  Calendar,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Download,
  Share2,
  BookOpen,
  Package
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../../types/solar';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { openWhatsApp } from '../../utils/sendDirect';
import { getEffectiveSettlementDiscount, buildCustomerLedgerEntries } from '../../utils/reconciliation';

interface CustomerStatementPrintViewProps {
  customer: Customer;
  invoices: Invoice[];
  settings: ShopSettings;
  onBack: () => void;
}

export const CustomerStatementPrintView: React.FC<CustomerStatementPrintViewProps> = ({
  customer,
  invoices,
  settings,
  onBack,
}) => {
  const printContainerRef = useRef<HTMLDivElement>(null);
  const [datePreset, setDatePreset] = useState<'ALL' | 'MONTH' | 'QUARTER' | 'CUSTOM'>('ALL');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [showItemDetails, setShowItemDetails] = useState<boolean>(true);

  const today = new Date();
  const startOfMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
  const qDate = new Date(today.getFullYear(), today.getMonth() - 2, 1);
  const startOfQuarter = `${qDate.getFullYear()}-${String(qDate.getMonth() + 1).padStart(2, '0')}-01`;
  const filterStart =
    datePreset === 'MONTH' ? startOfMonth : datePreset === 'QUARTER' ? startOfQuarter : datePreset === 'CUSTOM' ? customStart : undefined;
  const filterEnd = datePreset === 'CUSTOM' ? customEnd : undefined;

  const khataLedger = buildCustomerLedgerEntries(customer.id, invoices, filterStart, filterEnd);

  const customerInvoices = invoices.filter((i) => i.customerId === customer.id);
  
  // Sort invoices chronologically
  const sortedInvoices = [...customerInvoices].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  // Only actual commercial invoices (not quotations) represent customer billed debits & dues
  const actualInvoices = sortedInvoices.filter((inv) => inv.type !== 'QUOTATION');
  const totalInvoiced = Math.round(actualInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0) * 100) / 100;
  const totalPaid = Math.round(actualInvoices.reduce((sum, inv) => sum + (Number(inv.paidAmount) || 0), 0) * 100) / 100;
  const totalSettlementDiscounts = Math.round(
    actualInvoices.reduce((sum, inv) => {
      const sd = getEffectiveSettlementDiscount(inv);
      const isOverpay = (Number(inv.paidAmount) || 0) > (Number(inv.grandTotal) || 0) && (Number(inv.balanceDue) || 0) === 0;
      const gap = Math.max(0, (Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0) - (Number(inv.balanceDue) || 0));
      return sum + (isOverpay ? 0 : Math.min(sd, gap));
    }, 0) * 100
  ) / 100;
  const totalBalanceDue = Math.round(actualInvoices.reduce((sum, inv) => sum + (Number(inv.balanceDue) || 0), 0) * 100) / 100;

  // Extract all payment transactions across invoices
  const allPayments = sortedInvoices.flatMap((inv) =>
    (inv.payments || []).map((p) => ({
      ...p,
      invoiceNumber: inv.invoiceNumber,
      invoiceType: inv.type,
    }))
  ).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const allTimeKhata = filterStart || filterEnd ? buildCustomerLedgerEntries(customer.id, invoices) : khataLedger;
  const lastLedgerPayment = [...allTimeKhata.entries]
    .reverse()
    .find((e) => e.kind === 'PAYMENT' || e.kind === 'LEGACY_PAYMENT');

  const handlePrint = () => {
    window.print();
  };

  const handleShareWhatsApp = () => {
    const invSummary = actualInvoices
      .slice(-5)
      .map((inv) => {
        const itemsText =
          inv.items && inv.items.length > 0
            ? inv.items
                .map((it) => `${it.quantity}${it.unit ? ` ${it.unit}` : ''} ${it.description}`)
                .join(', ')
            : 'Invoice items';
        return `• *${inv.invoiceNumber}* (${formatDate(inv.date)}): ${itemsText}\n   Bill ${formatCurrency(inv.grandTotal, settings.currency, settings.currencyPosition)} | Paid ${formatCurrency(inv.paidAmount, settings.currency, settings.currencyPosition)} | Due ${formatCurrency(inv.balanceDue, settings.currency, settings.currencyPosition)}`;
      })
      .join('\n');

    let text = `*Customer Statement & Account Summary - ${settings.shopName}*\n\n` +
      `👤 *Client:* ${customer.name}\n`;
    if (customer.installedCapacityKw) {
      text += `⚡ *System:* ${customer.installedCapacityKw} kW (${(customer.systemType || 'Solar PV').replace(/_/g, ' ')})\n`;
    }
    text += `📊 *Total Billed:* ${formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}\n` +
      `✅ *Total Paid:* ${formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}\n` +
      (totalSettlementDiscounts > 0.01 ? `🏷️ *Discounts:* ${formatCurrency(totalSettlementDiscounts, settings.currency, settings.currencyPosition)}\n` : '') +
      `🔴 *Balance Due:* ${formatCurrency(totalBalanceDue, settings.currency, settings.currencyPosition)}\n` +
      (invSummary ? `\n*Invoice & Items Summary:*\n${invSummary}\n` : '') +
      `\n📞 Contact ${settings.shopName}: ${settings.phone}`;
    
    openWhatsApp(customer.whatsapp || customer.phone || '', text);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Top Action Bar (Hidden in Print) */}
      <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Solar Clients</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded bg-slate-100 p-0.5 border border-slate-200 text-[10px]">
            {(['ALL', 'MONTH', 'QUARTER', 'CUSTOM'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDatePreset(preset)}
                className={`px-2 py-1 rounded font-bold cursor-pointer ${
                  datePreset === preset ? 'bg-slate-900 text-amber-300' : 'text-slate-600 hover:bg-white'
                }`}
              >
                {preset === 'ALL' ? 'All Time' : preset === 'MONTH' ? 'This Month' : preset === 'QUARTER' ? '3 Mo' : 'Custom'}
              </button>
            ))}
            {datePreset === 'CUSTOM' && (
              <>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]"
                />
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]"
                />
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowItemDetails((v) => !v)}
            className={`flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              showItemDetails
                ? 'border-amber-400 bg-amber-50 text-amber-900'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
            }`}
            title="Toggle invoice line items inside statement"
          >
            <Package className="h-3.5 w-3.5" />
            <span>{showItemDetails ? 'Items: Shown' : 'Items: Hidden'}</span>
          </button>

          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="flex items-center gap-1.5 rounded bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs transition-colors cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Share Summary via WhatsApp</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 rounded bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-900 hover:bg-amber-500 shadow-xs transition-colors cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / Save as PDF</span>
          </button>
        </div>
      </div>

      {/* Printable Customer Ledger Document */}
      <div
        ref={printContainerRef}
        className="mx-auto max-w-4xl rounded-lg border border-slate-200 bg-white p-6 sm:p-9 text-slate-900 shadow-sm printable-document"
        style={{ color: '#0f172a' }}
      >
        {/* Header Section */}
        <div className="flex flex-col sm:flex-row justify-between gap-4 border-b-2 border-slate-900 pb-5">
          {/* Company Brand */}
          <div className="space-y-1 max-w-md">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400 text-slate-950 font-bold shadow-xs">
                <Sun className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-black tracking-tight text-slate-900">
                  {settings.shopName}
                </h1>
                <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">
                  {settings.tagline}
                </p>
              </div>
            </div>

            <div className="pt-1.5 text-xs text-slate-600 space-y-0.5">
              <p className="flex items-center gap-1">
                <MapPin className="h-3 w-3 text-slate-400 shrink-0" />
                <span>{settings.address}, {settings.city}</span>
              </p>
              <p className="flex items-center gap-1">
                <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                <span>{settings.phone}</span>
                <span className="mx-1">•</span>
                <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                <span>{settings.email}</span>
              </p>
              {settings.taxRegistrationNumber && (
                <p className="text-[10px] font-bold text-slate-700">
                  NTN / Tax ID: {settings.taxRegistrationNumber}
                </p>
              )}
            </div>
          </div>

          {/* Statement Document Meta */}
          <div className="sm:text-right space-y-1">
            <span className="inline-block rounded bg-amber-100 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-950 border border-amber-300">
              CUSTOMER STATEMENT & TOTAL RECORD
            </span>
            <p className="text-xs font-mono font-bold text-slate-700 pt-1">
              Statement Date: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
            </p>
            <p className="text-[11px] text-slate-500">
              Account ID: <span className="font-mono font-bold text-slate-800">{customer.id.toUpperCase()}</span>
            </p>
          </div>
        </div>

        {/* Client & Solar Site Profile Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-b border-slate-200">
          {/* Customer Details */}
          <div className="bg-slate-50 rounded-lg p-3.5 border border-slate-200 space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Client & Billing Information
            </span>
            <h2 className="text-base font-bold text-slate-900">{customer.name}</h2>
            <div className="space-y-1 text-xs text-slate-700">
              <p className="flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-semibold">{customer.phone}</span>
                {customer.whatsapp && (
                  <span className="text-[10px] text-emerald-700 font-medium bg-emerald-100/80 px-1.5 py-0.5 rounded">
                    WA: {customer.whatsapp}
                  </span>
                )}
              </p>
              {customer.email && (
                <p className="flex items-center gap-1.5 text-slate-600">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  <span>{customer.email}</span>
                </p>
              )}
              <p className="flex items-start gap-1.5 text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                <span>{customer.address ? `${customer.address}, ${customer.city}` : customer.city || 'Installation Site'}</span>
              </p>
              {customer.nationalIdOrTax && (
                <p className="text-[11px] text-slate-600 font-mono">
                  CNIC / NTN: {customer.nationalIdOrTax}
                </p>
              )}
            </div>
          </div>

          {/* Solar Plant Specifications */}
          <div className="bg-amber-50/60 rounded-lg p-3.5 border border-amber-200 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
                Solar Power Plant Profile
              </span>
              <span className="text-[10px] font-semibold bg-amber-200/80 text-amber-950 px-2 py-0.5 rounded">
                {(customer.customerType || 'RESIDENTIAL').replace(/_/g, ' ')}
              </span>
            </div>

            <div className="space-y-1 text-xs text-slate-800">
              <div className="flex justify-between py-0.5 border-b border-amber-200/60">
                <span className="text-slate-600">Installed Capacity:</span>
                <span className="font-bold text-amber-800">
                  {customer.installedCapacityKw ? `${customer.installedCapacityKw} kW DC Array` : 'Custom Solar System'}
                </span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-amber-200/60">
                <span className="text-slate-600">System Architecture:</span>
                <span className="font-semibold text-slate-800">
                  {customer.systemType ? customer.systemType.replace(/_/g, ' ') : 'Turnkey Setup'}
                </span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-amber-200/60">
                <span className="text-slate-600">Inverter S/N:</span>
                <span className="font-mono font-medium text-slate-800">
                  {customer.inverterSerial || 'On Record / Commissioned'}
                </span>
              </div>
              {customer.consumerNumber && (
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-600">Utility Consumer #:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {customer.consumerNumber}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Account Financial Overview Cards */}
        <div className="grid grid-cols-3 gap-3 my-4">
          <div className="p-3 rounded-lg border border-slate-200 bg-white">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Lifetime Total Invoiced
            </span>
            <p className="mt-0.5 text-lg font-black text-slate-900">
              {formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-slate-500">{sortedInvoices.length} Total Billing Documents</p>
          </div>

          <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/50">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              Total Amount Received
            </span>
            <p className="mt-0.5 text-lg font-black text-emerald-700">
              {formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-emerald-700">
              {totalSettlementDiscounts > 0.01
                ? `Plus ${formatCurrency(totalSettlementDiscounts, settings.currency, settings.currencyPosition)} settlement discounts`
                : 'Verified Cleared Receipts'}
            </p>
          </div>

          <div className={`p-3 rounded-lg border ${totalBalanceDue > 0 ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200 bg-white'}`}>
            <span className={`text-[10px] font-bold uppercase tracking-wider ${totalBalanceDue > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
              Net Outstanding Balance
            </span>
            <p className={`mt-0.5 text-lg font-black ${totalBalanceDue > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {formatCurrency(totalBalanceDue, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-slate-500">
              {totalBalanceDue > 0 ? 'Pending Settlement' : 'All Dues Fully Cleared'}
            </p>
          </div>
        </div>

        {/* 1-Line Balance Formula Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] -mt-1 mb-4">
          <div className="flex flex-wrap items-center gap-1.5 font-mono">
            <span className="font-sans font-semibold text-slate-600">Summary:</span>
            <span className="font-bold text-slate-900">
              {formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}
            </span>
            <span className="text-slate-500 text-[10px] font-sans">(Billed)</span>
            <span className="text-slate-400 font-bold">−</span>
            <span className="font-bold text-emerald-700">
              {formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}
            </span>
            <span className="text-emerald-700/80 text-[10px] font-sans">(Paid)</span>
            {totalSettlementDiscounts > 0.01 && (
              <>
                <span className="text-slate-400 font-bold">−</span>
                <span className="font-bold text-amber-700">
                  {formatCurrency(totalSettlementDiscounts, settings.currency, settings.currencyPosition)}
                </span>
                <span className="text-amber-700/80 text-[10px] font-sans">(Disc)</span>
              </>
            )}
            <span className="text-slate-400 font-bold">=</span>
            <span className={`font-black ${totalBalanceDue > 0.01 ? 'text-rose-600' : 'text-emerald-700'}`}>
              {totalBalanceDue > 0.01
                ? `Due ${formatCurrency(totalBalanceDue, settings.currency, settings.currencyPosition)}`
                : 'Settled'}
            </span>
          </div>
          <div className="text-[10px] text-slate-600">
            {lastLedgerPayment ? (
              <span>
                Last Payment: <strong className="text-slate-900">{formatDate(lastLedgerPayment.date)}</strong>{' '}
                (<strong className="font-mono text-emerald-700">{formatCurrency(lastLedgerPayment.credit, settings.currency, settings.currencyPosition)}</strong>)
              </span>
            ) : (
              <span className="text-slate-400">No payments recorded yet</span>
            )}
          </div>
        </div>

        {/* Running-Balance Khata Statement (Single Chronological View) */}
        <div className="my-5 space-y-2">
          <div className="flex items-center justify-between pb-1 border-b-2 border-slate-900">
            <h3 className="font-extrabold text-slate-900 uppercase text-xs tracking-wider flex items-center gap-1.5">
              <BookOpen className="h-4 w-4 text-amber-600" />
              <span>
                Running-Balance Khata Ledger
                {filterStart || filterEnd ? ` (${filterStart || 'Start'} to ${filterEnd || 'Today'})` : ''}
              </span>
            </h3>
            <span className="text-[10px] text-slate-500 font-semibold">
              {khataLedger.entries.length} Entries
            </span>
          </div>

          {khataLedger.overpaymentCredit > 0.01 && (
            <div className="rounded border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] text-blue-900 font-semibold">
              Note: This account also has {formatCurrency(khataLedger.overpaymentCredit, settings.currency, settings.currencyPosition)} recorded as overpayment / advance credit.
            </div>
          )}

          {khataLedger.entries.length === 0 && khataLedger.openingBalance === 0 ? (
            <p className="text-center py-4 text-slate-400 text-xs italic">
              No commercial ledger entries for this period.
            </p>
          ) : (
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-100 text-[10px] font-bold text-slate-700 uppercase border-b border-slate-200">
                  <th className="py-1.5 px-2">Date</th>
                  <th className="py-1.5 px-2">Ref #</th>
                  <th className="py-1.5 px-2">Particulars / Method</th>
                  <th className="py-1.5 px-2 text-right">Debit (Bill)</th>
                  <th className="py-1.5 px-2 text-right">Credit (Paid/Disc)</th>
                  <th className="py-1.5 px-2 text-right">Running Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(filterStart || filterEnd) && (
                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td colSpan={5} className="py-1.5 px-2">Opening Balance</td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold">
                      {formatCurrency(khataLedger.openingBalance, settings.currency, settings.currencyPosition)}
                    </td>
                  </tr>
                )}
                {khataLedger.entries.map((entry) => (
                  <tr key={entry.id} className={entry.kind === 'ADJUSTMENT' ? 'bg-rose-50' : entry.kind === 'DISCOUNT' ? 'bg-amber-50/40' : ''}>
                    <td className="py-1.5 px-2 whitespace-nowrap text-slate-700">{formatDate(entry.date)}</td>
                    <td className="py-1.5 px-2 font-mono font-bold text-slate-900 whitespace-nowrap">{entry.invoiceNumber}</td>
                    <td className="py-1.5 px-2 text-slate-700 align-top">
                      <div>
                        <span className="font-semibold">
                          {entry.kind === 'INVOICE'
                            ? 'Bill'
                            : entry.kind === 'PAYMENT' || entry.kind === 'LEGACY_PAYMENT'
                            ? 'Payment'
                            : entry.kind === 'DISCOUNT'
                            ? 'Discount'
                            : 'Adj'}
                        </span>
                        :{' '}
                        {entry.kind === 'INVOICE' && showItemDetails && entry.items && entry.items.length > 0
                          ? `${entry.items.length} item${entry.items.length === 1 ? '' : 's'} billed`
                          : entry.description}
                        {entry.method ? ` (${entry.method.replace(/_/g, ' ')})` : ''}
                        {entry.referenceNo ? ` #${entry.referenceNo}` : ''}
                      </div>
                      {entry.kind === 'INVOICE' && showItemDetails && entry.items && entry.items.length > 0 && (
                        <ul className="mt-1 space-y-0.5 pl-2 border-l-2 border-amber-300 text-[10px] text-slate-600">
                          {entry.items.map((it, idx) => (
                            <li key={idx} className="flex flex-wrap items-baseline justify-between gap-x-2">
                              <span>
                                <strong className="text-slate-800">{it.quantity}{it.unit ? ` ${it.unit}` : ''}</strong> × {it.description}
                                <span className="text-slate-400"> @ {formatCurrency(it.unitPrice, settings.currency, settings.currencyPosition)}</span>
                                {it.discountPercent ? <span className="text-amber-700"> (-{it.discountPercent}%)</span> : null}
                              </span>
                              <span className="font-mono font-semibold text-slate-700">
                                {formatCurrency(it.total, settings.currency, settings.currencyPosition)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-slate-900 whitespace-nowrap">
                      {entry.debit > 0 ? formatCurrency(entry.debit, settings.currency, settings.currencyPosition) : '—'}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-emerald-700 whitespace-nowrap">
                      {entry.credit > 0 ? formatCurrency(entry.credit, settings.currency, settings.currencyPosition) : '—'}
                    </td>
                    <td className={`py-1.5 px-2 text-right font-mono font-bold whitespace-nowrap ${entry.runningBalance > 0.01 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {entry.runningBalance < -0.01
                        ? `CR ${formatCurrency(Math.abs(entry.runningBalance), settings.currency, settings.currencyPosition)}`
                        : formatCurrency(entry.runningBalance, settings.currency, settings.currencyPosition)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-900">
                  <td colSpan={3} className="py-1.5 px-2 text-right uppercase text-[10px]">Period Totals / Closing Balance:</td>
                  <td className="py-1.5 px-2 text-right font-mono">{formatCurrency(khataLedger.periodDebit, settings.currency, settings.currencyPosition)}</td>
                  <td className="py-1.5 px-2 text-right font-mono text-emerald-700">{formatCurrency(khataLedger.periodPaid + khataLedger.periodDiscount, settings.currency, settings.currencyPosition)}</td>
                  <td className="py-1.5 px-2 text-right font-mono text-rose-600">{formatCurrency(khataLedger.closingBalance, settings.currency, settings.currencyPosition)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* Section 1: Complete Invoices & Quotations History (Itemized & Payment-Linked) */}
        <div className="my-5 space-y-3">
          <div className="flex items-center justify-between pb-1 border-b-2 border-slate-900">
            <h3 className="font-extrabold text-slate-900 uppercase text-xs tracking-wider flex items-center gap-1.5">
              <FileSpreadsheet className="h-4 w-4 text-amber-600" />
              <span>1. Complete Invoice & Quotation Ledger (Items, Payments & Pending)</span>
            </h3>
            <span className="text-[10px] text-slate-500 font-semibold">
              {sortedInvoices.length} Records
            </span>
          </div>

          {sortedInvoices.length === 0 ? (
            <p className="text-center py-4 text-slate-400 text-xs italic">
              No invoices or quotations have been created for this client yet.
            </p>
          ) : (
            <div className="space-y-3">
              {sortedInvoices.map((inv) => {
                const isQuote = inv.type === 'QUOTATION';
                const invPayments = Array.isArray(inv.payments) ? inv.payments : [];
                const recordedPaySum = Math.round(invPayments.reduce((s, p) => s + (Number(p?.amount) || 0), 0) * 100) / 100;
                const legacyPaidDiff = !isQuote ? Math.round(((Number(inv.paidAmount) || 0) - recordedPaySum) * 100) / 100 : 0;
                const effDisc = !isQuote ? getEffectiveSettlementDiscount(inv) : 0;
                const isOverpay = (Number(inv.paidAmount) || 0) > (Number(inv.grandTotal) || 0) && (Number(inv.balanceDue) || 0) === 0;
                const invGap = Math.max(0, (Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0) - (Number(inv.balanceDue) || 0));
                const appliedInvDisc = isOverpay ? 0 : Math.min(effDisc, invGap);
                const hasExtraCharges =
                  (Number(inv.discountTotal) || 0) > 0 ||
                  (Number(inv.specialDiscount) || 0) > 0 ||
                  (Number(inv.taxAmount) || 0) > 0 ||
                  (Number(inv.shippingOrFreight) || 0) > 0 ||
                  (Number(inv.installationCharge) || 0) > 0 ||
                  (Number(inv.tradeInTotal) || 0) > 0;

                return (
                  <div
                    key={inv.id}
                    className="rounded-lg border border-slate-300 bg-white overflow-hidden break-inside-avoid"
                  >
                    {/* Invoice Header Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 border-b border-slate-300 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-black text-slate-900">{inv.invoiceNumber}</span>
                        <span className="text-[11px] font-medium text-slate-600">{formatDate(inv.date)}</span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          isQuote
                            ? 'bg-blue-100 text-blue-900 border border-blue-200'
                            : 'bg-slate-200 text-slate-700'
                        }`}>
                          {isQuote ? 'Quotation (Est.)' : inv.type}
                        </span>
                        <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider ${
                          isQuote
                            ? 'bg-blue-100 text-blue-900'
                            : inv.status === 'PAID'
                            ? 'bg-emerald-100 text-emerald-900'
                            : inv.status === 'PARTIAL'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-900'
                        }`}>
                          {isQuote ? 'PROPOSAL' : inv.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                        <span className="text-slate-700">
                          Bill: <strong className="text-slate-900">{formatCurrency(inv.grandTotal, settings.currency, settings.currencyPosition)}</strong>
                        </span>
                        {!isQuote && (
                          <>
                            <span className="text-emerald-700">
                              Paid: <strong>{formatCurrency(inv.paidAmount, settings.currency, settings.currencyPosition)}</strong>
                            </span>
                            <span className={inv.balanceDue > 0.01 ? 'text-rose-600' : 'text-emerald-700'}>
                              Due: <strong>{formatCurrency(inv.balanceDue, settings.currency, settings.currencyPosition)}</strong>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Invoice Line Items Breakdown */}
                    {showItemDetails && inv.items && inv.items.length > 0 && (
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-slate-50/80 text-[9px] font-bold text-slate-500 uppercase border-b border-slate-200">
                            <th className="py-1 px-2.5 w-7">#</th>
                            <th className="py-1 px-2.5">Item / Product Description</th>
                            <th className="py-1 px-2.5 text-center w-20">Qty</th>
                            <th className="py-1 px-2.5 text-right w-24">Rate</th>
                            <th className="py-1 px-2.5 text-right w-28">Line Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inv.items.map((it, idx) => (
                            <tr key={it.id || idx}>
                              <td className="py-1.5 px-2.5 text-slate-400 font-mono">{idx + 1}</td>
                              <td className="py-1.5 px-2.5 text-slate-800">
                                <div className="font-semibold text-slate-900">{it.description}</div>
                                {(it.brand || it.specs || it.serialNumbers) && (
                                  <div className="text-[10px] text-slate-500">
                                    {[it.brand, it.specs, it.serialNumbers ? `S/N: ${it.serialNumbers}` : ''].filter(Boolean).join(' • ')}
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 text-center font-mono text-slate-700 whitespace-nowrap">
                                {it.quantity} {it.unit || 'pcs'}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                                {formatCurrency(it.unitPrice, settings.currency, settings.currencyPosition)}
                                {it.discountPercent > 0 && (
                                  <div className="text-[9px] text-amber-700">-{it.discountPercent}%</div>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                {formatCurrency(it.total, settings.currency, settings.currencyPosition)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}

                    {/* Extra Bill Charges / Adjustments Strip */}
                    {showItemDetails && hasExtraCharges && (
                      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-0.5 px-3 py-1 bg-slate-50/70 border-t border-slate-100 text-[10px] font-mono text-slate-600">
                        {(Number(inv.discountTotal) || 0) > 0 && (
                          <span className="text-amber-700">Item Disc: −{formatCurrency(inv.discountTotal, settings.currency, settings.currencyPosition)}</span>
                        )}
                        {(Number(inv.specialDiscount) || 0) > 0 && (
                          <span className="text-amber-700">
                            Special Disc{inv.specialDiscountReason ? ` (${inv.specialDiscountReason})` : ''}: −{inv.specialDiscountType === 'PERCENT' ? `${inv.specialDiscount}%` : formatCurrency(inv.specialDiscount || 0, settings.currency, settings.currencyPosition)}
                          </span>
                        )}
                        {(Number(inv.taxAmount) || 0) > 0 && (
                          <span>Tax: +{formatCurrency(inv.taxAmount, settings.currency, settings.currencyPosition)}</span>
                        )}
                        {(Number(inv.shippingOrFreight) || 0) > 0 && (
                          <span>Freight: +{formatCurrency(inv.shippingOrFreight, settings.currency, settings.currencyPosition)}</span>
                        )}
                        {(Number(inv.installationCharge) || 0) > 0 && (
                          <span>Install: +{formatCurrency(inv.installationCharge, settings.currency, settings.currencyPosition)}</span>
                        )}
                        {(Number(inv.tradeInTotal) || 0) > 0 && (
                          <span className="text-blue-700">Trade-In: −{formatCurrency(inv.tradeInTotal || 0, settings.currency, settings.currencyPosition)}</span>
                        )}
                      </div>
                    )}

                    {/* Linked Payments & Remaining Balance Footer (Commercial Invoices Only) */}
                    {!isQuote && (
                      <div className="border-t border-slate-200 bg-emerald-50/30 px-3 py-2 text-[10px] space-y-1">
                        {invPayments.length === 0 && legacyPaidDiff <= 0.01 && appliedInvDisc <= 0.01 ? (
                          <div className="flex items-center justify-between text-slate-500">
                            <span className="italic">No payments received against this invoice yet.</span>
                            <span className="font-mono font-bold text-rose-600">
                              Pending Due: {formatCurrency(inv.balanceDue, settings.currency, settings.currencyPosition)}
                            </span>
                          </div>
                        ) : (
                          <>
                            <div className="space-y-0.5">
                              {invPayments.map((p, pIdx) => (
                                <div key={p.id || pIdx} className="flex flex-wrap items-center justify-between gap-2 text-slate-700">
                                  <span>
                                    <span className="font-bold text-emerald-800">Payment</span> • {formatDate(p.date)} •{' '}
                                    <span className="font-semibold">{p.method.replace(/_/g, ' ')}</span>
                                    {p.referenceNo ? <span className="font-mono text-slate-500"> #{p.referenceNo}</span> : null}
                                    {p.notes ? <span className="text-slate-500"> — {p.notes}</span> : null}
                                  </span>
                                  <span className="font-mono font-bold text-emerald-700 whitespace-nowrap">
                                    +{formatCurrency(p.amount, settings.currency, settings.currencyPosition)}
                                    {(Number(p.discount) || 0) > 0 && (
                                      <span className="ml-1.5 text-amber-700">
                                        (Disc {formatCurrency(Number(p.discount) || 0, settings.currency, settings.currencyPosition)})
                                      </span>
                                    )}
                                  </span>
                                </div>
                              ))}
                              {legacyPaidDiff > 0.01 && (
                                <div className="flex items-center justify-between text-slate-700">
                                  <span>Prior payment recorded (no receipt breakdown)</span>
                                  <span className="font-mono font-bold text-emerald-700">
                                    +{formatCurrency(legacyPaidDiff, settings.currency, settings.currencyPosition)}
                                  </span>
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80 font-mono">
                              <span className="text-slate-600 font-sans">
                                Bill {formatCurrency(inv.grandTotal, settings.currency, settings.currencyPosition)} − Paid {formatCurrency(inv.paidAmount, settings.currency, settings.currencyPosition)}
                                {appliedInvDisc > 0.01 ? ` − Disc ${formatCurrency(appliedInvDisc, settings.currency, settings.currencyPosition)}` : ''}
                              </span>
                              <span className={`font-black ${inv.balanceDue > 0.01 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                {inv.balanceDue > 0.01
                                  ? `Pending Due: ${formatCurrency(inv.balanceDue, settings.currency, settings.currencyPosition)}`
                                  : 'PAID IN FULL'}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Section 1 Grand Totals Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-slate-900 bg-slate-100 px-3 py-2 text-xs font-black text-slate-900">
                <span className="uppercase text-[10px] tracking-wider">Total Account Balance:</span>
                <div className="flex flex-wrap items-center gap-4 font-mono">
                  <span>Billed: {formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}</span>
                  <span className="text-emerald-700">Paid: {formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}</span>
                  {totalSettlementDiscounts > 0.01 && (
                    <span className="text-amber-700">Disc: {formatCurrency(totalSettlementDiscounts, settings.currency, settings.currencyPosition)}</span>
                  )}
                  <span className={totalBalanceDue > 0.01 ? 'text-rose-600' : 'text-emerald-700'}>
                    Due: {formatCurrency(totalBalanceDue, settings.currency, settings.currencyPosition)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Detailed Payment Receipts Ledger */}
        {allPayments.length > 0 && (
          <div className="my-5 space-y-2">
            <div className="flex items-center justify-between pb-1 border-b-2 border-slate-900">
              <h3 className="font-extrabold text-slate-900 uppercase text-xs tracking-wider flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>2. Payment Receipts & Verification History</span>
              </h3>
              <span className="text-[10px] text-slate-500 font-semibold">
                {allPayments.length} Transactions
              </span>
            </div>

            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-[10px] font-bold text-slate-700 uppercase border-b border-slate-200">
                  <th className="py-2 px-2.5">Date</th>
                  <th className="py-2 px-2.5">Against Document</th>
                  <th className="py-2 px-2.5">Payment Method</th>
                  <th className="py-2 px-2.5">Reference / Cheque #</th>
                  <th className="py-2 px-2.5 text-right">Amount Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {allPayments.map((p, idx) => (
                  <tr key={p.id || idx} className="hover:bg-slate-50">
                    <td className="py-2 px-2.5 font-medium text-slate-700">{formatDate(p.date)}</td>
                    <td className="py-2 px-2.5 font-mono font-bold text-slate-900">{p.invoiceNumber}</td>
                    <td className="py-2 px-2.5">
                      <span className="text-[10px] font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                        {p.method.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600">
                      {p.referenceNo || p.notes || '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right font-bold text-emerald-700">
                      + {formatCurrency(p.amount, settings.currency, settings.currencyPosition)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-emerald-50/80 font-black text-emerald-950 border-t-2 border-emerald-800">
                  <td colSpan={4} className="py-2 px-2.5 text-right uppercase text-[10px] tracking-wider">
                    Total Collections Received:
                  </td>
                  <td className="py-2 px-2.5 text-right text-emerald-800 text-sm">
                    {formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Bank & Payment Settlement Instructions */}
        {(settings.bankAccountNumber || settings.bankName || settings.bankDetails) && totalBalanceDue > 0 && (
          <div className="mt-5 p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Official Bank Settlement Account
            </span>
            <p className="text-xs text-slate-800 font-mono whitespace-pre-line leading-relaxed">
              {typeof settings.bankDetails === 'string'
                ? settings.bankDetails
                : [
                    settings.bankName ? `Bank: ${settings.bankName}` : '',
                    settings.bankAccountTitle ? `Title: ${settings.bankAccountTitle}` : '',
                    settings.bankAccountNumber ? `A/C: ${settings.bankAccountNumber}` : '',
                    settings.ibanOrSwift ? `IBAN: ${settings.ibanOrSwift}` : ''
                  ].filter(Boolean).join('\n')}
            </p>
          </div>
        )}

        {/* Signatures & Verification Footer */}
        <div className="mt-10 pt-6 border-t border-slate-300 grid grid-cols-2 gap-8 text-center text-xs">
          <div>
            <div className="h-10 border-b border-dashed border-slate-400 mx-auto w-48 mb-1" />
            <p className="font-bold text-slate-800">{customer.name}</p>
            <p className="text-[10px] text-slate-500">Client / Site Authorized Signatory</p>
          </div>

          <div>
            <div className="h-10 border-b border-dashed border-slate-400 mx-auto w-48 mb-1" />
            <p className="font-bold text-slate-800">{settings.shopName}</p>
            <p className="text-[10px] text-slate-500">Authorized Accounts & Solar Engineering Dept.</p>
          </div>
        </div>

        <div className="mt-6 text-center text-[10px] text-slate-400 pt-2 border-t border-slate-100">
          This document is a computerized account statement & customer record generated by {settings.shopName}.
        </div>
      </div>
    </div>
  );
};
