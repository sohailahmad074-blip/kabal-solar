import React, { useMemo, useState, useEffect } from 'react';
import {
  Send,
  Copy,
  Check,
  Calendar,
  Package,
  DollarSign,
  AlertCircle,
  MessageCircle,
  Save,
} from 'lucide-react';
import { Invoice, ShopSettings } from '../../types/solar';
import { Modal } from '../common/Modal';
import { formatCurrency } from '../../utils/formatters';
import {
  computeDailySummary,
  buildDailySummaryMessage,
  openWhatsApp,
} from '../../utils/sendDirect';

interface DailySummaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoices: Invoice[];
  settings: ShopSettings;
  onUpdateSettings: (newSettings: ShopSettings) => void;
  initialDate?: string;
}

export const DailySummaryModal: React.FC<DailySummaryModalProps> = ({
  isOpen,
  onClose,
  invoices,
  settings,
  onUpdateSettings,
  initialDate,
}) => {
  const todayStr = new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState<string>(initialDate || todayStr);
  const [whatsappNumber, setWhatsappNumber] = useState<string>(
    settings.ownerWhatsapp || settings.phone || ''
  );
  const [savedNotice, setSavedNotice] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedDate(initialDate || new Date().toISOString().split('T')[0]);
      setWhatsappNumber(settings.ownerWhatsapp || settings.phone || '');
      setSavedNotice('');
      setCopied(false);
    }
  }, [isOpen, initialDate, settings.ownerWhatsapp, settings.phone]);

  const summary = useMemo(
    () => computeDailySummary(invoices, selectedDate),
    [invoices, selectedDate]
  );

  const message = useMemo(
    () => buildDailySummaryMessage(summary, settings),
    [summary, settings]
  );

  const handleSaveNumber = () => {
    const clean = whatsappNumber.trim();
    if (!clean) return;
    onUpdateSettings({
      ...settings,
      ownerWhatsapp: clean,
    });
    setSavedNotice('Personal WhatsApp number saved.');
    setTimeout(() => setSavedNotice(''), 3000);
  };

  const handleSend = () => {
    const target = whatsappNumber.trim();
    if (!target) {
      setSavedNotice('Please enter your personal WhatsApp number first.');
      return;
    }
    if (target !== (settings.ownerWhatsapp || '').trim()) {
      onUpdateSettings({
        ...settings,
        ownerWhatsapp: target,
      });
    }
    openWhatsApp(target, message);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(message).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Daily Business Summary (WhatsApp)"
      subtitle="Send total sold items, payments collected, and pending balance to your personal WhatsApp"
      maxWidth="lg"
    >
      <div className="space-y-4 text-xs">
        {/* Date & Personal WhatsApp Number */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
              <Calendar className="h-3 w-3 text-slate-500" />
              <span>Summary Date</span>
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
              <MessageCircle className="h-3 w-3 text-emerald-600" />
              <span>Personal WhatsApp Number</span>
            </label>
            <div className="mt-1 flex gap-1.5">
              <input
                type="tel"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="e.g. 03001234567"
                className="flex-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveNumber}
                className="shrink-0 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-800 flex items-center gap-1 cursor-pointer"
                title="Save as default personal WhatsApp number"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>

        {savedNotice && (
          <p className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
            {savedNotice}
          </p>
        )}

        {/* KPI Snapshot Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[10px] font-bold uppercase">Total Sold Items</span>
              <Package className="h-3.5 w-3.5 text-amber-600" />
            </div>
            <p className="mt-1 text-lg font-black text-slate-900 font-mono">
              {summary.totalSoldQty}
            </p>
            <p className="text-[10px] text-slate-500">
              {summary.invoiceCount} invoice{summary.invoiceCount === 1 ? '' : 's'} • {summary.soldItems.length} item type{summary.soldItems.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
            <div className="flex items-center justify-between text-emerald-800">
              <span className="text-[10px] font-bold uppercase">Payment Collected</span>
              <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="mt-1 text-lg font-black text-emerald-700 font-mono">
              {formatCurrency(summary.totalCollectedToday, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-emerald-700/80">
              Billed today: {formatCurrency(summary.totalBilledToday, settings.currency, settings.currencyPosition)}
            </p>
          </div>

          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
            <div className="flex items-center justify-between text-rose-700">
              <span className="text-[10px] font-bold uppercase">Total Pending Balance</span>
              <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
            </div>
            <p className="mt-1 text-lg font-black text-rose-600 font-mono">
              {formatCurrency(summary.totalPendingBalanceAll, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-rose-700/80">
              Today&apos;s unpaid: {formatCurrency(summary.todayPendingBalance, settings.currency, settings.currencyPosition)}
            </p>
          </div>
        </div>

        {/* Message Preview */}
        <div className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            WhatsApp Message Preview
          </span>
          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-[11px] leading-relaxed text-slate-800">
            {message}
          </pre>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Summary'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSend}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs transition-colors cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send to My WhatsApp</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
