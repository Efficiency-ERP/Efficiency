import type { SectionTab } from "@/components/section-tabs"

export const SALES_TABS: SectionTab[] = [
  { label: "Vue d'ensemble", href: "/dashboard/sales" },
  { label: "Devis", href: "/dashboard/quotes" },
  { label: "Commandes", href: "/dashboard/sales-orders" },
  { label: "Bons de livraison", href: "/dashboard/deliveries" },
  { label: "Factures", href: "/dashboard/invoices" },
  { label: "Retours", href: "/dashboard/returns" },
  { label: "Consignations", href: "/dashboard/consignments" },
]

export const PURCHASING_TABS: SectionTab[] = [
  { label: "Vue d'ensemble", href: "/dashboard/purchasing" },
  { label: "Devis", href: "/dashboard/supplier-quotes" },
  { label: "Commandes", href: "/dashboard/orders" },
  { label: "Réceptions", href: "/dashboard/receipts" },
  { label: "Factures", href: "/dashboard/supplier-invoices" },
  { label: "Retours", href: "/dashboard/supplier-returns" },
  { label: "Consignations", href: "/dashboard/supplier-returnables" },
]

export const ARTICLES_TABS: SectionTab[] = [
  { label: "Articles", href: "/dashboard/articles" },
  { label: "Tarifs", href: "/dashboard/price-lists" },
  { label: "Catégories", href: "/dashboard/article-categories" },
]
