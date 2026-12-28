// The purchase overview ("Achats"): supplier quotes, orders, receipts, returns and invoices grouped
// into affaires by their links, each with flags telling what is pending. Pure, like
// process.ts whose flags and helpers it shares.
import { DOC_TYPES, docHref, docTypeOf, documentNumber } from "@/lib/documents/kinds"
import { isBilled, isDeliveryInvoiced, type BillingState } from "@/lib/documents/invoicing"
import {
  byDate, closingActions, crateAccounts, customerKey, daysBetween, formatDate, groupByLinks, orderValue, stillDue, withClosingFlag,
  type CrateAccounts, type Flag, type FlagAction, type Owner, type ProcessDocument, type ProcessInput, type ProcessLine, type ProcessLink,
} from "@/lib/documents/process"

export type PurchaseStage = "draft" | "quote" | "receive" | "confirm" | "invoice" | "pay" | "done" | "lost"

export type PurchaseAffaire = {
  id: string
  documents: ProcessDocument[]               // in date order
  organizationId: string
  contactName: string
  quotes: ProcessDocument[]
  orders: ProcessDocument[]
  receipts: ProcessDocument[]
  returns: ProcessDocument[]                 // goods and crates sent back
  invoices: ProcessDocument[]                // invoices (not notes)
  notes: ProcessDocument[]                   // credit and debit notes
  links: ProcessLink[]
  amount: number | null
  linesToReceive: number                     // order articles not fully received
  orderLinesTotal: number
  linesDropped: number                       // unreceived articles of closed orders, no longer awaited
  closed: boolean                            // one of its orders is closed
  cancelActions: FlagAction[]
  flags: Flag[]
  stage: PurchaseStage
  owner: Owner | null                        // "client" = the supplier; null once closed
}

type Context = {
  stocked: Set<string>
  returnable: Set<string>
  today: string
  byId: Map<string, ProcessDocument>
  billing: BillingState
  crates: CrateAccounts                      // the suppliers' crates we hold
}

const isStock = (d: ProcessDocument, subtype: string) => d.kind === "stock" && d.subtype === subtype

// today: "YYYY-MM-DD", passed in so this stays pure.
export function groupPurchases(input: ProcessInput, today: string): PurchaseAffaire[] {
  const { documents, links, stockedArticleIds, returnableArticleIds } = input
  const byId = new Map(documents.map((d) => [d.id, d]))
  // A return of the supplier's crates belongs to the supplier's account: it stands alone.
  const usable = links.filter((l) => byId.has(l.fromId) && byId.has(l.toId) && !isStock(byId.get(l.fromId)!, "returnable_back"))
  const crates = crateAccounts(documents, returnableArticleIds, "receipt")
  const affaires = [...groupByLinks(documents, usable).values()].map((docs) => {
    const sorted = [...docs].sort(byDate)
    const ids = new Set(sorted.map((d) => d.id))
    const own = usable.filter((l) => ids.has(l.fromId))
    return buildAffaire(sorted, own, {
      stocked: stockedArticleIds, returnable: returnableArticleIds, today, crates,
      byId: new Map(sorted.map((d) => [d.id, d])),
      billing: {
        links: own,
        liveInvoices: new Set(sorted.filter((d) => d.kind === "invoice" && d.subtype === null && d.status !== "cancelled").map((d) => d.id)),
      },
    })
  })
  // Most recent activity first.
  const lastDate = (a: PurchaseAffaire) => a.documents[a.documents.length - 1].date
  return affaires.sort((a, b) => lastDate(b).localeCompare(lastDate(a)))
}

