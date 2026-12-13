// The sales documents, as the screens know them.
// A "type" is the pair (kind, subtype) of the database; each has its own
// route, labels and rules (calculated or not, priced or not).
import type { Document } from "@/types/database"

export type DocTypeKey = "quote" | "order" | "delivery" | "client_return" | "returnable_back" | "correction"
  | "invoice" | "credit_note" | "debit_note"

export type DocType = {
  key: DocTypeKey
  kind: "quote" | "order" | "stock" | "invoice"
  subtype: "delivery" | "client_return" | "returnable_back" | "correction" | "credit_note" | "debit_note" | null
  route: string          // list route, e.g. /dashboard/quotes
  title: string          // plural, for lists
  singular: string
  newLabel: string
  calculated: boolean    // quotes, orders and invoices: discounts, taxes and totals
  priced: boolean        // lines carry a unit price
  issuedLabel: string
}

export const DOC_TYPES: Record<DocTypeKey, DocType> = {
  quote: {
    key: "quote", kind: "quote", subtype: null, route: "/dashboard/quotes",
    title: "Devis", singular: "Devis", newLabel: "Nouveau devis",
    calculated: true, priced: true, issuedLabel: "Envoyé",
  },
  order: {
    key: "order", kind: "order", subtype: null, route: "/dashboard/sales-orders",
    title: "Commandes clients", singular: "Commande client", newLabel: "Nouvelle commande",
    calculated: true, priced: true, issuedLabel: "Confirmée",
  },
  delivery: {
    key: "delivery", kind: "stock", subtype: "delivery", route: "/dashboard/deliveries",
    title: "Bons de livraison", singular: "Bon de livraison", newLabel: "Nouveau bon de livraison",
    calculated: false, priced: true, issuedLabel: "Confirmé",
  },
  client_return: {
    key: "client_return", kind: "stock", subtype: "client_return", route: "/dashboard/returns",
    title: "Retours", singular: "Retour client", newLabel: "Retour client",
    calculated: false, priced: true, issuedLabel: "Confirmé",
  },
  returnable_back: {
    key: "returnable_back", kind: "stock", subtype: "returnable_back", route: "/dashboard/returns",
    title: "Retours", singular: "Retour de casiers", newLabel: "Retour de casiers",
    calculated: false, priced: false, issuedLabel: "Confirmé",
  },
  correction: {
    key: "correction", kind: "stock", subtype: "correction", route: "/dashboard/stock/adjustments",
    title: "Ajustements de stock", singular: "Ajustement de stock", newLabel: "Nouvel ajustement",
    calculated: false, priced: false, issuedLabel: "Émis",
  },
  invoice: {
    key: "invoice", kind: "invoice", subtype: null, route: "/dashboard/invoices",
    title: "Factures", singular: "Facture", newLabel: "Nouvelle facture",
    calculated: true, priced: true, issuedLabel: "Émise",
  },
  credit_note: {
    key: "credit_note", kind: "invoice", subtype: "credit_note", route: "/dashboard/invoices",
    title: "Avoirs", singular: "Avoir", newLabel: "Nouvel avoir",
    calculated: true, priced: true, issuedLabel: "Émis",
  },
  debit_note: {
    key: "debit_note", kind: "invoice", subtype: "debit_note", route: "/dashboard/invoices",
    title: "Notes de débit", singular: "Note de débit", newLabel: "Nouvelle note de débit",
    calculated: true, priced: true, issuedLabel: "Émise",
  },
}

export function docTypeOf(d: Pick<Document, "kind" | "subtype">): DocType {
  if (d.kind === "quote") return DOC_TYPES.quote
  if (d.kind === "order") return DOC_TYPES.order
  if (d.kind === "invoice") {
    return d.subtype === "credit_note" ? DOC_TYPES.credit_note : d.subtype === "debit_note" ? DOC_TYPES.debit_note : DOC_TYPES.invoice
  }
  if (d.subtype === "client_return") return DOC_TYPES.client_return
  if (d.subtype === "returnable_back") return DOC_TYPES.returnable_back
  if (d.subtype === "correction") return DOC_TYPES.correction
  return DOC_TYPES.delivery
}

export function docHref(d: Pick<Document, "id" | "kind" | "subtype">): string {
  return `${docTypeOf(d).route}/${d.id}`
}

export const STATUS_FILTERS = [
  { value: "draft", label: "Brouillon" },
  { value: "issued", label: "Émis" },
  { value: "cancelled", label: "Annulé" },
] as const

export function statusLabel(d: Pick<Document, "kind" | "subtype" | "status">): string {
  if (d.status === "draft") return "Brouillon"
  if (d.status === "cancelled") return "Annulé"
  return docTypeOf(d).issuedLabel
}

// What the list and the links show in place of a number.
export function documentNumber(d: Pick<Document, "number" | "status">): string {
  if (d.number) return d.number
  return d.status === "draft" ? "Brouillon" : "-"
}

// Money, 3 decimals (millimes): "1 234,500 DT".
export function money(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return ""
  const n = Number(value)
  return `${n.toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} DT`
}

export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, "").replace(",", ".")
  if (t === "") return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
