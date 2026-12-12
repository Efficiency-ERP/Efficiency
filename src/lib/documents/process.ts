// The sales process overview ("Ventes"): documents are grouped into affaires
// (a quote, its order, deliveries, returns...) and each affaire gets flags telling
// what is pending. Pure: no database calls, the loaded rows come in as arguments.
import { DOC_TYPES, docHref, docTypeOf, documentNumber, type DocType } from "@/lib/documents/kinds"

export type ProcessLine = { articleId: string | null; packagingId: string | null; quantity: number }

export type ProcessDocument = {
  id: string
  kind: string
  subtype: string | null
  status: string
  number: string | null
  date: string
  createdAt: string
  organizationId: string
  contactId: string | null
  contactName: string
  total: number | null
  deliveredAt: string | null                 // delivery notes: when the goods reached the customer
  lines: ProcessLine[]
}

// from = the newer document, to = the document it comes from.
export type ProcessLink = { fromId: string; toId: string; type: string }

export type FlagKey =
  | "draft" | "awaiting_client" | "deliver" | "confirm_delivery" | "crates" | "invoice" | "done" | "cancelled" | "lost"

// Who has to move: "us" (our move) or "client" (we are waiting on the customer).
export type Owner = "us" | "client"

// Where an affaire stands in the sales pipeline (see stageOf).
export type Stage = "draft" | "quote" | "deliver" | "confirm" | "invoice" | "done" | "lost"

export type FlagAction =
  | { kind: "open"; label: string; href: string }
  | { kind: "derive"; label: string; sourceId: string; target: DocType }
  | { kind: "cancel"; label: string; documentId: string; confirm: string }
  | { kind: "delete_draft"; label: string; documentId: string; confirm: string }
  | { kind: "confirm_delivery"; label: string; documentId: string; number: string }   // opens the delivery dialog
  | {                                                // a customer-level draft of returned crates
    kind: "crates_back"; label: string; organizationId: string; contactId: string
    articleId: string; quantity: number; note?: string
  }
  | { kind: "soon"; label: string; hint: string }      // not available yet: shown disabled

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
  links: ProcessLink[]
  amount: number | null
  linesToDeliver: number                     // order lines still to deliver
  orderLinesTotal: number
  cratesDelivered: number                    // sums over the affaire's delivery notes
  cratesReturned: number
  cratesOut: number
  deliveryCrates: Record<string, DeliveryCrates>   // per delivery note id
  crateReturns: CrateReturn[]                // returns that covered its delivery notes (or are attached drafts)
  cancelActions: FlagAction[]                // cancel an order / delivery notes (not the flags' own "Refusé")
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

const byDate = (a: ProcessDocument, b: ProcessDocument) =>
  a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)

const isSubtype = (d: ProcessDocument, subtype: string) => d.kind === "stock" && d.subtype === subtype

// ---- crate accounts --------------------------------------------------------------
// Crates are one account per organization and customer, not per affaire: the issued
// returns are allocated first-in first-out to the oldest delivery notes. Computed on
// every load, never stored.

type CustomerCrates = {
  out: number                                // crates still at the customer, across all affaires
  articleId: string | null                   // the crate article a return draft starts with
  severalArticles: boolean
  oldestOutId: string | null                 // oldest delivery note with crates still out
  draftBack: ProcessDocument | null          // a draft return already started
}

type CrateAccounts = {
  deliveries: Map<string, DeliveryCrates>
  customers: Map<string, CustomerCrates>
  surplus: Map<string, number>               // issued return -> crates returned beyond what was delivered
  allocated: Map<string, number>             // issued return -> crates that covered delivery notes
}

const customerKey = (d: ProcessDocument) => `${d.organizationId}|${d.contactId}`