function buildAffaire(documents: ProcessDocument[], links: ProcessLink[], ctx: Context): PurchaseAffaire {
  const quotes = documents.filter((d) => d.kind === "quote")
  const orders = documents.filter((d) => d.kind === "order")
  const receipts = documents.filter((d) => isStock(d, "receipt"))
  const returns = documents.filter((d) => isStock(d, "supplier_return") || isStock(d, "returnable_back"))
  const invoices = documents.filter((d) => d.kind === "invoice" && d.subtype === null)
  const notes = documents.filter((d) => d.kind === "invoice" && d.subtype !== null)

  const a: PurchaseAffaire = {
    id: documents[0].id,
    documents,
    organizationId: documents[0].organizationId,
    contactName: documents.find((d) => d.contactName)?.contactName ?? "",
    quotes, orders, receipts, returns, invoices, notes, links,
    amount: amountOf({ quotes, orders, receipts, invoices, notes, links }),
    linesToReceive: 0, orderLinesTotal: 0, linesDropped: 0, closed: orders.some((o) => o.closed),
    cancelActions: [], flags: [], stage: "draft", owner: null,
  }
  const progress = orderReceipts(a, ctx)
  a.linesToReceive = progress.reduce((s, p) => s + p.remaining, 0)
  a.orderLinesTotal = progress.reduce((s, p) => s + p.total, 0)
  a.linesDropped = progress.reduce((s, p) => s + p.dropped, 0)
  a.flags = withClosingFlag(FLAG_RULES.flatMap((rule) => rule(a, ctx)), { documents, quotes, orders })
  a.cancelActions = cancelActions(a, ctx, progress)
  a.stage = stageOf(a)
  a.owner = a.stage === "done" || a.stage === "lost" ? null : a.flags[0]?.owner ?? null
  return a
}

// Issued invoices (with their notes) say what the affaire is worth; before them, the orders,
// else the receipts, else the quotes; a note without an invoice stands for itself.
function amountOf(a: Pick<PurchaseAffaire, "quotes" | "orders" | "receipts" | "invoices" | "notes" | "links">): number | null {
  const sum = (docs: ProcessDocument[]) => {
    const totals = docs.map((d) => d.total).filter((t): t is number => t !== null)
    return totals.length > 0 ? totals.reduce((s, t) => s + t, 0) : null
  }
  const issuedInvoices = a.invoices.filter((d) => d.status === "issued")
  const noteTotal = a.notes.filter((n) => n.status === "issued")
    .reduce((s, n) => s + (n.subtype === "credit_note" ? -1 : 1) * (n.total ?? 0), 0)
  if (issuedInvoices.length > 0) {
    const invoiced = sum(issuedInvoices)
    return invoiced === null ? null : invoiced + noteTotal
  }
  const liveOrders = a.orders.filter((d) => d.status !== "cancelled")
    .map((o) => ({ ...o, total: orderValue(o, a.receipts, a.links) }))
  const live = (docs: ProcessDocument[]) => docs.filter((d) => d.status !== "cancelled")
  const other = sum([liveOrders, live(a.receipts), live(a.quotes), live(a.invoices)].find((docs) => docs.length > 0) ?? [])
  return other ?? (a.notes.some((n) => n.status === "issued") ? noteTotal : null)
}

// ---- measures ------------------------------------------------------------------

// Base quantity per article of these lines.
function quantities(lines: ProcessLine[], keep: (articleId: string) => boolean): Map<string, number> {
  const result = new Map<string, number>()
  for (const l of lines) {
    if (!l.articleId || !keep(l.articleId)) continue
    result.set(l.articleId, (result.get(l.articleId) ?? 0) + l.baseQuantity)
  }
  return result
}

// How many of the wanted articles the got lines do not cover.
function shortArticles(wanted: Map<string, number>, got: ProcessDocument[]): number {
  const done = quantities(got.flatMap((d) => d.lines), (id) => wanted.has(id))
  return [...wanted].filter(([id, q]) => q - (done.get(id) ?? 0) > 1e-6).length
}

type OrderReceipt = { order: ProcessDocument; total: number; remaining: number; dropped: number }

