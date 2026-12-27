import { Customer, Invoice } from '../types/solar';

export interface ReconciliationResult {
  reconciledCustomers: Customer[];
  reconciledInvoices: Invoice[];
  stats: {
    totalBilled: number;
    totalPaid: number;
    totalBalanceDue: number;
    commercialInvoicesCount: number;
    quotationsCount: number;
    createdCustomersCount: number;
    relinkedInvoicesCount: number;
  };
}

export function normalizePhone(phone?: string): string {
  if (!phone) return '';
  return phone.replace(/\D/g, '');
}

export function normalizeName(name?: string): string {
  if (!name) return '';
  return name.trim().toLowerCase();
}

export interface InvoiceAuditIssue {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  date: string;
  status: string;
  grandTotal: number;
  paidAmount: number;
  settlementDiscountTotal: number;
  paymentDiscountSum: number;
  effectiveDiscount: number;
  balanceDue: number;
  expectedBalanceWithDiscount: number;
  expectedBalanceWithoutDiscount: number;
  hiddenReduction: number; // grandTotal - paidAmount - balanceDue
  unexplainedDrift: number; // expectedBalanceWithDiscount - balanceDue
  issueTypes: (
    | 'UNEXPLAINED_DRIFT'
    | 'HIDDEN_DISCOUNT'
    | 'PARTIAL_ZERO_PAID'
    | 'DISCOUNT_FIELD_MISMATCH'
  )[];
}

export interface CustomerDiscrepancy {
  customerId: string;
  customerName: string;
  storedInvoiced: number;
  expectedInvoiced: number;
  storedPaid: number;
  expectedPaid: number;
  storedBalance: number;
  expectedBalance: number;
  formulaBalance: number; // sum(grandTotal - paidAmount - settlementDiscounts)
  balanceDiff: number;
  invoiceCount: number;
}

