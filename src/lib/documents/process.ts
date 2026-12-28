// The sales process overview ("Ventes"): documents are grouped into affaires
// (a quote, its order, deliveries, returns...) and each affaire gets flags telling
// what is pending. Pure: no database calls, the loaded rows come in as arguments.
import { DOC_TYPES, docHref, docTypeOf, documentNumber, type DocType } from "@/lib/documents/kinds"
import { isBilled, isDeliveryInvoiced, type BillingState } from "@/lib/documents/invoicing"

export type ProcessLine = { articleId: string | null; packagingId: string | null; quantity: number; baseQuantity: number }

export type ProcessDocument = {
  id: string
  kind: string
  subtype: string | null
  flow: string
  status: string
  number: string | null
  externalNumber: string | null              // the other side's own number
  date: string
  createdAt: string
  organizationId: string
  contactId: string | null
  contactName: string
  total: number | null
  deliveredAt: string | null                 // delivery notes: when the goods reached the customer
  dueDate: string | null                     // invoices: payment due date
  closed: boolean                            // issued orders: the rest is no longer awaited
  lines: ProcessLine[]
}

// from = the newer document, to = the document it comes from.
export type ProcessLink = { fromId: string; toId: string; type: string }

export type FlagKey =
  | "draft" | "awaiting_client" | "deliver" | "confirm_delivery" | "crates" | "invoice" | "collect" | "done" | "cancelled" | "lost"
  | "receive" | "pay"                        // purchases (see purchase-process.ts)

// Who has to move: "us" (our move) or "client" (we are waiting on the other side: the
// customer, or the supplier on a purchase).
export type Owner = "us" | "client"

// Where an affaire stands in the sales pipeline (see stageOf).
export type Stage = "draft" | "quote" | "deliver" | "confirm" | "invoice" | "collect" | "done" | "lost"

export type FlagAction =
  | { kind: "open"; label: string; href: string }
  | { kind: "derive"; label: string; sourceId: string; target: DocType }
  | { kind: "cancel"; label: string; documentId: string; confirm: string }
  | { kind: "delete_draft"; label: string; documentId: string; confirm: string }
  // close an order (stop waiting for the rest) or reopen it; only closing asks first
  | { kind: "close_order"; label: string; documentId: string; closed: boolean; confirm?: string }
  | { kind: "confirm_delivery"; label: string; documentId: string; number: string }   // opens the delivery dialog
  | {                                                // a customer-level draft of returned crates
    kind: "crates_back"; label: string; organizationId: string; contactId: string
    articleId: string; quantity: number; note?: string
  }
  | { kind: "invoice"; label: string; sourceIds: string[] }   // create an invoice from these orders / delivery notes
  | { kind: "soon"; label: string; hint: string }      // not available yet (unused for now; never rendered)

export type Flag = {
  key: FlagKey
  label: string
  detail?: string
  hint?: string                              // tooltip
  tone: "amber" | "blue" | "violet" | "slate" | "green" | "muted"
  owner: Owner
  actions: FlagAction[]
}

// What one delivery note holds in the customer's crate account (computed on every load).
export type DeliveryCrates = {
  delivered: number
  returned: number
  returns: { documentId: string; number: string; quantity: number }[]   // the returns that covered it, with the portion
}

export type CrateReturn = {
  document: ProcessDocument
  portion: number                            // crates of this return that covered this affaire's delivery notes
  total: number                              // crates of the whole return
}

export type Affaire = {
  id: string
  documents: ProcessDocument[]               // in date order
  organizationId: string
  contactName: string
  quotes: ProcessDocument[]
  orders: ProcessDocument[]
  deliveries: ProcessDocument[]
  invoices: ProcessDocument[]                // invoices (not notes)
  notes: ProcessDocument[]                   // credit and debit notes
  links: ProcessLink[]
  amount: number | null
  linesToDeliver: number                     // order lines still to deliver
  orderLinesTotal: number
  linesDropped: number                       // undelivered lines of closed orders, no longer awaited
  closed: boolean                            // one of its orders is closed
  cratesDelivered: number                    // sums over the affaire's delivery notes
  cratesReturned: number
  cratesOut: number
  deliveryCrates: Record<string, DeliveryCrates>   // per delivery note id
  crateReturns: CrateReturn[]                // returns that covered its delivery notes (or are attached drafts)
  cancelActions: FlagAction[]                // cancel, close or reopen (not the flags' own "Refusé")
  flags: Flag[]
  stage: Stage
  owner: Owner | null                        // owner of the first flag; null once closed
}

