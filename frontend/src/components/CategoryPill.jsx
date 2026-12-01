import {
  Car,
  CreditCard,
  Package,
  ShoppingBag,
  ShoppingCart,
  Utensils,
  Zap,
} from 'lucide-react';

const CATEGORY_META = {
  Food: { icon: Utensils, color: '#B45309', bg: '#FEF3C7', border: '#FDE68A' },
  Groceries: { icon: ShoppingCart, color: '#047857', bg: '#ECFDF5', border: '#A7F3D0' },
  Transport: { icon: Car, color: '#1D4ED8', bg: '#EFF6FF', border: '#BFDBFE' },
  Utilities: { icon: Zap, color: '#6D28D9', bg: '#F5F3FF', border: '#DDD6FE' },
  Shopping: { icon: ShoppingBag, color: '#BE185D', bg: '#FDF2F8', border: '#FBCFE8' },
  Subscriptions: { icon: CreditCard, color: '#4338CA', bg: '#EEF2FF', border: '#C7D2FE' },
  Other: { icon: Package, color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' },
};

export default function CategoryPill({ category }) {
  const meta = CATEGORY_META[category] || CATEGORY_META.Other;
  const Icon = meta.icon;

  return (
    <span
      className="category-pill"
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        borderColor: meta.border,
      }}
    >
      <Icon size={13} strokeWidth={2} />
      <span>{category || 'Other'}</span>
    </span>
  );
}