export interface AuditReport {
  invoiceIssues: InvoiceAuditIssue[];
  customerDiscrepancies: CustomerDiscrepancy[];
  unlinkedInvoicesCount: number;
  missingCustomersCount: number;
  totalHiddenReduction: number;
  totalUnexplainedDrift: number;
  totalCustomerBalanceDiff: number;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export function getPaymentDiscountSum(inv: Invoice): number {
  if (!Array.isArray(inv.payments)) return 0;
  return round2(inv.payments.reduce((sum, p) => sum + Math.max(0, Number(p?.discount) || 0), 0));
}

export function getEffectiveSettlementDiscount(inv: Invoice): number {
  const stored = Math.max(0, Number(inv.settlementDiscountTotal) || 0);
  const fromPayments = getPaymentDiscountSum(inv);
  return round2(Math.max(stored, fromPayments));
}

export function getInvoiceAdjustmentInfo(inv: Invoice): {
  effectiveDiscount: number;
  appliedSd: number;
  drift: number;
  isOverpay: boolean;
  expectedBalanceWithDiscount: number;
  originalBalanceWithoutDiscount: number;
} {
  const grandTotal = round2(Number(inv.grandTotal) || 0);
  const paidAmount = round2(Number(inv.paidAmount) || 0);
  const balanceDue = round2(Math.max(0, Number(inv.balanceDue) || 0));
  const effectiveDiscount = getEffectiveSettlementDiscount(inv);
  const gap = round2(grandTotal - paidAmount - balanceDue);
  const isOverpay = paidAmount > grandTotal && balanceDue === 0;
  const appliedSd = isOverpay ? 0 : Math.min(effectiveDiscount, Math.max(0, gap));
  const drift = isOverpay ? 0 : round2(gap - appliedSd);
  return {
    effectiveDiscount,
    appliedSd,
    drift,
    isOverpay,
    expectedBalanceWithDiscount: isOverpay ? 0 : round2(Math.max(0, grandTotal - paidAmount - effectiveDiscount)),
    originalBalanceWithoutDiscount: isOverpay ? 0 : round2(Math.max(0, grandTotal - paidAmount)),
  };
}

export function computeInvoiceStatus(
  inv: Pick<Invoice, 'type' | 'grandTotal' | 'paidAmount' | 'balanceDue' | 'dueDate'>,
  effectiveDiscount: number = 0
): Invoice['status'] {
  if (inv.type === 'QUOTATION') return 'UNPAID';
  const grandTotal = round2(Number(inv.grandTotal) || 0);
  const paidAmount = round2(Number(inv.paidAmount) || 0);
  const balanceDue = round2(Math.max(0, Number(inv.balanceDue) || 0));

  if (grandTotal > 0 && balanceDue <= 0.01) return 'PAID';
  if (paidAmount > 0) return 'PARTIAL';
  if (effectiveDiscount > 0.01 && balanceDue < grandTotal) return 'PARTIAL';
  if (inv.dueDate && new Date(inv.dueDate) < new Date()) return 'OVERDUE';
  return 'UNPAID';
}

export function auditInvoicesAndCustomers(
  rawCustomers: Customer[] = [],
  rawInvoices: Invoice[] = []
): AuditReport {
  const customers = rawCustomers || [];
  const invoices = rawInvoices || [];
  const commercialInvoices = invoices.filter((i) => i.type !== 'QUOTATION');

  const invoiceIssues: InvoiceAuditIssue[] = [];
  let totalHiddenReduction = 0;
  let totalUnexplainedDrift = 0;

  commercialInvoices.forEach((inv) => {
    const grandTotal = round2(Number(inv.grandTotal) || 0);
    const paidAmount = round2(Number(inv.paidAmount) || 0);
    const balanceDue = round2(Number(inv.balanceDue) || 0);
    const settlementDiscountTotal = round2(Math.max(0, Number(inv.settlementDiscountTotal) || 0));
    const paymentDiscountSum = getPaymentDiscountSum(inv);
    const effectiveDiscount = getEffectiveSettlementDiscount(inv);

    const expectedBalanceWithoutDiscount = round2(Math.max(0, grandTotal - paidAmount));
    const expectedBalanceWithDiscount = round2(
      Math.max(0, grandTotal - paidAmount - effectiveDiscount)
    );
    const hiddenReduction = round2(grandTotal - paidAmount - balanceDue);
    const unexplainedDrift = round2(expectedBalanceWithDiscount - balanceDue);

    const issueTypes: InvoiceAuditIssue['issueTypes'] = [];

    // Balance doesn't match Grand Total - Paid - Settlement Discounts
    // (Skip pure overpayments where paidAmount > grandTotal and balanceDue === 0)
    const isOverpayment = paidAmount > grandTotal && balanceDue === 0;
    if (!isOverpayment && Math.abs(unexplainedDrift) > 0.01) {
      issueTypes.push('UNEXPLAINED_DRIFT');
      totalUnexplainedDrift += Math.abs(unexplainedDrift);
    }

    // Balance was lowered below (Grand Total - Paid) via a settlement discount/waiver
    if (!isOverpayment && hiddenReduction > 0.01 && effectiveDiscount > 0.01) {
      issueTypes.push('HIDDEN_DISCOUNT');
      totalHiddenReduction += hiddenReduction;
    } else if (!isOverpayment && hiddenReduction > 0.01 && effectiveDiscount <= 0.01) {
      // Directly captures the 333,000 -> 331,720 unexplained auto-reduction case
      totalHiddenReduction += hiddenReduction;
    }

    if (inv.status === 'PARTIAL' && paidAmount <= 0) {
      issueTypes.push('PARTIAL_ZERO_PAID');
    }

    if (Math.abs(settlementDiscountTotal - paymentDiscountSum) > 0.01) {
      issueTypes.push('DISCOUNT_FIELD_MISMATCH');
    }

    if (issueTypes.length > 0) {
      invoiceIssues.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName || 'Unknown',
        date: inv.date || '',
        status: inv.status,
        grandTotal,
        paidAmount,
        settlementDiscountTotal,
        paymentDiscountSum,
        effectiveDiscount,
        balanceDue,
        expectedBalanceWithDiscount,
        expectedBalanceWithoutDiscount,
        hiddenReduction,
        unexplainedDrift,
        issueTypes,
      });
    }
  });

  // Check unlinked invoices & missing customer records
  let unlinkedInvoicesCount = 0;
  let missingCustomersCount = 0;
  const knownCustIds = new Set(customers.map((c) => c.id));
  const missingCustKeys = new Set<string>();

  invoices.forEach((inv) => {
    if (!inv.customerId || !knownCustIds.has(inv.customerId)) {
      unlinkedInvoicesCount++;
      const invPhone = normalizePhone(inv.customerPhone);
      const invName = normalizeName(inv.customerName);
      const matched = customers.find((c) => {
        const cPhone = normalizePhone(c.phone || c.whatsapp);
        if (invPhone && invPhone.length >= 4 && cPhone && (cPhone === invPhone || cPhone.endsWith(invPhone) || invPhone.endsWith(cPhone))) {
          return true;
        }
        return Boolean(invName && invName.length >= 2 && normalizeName(c.name) === invName);
      });
      if (!matched) {
        missingCustKeys.add(inv.customerId || invPhone || invName || inv.id);
      }
    }
  });
  missingCustomersCount = missingCustKeys.size;

  // Check customer stored totals vs sum of linked commercial invoices
  const customerDiscrepancies: CustomerDiscrepancy[] = [];
  let totalCustomerBalanceDiff = 0;

  customers.forEach((cust) => {
    const custInvs = commercialInvoices.filter((i) => i.customerId === cust.id);
    const expectedInvoiced = round2(custInvs.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0));
    const expectedPaid = round2(custInvs.reduce((s, i) => s + (Number(i.paidAmount) || 0), 0));
    const expectedBalance = round2(custInvs.reduce((s, i) => s + (Number(i.balanceDue) || 0), 0));
    const formulaBalance = round2(
      custInvs.reduce(
        (s, i) =>
          s +
          Math.max(
            0,
            (Number(i.grandTotal) || 0) -
              (Number(i.paidAmount) || 0) -
              getEffectiveSettlementDiscount(i)
          ),
        0
      )
    );

    const storedInvoiced = round2(Number(cust.totalInvoiced) || 0);
    const storedPaid = round2(Number(cust.totalPaid) || 0);
    const storedBalance = round2(Number(cust.balanceDue) || 0);

    const balanceDiff = round2(storedBalance - expectedBalance);
    const invoicedDiff = round2(storedInvoiced - expectedInvoiced);
    const paidDiff = round2(storedPaid - expectedPaid);
    const formulaDiff = round2(storedBalance - formulaBalance);

    if (
      Math.abs(balanceDiff) > 0.01 ||
      Math.abs(invoicedDiff) > 0.01 ||
      Math.abs(paidDiff) > 0.01 ||
      Math.abs(formulaDiff) > 0.01
    ) {
      totalCustomerBalanceDiff += Math.abs(balanceDiff);
      customerDiscrepancies.push({
        customerId: cust.id,
        customerName: cust.name,
        storedInvoiced,
        expectedInvoiced,
        storedPaid,
        expectedPaid,
        storedBalance,
        expectedBalance,
        formulaBalance,
        balanceDiff,
        invoiceCount: custInvs.length,
      });
    }
  });

  return {
    invoiceIssues,
    customerDiscrepancies,
    unlinkedInvoicesCount,
    missingCustomersCount,
    totalHiddenReduction: round2(totalHiddenReduction),
    totalUnexplainedDrift: round2(totalUnexplainedDrift),
    totalCustomerBalanceDiff: round2(totalCustomerBalanceDiff),
  };
}