export type ProcessInput = {
  documents: ProcessDocument[]
  links: ProcessLink[]
  returnableArticleIds: Set<string>
  stockedArticleIds: Set<string>             // articles kept in stock (services and expenses are not)
}

const lineKey = (articleId: string, packagingId: string | null) => `${articleId}|${packagingId ?? ""}`

export const byDate = (a: ProcessDocument, b: ProcessDocument) =>
  a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)

const isSubtype = (d: ProcessDocument, subtype: string) => d.kind === "stock" && d.subtype === subtype

// ---- crate accounts --------------------------------------------------------------
// Crates are one account per organization and customer, not per affaire: the issued
// returns are allocated first-in first-out to the oldest delivery notes. Computed on
// every load, never stored. Purchases use it the other way round: a supplier's crates
// that came in on receipts and that we have to send back.

type CustomerCrates = {
  out: number                                // crates still at the customer, across all affaires
  articleId: string | null                   // the crate article a return draft starts with
  severalArticles: boolean
  oldestOutId: string | null                 // oldest delivery note with crates still out
  draftBack: ProcessDocument | null          // a draft return already started
}

export type CrateAccounts = {
  deliveries: Map<string, DeliveryCrates>
  customers: Map<string, CustomerCrates>
  surplus: Map<string, number>               // issued return -> crates returned beyond what was delivered
  allocated: Map<string, number>             // issued return -> crates that covered delivery notes
}

export const customerKey = (d: ProcessDocument) => `${d.organizationId}|${d.contactId}`

export function crateAccounts(
  documents: ProcessDocument[], returnable: Set<string>, movedBy: "delivery" | "receipt" = "delivery",
): CrateAccounts {
  const accounts: CrateAccounts = { deliveries: new Map(), customers: new Map(), surplus: new Map(), allocated: new Map() }
  const perCustomer = new Map<string, ProcessDocument[]>()
  for (const d of documents) {
    if (!d.contactId || !(isSubtype(d, movedBy) || isSubtype(d, "returnable_back"))) continue
    const k = customerKey(d)
    perCustomer.set(k, [...(perCustomer.get(k) ?? []), d])
  }
  for (const [key, docs] of perCustomer) {
    const deliveries = docs.filter((d) => isSubtype(d, movedBy) && d.status === "issued").sort(byDate)
    const returns = docs.filter((d) => isSubtype(d, "returnable_back") && d.status === "issued").sort(byDate)
    for (const d of deliveries) {
      accounts.deliveries.set(d.id, { delivered: returnableQuantity(d, returnable), returned: 0, returns: [] })
    }
    for (const r of returns) {
      const total = returnableQuantity(r, returnable)
      let left = total
      for (const d of deliveries) {
        const entry = accounts.deliveries.get(d.id)!
        const take = Math.min(left, entry.delivered - entry.returned)
        if (take <= 0) continue
        entry.returned += take
        entry.returns.push({ documentId: r.id, number: documentNumber(r), quantity: take })
        left -= take
      }
      accounts.allocated.set(r.id, total - left)
      if (left > 0) accounts.surplus.set(r.id, left)
    }
    const open = deliveries.filter((d) => {
      const e = accounts.deliveries.get(d.id)!
      return e.delivered - e.returned > 0
    })
    const articleIds = new Set<string>()
    for (const d of open) for (const l of d.lines) if (l.articleId && returnable.has(l.articleId)) articleIds.add(l.articleId)
    accounts.customers.set(key, {
      out: open.reduce((sum, d) => {
        const e = accounts.deliveries.get(d.id)!
        return sum + e.delivered - e.returned
      }, 0),
      articleId: [...articleIds][0] ?? null,
      severalArticles: articleIds.size > 1,
      oldestOutId: open[0]?.id ?? null,
      draftBack: docs.find((d) => isSubtype(d, "returnable_back") && d.status === "draft") ?? null,
    })
  }
  return accounts
}