function crateAccounts(documents: ProcessDocument[], returnable: Set<string>): CrateAccounts {
  const accounts: CrateAccounts = { deliveries: new Map(), customers: new Map(), surplus: new Map(), allocated: new Map() }
  const perCustomer = new Map<string, ProcessDocument[]>()
  for (const d of documents) {
    if (!d.contactId || !(isSubtype(d, "delivery") || isSubtype(d, "returnable_back"))) continue
    const k = customerKey(d)
    perCustomer.set(k, [...(perCustomer.get(k) ?? []), d])
  }
  for (const [key, docs] of perCustomer) {
    const deliveries = docs.filter((d) => isSubtype(d, "delivery") && d.status === "issued").sort(byDate)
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

// today: "YYYY-MM-DD", passed in so this stays pure.
export function groupAffaires(input: ProcessInput, today: string): Affaire[] {
  const { documents, links, returnableArticleIds, stockedArticleIds } = input
  const byId = new Map(documents.map((d) => [d.id, d]))
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let root = x
    while (parent.get(root) !== root) root = parent.get(root) as string
    parent.set(x, root)
    return root
  }
  for (const d of documents) parent.set(d.id, d.id)
  // Returns of crates belong to the customer's account, not to one affaire: their links do not group.
  const usable = links.filter((l) => byId.has(l.fromId) && byId.has(l.toId) && !isSubtype(byId.get(l.fromId)!, "returnable_back"))
  for (const l of usable) parent.set(find(l.fromId), find(l.toId))

  const crates = crateAccounts(documents, returnableArticleIds)
  const groups = new Map<string, ProcessDocument[]>()
  for (const d of documents) {
    if (isSubtype(d, "returnable_back")) continue
    const root = find(d.id)
    groups.set(root, [...(groups.get(root) ?? []), d])
  }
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
  const live = (d: ProcessDocument) => d.status !== "cancelled"

  const liveOrders = orders.filter(live)
  const amountDocs = liveOrders.length > 0 ? liveOrders : quotes.filter(live)
  const amounts = amountDocs.map((d) => d.total).filter((t): t is number => t !== null)
  const amount = amounts.length > 0 ? amounts.reduce((s, t) => s + t, 0) : null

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
    quotes, orders, deliveries, links, amount,
    linesToDeliver: 0, orderLinesTotal: 0,
    cratesDelivered, cratesReturned, cratesOut: cratesDelivered - cratesReturned,
    deliveryCrates, crateReturns, cancelActions: [],
    flags: [], stage: "draft", owner: null,
  }
  const contactId = documents.find((d) => d.contactId)?.contactId ?? null
  const ctx: Context = {
    returnable, stocked, today, byId: new Map(documents.map((d) => [d.id, d])),
    customer: contactId ? crates.customers.get(`${draft.organizationId}|${contactId}`) ?? null : null,
    contactId,
  }
  const progress = orderProgress(draft, ctx)
  draft.linesToDeliver = progress.reduce((s, p) => s + p.remaining.length, 0)
  draft.orderLinesTotal = progress.reduce((s, p) => s + p.total, 0)
  draft.flags = withClosingFlag(FLAG_RULES.flatMap((rule) => rule(draft, ctx)), draft)
  draft.cancelActions = cancelActions(draft)
  draft.stage = stageOf(draft)
  draft.owner = draft.stage === "done" || draft.stage === "lost" ? null : draft.flags[0]?.owner ?? null
  return draft
}

// "Annuler la commande" (an issued order with no issued delivery note) and "Annuler le BL"
// for each issued delivery note. "Refusé" lives on the quote's own flag.
function cancelActions(a: Affaire): FlagAction[] {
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
  for (const d of a.deliveries.filter((x) => x.status === "issued")) {
    actions.push({
      kind: "cancel", label: `Annuler le BL ${documentNumber(d)}`, documentId: d.id,
      confirm: `Annuler le bon de livraison ${documentNumber(d)} ? Le stock sera remis comme avant par des mouvements inverses, à la date du jour.`,
    })
  }
  return actions
}

// The row's single primary button (first action of the first flag that has one) and the
// other actions of the affaire, for the "▾" menu and the timeline.
export type ActionItem = { action: FlagAction; flag: Flag | null }

export function affaireActions(a: Affaire): { primary: ActionItem | null; others: ActionItem[] } {
  const all: ActionItem[] = [
    ...a.flags.flatMap((flag) => flag.actions.map((action) => ({ action, flag }))),
    ...a.cancelActions.map((action) => ({ action, flag: null })),
  ]
  const primary = a.flags.find((f) => f.actions.length > 0)?.actions[0] ?? null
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
}

type OrderProgress = { order: ProcessDocument; total: number; remaining: string[] }

