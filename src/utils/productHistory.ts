import {
  Invoice,
  ProductItem,
  PurchaseOrder,
  ShopSettings,
  StockMovement,
} from '../types/solar';

const round2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

const toSafeNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const normText = (s?: string): string =>
  (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

export function matchesProduct(
  product: ProductItem,
  itemProductId?: string,
  itemName?: string,
  itemCode?: string
): boolean {
  if (itemProductId && product.id && itemProductId === product.id) return true;
  if (itemCode && product.code && normText(itemCode) === normText(product.code)) return true;
  if (!itemProductId && itemName && product.name) {
    return normText(itemName) === normText(product.name);
  }
  return false;
}

export interface ProductSaleRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerCity?: string;
  status: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPercent: number;
  lineTotal: number;
  unitCost: number;
  lineCost: number;
  lineProfit: number;
  serialNumbers?: string;
  invoiceRef: Invoice;
}

export interface BatchSaleAllocation {
  saleId: string;
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  customerName: string;
  customerPhone: string;
  customerCity?: string;
  qtyFromBatch: number;
  unit: string;
  unitPrice: number;
  shareTotal: number;
  serialNumbers?: string;
  invoiceRef: Invoice;
}

export interface ProductBatchRecord {
  batchId: string;
  batchLabel: string;
  source: 'PURCHASE_ORDER' | 'STOCK_IN' | 'OPENING_UNBATCHED';
  date: string;
  referenceNo?: string;
  supplierName?: string;
  batchOrSerial?: string;
  qtyIn: number;
  unitCost: number;
  qtySold: number;
  qtyRemaining: number;
  allocations: BatchSaleAllocation[];
}

export function buildProductSalesHistory(
  product: ProductItem,
  invoices: Invoice[] = [],
  startDate?: string,
  endDate?: string
): ProductSaleRecord[] {
  const startTs = startDate ? new Date(startDate).setHours(0, 0, 0, 0) : null;
  const endTs = endDate ? new Date(endDate).setHours(23, 59, 59, 999) : null;
  const defaultCost = toSafeNum(product.costPrice);

  const rows: ProductSaleRecord[] = [];

  (invoices || []).forEach((inv) => {
    // Only actual commercial invoices count as sold stock (exclude quotations/estimates)
    if (inv.type === 'QUOTATION') return;
    const invDate = inv.date || (inv.createdAt ? inv.createdAt.split('T')[0] : '');
    const invTs = invDate ? new Date(invDate).getTime() : 0;

    if (startTs !== null && invTs < startTs) return;
    if (endTs !== null && invTs > endTs) return;

    (inv.items || []).forEach((item, idx) => {
      if (item.isManual) return;
      if (!matchesProduct(product, item.productId, item.description)) return;

      const qty = toSafeNum(item.quantity);
      if (qty <= 0) return;

      const unitPrice = toSafeNum(item.unitPrice);
      const discPct = toSafeNum(item.discountPercent);
      const computedTotal = qty * unitPrice * (1 - discPct / 100);
      const lineTotal = round2(
        item.total !== undefined && Number.isFinite(Number(item.total))
          ? Number(item.total)
          : computedTotal
      );
      const unitCost =
        item.costPrice !== undefined && Number.isFinite(Number(item.costPrice)) && Number(item.costPrice) > 0
          ? Number(item.costPrice)
          : defaultCost;
      const lineCost = round2(qty * unitCost);
      const lineProfit = round2(lineTotal - lineCost);

      rows.push({
        id: `${inv.id}::${item.id || idx}`,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        date: invDate,
        createdAt: inv.createdAt || invDate,
        customerId: inv.customerId,
        customerName: inv.customerName || 'Walk-in Customer',
        customerPhone: inv.customerPhone || '',
        customerCity: inv.customerCity,
        status: inv.status,
        quantity: round2(qty),
        unit: item.unit || product.unit || 'Units',
        unitPrice: round2(unitPrice),
        discountPercent: round2(discPct),
        lineTotal,
        unitCost: round2(unitCost),
        lineCost,
        lineProfit,
        serialNumbers: item.serialNumbers?.trim() || undefined,
        invoiceRef: inv,
      });
    });
  });

  // Newest first
  return rows.sort((a, b) => {
    const tA = new Date(a.date || a.createdAt || 0).getTime() || 0;
    const tB = new Date(b.date || b.createdAt || 0).getTime() || 0;
    if (tB !== tA) return tB - tA;
    return (b.invoiceNumber || '').localeCompare(a.invoiceNumber || '');
  });
}

export function buildProductMovements(
  product: ProductItem,
  stockMovements: StockMovement[] = []
): StockMovement[] {
  return (stockMovements || [])
    .filter((m) => matchesProduct(product, m.productId, m.productName, m.productCode))
    .sort((a, b) => (new Date(b.date || 0).getTime() || 0) - (new Date(a.date || 0).getTime() || 0));
}