// ---- grouping ----------------------------------------------------------------

// Documents joined by links, directly or not, under one key.
export function groupByLinks(documents: ProcessDocument[], links: ProcessLink[]): Map<string, ProcessDocument[]> {
  const parent = new Map<string, string>()
  for (const l of links) for (const id of [l.fromId, l.toId]) parent.set(id, id)
  for (const d of documents) parent.set(d.id, d.id)
  const find = (x: string): string => {
    let root = x
    while (parent.get(root) !== root) root = parent.get(root) as string
    parent.set(x, root)
    return root
  }
  for (const l of links) parent.set(find(l.fromId), find(l.toId))
  const groups = new Map<string, ProcessDocument[]>()
  for (const d of documents) {
    const root = find(d.id)
    groups.set(root, [...(groups.get(root) ?? []), d])
  }
  return groups
}

// today: "YYYY-MM-DD", passed in so this stays pure.
export function groupAffaires(input: ProcessInput, today: string): Affaire[] {
  const { documents, links, returnableArticleIds, stockedArticleIds } = input
  const byId = new Map(documents.map((d) => [d.id, d]))
  // Returns of crates belong to the customer's account, not to one affaire: their links do not group.
  const usable = links.filter((l) => byId.has(l.fromId) && byId.has(l.toId) && !isSubtype(byId.get(l.fromId)!, "returnable_back"))
  const crates = crateAccounts(documents, returnableArticleIds)
  const groups = groupByLinks(documents.filter((d) => !isSubtype(d, "returnable_back")), usable)
  const groupOfDelivery = new Map<string, string>()
  for (const [root, docs] of groups) for (const d of docs) groupOfDelivery.set(d.id, root)

  // Which returns attach to which affaire (a return can attach to several), and which stand alone.
  const attached = new Map<string, CrateReturn[]>()
  const attach = (root: string, document: ProcessDocument, portion: number) => {
    const list = attached.get(root) ?? []
    const existing = list.find((c) => c.document.id === document.id)
    if (existing) existing.portion += portion
    else list.push({ document, portion, total: returnableQuantity(document, returnableArticleIds) })
    attached.set(root, list)
  }
  const alone: ProcessDocument[] = []
  for (const r of documents.filter((d) => isSubtype(d, "returnable_back"))) {
    if (r.status === "issued") {
      let covered = false
      for (const [deliveryId, entry] of crates.deliveries) {
        const portion = entry.returns.find((x) => x.documentId === r.id)?.quantity
        const root = groupOfDelivery.get(deliveryId)
        if (portion && root) { attach(root, r, portion); covered = true }
      }
      if (!covered || (crates.surplus.get(r.id) ?? 0) > 0) alone.push(r)
    } else if (r.status === "draft" && r.contactId) {
      const oldest = crates.customers.get(customerKey(r))?.oldestOutId
      const root = oldest ? groupOfDelivery.get(oldest) : undefined
      if (root) attach(root, r, 0)
      else alone.push(r)
    } else {
      alone.push(r)
    }
  }

  const affaires = [...groups.entries()].map(([root, docs]) => {
    const own = [...docs].sort(byDate)
    const crateReturns = attached.get(root) ?? []
    const sorted = [...own, ...crateReturns.map((c) => c.document)].sort(byDate)
    const ids = new Set(own.map((d) => d.id))
    return buildAffaire(
      own[0].id, sorted, crateReturns, usable.filter((l) => ids.has(l.fromId)),
      crates, returnableArticleIds, stockedArticleIds, today,
    )
  })
  for (const r of alone) {
    affaires.push(buildAffaire(r.id, [r], [{ document: r, portion: 0, total: returnableQuantity(r, returnableArticleIds) }], [],
      crates, returnableArticleIds, stockedArticleIds, today))
  }
  // Most recent activity first.
  return affaires.sort((a, b) => lastDate(b).localeCompare(lastDate(a)))
}

