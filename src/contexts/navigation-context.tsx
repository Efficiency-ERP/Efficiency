"use client"

import React, { createContext, useContext } from "react"
import { Home, FileSignature, Users, Newspaper, ShoppingCart, Warehouse } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { isLegacyRoute } from "@/lib/v1-scope"

export interface NavigationItem {
  title: string
  url: string
  icon?: LucideIcon
  items?: { title: string; url: string }[]
  // Sidebar-active check for a section whose sibling pages (reached via
  // SectionTabs, not sub-items) live at different routes than `url` itself
  // (url only ever redirects to the first tab).
  activePaths?: string[]
}

export interface NavigationContextType {
  navigationItems: NavigationItem[]
  getNavigationByPath: (path: string) => NavigationItem | null
  getBreadcrumbsForPath: (path: string) => Array<{ label: string; href: string; isLast: boolean }>
}

const NavigationContext = createContext<NavigationContextType | undefined>(undefined)

// Each of Sales/Purchasing/Articles is one sidebar row landing on its first
// tab; the sibling pages within it (Quotes/Orders/Deliveries/Returns/Crates under
// Sales, Quotes/Orders/Receipts/Invoices/Returns/Crates under Purchasing, Prices/Categories under
// Articles) are reached via the SectionTabs strip at the top of each page,
// not as separate sidebar entries. Sales invoices are a Ventes tab; supplier
// invoices are an Achats tab.
const allNavigationItems: NavigationItem[] = [
  {
    title: "Tableau de bord",
    url: "/dashboard",
    icon: Home,
  },
  {
    title: "Ventes",
    url: "/dashboard/sales",
    icon: FileSignature,
    activePaths: [
      "/dashboard/quotes", "/dashboard/sales-orders", "/dashboard/deliveries", "/dashboard/invoices", "/dashboard/returns", "/dashboard/consignments",
    ],
  },
  {
    title: "Achats",
    url: "/dashboard/purchasing",
    icon: ShoppingCart,
    activePaths: [
      "/dashboard/supplier-quotes", "/dashboard/orders", "/dashboard/receipts", "/dashboard/supplier-invoices", "/dashboard/supplier-returns",
      "/dashboard/supplier-returnables",
    ],
  },
  {
    title: "Contacts",
    url: "/dashboard/contacts",
    icon: Users,
  },
  {
    title: "Articles",
    url: "/dashboard/articles",
    icon: Newspaper,
    activePaths: ["/dashboard/price-lists", "/dashboard/article-categories"],
  },
  {
    title: "Stock",
    url: "/dashboard/stock",
    icon: Warehouse,
    activePaths: ["/dashboard/stock"],
  },
]

// Sections whose screens are not yet on V1 are left out of the menu.
const navigationItems = allNavigationItems.filter((item) => !isLegacyRoute(item.url))

function findNavigationItem(items: NavigationItem[], path: string): NavigationItem | null {
  for (const item of items) {
    if (item.url === path) {
      return item
    }
    if (item.items) {
      const subMatch = item.items.find((sub) => sub.url === path)
      if (subMatch) {
        return { title: subMatch.title, url: subMatch.url }
      }
    }
  }
  return null
}

