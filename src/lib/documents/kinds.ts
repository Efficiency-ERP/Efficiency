// The sales and purchase documents, as the screens know them.
// A "type" is (kind, subtype, flow) in the database; each has its own
// route, labels and rules (calculated or not, priced or not).
import type { Document } from "@/types/database"

export type DocTypeKey = "quote" | "order" | "delivery" | "client_return" | "returnable_back" | "correction"
  | "invoice" | "credit_note" | "debit_note"
  | "purchase_quote" | "purchase_order" | "receipt" | "supplier_return" | "supplier_returnable_back"
  | "purchase_invoice" | "purchase_credit_note" | "purchase_debit_note"

export type DocType = {
  key: DocTypeKey
  kind: "quote" | "order" | "stock" | "invoice"
  subtype: "delivery" | "client_return" | "returnable_back" | "correction" | "credit_note" | "debit_note"
    | "receipt" | "supplier_return" | null
  flow: "sale" | "purchase"   // stock adjustments keep the database default, "sale"
  route: string          // list route, e.g. /dashboard/quotes
  title: string          // plural, for lists
  singular: string
  newLabel: string
  calculated: boolean    // quotes, orders, invoices and receipts: discounts, taxes and totals
  priced: boolean        // lines carry a unit price
  issuedLabel: string
}

export const DOC_TYPES: Record<DocTypeKey, DocType> = {
  quote: {
    key: "quote", kind: "quote", subtype: null, flow: "sale", route: "/dashboard/quotes",
    title: "Devis", singular: "Devis", newLabel: "Nouveau devis",
    calculated: true, priced: true, issuedLabel: "Envoyé",
  },
  order: {
    key: "order", kind: "order", subtype: null, flow: "sale", route: "/dashboard/sales-orders",
    title: "Commandes clients", singular: "Commande client", newLabel: "Nouvelle commande",
    calculated: true, priced: true, issuedLabel: "Confirmée",
  },
  delivery: {
    key: "delivery", kind: "stock", subtype: "delivery", flow: "sale", route: "/dashboard/deliveries",
    title: "Bons de livraison", singular: "Bon de livraison", newLabel: "Nouveau bon de livraison",
    calculated: false, priced: true, issuedLabel: "Confirmé",
  },
  client_return: {
    key: "client_return", kind: "stock", subtype: "client_return", flow: "sale", route: "/dashboard/returns",
    title: "Retours", singular: "Retour client", newLabel: "Retour client",
    calculated: false, priced: true, issuedLabel: "Confirmé",
  },
  returnable_back: {
    key: "returnable_back", kind: "stock", subtype: "returnable_back", flow: "sale", route: "/dashboard/returns",
    title: "Retours", singular: "Retour de casiers", newLabel: "Retour de casiers",
    calculated: false, priced: false, issuedLabel: "Confirmé",
  },
  correction: {
    key: "correction", kind: "stock", subtype: "correction", flow: "sale", route: "/dashboard/stock/adjustments",
    title: "Ajustements de stock", singular: "Ajustement de stock", newLabel: "Nouvel ajustement",
    calculated: false, priced: false, issuedLabel: "Émis",
  },
  invoice: {
    key: "invoice", kind: "invoice", subtype: null, flow: "sale", route: "/dashboard/invoices",
    title: "Factures", singular: "Facture", newLabel: "Nouvelle facture",
    calculated: true, priced: true, issuedLabel: "Émise",
  },
  credit_note: {
    key: "credit_note", kind: "invoice", subtype: "credit_note", flow: "sale", route: "/dashboard/invoices",
    title: "Avoirs", singular: "Avoir", newLabel: "Nouvel avoir",
    calculated: true, priced: true, issuedLabel: "Émis",
  },
  debit_note: {
    key: "debit_note", kind: "invoice", subtype: "debit_note", flow: "sale", route: "/dashboard/invoices",
    title: "Notes de débit", singular: "Note de débit", newLabel: "Nouvelle note de débit",
    calculated: true, priced: true, issuedLabel: "Émise",
  },
  purchase_quote: {
    key: "purchase_quote", kind: "quote", subtype: null, flow: "purchase", route: "/dashboard/supplier-quotes",
    title: "Devis fournisseurs", singular: "Devis fournisseur", newLabel: "Nouveau devis",
    calculated: true, priced: true, issuedLabel: "Reçu",
  },
  purchase_order: {
    key: "purchase_order", kind: "order", subtype: null, flow: "purchase", route: "/dashboard/orders",
    title: "Commandes fournisseurs", singular: "Commande fournisseur", newLabel: "Nouvelle commande",
    calculated: true, priced: true, issuedLabel: "Envoyée",
  },
  receipt: {
    key: "receipt", kind: "stock", subtype: "receipt", flow: "purchase", route: "/dashboard/receipts",
    title: "Réceptions", singular: "Réception", newLabel: "Nouvelle réception",
    calculated: true, priced: true, issuedLabel: "Reçue",
  },
  supplier_return: {
    key: "supplier_return", kind: "stock", subtype: "supplier_return", flow: "purchase", route: "/dashboard/supplier-returns",
    title: "Retours fournisseurs", singular: "Retour fournisseur", newLabel: "Retour fournisseur",
    calculated: false, priced: true, issuedLabel: "Confirmé",
  },
  supplier_returnable_back: {
    key: "supplier_returnable_back", kind: "stock", subtype: "returnable_back", flow: "purchase", route: "/dashboard/supplier-returns",
    title: "Retours fournisseurs", singular: "Casiers rendus au fournisseur", newLabel: "Rendre des casiers",
    calculated: false, priced: false, issuedLabel: "Confirmé",
  },
  purchase_invoice: {
    key: "purchase_invoice", kind: "invoice", subtype: null, flow: "purchase", route: "/dashboard/supplier-invoices",
    title: "Factures fournisseurs", singular: "Facture fournisseur", newLabel: "Nouvelle facture",
    calculated: true, priced: true, issuedLabel: "Enregistrée",
  },
  purchase_credit_note: {
    key: "purchase_credit_note", kind: "invoice", subtype: "credit_note", flow: "purchase", route: "/dashboard/supplier-invoices",
    title: "Avoirs fournisseurs", singular: "Avoir fournisseur", newLabel: "Nouvel avoir",
    calculated: true, priced: true, issuedLabel: "Enregistré",
  },
  purchase_debit_note: {
    key: "purchase_debit_note", kind: "invoice", subtype: "debit_note", flow: "purchase", route: "/dashboard/supplier-invoices",
    title: "Notes de débit fournisseurs", singular: "Note de débit fournisseur", newLabel: "Nouvelle note de débit",
    calculated: true, priced: true, issuedLabel: "Enregistrée",
  },
}