const lastDate = (a: Affaire) => a.documents[a.documents.length - 1].date

function buildAffaire(
  id: string, documents: ProcessDocument[], crateReturns: CrateReturn[], links: ProcessLink[],
  crates: CrateAccounts, returnable: Set<string>, stocked: Set<string>, today: string,
): Affaire {
  const quotes = documents.filter((d) => d.kind === "quote")
  const orders = documents.filter((d) => d.kind === "order")
  const deliveries = documents.filter((d) => isSubtype(d, "delivery"))
  const invoices = documents.filter((d) => d.kind === "invoice" && d.subtype === null)
  const notes = documents.filter((d) => d.kind === "invoice" && d.subtype !== null)
  const live = (d: ProcessDocument) => d.status !== "cancelled"

  // Issued invoices (with their notes) say what the affaire is worth; before them, the orders, else the quotes.
  const issuedInvoices = invoices.filter((d) => d.status === "issued")
  const liveOrders = orders.filter(live)
  // A draft invoice made from nothing else counts too.
  const amountDocs = [issuedInvoices, liveOrders, quotes.filter(live), invoices.filter(live)].find((docs) => docs.length > 0) ?? []
  const amounts = amountDocs.map((d) => (d.kind === "order" ? orderValue(d, deliveries, links) : d.total)).filter((t): t is number => t !== null)
  let amount = amounts.length > 0 ? amounts.reduce((s, t) => s + t, 0) : null
  if (amount !== null && issuedInvoices.length > 0) {
    for (const n of notes.filter((x) => x.status === "issued")) {
      amount += (n.subtype === "credit_note" ? -1 : 1) * (n.total ?? 0)
    }
  }

  const deliveryCrates: Record<string, DeliveryCrates> = {}
  for (const d of deliveries) {
    const entry = crates.deliveries.get(d.id)
    if (entry) deliveryCrates[d.id] = entry
  }
  const entries = Object.values(deliveryCrates)
  const cratesDelivered = entries.reduce((s, e) => s + e.delivered, 0)
  const cratesReturned = entries.reduce((s, e) => s + e.returned, 0)

  const draft: Affaire = {
    id,
    documents,
    organizationId: documents[0].organizationId,
    contactName: documents.find((d) => d.contactName)?.contactName ?? "",
    quotes, orders, deliveries, invoices, notes, links, amount,
    linesToDeliver: 0, orderLinesTotal: 0, linesDropped: 0, closed: orders.some((o) => o.closed),
    cratesDelivered, cratesReturned, cratesOut: cratesDelivered - cratesReturned,
    deliveryCrates, crateReturns, cancelActions: [],
    flags: [], stage: "draft", owner: null,
  }
  const contactId = documents.find((d) => d.contactId)?.contactId ?? null
  const ctx: Context = {
    returnable, stocked, today, byId: new Map(documents.map((d) => [d.id, d])),
    customer: contactId ? crates.customers.get(`${draft.organizationId}|${contactId}`) ?? null : null,
    contactId,
    billing: {
      links,
      liveInvoices: new Set(invoices.filter(live).map((d) => d.id)),
    },
  }
  const progress = orderProgress(draft, ctx)
  draft.linesToDeliver = progress.reduce((s, p) => s + p.remaining.length, 0)
  draft.orderLinesTotal = progress.reduce((s, p) => s + p.total, 0)
  draft.linesDropped = progress.reduce((s, p) => s + p.dropped, 0)
  draft.flags = withClosingFlag(FLAG_RULES.flatMap((rule) => rule(draft, ctx)), draft)
  draft.cancelActions = cancelActions(draft, progress)
  draft.stage = stageOf(draft)
  draft.owner = draft.stage === "done" || draft.stage === "lost" ? null : draft.flags[0]?.owner ?? null
  return draft
}

export const CLOSE_ORDER_CONFIRM =
  "Clôturer cette commande ? Le reste ne sera plus attendu. Rien ne change dans le stock ni dans les factures. Vous pourrez la rouvrir."

