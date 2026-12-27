import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Star,
  Copy,
  Check,
  Search,
  MessageCircle,
  ExternalLink,
  ArrowLeft,
  Save,
  RotateCcw,
  Link2,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../../types/solar';
import { Modal } from '../common/Modal';
import { formatCurrency } from '../../utils/formatters';
import { buildClientGroupPendingMessage, openExternalLink, openWhatsApp } from '../../utils/sendDirect';

interface ClientGroupShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: Customer[];
  invoices: Invoice[];
  settings: ShopSettings;
  initialCustomer?: Customer | null;
  onSaveCustomerGroup: (customerId: string, groupName: string, groupLink: string) => void;
  onSaveTeamContacts: (updates: {
    accountantName?: string;
    accountantPhone?: string;
    partnerName?: string;
    partnerPhone?: string;
  }) => void;
  onToggleRegular?: (customerId: string) => void;
}

const isSafeGroupUrl = (raw?: string): boolean => {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const ClientGroupShareModal: React.FC<ClientGroupShareModalProps> = ({
  isOpen,
  onClose,
  customers,
  invoices,
  settings,
  initialCustomer = null,
  onSaveCustomerGroup,
  onSaveTeamContacts,
  onToggleRegular,
}) => {
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [hubFilter, setHubFilter] = useState<'ALL_REGULAR' | 'WITH_DUES' | 'LINKED' | 'NEED_LINK'>('ALL_REGULAR');
  const [search, setSearch] = useState('');
  const [sharedSessionIds, setSharedSessionIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Team contacts (Accountant + Partner)
  const [accName, setAccName] = useState(settings.accountantName || '');
  const [accPhone, setAccPhone] = useState(settings.accountantPhone || '');
  const [partName, setPartName] = useState(settings.partnerName || '');
  const [partPhone, setPartPhone] = useState(settings.partnerPhone || '');
  const [showTeamForm, setShowTeamForm] = useState(false);

  // Single-client group editor + message options
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupLinkInput, setGroupLinkInput] = useState('');
  const [groupSaveMsg, setGroupSaveMsg] = useState('');
  const [msgStyle, setMsgStyle] = useState<'STANDARD' | 'URDU_ENG'>('STANDARD');
  const [includeRecentPayments, setIncludeRecentPayments] = useState(true);
  const [includeBank, setIncludeBank] = useState(true);
  const [customNote, setCustomNote] = useState('');
  const [editedMessage, setEditedMessage] = useState<string | null>(null);

  // Inline link editor in Hub view
  const [editingLinkCustId, setEditingLinkCustId] = useState<string | null>(null);
  const [inlineGroupName, setInlineGroupName] = useState('');
  const [inlineGroupLink, setInlineGroupLink] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setActiveCustomerId(initialCustomer ? initialCustomer.id : null);
    setAccName(settings.accountantName || '');
    setAccPhone(settings.accountantPhone || '');
    setPartName(settings.partnerName || '');
    setPartPhone(settings.partnerPhone || '');
    setShowTeamForm(!settings.accountantPhone && !settings.partnerPhone && !initialCustomer);
    setSearch('');
    setEditedMessage(null);
    setGroupSaveMsg('');
    setEditingLinkCustId(null);
  }, [isOpen, initialCustomer]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeCustomer = useMemo(
    () => (activeCustomerId ? customers.find((c) => c.id === activeCustomerId) || null : null),
    [activeCustomerId, customers]
  );

  useEffect(() => {
    if (activeCustomer) {
      setGroupNameInput(activeCustomer.whatsappGroupName || `${activeCustomer.name} — Accounts`);
      setGroupLinkInput(activeCustomer.whatsappGroupLink || '');
      setGroupSaveMsg('');
      setEditedMessage(null);
    }
  }, [activeCustomer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Authoritative per-customer pending stats from commercial invoices
  const customerStatsMap = useMemo(() => {
    const map = new Map<string, { due: number; pendingCount: number; billed: number }>();
    const commercial = (invoices || []).filter((i) => i.type !== 'QUOTATION');
    customers.forEach((c) => {
      const cInvs = commercial.filter((i) => i.customerId === c.id);
      const due = Math.round(cInvs.reduce((s, i) => s + Math.max(0, Number(i.balanceDue) || 0), 0) * 100) / 100;
      const billed = Math.round(cInvs.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0) * 100) / 100;
      const pendingCount = cInvs.filter((i) => (Number(i.balanceDue) || 0) > 0.01).length;
      map.set(c.id, {
        due: cInvs.length > 0 ? due : Number(c.balanceDue) || 0,
        pendingCount,
        billed: cInvs.length > 0 ? billed : Number(c.totalInvoiced) || 0,
      });
    });
    return map;
  }, [customers, invoices]);

  // Show regular customers (plus anyone with a saved group link)
  const regularCustomers = useMemo(
    () =>
      customers
        .filter((c) => Boolean(c.isRegular) || Boolean(c.whatsappGroupLink?.trim()))
        .sort((a, b) => (customerStatsMap.get(b.id)?.due || 0) - (customerStatsMap.get(a.id)?.due || 0)),
    [customers, customerStatsMap]
  );

  const regularWithDuesCount = regularCustomers.filter((c) => (customerStatsMap.get(c.id)?.due || 0) > 0.01).length;
  const regularLinkedCount = regularCustomers.filter((c) => isSafeGroupUrl(c.whatsappGroupLink)).length;
  const regularNeedLinkCount = regularCustomers.length - regularLinkedCount;

  const filteredHubCustomers = useMemo(() => {
    return regularCustomers.filter((c) => {
      const due = customerStatsMap.get(c.id)?.due || 0;
      const linked = isSafeGroupUrl(c.whatsappGroupLink);
      if (hubFilter === 'WITH_DUES' && due <= 0.01) return false;
      if (hubFilter === 'LINKED' && !linked) return false;
      if (hubFilter === 'NEED_LINK' && linked) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${c.name} ${c.phone || ''} ${c.city || ''} ${c.whatsappGroupName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [regularCustomers, hubFilter, search, customerStatsMap]);

  const copyText = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
  };

  const handleSaveTeam = () => {
    onSaveTeamContacts({
      accountantName: accName.trim(),
      accountantPhone: accPhone.trim(),
      partnerName: partName.trim(),
      partnerPhone: partPhone.trim(),
    });
    setShowTeamForm(false);
    setCopiedKey('TEAM_SAVED');
    setTimeout(() => setCopiedKey(null), 2200);
  };

  const handleSaveActiveGroup = () => {
    if (!activeCustomer) return;
    const trimmedLink = groupLinkInput.trim();
    if (trimmedLink && !isSafeGroupUrl(trimmedLink)) {
      setGroupSaveMsg('Please paste a valid https://chat.whatsapp.com/... link (or leave blank).');
      return;
    }
    onSaveCustomerGroup(
      activeCustomer.id,
      groupNameInput.trim() || `${activeCustomer.name} — Accounts`,
      trimmedLink
    );
    setGroupSaveMsg('Saved!');
    setTimeout(() => setGroupSaveMsg(''), 2200);
  };

  const handleCopyAndOpenGroup = (cust: Customer, message: string) => {
    navigator.clipboard?.writeText(message).catch(() => {});
    setCopiedKey(`OPEN_${cust.id}`);
    setSharedSessionIds((prev) => ({ ...prev, [cust.id]: true }));
    setTimeout(() => setCopiedKey(null), 3000);
    if (isSafeGroupUrl(cust.whatsappGroupLink)) {
      openExternalLink(cust.whatsappGroupLink!.trim());
    } else {
      openWhatsApp('', message);
    }
  };

  const singleGeneratedMessage = useMemo(() => {
    if (!activeCustomer) return '';
    return buildClientGroupPendingMessage(activeCustomer, invoices, settings, {
      style: msgStyle,
      includeRecentPayments,
      includeBank,
      customNote,
    });
  }, [activeCustomer, invoices, settings, msgStyle, includeRecentPayments, includeBank, customNote]);

  const singleFinalMessage = editedMessage !== null ? editedMessage : singleGeneratedMessage;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        activeCustomer
          ? `Client WhatsApp Group — ${activeCustomer.name}`
          : 'Dedicated Client WhatsApp Groups'
      }
      subtitle={
        activeCustomer
          ? 'Share this client’s full pending statement directly into their Client + Accountant + Partner group'
          : 'Manage a separate WhatsApp group per regular client with your Accountant & Partner added'
      }
      maxWidth="4xl"
    >
      <div className="space-y-4 text-xs">
        {/* Shared Team Bar (Accountant + Partner) */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-950">
              <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
              <span className="font-bold">Group Members to Add:</span>
              {settings.accountantPhone ? (
                <button
                  type="button"
                  onClick={() => copyText(settings.accountantPhone!, 'ACC_PHONE')}
                  className="inline-flex items-center gap-1 rounded bg-white border border-emerald-300 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                  title="Click to copy Accountant number"
                >
                  <span>Accountant{settings.accountantName ? ` (${settings.accountantName})` : ''}: {settings.accountantPhone}</span>
                  {copiedKey === 'ACC_PHONE' ? <Check className="h-2.5 w-2.5 text-emerald-600" /> : <Copy className="h-2.5 w-2.5 text-slate-400" />}
                </button>
              ) : (
                <span className="text-[10px] text-emerald-800/80">Accountant: not set</span>
              )}
              {settings.partnerPhone ? (
                <button
                  type="button"
                  onClick={() => copyText(settings.partnerPhone!, 'PART_PHONE')}
                  className="inline-flex items-center gap-1 rounded bg-white border border-emerald-300 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                  title="Click to copy Partner number"
                >
                  <span>Partner{settings.partnerName ? ` (${settings.partnerName})` : ''}: {settings.partnerPhone}</span>
                  {copiedKey === 'PART_PHONE' ? <Check className="h-2.5 w-2.5 text-emerald-600" /> : <Copy className="h-2.5 w-2.5 text-slate-400" />}
                </button>
              ) : (
                <span className="text-[10px] text-emerald-800/80">Partner: not set</span>
              )}
              {copiedKey === 'TEAM_SAVED' && (
                <span className="text-[10px] font-bold text-emerald-700">Saved!</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowTeamForm(!showTeamForm)}
              className="text-[10px] font-bold text-emerald-800 hover:underline cursor-pointer"
            >
              {showTeamForm ? 'Hide' : 'Edit Team Numbers'}
            </button>
          </div>

          {showTeamForm && (
            <div className="mt-2.5 pt-2.5 border-t border-emerald-200 grid grid-cols-1 gap-2 sm:grid-cols-5">
              <input
                type="text"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Accountant Name"
                className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px]"
              />
              <input
                type="text"
                value={accPhone}
                onChange={(e) => setAccPhone(e.target.value)}
                placeholder="Accountant Phone (03xx...)"
                className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-mono"
              />
              <input
                type="text"
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                placeholder="Partner Name"
                className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px]"
              />
              <input
                type="text"
                value={partPhone}
                onChange={(e) => setPartPhone(e.target.value)}
                placeholder="Partner Phone (03xx...)"
                className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-mono"
              />
              <button
                type="button"
                onClick={handleSaveTeam}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                <Save className="h-3 w-3" />
                <span>Save Team</span>
              </button>
            </div>
          )}
        </div>

        {/* ================= SINGLE CLIENT GROUP VIEW ================= */}
        {activeCustomer ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setActiveCustomerId(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All Regular Groups ({regularCustomers.length})</span>
              </button>

              <div className="flex items-center gap-2 text-[11px]">
                {activeCustomer.phone && (
                  <button
                    type="button"
                    onClick={() => copyText(activeCustomer.whatsapp || activeCustomer.phone, 'CUST_PHONE')}
                    className="inline-flex items-center gap-1 rounded bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-800 cursor-pointer"
                  >
                    <span>Client: {activeCustomer.whatsapp || activeCustomer.phone}</span>
                    {copiedKey === 'CUST_PHONE' ? <Check className="h-2.5 w-2.5 text-emerald-600" /> : <Copy className="h-2.5 w-2.5 text-slate-400" />}
                  </button>
                )}
                {onToggleRegular && (
                  <button
                    type="button"
                    onClick={() => onToggleRegular(activeCustomer.id)}
                    className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900 cursor-pointer"
                  >
                    <Star className={`h-3 w-3 ${activeCustomer.isRegular ? 'fill-amber-400 text-amber-500' : 'text-slate-400'}`} />
                    <span>{activeCustomer.isRegular ? 'Regular' : 'Mark Regular'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Save Client WhatsApp Group Link Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                  <Link2 className="h-3.5 w-3.5 text-emerald-600" />
                  Saved WhatsApp Group for {activeCustomer.name}
                </span>
                {groupSaveMsg && (
                  <span className={`text-[10px] font-bold ${groupSaveMsg === 'Saved!' ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {groupSaveMsg}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  type="text"
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  placeholder="Group Name (e.g. Abdullah Kanju — Accounts)"
                  className="sm:col-span-4 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="url"
                  value={groupLinkInput}
                  onChange={(e) => setGroupLinkInput(e.target.value)}
                  placeholder="Paste WhatsApp Group invite link (https://chat.whatsapp.com/...)"
                  className="sm:col-span-6 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveActiveGroup}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-bold text-amber-300 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                Create the group once in WhatsApp (Client + Accountant + Partner), open Group Info → <strong>Invite via link</strong>, and paste it here for 1-click access.
              </p>
            </div>

            {/* Message Options */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMsgStyle('STANDARD');
                    setEditedMessage(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                    msgStyle === 'STANDARD'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  English Statement
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMsgStyle('URDU_ENG');
                    setEditedMessage(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                    msgStyle === 'URDU_ENG'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Urdu + English
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRecentPayments}
                    onChange={(e) => {
                      setIncludeRecentPayments(e.target.checked);
                      setEditedMessage(null);
                    }}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Recent Payments</span>
                </label>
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
              </div>
            </div>

            <input
              type="text"
              value={customNote}
              onChange={(e) => {
                setCustomNote(e.target.value);
                setEditedMessage(null);
              }}
              placeholder="Optional note for this group (e.g. Please clear oldest bill INV-... before Friday)"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
            />

            {/* Editable Statement Preview */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Full Pending Statement Preview (Editable)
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
                value={singleFinalMessage}
                onChange={(e) => setEditedMessage(e.target.value)}
                rows={11}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-[11px] font-sans text-slate-800 leading-relaxed focus:border-emerald-500 focus:outline-none resize-none"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => copyText(singleFinalMessage, 'COPY_SINGLE')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {copiedKey === 'COPY_SINGLE' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Copied! Paste in Group</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Statement</span>
                  </>
                )}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSharedSessionIds((prev) => ({ ...prev, [activeCustomer.id]: true }));
                    openWhatsApp('', singleFinalMessage);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Open WhatsApp Picker</span>
                </button>

                {isSafeGroupUrl(groupLinkInput || activeCustomer.whatsappGroupLink) && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetCust = {
                        ...activeCustomer,
                        whatsappGroupLink: (groupLinkInput || activeCustomer.whatsappGroupLink || '').trim(),
                      };
                      handleCopyAndOpenGroup(targetCust, singleFinalMessage);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>
                      {copiedKey === `OPEN_${activeCustomer.id}`
                        ? 'Copied! Opening Group...'
                        : 'Copy & Open Group'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* ================= HUB VIEW: ALL REGULAR CLIENT GROUPS ================= */
          <div className="space-y-3">
            {/* Filters & Search */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { key: 'ALL_REGULAR', label: `All Regular (${regularCustomers.length})` },
                    { key: 'WITH_DUES', label: `With Dues (${regularWithDuesCount})` },
                    { key: 'LINKED', label: `Group Linked (${regularLinkedCount})` },
                    ...(regularNeedLinkCount > 0
                      ? [{ key: 'NEED_LINK', label: `Need Link (${regularNeedLinkCount})` }]
                      : []),
                  ] as { key: typeof hubFilter; label: string }[]
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setHubFilter(chip.key)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                      hubFilter === chip.key
                        ? 'bg-slate-900 text-amber-300 border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-1 sm:flex-none">
                <span className="text-[10px] font-bold text-emerald-700 whitespace-nowrap">
                  {Object.keys(sharedSessionIds).length}/{regularCustomers.length} shared
                </span>
                <div className="relative min-w-[160px] flex-1">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search regular clients..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-6 pr-2 py-1 text-[11px] focus:bg-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Client Groups Table */}
            {regularCustomers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-8 text-center space-y-2">
                <Star className="h-8 w-8 text-amber-400 fill-amber-300 mx-auto" />
                <p className="text-sm font-bold text-slate-900">No Regular Clients Marked Yet</p>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Click the ★ star icon beside any customer in <strong>Customers &amp; CRM</strong> to add them here, save their dedicated WhatsApp group link (with your Accountant &amp; Partner), and share each client&apos;s pending details in 1 click.
                </p>
              </div>
            ) : filteredHubCustomers.length === 0 ? (
              <p className="py-6 text-center text-slate-400">No regular clients match this filter.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-[380px] overflow-y-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">Regular Client &amp; Group</th>
                      <th className="py-2.5 px-2.5 text-right">Pending Due</th>
                      <th className="py-2.5 px-3 text-right">Group Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHubCustomers.map((cust) => {
                      const st = customerStatsMap.get(cust.id) || { due: 0, pendingCount: 0, billed: 0 };
                      const linked = isSafeGroupUrl(cust.whatsappGroupLink);
                      const isEditingInline = editingLinkCustId === cust.id;
                      const isDone = Boolean(sharedSessionIds[cust.id]);
                      const msg = buildClientGroupPendingMessage(cust, invoices, settings, {
                        style: msgStyle,
                        includeRecentPayments,
                        includeBank,
                      });

                      return (
                        <tr key={cust.id} className={isDone ? 'bg-emerald-50/40' : 'hover:bg-slate-50/80'}>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900">{cust.name}</span>
                              {linked ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 border border-emerald-200 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800">
                                  <Link2 className="h-2.5 w-2.5" />
                                  {cust.whatsappGroupName || 'Group Linked'}
                                </span>
                              ) : (
                                <span className="rounded bg-amber-100 border border-amber-200 px-1.5 py-0.2 text-[9px] font-bold text-amber-800">
                                  No link saved
                                </span>
                              )}
                              {isDone && (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              )}
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                              {(cust.whatsapp || cust.phone) && (
                                <button
                                  type="button"
                                  onClick={() => copyText(cust.whatsapp || cust.phone, `ROW_PH_${cust.id}`)}
                                  className="inline-flex items-center gap-0.5 hover:text-slate-900 cursor-pointer"
                                  title="Copy client phone to add to WhatsApp group"
                                >
                                  <span>{cust.whatsapp || cust.phone}</span>
                                  {copiedKey === `ROW_PH_${cust.id}` ? (
                                    <Check className="h-2.5 w-2.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-2.5 w-2.5 text-slate-400" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLinkCustId(isEditingInline ? null : cust.id);
                                  setInlineGroupName(cust.whatsappGroupName || `${cust.name} — Accounts`);
                                  setInlineGroupLink(cust.whatsappGroupLink || '');
                                }}
                                className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer"
                              >
                                {linked ? 'Edit Link' : '+ Add Group Link'}
                              </button>
                            </div>

                            {isEditingInline && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <input
                                  type="text"
                                  value={inlineGroupName}
                                  onChange={(e) => setInlineGroupName(e.target.value)}
                                  placeholder="Group name"
                                  className="w-40 rounded border border-slate-300 bg-white px-2 py-1 text-[10px]"
                                />
                                <input
                                  type="url"
                                  value={inlineGroupLink}
                                  onChange={(e) => setInlineGroupLink(e.target.value)}
                                  placeholder="https://chat.whatsapp.com/..."
                                  className="flex-1 min-w-[180px] rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (inlineGroupLink.trim() && !isSafeGroupUrl(inlineGroupLink)) return;
                                    onSaveCustomerGroup(cust.id, inlineGroupName.trim(), inlineGroupLink.trim());
                                    setEditingLinkCustId(null);
                                  }}
                                  className="rounded bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  Save
                                </button>
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                            {st.due > 0.01 ? (
                              <div>
                                <span className="font-black text-rose-600">
                                  {formatCurrency(st.due, settings.currency, settings.currencyPosition)}
                                </span>
                                <div className="text-[9px] font-sans text-slate-500">
                                  {st.pendingCount} unpaid bill{st.pendingCount === 1 ? '' : 's'}
                                </div>
                              </div>
                            ) : (
                              <span className="text-emerald-700 font-sans font-bold text-[10px]">Settled</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {linked ? (
                                <button
                                  type="button"
                                  onClick={() => handleCopyAndOpenGroup(cust, msg)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  title="Copies this client's full pending statement and opens their WhatsApp group"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  <span>{copiedKey === `OPEN_${cust.id}` ? 'Copied!' : 'Copy & Open'}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSharedSessionIds((prev) => ({ ...prev, [cust.id]: true }));
                                    openWhatsApp('', msg);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  title="Open WhatsApp to choose this client's group"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  <span>Share WA</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setActiveCustomerId(cust.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-800 cursor-pointer"
                              >
                                <Users className="h-3 w-3" />
                                <span>Preview / Edit</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