/**
 * Reconciles Customers and Invoices so that:
 * 1. Every invoice is correctly linked to a Customer entity (by customerId, phone, or normalized name).
 * 2. Any invoice whose customer does not exist in the Customers registry is automatically registered as a Customer.
 * 3. Every customer's totalInvoiced, totalPaid, and balanceDue fields are strictly computed from commercial invoices (excluding quotations).
 * 4. The grand sum of customer balances and total billed matches the invoice totals down to the cent.
 */
export function reconcileCustomersAndInvoices(
  rawCustomers: Customer[] = [],
  rawInvoices: Invoice[] = []
): ReconciliationResult {
  const customers: Customer[] = (rawCustomers || []).map((c) => ({ ...c }));
  const invoices: Invoice[] = (rawInvoices || []).map((i) => ({ ...i }));

  let createdCustomersCount = 0;
  let relinkedInvoicesCount = 0;

  // 1. Establish linking: ensure every invoice points to a legitimate Customer
  invoices.forEach((inv) => {
    let matchedCust = customers.find((c) => c.id && c.id === inv.customerId);

    // If no match by ID, attempt matching by clean phone number
    const invPhone = normalizePhone(inv.customerPhone);
    if (!matchedCust && invPhone && invPhone.length >= 4) {
      matchedCust = customers.find((c) => {
        const cPhone = normalizePhone(c.phone || c.whatsapp);
        return cPhone && (cPhone === invPhone || cPhone.endsWith(invPhone) || invPhone.endsWith(cPhone));
      });
    }

    // If still no match, attempt matching by normalized name
    const invName = normalizeName(inv.customerName);
    if (!matchedCust && invName && invName.length >= 2) {
      matchedCust = customers.find((c) => normalizeName(c.name) === invName);
    }

    if (matchedCust) {
      if (inv.customerId !== matchedCust.id) {
        inv.customerId = matchedCust.id;
        relinkedInvoicesCount++;
      }
    } else {
      // Create and register missing Customer record so it appears in CRM with proper ledger
      const newCustId = inv.customerId && inv.customerId.trim().length > 3
        ? inv.customerId
        : `cust-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      
      const newCustomer: Customer = {
        id: newCustId,
        name: (inv.customerName || '').trim() || `Client ${inv.invoiceNumber}`,
        customerType: 'RESIDENTIAL',
        phone: (inv.customerPhone || '').trim(),
        whatsapp: (inv.customerPhone || '').trim(),
        email: (inv.customerEmail || '').trim(),
        address: (inv.customerAddress || inv.installationAddress || '').trim(),
        city: (inv.customerCity || '').trim(),
        installedCapacityKw: Number(inv.projectSystemCapacityKw) || 0,
        totalInvoiced: 0,
        totalPaid: 0,
        balanceDue: 0,
        createdAt: inv.createdAt || new Date().toISOString(),
        updatedAt: inv.updatedAt || new Date().toISOString(),
      };

      inv.customerId = newCustId;
      customers.push(newCustomer);
      createdCustomersCount++;
    }
  });

  // 2. Strict Mathematical Recomputation:
  // Quotations are non-binding estimates; only commercial invoices (INVOICE, PROFORMA, WARRANTY_CERT) represent actual billed debits & dues.
  const commercialInvoices = invoices.filter((i) => i.type !== 'QUOTATION');
  const quotations = invoices.filter((i) => i.type === 'QUOTATION');

  const reconciledCustomers = customers.map((cust) => {
    const custInvoices = commercialInvoices.filter((i) => i.customerId === cust.id);

    const totalInvoiced = custInvoices.reduce((sum, i) => sum + (Number(i.grandTotal) || 0), 0);
    const totalPaid = custInvoices.reduce((sum, i) => sum + (Number(i.paidAmount) || 0), 0);
    const balanceDue = custInvoices.reduce((sum, i) => sum + (Number(i.balanceDue) || 0), 0);

    // Pick up installed capacity from invoice if customer profile has 0
    let installedCapacityKw = Number(cust.installedCapacityKw) || 0;
    if (!installedCapacityKw) {
      const invWithCapacity = custInvoices.find((i) => Number(i.projectSystemCapacityKw) > 0);
      if (invWithCapacity) {
        installedCapacityKw = Number(invWithCapacity.projectSystemCapacityKw);
      }
    }

    return {
      ...cust,
      installedCapacityKw: round2(installedCapacityKw),
      totalInvoiced: round2(totalInvoiced),
      totalPaid: round2(totalPaid),
      balanceDue: round2(balanceDue),
    };
  });

  const totalBilled = round2(commercialInvoices.reduce((sum, i) => sum + (Number(i.grandTotal) || 0), 0));
  const totalPaid = round2(commercialInvoices.reduce((sum, i) => sum + (Number(i.paidAmount) || 0), 0));
  const totalBalanceDue = round2(commercialInvoices.reduce((sum, i) => sum + (Number(i.balanceDue) || 0), 0));

  return {
    reconciledCustomers,
    reconciledInvoices: invoices,
    stats: {
      totalBilled,
      totalPaid,
      totalBalanceDue,
      commercialInvoicesCount: commercialInvoices.length,
      quotationsCount: quotations.length,
      createdCustomersCount,
      relinkedInvoicesCount,
    },
  };
}

// ============================================================================
// RUNNING-BALANCE "KHATA" LEDGER, AGING, CREDITS, FIFO ALLOCATION & DUPLICATES
// ============================================================================

export type LedgerEntryKind =
  | 'INVOICE'
  | 'PAYMENT'
  | 'LEGACY_PAYMENT'
  | 'DISCOUNT'
  | 'ADJUSTMENT';

export interface CustomerLedgerInvoiceItem {
  description: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discountPercent?: number;
  total: number;
}

export interface CustomerLedgerEntry {
  id: string;
  date: string;
  kind: LedgerEntryKind;
  invoiceId: string;
  invoiceNumber: string;
  paymentId?: string;
  description: string;
  items?: CustomerLedgerInvoiceItem[];
  method?: string;
  referenceNo?: string;
  recordedBy?: string;
  debit: number;
  credit: number;
  runningBalance: number;
  editable?: boolean;
}

export interface CustomerLedgerResult {
  openingBalance: number;
  entries: CustomerLedgerEntry[];
  closingBalance: number;
  periodDebit: number;
  periodPaid: number;
  periodDiscount: number;
  periodAdjustment: number;
  overpaymentCredit: number;
}

export function buildCustomerLedgerEntries(
  customerId: string,
  allInvoices: Invoice[],
  startDate?: string,
  endDate?: string
): CustomerLedgerResult {
  const commercial = (allInvoices || []).filter(
    (inv) => inv.customerId === customerId && inv.type !== 'QUOTATION'
  );

  const rawEntries: Omit<CustomerLedgerEntry, 'runningBalance'>[] = [];
  let overpaymentCredit = 0;

  commercial.forEach((inv) => {
    const grandTotal = round2(Number(inv.grandTotal) || 0);
    const paidAmount = round2(Number(inv.paidAmount) || 0);
    const balanceDue = round2(Math.max(0, Number(inv.balanceDue) || 0));
    const { effectiveDiscount, appliedSd, drift, isOverpay } = getInvoiceAdjustmentInfo(inv);

    if (isOverpay) {
      overpaymentCredit = round2(overpaymentCredit + Math.max(0, paidAmount - grandTotal));
    }

    const invDate = inv.date || (inv.createdAt ? inv.createdAt.split('T')[0] : '');
    const ledgerItems: CustomerLedgerInvoiceItem[] = Array.isArray(inv.items)
      ? inv.items.map((it) => ({
          description: it.description || 'Item',
          quantity: Number(it.quantity) || 0,
          unit: it.unit || undefined,
          unitPrice: Number(it.unitPrice) || 0,
          discountPercent: Number(it.discountPercent) || 0,
          total: round2(Number(it.total) || 0),
        }))
      : [];
    const itemsLabel =
      ledgerItems.length > 0
        ? ledgerItems.map((it) => `${it.quantity}${it.unit ? ` ${it.unit}` : ''} × ${it.description}`).join(', ')
        : 'Commercial Invoice';

    rawEntries.push({
      id: `led-inv-${inv.id}`,
      date: invDate,
      kind: 'INVOICE',
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      description: itemsLabel,
      items: ledgerItems,
      debit: grandTotal,
      credit: 0,
    });

    const payments = Array.isArray(inv.payments) ? inv.payments : [];
    let recordedPaymentsSum = 0;
    let recordedDiscountsSum = 0;

    payments.forEach((p, idx) => {
      const pAmt = round2(Math.max(0, Number(p?.amount) || 0));
      const pDisc = round2(Math.max(0, Number(p?.discount) || 0));
      const pDate = p?.date || invDate;

      if (pAmt > 0) {
        recordedPaymentsSum = round2(recordedPaymentsSum + pAmt);
        rawEntries.push({
          id: `led-pay-${inv.id}-${p.id || idx}`,
          date: pDate,
          kind: 'PAYMENT',
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          paymentId: p.id,
          description: p.notes || 'Payment received',
          method: p.method,
          referenceNo: p.referenceNo,
          recordedBy: p.recordedBy || p.receivedBy,
          debit: 0,
          credit: pAmt,
          editable: Boolean(p.id),
        });
      }

      if (pDisc > 0) {
        recordedDiscountsSum = round2(recordedDiscountsSum + pDisc);
        rawEntries.push({
          id: `led-disc-${inv.id}-${p.id || idx}`,
          date: pDate,
          kind: 'DISCOUNT',
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          paymentId: p.id,
          description: p.notes ? `Discount / Waiver: ${p.notes}` : 'Settlement discount / waiver',
          recordedBy: p.recordedBy || p.receivedBy,
          debit: 0,
          credit: pDisc,
        });
      }
    });

    // Preserve accuracy for legacy invoices where paidAmount > sum(payments)
    const missingLegacyPaid = round2(paidAmount - recordedPaymentsSum);
    if (missingLegacyPaid > 0.01) {
      rawEntries.push({
        id: `led-legpay-${inv.id}`,
        date: invDate,
        kind: 'LEGACY_PAYMENT',
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        description: 'Prior payment recorded (no receipt breakdown)',
        debit: 0,
        credit: missingLegacyPaid,
      });
    }

    // Preserve accuracy for legacy settlementDiscountTotal > sum(payments.discount)
    const targetDiscount = isOverpay ? effectiveDiscount : appliedSd;
    const missingLegacyDisc = round2(targetDiscount - recordedDiscountsSum);
    if (missingLegacyDisc > 0.01) {
      rawEntries.push({
        id: `led-legdisc-${inv.id}`,
        date: invDate,
        kind: 'DISCOUNT',
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        description: 'Prior settlement discount / waiver',
        debit: 0,
        credit: missingLegacyDisc,
      });
    }

    // Explicitly surface any remaining unexplained adjustment (Adj) so running balance always matches
    if (!isOverpay && Math.abs(drift) > 0.01) {
      rawEntries.push({
        id: `led-adj-${inv.id}`,
        date: inv.updatedAt ? inv.updatedAt.split('T')[0] : invDate,
        kind: 'ADJUSTMENT',
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        description:
          drift > 0
            ? 'Unexplained balance reduction (Adj)'
            : 'Unexplained balance increase (Adj)',
        debit: drift < 0 ? Math.abs(drift) : 0,
        credit: drift > 0 ? drift : 0,
      });
    } else if (isOverpay) {
      // Check nothing left to flag
      void balanceDue;
    }
  });

  const kindOrder: Record<LedgerEntryKind, number> = {
    INVOICE: 0,
    PAYMENT: 1,
    LEGACY_PAYMENT: 2,
    DISCOUNT: 3,
    ADJUSTMENT: 4,
  };

  rawEntries.sort((a, b) => {
    const tA = new Date(a.date || 0).getTime() || 0;
    const tB = new Date(b.date || 0).getTime() || 0;
    if (tA !== tB) return tA - tB;
    return kindOrder[a.kind] - kindOrder[b.kind];
  });

  let running = 0;
  let openingBalance = 0;
  let periodDebit = 0;
  let periodPaid = 0;
  let periodDiscount = 0;
  let periodAdjustment = 0;
  const visibleEntries: CustomerLedgerEntry[] = [];

  const startTs = startDate ? new Date(startDate).setHours(0, 0, 0, 0) : null;
  const endTs = endDate ? new Date(endDate).setHours(23, 59, 59, 999) : null;

  rawEntries.forEach((entry) => {
    running = round2(running + entry.debit - entry.credit);
    const eTs = new Date(entry.date || 0).getTime() || 0;
    if (startTs !== null && eTs < startTs) {
      openingBalance = running;
      return;
    }
    if (endTs !== null && eTs > endTs) {
      return;
    }
    periodDebit = round2(periodDebit + entry.debit);
    if (entry.kind === 'PAYMENT' || entry.kind === 'LEGACY_PAYMENT') {
      periodPaid = round2(periodPaid + entry.credit);
    } else if (entry.kind === 'DISCOUNT') {
      periodDiscount = round2(periodDiscount + entry.credit);
    } else if (entry.kind === 'ADJUSTMENT') {
      periodAdjustment = round2(periodAdjustment + (entry.credit - entry.debit));
    }
    visibleEntries.push({ ...entry, runningBalance: running });
  });

  const closingBalance =
    visibleEntries.length > 0
      ? visibleEntries[visibleEntries.length - 1].runningBalance
      : openingBalance;

  return {
    openingBalance: round2(openingBalance),
    entries: visibleEntries,
    closingBalance: round2(closingBalance),
    periodDebit,
    periodPaid,
    periodDiscount,
    periodAdjustment,
    overpaymentCredit,
  };
}

export function getCustomerCreditBalance(customerId: string, allInvoices: Invoice[]): number {
  return round2(
    (allInvoices || [])
      .filter((inv) => inv.customerId === customerId && inv.type !== 'QUOTATION')
      .reduce((sum, inv) => {
        const grandTotal = Number(inv.grandTotal) || 0;
        const paidAmount = Number(inv.paidAmount) || 0;
        return sum + Math.max(0, paidAmount - grandTotal);
      }, 0)
  );
}

export interface CustomerCreditInvoiceDetail {
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  grandTotal: number;
  paidAmount: number;
  creditAmount: number;
  isStandaloneAdvance: boolean;
}

export interface CustomerCreditSummary {
  customerId: string;
  totalCredit: number;
  totalPending: number;
  adjustableAmount: number;
  remainingCreditAfterAdjust: number;
  overpaidInvoices: CustomerCreditInvoiceDetail[];
  pendingInvoicesCount: number;
}

export function getCustomerCreditSummary(
  customerId: string,
  allInvoices: Invoice[]
): CustomerCreditSummary {
  const commercial = (allInvoices || []).filter(
    (inv) => inv.customerId === customerId && inv.type !== 'QUOTATION'
  );

  const overpaidInvoices: CustomerCreditInvoiceDetail[] = [];
  let totalCredit = 0;
  let totalPending = 0;
  let pendingInvoicesCount = 0;

  commercial.forEach((inv) => {
    const grandTotal = round2(Number(inv.grandTotal) || 0);
    const paidAmount = round2(Number(inv.paidAmount) || 0);
    const balanceDue = round2(Math.max(0, Number(inv.balanceDue) || 0));
    const creditAmount = round2(Math.max(0, paidAmount - grandTotal));

    if (creditAmount > 0.01) {
      overpaidInvoices.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        date: inv.date || '',
        grandTotal,
        paidAmount,
        creditAmount,
        isStandaloneAdvance: grandTotal <= 0.01 && (inv.invoiceNumber || '').toUpperCase().startsWith('ADV-'),
      });
      totalCredit = round2(totalCredit + creditAmount);
    }

    if (balanceDue > 0.01) {
      totalPending = round2(totalPending + balanceDue);
      pendingInvoicesCount++;
    }
  });

  overpaidInvoices.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

  const adjustableAmount = round2(Math.min(totalCredit, totalPending));
  const remainingCreditAfterAdjust = round2(Math.max(0, totalCredit - adjustableAmount));

  return {
    customerId,
    totalCredit,
    totalPending,
    adjustableAmount,
    remainingCreditAfterAdjust,
    overpaidInvoices,
    pendingInvoicesCount,
  };
}

export function getAllCustomersWithCredit(
  customers: Customer[],
  allInvoices: Invoice[]
): Array<{ customer: Customer; summary: CustomerCreditSummary }> {
  return (customers || [])
    .map((customer) => ({
      customer,
      summary: getCustomerCreditSummary(customer.id, allInvoices),
    }))
    .filter((item) => item.summary.totalCredit > 0.01)
    .sort((a, b) => {
      // Show adjustable credits first, then highest credit amount
      const aAdj = a.summary.adjustableAmount > 0.01 ? 1 : 0;
      const bAdj = b.summary.adjustableAmount > 0.01 ? 1 : 0;
      if (aAdj !== bAdj) return bAdj - aAdj;
      return b.summary.totalCredit - a.summary.totalCredit;
    });
}

export interface CreditActionResult {
  nextInvoices: Invoice[];
  totalAdjustedAmount: number;
  totalRemovedAmount: number;
  affectedCustomersCount: number;
  removedInvoiceIds: string[];
}

export function applyCreditActionToInvoices(
  allInvoices: Invoice[],
  customerIds: string[],
  mode: 'ADJUST_TO_PENDING' | 'REMOVE_CREDIT',
  recordedBy?: string
): CreditActionResult {
  const targetSet = new Set(customerIds);
  const timestamp = new Date().toISOString();
  const todayStr = timestamp.split('T')[0];

  // Clone array so we can safely mutate invoice copies
  const working: Invoice[] = (allInvoices || []).map((inv) => ({
    ...inv,
    payments: Array.isArray(inv.payments) ? inv.payments.map((p) => ({ ...p })) : [],
  }));

  let totalAdjustedAmount = 0;
  let totalRemovedAmount = 0;
  let affectedCustomersCount = 0;
  const removedInvoiceIdSet = new Set<string>();

  const trimOverpaidInvoice = (inv: Invoice, amountToTrim: number): Invoice['payments'][number]['method'] | undefined => {
    let remainingTrim = round2(Math.max(0, amountToTrim));
    if (remainingTrim <= 0.009) return undefined;

    const grandTotal = round2(Number(inv.grandTotal) || 0);
    const paidAmount = round2(Number(inv.paidAmount) || 0);
    const newPaid = round2(Math.max(grandTotal, paidAmount - remainingTrim));
    let detectedMethod: Invoice['payments'][number]['method'] | undefined;

    // Trim from newest payment record backwards (overpayments/duplicates are usually newest)
    const nextPayments = [...(inv.payments || [])];
    for (let i = nextPayments.length - 1; i >= 0 && remainingTrim > 0.009; i--) {
      const p = nextPayments[i];
      const pAmt = round2(Math.max(0, Number(p.amount) || 0));
      if (pAmt <= 0.009) continue;
      if (!detectedMethod && p.method) detectedMethod = p.method;

      if (pAmt <= remainingTrim + 0.009) {
        remainingTrim = round2(Math.max(0, remainingTrim - pAmt));
        if ((Number(p.discount) || 0) > 0.01) {
          nextPayments[i] = { ...p, amount: 0 };
        } else {
          nextPayments.splice(i, 1);
        }
      } else {
        nextPayments[i] = { ...p, amount: round2(pAmt - remainingTrim) };
        remainingTrim = 0;
      }
    }

    const effDisc = getEffectiveSettlementDiscount(inv);
    inv.paidAmount = newPaid;
    inv.payments = nextPayments;
    inv.balanceDue = 0;
    inv.status = computeInvoiceStatus(
      { type: inv.type, grandTotal, paidAmount: newPaid, balanceDue: 0, dueDate: inv.dueDate },
      effDisc
    );
    inv.updatedAt = timestamp;

    // Mark standalone empty ADV-* invoices for cleanup when drained
    const isStandaloneAdv =
      grandTotal <= 0.01 &&
      (inv.invoiceNumber || '').toUpperCase().startsWith('ADV-') &&
      newPaid <= 0.01 &&
      nextPayments.length === 0;
    if (isStandaloneAdv) {
      removedInvoiceIdSet.add(inv.id);
    }

    return detectedMethod;
  };

  targetSet.forEach((customerId) => {
    const custCommercial = working.filter(
      (inv) => inv.customerId === customerId && inv.type !== 'QUOTATION'
    );
    const overpaid = custCommercial
      .filter((inv) => round2((Number(inv.paidAmount) || 0) - (Number(inv.grandTotal) || 0)) > 0.01)
      .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

    if (overpaid.length === 0) return;

    if (mode === 'REMOVE_CREDIT') {
      let customerRemoved = 0;
      overpaid.forEach((inv) => {
        const excess = round2(Math.max(0, (Number(inv.paidAmount) || 0) - (Number(inv.grandTotal) || 0)));
        if (excess > 0.01) {
          trimOverpaidInvoice(inv, excess);
          customerRemoved = round2(customerRemoved + excess);
        }
      });
      if (customerRemoved > 0.01) {
        totalRemovedAmount = round2(totalRemovedAmount + customerRemoved);
        affectedCustomersCount++;
      }
      return;
    }

    // ADJUST_TO_PENDING: Move excess credit from overpaid invoice(s) to oldest pending invoice(s)
    const pending = custCommercial
      .filter((inv) => round2(Math.max(0, Number(inv.balanceDue) || 0)) > 0.01)
      .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

    const totalCredit = round2(
      overpaid.reduce((s, inv) => s + Math.max(0, (Number(inv.paidAmount) || 0) - (Number(inv.grandTotal) || 0)), 0)
    );
    const totalPending = round2(
      pending.reduce((s, inv) => s + Math.max(0, Number(inv.balanceDue) || 0), 0)
    );
    const transferAmount = round2(Math.min(totalCredit, totalPending));
    if (transferAmount <= 0.01) return;

    // Trim transferAmount from overpaid invoice(s) first and track source invoice numbers
    let remainingToTrim = transferAmount;
    const sourceRefs: string[] = [];
    let transferMethod: Invoice['payments'][number]['method'] = 'BANK_TRANSFER';

    for (const inv of overpaid) {
      if (remainingToTrim <= 0.009) break;
      const excess = round2(Math.max(0, (Number(inv.paidAmount) || 0) - (Number(inv.grandTotal) || 0)));
      const take = round2(Math.min(excess, remainingToTrim));
      if (take > 0.009) {
        const m = trimOverpaidInvoice(inv, take);
        if (m) transferMethod = m;
        sourceRefs.push(inv.invoiceNumber);
        remainingToTrim = round2(remainingToTrim - take);
      }
    }

    // Apply transferred amount oldest-first to pending invoices
    let remainingToApply = transferAmount;
    const refLabel = sourceRefs.length > 0 ? sourceRefs.join(', ') : 'Overpayment Credit';

    for (const inv of pending) {
      if (remainingToApply <= 0.009) break;
      const currentBal = round2(Math.max(0, Number(inv.balanceDue) || 0));
      const applyAmt = round2(Math.min(currentBal, remainingToApply));
      if (applyAmt <= 0.009) continue;

      const grandTotal = round2(Number(inv.grandTotal) || 0);
      const newPaid = round2((Number(inv.paidAmount) || 0) + applyAmt);
      const newBal = round2(Math.max(0, currentBal - applyAmt));
      const effDisc = getEffectiveSettlementDiscount(inv);

      inv.paidAmount = newPaid;
      inv.balanceDue = newBal;
      inv.status = computeInvoiceStatus(
        { type: inv.type, grandTotal, paidAmount: newPaid, balanceDue: newBal, dueDate: inv.dueDate },
        effDisc
      );
      inv.payments = [
        ...(inv.payments || []),
        {
          id: `pay-cadj-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          date: todayStr,
          amount: applyAmt,
          method: transferMethod,
          referenceNo: 'CREDIT-ADJ',
          notes: `Credit adjusted from ${refLabel}`,
          recordedBy: recordedBy || 'ADMIN',
        },
      ];
      inv.updatedAt = timestamp;
      remainingToApply = round2(remainingToApply - applyAmt);
    }

    totalAdjustedAmount = round2(totalAdjustedAmount + transferAmount);
    affectedCustomersCount++;
  });

  const nextInvoices = removedInvoiceIdSet.size > 0
    ? working.filter((inv) => !removedInvoiceIdSet.has(inv.id))
    : working;

  return {
    nextInvoices,
    totalAdjustedAmount,
    totalRemovedAmount,
    affectedCustomersCount,
    removedInvoiceIds: Array.from(removedInvoiceIdSet),
  };
}