// What a closed order is worth before any invoice: its issued deliveries or receipts when
// all their totals are known, else the order's own total.
export function orderValue(order: ProcessDocument, moves: ProcessDocument[], links: ProcessLink[]): number | null {
  if (!order.closed) return order.total
  const totals = moves
    .filter((m) => m.status === "issued" && links.some((l) => l.type === "fulfils" && l.fromId === m.id && l.toId === order.id))
    .map((m) => m.total)
  return totals.length > 0 && totals.every((t): t is number => t !== null) ? totals.reduce((s, t) => s + t, 0) : order.total
}

// "Clôturer" an order partly delivered or received, or "Rouvrir" a closed one. `remaining`:
// some of the order is still awaited. `moves`: the affaire's deliveries or receipts.
export function closingActions(
  order: ProcessDocument, remaining: boolean, moves: ProcessDocument[], links: ProcessLink[],
): FlagAction[] {
  if (order.closed) return [{ kind: "close_order", label: "Rouvrir la commande", documentId: order.id, closed: false }]
  const own = moves.filter((m) => links.some((l) => l.type === "fulfils" && l.fromId === m.id && l.toId === order.id))
  if (!remaining || own.some((m) => m.status === "draft") || !own.some((m) => m.status === "issued")) return []
  return [{ kind: "close_order", label: "Clôturer la commande", documentId: order.id, closed: true, confirm: CLOSE_ORDER_CONFIRM }]
}

// "Annuler la commande" (an issued order with no issued delivery note), closing or
// reopening an order, and "Annuler le BL" for each issued delivery note. "Refusé" lives
// on the quote's own flag.
function cancelActions(a: Affaire, progress: OrderProgress[]): FlagAction[] {
  const actions: FlagAction[] = []
  for (const o of a.orders.filter((x) => x.status === "issued")) {
    const hasDelivery = a.links.some((l) => {
      if (l.type !== "fulfils" || l.toId !== o.id) return false
      return a.deliveries.some((d) => d.id === l.fromId && d.status === "issued")
    })
    if (hasDelivery) continue
    actions.push({
      kind: "cancel", label: "Annuler la commande", documentId: o.id,
      confirm: `Annuler la commande ${documentNumber(o)} ?`,
    })
  }
  for (const p of progress) actions.push(...closingActions(p.order, p.remaining.length > 0, a.deliveries, a.links))
  for (const d of a.deliveries.filter((x) => x.status === "issued")) {
    actions.push({
      kind: "cancel", label: `Annuler le BL ${documentNumber(d)}`, documentId: d.id,
      confirm: `Annuler le bon de livraison ${documentNumber(d)} ? Le stock sera remis comme avant par des mouvements inverses, à la date du jour.`,
    })
  }
  return actions
}

// Total of a stage; null when none of its affaires has an amount (e.g. unpriced deliveries).
export function stageAmount(affaires: { amount: number | null }[]): number | null {
  const known = affaires.map((a) => a.amount).filter((n): n is number => n !== null)
  return known.length > 0 ? known.reduce((s, n) => s + n, 0) : null
}

// The row's single primary button (first action of the FIRST flag only; none if that flag
// has no action) and the other actions of the affaire, for the split button's menu.
export type ActionItem = { action: FlagAction; flag: Flag | null }

export function affaireActions(a: Pick<Affaire, "flags" | "cancelActions">): { primary: ActionItem | null; others: ActionItem[] } {
  const all: ActionItem[] = [
    ...a.flags.flatMap((flag) => flag.actions.map((action) => ({ action, flag }))),
    ...a.cancelActions.map((action) => ({ action, flag: null })),
  ]
  const primary = a.flags[0]?.actions[0] ?? null
  const primaryItem = primary ? all.find((i) => i.action === primary) ?? null : null
  return { primary: primaryItem, others: all.filter((i) => i !== primaryItem) }
}

// ---- measures ------------------------------------------------------------------

type Context = {
  returnable: Set<string>
  stocked: Set<string>
  today: string
  byId: Map<string, ProcessDocument>
  customer: CustomerCrates | null            // the customer's crate account, across all its affaires
  contactId: string | null
  billing: BillingState                      // which orders and delivery notes invoices already cover
}