// Per issued order: the stocked articles not fully received by its issued receipts. A closed
// order has nothing remaining: they are "dropped".
function orderReceipts(a: PurchaseAffaire, ctx: Context): OrderReceipt[] {
  return a.orders.filter((o) => o.status === "issued").map((order) => {
    const wanted = quantities(order.lines, (id) => ctx.stocked.has(id))
    const got = a.receipts.filter((r) => r.status === "issued"
      && a.links.some((l) => l.type === "fulfils" && l.fromId === r.id && l.toId === order.id))
    const short = shortArticles(wanted, got)
    return { order, total: wanted.size, remaining: order.closed ? 0 : short, dropped: order.closed ? short : 0 }
  })
}

// A receipt whose goods all went back: no invoice is expected for it.
function fullyReturned(receipt: ProcessDocument, a: PurchaseAffaire, ctx: Context): boolean {
  const received = quantities(receipt.lines, (id) => !ctx.returnable.has(id))
  if (received.size === 0) return false
  const back = a.returns.filter((r) => r.status === "issued" && isStock(r, "supplier_return")
    && a.links.some((l) => l.type === "derived_from" && l.fromId === r.id && l.toId === receipt.id))
  return shortArticles(received, back) === 0
}

// ---- flags -----------------------------------------------------------------------
// As in process.ts: the first flag of an affaire is its "Prochaine étape".

type FlagRule = (a: PurchaseAffaire, ctx: Context) => Flag[]

// The issued order a draft receipt was made from: its goods are expected, to be checked.
const orderOfDraftReceipt = (d: ProcessDocument, a: PurchaseAffaire) =>
  d.status === "draft" && isStock(d, "receipt")
    ? a.orders.find((o) => o.status === "issued" && a.links.some((l) => l.type === "fulfils" && l.fromId === d.id && l.toId === o.id))
    : undefined

const draftRule: FlagRule = (a) =>
  a.documents.filter((d) => d.status === "draft" && !orderOfDraftReceipt(d, a)).map((d) => ({
    key: "draft" as const,
    label: "Brouillon à valider",
    detail: docTypeOf(d).singular,
    tone: "amber" as const,
    owner: "us" as const,
    actions: [
      { kind: "open" as const, label: "Ouvrir", href: docHref(d) },
      {
        kind: "delete_draft" as const, label: "Supprimer le brouillon", documentId: d.id,
        confirm: "Supprimer ce brouillon ? Cette action est définitive.",
      },
    ],
  }))

const receiveFlag = (n: number, action: FlagAction): Flag => ({
  key: "receive", label: "À recevoir", detail: `${n} ligne${n > 1 ? "s" : ""}`,
  tone: "violet", owner: "client", actions: [action],
})

// A receipt prepared from an order and not validated yet: check the quantities, then validate.
const confirmReceiptRule: FlagRule = (a) =>
  a.receipts.filter((r) => orderOfDraftReceipt(r, a)).map((r) => ({
    key: "confirm_delivery" as const,
    label: "Réception à confirmer",
    tone: "violet" as const,
    owner: "us" as const,
    actions: [
      { kind: "open" as const, label: "Vérifier et valider", href: docHref(r) },
      {
        kind: "delete_draft" as const, label: "Supprimer la réception", documentId: r.id,
        confirm: "Supprimer cette réception en brouillon ? Cette action est définitive.",
      },
    ],
  }))

// Goods awaited: on an issued order with no receipt being prepared, or on an issued
// invoice that bills no order.
const receiveRule: FlagRule = (a, ctx) => {
  const fromOrders = orderReceipts(a, ctx)
    .filter((p) => p.remaining > 0 && !a.receipts.some((r) => orderOfDraftReceipt(r, a)?.id === p.order.id))
    .map((p) => receiveFlag(p.remaining, { kind: "derive", label: "Réceptionner", sourceId: p.order.id, target: DOC_TYPES.receipt }))
  const fromInvoices = a.invoices.filter((i) => i.status === "issued").flatMap((invoice) => {
    const billed = a.links.filter((l) => l.type === "bills" && l.fromId === invoice.id).map((l) => ctx.byId.get(l.toId))
    if (billed.some((d) => d?.kind === "order")) return []
    const got = a.receipts.filter((r) => r.status === "issued" && a.links.some((l) =>
      (l.type === "bills" && l.fromId === invoice.id && l.toId === r.id)
      || (l.type === "moves_stock_for" && l.fromId === r.id && l.toId === invoice.id)))
    const n = shortArticles(quantities(invoice.lines, (id) => ctx.stocked.has(id)), got)
    return n > 0 ? [receiveFlag(n, { kind: "open", label: "Réceptionner", href: docHref(invoice) })] : []
  })
  return [...fromOrders, ...fromInvoices]
}

