/**
 * Inventory definitions for Dreamz Power (day-to-day office stock + IT/digital equipment).
 * Categories are fixed keys stored on InventoryItem.category; labels are for display only.
 */

export const INVENTORY_CATEGORIES = [
  { key: 'STATIONERY', label: 'Stationery & Office', hint: 'Notebooks, pens, binders, files, paper, printouts' },
  { key: 'PANTRY', label: 'Pantry', hint: 'Tea, coffee, sugar, cups, water, snacks' },
  { key: 'CLEANING', label: 'Cleaning & Housekeeping', hint: 'Brooms, mops, floor cleaner, dusters, garbage bags' },
  { key: 'IT', label: 'IT & Digital', hint: 'PCs, laptops, mobiles, keyboards, headphones, mice, pen drives' },
  { key: 'ELECTRICAL', label: 'Electrical & Wires', hint: 'Wires, cables, chargers, extension boards, bulbs' },
  { key: 'FURNITURE', label: 'Furniture & Fixtures', hint: 'Chairs, tables, fans, lights' },
  { key: 'OTHER', label: 'Other', hint: 'Anything else the office uses' },
] as const;

export type InventoryCategoryKey = (typeof INVENTORY_CATEGORIES)[number]['key'];

export const INVENTORY_CATEGORY_KEYS: string[] = INVENTORY_CATEGORIES.map((c) => c.key);

export const INVENTORY_KINDS = [
  { key: 'CONSUMABLE', label: 'Daily use (consumable)' },
  { key: 'ASSET', label: 'Equipment / asset (serial tracked)' },
] as const;

export const INVENTORY_KIND_KEYS: string[] = INVENTORY_KINDS.map((k) => k.key);

export const MAX_INVENTORY_QUANTITY = 1_000_000;

export function isInventoryCategory(value: string): value is InventoryCategoryKey {
  return INVENTORY_CATEGORY_KEYS.includes(value);
}

export function inventoryCategoryLabel(key: string): string {
  return INVENTORY_CATEGORIES.find((c) => c.key === key)?.label || key;
}

export function inventoryKindLabel(key: string): string {
  return INVENTORY_KINDS.find((k) => k.key === key)?.label || key;
}

export type StockState = 'OUT' | 'LOW' | 'OK';

/** OUT = nothing left; LOW = at or below the minimum level (when a minimum is set); OK otherwise. */
export function stockState(quantity: number, minQuantity: number): StockState {
  if (quantity <= 0) return 'OUT';
  if (minQuantity > 0 && quantity <= minQuantity) return 'LOW';
  return 'OK';
}

export function stockStateLabel(state: StockState): string {
  return state === 'OUT' ? 'Out of stock' : state === 'LOW' ? 'Low stock' : 'In stock';
}
