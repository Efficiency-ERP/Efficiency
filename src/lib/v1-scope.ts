// Screens that are not yet moved to the V1 tables.
// They stay in the repository untouched until their slice, but they are
// hidden from the menu and their URLs redirect to the dashboard.
// The same folders are excluded from type-checking in tsconfig.json.
// When a slice moves a screen, remove it from this list (and from tsconfig).
export const LEGACY_ROUTES = [
  "/dashboard/sales",
  "/dashboard/purchasing",
  "/dashboard/invoices",
  "/dashboard/quotes",
  "/dashboard/orders",
  "/dashboard/deliveries",
  "/dashboard/issues",
  "/dashboard/stock",
  "/dashboard/consignments",
  "/dashboard/organizations/add",
  "/documents",
] as const

export function isLegacyRoute(pathname: string): boolean {
  return LEGACY_ROUTES.some((r) => pathname === r || pathname.startsWith(r + "/"))
}
