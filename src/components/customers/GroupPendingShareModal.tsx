import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Star,
  Copy,
  Check,
  Search,
  MessageCircle,
  RotateCcw,
  CheckSquare,
  Square,
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../../types/solar';
import { Modal } from '../common/Modal';
import { formatCurrency } from '../../utils/formatters';
import { getCustomerMaxAgingDays } from '../../utils/reconciliation';
import { openWhatsApp } from '../../utils/sendDirect';

interface GroupPendingShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: Customer[];
  invoices: Invoice[];
  settings: ShopSettings;
  onToggleRegular?: (customerId: string) => void;
}

type GroupFilterMode = 'REGULAR' | 'ALL_PENDING' | 'AGE_30';
type GroupTemplateStyle = 'COMPACT' | 'DETAILED' | 'URDU_ENG';
type GroupSortMode = 'HIGHEST_DUE' | 'NAME_ASC' | 'OLDEST_DUE';

export const GroupPendingShareModal: React.FC<GroupPendingShareModalProps> = ({
  isOpen,
  onClose,
  customers,
  invoices,
  settings,
  onToggleRegular,
}) => {
  // Compute authoritative pending balance and aging from commercial invoices
  const pendingEntries = useMemo(() => {
    const commercial = (invoices || []).filter((i) => i.type !== 'QUOTATION');
    const custIds = new Set(customers.map((c) => c.id));
    const balMap = new Map<string, number>();

    commercial.forEach((inv) => {
      if (inv.customerId && custIds.has(inv.customerId)) {
        balMap.set(inv.customerId, (balMap.get(inv.customerId) || 0) + (Number(inv.balanceDue) || 0));
      }
    });

    return customers
      .map((customer) => {
        const hasLinked = commercial.some((i) => i.customerId === customer.id);
        const balanceDue = Math.round((hasLinked ? balMap.get(customer.id) || 0 : customer.balanceDue || 0) * 100) / 100;
        const maxAging = getCustomerMaxAgingDays(customer.id, invoices);
        return { customer, balanceDue, maxAging };
      })
      .filter((item) => item.balanceDue > 0.01);
  }, [customers, invoices]);

  const regularPendingCount = useMemo(
    () => pendingEntries.filter((x) => Boolean(x.customer.isRegular)).length,
    [pendingEntries]
  );

  const overdue30Count = useMemo(
    () => pendingEntries.filter((x) => x.maxAging >= 30).length,
    [pendingEntries]
  );

  const [filterMode, setFilterMode] = useState<GroupFilterMode>('ALL_PENDING');
  const [sortMode, setSortMode] = useState<GroupSortMode>('HIGHEST_DUE');
  const [templateStyle, setTemplateStyle] = useState<GroupTemplateStyle>('COMPACT');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [includeTotal, setIncludeTotal] = useState(true);
  const [includeDate, setIncludeDate] = useState(true);
  const [includeAging, setIncludeAging] = useState(false);
  const [includeBank, setIncludeBank] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customFooter, setCustomFooter] = useState('');
  const [editedMessage, setEditedMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Initialize filter & selection cleanly each time modal opens
  useEffect(() => {
    if (!isOpen) return;
    const defaultMode: GroupFilterMode = regularPendingCount > 0 ? 'REGULAR' : 'ALL_PENDING';
    setFilterMode(defaultMode);
    setSelectedIds(
      pendingEntries
        .filter((x) => (defaultMode === 'REGULAR' ? Boolean(x.customer.isRegular) : true))
        .map((x) => x.customer.id)
    );
    setSearch('');
    setEditedMessage(null);
    setCopied(false);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSwitchFilter = (mode: GroupFilterMode) => {
    setFilterMode(mode);
    setEditedMessage(null);
    const matching = pendingEntries.filter((x) => {
      if (mode === 'REGULAR') return Boolean(x.customer.isRegular);
      if (mode === 'AGE_30') return x.maxAging >= 30;
      return true;
    });
    setSelectedIds(matching.map((x) => x.customer.id));
  };

  const visibleEntries = useMemo(() => {
    const filtered = pendingEntries.filter(({ customer, maxAging }) => {
      if (filterMode === 'REGULAR' && !customer.isRegular) return false;
      if (filterMode === 'AGE_30' && maxAging < 30) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${customer.name} ${customer.city || ''} ${customer.phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === 'NAME_ASC') return a.customer.name.localeCompare(b.customer.name);
      if (sortMode === 'OLDEST_DUE') return b.maxAging - a.maxAging || b.balanceDue - a.balanceDue;
      return b.balanceDue - a.balanceDue;
    });
  }, [pendingEntries, filterMode, search, sortMode]);

  const selectedEntries = useMemo(() => {
    const set = new Set(selectedIds);
    const list = pendingEntries.filter((x) => set.has(x.customer.id));
    return [...list].sort((a, b) => {
      if (sortMode === 'NAME_ASC') return a.customer.name.localeCompare(b.customer.name);
      if (sortMode === 'OLDEST_DUE') return b.maxAging - a.maxAging || b.balanceDue - a.balanceDue;
      return b.balanceDue - a.balanceDue;
    });
  }, [pendingEntries, selectedIds, sortMode]);

  const selectedTotal = useMemo(
    () => Math.round(selectedEntries.reduce((s, x) => s + x.balanceDue, 0) * 100) / 100,
    [selectedEntries]
  );

  const toggleSelect = (id: string) => {
    setEditedMessage(null);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectVisible = () => {
    setEditedMessage(null);
    const visibleIds = visibleEntries.map((x) => x.customer.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const bankBlock = useMemo(() => {
    if (typeof settings.bankDetails === 'string' && settings.bankDetails.trim()) {
      return settings.bankDetails.trim();
    }
    return [
      settings.bankName ? `Bank: ${settings.bankName}` : '',
      settings.bankAccountTitle ? `Title: ${settings.bankAccountTitle}` : '',
      settings.bankAccountNumber ? `A/C: ${settings.bankAccountNumber}` : '',
      settings.ibanOrSwift ? `IBAN: ${settings.ibanOrSwift}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [settings]);

  const generatedMessage = useMemo(() => {
    const shop = settings.shopName || 'SolarCraft ERP';
    const todayLabel = new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    if (selectedEntries.length === 0) {
      return `No customers selected yet. Check one or more customers on the left to build your group pending balance list.`;
    }

    const lines = selectedEntries.map((item, idx) => {
      const amt = formatCurrency(item.balanceDue, settings.currency, settings.currencyPosition);
      const agingText = includeAging && item.maxAging >= 30 ? ` (${item.maxAging}d)` : '';
      if (templateStyle === 'DETAILED') {
        const meta = [
          item.customer.city ? item.customer.city : '',
          item.customer.installedCapacityKw ? `${item.customer.installedCapacityKw} kW` : '',
        ]
          .filter(Boolean)
          .join(' • ');
        return `${idx + 1}. *${item.customer.name}*${meta ? ` (${meta})` : ''}\n   Pending: *${amt}*${agingText}`;
      }
      return `${idx + 1}. ${item.customer.name} — *${amt}*${agingText}`;
    });

    const parts: string[] = [];

    if (templateStyle === 'URDU_ENG') {
      const header = customTitle.trim() || `السلام علیکم! *${shop}* — Pending Balance List`;
      parts.push(header);
      if (includeDate) parts.push(`📅 Date: ${todayLabel}`);
      parts.push(`━━━━━━━━━━━━━━━━━━`);
      parts.push(`جن حضرات کا بقایا واجب الادا ہے، براہِ کرم ادائیگی کلیئر فرما دیں:\n`);
      parts.push(lines.join('\n'));
      if (includeTotal) {
        parts.push(`\n━━━━━━━━━━━━━━━━━━`);
        parts.push(`*Total Pending (${selectedEntries.length}): ${formatCurrency(selectedTotal, settings.currency, settings.currencyPosition)}*`);
      }
      if (includeBank && bankBlock) {
        parts.push(`\n🏦 *Bank Details:*\n${bankBlock}`);
      }
      parts.push(customFooter.trim() || `\nادائیگی کے بعد رسید گروپ میں یا پرسنل میں شیئر کر دیں۔ شکریہ! ☀️`);
      return parts.join('\n');
    }

    const header =
      customTitle.trim() ||
      `*${shop} — ${filterMode === 'REGULAR' ? 'Regular Customers ' : ''}Pending Balance List*`;
    parts.push(header);
    if (includeDate) parts.push(`📅 Date: ${todayLabel}`);
    parts.push(`━━━━━━━━━━━━━━━━━━`);
    parts.push(lines.join('\n'));
    if (includeTotal) {
      parts.push(`━━━━━━━━━━━━━━━━━━`);
      parts.push(
        `*Total Pending (${selectedEntries.length} ${selectedEntries.length === 1 ? 'Client' : 'Clients'}): ${formatCurrency(selectedTotal, settings.currency, settings.currencyPosition)}*`
      );
    }
    if (includeBank && bankBlock) {
      parts.push(`\n🏦 *Bank / Payment Details:*\n${bankBlock}`);
    }
    if (customFooter.trim()) {
      parts.push(`\n${customFooter.trim()}`);
    } else {
      parts.push(`\nKindly clear pending dues and share the receipt. Thank you! ☀️`);
    }
    return parts.join('\n');
  }, [
    selectedEntries,
    selectedTotal,
    settings,
    templateStyle,
    filterMode,
    includeTotal,
    includeDate,
    includeAging,
    includeBank,
    customTitle,
    customFooter,
    bankBlock,
  ]);

  const finalMessage = editedMessage !== null ? editedMessage : generatedMessage;

  const handleCopyGroupMessage = () => {
    if (selectedEntries.length === 0) return;
    navigator.clipboard?.writeText(finalMessage).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleShareToWhatsAppGroup = () => {
    if (selectedEntries.length === 0) return;
    // Empty phone opens WhatsApp contact/group picker so user selects their Group directly
    openWhatsApp('', finalMessage);
  };

  const allVisibleSelected =
    visibleEntries.length > 0 && visibleEntries.every((x) => selectedIds.includes(x.customer.id));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Share Pending Balance List in WhatsApp Group"
      subtitle="Build one clean message for your regular customers or dealers group — no personal DMs needed"
      maxWidth="4xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Filter + Pick Customers */}
          <div className="lg:col-span-7 flex flex-col gap-2.5">
            {/* Filter Chips */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSwitchFilter('REGULAR')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer transition-colors ${
                    filterMode === 'REGULAR'
                      ? 'bg-amber-500 text-slate-950 border-amber-600'
                      : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
                  }`}
                >
                  <Star className={`h-3 w-3 ${filterMode === 'REGULAR' ? 'fill-slate-950' : 'fill-amber-400 text-amber-500'}`} />
                  <span>Regular ({regularPendingCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchFilter('ALL_PENDING')}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer transition-colors ${
                    filterMode === 'ALL_PENDING'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  All Pending ({pendingEntries.length})
                </button>
                {overdue30Count > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSwitchFilter('AGE_30')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer transition-colors ${
                      filterMode === 'AGE_30'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                    }`}
                  >
                    30+ Days ({overdue30Count})
                  </button>
                )}
              </div>

              <select
                value={sortMode}
                onChange={(e) => {
                  setSortMode(e.target.value as GroupSortMode);
                  setEditedMessage(null);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
              >
                <option value="HIGHEST_DUE">Sort: Highest Due</option>
                <option value="NAME_ASC">Sort: Name A–Z</option>
                <option value="OLDEST_DUE">Sort: Oldest Due</option>
              </select>
            </div>

            {/* Search + Select All Row */}
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              <button
                type="button"
                onClick={toggleSelectVisible}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 hover:text-amber-700 cursor-pointer"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Square className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>{allVisibleSelected ? 'Uncheck All' : 'Check All'}</span>
              </button>
              <span className="text-slate-300">|</span>
              <span className="text-[10px] font-semibold text-slate-500">
                {selectedEntries.length} selected
              </span>
              <div className="relative flex-1 min-w-[140px]">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search client..."
                  className="w-full rounded border border-slate-200 bg-white pl-6 pr-2 py-0.5 text-[11px] focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Customer List */}
            <div className="max-h-[340px] overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
              {visibleEntries.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <Users className="h-6 w-6 text-slate-300 mx-auto" />
                  <p className="text-xs font-bold text-slate-700">
                    {filterMode === 'REGULAR'
                      ? 'No regular customers with pending dues yet'
                      : 'No matching pending customers'}
                  </p>
                  {filterMode === 'REGULAR' && (
                    <p className="text-[11px] text-slate-500">
                      Click <strong>All Pending</strong> and tap the ★ star beside your regular customers to save them here.
                    </p>
                  )}
                  {filterMode === 'REGULAR' && (
                    <button
                      type="button"
                      onClick={() => handleSwitchFilter('ALL_PENDING')}
                      className="rounded-lg bg-amber-400 hover:bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-900 cursor-pointer"
                    >
                      Show All Pending ({pendingEntries.length})
                    </button>
                  )}
                </div>
              ) : (
                visibleEntries.map(({ customer, balanceDue, maxAging }) => {
                  const isChecked = selectedIds.includes(customer.id);
                  return (
                    <div
                      key={customer.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                        isChecked ? 'bg-emerald-50/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelect(customer.id)}
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600 cursor-pointer shrink-0"
                        />
                        {onToggleRegular && (
                          <button
                            type="button"
                            onClick={() => onToggleRegular(customer.id)}
                            className="p-0.5 rounded hover:bg-amber-100 cursor-pointer shrink-0"
                            title={customer.isRegular ? 'Remove from Regular Customers' : 'Mark as Regular Customer'}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${
                                customer.isRegular
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'text-slate-300 hover:text-amber-500'
                              }`}
                            />
                          </button>
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">{customer.name}</p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {customer.city || customer.phone || 'Customer'}
                            {maxAging >= 30 && (
                              <span className="ml-1.5 rounded bg-rose-100 px-1 py-0.2 text-[9px] font-bold text-rose-700">
                                {maxAging}d overdue
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <span className="font-mono font-black text-rose-600 whitespace-nowrap">
                        {formatCurrency(balanceDue, settings.currency, settings.currencyPosition)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
              <span>Tip: Click ★ next to any name to save them as a Regular Customer.</span>
              <span className="font-mono font-black text-rose-700">
                Total: {formatCurrency(selectedTotal, settings.currency, settings.currencyPosition)}
              </span>
            </div>
          </div>

          {/* Right: Style + Live Preview */}
          <div className="lg:col-span-5 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {/* Template Style */}
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                Group Message Style
              </label>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {(
                  [
                    { key: 'COMPACT', label: 'Compact List' },
                    { key: 'DETAILED', label: 'Detailed' },
                    { key: 'URDU_ENG', label: 'Urdu + Eng' },
                  ] as { key: GroupTemplateStyle; label: string }[]
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setTemplateStyle(t.key);
                      setEditedMessage(null);
                    }}
                    className={`rounded-lg py-1.5 px-2 text-[10px] font-bold border cursor-pointer transition-colors ${
                      templateStyle === t.key
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Toggles */}
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-700">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTotal}
                  onChange={(e) => {
                    setIncludeTotal(e.target.checked);
                    setEditedMessage(null);
                  }}
                  className="rounded border-slate-300 text-emerald-600"
                />
                <span>Show Total</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDate}
                  onChange={(e) => {
                    setIncludeDate(e.target.checked);
                    setEditedMessage(null);
                  }}
                  className="rounded border-slate-300 text-emerald-600"
                />
                <span>Date</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAging}
                  onChange={(e) => {
                    setIncludeAging(e.target.checked);
                    setEditedMessage(null);
                  }}
                  className="rounded border-slate-300 text-emerald-600"
                />
                <span>Overdue Days</span>
              </label>
              {bankBlock && (
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBank}
                    onChange={(e) => {
                      setIncludeBank(e.target.checked);
                      setEditedMessage(null);
                    }}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Bank Details</span>
                </label>
              )}
            </div>

            {/* Custom Header / Footer */}
            <div className="grid grid-cols-1 gap-1.5">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => {
                  setCustomTitle(e.target.value);
                  setEditedMessage(null);
                }}
                placeholder="Optional title (e.g. Installers Group Dues)"
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] focus:border-amber-500 focus:outline-none"
              />
              <input
                type="text"
                value={customFooter}
                onChange={(e) => {
                  setCustomFooter(e.target.value);
                  setEditedMessage(null);
                }}
                placeholder="Optional closing note (e.g. Please clear by Friday)"
                className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] focus:border-amber-500 focus:outline-none"
              />
            </div>

            {/* Editable Live Preview */}
            <div className="flex flex-col flex-1">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Group Message Preview (Editable)
                </span>
                {editedMessage !== null && (
                  <button
                    type="button"
                    onClick={() => setEditedMessage(null)}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
              <textarea
                value={finalMessage}
                onChange={(e) => setEditedMessage(e.target.value)}
                rows={10}
                className="w-full flex-1 rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] font-sans text-slate-800 leading-relaxed focus:border-emerald-500 focus:outline-none resize-none"
              />
            </div>

            {/* Share Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyGroupMessage}
                disabled={selectedEntries.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Copied! Paste in Group</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy for Group</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleShareToWhatsAppGroup}
                disabled={selectedEntries.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Share to WhatsApp Group</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
