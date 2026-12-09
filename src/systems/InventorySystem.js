const QUICK_SLOT_COUNT = 5;
const ITEMS = {
  tabletki: { key: 'tabletki', label: 'Таблетки', type: 'medicine', icon: '✚', quickAccess: true },
  kolbasa: { key: 'kolbasa', label: 'Колбаса', type: 'food', icon: '▰', quickAccess: false },
  vintar: { key: 'vintar', label: 'Винтарь', type: 'weapon', icon: '⌁', quickAccess: false },
  gravipistol: { key: 'gravipistol', label: 'Гравипушка', type: 'weapon', icon: '✧', quickAccess: false }
};

function safeCount(value) {
  return Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(value) || 0)));
}

export class InventorySystem {
  constructor(saveSystem) {
    this.saveSystem = saveSystem;
    this.items = {};
    this.quickSlots = Array(QUICK_SLOT_COUNT).fill(null);
    this.restore(saveSystem?.getInventory?.() || {});
  }

  restore(snapshot = {}) {
    const nextItems = {};
    const source = snapshot?.items && typeof snapshot.items === 'object' ? snapshot.items : {};
    for (const [key, value] of Object.entries(source)) {
      if (!ITEMS[key]) continue;
      const count = safeCount(value);
      if (count > 0) nextItems[key] = count;
    }
    const slots = Array.isArray(snapshot?.quickSlots) ? snapshot.quickSlots : [];
    this.items = nextItems;
    this.quickSlots = Array.from({ length: QUICK_SLOT_COUNT }, (_, index) => {
      const key = slots[index];
      return key === 'tabletki' && (this.items.tabletki || 0) > 0 ? key : null;
    });
    this.persist();
    return this.getState();
  }

  serialize() {
    return { items: { ...this.items }, quickSlots: [...this.quickSlots] };
  }

  persist() {
    this.saveSystem?.saveInventory?.(this.serialize());
  }

  add(key, amount = 1) {
    if (!ITEMS[key]) return false;
    const count = safeCount(amount);
    if (!count) return false;
    this.items[key] = Math.min(Number.MAX_SAFE_INTEGER,(this.items[key] || 0) + count);
    this.persist();
    return true;
  }

  remove(key, amount = 1) {
    if (!ITEMS[key]) return false;
    const count = safeCount(amount);
    if (!count || (this.items[key] || 0) < count) return false;
    this.items[key] -= count;
    if (this.items[key] <= 0) {
      delete this.items[key];
      this.quickSlots = this.quickSlots.map(item => item === key ? null : item);
    }
    this.persist();
    return true;
  }

  assignQuickSlot(index, key) {
    const slot = Number(index);
    if (!Number.isInteger(slot) || slot < 0 || slot >= QUICK_SLOT_COUNT) return false;
    if (key === '' || key === null || key === undefined) {
      this.quickSlots[slot] = null;
      this.persist();
      return true;
    }
    const item = ITEMS[key];
    if (!item?.quickAccess || (this.items[key] || 0) <= 0) return false;
    this.quickSlots = this.quickSlots.map((item,index) => item === key && index !== slot ? null : item);
    this.quickSlots[slot] = key;
    this.persist();
    return true;
  }

  getItem(key) {
    const item = ITEMS[key];
    const count = this.items[key] || 0;
    return item && count > 0 ? { ...item, count } : null;
  }

  getItems() {
    return Object.keys(this.items)
      .filter(key => this.items[key] > 0 && ITEMS[key])
      .map(key => ({ ...ITEMS[key], count: this.items[key] }));
  }

  getState() {
    return { items: this.getItems(), quickSlots: [...this.quickSlots], slotCount: QUICK_SLOT_COUNT };
  }

  has(key, amount = 1) {
    return (this.items[key] || 0) >= safeCount(amount);
  }
}

export const INVENTORY_ITEM_DEFINITIONS = ITEMS;
export const INVENTORY_QUICK_SLOT_COUNT = QUICK_SLOT_COUNT;