export function buildProductBatchHistory(
  product: ProductItem,
  purchaseOrders: PurchaseOrder[] = [],
  stockMovements: StockMovement[] = [],
  allSalesRecords: ProductSaleRecord[] = []
): ProductBatchRecord[] {
  const incoming: ProductBatchRecord[] = [];
  const movementPORefs = new Set<string>();

  // 1. Incoming batches from Stock Movements (type === 'IN', excluding invoice restoration noise)
  (stockMovements || []).forEach((m) => {
    if (m.type !== 'IN') return;
    if (!matchesProduct(product, m.productId, m.productName, m.productCode)) return;
    const reasonLower = (m.reason || '').toLowerCase();
    // Skip automatic returns created by deleting/editing an invoice so they don't look like new purchase batches
    if (
      reasonLower.includes('deleted invoice') ||
      reasonLower.includes('restored -') ||
      reasonLower.includes('invoice edit')
    ) {
      return;
    }

    const qty = toSafeNum(m.quantity);
    if (qty <= 0) return;

    if (m.referenceNo) movementPORefs.add(normText(m.referenceNo));

    incoming.push({
      batchId: `mov-${m.id}`,
      batchLabel: m.batchOrSerial
        ? `Batch ${m.batchOrSerial}`
        : m.referenceNo
          ? `Lot ${m.referenceNo}`
          : `Stock-In ${m.date || ''}`.trim(),
      source: 'STOCK_IN',
      date: m.date || '',
      referenceNo: m.referenceNo || undefined,
      supplierName: m.supplierName || m.reason || 'Warehouse Stock-In',
      batchOrSerial: m.batchOrSerial || undefined,
      qtyIn: round2(qty),
      unitCost: round2(toSafeNum(m.unitCost) || toSafeNum(product.costPrice)),
      qtySold: 0,
      qtyRemaining: round2(qty),
      allocations: [],
    });
  });

  // 2. Incoming batches from Received / Partial Purchase Orders
  (purchaseOrders || []).forEach((po) => {
    if (po.status !== 'RECEIVED' && po.status !== 'PARTIAL') return;
    if (po.poNumber && movementPORefs.has(normText(po.poNumber))) return;

    const poDate = po.receivedDate || po.orderDate || po.date || '';
    (po.items || []).forEach((item, idx) => {
      if (!matchesProduct(product, item.productId, item.name || item.description)) return;
      const qty = toSafeNum(item.receivedQty ?? item.quantity);
      if (qty <= 0) return;

      incoming.push({
        batchId: `po-${po.id}-${item.id || idx}`,
        batchLabel: po.poNumber ? `PO Batch ${po.poNumber}` : `PO Lot ${poDate}`,
        source: 'PURCHASE_ORDER',
        date: poDate,
        referenceNo: po.poNumber,
        supplierName: po.supplierName || 'Supplier',
        qtyIn: round2(qty),
        unitCost: round2(toSafeNum(item.unitCost) || toSafeNum(product.costPrice)),
        qtySold: 0,
        qtyRemaining: round2(qty),
        allocations: [],
      });
    });
  });

  // Sort incoming batches oldest-first (FIFO)
  incoming.sort((a, b) => (new Date(a.date || 0).getTime() || 0) - (new Date(b.date || 0).getTime() || 0));

  // Number them nicely for quick reading
  incoming.forEach((b, idx) => {
    if (!b.batchOrSerial) {
      b.batchLabel = b.referenceNo
        ? `Batch #${idx + 1} • ${b.referenceNo}`
        : `Batch #${idx + 1}`;
    } else {
      b.batchLabel = `Batch #${idx + 1} • ${b.batchOrSerial}`;
    }
  });

  // 3. Allocate all commercial sales FIFO (oldest sale → oldest batch)
  const salesAsc = [...allSalesRecords].sort((a, b) => {
    const tA = new Date(a.date || a.createdAt || 0).getTime() || 0;
    const tB = new Date(b.date || b.createdAt || 0).getTime() || 0;
    if (tA !== tB) return tA - tB;
    return (a.invoiceNumber || '').localeCompare(b.invoiceNumber || '');
  });

  const unbatched: ProductBatchRecord = {
    batchId: 'opening-unbatched',
    batchLabel: 'Opening / Unbatched Stock',
    source: 'OPENING_UNBATCHED',
    date: '',
    supplierName: 'Pre-existing warehouse stock (no PO / Stock-In batch recorded)',
    qtyIn: 0,
    unitCost: round2(toSafeNum(product.costPrice)),
    qtySold: 0,
    qtyRemaining: 0,
    allocations: [],
  };

  let batchCursor = 0;

  salesAsc.forEach((sale) => {
    let remainingToAllocate = sale.quantity;
    const perUnitNet = sale.quantity > 0 ? sale.lineTotal / sale.quantity : sale.unitPrice;

    while (remainingToAllocate > 0.0001 && batchCursor < incoming.length) {
      const batch = incoming[batchCursor];
      if (batch.qtyRemaining <= 0.0001) {
        batchCursor += 1;
        continue;
      }

      const take = round2(Math.min(remainingToAllocate, batch.qtyRemaining));
      batch.qtySold = round2(batch.qtySold + take);
      batch.qtyRemaining = round2(Math.max(0, batch.qtyRemaining - take));
      batch.allocations.push({
        saleId: sale.id,
        invoiceId: sale.invoiceId,
        invoiceNumber: sale.invoiceNumber,
        date: sale.date,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
        customerCity: sale.customerCity,
        qtyFromBatch: take,
        unit: sale.unit,
        unitPrice: sale.unitPrice,
        shareTotal: round2(take * perUnitNet),
        serialNumbers: sale.serialNumbers,
        invoiceRef: sale.invoiceRef,
      });

      remainingToAllocate = round2(remainingToAllocate - take);
      if (batch.qtyRemaining <= 0.0001) batchCursor += 1;
    }

    if (remainingToAllocate > 0.0001) {
      unbatched.qtyIn = round2(unbatched.qtyIn + remainingToAllocate);
      unbatched.qtySold = round2(unbatched.qtySold + remainingToAllocate);
      unbatched.allocations.push({
        saleId: sale.id,
        invoiceId: sale.invoiceId,
        invoiceNumber: sale.invoiceNumber,
        date: sale.date,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
        customerCity: sale.customerCity,
        qtyFromBatch: remainingToAllocate,
        unit: sale.unit,
        unitPrice: sale.unitPrice,
        shareTotal: round2(remainingToAllocate * perUnitNet),
        serialNumbers: sale.serialNumbers,
        invoiceRef: sale.invoiceRef,
      });
    }
  });

  const result = [...incoming];
  if (unbatched.allocations.length > 0) {
    result.unshift(unbatched);
  }
  return result;
}