// Per issued order: what is still to deliver (order quantity minus issued deliveries
// linked by "fulfils"), per article and packaging. Only stocked articles are delivered:
// services, expenses and free-text lines never need a delivery.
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
    return { order, total: ordered.size, remaining }
  })
}

// An issued order with lines that are never delivered (services, expenses, free text):
// they are invoiced without a delivery.
const hasServiceLines = (a: Affaire, ctx: Context) =>
  a.orders.some((o) => o.status === "issued" && o.lines.some((l) => !l.articleId || !ctx.stocked.has(l.articleId)))

function returnableQuantity(d: ProcessDocument, returnable: Set<string>): number {
  return d.lines.reduce((s, l) => s + (l.articleId && returnable.has(l.articleId) ? l.quantity : 0), 0)
}

// ---- flags -----------------------------------------------------------------------
// Each rule returns the flags it raises for an affaire. The list is ordered: the
// first flag of an affaire is its "Prochaine étape". To add a flag (e.g. "À
// encaisser"), write a rule and put it in the right place of FLAG_RULES.
// "À encaisser" (owner client, with a due date / "en retard") arrives with payments.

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
const daysBetween = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS))

// An issued quote with no live order: we wait for the customer.
const awaitingClientRule: FlagRule = (a, ctx) =>
  a.quotes.filter((q) => q.status === "issued").flatMap((q) => {
    const hasOrder = a.links.some((l) => {
      if (l.type !== "derived_from" || l.toId !== q.id) return false
      const order = a.orders.find((o) => o.id === l.fromId)
      return !!order && order.status !== "cancelled"
    })
    if (hasOrder) return []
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

const INVOICE_SOON = "La facturation arrive avec l'étape suivante"

const deliverRule: FlagRule = (a, ctx) =>
  orderProgress(a, ctx).filter((p) => p.remaining.length > 0).map((p) => {
    const draftDelivery = a.deliveries.find((d) =>
      d.status === "draft" && a.links.some((l) => l.type === "fulfils" && l.fromId === d.id && l.toId === p.order.id))
    const n = p.remaining.length
    return {
      key: "deliver" as const,
      label: "À livrer",
      detail: `${n} ligne${n > 1 ? "s" : ""}`,
      tone: "violet" as const,
      owner: "us" as const,
      actions: [
        draftDelivery
          ? { kind: "open" as const, label: "Ouvrir le BL", href: docHref(draftDelivery) }
          : { kind: "derive" as const, label: "Créer le BL", sourceId: p.order.id, target: DOC_TYPES.delivery },
        { kind: "soon" as const, label: "Facturer avant livraison", hint: INVOICE_SOON },
      ],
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
const invoiceRule: FlagRule = (a, ctx) => {
  const reasons = [
    ...(a.deliveries.some((d) => d.status === "issued") ? ["livré"] : []),
    ...(hasServiceLines(a, ctx) ? ["prestations"] : []),
  ]
  if (reasons.length === 0) return []
  return [{
    key: "invoice" as const,
    label: "À facturer",
    detail: reasons.join(", "),
    hint: INVOICE_SOON,
    tone: "green" as const,
    owner: "us" as const,
    actions: [{ kind: "soon" as const, label: "Créer la facture", hint: INVOICE_SOON }],
  }]
}

// Our moves first, then what we wait on. "À encaisser" (owner client) goes after invoiceRule
// when payments arrive.
const FLAG_RULES: FlagRule[] = [draftRule, deliverRule, confirmDeliveryRule, invoiceRule, awaitingClientRule, cratesRule]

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
//  - "quote":   "En attente du client" and nothing of ours pending except drafts
//  - crates never decide the stage: crates out come with À facturer for now
export function stageOf(a: Pick<Affaire, "documents" | "flags">): Stage {
  const has = (key: FlagKey) => a.flags.some((f) => f.key === key)
  if (has("lost") || has("cancelled")) return "lost"
  if (has("done")) return "done"
  if (!a.documents.some((d) => d.status === "issued")) return "draft"
  if (has("deliver")) return "deliver"
  if (has("confirm_delivery")) return "confirm"
  if (has("invoice")) return "invoice"
  if (has("awaiting_client")) return "quote"
  if (has("draft")) return "draft"
  return "done"
}