export function getInvoiceAgingDays(inv: Pick<Invoice, 'type' | 'balanceDue' | 'date' | 'dueDate'>): number {
  if (inv.type === 'QUOTATION' || (Number(inv.balanceDue) || 0) <= 0.01) return 0;
  const refDateStr = inv.dueDate || inv.date;
  if (!refDateStr) return 0;
  const refTime = new Date(refDateStr).getTime();
  if (Number.isNaN(refTime)) return 0;
  const diffDays = Math.floor((Date.now() - refTime) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function getCustomerMaxAgingDays(customerId: string, allInvoices: Invoice[]): number {
  return (allInvoices || [])
    .filter((inv) => inv.customerId === customerId && inv.type !== 'QUOTATION' && (Number(inv.balanceDue) || 0) > 0.01)
    .reduce((max, inv) => Math.max(max, getInvoiceAgingDays(inv)), 0);
}

export function findRecentDuplicatePayment(
  inv: Invoice,
  amount: number,
  windowDays: number = 7
): { date: string; amount: number; method: string; referenceNo?: string } | null {
  const target = round2(Number(amount) || 0);
  if (target <= 0 || !Array.isArray(inv.payments)) return null;
  const now = Date.now();
  const maxMs = windowDays * 24 * 60 * 60 * 1000;
  for (const p of inv.payments) {
    if (Math.abs(round2(Number(p.amount) || 0) - target) > 0.01) continue;
    const pTime = new Date(p.date || 0).getTime();
    if (!Number.isNaN(pTime) && Math.abs(now - pTime) <= maxMs) {
      return { date: p.date, amount: round2(p.amount), method: p.method, referenceNo: p.referenceNo };
    }
  }
  return null;
}

export interface LumpSumAllocationLine {
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  currentBalance: number;
  cashApplied: number;
  discountApplied: number;
  remainingAfter: number;
}

export interface LumpSumAllocationPreview {
  lines: LumpSumAllocationLine[];
  totalAppliedCash: number;
  totalAppliedDiscount: number;
  unappliedAdvance: number;
}

export function allocateLumpSumPayment(
  customerId: string,
  allInvoices: Invoice[],
  cashAmount: number,
  discountAmount: number = 0
): LumpSumAllocationPreview {
  const pending = (allInvoices || [])
    .filter(
      (inv) =>
        inv.customerId === customerId &&
        inv.type !== 'QUOTATION' &&
        (Number(inv.balanceDue) || 0) > 0.01
    )
    .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

  let remainingCash = round2(Math.max(0, Number(cashAmount) || 0));
  let remainingDiscount = round2(Math.max(0, Number(discountAmount) || 0));
  const lines: LumpSumAllocationLine[] = [];

  for (const inv of pending) {
    if (remainingCash <= 0.009 && remainingDiscount <= 0.009) break;
    const bal = round2(Math.max(0, Number(inv.balanceDue) || 0));
    const cashApplied = round2(Math.min(bal, remainingCash));
    const leftAfterCash = round2(Math.max(0, bal - cashApplied));
    const discountApplied = round2(Math.min(leftAfterCash, remainingDiscount));
    remainingCash = round2(remainingCash - cashApplied);
    remainingDiscount = round2(remainingDiscount - discountApplied);
    const remainingAfter = round2(Math.max(0, bal - cashApplied - discountApplied));

    if (cashApplied > 0.009 || discountApplied > 0.009) {
      lines.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        date: inv.date || '',
        currentBalance: bal,
        cashApplied,
        discountApplied,
        remainingAfter,
      });
    }
  }

  return {
    lines,
    totalAppliedCash: round2(lines.reduce((s, l) => s + l.cashApplied, 0)),
    totalAppliedDiscount: round2(lines.reduce((s, l) => s + l.discountApplied, 0)),
    unappliedAdvance: remainingCash,
  };
}

