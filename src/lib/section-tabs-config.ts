import type { SectionTab } from "@/components/section-tabs"

export const SALES_TABS: SectionTab[] = [
  { label: "Vue d'ensemble", href: "/dashboard/sales" },
  { label: "Devis", href: "/dashboard/quotes" },
  { label: "Commandes", href: "/dashboard/sales-orders" },
  { label: "Bons de livraison", href: "/dashboard/deliveries" },
  { label: "Retours", href: "/dashboard/returns" },
  { label: "Consignations", href: "/dashboard/consignments" },
]

export const PURCHASING_TABS: SectionTab[] = [
  { label: "Commandes", href: "/dashboard/orders" },
]

export const ARTICLES_TABS: SectionTab[] = [
  { label: "Articles", href: "/dashboard/articles" },
  { label: "Tarifs", href: "/dashboard/price-lists" },
  { label: "Catégories", href: "/dashboard/article-categories" },
  { label: "Stock", href: "/dashboard/stock" },
  { label: "Entrées / Sorties", href: "/dashboard/issues" },
]