type OrderProgress = { order: ProcessDocument; total: number; remaining: string[]; dropped: number }

// Per issued order: what is still to deliver (order quantity minus issued deliveries
// linked by "fulfils"), per article and packaging. Only stocked articles are delivered:
// services, expenses and free-text lines never need a delivery. A closed order has nothing
// remaining: its undelivered lines are "dropped".
function orderProgress(a: Affaire, ctx: Context): OrderProgress[] {
  return a.orders.filter((o) => o.status === "issued").map((order) => {
    const delivered = new Map<string, number>()
    for (const l of a.links) {
      if (l.type !== "fulfils" || l.toId !== order.id) continue
      const delivery = ctx.byId.get(l.fromId)
      if (!delivery || delivery.status !== "issued") continue
      for (const line of delivery.lines) {
        if (!line.articleId) continue
        const k = lineKey(line.articleId, line.packagingId)
        delivered.set(k, (delivered.get(k) ?? 0) + line.quantity)
      }
    }
    const ordered = new Map<string, number>()
    for (const line of order.lines) {
      if (!line.articleId || !ctx.stocked.has(line.articleId)) continue
      const k = lineKey(line.articleId, line.packagingId)
      ordered.set(k, (ordered.get(k) ?? 0) + line.quantity)
    }
    const remaining = [...ordered].filter(([k, q]) => q - (delivered.get(k) ?? 0) > 0).map(([k]) => k)
    return { order, total: ordered.size, remaining: order.closed ? [] : remaining, dropped: order.closed ? remaining.length : 0 }
  })
}

// Lines that are never delivered (services, expenses, free text): invoiced without a delivery.
const hasServiceLines = (order: ProcessDocument, ctx: Context) =>
  order.lines.some((l) => !l.articleId || !ctx.stocked.has(l.articleId))

function returnableQuantity(d: ProcessDocument, returnable: Set<string>): number {
  return d.lines.reduce((s, l) => s + (l.articleId && returnable.has(l.articleId) ? l.quantity : 0), 0)
}

// ---- flags -----------------------------------------------------------------------
// Each rule returns the flags it raises for an affaire. The list is ordered: the
// first flag of an affaire is its "Prochaine étape". To add a flag, write a rule
// and put it in the right place of FLAG_RULES.

type FlagRule = (a: Affaire, ctx: Context) => Flag[]

