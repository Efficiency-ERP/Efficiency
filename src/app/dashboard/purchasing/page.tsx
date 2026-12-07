// @ts-nocheck -- legacy screen, not yet on the V1 tables (see src/lib/v1-scope.ts)
import { redirect } from "next/navigation"

// The sidebar links here; the section itself has no content of its own —
// it lands on its first tab (Orders), same as clicking that tab directly.
export default function PurchasingSectionPage() {
  redirect("/dashboard/orders")
}
