import React, { useState } from 'react';
import { 
  Phone, 
  MapPin, 
  Sun, 
  FileText, 
  Printer,
  Plus,
  Send,
  MessageCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  DollarSign,
  ChevronDown,
  Tag,
  Copy,
  Check,
  Trash2,
  Edit3,
  BookOpen,
  AlertTriangle,
  Layers,
  Calendar,
  Search,
  Download,
  ArrowRightLeft,
  Users,
  Package,
  ChevronRight
} from 'lucide-react';
import { Customer, Invoice, PaymentMethod, ShopSettings, PaymentRequestMessageType } from '../../types/solar';
import { Modal } from '../common/Modal';
import { Badge } from '../common/Badge';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { formatWhatsAppNumber, openWhatsApp, buildPaymentRequestMessage } from '../../utils/sendDirect';
import {
  getEffectiveSettlementDiscount,
  buildCustomerLedgerEntries,
  getCustomerCreditBalance,
  getCustomerCreditSummary,
  getInvoiceAgingDays,
} from '../../utils/reconciliation';

interface CustomerDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer | null;
  invoices: Invoice[];
  settings: ShopSettings;
  onViewInvoice: (invoice: Invoice) => void;
  onOpenInvoiceEditor: (invoice?: Invoice) => void;
  onSendInvoice?: (invoice: Invoice) => void;
  onPrintCustomerStatement?: (customer: Customer) => void;
  onOpenRecordPayment?: (invoice: Invoice) => void;
  onOpenLumpSumPayment?: (customer: Customer) => void;
  onEditPayment?: (
    invoiceId: string,
    paymentId: string,
    updates: { amount: number; discount: number; date: string; method: PaymentMethod; referenceNo: string; notes: string }
  ) => void;
  onDeletePayment?: (invoiceId: string, paymentId: string) => void;
  onAdjustCustomerCredit?: (customerId: string) => void;
  onRemoveCustomerCredit?: (customerId: string) => void;
  onOpenClientGroupForCustomer?: (customer: Customer) => void;
}

