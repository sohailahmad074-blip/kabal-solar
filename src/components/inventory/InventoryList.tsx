import React, { useMemo, useState } from 'react';
import { 
  Package, 
  Plus, 
  Search, 
  AlertTriangle, 
  Tag, 
  Edit3, 
  Trash2, 
  Scan,
  Printer,
  History,
  BarChart3,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { Invoice, ProductItem, PurchaseOrder, ShopSettings, StockMovement, UserRole } from '../../types/solar';
import { formatCurrency } from '../../utils/formatters';
import { getAllCategories, getCategoryLabel } from '../../utils/categories';
import { ProductHistoryModal } from './ProductHistoryModal';

const toSafeNum = (val: unknown): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

interface CategoryValuationRow {
  id: string;
  label: string;
  skuCount: number;
  units: number;
  costValue: number;
  retailValue: number;
  lowStockCount: number;
}

interface InventoryListProps {
  products: ProductItem[];
  invoices?: Invoice[];
  purchaseOrders?: PurchaseOrder[];
  stockMovements?: StockMovement[];
  settings: ShopSettings;
  onOpenProductEditor: (product?: ProductItem, prefillCode?: string) => void;
  onDeleteProduct: (id: string) => void;
  onUpdateStock: (id: string, newStock: number) => void;
  onOpenBarcodeScanner?: (mode?: 'STOCK_IN' | 'STOCK_OUT' | 'LOG' | 'LABELS') => void;
  onViewInvoice?: (invoice: Invoice) => void;
  currentRole?: UserRole;
}

export const InventoryList: React.FC<InventoryListProps> = ({
  products,
  invoices = [],
  purchaseOrders = [],
  stockMovements = [],
  settings,
  onOpenProductEditor,
  onDeleteProduct,
  onUpdateStock,
  onOpenBarcodeScanner,
  onViewInvoice,
  currentRole = 'OWNER',
}) => {
  const isPartner = currentRole === 'PARTNER';
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showCategoryBreakdown, setShowCategoryBreakdown] = useState<boolean>(true);
  const [historyProduct, setHistoryProduct] = useState<ProductItem | null>(null);

  // Precompute total qty sold per product in a single pass for instant rendering
  const soldQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!invoices.length || !products.length) return map;

    const idSet = new Set(products.map((p) => p.id));
    const nameToId = new Map<string, string>();
    products.forEach((p) => {
      const key = (p.name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (key && !nameToId.has(key)) nameToId.set(key, p.id);
    });

    invoices.forEach((inv) => {
      if (inv.type === 'QUOTATION') return;
      (inv.items || []).forEach((item) => {
        if (item.isManual) return;
        const qty = toSafeNum(item.quantity);
        if (qty <= 0) return;

        let targetId = '';
        if (item.productId && idSet.has(item.productId)) {
          targetId = item.productId;
        } else if (!item.productId && item.description) {
          const normDesc = item.description.toLowerCase().replace(/\s+/g, ' ').trim();
          targetId = nameToId.get(normDesc) || '';
        }

        if (targetId) {
          map.set(targetId, Math.round(((map.get(targetId) || 0) + qty) * 100) / 100);
        }
      });
    });

    return map;
  }, [products, invoices]);

  const normalizedProducts = useMemo(
    () =>
      (products || []).map((p) => {
        const qty = toSafeNum(p.stockQty);
        const cost = toSafeNum(p.costPrice);
        const sell = toSafeNum(p.sellingPrice);
        const minAlert = toSafeNum(p.minStockAlert);
        const catId = p.category || 'ACCESSORIES';
        const isService = catId === 'SERVICES_LABOR';
        return {
          raw: p,
          catId,
          isService,
          qty,
          cost,
          sell,
          minAlert,
          costVal: isService ? 0 : qty * cost,
          retailVal: isService ? 0 : qty * sell,
          isLow: !isService && qty <= minAlert,
        };
      }),
    [products]
  );

  // Merge categories from settings + any categories actually present on products
  const allCategoryDefs = useMemo(() => {
    const base = getAllCategories(settings);
    const seen = new Set<string>(base.map((c) => c.id));
    normalizedProducts.forEach((item) => {
      if (!seen.has(item.catId)) {
        seen.add(item.catId);
        base.push({
          id: item.catId as ProductItem['category'],
          label: getCategoryLabel(item.catId),
          isCustom: true,
        });
      }
    });
    return base;
  }, [settings, normalizedProducts]);

  // Overall totals across all hardware SKUs (excluding services)
  const totals = useMemo(() => {
    let units = 0;
    let costValue = 0;
    let retailValue = 0;
    let lowStockCount = 0;
    let missingCostCount = 0;

    normalizedProducts.forEach((item) => {
      if (item.isService) return;
      units += item.qty;
      costValue += item.costVal;
      retailValue += item.retailVal;
      if (item.isLow) lowStockCount += 1;
      if (item.qty > 0 && item.cost <= 0) missingCostCount += 1;
    });

    return {
      units: Math.round(units * 100) / 100,
      costValue: Math.round(costValue * 100) / 100,
      retailValue: Math.round(retailValue * 100) / 100,
      lowStockCount,
      missingCostCount,
    };
  }, [normalizedProducts]);

  // Per-category breakdown sorted by value descending (highest-value categories first)
  const categoryBreakdown = useMemo<CategoryValuationRow[]>(() => {
    const map = new Map<string, CategoryValuationRow>();

    allCategoryDefs.forEach((c) => {
      map.set(c.id, {
        id: c.id,
        label: c.label,
        skuCount: 0,
        units: 0,
        costValue: 0,
        retailValue: 0,
        lowStockCount: 0,
      });
    });

    normalizedProducts.forEach((item) => {
      const existing =
        map.get(item.catId) || {
          id: item.catId,
          label: getCategoryLabel(item.catId),
          skuCount: 0,
          units: 0,
          costValue: 0,
          retailValue: 0,
          lowStockCount: 0,
        };
      existing.skuCount += 1;
      if (!item.isService) {
        existing.units += item.qty;
        existing.costValue += item.costVal;
        existing.retailValue += item.retailVal;
        if (item.isLow) existing.lowStockCount += 1;
      }
      map.set(item.catId, existing);
    });

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        units: Math.round(row.units * 100) / 100,
        costValue: Math.round(row.costValue * 100) / 100,
        retailValue: Math.round(row.retailValue * 100) / 100,
      }))
      .sort((a, b) => {
        const valA = isPartner ? a.retailValue : a.costValue || a.retailValue;
        const valB = isPartner ? b.retailValue : b.costValue || b.retailValue;
        if (valB !== valA) return valB - valA;
        return b.skuCount - a.skuCount;
      });
  }, [allCategoryDefs, normalizedProducts, isPartner]);

  const categoryBreakdownMap = useMemo(() => {
    const map = new Map<string, CategoryValuationRow>();
    categoryBreakdown.forEach((row) => map.set(row.id, row));
    return map;
  }, [categoryBreakdown]);

  const activeCategoryRows = categoryBreakdown.filter(
    (c) => c.id !== 'SERVICES_LABOR' && (c.skuCount > 0 || c.costValue > 0 || c.retailValue > 0)
  );

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return normalizedProducts.filter((item) => {
      const p = item.raw;
      const matchesSearch =
        !term ||
        (p.name || '').toLowerCase().includes(term) ||
        (p.brand || '').toLowerCase().includes(term) ||
        (p.code || '').toLowerCase().includes(term) ||
        (p.barcode && p.barcode.toLowerCase().includes(term)) ||
        (p.specs || '').toLowerCase().includes(term);

      const matchesCategory = categoryFilter === 'ALL' || item.catId === categoryFilter;
      return matchesSearch && matchesCategory;
    });
  }, [normalizedProducts, searchTerm, categoryFilter]);

  const filteredTotals = useMemo(() => {
    let units = 0;
    let costValue = 0;
    let retailValue = 0;
    filteredItems.forEach((item) => {
      if (item.isService) return;
      units += item.qty;
      costValue += item.costVal;
      retailValue += item.retailVal;
    });
    return {
      units: Math.round(units * 100) / 100,
      costValue: Math.round(costValue * 100) / 100,
      retailValue: Math.round(retailValue * 100) / 100,
    };
  }, [filteredItems]);

  const isFiltered = categoryFilter !== 'ALL' || searchTerm.trim().length > 0;
  const activeFilterLabel =
    categoryFilter === 'ALL' ? 'Filtered Items' : getCategoryLabel(categoryFilter);

  const categoryFilterList = [
    { id: 'ALL', label: 'All Equipment', skuCount: products.length, value: isPartner ? totals.retailValue : totals.costValue },
    ...allCategoryDefs.map((c) => {
      const stats = categoryBreakdownMap.get(c.id);
      return {
        id: c.id,
        label: c.label,
        skuCount: stats?.skuCount || 0,
        value: isPartner ? stats?.retailValue || 0 : stats?.costValue || 0,
      };
    }),
  ];

  const shareBase = isPartner ? totals.retailValue : totals.costValue || totals.retailValue;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl flex items-center gap-2">
            <span>Solar Equipment & Warehouse Inventory</span>
          </h1>
          <p className="text-xs text-slate-500">
            Scan material barcodes to Add stock or Dispatch equipment for solar projects.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenBarcodeScanner && (
            <>
              {/* Scan Barcode Hub Action */}
              <button
                type="button"
                onClick={() => onOpenBarcodeScanner('STOCK_IN')}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 transition-colors cursor-pointer"
                title="Scan Barcodes to Receive or Dispatch Material"
              >
                <Scan className="h-4 w-4" />
                <span>📷 Scan Barcode (In / Out)</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenBarcodeScanner('LABELS')}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
                title="Print Code-128 Barcode Stickers"
              >
                <Printer className="h-3.5 w-3.5 text-slate-500" />
                <span>Print Labels</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenBarcodeScanner('LOG')}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
                title="View All Scan Logs & History"
              >
                <History className="h-3.5 w-3.5 text-blue-600" />
                <span>Scan Logs</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onOpenProductEditor()}
            className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-900 shadow-xs hover:bg-amber-500 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>+ Add Solar SKU</span>
          </button>
        </div>
      </div>

      {/* Stats row */}
      <div className={`grid grid-cols-1 gap-3 ${isPartner ? 'sm:grid-cols-3' : 'sm:grid-cols-4'}`}>
        {!isPartner && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Total Stock Value (Cost)
            </p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 font-mono">
              {formatCurrency(totals.costValue, settings.currency, settings.currencyPosition)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isFiltered ? (
                <>
                  {activeFilterLabel}:{' '}
                  <strong className="text-slate-800 font-mono">
                    {formatCurrency(filteredTotals.costValue, settings.currency, settings.currencyPosition)}
                  </strong>
                </>
              ) : (
                `Warehouse hardware (${activeCategoryRows.length} categories)`
              )}
            </p>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
            Total Stock Value (Retail)
          </p>
          <p className="mt-0.5 text-xl font-bold text-emerald-700 font-mono">
            {formatCurrency(totals.retailValue, settings.currency, settings.currencyPosition)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isFiltered ? (
              <>
                {activeFilterLabel}:{' '}
                <strong className="text-emerald-800 font-mono">
                  {formatCurrency(filteredTotals.retailValue, settings.currency, settings.currencyPosition)}
                </strong>
              </>
            ) : !isPartner ? (
              `Est. margin: ${formatCurrency(totals.retailValue - totals.costValue, settings.currency, settings.currencyPosition)}`
            ) : (
              'Expected sales turnover'
            )}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Hardware Units in Stock</p>
          <p className="mt-0.5 text-xl font-bold text-slate-900 font-mono">{totals.units} Units</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isFiltered ? `${filteredTotals.units} units in ${filteredItems.length} SKUs` : `${products.length} registered SKUs`}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Low Stock Alerts</p>
          <p className="mt-0.5 text-xl font-bold text-amber-700 font-mono">{totals.lowStockCount} Items</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {!isPartner && totals.missingCostCount > 0
              ? `${totals.missingCostCount} in-stock SKU${totals.missingCostCount > 1 ? 's' : ''} missing cost price`
              : 'Below reorder threshold'}
          </p>
        </div>
      </div>

      {/* Category-Wise Stock Valuation Breakdown */}
      {activeCategoryRows.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCategoryBreakdown((prev) => !prev)}
            className="w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100/80 border-b border-slate-200 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-amber-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900">
                Stock Value by Category
              </span>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                {activeCategoryRows.length} {activeCategoryRows.length === 1 ? 'Category' : 'Categories'}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              {!isPartner && (
                <span className="font-semibold text-slate-700">
                  Cost:{' '}
                  <strong className="font-mono text-slate-900">
                    {formatCurrency(totals.costValue, settings.currency, settings.currencyPosition)}
                  </strong>
                </span>
              )}
              <span className="font-semibold text-emerald-700">
                Retail:{' '}
                <strong className="font-mono text-emerald-800">
                  {formatCurrency(totals.retailValue, settings.currency, settings.currencyPosition)}
                </strong>
              </span>
              {showCategoryBreakdown ? (
                <ChevronUp className="h-4 w-4 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-500" />
              )}
            </div>
          </button>

          {showCategoryBreakdown && (
            <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {activeCategoryRows.map((cat) => {
                const isSelected = categoryFilter === cat.id;
                const primaryVal = isPartner ? cat.retailValue : cat.costValue || cat.retailValue;
                const sharePct = shareBase > 0 ? Math.min(100, Math.round((primaryVal / shareBase) * 100)) : 0;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(isSelected ? 'ALL' : cat.id)}
                    className={`text-left rounded-lg border p-2.5 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-400 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-amber-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-bold text-slate-900 leading-snug line-clamp-1" title={cat.label}>
                        {cat.label}
                      </p>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 font-mono">
                        {cat.skuCount} SKU{cat.skuCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="mt-1.5 space-y-0.5">
                      {!isPartner && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500">Cost</span>
                          <span className="font-bold text-slate-900 font-mono">
                            {formatCurrency(cat.costValue, settings.currency, settings.currencyPosition)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Retail</span>
                        <span className="font-bold text-emerald-700 font-mono">
                          {formatCurrency(cat.retailValue, settings.currency, settings.currencyPosition)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isSelected ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${sharePct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                      <span className="font-mono">{cat.units} units</span>
                      <span className="font-semibold">{sharePct}% of stock</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Category Pills Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {categoryFilterList.map((cat) => {
          const isActive = categoryFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? 'bg-amber-400 text-slate-900 font-bold shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Tag className="h-3 w-3 shrink-0" />
              <span>{cat.label}</span>
              <span className={`text-[10px] font-mono px-1 rounded ${isActive ? 'bg-amber-500/50 text-slate-950' : 'bg-slate-100 text-slate-600'}`}>
                {cat.skuCount}
              </span>
              {cat.id !== 'SERVICES_LABOR' && cat.value > 0 && (
                <span className={`text-[10px] font-mono ${isActive ? 'text-slate-900 font-bold' : 'text-emerald-700 font-semibold'}`}>
                  {formatCurrency(cat.value, settings.currency, settings.currencyPosition)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search Input Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-slate-200 bg-white p-2.5 shadow-xs">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search equipment by name, brand, model, SKU code..."
            className="w-full rounded border border-slate-200 bg-slate-50 pl-8 pr-3 py-1 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500 focus:outline-none"
          />
        </div>
        {isFiltered && (
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setCategoryFilter('ALL');
            }}
            className="shrink-0 rounded border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Product Table */}
      <div className="rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Package className="h-10 w-10 text-slate-300 mb-2" />
            <p className="text-xs font-bold text-slate-700">No solar items found</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Click "+ Add Solar SKU" to create catalog hardware.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Equipment SKU & Brand</th>
                  <th className="py-2.5 px-3">Category</th>
                  {!isPartner && <th className="py-2.5 px-3 text-right">Cost Price</th>}
                  <th className="py-2.5 px-3 text-right">Selling Price</th>
                  <th className="py-2.5 px-3 text-center">Stock / Reorder</th>
                  <th className="py-2.5 px-3 text-right">Stock Value</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item) => {
                  const p = item.raw;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Name & Brand */}
                      <td className="py-2 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setHistoryProduct(p)}
                            className="font-bold text-slate-900 hover:text-blue-700 hover:underline text-left cursor-pointer"
                            title="View sales & batch-wise history for this product"
                          >
                            {p.name}
                          </button>
                          {(soldQtyMap.get(p.id) || 0) > 0 && (
                            <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.2 text-[9px] font-bold text-blue-800 font-mono">
                              Sold: {soldQtyMap.get(p.id)} {p.unit}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500">
                          {p.brand} • <span className="font-mono">{p.code}</span> {p.specs ? `• ${p.specs}` : ''}
                        </p>
                      </td>

                      {/* Category */}
                      <td className="py-2 px-3">
                        <span className="text-[10px] font-semibold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200">
                          {getCategoryLabel(item.catId)}
                        </span>
                      </td>

                      {/* Cost (Owner Only) */}
                      {!isPartner && (
                        <td className="py-2 px-3 text-right font-medium text-slate-600 font-mono">
                          {formatCurrency(item.cost, settings.currency, settings.currencyPosition)}
                        </td>
                      )}

                      {/* Selling Price */}
                      <td className="py-2 px-3 text-right font-bold text-slate-900 font-mono">
                        {formatCurrency(item.sell, settings.currency, settings.currencyPosition)}
                      </td>

                      {/* Stock Qty Controls */}
                      <td className="py-2 px-3 text-center">
                        {item.isService ? (
                          <span className="text-[10px] text-slate-400">Service SKU</span>
                        ) : (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onUpdateStock(p.id, Math.max(0, item.qty - 1))}
                              className="h-5 w-5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center text-xs font-bold"
                            >
                              -
                            </button>
                            <span className={`font-mono font-bold px-1.5 ${item.isLow ? 'text-rose-600 bg-rose-50 rounded' : 'text-slate-900'}`}>
                              {item.qty} {p.unit}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateStock(p.id, item.qty + 1)}
                              className="h-5 w-5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center text-xs font-bold"
                            >
                              +
                            </button>
                            {item.isLow && (
                              <span title="Low stock alert" className="text-amber-500">
                                <AlertTriangle className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Line Stock Value */}
                      <td className="py-2 px-3 text-right font-mono">
                        {item.isService ? (
                          <span className="text-[10px] text-slate-400">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {!isPartner && (
                              <p className="font-bold text-slate-900">
                                {formatCurrency(item.costVal, settings.currency, settings.currencyPosition)}
                              </p>
                            )}
                            <p className={`${isPartner ? 'font-bold text-emerald-700' : 'text-[10px] text-emerald-700'}`}>
                              {isPartner ? '' : 'Retail: '}
                              {formatCurrency(item.retailVal, settings.currency, settings.currencyPosition)}
                            </p>
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setHistoryProduct(p)}
                            className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-1 text-[10px] font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
                            title="View who bought this product, quantity, date & batch-wise history"
                          >
                            <History className="h-3 w-3 text-blue-700" />
                            <span className="hidden lg:inline">History</span>
                          </button>

                          {onOpenBarcodeScanner && (
                            <button
                              type="button"
                              onClick={() => onOpenBarcodeScanner('LABELS')}
                              className="rounded p-1 text-amber-600 hover:bg-amber-50"
                              title="Print Barcode Label"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenProductEditor(p)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title="Edit Product"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Delete product "${p.name}"?`)) {
                                onDeleteProduct(p.id);
                              }
                            }}
                            className="rounded p-1 text-rose-500 hover:bg-rose-50"
                            title="Delete Product"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-100/90 text-xs font-bold text-slate-900">
                <tr>
                  <td colSpan={isPartner ? 3 : 4} className="py-2.5 px-3">
                    {isFiltered ? `Total (${activeFilterLabel})` : 'Total Inventory Valuation'} — {filteredItems.length} SKUs
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono">
                    {filteredTotals.units} Units
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    {!isPartner && (
                      <p className="text-slate-900">
                        {formatCurrency(filteredTotals.costValue, settings.currency, settings.currencyPosition)}
                      </p>
                    )}
                    <p className={`${isPartner ? 'text-emerald-800' : 'text-[10px] text-emerald-700'}`}>
                      {isPartner ? '' : 'Retail: '}
                      {formatCurrency(filteredTotals.retailValue, settings.currency, settings.currencyPosition)}
                    </p>
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Per-Product Sales & Batch-Wise History Modal */}
      <ProductHistoryModal
        isOpen={Boolean(historyProduct)}
        onClose={() => setHistoryProduct(null)}
        product={historyProduct}
        invoices={invoices}
        purchaseOrders={purchaseOrders}
        stockMovements={stockMovements}
        settings={settings}
        isPartner={isPartner}
        onViewInvoice={onViewInvoice}
      />
    </div>
  );
};

