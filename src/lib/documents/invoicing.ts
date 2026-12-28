// Which orders and delivery notes are already invoiced, from the links between
// documents. Pure; the same three rules as private.delivery_is_invoiced in the
// database (the server stays the judge, this only drives the screens).

// from = the newer document, to = the document it comes from or acts on.
export type BillingLink = { fromId: string; toId: string; type: string }

export type BillingState = {
  links: BillingLink[]
  liveInvoices: Set<string>            // invoices (not notes) that are not cancelled
}

// A live invoice "bills" this order or delivery note.
export function isBilled(documentId: string, { links, liveInvoices }: BillingState): boolean {
  return links.some((l) => l.type === "bills" && l.toId === documentId && liveInvoices.has(l.fromId))
}

// Billed itself, issued for an invoice ("deliver now"), or fulfilling an order an invoice bills.
export function isDeliveryInvoiced(deliveryId: string, state: BillingState): boolean {
  if (isBilled(deliveryId, state)) return true
  if (state.links.some((l) => l.type === "moves_stock_for" && l.fromId === deliveryId && state.liveInvoices.has(l.toId))) return true
  return state.links.some((l) => l.type === "fulfils" && l.fromId === deliveryId && isBilled(l.toId, state))
}