function generateBreadcrumbs(path: string): Array<{ label: string; href: string; isLast: boolean }> {
  const breadcrumbs = [
    { label: "Tableau de bord", href: "/dashboard", isLast: false }
  ]

  if (path === "/dashboard") {
    breadcrumbs[0].isLast = true
    return breadcrumbs
  }

  const pathSegments = path.split("/").filter(Boolean)

  if (pathSegments.includes("sales")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: true })
  } else if (pathSegments.includes("quotes")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: false })
    breadcrumbs.push({ label: "Devis", href: "/dashboard/quotes", isLast: true })
  } else if (pathSegments.includes("sales-orders")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: false })
    breadcrumbs.push({ label: "Commandes", href: "/dashboard/sales-orders", isLast: true })
  } else if (pathSegments.includes("deliveries")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: false })
    breadcrumbs.push({ label: "Bons de livraison", href: "/dashboard/deliveries", isLast: true })
  } else if (pathSegments.includes("returns")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: false })
    breadcrumbs.push({ label: "Retours", href: "/dashboard/returns", isLast: true })
  } else if (pathSegments.includes("supplier-quotes")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: false })
    breadcrumbs.push({ label: "Devis", href: "/dashboard/supplier-quotes", isLast: true })
  } else if (pathSegments.includes("orders")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: false })
    breadcrumbs.push({ label: "Commandes", href: "/dashboard/orders", isLast: true })
  } else if (pathSegments.includes("purchasing")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: true })
  } else if (pathSegments.includes("receipts")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: false })
    breadcrumbs.push({ label: "Réceptions", href: "/dashboard/receipts", isLast: true })
  } else if (pathSegments.includes("supplier-invoices")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: false })
    breadcrumbs.push({ label: "Factures", href: "/dashboard/supplier-invoices", isLast: true })
  } else if (pathSegments.includes("supplier-returns")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: false })
    breadcrumbs.push({ label: "Retours", href: "/dashboard/supplier-returns", isLast: true })
  } else if (pathSegments.includes("supplier-returnables")) {
    breadcrumbs.push({ label: "Achats", href: "/dashboard/purchasing", isLast: false })
    breadcrumbs.push({ label: "Consignations", href: "/dashboard/supplier-returnables", isLast: true })
  } else if (pathSegments.includes("invoices")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: false })
    breadcrumbs.push({ label: "Factures", href: "/dashboard/invoices", isLast: true })
  } else if (pathSegments.includes("contacts")) {
    breadcrumbs.push({ label: "Contacts", href: "/dashboard/contacts", isLast: true })
  } else if (pathSegments.includes("article-categories")) {
    breadcrumbs.push({ label: "Articles", href: "/dashboard/articles", isLast: false })
    breadcrumbs.push({ label: "Catégories", href: "/dashboard/article-categories", isLast: true })
  } else if (pathSegments.includes("price-lists")) {
    breadcrumbs.push({ label: "Articles", href: "/dashboard/articles", isLast: false })
    breadcrumbs.push({ label: "Tarifs", href: "/dashboard/price-lists", isLast: true })
  } else if (pathSegments.includes("articles")) {
    breadcrumbs.push({ label: "Articles", href: "/dashboard/articles", isLast: true })
  } else if (pathSegments.includes("stock")) {
    if (pathSegments.includes("adjustments")) {
      breadcrumbs.push({ label: "Stock", href: "/dashboard/stock", isLast: false })
      breadcrumbs.push({ label: "Ajustements", href: "/dashboard/stock?tab=ajustements", isLast: true })
    } else {
      breadcrumbs.push({ label: "Stock", href: "/dashboard/stock", isLast: true })
    }
  } else if (pathSegments.includes("issues")) {
    breadcrumbs.push({ label: "Articles", href: "/dashboard/articles", isLast: false })
    breadcrumbs.push({ label: "Entrées / Sorties", href: "/dashboard/issues", isLast: true })
  } else if (pathSegments.includes("consignments")) {
    breadcrumbs.push({ label: "Ventes", href: "/dashboard/sales", isLast: false })
    breadcrumbs.push({ label: "Consignations", href: "/dashboard/consignments", isLast: true })
  } else if (pathSegments.includes("profile")) {
    breadcrumbs.push({ label: "Profil", href: "/dashboard/profile", isLast: true })
  } else if (pathSegments.includes("organizations")) {
    const isAdd = pathSegments.includes("add")
    breadcrumbs.push({ label: "Organisations", href: "/dashboard/organizations", isLast: !isAdd })
    if (isAdd) {
      breadcrumbs.push({ label: "Ajouter une organisation", href: "/dashboard/organizations/add", isLast: true })
    }
  } else if (pathSegments.includes("settings")) {
    breadcrumbs.push({ label: "Paramètres", href: "/dashboard/settings", isLast: true })
  } else if (pathSegments.includes("logs")) {
    breadcrumbs.push({ label: "Journaux", href: "/dashboard/logs", isLast: true })
  }

  return breadcrumbs
}

export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const getNavigationByPath = (path: string): NavigationItem | null => {
    return findNavigationItem(navigationItems, path)
  }

  const getBreadcrumbsForPath = (path: string) => {
    return generateBreadcrumbs(path)
  }

  const value: NavigationContextType = {
    navigationItems,
    getNavigationByPath,
    getBreadcrumbsForPath,
  }

  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  )
}

export function useNavigation() {
  const context = useContext(NavigationContext)
  if (context === undefined) {
    throw new Error("useNavigation must be used within a NavigationProvider")
  }
  return context
}