// The supplier's invoice is expected: goods received that no invoice covers, or an issued
// order of services only that none bills.
const invoiceRule: FlagRule = (a, ctx) => {
  const toInvoice = a.receipts.filter((r) =>
    r.status === "issued" && !isDeliveryInvoiced(r.id, ctx.billing) && !fullyReturned(r, a, ctx))
  const unbilled = a.orders.filter((o) => o.status === "issued" && !isBilled(o.id, ctx.billing))
  const services = unbilled.filter((o) => o.lines.every((l) => !l.articleId || !ctx.stocked.has(l.articleId)))
  if (toInvoice.length === 0 && services.length === 0) return []
  // As in sales: a whole order once nothing is left to receive, else what was received.
  const remaining = new Map(orderReceipts(a, ctx).map((p) => [p.order.id, p.remaining]))
  const fulfilsOrder = (r: ProcessDocument, o: ProcessDocument) =>
    a.links.some((l) => l.type === "fulfils" && l.fromId === r.id && l.toId === o.id)
  const wholeOrders = unbilled.filter((o) => (remaining.get(o.id) ?? 0) === 0 &&
    (services.includes(o) || toInvoice.some((r) => fulfilsOrder(r, o))))
  const sourceIds = [
    ...wholeOrders.map((o) => o.id),
    ...toInvoice.filter((r) => !wholeOrders.some((o) => fulfilsOrder(r, o))).map((r) => r.id),
  ]
  const reasons = [...(toInvoice.length > 0 ? ["reçu"] : []), ...(services.length > 0 ? ["prestations"] : [])]
  const hasDraftInvoice = a.invoices.some((d) => d.status === "draft")
  return [{
    key: "invoice" as const,
    label: "Facture attendue",
    detail: reasons.join(", "),
    tone: "green" as const,
    owner: "client" as const,
    actions: hasDraftInvoice ? [] : [{ kind: "invoice" as const, label: "Créer la facture", sourceIds }],
  }]
}

// One "À payer" flag per issued invoice with something still due (payments: slice 5).
const payRule: FlagRule = (a, ctx) =>
  a.invoices.filter((i) => i.status === "issued" && stillDue(i, a) > 0.0005).map((i) => {
    const late = i.dueDate !== null && i.dueDate < ctx.today
    return {
      key: "pay" as const,
      label: "À payer",
      detail: i.dueDate === null ? undefined : late ? `en retard de ${daysBetween(i.dueDate, ctx.today)} j` : `échéance ${formatDate(i.dueDate)}`,
      tone: late ? "amber" as const : "blue" as const,
      owner: "us" as const,
      actions: [{ kind: "open" as const, label: "Voir la facture", href: docHref(i) }],
    }
  })

// An issued quote with no live order or invoice made from it: ours to decide.
const awaitingRule: FlagRule = (a, ctx) =>
  a.quotes.filter((q) => q.status === "issued").flatMap((q) => {
    const followed = a.links.some((l) => l.type === "derived_from" && l.toId === q.id
      && [...a.orders, ...a.invoices].some((d) => d.id === l.fromId && d.status !== "cancelled"))
    if (followed) return []
    const days = daysBetween(q.date, ctx.today)
    return [{
      key: "awaiting_client" as const,
      label: "Devis à décider",
      detail: days === 0 ? "aujourd'hui" : `depuis ${days} j`,
      tone: "blue" as const,
      owner: "us" as const,
      actions: [
        { kind: "derive" as const, label: "Commander", sourceId: q.id, target: DOC_TYPES.purchase_order },
        {
          kind: "cancel" as const, label: "Refusé", documentId: q.id,
          confirm: "Refuser ce devis ? Il sera clos comme perdu.",
        },
      ],
    }]
  })