export function docTypeOf(d: Pick<Document, "kind" | "subtype" | "flow">): DocType {
  const purchase = d.flow === "purchase"
  if (d.kind === "quote") return purchase ? DOC_TYPES.purchase_quote : DOC_TYPES.quote
  if (d.kind === "order") return purchase ? DOC_TYPES.purchase_order : DOC_TYPES.order
  if (d.kind === "invoice") {
    if (d.subtype === "credit_note") return purchase ? DOC_TYPES.purchase_credit_note : DOC_TYPES.credit_note
    if (d.subtype === "debit_note") return purchase ? DOC_TYPES.purchase_debit_note : DOC_TYPES.debit_note
    return purchase ? DOC_TYPES.purchase_invoice : DOC_TYPES.invoice
  }
  if (d.subtype === "receipt") return DOC_TYPES.receipt
  if (d.subtype === "supplier_return") return DOC_TYPES.supplier_return
  if (d.subtype === "client_return") return DOC_TYPES.client_return
  if (d.subtype === "returnable_back") return purchase ? DOC_TYPES.supplier_returnable_back : DOC_TYPES.returnable_back
  if (d.subtype === "correction") return DOC_TYPES.correction
  return DOC_TYPES.delivery
}

export function docHref(d: Pick<Document, "id" | "kind" | "subtype" | "flow">): string {
  return `${docTypeOf(d).route}/${d.id}`
}

export const STATUS_FILTERS = [
  { value: "draft", label: "Brouillon" },
  { value: "issued", label: "Émis" },
  { value: "cancelled", label: "Annulé" },
] as const

export function statusLabel(d: Pick<Document, "kind" | "subtype" | "flow" | "status">): string {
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