export const CustomerDetailModal: React.FC<CustomerDetailModalProps> = ({
  isOpen,
  onClose,
  customer,
  invoices,
  settings,
  onViewInvoice,
  onOpenInvoiceEditor,
  onSendInvoice,
  onPrintCustomerStatement,
  onOpenRecordPayment,
  onOpenLumpSumPayment,
  onEditPayment,
  onDeletePayment,
  onAdjustCustomerCredit,
  onRemoveCustomerCredit,
  onOpenClientGroupForCustomer,
}) => {
  const [reminderMessageType, setReminderMessageType] = useState<PaymentRequestMessageType>('FRIENDLY');
  const [showReminderOptions, setShowReminderOptions] = useState<boolean>(false);
  const [reminderCustomNote, setReminderCustomNote] = useState<string>('');
  const [activeSection, setActiveSection] = useState<'KHATA' | 'INVOICES'>('KHATA');
  const [datePreset, setDatePreset] = useState<'ALL' | 'MONTH' | 'QUARTER' | 'CUSTOM'>('ALL');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [editingPaymentKey, setEditingPaymentKey] = useState<string | null>(null);
  const [editPayForm, setEditPayForm] = useState<{
    amount: number;
    discount: number;
    date: string;
    method: PaymentMethod;
    referenceNo: string;
    notes: string;
  }>({
    amount: 0,
    discount: 0,
    date: '',
    method: 'BANK_TRANSFER',
    referenceNo: '',
    notes: '',
  });
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [copiedReminder, setCopiedReminder] = useState<boolean>(false);
  const [copiedKhata, setCopiedKhata] = useState<boolean>(false);
  const [khataSearch, setKhataSearch] = useState<string>('');
  const [khataKindFilter, setKhataKindFilter] = useState<'ALL' | 'INVOICE' | 'PAYMENT' | 'DISCOUNT' | 'ADJUSTMENT'>('ALL');
  const [showKhataItems, setShowKhataItems] = useState<boolean>(true);
  const [collapsedInvoiceIds, setCollapsedInvoiceIds] = useState<Record<string, boolean>>({});
  const [confirmRemoveCredit, setConfirmRemoveCredit] = useState<boolean>(false);

  if (!customer) return null;

  const customerInvoices = invoices.filter((i) => i.customerId === customer.id);
  const actualInvoices = customerInvoices.filter((i) => i.type !== 'QUOTATION');
  const totalInvoiced = Math.round(actualInvoices.reduce((acc, i) => acc + (Number(i.grandTotal) || 0), 0) * 100) / 100;
  const totalPaid = Math.round(actualInvoices.reduce((acc, i) => acc + (Number(i.paidAmount) || 0), 0) * 100) / 100;
  const totalSettlementDiscounts = Math.round(
    actualInvoices.reduce((acc, i) => {
      const sd = getEffectiveSettlementDiscount(i);
      const isOverpay = (Number(i.paidAmount) || 0) > (Number(i.grandTotal) || 0) && (Number(i.balanceDue) || 0) === 0;
      const gap = Math.max(0, (Number(i.grandTotal) || 0) - (Number(i.paidAmount) || 0) - (Number(i.balanceDue) || 0));
      return acc + (isOverpay ? 0 : Math.min(sd, gap));
    }, 0) * 100
  ) / 100;
  const balanceDue = Math.round(actualInvoices.reduce((acc, i) => acc + (Number(i.balanceDue) || 0), 0) * 100) / 100;
  const overpaymentCredit = getCustomerCreditBalance(customer.id, invoices);
  const creditSummary = getCustomerCreditSummary(customer.id, invoices);
  const paidPct = totalInvoiced > 0 ? Math.min(100, Math.round(((totalPaid + totalSettlementDiscounts) / totalInvoiced) * 100)) : 100;
  const hasDue = balanceDue > 0.01;
  const pendingInvoices = actualInvoices.filter((i) => i.balanceDue > 0);
  const primaryPendingInvoice = pendingInvoices[0] || actualInvoices[0];

  const today = new Date();
  const startOfMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
  const quarterDate = new Date(today.getFullYear(), today.getMonth() - 2, 1);
  const startOfQuarter = `${quarterDate.getFullYear()}-${String(quarterDate.getMonth() + 1).padStart(2, '0')}-01`;
  const filterStart =
    datePreset === 'MONTH' ? startOfMonth : datePreset === 'QUARTER' ? startOfQuarter : datePreset === 'CUSTOM' ? customStart : undefined;
  const filterEnd = datePreset === 'CUSTOM' ? customEnd : undefined;
  const ledger = buildCustomerLedgerEntries(customer.id, invoices, filterStart, filterEnd);
  const allTimeLedger = filterStart || filterEnd ? buildCustomerLedgerEntries(customer.id, invoices) : ledger;
  const lastPaymentEntry = [...allTimeLedger.entries]
    .reverse()
    .find((e) => e.kind === 'PAYMENT' || e.kind === 'LEGACY_PAYMENT');
  const periodAdjCount = ledger.entries.filter((e) => e.kind === 'ADJUSTMENT').length;
  const periodPaymentCount = ledger.entries.filter((e) => e.kind === 'PAYMENT' || e.kind === 'LEGACY_PAYMENT').length;
  const periodInvoiceCount = ledger.entries.filter((e) => e.kind === 'INVOICE').length;
  const filteredLedgerEntries = ledger.entries.filter((entry) => {
    if (khataKindFilter === 'INVOICE' && entry.kind !== 'INVOICE') return false;
    if (khataKindFilter === 'PAYMENT' && entry.kind !== 'PAYMENT' && entry.kind !== 'LEGACY_PAYMENT') return false;
    if (khataKindFilter === 'DISCOUNT' && entry.kind !== 'DISCOUNT') return false;
    if (khataKindFilter === 'ADJUSTMENT' && entry.kind !== 'ADJUSTMENT') return false;
    if (khataSearch.trim()) {
      const q = khataSearch.trim().toLowerCase();
      const itemsText = (entry.items || []).map((it) => it.description).join(' ');
      const hay = `${entry.invoiceNumber} ${entry.description} ${itemsText} ${entry.method || ''} ${entry.referenceNo || ''} ${entry.date}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const startEditPayment = (invoiceId: string, paymentId: string) => {
    const inv = invoices.find((i) => i.id === invoiceId);
    const p = inv?.payments?.find((x) => x.id === paymentId);
    if (!p) return;
    setEditPayForm({
      amount: Number(p.amount) || 0,
      discount: Number(p.discount) || 0,
      date: p.date || '',
      method: p.method || 'BANK_TRANSFER',
      referenceNo: p.referenceNo || '',
      notes: p.notes || '',
    });
    setEditingPaymentKey(`${invoiceId}::${paymentId}`);
    setConfirmDeleteKey(null);
  };

  const buildKhataTextSummary = (maxLines?: number) => {
    const shop = settings.shopName || 'SolarCraft ERP';
    const entriesToUse = maxLines ? ledger.entries.slice(-maxLines) : ledger.entries;
    const lines = entriesToUse
      .map((e) => {
        const amt =
          e.debit > 0
            ? `+${formatCurrency(e.debit, settings.currency, settings.currencyPosition)} (Bill ${e.invoiceNumber})`
            : `-${formatCurrency(e.credit, settings.currency, settings.currencyPosition)} (${e.kind === 'DISCOUNT' ? 'Disc' : e.kind === 'ADJUSTMENT' ? 'Adj' : 'Paid'})`;
        const balText =
          e.runningBalance < -0.01
            ? `Credit +${formatCurrency(Math.abs(e.runningBalance), settings.currency, settings.currencyPosition)}`
            : e.runningBalance <= 0.01
            ? 'Settled'
            : `Due ${formatCurrency(e.runningBalance, settings.currency, settings.currencyPosition)}`;
        const itemLines =
          e.kind === 'INVOICE' && e.items && e.items.length > 0
            ? '\n' +
              e.items
                .map(
                  (it) =>
                    `   - ${it.quantity}${it.unit ? ` ${it.unit}` : ''} × ${it.description} @ ${formatCurrency(it.unitPrice, settings.currency, settings.currencyPosition)} = ${formatCurrency(it.total, settings.currency, settings.currencyPosition)}`
                )
                .join('\n')
            : '';
        return `• ${formatDate(e.date)} ${amt} → ${balText}${itemLines}`;
      })
      .join('\n');
    return (
      `*Account Khata Statement — ${shop}*\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `Client: *${customer.name}*\n` +
      `Total Billed: ${formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)} − Paid: ${formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}` +
      (totalSettlementDiscounts > 0.01 ? ` − Disc: ${formatCurrency(totalSettlementDiscounts, settings.currency, settings.currencyPosition)}` : '') +
      ` = Remaining Due: ${formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}\n` +
      (filterStart || filterEnd ? `Period: ${filterStart || 'Start'} to ${filterEnd || 'Today'}\nOpening Bal: ${formatCurrency(ledger.openingBalance, settings.currency, settings.currencyPosition)}\n` : '') +
      (lines ? `\n${lines}\n` : '') +
      `\n*Current Balance Due: ${formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}*\n` +
      (overpaymentCredit > 0.01 ? `Advance / Overpaid Credit: ${formatCurrency(overpaymentCredit, settings.currency, settings.currencyPosition)}\n` : '') +
      `\n📞 ${settings.phone}`
    );
  };

  const handleShareLedgerWhatsApp = () => {
    const targetPhone = customer.whatsapp || customer.phone || '';
    openWhatsApp(targetPhone, buildKhataTextSummary(8));
  };

  const handleCopyKhata = () => {
    navigator.clipboard?.writeText(buildKhataTextSummary()).catch(() => {});
    setCopiedKhata(true);
    setTimeout(() => setCopiedKhata(false), 2000);
  };

  const handleExportKhataCsv = () => {
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const headers = ['Date', 'Type', 'Ref #', 'Details', 'Items Breakdown', 'Method', 'Reference', 'Debit (Bill)', 'Credit (Paid/Disc)', 'Running Balance'];
    const rows = ledger.entries.map((e) => {
      const itemsBreakdown =
        e.kind === 'INVOICE' && e.items && e.items.length > 0
          ? e.items
              .map(
                (it) =>
                  `${it.quantity}${it.unit ? ` ${it.unit}` : ''} x ${it.description} @ ${it.unitPrice} = ${it.total}`
              )
              .join(' | ')
          : '';
      return [
        e.date,
        e.kind === 'LEGACY_PAYMENT' ? 'PAYMENT' : e.kind,
        e.invoiceNumber,
        e.description,
        itemsBreakdown,
        e.method || '',
        e.referenceNo || '',
        e.debit > 0 ? e.debit.toFixed(2) : '',
        e.credit > 0 ? e.credit.toFixed(2) : '',
        e.runningBalance.toFixed(2),
      ];
    });
    const csv = [headers, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = customer.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'customer';
    link.download = `${safeName}_khata_ledger.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSendWhatsAppReminder = () => {
    const targetPhone = customer.whatsapp || customer.phone || '';
    const amountStr = formatCurrency(balanceDue, settings.currency, settings.currencyPosition);
    const shop = settings.shopName || 'SolarCraft ERP';

    let message = '';
    if (primaryPendingInvoice) {
      message = buildPaymentRequestMessage(
        {
          ...primaryPendingInvoice,
          balanceDue: balanceDue,
        },
        settings,
        reminderMessageType,
        reminderCustomNote
      );
    } else {
      message = `☀️ *${shop}* - Customer Balance Statement\n` +
        `━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `Dear *${customer.name}*,\n\n` +
        `This is an account summary update from *${shop}*:\n` +
        `• Total Billed: ${formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}\n` +
        `• Total Paid: ${formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}\n` +
        `• 🔴 *Current Balance Due: ${amountStr}*\n\n` +
        (reminderCustomNote ? `📝 Note: ${reminderCustomNote}\n\n` : '') +
        `Thank you for choosing *${shop}*! ☀️\n📞 ${settings.phone}`;
    }

    openWhatsApp(targetPhone, message);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={customer.name}
      subtitle={`Solar Client Account & Ledger (${(customer.customerType || 'RESIDENTIAL').replace(/_/g, ' ')})`}
      maxWidth="4xl"
    >
      <div className="space-y-4 text-xs">
        {/* Customer Top Summary Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Billed</span>
            <p className="mt-0.5 text-xl font-black text-slate-900 font-mono">
              {formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">{customerInvoices.length} Documents Logged</p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Total Received</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="mt-0.5 text-xl font-black text-emerald-700 font-mono">
              {formatCurrency(totalPaid, settings.currency, settings.currencyPosition)}
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 rounded-full bg-emerald-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${paidPct}%` }}
                />
              </div>
              <span className="text-[10px] font-bold text-emerald-800 font-mono">{paidPct}%</span>
            </div>
            {totalSettlementDiscounts > 0.01 && (
              <p className="text-[10px] text-amber-800 font-semibold mt-1">
                Settlement Discounts: -{formatCurrency(totalSettlementDiscounts, settings.currency, settings.currencyPosition)}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Pending Balance</span>
              <Clock className="h-3.5 w-3.5 text-rose-600" />
            </div>
            <p className="mt-0.5 text-xl font-black text-rose-600 font-mono">
              {formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-rose-200">
              <span className="text-[11px] text-rose-700 font-medium">
                {hasDue ? 'Milestone Due' : 'All Clear! 🎉'}
              </span>
              {overpaymentCredit > 0.01 && (
                <span className="rounded bg-blue-100 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 font-mono">
                  Credit +{formatCurrency(overpaymentCredit, settings.currency, settings.currencyPosition)}
                </span>
              )}
              <div className="flex items-center gap-1">
                {hasDue && (onOpenLumpSumPayment || (onOpenRecordPayment && primaryPendingInvoice)) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenLumpSumPayment && pendingInvoices.length > 0) {
                        onOpenLumpSumPayment(customer);
                        return;
                      }
                      if (onOpenRecordPayment && primaryPendingInvoice) {
                        onClose();
                        onOpenRecordPayment(primaryPendingInvoice);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 rounded shadow-2xs transition-colors cursor-pointer"
                    title="Receive payment against full customer ledger balance (auto-deducts oldest invoices first)"
                  >
                    <DollarSign className="h-3 w-3" />
                    Receive Pay
                  </button>
                )}
                {hasDue && (
                  <button
                    type="button"
                    onClick={() => setShowReminderOptions(!showReminderOptions)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 px-2 py-0.5 rounded transition-colors cursor-pointer"
                  >
                    <MessageCircle className="h-3 w-3" />
                    <span>WhatsApp</span>
                    <ChevronDown className={`h-2.5 w-2.5 transition-transform ${showReminderOptions ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 1-Line Plain-English Balance Formula Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5 font-mono">
            <span className="text-slate-600 font-sans font-semibold">Formula:</span>
            <span className="font-bold text-slate-900">
              {formatCurrency(totalInvoiced, settings.currency, settings.currencyPosition)}
            </span>
            <span className="text-slate-400 text-[10px] font-sans">(Billed)</span>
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
            <span className={`font-black px-1.5 py-0.5 rounded ${hasDue ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-800'}`}>
              {hasDue ? `Due ${formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}` : 'Settled'}
            </span>
            {overpaymentCredit > 0.01 && (
              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                + Credit {formatCurrency(overpaymentCredit, settings.currency, settings.currencyPosition)}
              </span>
            )}
          </div>
          <div className="text-[10px] text-slate-600">
            {lastPaymentEntry ? (
              <span>
                Last Payment: <strong className="text-slate-900">{formatDate(lastPaymentEntry.date)}</strong>{' '}
                (<strong className="font-mono text-emerald-700">{formatCurrency(lastPaymentEntry.credit, settings.currency, settings.currencyPosition)}</strong>)
              </span>
            ) : (
              <span className="text-slate-400">No payments recorded yet</span>
            )}
          </div>
        </div>

        {/* Payment Due Message Types Box (CRM WhatsApp Dispatcher) */}
        {showReminderOptions && hasDue && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3.5 space-y-2.5 animate-fadeIn shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4 text-emerald-700" />
                <span className="font-bold text-xs text-emerald-950">
                  Select WhatsApp Payment Request Template:
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowReminderOptions(false)}
                className="text-[10px] text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            {/* Template Selector Pills */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setReminderMessageType('FRIENDLY')}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  reminderMessageType === 'FRIENDLY'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                🌿 Friendly Reminder
              </button>
              <button
                type="button"
                onClick={() => setReminderMessageType('COMMERCIAL')}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  reminderMessageType === 'COMMERCIAL'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                💼 Commercial & Bank Details
              </button>
              <button
                type="button"
                onClick={() => setReminderMessageType('SOLAR_MILESTONE')}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  reminderMessageType === 'SOLAR_MILESTONE'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                ⚡ Solar Milestone Call
              </button>
              <button
                type="button"
                onClick={() => setReminderMessageType('URDU_ENG')}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  reminderMessageType === 'URDU_ENG'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                🇵🇰 Urdu یاددہانی
              </button>
              <button
                type="button"
                onClick={() => setReminderMessageType('URGENT')}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  reminderMessageType === 'URGENT'
                    ? 'bg-rose-700 text-white shadow-xs'
                    : 'bg-white text-rose-800 border border-rose-200 hover:bg-rose-50'
                }`}
              >
                🚨 Urgent Overdue Notice
              </button>
              <button
                type="button"
                onClick={() => setReminderMessageType('SHORT_SMS')}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  reminderMessageType === 'SHORT_SMS'
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                📱 Short SMS
              </button>
            </div>

            {/* Custom note */}
            <div>
              <input
                type="text"
                value={reminderCustomNote}
                onChange={(e) => setReminderCustomNote(e.target.value)}
                placeholder="Optional custom remark / payment instructions (e.g. Please clear before dispatch tomorrow)"
                className="w-full rounded border border-emerald-300 bg-white px-2.5 py-1 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Live Message Preview & Action */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-emerald-200">
              <span className="text-[10px] text-emerald-800">
                Will send to: <strong>{customer.phone || customer.whatsapp}</strong>
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const text = primaryPendingInvoice
                      ? buildPaymentRequestMessage(
                          { ...primaryPendingInvoice, balanceDue },
                          settings,
                          reminderMessageType,
                          reminderCustomNote
                        )
                      : `☀️ *${settings.shopName || 'SolarCraft ERP'}* - Customer Balance Statement\n\nDear *${customer.name}*,\nBalance Due: ${formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}\n📞 ${settings.phone}`;
                    navigator.clipboard?.writeText(text).catch(() => {});
                    setCopiedReminder(true);
                    setTimeout(() => setCopiedReminder(false), 2000);
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition-colors cursor-pointer"
                  title="Copy reminder message to clipboard"
                >
                  {copiedReminder ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy Text</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSendWhatsAppReminder}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs transition-colors cursor-pointer"
                >
                  <Send className="h-3 w-3" />
                  <span>Send {reminderMessageType.replace(/_/g, ' ')} Request on WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Site & System Specs */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Solar Project Specification */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 shadow-2xs">
            <div className="flex items-center gap-1.5 pb-2 border-b border-slate-100">
              <Sun className="h-3.5 w-3.5 text-amber-500" />
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                Installed Solar System Profile
              </h4>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">System Capacity:</span>
                <span className="font-bold text-amber-600">
                  {customer.installedCapacityKw ? `${customer.installedCapacityKw} kW DC Array` : 'In Design / Hardware Purchase'}
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">System Architecture:</span>
                <span className="font-medium text-slate-800">
                  {customer.systemType ? customer.systemType.replace(/_/g, ' ') : 'Turnkey Setup'}
                </span>
              </div>

              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Inverter Serial:</span>
                <span className="font-mono text-slate-800">
                  {customer.inverterSerial || 'Pending Commissioning'}
                </span>
              </div>

              <div className="flex justify-between py-1">
                <span className="text-slate-500">Panel Specs:</span>
                <span className="text-slate-800">
                  {customer.panelBrandModel || 'Tier-1 Mono PERC / TOPCon'}
                </span>
              </div>
            </div>
          </div>

          {/* Contact Details & Site Address */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 shadow-2xs">
            <div className="flex items-center gap-1.5 pb-2 border-b border-slate-100">
              <MapPin className="h-3.5 w-3.5 text-amber-500" />
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                Contact & Site Address
              </h4>
            </div>

            <div className="space-y-2 text-xs text-slate-700">
              <div className="flex items-center justify-between">
                <a 
                  href={`tel:${customer.phone}`}
                  className="flex items-center gap-1.5 font-bold text-slate-900 hover:text-amber-600 transition-colors"
                >
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  <span>{customer.phone}</span>
                </a>
                <div className="flex items-center gap-1.5">
                  <a
                    href={`tel:${customer.phone}`}
                    className="text-[10px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded transition-colors"
                  >
                    Call
                  </a>
                  {customer.whatsapp && (
                    <a
                      href={`https://wa.me/${formatWhatsAppNumber(customer.whatsapp)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded transition-colors inline-flex items-center gap-1"
                    >
                      <MessageCircle className="h-2.5 w-2.5" />
                      WhatsApp
                    </a>
                  )}
                </div>
              </div>

              {customer.email && (
                <p className="text-slate-600">✉️ {customer.email}</p>
              )}

              <p className="text-slate-700">
                📍 {customer.address ? `${customer.address}, ${customer.city}` : customer.city}
              </p>

              {customer.consumerNumber && (
                <p className="font-mono text-[11px] text-slate-600 bg-slate-50 p-1.5 rounded border border-slate-100">
                  ⚡ Utility Consumer #: <span className="font-bold text-slate-900">{customer.consumerNumber}</span>
                </p>
              )}

              {customer.notes && (
                <div className="rounded bg-amber-50/50 p-2 border border-amber-100 text-[11px] text-slate-600">
                  <span className="font-bold text-slate-700">Site Notes: </span>
                  {customer.notes}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Overpayment / Credit Alert with Adjust or Remove Actions */}
        {overpaymentCredit > 0.01 && (
          <div className="rounded-xl border border-teal-300 bg-teal-50/80 px-3.5 py-2.5 text-xs text-teal-950 space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <p>
                    This client has{' '}
                    <strong className="font-mono">
                      {formatCurrency(overpaymentCredit, settings.currency, settings.currencyPosition)}
                    </strong>{' '}
                    in <strong>credit balance</strong>
                    {creditSummary.overpaidInvoices.length > 0 && (
                      <span className="text-teal-800">
                        {' '}on{' '}
                        {creditSummary.overpaidInvoices
                          .map((inv) => `${inv.invoiceNumber} (+${formatCurrency(inv.creditAmount, settings.currency, settings.currencyPosition)})`)
                          .join(', ')}
                      </span>
                    )}.
                  </p>
                  {creditSummary.adjustableAmount > 0.01 ? (
                    <p className="text-[11px] text-teal-800 mt-0.5">
                      You can adjust{' '}
                      <strong className="font-mono">
                        {formatCurrency(creditSummary.adjustableAmount, settings.currency, settings.currencyPosition)}
                      </strong>{' '}
                      directly into the pending balance ({formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}), or remove this extra credit.
                    </p>
                  ) : (
                    <p className="text-[11px] text-teal-800 mt-0.5">
                      There is no pending balance to adjust this against. You can remove the extra credit if it was a duplicate or entry mistake.
                    </p>
                  )}
                </div>
              </div>

              {(onAdjustCustomerCredit || onRemoveCustomerCredit) && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {confirmRemoveCredit ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveCustomerCredit?.(customer.id);
                          setConfirmRemoveCredit(false);
                        }}
                        className="rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Confirm Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveCredit(false)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      {creditSummary.adjustableAmount > 0.01 && onAdjustCustomerCredit && (
                        <button
                          type="button"
                          onClick={() => onAdjustCustomerCredit(customer.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-2xs cursor-pointer"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          <span>
                            Adjust {formatCurrency(creditSummary.adjustableAmount, settings.currency, settings.currencyPosition)} in Pending
                          </span>
                        </button>
                      )}
                      {onRemoveCustomerCredit && (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveCredit(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove Credit</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Khata Ledger vs Invoices Tabbed Section */}
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-[11px]">
              <button
                type="button"
                onClick={() => setActiveSection('KHATA')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-bold transition-all cursor-pointer ${
                  activeSection === 'KHATA'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 text-amber-600" />
                <span>Khata Ledger ({ledger.entries.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('INVOICES')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-bold transition-all cursor-pointer ${
                  activeSection === 'INVOICES'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5 text-slate-500" />
                <span>Invoices & Quotes ({customerInvoices.length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {hasDue && onOpenLumpSumPayment && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLumpSumPayment(customer);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Layers className="h-3 w-3" />
                  <span>Lump-Sum Pay</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyKhata}
                className="flex items-center gap-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                title="Copy full Khata summary text to clipboard"
              >
                {copiedKhata ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copiedKhata ? 'Copied!' : 'Copy Khata'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportKhataCsv}
                className="flex items-center gap-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                title="Download Khata ledger as CSV spreadsheet"
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
              {onOpenClientGroupForCustomer && (
                <button
                  type="button"
                  onClick={() => onOpenClientGroupForCustomer(customer)}
                  className="flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-amber-300 cursor-pointer"
                  title="Share full pending statement in this client's dedicated WhatsApp group (Client + Accountant + Partner)"
                >
                  <Users className="h-3 w-3" />
                  <span>Client Group</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleShareLedgerWhatsApp}
                className="flex items-center gap-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
              >
                <MessageCircle className="h-3 w-3" />
                <span>Share Khata</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenInvoiceEditor();
                }}
                className="flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-900 hover:bg-amber-500 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>New Doc</span>
              </button>
            </div>
          </div>

          {activeSection === 'KHATA' && (
            <div className="space-y-2.5">
              {/* Date Range Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-slate-400 mr-0.5" />
                  {(['ALL', 'MONTH', 'QUARTER', 'CUSTOM'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDatePreset(preset)}
                      className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                        datePreset === preset
                          ? 'bg-slate-900 text-amber-300'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset === 'ALL' ? 'All Time' : preset === 'MONTH' ? 'This Month' : preset === 'QUARTER' ? 'Last 3 Mo' : 'Custom'}
                    </button>
                  ))}
                  {datePreset === 'CUSTOM' && (
                    <div className="flex items-center gap-1 ml-1">
                      <input
                        type="date"
                        value={customStart}
                        onChange={(e) => setCustomStart(e.target.value)}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                      <span>to</span>
                      <input
                        type="date"
                        value={customEnd}
                        onChange={(e) => setCustomEnd(e.target.value)}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono text-[10px]">
                  <span className="text-slate-600">Debit: <strong className="text-slate-900">{formatCurrency(ledger.periodDebit, settings.currency, settings.currencyPosition)}</strong></span>
                  <span className="text-emerald-700">Paid: <strong>{formatCurrency(ledger.periodPaid, settings.currency, settings.currencyPosition)}</strong></span>
                  {ledger.periodDiscount > 0.01 && (
                    <span className="text-amber-700">Disc: <strong>{formatCurrency(ledger.periodDiscount, settings.currency, settings.currencyPosition)}</strong></span>
                  )}
                </div>
              </div>

              {/* Entry-Type Filter Chips & Search Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { key: 'ALL', label: `All (${ledger.entries.length})` },
                      { key: 'INVOICE', label: `Bills (+)` },
                      { key: 'PAYMENT', label: `Payments (−)` },
                      { key: 'DISCOUNT', label: `Discounts` },
                      ...(periodAdjCount > 0 ? [{ key: 'ADJUSTMENT', label: `⚠ Adj (${periodAdjCount})` }] : []),
                    ] as { key: 'ALL' | 'INVOICE' | 'PAYMENT' | 'DISCOUNT' | 'ADJUSTMENT'; label: string }[]
                  ).map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setKhataKindFilter(chip.key)}
                      className={`px-2 py-0.5 rounded font-bold border transition-colors cursor-pointer ${
                        khataKindFilter === chip.key
                          ? chip.key === 'PAYMENT'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : chip.key === 'DISCOUNT'
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : chip.key === 'ADJUSTMENT'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowKhataItems((v) => !v)}
                    className={`ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold border transition-colors cursor-pointer ${
                      showKhataItems
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                    title="Show or hide invoice line items in ledger"
                  >
                    <Package className="h-3 w-3" />
                    <span>{showKhataItems ? 'Items: On' : 'Items: Off'}</span>
                  </button>
                </div>
                <div className="relative min-w-[170px] flex-1 sm:flex-none">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
                  <input
                    type="text"
                    value={khataSearch}
                    onChange={(e) => setKhataSearch(e.target.value)}
                    placeholder="Search item, ref, method..."
                    className="w-full rounded border border-slate-200 bg-white pl-6 pr-2 py-0.5 text-[10px] text-slate-800 placeholder-slate-400 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Chronological Debit / Credit / Running Balance Table */}
              {ledger.entries.length === 0 && ledger.openingBalance === 0 ? (
                <p className="text-[11px] text-slate-400 py-6 text-center">
                  No commercial transactions found for the selected period.
                </p>
              ) : filteredLedgerEntries.length === 0 ? (
                <p className="text-[11px] text-slate-400 py-6 text-center">
                  No entries match the current filter or search.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 max-h-80 overflow-y-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                      <tr>
                        <th className="py-2 px-2">Date</th>
                        <th className="py-2 px-2">Ref #</th>
                        <th className="py-2 px-2">Details</th>
                        <th className="py-2 px-2 text-right">Debit (Bill)</th>
                        <th className="py-2 px-2 text-right">Credit (Paid/Disc)</th>
                        <th className="py-2 px-2 text-right">Balance</th>
                        <th className="py-2 px-2 text-right">Edit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(filterStart || filterEnd) && (
                        <tr className="bg-slate-50/70 font-semibold text-slate-700">
                          <td className="py-1.5 px-2" colSpan={5}>Opening Balance (Before {filterStart || 'Period'})</td>
                          <td className="py-1.5 px-2 text-right font-mono font-bold">
                            {formatCurrency(ledger.openingBalance, settings.currency, settings.currencyPosition)}
                          </td>
                          <td />
                        </tr>
                      )}
                      {filteredLedgerEntries.map((entry) => {
                        const rowKey = entry.paymentId ? `${entry.invoiceId}::${entry.paymentId}` : '';
                        const isEditing = entry.editable && rowKey === editingPaymentKey;
                        const isConfirmDelete = entry.editable && rowKey === confirmDeleteKey;

                        if (isEditing && entry.paymentId && onEditPayment) {
                          return (
                            <tr key={entry.id} className="bg-amber-50/70">
                              <td className="py-2 px-2" colSpan={7}>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="date"
                                    value={editPayForm.date}
                                    onChange={(e) => setEditPayForm((f) => ({ ...f, date: e.target.value }))}
                                    className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px]"
                                  />
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={editPayForm.amount}
                                    onChange={(e) => setEditPayForm((f) => ({ ...f, amount: parseFloat(e.target.value) || 0 }))}
                                    className="w-24 rounded border border-emerald-400 bg-white px-1.5 py-1 text-[10px] font-mono font-bold"
                                    placeholder="Paid"
                                  />
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={editPayForm.discount}
                                    onChange={(e) => setEditPayForm((f) => ({ ...f, discount: parseFloat(e.target.value) || 0 }))}
                                    className="w-20 rounded border border-amber-400 bg-white px-1.5 py-1 text-[10px] font-mono"
                                    placeholder="Disc"
                                  />
                                  <select
                                    value={editPayForm.method}
                                    onChange={(e) => setEditPayForm((f) => ({ ...f, method: e.target.value as PaymentMethod }))}
                                    className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px]"
                                  >
                                    <option value="BANK_TRANSFER">Bank</option>
                                    <option value="CASH">Cash</option>
                                    <option value="CHEQUE">Cheque</option>
                                    <option value="CREDIT_CARD">Card</option>
                                    <option value="ONLINE">Online</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={editPayForm.referenceNo}
                                    onChange={(e) => setEditPayForm((f) => ({ ...f, referenceNo: e.target.value }))}
                                    className="w-24 rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px]"
                                    placeholder="Ref #"
                                  />
                                  <input
                                    type="text"
                                    value={editPayForm.notes}
                                    onChange={(e) => setEditPayForm((f) => ({ ...f, notes: e.target.value }))}
                                    className="flex-1 min-w-[100px] rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px]"
                                    placeholder="Notes / discount reason"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onEditPayment(entry.invoiceId, entry.paymentId!, editPayForm);
                                      setEditingPaymentKey(null);
                                    }}
                                    className="rounded bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingPaymentKey(null)}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr
                            key={entry.id}
                            className={
                              entry.kind === 'ADJUSTMENT'
                                ? 'bg-rose-50/70'
                                : entry.kind === 'DISCOUNT'
                                ? 'bg-amber-50/40'
                                : entry.kind === 'PAYMENT' || entry.kind === 'LEGACY_PAYMENT'
                                ? 'bg-emerald-50/25'
                                : 'hover:bg-slate-50/80'
                            }
                          >
                            <td className="py-1.5 px-2 whitespace-nowrap text-slate-600 align-top">{formatDate(entry.date)}</td>
                            <td className="py-1.5 px-2 font-mono font-bold text-slate-900 whitespace-nowrap align-top">{entry.invoiceNumber}</td>
                            <td className="py-1.5 px-2 text-slate-700 align-top min-w-[210px]">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`rounded px-1 py-0.2 text-[9px] font-bold uppercase ${
                                    entry.kind === 'INVOICE'
                                      ? 'bg-slate-200 text-slate-800'
                                      : entry.kind === 'PAYMENT' || entry.kind === 'LEGACY_PAYMENT'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : entry.kind === 'DISCOUNT'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {entry.kind === 'LEGACY_PAYMENT' ? 'PAID' : entry.kind === 'ADJUSTMENT' ? '⚠ ADJ' : entry.kind}
                                </span>
                                {entry.kind === 'INVOICE' && showKhataItems && entry.items && entry.items.length > 0 ? (
                                  <span className="text-[10px] font-semibold text-slate-700">
                                    {entry.items.length} item{entry.items.length === 1 ? '' : 's'} sold
                                  </span>
                                ) : (
                                  <span className={entry.kind === 'INVOICE' ? 'text-[10px] text-slate-700' : 'truncate max-w-[220px]'} title={entry.description}>
                                    {entry.description}
                                  </span>
                                )}
                                {entry.method && (
                                  <span className="text-[9px] text-slate-500">({entry.method.replace(/_/g, ' ')})</span>
                                )}
                                {entry.referenceNo && (
                                  <span className="text-[9px] font-mono text-slate-500">#{entry.referenceNo}</span>
                                )}
                                {entry.kind === 'INVOICE' && (() => {
                                  const srcInv = invoices.find((x) => x.id === entry.invoiceId);
                                  if (!srcInv) return null;
                                  return srcInv.balanceDue > 0.01 ? (
                                    <span className="rounded bg-rose-50 border border-rose-200 px-1 py-0 text-[9px] font-bold text-rose-700">
                                      Due {formatCurrency(srcInv.balanceDue, settings.currency, settings.currencyPosition)}
                                    </span>
                                  ) : (
                                    <span className="rounded bg-emerald-50 border border-emerald-200 px-1 py-0 text-[9px] font-bold text-emerald-700">
                                      Paid
                                    </span>
                                  );
                                })()}
                              </div>
                              {entry.kind === 'INVOICE' && showKhataItems && entry.items && entry.items.length > 0 && (
                                <ul className="mt-1 space-y-0.5 pl-2 border-l-2 border-amber-300 text-[10px] text-slate-600">
                                  {entry.items.map((it, itIdx) => (
                                    <li key={itIdx} className="flex flex-wrap items-baseline justify-between gap-x-2">
                                      <span>
                                        <strong className="text-slate-900">{it.quantity}{it.unit ? ` ${it.unit}` : ''}</strong> × {it.description}{' '}
                                        <span className="text-slate-400">@ {formatCurrency(it.unitPrice, settings.currency, settings.currencyPosition)}</span>
                                        {it.discountPercent ? <span className="text-amber-700"> (-{it.discountPercent}%)</span> : null}
                                      </span>
                                      <span className="font-mono font-semibold text-slate-700 whitespace-nowrap">
                                        {formatCurrency(it.total, settings.currency, settings.currencyPosition)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {entry.debit > 0 ? formatCurrency(entry.debit, settings.currency, settings.currencyPosition) : '—'}
                            </td>
                            <td className={`py-1.5 px-2 text-right font-mono font-semibold whitespace-nowrap ${entry.kind === 'DISCOUNT' ? 'text-amber-700' : entry.kind === 'ADJUSTMENT' ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {entry.credit > 0 ? formatCurrency(entry.credit, settings.currency, settings.currencyPosition) : '—'}
                            </td>
                            <td className={`py-1.5 px-2 text-right font-mono font-bold whitespace-nowrap ${entry.runningBalance > 0.01 ? 'text-rose-600' : entry.runningBalance < -0.01 ? 'text-blue-700' : 'text-emerald-700'}`}>
                              {entry.runningBalance < -0.01
                                ? `Credit +${formatCurrency(Math.abs(entry.runningBalance), settings.currency, settings.currencyPosition)}`
                                : entry.runningBalance <= 0.01
                                ? 'Settled'
                                : `Due ${formatCurrency(entry.runningBalance, settings.currency, settings.currencyPosition)}`}
                            </td>
                            <td className="py-1.5 px-2 text-right whitespace-nowrap">
                              {entry.editable && entry.paymentId && (onEditPayment || onDeletePayment) && (
                                <div className="inline-flex items-center gap-0.5">
                                  {isConfirmDelete ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onDeletePayment?.(entry.invoiceId, entry.paymentId!);
                                          setConfirmDeleteKey(null);
                                        }}
                                        className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(null)}
                                        className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[9px] text-slate-600 cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      {onEditPayment && (
                                        <button
                                          type="button"
                                          onClick={() => startEditPayment(entry.invoiceId, entry.paymentId!)}
                                          className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
                                          title="Edit payment receipt"
                                        >
                                          <Edit3 className="h-3 w-3" />
                                        </button>
                                      )}
                                      {onDeletePayment && (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteKey(rowKey)}
                                          className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                                          title="Reverse / delete this payment"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold">
                      <tr>
                        <td className="py-2 px-2 text-[10px] text-slate-700" colSpan={5}>
                          <span className="uppercase">Closing Ledger Balance</span>
                          <span className="ml-2 font-normal text-slate-500">
                            • Received {formatCurrency(ledger.periodPaid, settings.currency, settings.currencyPosition)} across {periodPaymentCount} payment{periodPaymentCount === 1 ? '' : 's'} toward {periodInvoiceCount} bill{periodInvoiceCount === 1 ? '' : 's'}
                          </span>
                        </td>
                        <td className={`py-2 px-2 text-right font-mono text-xs whitespace-nowrap ${ledger.closingBalance > 0.01 ? 'text-rose-600' : ledger.closingBalance < -0.01 ? 'text-blue-700' : 'text-emerald-700'}`}>
                          {ledger.closingBalance < -0.01
                            ? `Credit +${formatCurrency(Math.abs(ledger.closingBalance), settings.currency, settings.currencyPosition)}`
                            : ledger.closingBalance <= 0.01
                            ? 'Settled'
                            : `Due ${formatCurrency(ledger.closingBalance, settings.currency, settings.currencyPosition)}`}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeSection === 'INVOICES' && (customerInvoices.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-4 text-center">
              No invoices or quotations logged yet for this client.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-2">Doc #</th>
                    <th className="py-2.5 px-2">Type / Date</th>
                    <th className="py-2.5 px-2 text-right">Total</th>
                    <th className="py-2.5 px-2 text-right">Paid</th>
                    <th className="py-2.5 px-2 text-right">Due</th>
                    <th className="py-2.5 px-2 text-center">Status</th>
                    <th className="py-2.5 px-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customerInvoices.map((inv) => {
                    const ageDays = getInvoiceAgingDays(inv);
                    const isExpanded = !collapsedInvoiceIds[inv.id];
                    const invPayments = Array.isArray(inv.payments) ? inv.payments : [];
                    const recordedPaySum = Math.round(invPayments.reduce((s, p) => s + (Number(p?.amount) || 0), 0) * 100) / 100;
                    const legacyPaidDiff = inv.type !== 'QUOTATION' ? Math.round(((Number(inv.paidAmount) || 0) - recordedPaySum) * 100) / 100 : 0;
                    return (
                    <React.Fragment key={inv.id}>
                    <tr className="hover:bg-slate-50/80">
                      <td className="py-2 px-2 font-bold text-slate-900 font-mono">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedInvoiceIds((prev) => ({
                              ...prev,
                              [inv.id]: !prev[inv.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 hover:text-amber-700 cursor-pointer"
                          title={isExpanded ? 'Hide items & payments' : 'Show items & payments'}
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          <span>{inv.invoiceNumber}</span>
                        </button>
                      </td>
                      <td className="py-2 px-2">
                        <span className="text-[10px] text-slate-500">{inv.type} • {formatDate(inv.date)}</span>
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-slate-900">
                        {formatCurrency(inv.grandTotal, settings.currency, settings.currencyPosition)}
                      </td>
                      <td className="py-2 px-2 text-right font-medium text-emerald-700">
                        {formatCurrency(inv.paidAmount, settings.currency, settings.currencyPosition)}
                      </td>
                      <td className="py-2 px-2 text-right font-medium text-rose-600">
                        <div>{formatCurrency(inv.balanceDue, settings.currency, settings.currencyPosition)}</div>
                        {ageDays >= 30 && (
                          <span className={`inline-block text-[9px] font-bold px-1 rounded ${ageDays >= 60 ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                            {ageDays}d overdue
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <Badge status={inv.status} size="sm" />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {inv.balanceDue > 0 && onOpenRecordPayment && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenRecordPayment(inv);
                              }}
                              className="rounded bg-emerald-50 border border-emerald-300 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 flex items-center gap-0.5 cursor-pointer"
                              title="Receive Payment & Grant Discount"
                            >
                              <DollarSign className="h-3 w-3 text-emerald-600" />
                              <span>Receive</span>
                            </button>
                          )}
                          {onSendInvoice && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSendInvoice(inv);
                              }}
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                              title="Send to Customer"
                            >
                              <Send className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onViewInvoice(inv);
                            }}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title="View / Print Document"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={7} className="px-4 py-2 text-[10px] space-y-1.5">
                          {/* Items list */}
                          {inv.items && inv.items.length > 0 ? (
                            <div>
                              <div className="font-bold uppercase text-[9px] text-slate-500 mb-0.5">
                                Items ({inv.items.length})
                              </div>
                              <ul className="space-y-0.5 pl-2 border-l-2 border-amber-300 text-slate-700">
                                {inv.items.map((it, idx) => (
                                  <li key={it.id || idx} className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span>
                                      <strong className="text-slate-900">{it.quantity} {it.unit || 'pcs'}</strong> × {it.description}{' '}
                                      <span className="text-slate-400">@ {formatCurrency(it.unitPrice, settings.currency, settings.currencyPosition)}</span>
                                      {it.discountPercent > 0 && (
                                        <span className="text-amber-700"> (-{it.discountPercent}%)</span>
                                      )}
                                    </span>
                                    <span className="font-mono font-semibold text-slate-900">
                                      {formatCurrency(it.total, settings.currency, settings.currencyPosition)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : (
                            <p className="text-slate-400 italic">No line items recorded.</p>
                          )}

                          {/* Linked Payments */}
                          {inv.type !== 'QUOTATION' && (
                            <div className="pt-1 border-t border-slate-200/70">
                              <div className="font-bold uppercase text-[9px] text-emerald-700 mb-0.5">
                                Payments Applied
                              </div>
                              {invPayments.length === 0 && legacyPaidDiff <= 0.01 ? (
                                <span className="text-slate-400 italic">No payments recorded yet.</span>
                              ) : (
                                <ul className="space-y-0.5 pl-2 border-l-2 border-emerald-400 text-slate-700">
                                  {invPayments.map((p, pIdx) => (
                                    <li key={p.id || pIdx} className="flex flex-wrap items-center justify-between gap-2">
                                      <span>
                                        {formatDate(p.date)} • <strong className="text-slate-900">{p.method.replace(/_/g, ' ')}</strong>
                                        {p.referenceNo ? ` #${p.referenceNo}` : ''}
                                        {p.notes ? ` — ${p.notes}` : ''}
                                      </span>
                                      <span className="font-mono font-bold text-emerald-700">
                                        +{formatCurrency(p.amount, settings.currency, settings.currencyPosition)}
                                        {(Number(p.discount) || 0) > 0 && (
                                          <span className="ml-1 text-amber-700">
                                            (Disc {formatCurrency(Number(p.discount) || 0, settings.currency, settings.currencyPosition)})
                                          </span>
                                        )}
                                      </span>
                                    </li>
                                  ))}
                                  {legacyPaidDiff > 0.01 && (
                                    <li className="flex items-center justify-between">
                                      <span>Prior payment recorded (no receipt breakdown)</span>
                                      <span className="font-mono font-bold text-emerald-700">
                                        +{formatCurrency(legacyPaidDiff, settings.currency, settings.currencyPosition)}
                                      </span>
                                    </li>
                                  )}
                                </ul>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        {/* Modal Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            {hasDue && (onOpenLumpSumPayment || onOpenRecordPayment) && (
              <button
                type="button"
                onClick={() => {
                  if (onOpenLumpSumPayment && pendingInvoices.length > 0) {
                    onOpenLumpSumPayment(customer);
                    return;
                  }
                  if (!onOpenRecordPayment) return;
                  onClose();
                  const targetInv = primaryPendingInvoice || {
                    id: `inv-ledger-${customer.id}`,
                    invoiceNumber: `BAL-${customer.id.slice(-6).toUpperCase()}`,
                    type: 'INVOICE' as const,
                    customerId: customer.id,
                    customerName: customer.name,
                    customerPhone: customer.phone,
                    customerEmail: customer.email,
                    customerAddress: customer.address,
                    customerCity: customer.city,
                    date: new Date().toISOString().split('T')[0],
                    dueDate: new Date().toISOString().split('T')[0],
                    items: [
                      {
                        id: `item-bal-${Date.now()}`,
                        description: 'Account Outstanding Dues / Milestone',
                        quantity: 1,
                        unitPrice: balanceDue,
                        total: balanceDue,
                        category: 'SERVICES_LABOR' as any,
                      }
                    ],
                    subtotal: balanceDue,
                    taxRate: 0,
                    taxTotal: 0,
                    discountTotal: 0,
                    grandTotal: balanceDue,
                    paidAmount: 0,
                    balanceDue: balanceDue,
                    status: 'UNPAID' as const,
                    payments: [],
                    createdAt: customer.createdAt || new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  };
                  onOpenRecordPayment(targetInv as Invoice);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs transition-colors cursor-pointer"
                title="Receive payment against full customer ledger balance (auto-deducts oldest invoices first)"
              >
                <DollarSign className="h-3.5 w-3.5" />
                <span>Receive Payment & Discount</span>
              </button>
            )}

            {onPrintCustomerStatement && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPrintCustomerStatement(customer);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-900 hover:bg-amber-500 shadow-xs transition-colors cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Customer Ledger / Statement</span>
              </button>
            )}

            {hasDue && (
              <button
                type="button"
                onClick={() => setShowReminderOptions(!showReminderOptions)}
                className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-900 shadow-xs transition-colors cursor-pointer"
              >
                <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                <span>WhatsApp Payment Notices</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
};