// Crates of the supplier still with us from this affaire. The return is one draft for the
// supplier's whole account, as in sales.
const cratesRule: FlagRule = (a, ctx) => {
  const held = a.receipts.reduce((sum, r) => {
    const entry = ctx.crates.deliveries.get(r.id)
    return sum + (entry ? entry.delivered - entry.returned : 0)
  }, 0)
  const receipt = a.receipts.find((r) => r.contactId !== null)
  const account = receipt ? ctx.crates.customers.get(customerKey(receipt)) : undefined
  if (held <= 0 || !receipt?.contactId || !account) return []
  const actions: FlagAction[] = account.draftBack
    ? [{ kind: "open", label: "Ouvrir le retour", href: docHref(account.draftBack) }]
    : account.articleId
      ? [{
        kind: "crates_back", label: "Rendre les casiers", organizationId: a.organizationId, contactId: receipt.contactId,
        articleId: account.articleId, quantity: account.out,
        note: account.severalArticles ? "Plusieurs types de casiers : le retour reprend le premier" : undefined,
      }]
      : []
  return [{
    key: "crates", label: `${held} casier${held > 1 ? "s" : ""} à rendre`, tone: "slate", owner: "us", actions,
  }]
}

const FLAG_RULES: FlagRule[] = [draftRule, receiveRule, confirmReceiptRule, invoiceRule, payRule, awaitingRule, cratesRule]

// An order without a receipt, closing or reopening an order, receipts no invoice covers,
// invoices without notes.
function cancelActions(a: PurchaseAffaire, ctx: Context, progress: OrderReceipt[]): FlagAction[] {
  const actions: FlagAction[] = []
  for (const o of a.orders.filter((x) => x.status === "issued")) {
    const received = a.receipts.some((r) => r.status === "issued"
      && a.links.some((l) => l.type === "fulfils" && l.fromId === r.id && l.toId === o.id))
    if (received || isBilled(o.id, ctx.billing)) continue
    actions.push({ kind: "cancel", label: "Annuler la commande", documentId: o.id, confirm: `Annuler la commande ${documentNumber(o)} ?` })
  }
  for (const p of progress) actions.push(...closingActions(p.order, p.remaining > 0, a.receipts, a.links))
  for (const r of a.receipts.filter((x) => x.status === "issued" && !isDeliveryInvoiced(x.id, ctx.billing))) {
    actions.push({
      kind: "cancel", label: `Annuler la réception ${documentNumber(r)}`, documentId: r.id,
      confirm: `Annuler la réception ${documentNumber(r)} ? Le stock sera remis comme avant par des mouvements inverses, à la date du jour.`,
    })
  }
  for (const i of a.invoices.filter((x) => x.status === "issued")) {
    const hasNote = a.links.some((l) => l.type === "corrects" && l.toId === i.id && a.notes.some((n) => n.id === l.fromId && n.status !== "cancelled"))
    if (hasNote) continue
    actions.push({
      kind: "cancel", label: `Annuler la facture ${documentNumber(i)}`, documentId: i.id,
      confirm: `Annuler la facture ${documentNumber(i)} ? Les marchandises restent en stock et les réceptions pourront être facturées à nouveau.`,
    })
  }
  return actions
}

function stageOf(a: Pick<PurchaseAffaire, "documents" | "flags">): PurchaseStage {
  const has = (key: Flag["key"]) => a.flags.some((f) => f.key === key)
  if (has("lost") || has("cancelled")) return "lost"
  if (has("done")) return "done"
  if (!a.documents.some((d) => d.status === "issued")) return "draft"
  if (has("receive")) return "receive"
  if (has("confirm_delivery")) return "confirm"
  if (has("invoice")) return "invoice"
  if (has("pay")) return "pay"
  if (has("awaiting_client")) return "quote"
  if (has("draft")) return "draft"
  return "done"
}
