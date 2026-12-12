import { documentNumber } from "@/lib/documents/kinds"
import type { ListedMovement } from "@/lib/supabase/documents"

export const REASON_LABELS: Record<string, string> = {
  sale: "Vente",
  purchase: "Achat",
  client_return: "Retour client",
  supplier_return: "Retour fournisseur",
  correction: "Ajustement",
  returnable_back: "Retour casiers",
  production: "Production",
  opening: "Ouverture",
}

// A cancelled document is reversed by movements against the direction of its line.
function isReversal(m: ListedMovement): boolean {
  if (m.document?.status !== "cancelled") return false
  const direction = m.line?.direction
  return (direction === "out" && Number(m.quantity) > 0) || (direction === "in" && Number(m.quantity) < 0)
}

export function reasonLabel(m: ListedMovement): string {
  if (isReversal(m)) return `Annulation de ${m.document ? documentNumber(m.document) : ""}`.trim()
  return REASON_LABELS[m.reason] ?? m.reason
}
