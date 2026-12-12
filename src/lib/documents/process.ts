// The sales process overview ("Ventes"): documents are grouped into affaires
// (a quote, its order, deliveries, returns...) and each affaire gets flags telling
// what is pending. Pure: no database calls, the loaded rows come in as arguments.
import { DOC_TYPES, docHref, docTypeOf, type DocType } from "@/lib/documents/kinds"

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
  lines: ProcessLine[]
}

// from = the newer document, to = the document it comes from.
export type ProcessLink = { fromId: string; toId: string; type: string }

export type FlagKey = "draft" | "awaiting_client" | "deliver" | "crates" | "invoice" | "done" | "cancelled" | "lost"

// Who has to move: "us" (our move) or "client" (we are waiting on the customer).
export type Owner = "us" | "client"

// Where an affaire stands in the sales pipeline (see stageOf).
export type Stage = "draft" | "quote" | "deliver" | "invoice" | "done" | "lost"

export type FlagAction =
  | { kind: "open"; label: string; href: string }
  | { kind: "derive"; label: string; sourceId: string; target: DocType }
  | { kind: "cancel"; label: string; documentId: string; confirm: string }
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
  cratesToCollect: number
  hasCrates: boolean                         // some delivered crates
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
  const usable = links.filter((l) => byId.has(l.fromId) && byId.has(l.toId))
  for (const l of usable) parent.set(find(l.fromId), find(l.toId))

  const groups = new Map<string, ProcessDocument[]>()
  for (const d of documents) {
    const root = find(d.id)
    groups.set(root, [...(groups.get(root) ?? []), d])
  }

  const affaires = [...groups.values()].map((docs) => {
    const sorted = [...docs].sort(byDate)
    const ids = new Set(sorted.map((d) => d.id))
    return buildAffaire(sorted, usable.filter((l) => ids.has(l.fromId)), returnableArticleIds, stockedArticleIds, today)
  })
  // Most recent activity first.
  return affaires.sort((a, b) => lastDate(b).localeCompare(lastDate(a)))
}

const lastDate = (a: Affaire) => a.documents[a.documents.length - 1].date

function buildAffaire(documents: ProcessDocument[], links: ProcessLink[], returnable: Set<string>, stocked: Set<string>, today: string): Affaire {
  const quotes = documents.filter((d) => d.kind === "quote")
  const orders = documents.filter((d) => d.kind === "order")
  const deliveries = documents.filter((d) => isSubtype(d, "delivery"))
  const live = (d: ProcessDocument) => d.status !== "cancelled"

  const liveOrders = orders.filter(live)
  const amountDocs = liveOrders.length > 0 ? liveOrders : quotes.filter(live)
  const amounts = amountDocs.map((d) => d.total).filter((t): t is number => t !== null)
  const amount = amounts.length > 0 ? amounts.reduce((s, t) => s + t, 0) : null

  const draft: Affaire = {
    id: documents[0].id,
    documents,
    organizationId: documents[0].organizationId,
    contactName: documents.find((d) => d.contactName)?.contactName ?? "",
    quotes, orders, deliveries, links, amount,
    linesToDeliver: 0, orderLinesTotal: 0, cratesToCollect: 0, hasCrates: false,
    flags: [], stage: "draft", owner: null,
  }
  const ctx: Context = { returnable, stocked, today, byId: new Map(documents.map((d) => [d.id, d])) }
  const progress = orderProgress(draft, ctx)
  draft.linesToDeliver = progress.reduce((s, p) => s + p.remaining.length, 0)
  draft.orderLinesTotal = progress.reduce((s, p) => s + p.total, 0)
  const crates = crateBalance(draft, ctx)
  draft.cratesToCollect = crates.toCollect
  draft.hasCrates = crates.delivered > 0
  draft.flags = withClosingFlag(FLAG_RULES.flatMap((rule) => rule(draft, ctx)), draft)
  draft.stage = stageOf(draft)
  draft.owner = draft.stage === "done" || draft.stage === "lost" ? null : draft.flags[0]?.owner ?? null
  return draft
}

// ---- measures ------------------------------------------------------------------

type Context = { returnable: Set<string>; stocked: Set<string>; today: string; byId: Map<string, ProcessDocument> }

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

function crateBalance(a: Affaire, ctx: Context): { delivered: number; toCollect: number } {
  const issued = a.documents.filter((d) => d.status === "issued")
  const out = issued.filter((d) => isSubtype(d, "delivery")).reduce((s, d) => s + returnableQuantity(d, ctx.returnable), 0)
  const back = issued.filter((d) => isSubtype(d, "returnable_back")).reduce((s, d) => s + returnableQuantity(d, ctx.returnable), 0)
  return { delivered: out, toCollect: Math.max(0, out - back) }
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
    actions: [{ kind: "open" as const, label: "Ouvrir", href: docHref(d) }],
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

const cratesRule: FlagRule = (a, ctx) => {
  const { toCollect } = crateBalance(a, ctx)
  if (toCollect <= 0) return []
  const draftBack = a.documents.find((d) => d.status === "draft" && isSubtype(d, "returnable_back"))
  const withCrates = a.deliveries
    .filter((d) => d.status === "issued" && returnableQuantity(d, ctx.returnable) > 0)
    .sort(byDate)
  const latest = withCrates[withCrates.length - 1]
  return [{
    key: "crates" as const,
    label: `${toCollect} casier${toCollect > 1 ? "s" : ""} à récupérer`,
    tone: "slate" as const,
    owner: "client" as const,
    actions: draftBack
      ? [{ kind: "open" as const, label: "Ouvrir le retour", href: docHref(draftBack) }]
      : latest
        ? [{ kind: "derive" as const, label: "Retour casiers", sourceId: latest.id, target: DOC_TYPES.returnable_back }]
        : [],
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
    actions: [],
  }]
}

const FLAG_RULES: FlagRule[] = [draftRule, awaitingClientRule, deliverRule, cratesRule, invoiceRule]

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
//  - "invoice": "À facturer" and nothing to deliver
//  - "quote":   "En attente du client" and nothing of ours pending except drafts
//  - otherwise "done" (e.g. only crates to collect, which always come with À facturer)
export function stageOf(a: Pick<Affaire, "documents" | "flags">): Stage {
  const has = (key: FlagKey) => a.flags.some((f) => f.key === key)
  if (has("lost") || has("cancelled")) return "lost"
  if (has("done")) return "done"
  if (!a.documents.some((d) => d.status === "issued")) return "draft"
  if (has("deliver")) return "deliver"
  if (has("invoice")) return "invoice"
  if (has("awaiting_client")) return "quote"
  if (has("draft")) return "draft"
  return "done"
}
