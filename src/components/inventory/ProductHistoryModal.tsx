import React, { useMemo, useState } from 'react';
import {
  History,
  Layers,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Search,
  Calendar,
  FileText,
  Package,
  Users,
  TrendingUp,
} from 'lucide-react';
import {
  Invoice,
  PaymentStatus,
  ProductItem,
  PurchaseOrder,
  ShopSettings,
  StockMovement,
} from '../../types/solar';
import { Modal } from '../common/Modal';
import { Badge } from '../common/Badge';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { getCategoryLabel } from '../../utils/categories';
import {
  buildProductBatchHistory,
  buildProductMovements,
  buildProductSalesHistory,
  downloadProductHistoryCsv,
} from '../../utils/productHistory';

interface ProductHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductItem | null;
  invoices: Invoice[];
  purchaseOrders: PurchaseOrder[];
  stockMovements: StockMovement[];
  settings: ShopSettings;
  isPartner?: boolean;
  onViewInvoice?: (invoice: Invoice) => void;
}

export const ProductHistoryModal: React.FC<ProductHistoryModalProps> = ({
  isOpen,
  onClose,
  product,
  invoices,
  purchaseOrders,
  stockMovements,
  settings,
  isPartner = false,
  onViewInvoice,
}) => {
  const [activeTab, setActiveTab] = useState<'SALES' | 'BATCHES' | 'MOVEMENTS'>('SALES');
  const [searchTerm, setSearchTerm] = useState('');
  const [datePreset, setDatePreset] = useState<'ALL' | 'MONTH' | 'QUARTER' | 'CUSTOM'>('ALL');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const today = new Date();
  const startOfMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
  const qDate = new Date(today.getFullYear(), today.getMonth() - 2, 1);
  const startOfQuarter = `${qDate.getFullYear()}-${String(qDate.getMonth() + 1).padStart(2, '0')}-01`;

  const filterStart =
    datePreset === 'MONTH'
      ? startOfMonth
      : datePreset === 'QUARTER'
        ? startOfQuarter
        : datePreset === 'CUSTOM'
          ? customStart
          : undefined;
  const filterEnd = datePreset === 'CUSTOM' ? customEnd : undefined;

  // All-time sales for accurate FIFO batch allocation
  const allSales = useMemo(
    () => (product ? buildProductSalesHistory(product, invoices) : []),
    [product, invoices]
  );

  // Date-filtered sales for the Sales History tab
  const dateFilteredSales = useMemo(
    () => (product ? buildProductSalesHistory(product, invoices, filterStart, filterEnd) : []),
    [product, invoices, filterStart, filterEnd]
  );

  const visibleSales = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return dateFilteredSales;
    return dateFilteredSales.filter(
      (r) =>
        r.customerName.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        (r.customerPhone || '').toLowerCase().includes(q) ||
        (r.customerCity || '').toLowerCase().includes(q) ||
        (r.serialNumbers || '').toLowerCase().includes(q)
    );
  }, [dateFilteredSales, searchTerm]);

  const batches = useMemo(
    () =>
      product
        ? buildProductBatchHistory(product, purchaseOrders, stockMovements, allSales)
        : [],
    [product, purchaseOrders, stockMovements, allSales]
  );

  const movements = useMemo(
    () => (product ? buildProductMovements(product, stockMovements) : []),
    [product, stockMovements]
  );

  const allTimeStats = useMemo(() => {
    const qtySold = Math.round(allSales.reduce((s, r) => s + r.quantity, 0) * 100) / 100;
    const revenue = Math.round(allSales.reduce((s, r) => s + r.lineTotal, 0) * 100) / 100;
    const cost = Math.round(allSales.reduce((s, r) => s + r.lineCost, 0) * 100) / 100;
    const profit = Math.round((revenue - cost) * 100) / 100;
    const uniqueCustomers = new Set(allSales.map((r) => r.customerId || r.customerName.toLowerCase())).size;
    const uniqueInvoices = new Set(allSales.map((r) => r.invoiceId)).size;
    const avgPrice = qtySold > 0 ? Math.round((revenue / qtySold) * 100) / 100 : 0;
    return { qtySold, revenue, cost, profit, uniqueCustomers, uniqueInvoices, avgPrice };
  }, [allSales]);

  const visibleTotals = useMemo(() => {
    const qty = Math.round(visibleSales.reduce((s, r) => s + r.quantity, 0) * 100) / 100;
    const total = Math.round(visibleSales.reduce((s, r) => s + r.lineTotal, 0) * 100) / 100;
    const profit = Math.round(visibleSales.reduce((s, r) => s + r.lineProfit, 0) * 100) / 100;
    return { qty, total, profit };
  }, [visibleSales]);

  if (!product) return null;

  const totalBatchIn = Math.round(
    batches
      .filter((b) => b.source !== 'OPENING_UNBATCHED')
      .reduce((s, b) => s + b.qtyIn, 0) * 100
  ) / 100;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${product.name}`}
      subtitle={`${product.brand || 'Solar Hardware'} • SKU: ${product.code} • ${getCategoryLabel(product.category)}`}
      maxWidth="5xl"
    >
      <div className="space-y-4 text-xs">
        {/* Top KPI Strip */}
        <div className={`grid grid-cols-2 gap-2.5 ${isPartner ? 'sm:grid-cols-3' : 'sm:grid-cols-4'}`}>
          <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-blue-800">
              <span>Total Qty Sold</span>
              <Package className="h-3.5 w-3.5 text-blue-600" />
            </div>
            <p className="mt-1 text-lg font-black font-mono text-blue-950">
              {allTimeStats.qtySold} {product.unit}
            </p>
            <p className="text-[10px] text-blue-700 mt-0.5 flex items-center gap-1">
              <Users className="h-3 w-3" />
              {allTimeStats.uniqueCustomers} buyer{allTimeStats.uniqueCustomers === 1 ? '' : 's'} • {allTimeStats.uniqueInvoices} invoice{allTimeStats.uniqueInvoices === 1 ? '' : 's'}
            </p>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              <span>Total Sales Revenue</span>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="mt-1 text-lg font-black font-mono text-emerald-900">
              {formatCurrency(allTimeStats.revenue, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[10px] text-emerald-700 mt-0.5 font-mono">
              Avg: {formatCurrency(allTimeStats.avgPrice, settings.currency, settings.currencyPosition)} / {product.unit}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-600">
              <span>Current Stock</span>
              <Layers className="h-3.5 w-3.5 text-slate-500" />
            </div>
            <p className="mt-1 text-lg font-black font-mono text-slate-900">
              {Number(product.stockQty) || 0} {product.unit}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
              {totalBatchIn > 0
                ? `${totalBatchIn} ${product.unit} in recorded batches`
                : 'No PO / Stock-In batch yet'}
            </p>
          </div>

          {!isPartner && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-800">
                <span>Est. Gross Profit</span>
                <TrendingUp className="h-3.5 w-3.5 text-amber-600" />
              </div>
              <p className={`mt-1 text-lg font-black font-mono ${allTimeStats.profit >= 0 ? 'text-amber-950' : 'text-rose-700'}`}>
                {formatCurrency(allTimeStats.profit, settings.currency, settings.currencyPosition)}
              </p>
              <p className="text-[10px] text-amber-800 mt-0.5 font-mono">
                Cost: {formatCurrency(allTimeStats.cost, settings.currency, settings.currencyPosition)}
              </p>
            </div>
          )}
        </div>

        {/* Tabs & CSV Export Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('SALES')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-colors cursor-pointer ${
                activeTab === 'SALES'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Sales History</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${activeTab === 'SALES' ? 'bg-slate-700 text-white' : 'bg-white text-slate-700'}`}>
                {allSales.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('BATCHES')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-colors cursor-pointer ${
                activeTab === 'BATCHES'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Batch-Wise Allocation</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${activeTab === 'BATCHES' ? 'bg-amber-600 text-white' : 'bg-white text-slate-700'}`}>
                {batches.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('MOVEMENTS')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-colors cursor-pointer ${
                activeTab === 'MOVEMENTS'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Stock Movements</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${activeTab === 'MOVEMENTS' ? 'bg-blue-700 text-white' : 'bg-white text-slate-700'}`}>
                {movements.length}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => downloadProductHistoryCsv(product, allSales, batches, settings, isPartner)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 transition-colors cursor-pointer shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            <span>Export CSV</span>
          </button>
        </div>

        {/* TAB 1: SALES HISTORY (WHO BOUGHT) */}
        {activeTab === 'SALES' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter by customer name, phone, invoice #, city, serial #..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-slate-400 mr-0.5" />
                {(
                  [
                    { id: 'ALL', label: 'All Time' },
                    { id: 'MONTH', label: 'This Month' },
                    { id: 'QUARTER', label: 'Last 3 Mo' },
                    { id: 'CUSTOM', label: 'Custom' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDatePreset(opt.id)}
                    className={`rounded px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      datePreset === opt.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {datePreset === 'CUSTOM' && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                <label className="text-[11px] font-semibold text-slate-600">From:</label>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
                <label className="text-[11px] font-semibold text-slate-600">To:</label>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
              </div>
            )}

            {visibleSales.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
                <FileText className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                <p className="font-bold text-slate-700">No sales recorded for this product</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {searchTerm || datePreset !== 'ALL'
                    ? 'Try clearing your search or date filter.'
                    : 'Commercial invoice sales for this SKU will automatically appear here (quotations are excluded).'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Invoice #</th>
                      <th className="py-2 px-3">Sold To (Customer)</th>
                      <th className="py-2 px-3 text-center">Qty Sold</th>
                      <th className="py-2 px-3 text-right">Unit Price</th>
                      <th className="py-2 px-3 text-right">Line Total</th>
                      {!isPartner && <th className="py-2 px-3 text-right">Est. Profit</th>}
                      <th className="py-2 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleSales.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 whitespace-nowrap text-slate-700">
                          {formatDate(row.date)}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {onViewInvoice ? (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onViewInvoice(row.invoiceRef);
                              }}
                              className="font-bold text-amber-700 hover:underline font-mono cursor-pointer"
                              title="Open Invoice Print View"
                            >
                              {row.invoiceNumber}
                            </button>
                          ) : (
                            <span className="font-bold text-slate-900 font-mono">{row.invoiceNumber}</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <p className="font-bold text-slate-900">{row.customerName}</p>
                          <p className="text-[10px] text-slate-500">
                            {row.customerPhone || 'No phone'}
                            {row.customerCity ? ` • ${row.customerCity}` : ''}
                          </p>
                          {row.serialNumbers && (
                            <p className="mt-0.5 inline-block rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 text-[9px] font-mono font-bold text-indigo-800">
                              S/N: {row.serialNumbers}
                            </p>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-blue-800 whitespace-nowrap">
                          {row.quantity} {row.unit}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-700 whitespace-nowrap">
                          {formatCurrency(row.unitPrice, settings.currency, settings.currencyPosition)}
                          {row.discountPercent > 0 && (
                            <p className="text-[9px] text-amber-700">-{row.discountPercent}% disc</p>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(row.lineTotal, settings.currency, settings.currencyPosition)}
                        </td>
                        {!isPartner && (
                          <td
                            className={`py-2 px-3 text-right font-mono font-bold whitespace-nowrap ${
                              row.lineProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatCurrency(row.lineProfit, settings.currency, settings.currencyPosition)}
                          </td>
                        )}
                        <td className="py-2 px-3 text-center">
                          <Badge status={row.status as PaymentStatus} size="sm" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                    <tr>
                      <td colSpan={3} className="py-2 px-3">
                        Total ({visibleSales.length} sale line{visibleSales.length === 1 ? '' : 's'})
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-blue-900">
                        {visibleTotals.qty} {product.unit}
                      </td>
                      <td></td>
                      <td className="py-2 px-3 text-right font-mono">
                        {formatCurrency(visibleTotals.total, settings.currency, settings.currencyPosition)}
                      </td>
                      {!isPartner && (
                        <td className="py-2 px-3 text-right font-mono text-emerald-800">
                          {formatCurrency(visibleTotals.profit, settings.currency, settings.currencyPosition)}
                        </td>
                      )}
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: BATCH-WISE ALLOCATION (FIFO) */}
        {activeTab === 'BATCHES' && (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950">
              Sales are matched <strong>oldest batch first (FIFO)</strong> against your received Purchase Orders and Stock-In barcode scans. Sales made before any batch was logged appear under <strong>Opening / Unbatched Stock</strong> so totals always match 100%.
            </div>

            {batches.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
                <Layers className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                <p className="font-bold text-slate-700">No batches or sales recorded yet</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Receive a Purchase Order or scan Stock-In with a batch/lot number to track batch-by-batch sales.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {batches.map((batch) => {
                  const pctSold = batch.qtyIn > 0 ? Math.min(100, Math.round((batch.qtySold / batch.qtyIn) * 100)) : 0;
                  const isUnbatched = batch.source === 'OPENING_UNBATCHED';

                  return (
                    <div
                      key={batch.batchId}
                      className={`rounded-lg border overflow-hidden ${
                        isUnbatched ? 'border-slate-300 bg-slate-50/60' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border-b border-slate-200">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{batch.batchLabel}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                isUnbatched
                                  ? 'bg-slate-200 text-slate-700'
                                  : batch.source === 'PURCHASE_ORDER'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {isUnbatched
                                ? 'Opening Stock'
                                : batch.source === 'PURCHASE_ORDER'
                                  ? 'Purchase Order'
                                  : 'Stock-In Scan'}
                            </span>
                            {batch.date && (
                              <span className="text-[10px] text-slate-500">{formatDate(batch.date)}</span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-600 mt-0.5">
                            {batch.supplierName}
                            {!isPartner && batch.unitCost > 0 && (
                              <>
                                {' '}
                                • Unit Cost:{' '}
                                <strong className="font-mono">
                                  {formatCurrency(batch.unitCost, settings.currency, settings.currencyPosition)}
                                </strong>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
                          {!isUnbatched && (
                            <span className="text-slate-600">
                              In: <strong className="text-slate-900">{batch.qtyIn}</strong>
                            </span>
                          )}
                          <span className="text-blue-700">
                            Sold: <strong>{batch.qtySold}</strong>
                          </span>
                          {!isUnbatched && (
                            <span className={batch.qtyRemaining > 0 ? 'text-emerald-700' : 'text-slate-400'}>
                              Left: <strong>{batch.qtyRemaining}</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {!isUnbatched && (
                        <div className="px-3.5 py-1.5 bg-white border-b border-slate-100 flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${pctSold >= 100 ? 'bg-slate-400' : 'bg-blue-600'}`}
                              style={{ width: `${pctSold}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-semibold text-slate-500 font-mono">
                            {pctSold}% sold
                          </span>
                        </div>
                      )}

                      {batch.allocations.length === 0 ? (
                        <div className="px-3.5 py-3 text-[11px] text-slate-500 italic">
                          No units sold from this batch yet ({batch.qtyRemaining} {product.unit} available).
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-slate-50/70 text-[9px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                              <tr>
                                <th className="py-1.5 px-3">Date Sold</th>
                                <th className="py-1.5 px-3">Invoice #</th>
                                <th className="py-1.5 px-3">Customer</th>
                                <th className="py-1.5 px-3 text-center">Qty From Batch</th>
                                <th className="py-1.5 px-3 text-right">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {batch.allocations.map((alloc) => (
                                <tr key={`${batch.batchId}-${alloc.saleId}`} className="hover:bg-slate-50/80">
                                  <td className="py-1.5 px-3 whitespace-nowrap text-slate-600">
                                    {formatDate(alloc.date)}
                                  </td>
                                  <td className="py-1.5 px-3 whitespace-nowrap">
                                    {onViewInvoice ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onClose();
                                          onViewInvoice(alloc.invoiceRef);
                                        }}
                                        className="font-mono font-bold text-amber-700 hover:underline cursor-pointer"
                                      >
                                        {alloc.invoiceNumber}
                                      </button>
                                    ) : (
                                      <span className="font-mono font-bold text-slate-900">{alloc.invoiceNumber}</span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-3">
                                    <span className="font-semibold text-slate-900">{alloc.customerName}</span>
                                    {alloc.customerPhone && (
                                      <span className="text-slate-500 ml-1.5">({alloc.customerPhone})</span>
                                    )}
                                    {alloc.serialNumbers && (
                                      <span className="ml-1.5 rounded bg-indigo-50 border border-indigo-200 px-1 py-0.2 text-[9px] font-mono text-indigo-800">
                                        S/N: {alloc.serialNumbers}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-3 text-center font-mono font-bold text-blue-800">
                                    {alloc.qtyFromBatch} {alloc.unit}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-mono font-semibold text-slate-900">
                                    {formatCurrency(alloc.shareTotal, settings.currency, settings.currencyPosition)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: STOCK MOVEMENTS */}
        {activeTab === 'MOVEMENTS' && (
          <div>
            {movements.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
                <History className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                <p className="font-bold text-slate-700">No stock movement scans recorded</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Barcode scans, PO receipts, and automatic invoice stock deductions appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3">Reason / Party</th>
                      <th className="py-2 px-3">Ref / Batch</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Stock After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {movements.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 whitespace-nowrap text-slate-700">{formatDate(m.date)}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              m.type === 'IN'
                                ? 'bg-emerald-100 text-emerald-800'
                                : m.type === 'OUT'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {m.type === 'IN' ? (
                              <ArrowDownLeft className="h-3 w-3" />
                            ) : (
                              <ArrowUpRight className="h-3 w-3" />
                            )}
                            {m.type}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <p className="font-semibold text-slate-900">{m.reason}</p>
                          {(m.customerName || m.supplierName) && (
                            <p className="text-[10px] text-slate-500">
                              {m.customerName || m.supplierName}
                            </p>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-[10px] text-slate-600">
                          {m.referenceNo || '—'}
                          {m.batchOrSerial && (
                            <p className="text-indigo-700 font-bold">Batch: {m.batchOrSerial}</p>
                          )}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono font-bold ${
                            m.type === 'IN' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {m.type === 'IN' ? '+' : '-'}
                          {m.quantity}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-slate-800">
                          {m.newStock}
                        </td>
                      </tr>
                    ))}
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