export interface DuplicateCustomerGroup {
  key: string;
  reason: 'SAME_PHONE' | 'SIMILAR_NAME';
  detail: string;
  customers: Array<{
    customer: Customer;
    invoiceCount: number;
    totalInvoiced: number;
    totalPaid: number;
    balanceDue: number;
  }>;
}

const GENERIC_NAME_WORDS = new Set([
  'sahb', 'sahib', 'sb', 'bhai', 'installer', 'engineer', 'engr', 'pedo',
  'solar', 'company', 'market', 'shop', 'ustad', 'haji', 'khan', 'ali',
  'muhammad', 'mohammad', 'mr', 'client', 'customer', 'contractor', 'electrician',
]);

function getSignificantTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !GENERIC_NAME_WORDS.has(w));
}

function getPhoneTail(phone?: string): string {
  const digits = normalizePhone(phone);
  return digits.length >= 7 ? digits.slice(-7) : '';
}

export function findDuplicateCustomers(
  customers: Customer[] = [],
  invoices: Invoice[] = [],
  dismissedPairKeys: string[] = []
): DuplicateCustomerGroup[] {
  const dismissedSet = new Set(dismissedPairKeys);
  const commercial = (invoices || []).filter((i) => i.type !== 'QUOTATION');

  const statsMap = new Map<
    string,
    { invoiceCount: number; totalInvoiced: number; totalPaid: number; balanceDue: number }
  >();
  customers.forEach((c) => {
    const cInvs = commercial.filter((i) => i.customerId === c.id);
    statsMap.set(c.id, {
      invoiceCount: cInvs.length,
      totalInvoiced: round2(cInvs.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)),
      totalPaid: round2(cInvs.reduce((s, i) => s + (Number(i.paidAmount) || 0), 0)),
      balanceDue: round2(cInvs.reduce((s, i) => s + (Number(i.balanceDue) || 0), 0)),
    });
  });

  // Union-Find for clean grouping without overlapping duplicate cards
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  const pairReason = new Map<string, { reason: 'SAME_PHONE' | 'SIMILAR_NAME'; detail: string }>();
  const phoneMap = new Map<string, string[]>();

  for (const c of customers) {
    const tail = getPhoneTail(c.phone || c.whatsapp);
    if (tail) {
      const list = phoneMap.get(tail) || [];
      list.push(c.id);
      phoneMap.set(tail, list);
    }
  }

  phoneMap.forEach((ids, tail) => {
    if (ids.length < 2) return;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = [ids[i], ids[j]].sort().join('::');
        if (dismissedSet.has(key)) continue;
        union(ids[i], ids[j]);
        pairReason.set(key, { reason: 'SAME_PHONE', detail: `Matching phone ending in ${tail}` });
      }
    }
  });

  // Compare cleaned names for prefix/exact/core token overlap (e.g. "Ismail" vs "Ismail Installer")
  for (let i = 0; i < customers.length; i++) {
    const a = customers[i];
    const normA = normalizeName(a.name).replace(/[^a-z0-9\s]/g, '').trim();
    if (normA.length < 4) continue;
    const tokensA = getSignificantTokens(a.name);

    for (let j = i + 1; j < customers.length; j++) {
      const b = customers[j];
      const key = [a.id, b.id].sort().join('::');
      if (dismissedSet.has(key) || pairReason.has(key)) continue;
      const normB = normalizeName(b.name).replace(/[^a-z0-9\s]/g, '').trim();
      if (normB.length < 4) continue;

      const isExact = normA === normB;
      const isPrefixMatch =
        (normA.startsWith(normB + ' ') || normB.startsWith(normA + ' ')) &&
        Math.min(normA.length, normB.length) >= 4;
      const tokensB = getSignificantTokens(b.name);
      const sharedTokens = tokensA.filter((t) => tokensB.includes(t));
      const sameSignificantFirst =
        tokensA.length > 0 &&
        tokensB.length > 0 &&
        tokensA[0] === tokensB[0] &&
        tokensA[0].length >= 5 &&
        sharedTokens.length >= 1;

      if (isExact || isPrefixMatch || sameSignificantFirst) {
        union(a.id, b.id);
        pairReason.set(key, {
          reason: 'SIMILAR_NAME',
          detail: isExact
            ? 'Identical client name'
            : `Similar name (“${sharedTokens[0] || (normA.length < normB.length ? a.name : b.name)}”)`,
        });
      }
    }
  }

  const groupMap = new Map<string, string[]>();
  const touchedIds = new Set<string>();
  pairReason.forEach((_val, key) => {
    const [a, b] = key.split('::');
    touchedIds.add(a);
    touchedIds.add(b);
  });

  touchedIds.forEach((id) => {
    const root = find(id);
    const list = groupMap.get(root) || [];
    list.push(id);
    groupMap.set(root, list);
  });

  const custById = new Map(customers.map((c) => [c.id, c]));
  const groups: DuplicateCustomerGroup[] = [];

  groupMap.forEach((ids, root) => {
    if (ids.length < 2) return;
    let reason: 'SAME_PHONE' | 'SIMILAR_NAME' = 'SIMILAR_NAME';
    let detail = 'Similar client name';
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = [ids[i], ids[j]].sort().join('::');
        const info = pairReason.get(key);
        if (info) {
          if (info.reason === 'SAME_PHONE') {
            reason = 'SAME_PHONE';
            detail = info.detail;
            break;
          }
          detail = info.detail;
        }
      }
      if (reason === 'SAME_PHONE') break;
    }

    groups.push({
      key: ids.slice().sort().join('::') || root,
      reason,
      detail,
      customers: ids
        .map((id) => {
          const customer = custById.get(id)!;
          const st = statsMap.get(id) || {
            invoiceCount: 0,
            totalInvoiced: 0,
            totalPaid: 0,
            balanceDue: 0,
          };
          return { customer, ...st };
        })
        .filter((x) => Boolean(x.customer))
        .sort((a, b) => b.invoiceCount - a.invoiceCount || b.totalInvoiced - a.totalInvoiced),
    });
  });

  return groups.sort((a, b) => (a.reason === 'SAME_PHONE' ? -1 : 1) - (b.reason === 'SAME_PHONE' ? -1 : 1));
}