const csvEscape = (v: unknown): string => {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export function downloadProductHistoryCsv(
  product: ProductItem,
  salesRows: ProductSaleRecord[],
  batches: ProductBatchRecord[],
  settings: ShopSettings,
  isPartner: boolean
): void {
  const currency = settings.currency || 'PKR';
  const lines: string[] = [];

  lines.push(`Product History Report - ${csvEscape(product.name)} (${csvEscape(product.code)})`);
  lines.push('');
  lines.push('SALES HISTORY (WHO BOUGHT)');
  lines.push(
    [
      'Date',
      'Invoice #',
      'Customer',
      'Phone',
      'City',
      'Qty Sold',
      'Unit',
      `Unit Price (${currency})`,
      'Discount %',
      `Line Total (${currency})`,
      ...(isPartner ? [] : [`Est. Cost (${currency})`, `Est. Profit (${currency})`]),
      'Status',
      'Serial / Batch #',
    ].join(',')
  );

  salesRows.forEach((r) => {
    lines.push(
      [
        csvEscape(r.date),
        csvEscape(r.invoiceNumber),
        csvEscape(r.customerName),
        csvEscape(r.customerPhone),
        csvEscape(r.customerCity || ''),
        r.quantity,
        csvEscape(r.unit),
        r.unitPrice,
        r.discountPercent,
        r.lineTotal,
        ...(isPartner ? [] : [r.lineCost, r.lineProfit]),
        csvEscape(r.status),
        csvEscape(r.serialNumbers || ''),
      ].join(',')
    );
  });

  lines.push('');
  lines.push('BATCH-WISE ALLOCATION (FIFO)');
  lines.push(
    [
      'Batch',
      'Batch Date',
      'Source',
      'Ref / PO #',
      'Supplier / Notes',
      'Qty In',
      'Qty Sold From Batch',
      'Qty Remaining',
      ...(isPartner ? [] : [`Unit Cost (${currency})`]),
      'Sold Date',
      'Invoice #',
      'Customer',
      'Qty Sold To Customer',
      `Sale Amount (${currency})`,
      'Serial / Batch #',
    ].join(',')
  );

  batches.forEach((b) => {
    if (b.allocations.length === 0) {
      lines.push(
        [
          csvEscape(b.batchLabel),
          csvEscape(b.date),
          csvEscape(b.source),
          csvEscape(b.referenceNo || ''),
          csvEscape(b.supplierName || ''),
          b.qtyIn,
          b.qtySold,
          b.qtyRemaining,
          ...(isPartner ? [] : [b.unitCost]),
          '',
          '',
          '',
          0,
          0,
          csvEscape(b.batchOrSerial || ''),
        ].join(',')
      );
    } else {
      b.allocations.forEach((a) => {
        lines.push(
          [
            csvEscape(b.batchLabel),
            csvEscape(b.date),
            csvEscape(b.source),
            csvEscape(b.referenceNo || ''),
            csvEscape(b.supplierName || ''),
            b.qtyIn,
            b.qtySold,
            b.qtyRemaining,
            ...(isPartner ? [] : [b.unitCost]),
            csvEscape(a.date),
            csvEscape(a.invoiceNumber),
            csvEscape(a.customerName),
            a.qtyFromBatch,
            a.shareTotal,
            csvEscape(a.serialNumbers || b.batchOrSerial || ''),
          ].join(',')
        );
      });
    }
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeCode = (product.code || product.name || 'product').replace(/[^a-zA-Z0-9_-]/g, '_');
  a.href = url;
  a.download = `product_history_${safeCode}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