const draftRule: FlagRule = (a) =>
  a.documents.filter((d) => d.status === "draft").map((d) => ({
    key: "draft" as const,
    label: "Brouillon à émettre",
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

const DAY_MS = 24 * 60 * 60 * 1000
export const daysBetween = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS))

// An issued quote with no live order or direct invoice: we wait for the customer.
const awaitingClientRule: FlagRule = (a, ctx) =>
  a.quotes.filter((q) => q.status === "issued").flatMap((q) => {
    const followed = a.links.some((l) => l.type === "derived_from" && l.toId === q.id
      && [...a.orders, ...a.invoices].some((d) => d.id === l.fromId && d.status !== "cancelled"))
    if (followed) return []
    const days = daysBetween(q.date, ctx.today)
    return [{
      key: "awaiting_client" as const,
      label: "En attente du client",
      detail: days === 0 ? "aujourd'hui" : `depuis ${days} j`,
      tone: "blue" as const,
      owner: "client" as const,
      actions: [
        { kind: "derive" as const, label: "Commande reçue", sourceId: q.id, target: DOC_TYPES.order },
        {
          kind: "cancel" as const, label: "Refusé", documentId: q.id,
          confirm: "Le client a refusé ce devis ? Le devis sera clos comme perdu.",
        },
      ],
    }]
  })

const deliverRule: FlagRule = (a, ctx) =>
  orderProgress(a, ctx).filter((p) => p.remaining.length > 0).map((p) => {
    const draftDelivery = a.deliveries.find((d) =>
      d.status === "draft" && a.links.some((l) => l.type === "fulfils" && l.fromId === d.id && l.toId === p.order.id))
    const n = p.remaining.length
    const actions: FlagAction[] = [
      draftDelivery
        ? { kind: "open", label: "Ouvrir le BL", href: docHref(draftDelivery) }
        : { kind: "derive", label: "Créer le BL", sourceId: p.order.id, target: DOC_TYPES.delivery },
    ]
    if (!isBilled(p.order.id, ctx.billing)) {
      actions.push({ kind: "invoice", label: "Facturer avant livraison", sourceIds: [p.order.id] })
    }
    return {
      key: "deliver" as const,
      label: "À livrer",
      detail: `${n} ligne${n > 1 ? "s" : ""}`,
      tone: "violet" as const,
      owner: "us" as const,
      actions,
    }
  })

// An issued delivery note whose arrival at the customer is not confirmed yet.
const confirmDeliveryRule: FlagRule = (a) =>
  a.deliveries.filter((d) => d.status === "issued" && !d.deliveredAt).map((d) => ({
    key: "confirm_delivery" as const,
    label: "Livraison à confirmer",
    detail: documentNumber(d),
    tone: "violet" as const,
    owner: "us" as const,
    actions: [{ kind: "confirm_delivery" as const, label: "Confirmer la livraison", documentId: d.id, number: documentNumber(d) }],
  }))

// Crates still out for this affaire. The return is one draft for the whole customer account.
const cratesRule: FlagRule = (a, ctx) => {
  if (a.cratesOut <= 0) return []
  const customer = ctx.customer
  const draftBack = customer?.draftBack ?? null
  const actions: FlagAction[] = draftBack
    ? [{ kind: "open", label: "Ouvrir le retour", href: docHref(draftBack) }]
    : customer && customer.articleId && ctx.contactId
      ? [{
        kind: "crates_back", label: "Retour casiers", organizationId: a.organizationId, contactId: ctx.contactId,
        articleId: customer.articleId, quantity: customer.out,
        note: customer.severalArticles ? "Plusieurs types de casiers : le retour reprend le premier" : undefined,
      }]
      : []
  return [{
    key: "crates" as const,
    label: `${a.cratesOut} casier${a.cratesOut > 1 ? "s" : ""} à récupérer`,
    tone: "slate" as const,
    owner: "client" as const,
    actions,
  }]
}

// One "À facturer" flag per affaire, whatever the reasons: goods delivered, services ordered.
// Raised by an issued delivery note no invoice covers, or an issued order with service lines
// that no invoice bills. A draft invoice is shown by its own flag, so no action here then.
const invoiceRule: FlagRule = (a, ctx) => {
  const toInvoice = a.deliveries.filter((d) => d.status === "issued" && !isDeliveryInvoiced(d.id, ctx.billing))
  const unbilled = a.orders.filter((o) => o.status === "issued" && !isBilled(o.id, ctx.billing))
  const servicesPending = unbilled.filter((o) => hasServiceLines(o, ctx))
  if (toInvoice.length === 0 && servicesPending.length === 0) return []
  const reasons = [
    ...(toInvoice.length > 0 ? ["livré"] : []),
    ...(servicesPending.length > 0 ? ["prestations"] : []),
  ]
  // What "Créer la facture" bills: a whole order once nothing is left to deliver (its
  // delivery notes and services come with it); otherwise only what was delivered, from the
  // delivery notes (an order still being delivered is invoiced in full by "Facturer avant
  // livraison", not here).
  const remaining = new Map(orderProgress(a, ctx).map((p) => [p.order.id, p.remaining.length]))
  const fulfilsOrder = (d: ProcessDocument, o: ProcessDocument) =>
    a.links.some((l) => l.type === "fulfils" && l.fromId === d.id && l.toId === o.id)
  const wholeOrders = unbilled.filter((o) => (remaining.get(o.id) ?? 0) === 0 &&
    (hasServiceLines(o, ctx) || toInvoice.some((d) => fulfilsOrder(d, o))))
  const sourceIds = [
    ...wholeOrders.map((o) => o.id),
    ...toInvoice.filter((d) => !wholeOrders.some((o) => fulfilsOrder(d, o))).map((d) => d.id),
  ]
  // Only services pending on an order still being delivered: the order itself.
  if (sourceIds.length === 0) sourceIds.push(...servicesPending.map((o) => o.id))
  const hasDraftInvoice = a.invoices.some((d) => d.status === "draft")
  return [{
    key: "invoice" as const,
    label: "À facturer",
    detail: reasons.join(", "),
    tone: "green" as const,
    owner: "us" as const,
    actions: hasDraftInvoice ? [] : [{ kind: "invoice" as const, label: "Créer la facture", sourceIds }],
  }]
}

export const formatDate = (iso: string) => iso.split("-").reverse().join("/")

// What an issued invoice still asks of the customer: its total plus debit notes minus credit notes.
export function stillDue(invoice: ProcessDocument, a: Pick<Affaire, "links" | "notes">): number {
  let due = invoice.total ?? 0
  for (const l of a.links) {
    if (l.type !== "corrects" || l.toId !== invoice.id) continue
    const note = a.notes.find((n) => n.id === l.fromId)
    if (!note || note.status !== "issued") continue
    due += (note.subtype === "credit_note" ? -1 : 1) * (note.total ?? 0)
  }
  return due
}

// One "À encaisser" flag per issued invoice with something still due.
const collectRule: FlagRule = (a, ctx) =>
  a.invoices.filter((i) => i.status === "issued" && stillDue(i, a) > 0.0005).map((i) => {
    const late = i.dueDate !== null && i.dueDate < ctx.today
    return {
      key: "collect" as const,
      label: "À encaisser",
      detail: i.dueDate === null ? undefined : late ? `en retard de ${daysBetween(i.dueDate, ctx.today)} j` : `échéance ${formatDate(i.dueDate)}`,
      tone: late ? "amber" as const : "blue" as const,
      owner: "client" as const,
      actions: [{ kind: "open" as const, label: "Voir la facture", href: docHref(i) }],
    }
  })

// Our moves first, then what we wait on.
const FLAG_RULES: FlagRule[] = [
  draftRule, deliverRule, confirmDeliveryRule, invoiceRule, collectRule, awaitingClientRule, cratesRule,
]

// Finished, lost or cancelled: only when no rule above raised anything.
export function withClosingFlag(flags: Flag[], a: Pick<Affaire, "documents" | "quotes" | "orders">): Flag[] {
  if (flags.length > 0) return flags
  if (a.documents.every((d) => d.status === "cancelled")) {
    return a.quotes.length > 0 && a.orders.length === 0
      ? [{ key: "lost", label: "Perdu", tone: "muted", owner: "us", actions: [] }]
      : [{ key: "cancelled", label: "Annulé", tone: "muted", owner: "us", actions: [] }]
  }
  if (a.documents.some((d) => d.status === "issued")) {
    return [{ key: "done", label: "Terminé", tone: "green", owner: "us", actions: [] }]
  }
  return flags
}

// ---- pipeline stage ------------------------------------------------------------------
// The single rule placing an affaire in the pipeline, from its flags and documents:
//  - "lost":    closed as Perdu or Annulé
//  - "done":    closed as Terminé
//  - "draft":   nothing issued yet (only draft documents), or only drafts left to issue
//  - "deliver": any "À livrer" flag (ours, takes priority over what follows)
//  - "confirm": "Livraison à confirmer" and nothing to deliver
//  - "invoice": "À facturer" and nothing to deliver or confirm
//  - "collect": "À encaisser" (an issued invoice still due) and nothing above
//  - "quote":   "En attente du client" and nothing of ours pending except drafts
//  - crates never decide the stage
export function stageOf(a: Pick<Affaire, "documents" | "flags">): Stage {
  const has = (key: FlagKey) => a.flags.some((f) => f.key === key)
  if (has("lost") || has("cancelled")) return "lost"
  if (has("done")) return "done"
  if (!a.documents.some((d) => d.status === "issued")) return "draft"
  if (has("deliver")) return "deliver"
  if (has("confirm_delivery")) return "confirm"
  if (has("invoice")) return "invoice"
  if (has("collect")) return "collect"
  if (has("awaiting_client")) return "quote"
  if (has("draft")) return "draft"
  return "done"
}
