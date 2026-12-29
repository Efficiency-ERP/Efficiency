"use client"

// One screen for the sales and purchase documents (quote, order, delivery or receipt, return,
// invoice, notes). A draft is edited here; an issued or cancelled document is shown read-only,
// with the actions that continue it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { confirmAction } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ConfirmDeliveryDialog } from "@/components/confirm-delivery-dialog"
import { DocumentPreviewButton } from "@/components/document-print"
import { DocumentLinesTable, type LineQuantities, type LineWarning } from "@/components/document-lines-table"
import { CreditCeilingBox, InvoiceBalanceBox } from "@/components/invoice-cards"
import { PurchaseFields, SupplierWarnings, isSupplierPaper } from "@/components/purchase-fields"
import { ReceiveDialog } from "@/components/receive-dialog"
import {
  LinkedDocuments, StatusBadge, TotalsBox, TransportCard, emptyTransport, transportPatch,
  type DriverOption, type TransportState,
} from "@/components/document-cards"
import { CreateArticleDialog, CreateContactDialog } from "@/components/reading-create-dialogs"
import { ReadingBanners, readingLineWarnings, useDraftReading } from "@/components/reading-draft"
import { FilesCard, OriginalLayout, useDocumentFiles } from "@/components/reading-files"
import { matchReadingLines } from "@/lib/ai/reading-lines"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { DOC_TYPES, docHref, docTypeOf, documentNumber, parseNumber, type DocType } from "@/lib/documents/kinds"
import { isDeliveryInvoiced } from "@/lib/documents/invoicing"
import { CLOSE_ORDER_CONFIRM } from "@/lib/documents/process"
import {
  baseQuantity, documentVat, editedDocumentAmounts, emptyLine, isPrinted, keptVat, lineError, linesFromFull, numText,
  syncCrates, toDraftLines, type DocumentEdits, type LineState,
} from "@/lib/documents/draft"
import {
  purchaseVatTaxes, receiptWarnings, receiveRows, shownVat, stampDutyTax, toReceiveLines, vatToSave,
  type ReceiveRow, type VatContext,
} from "@/lib/documents/purchase-checks"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { getContactTerms } from "@/lib/supabase/contacts"
import {
  cancelDocument, closeOrder, createCreditNote, createDebitNote, createInvoice, deleteDraft, deliveredKey, deriveDocument,
  getAllPackagings, getBillingState, getCatalogue, getDefaultPurchasePrice, getDefaultUnitPrice, getDeliveredQuantities,
  getDocument, getInvoiceBalance, getInvoiceReceipts, getLinkedDocuments, getOverInvoicedInvoice, getStockBalances, getStockedArticleIds,
  issueAndReceiveInvoice, issueCreditNote, issueDocument, issueInvoice, receiveInvoice, saveDelivery, saveDraft,
  type FullDocument, type InvoiceBalance, type InvoiceReceipts, type LinkedDocument,
} from "@/lib/supabase/documents"
import { linkSource, unlinkSource, type SourceDocument } from "@/lib/supabase/reading-links"
import type { ArticlePackaging, ContactTerms, OrganizationArticle, StockBalance } from "@/types/database"

type Loaded = {
  full: FullDocument | null
  links: LinkedDocument[]
  packagings: ArticlePackaging[]
  delivered: Map<string, number> | null
  balance: InvoiceBalance | null       // the invoice of an issued invoice, or the one a credit note draft corrects
  deliveryInvoiced: boolean            // an issued delivery note or receipt that an invoice already covers
  receipts: InvoiceReceipts | null     // supplier invoice: what has been received for it
  overInvoiced: string | null          // closed order: the invoice charging more than was delivered
  failure: Failure | null              // shown once after a reload
  version: number
}

// movement: a later stock movement refused the document's date.
type Failure = { error: string; movement: boolean }

export function DocumentScreen({ type, id, initial }: {
  type: DocType
  id?: string
  initial?: { organizationId?: string; contactId?: string }
}) {
  const router = useRouter()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async (failure: Failure | null = null) => {
    try {
      const packagings = await getAllPackagings()
      if (!id) {
        setLoaded({
          full: null, links: [], packagings, delivered: null, balance: null, deliveryInvoiced: false,
          receipts: null, overInvoiced: null, failure: null, version: 0,
        })
        return
      }
      const full = await getDocument(id)
      if (!full) { setNotFound(true); return }
      const { doc } = full
      const issued = doc.status === "issued"
      const links = await getLinkedDocuments(id)
      const corrected = links.find((l) => l.type === "corrects" && l.relation === "source")
      const supplierInvoice = doc.kind === "invoice" && doc.subtype === null && doc.flow === "purchase"
      const [delivered, balance, billing, receipts, overInvoiced] = await Promise.all([
        doc.kind === "order" && issued ? getDeliveredQuantities(id) : Promise.resolve(null),
        doc.kind === "invoice" && doc.subtype === null && issued ? getInvoiceBalance(id)
          : doc.subtype === "credit_note" && doc.status === "draft" && corrected ? getInvoiceBalance(corrected.id)
            : Promise.resolve(null),
        doc.kind === "stock" && (doc.subtype === "delivery" || doc.subtype === "receipt") && issued
          ? getBillingState() : Promise.resolve(null),
        supplierInvoice && doc.status !== "cancelled" ? getInvoiceReceipts(id) : Promise.resolve(null),
        doc.kind === "order" && issued && doc.closed_at ? getOverInvoicedInvoice(id) : Promise.resolve(null),
      ])
      setLoaded((prev) => ({
        full, links, packagings, delivered, balance, receipts, overInvoiced, failure,
        deliveryInvoiced: billing ? isDeliveryInvoiced(id, billing) : false,
        version: (prev?.version ?? 0) + 1,
      }))
    } catch (err) {
      setLoadError(errorMessage(err, "Le chargement a échoué"))
    }
  }, [id])

  useEffect(() => { load() }, [load])

  if (notFound) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Document introuvable</h2>
      <Button variant="outline" onClick={() => router.push(type.route)}>Retour à la liste</Button>
    </div>
  )
  if (loadError) return <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{loadError}</div>
  if (!loaded) return <div className="text-muted-foreground">Chargement...</div>

  return (
    <DocumentForm
      key={loaded.version}
      type={loaded.full ? docTypeOf(loaded.full.doc) : type}
      loaded={loaded}
      initial={initial}
      reload={load}
    />
  )
}

const today = () => new Date().toISOString().slice(0, 10)

// "YYYY-MM-DD" plus a number of days.
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// The customer's delivery addresses, then its billing address (without duplicates).
function customerAddresses(c: { delivery_addresses: unknown; billing_address: string | null }): string[] {
  const list = Array.isArray(c.delivery_addresses)
    ? (c.delivery_addresses as unknown[]).filter((a): a is string => typeof a === "string" && a.trim() !== "")
    : []
  if (c.billing_address && c.billing_address.trim() !== "") list.push(c.billing_address)
  return [...new Set(list)]
}

function DocumentForm({ type, loaded, initial, reload }: {
  type: DocType
  loaded: Loaded
  initial?: { organizationId?: string; contactId?: string }
  reload: (failure?: Failure | null) => Promise<void>
}) {
  const router = useRouter()
  const { full, links, packagings, delivered, balance, deliveryInvoiced, receipts, overInvoiced } = loaded
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts } = useContactsStore()
  const { taxes, articles: articleDefaults } = useArticlesStore()

  const doc = full?.doc ?? null
  const editable = !doc || doc.status === "draft"
  const isOrder = doc?.status === "issued" && doc.kind === "order"
  const closed = isOrder && !!doc.closed_at
  const writable = useMemo(() => organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member"), [organizations, roles])

  const [orgId, setOrgId] = useState<string>(() => {
    if (doc) return doc.organization_id
    if (initial?.organizationId) return initial.organizationId
    if (selectedOrgId !== "all" && writable.some((o) => o.id === selectedOrgId)) return selectedOrgId
    return writable.length === 1 ? writable[0].id : ""
  })
  const [contactId, setContactId] = useState<string>(doc?.contact_id ?? initial?.contactId ?? "")
  const [date, setDate] = useState<string>(doc?.date ?? today())
  const [paymentTerms, setPaymentTerms] = useState<string>(full?.financials?.payment_terms ?? "")
  const [dueDate, setDueDate] = useState<string>(full?.financials?.due_date ?? "")
  const [externalNumber, setExternalNumber] = useState<string>(doc?.external_number ?? "")
  const [periodStart, setPeriodStart] = useState<string>(doc?.service_period_start ?? "")
  const [periodEnd, setPeriodEnd] = useState<string>(doc?.service_period_end ?? "")
  const [lines, setLines] = useState<LineState[]>(() => (full ? linesFromFull(full, packagings) : []))
  const savedPrintedTotal = full?.financials?.printed_total ?? null
  const [printedTotal, setPrintedTotal] = useState<string>(savedPrintedTotal === null ? "" : numText(savedPrintedTotal))
  const [checkedNumber, setCheckedNumber] = useState<string>(doc?.external_number ?? "")
  // Stamp duty: the document-level tax of a supplier invoice. null = as saved.
  const [stampChoice, setStampChoice] = useState<boolean | null>(null)
  const savedStampIds = useMemo(() => {
    const stampTaxIds = new Set(taxes.filter((t) => t.kind === "stamp_duty").map((t) => t.id))
    return (full?.components ?? []).filter((c) => !c.line_id && c.tax_id && stampTaxIds.has(c.tax_id)).map((c) => c.id)
  }, [full, taxes])
  const stamp = stampChoice ?? savedStampIds.length > 0
  // amounts taken from a paper that the user wants calculated again
  const [edits, setEdits] = useState<DocumentEdits>({ total: false, taxIds: [], vatOnLines: false })
  const [receive, setReceive] = useState<{ documentId: string; issue: boolean; rows: ReceiveRow[] } | null>(null)
  const [transport, setTransport] = useState<TransportState>(() => full?.delivery ? {
    delivery_address: full.delivery.delivery_address ?? "",
    driver_contact_id: full.delivery.driver_contact_id ?? "",
    vehicle: full.delivery.vehicle ?? "",
  } : emptyTransport)
  const [confirming, setConfirming] = useState(false)
  const [catalogue, setCatalogue] = useState<OrganizationArticle[]>([])
  const [terms, setTerms] = useState<ContactTerms | null>(null)
  const [stock, setStock] = useState<StockBalance[]>([])
  const [stockedIds, setStockedIds] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(loaded.failure?.error ?? null)
  const [movementRefused, setMovementRefused] = useState(loaded.failure?.movement ?? false)
  const [message, setMessage] = useState<string | null>(null)
  // files of the document, and what was read on them
  const documentFiles = useDocumentFiles(doc?.id ?? null)
  const reading = useDraftReading(doc)
  const [showOriginal, setShowOriginal] = useState(doc?.origin === "ai" && doc.status === "draft")
  const [creating, setCreating] = useState<{ what: "contact" } | { what: "article"; key: string } | null>(null)

  // Unsaved changes: what is on screen against what was loaded.
  const formSnapshot = () => JSON.stringify([
    contactId, date, paymentTerms, dueDate, externalNumber, periodStart, periodEnd, transport, printedTotal, stampChoice, edits,
    lines.map(({ key: _key, ...rest }) => rest),
  ])
  const [loadedSnapshot] = useState(formSnapshot)
  const dirty = editable && formSnapshot() !== loadedSnapshot

  const org = organizations.find((o) => o.id === orgId)
  const contact = contacts.find((c) => c.id === contactId)
  const hasTransport = type.key === "delivery"
  const isInvoice = type.key === "invoice"
  const isNote = type.kind === "invoice" && type.subtype !== null
  const purchase = type.flow === "purchase"
  const isPurchaseInvoice = type.key === "purchase_invoice"
  // a supplier's quote, invoice or note is their paper: nothing of ours to print
  const theirPaper = type.key === "purchase_quote" || isSupplierPaper(type)
  const hasDueDate = isInvoice || isPurchaseInvoice
  const showTerms = type.calculated && type.key !== "receipt" && !isPurchaseInvoice
  const issueVerb = purchase ? "Valider" : "Émettre"
  const party = purchase ? "fournisseur" : "client"
  // An invoice's due date follows date + payment terms until the user types it (or it came from the server).
  const dueTouched = useRef(!!full?.financials?.due_date)
  const followDue = (forDate: string, days: number | null | undefined) => {
    if (!hasDueDate || dueTouched.current || days === null || days === undefined || !forDate) return
    setDueDate(addDays(forDate, days))
  }

  // The company's catalogue (shared articles and its own).
  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    getCatalogue(orgId)
      .then((c) => { if (!cancelled) setCatalogue(c) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement du catalogue a échoué")) })
    return () => { cancelled = true }
  }, [orgId])

  // The customer's conditions with this company: status warning, payment terms.
  useEffect(() => {
    if (!orgId || !contactId) return
    let cancelled = false
    getContactTerms(contactId)
      .then((all) => {
        if (cancelled) return
        const t = all.find((x) => x.organization_id === orgId) ?? null
        setTerms(t)
        if (!doc) followDue(date, t?.payment_terms_days)
      })
      .catch(() => { if (!cancelled) setTerms(null) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, contactId])

  // Stock on hand, to warn before goods going out bring it below zero.
  const takesStockOut = type.key === "delivery" || type.key === "supplier_return" || type.key === "supplier_returnable_back"
  useEffect(() => {
    if (!orgId || !takesStockOut || !editable) return
    let cancelled = false
    getStockBalances(orgId)
      .then((b) => { if (!cancelled) setStock(b) })
      .catch(() => { if (!cancelled) setStock([]) })
    return () => { cancelled = true }
  }, [orgId, takesStockOut, editable])

  const parties = useMemo(() => {
    const tenant = org?.tenant_id
    const role = purchase ? "supplier" : "customer"
    return contacts.filter((c) => (c.active && c.roles.includes(role) && c.tenant_id === tenant) || c.id === contactId)
  }, [contacts, org, contactId, purchase])

  // Stock documents only take stocked articles (not services or expenses). Invoices and
  // credit notes need to know them to offer "deliver" / "back in stock".
  const isStockDoc = type.kind === "stock"
  const needsStocked = isStockDoc || isPurchaseInvoice || (editable && (isInvoice || type.key === "credit_note"))
    || isOrder
  useEffect(() => {
    if (!needsStocked) return
    let cancelled = false
    getStockedArticleIds()
      .then((ids) => { if (!cancelled) setStockedIds(ids) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement du catalogue a échoué")) })
    return () => { cancelled = true }
  }, [needsStocked])

  const articles = useMemo(() => {
    const stocked = isStockDoc ? catalogue.filter((a) => a.id !== null && stockedIds?.has(a.id)) : catalogue
    return type.subtype === "returnable_back" ? stocked.filter((a) => a.returnable) : stocked
  }, [catalogue, type.subtype, isStockDoc, stockedIds])

  // ---- price ----------------------------------------------------------------

  const refreshPrice = useCallback(async (
    key: string, articleId: string, quantityText: string, packagingId: string | null, forContact: string | null = contactId || null,
  ) => {
    if (!type.priced || !orgId) return
    const upp = Number(packagings.find((p) => p.id === packagingId)?.units_per_package ?? 1)
    const qty = (parseNumber(quantityText) ?? 1) * upp
    try {
      // purchases: the last price from this supplier; unknown leaves the price empty
      const price = !purchase
        ? await getDefaultUnitPrice({ organizationId: orgId, contactId: forContact, articleId, baseQuantity: qty, date })
        : forContact ? await getDefaultPurchasePrice(orgId, forContact, articleId, full?.financials?.currency) : null
      setLines((prev) => prev.map((l) => (l.key === key && !l.priceTouched
        ? { ...l, unitPrice: price === null ? "" : String(price).replace(".", ",") }
        : l)))
    } catch (err) {
      setError(errorMessage(err, "Le prix par défaut n'a pas pu être lu"))
    }
  }, [type.priced, orgId, contactId, date, packagings, purchase, full])

  const articleOf = (articleId: string | null) => catalogue.find((a) => a.id === articleId)

  // ---- lines ---------------------------------------------------------------

  const patchLine = (key: string, patch: Partial<LineState>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  // Applies the container sync, then prices the container lines just added.
  const applyLines = (next: LineState[], createFor?: string) => {
    // purchases: a supplier's crates are other articles than ours, the user adds them by hand
    if (purchase) { setLines(next); return }
    const synced = syncCrates(next, packagings, catalogue, createFor)
    setLines(synced.lines)
    for (const key of synced.added) {
      const crate = synced.lines.find((l) => l.key === key)
      if (crate?.articleId) void refreshPrice(key, crate.articleId, crate.quantity, null)
    }
  }

  // A line read from a paper keeps its printed price and VAT.
  const onArticle = (key: string, articleId: string, name = articleOf(articleId)?.name ?? "") => {
    const vatTaxIds = new Set(taxes.filter((t) => t.kind === "vat").map((t) => t.id))
    const next = lines.map((l) => {
      if (l.key !== key) return l
      const chosen = { ...l, articleId, free: false, description: name, packagingId: null, priceBase: 1 }
      return isPrinted(l)
        ? { ...chosen, vat: keptVat(l, vatTaxIds) }
        : { ...chosen, docAmount: null, priceTouched: false, unitPrice: "", vat: null }
    })
    applyLines(next)
    const line = next.find((l) => l.key === key)
    if (line && !isPrinted(line)) void refreshPrice(key, articleId, line.quantity, null)
  }

  const onPackaging = (key: string, packagingId: string | null) => {
    const units = Number(packagings.find((p) => p.id === packagingId)?.units_per_package ?? 1)
    const next = lines.map((line) => {
      if (line.key !== key) return line
      const l = { ...line, docAmount: null }
      if (isPrinted(l)) return { ...l, packagingId, priceBase: units }
      // a price given for several units does not survive the change
      return { ...l, packagingId, priceTouched: false, priceBase: 1, unitPrice: l.priceBase === 1 ? l.unitPrice : "" }
    })
    applyLines(next, key)
    const line = next.find((l) => l.key === key)
    if (line?.articleId && !isPrinted(line)) void refreshPrice(key, line.articleId, line.quantity, packagingId)
  }

  const onQuantity = (key: string, text: string) => {
    applyLines(lines.map((l) => (l.key === key
      ? { ...l, quantity: text, docAmount: null, crateQtyTouched: l.crateOf ? true : l.crateQtyTouched }
      : l)))
  }

  const onQuantityBlur = (key: string) => {
    for (const l of lines.filter((x) => x.key === key || x.crateOf === key)) {
      if (l.articleId && !l.priceTouched) void refreshPrice(l.key, l.articleId, l.quantity, l.packagingId)
    }
  }

  const onRemove = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key && l.crateOf !== key))

  const onComponent = (key: string, index: number, patch: Partial<LineState["components"][number]>) =>
    setLines((prev) => prev.map((l) => (l.key === key
      ? { ...l, docAmount: null, components: l.components.map((c, i) => (i === index ? { ...c, ...patch } : c)) }
      : l)))

  const onAddDiscount = (key: string) =>
    setLines((prev) => prev.map((l) => (l.key === key
      ? {
        ...l,
        docAmount: null,
        components: [...l.components, {
          id: null, type: "discount" as const, code: "REMISE", taxId: null, method: "percent", value: "0",
          state: "applied", computedAmount: 0, deductible: true, origValue: "", origState: "",
        }],
      }
      : l)))

  // ---- header --------------------------------------------------------------

  const onOrg = (value: string) => {
    setOrgId(value)
    setContactId("")
    setTerms(null)
    setLines([])
  }

  // The delivery address follows the customer while it is empty or still the value we filled in.
  const autoAddress = useRef<string | null>(null)
  const applyDeliveryAddress = (forContact: string) => {
    if (!hasTransport || !editable) return
    const c = contacts.find((x) => x.id === forContact)
    if (!c) return
    const next = customerAddresses(c)[0] ?? ""
    setTransport((t) => {
      if (t.delivery_address !== "" && t.delivery_address !== autoAddress.current) return t
      autoAddress.current = next || null
      return { ...t, delivery_address: next }
    })
  }

  // A new delivery note opened with a customer (from the customer's page).
  useEffect(() => {
    if (!doc && contactId) applyDeliveryAddress(contactId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts])

  const onDate = (value: string) => {
    setDate(value)
    const days = terms?.payment_terms_days
    // a supplier invoice built from its sources already has a due date: move it while it still matches the terms
    if (isPurchaseInvoice && value && date && days !== null && days !== undefined && dueDate === addDays(date, days)) {
      setDueDate(addDays(value, days))
    } else {
      followDue(value, days)
    }
  }

  const onContact = (value: string) => {
    setContactId(value)
    applyDeliveryAddress(value)
    getContactTerms(value)
      .then((all) => {
        const t = all.find((x) => x.organization_id === orgId)
        followDue(date, t?.payment_terms_days)
        if (showTerms && t?.payment_terms_days !== null && t?.payment_terms_days !== undefined) {
          setPaymentTerms((prev) => (prev === "" ? `Paiement à ${t.payment_terms_days} jours` : prev))
        }
      })
      .catch(() => undefined)
    // Prices that were not typed follow the new customer's price list.
    for (const l of lines) {
      if (l.articleId && !l.priceTouched) void refreshPrice(l.key, l.articleId, l.quantity, l.packagingId, value)
    }
  }

  // ---- warnings ------------------------------------------------------------

  const warnings = useMemo(() => {
    const result: Record<string, LineWarning[]> = {}
    const add = (key: string, w: LineWarning) => { (result[key] ??= []).push(w) }
    // supplier invoice, also once issued: differences with what was received
    if (isPurchaseInvoice && receipts && stockedIds) {
      for (const w of receiptWarnings(lines, full?.lines ?? [], receipts, stockedIds, packagings)) add(w.key, { text: w.text })
    }
    if (!editable) return result
    const needed = new Map<string, number>()
    for (const l of lines) {
      if (type.priced) {
        const price = parseNumber(l.unitPrice)
        if (!purchase && (price === null || price <= 0)) {
          add(l.key, {
            text: "Prix manquant",
            href: l.articleId ? `/dashboard/articles/${l.articleId}` : undefined,
            action: "Ajouter un prix",
          })
        } else if (purchase && price === null && type.key === "receipt") {
          // a supplier's crates come in at zero value whatever their price
          const article = catalogue.find((a) => a.id === l.articleId)
          if (article && !article.returnable) add(l.key, { text: "Prix inconnu : l'article entrera au coût moyen actuel" })
        } else if (purchase && price === null && type.calculated) {
          add(l.key, { text: "Prix manquant" })
        }
      }
      if (takesStockOut && l.articleId) {
        needed.set(l.articleId, (needed.get(l.articleId) ?? 0) + baseQuantity(l, packagings))
      }
    }
    for (const l of lines) {
      if (!takesStockOut || !l.articleId) continue
      const available = Number(stock.find((b) => b.article_id === l.articleId)?.quantity ?? 0)
      if ((needed.get(l.articleId) ?? 0) > available) {
        add(l.key, { text: `Stock insuffisant : ${available} disponible(s)`, href: `/dashboard/articles/${l.articleId}`, action: "Voir l'article" })
      }
    }
    return result
  }, [lines, editable, type, packagings, stock, purchase, isPurchaseInvoice, takesStockOut, receipts, stockedIds, full, catalogue])

  // ---- order progress -------------------------------------------------------

  const progress = useMemo(() => {
    if (!delivered) return undefined
    const result: Record<string, LineQuantities | null> = {}
    for (const l of lines) {
      // purchases: only stocked articles are received
      if (!l.articleId || (purchase && !stockedIds?.has(l.articleId))) { result[l.key] = null; continue }
      const ordered = parseNumber(l.quantity) ?? 0
      const done = delivered.get(deliveredKey(l.articleId, l.packagingId)) ?? 0
      result[l.key] = { ordered, delivered: done, remaining: Math.max(0, ordered - done) }
    }
    return result
  }, [delivered, lines, purchase, stockedIds])
  const nothingToDeliver = progress !== undefined &&
    Object.values(progress).every((q) => q === null || q.remaining === 0)

  // An order can be closed when goods remain and something was delivered, received or invoiced.
  const goodsRemain = progress !== undefined && stockedIds !== null && lines.some((l) =>
    l.articleId !== null && stockedIds.has(l.articleId) && (progress[l.key]?.remaining ?? 0) > 0)
  const canClose = isOrder && !closed && goodsRemain && links.some((l) =>
    l.relation === "next" && (l.type === "fulfils" || l.type === "bills") && l.status === "issued")

  // ---- actions -------------------------------------------------------------

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setMovementRefused(false)
    setMessage(null)
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err, "L'opération a échoué"))
    } finally {
      setBusy(false)
    }
  }

  // ---- purchases: VAT, stamp duty, receiving --------------------------------

  const vatContext = useMemo<VatContext>(() => {
    const options = purchaseVatTaxes(taxes, date)
    return {
      vatTaxIds: new Set(taxes.filter((t) => t.kind === "vat").map((t) => t.id)),
      defaultOf: (articleId) => {
        const ids = articleDefaults.find((a) => a.id === articleId)?.taxes.filter((t) => t.flow === "purchases").map((t) => t.tax_id) ?? []
        return options.find((t) => ids.includes(t.id)) ?? null
      },
    }
  }, [taxes, date, articleDefaults])
  const choosesVat = purchase && type.calculated
  // a VAT printed only in the totals: the lines carry none
  const documentVatTaxes = choosesVat && !edits.vatOnLines ? documentVat(full?.components ?? [], taxes) : []
  const vatOnTotal = documentVatTaxes.length > 0
  const vat = choosesVat ? {
    options: purchaseVatTaxes(taxes, date),
    isVat: (taxId: string | null) => taxId !== null && vatContext.vatTaxIds.has(taxId),
    of: (line: LineState) => shownVat(line, vatContext),
    exempt: org?.vat_status === "exempt",
    onTotal: vatOnTotal,
    onChange: (key: string, choice: { taxId: string | null; deductible: boolean }) => patchLine(key, { vat: choice }),
  } : undefined

  const stampTax = stampDutyTax(taxes, date)

  // Something left to receive on a supplier invoice (on the lines as they are on screen).
  const toReceive = isPurchaseInvoice && receipts && stockedIds !== null && receiveRows(
    lines.map((l) => ({
      id: l.key, articleId: l.articleId, description: l.description, packagingId: l.packagingId,
      quantity: parseNumber(l.quantity) ?? 0, baseQuantity: baseQuantity(l, packagings),
    })), receipts, stockedIds, packagings,
  ).some((r) => r.remaining > 0 || !r.exact)

  // Validates and writes the draft; returns the document's id.
  const write = async (): Promise<string> => {
    if (!orgId) throw new Error("Choisissez une société")
    if (!date) throw new Error("Choisissez une date")
    for (const l of lines) {
      const problem = lineError(l)
      if (problem) throw new Error(problem)
    }
    if (isInvoice && periodStart && periodEnd && periodEnd < periodStart) {
      throw new Error("La fin de la période de prestation doit être après son début")
    }
    const printed = parseNumber(printedTotal)
    if (printedTotal.trim() !== "" && printed === null) throw new Error("Le total TTC imprimé doit être un nombre")
    const termsChanged = paymentTerms !== (full?.financials?.payment_terms ?? "")
    const printedChanged = isSupplierPaper(type) && printed !== (savedPrintedTotal === null ? null : Number(savedPrintedTotal))
    const documentAmounts = editedDocumentAmounts(full?.components ?? [], taxes, edits,
      isPurchaseInvoice ? { checked: stamp, tax: stampTax } : null, printedChanged ? printed : undefined)
    return saveDraft({
      id: doc?.id ?? null,
      type,
      organizationId: orgId,
      currency: org?.base_currency ?? "TND",
      contactId: contactId || null,
      date,
      paymentTerms: paymentTerms.trim() || null,
      paymentTermsChanged: termsChanged,
      dueDate: dueDate || null,
      dueDateChanged: dueDate !== (full?.financials?.due_date ?? ""),
      externalNumber: externalNumber.trim() || null,
      printedTotal: printed,
      printedTotalChanged: printedChanged,
      documentAmounts,
      // the stamp duty is among the document amounts when those are written again
      stampDuty: documentAmounts || !isPurchaseInvoice || stamp === savedStampIds.length > 0 ? null
        : !stamp ? { remove: savedStampIds } : stampTax ? { add: stampTax } : null,
      vatTaxIds: [...vatContext.vatTaxIds],
      servicePeriodStart: periodStart || null,
      servicePeriodEnd: periodEnd || null,
      lines: toDraftLines(lines, (articleId) => catalogue.find((a) => a.id === articleId)?.base_unit_id ?? null, purchase,
        !choosesVat ? undefined : vatOnTotal
          // new lines take no VAT of their own while the document holds it
          ? (l) => ({ tax: null, fallback: vatContext.defaultOf(l.articleId), deductible: true })
          : (l) => vatToSave(l, vatContext, taxes)),
      originalLineIds: full?.lines.map((l) => l.id) ?? [],
      delivery: hasTransport ? transportPatch(transport) : null,
    })
  }

  const onSave = () => run(async () => {
    const savedId = await write()
    if (!doc) router.replace(`${type.route}/${savedId}`)
    else {
      await reload()
    }
  })

  const failureOf = (err: unknown): Failure => ({
    error: errorMessage(err, "L'opération a échoué"),
    movement: purchase && type.kind === "stock" && !!(err as { message?: string } | null)?.message?.includes("already has a movement"),
  })

  // option: "deliver" (invoice: also issue the delivery note) or "restock" (credit note: goods back
  // in stock, or back to the supplier).
  const onIssue = (option?: "deliver" | "restock") => run(async () => {
    const text = purchase
      ? option === "restock" ? "Valider l'avoir et retourner les articles au fournisseur ? Le stock sera mis à jour."
        : `Valider ce document ? Il ne pourra plus être modifié.${type.kind === "stock" ? " Le stock sera mis à jour." : ""}`
      : option === "deliver" ? "Émettre la facture et le bon de livraison ? Le stock sera mis à jour."
        : option === "restock" ? "Émettre l'avoir et remettre les articles en stock ? Le stock sera mis à jour."
          : `Émettre ce document ? Il ne pourra plus être modifié.${type.kind === "stock" ? " Le stock sera mis à jour." : ""}`
    if (type.kind === "stock" && lines.some((l) => !l.articleId)) throw new Error("Choisissez un article pour chaque ligne")
    if (!(await confirmAction(text))) return
    const savedId = await write()
    try {
      if (isInvoice || isPurchaseInvoice) await issueInvoice(savedId, option === "deliver")
      else if (type.kind === "invoice" && type.subtype === "credit_note") await issueCreditNote(savedId, option === "restock")
      else await issueDocument(savedId)
    } catch (err) {
      // the draft is already saved: read it again, so new lines have their ids for the next try
      if (!doc) throw err
      await reload(failureOf(err))
      return
    }
    if (!doc) router.replace(`${type.route}/${savedId}`)
    else await reload()
  })

  // Opens the dialog of what to receive; a draft is saved first, so its lines have ids.
  const openReceive = () => run(async () => {
    if (!doc || !stockedIds) return
    const issue = doc.status === "draft"
    if (issue) await write()
    try {
      const [saved, done] = await Promise.all([getDocument(doc.id), getInvoiceReceipts(doc.id)])
      setReceive({ documentId: doc.id, issue, rows: receiveRows(toReceiveLines(saved?.lines ?? []), done, stockedIds, packagings) })
    } catch (err) {
      if (!issue) throw err
      await reload(failureOf(err))
    }
  })

  const onReceive = (received: Record<string, number>) => run(async () => {
    if (!receive) return
    try {
      if (receive.issue) await issueAndReceiveInvoice(receive.documentId, received)
      else await receiveInvoice(receive.documentId, received)
    } catch (err) {
      await reload(failureOf(err))
      return
    }
    await reload()
  })

  const onDelete = () => run(async () => {
    if (!doc || !(await confirmAction("Supprimer ce brouillon ? Cette action est définitive."))) return
    await deleteDraft(doc.id)
    router.push(type.route)
  })

  const onCancel = () => run(async () => {
    if (!doc) return
    if (doc.status === "draft") return          // a draft is deleted, never cancelled
    const text = type.kind === "stock"
      ? "Annuler ce document ? Le stock sera remis comme avant par des mouvements inverses, à la date du jour."
      : isPurchaseInvoice
        ? "Annuler cette facture ? Les marchandises restent en stock et les réceptions pourront être facturées à nouveau."
        : "Annuler ce document ?"
    if (!(await confirmAction(text))) return
    await cancelDocument(doc.id)
    await reload()
  })

  const onClose = (close: boolean) => run(async () => {
    if (!doc || (close && !(await confirmAction(CLOSE_ORDER_CONFIRM)))) return
    await closeOrder(doc.id, close)
    await reload()
  })

  const onDerive = (target: DocType) => run(async () => {
    if (!doc) return
    const newId = await deriveDocument(doc.id, target)
    router.push(docHref({ id: newId, kind: target.kind, subtype: target.subtype, flow: target.flow }))
  })

  // Invoice from this document (order, delivery note or quote).
  const onInvoice = () => run(async () => {
    if (!doc) return
    const newId = await createInvoice([doc.id])
    router.push(docHref({ id: newId, kind: "invoice", subtype: null, flow: type.flow }))
  })

  const onNote = (subtype: "credit_note" | "debit_note", create: (invoiceId: string) => Promise<string>) => run(async () => {
    if (!doc) return
    const newId = await create(doc.id)
    router.push(docHref({ id: newId, kind: "invoice", subtype, flow: type.flow }))
  })

  const onSaveTransport = () => run(async () => {
    if (!doc) return
    await saveDelivery(doc.id, transportPatch(transport))
    await reload()
  })

  // Ties the draft to the order or receipt it follows, or unties it; unsaved changes first.
  const onLink = (source: SourceDocument, linked: boolean) => run(async () => {
    if (!doc) return
    if (!linked && (!contactId || source.contact_id !== contactId || source.organization_id !== orgId)) {
      throw new Error(`Choisissez d'abord le même ${party} que sur le document à relier`)
    }
    if (dirty) await write()
    try {
      await (linked ? unlinkSource : linkSource)(doc.id, type, source)
    } catch (err) {
      await reload(failureOf(err))
      return
    }
    await reload()
  })

  // ---- reading: doubts on the lines, and what can be created from the paper ----

  const readingWarnings = reading && editable ? readingLineWarnings({
    result: reading, type, lines, articles, onArticle,
    onChoose: (key) => patchLine(key, { free: false }),
    onCreate: (key) => setCreating({ what: "article", key }),
  }) : {}
  const lineWarnings = Object.fromEntries(lines.map((l) => [l.key, [...(readingWarnings[l.key] ?? []), ...(warnings[l.key] ?? [])]]))

  const createLine = creating?.what === "article" ? lines.find((l) => l.key === creating.key) : undefined
  const createMatch = createLine && reading ? matchReadingLines(lines, reading)[lines.indexOf(createLine)] : null

  const onArticleCreated = async (key: string, id: string, name: string) => {
    const [list, stocked] = await Promise.all([getCatalogue(orgId), getStockedArticleIds()])
    setCatalogue(list)
    setStockedIds(stocked)
    setCreating(null)
    if (isStockDoc && !stocked.has(id)) setError("Cet article n'est pas stocké : il ne va pas sur ce document")
    else onArticle(key, id, name)
  }

  const addresses = contact ? customerAddresses(contact) : []

  const drivers = useMemo<DriverOption[]>(() => {
    const tenant = org?.tenant_id
    return contacts
      .filter((c) => (c.active && c.tenant_id === tenant && (c.roles.includes("employee") || c.roles.includes("carrier")))
        || c.id === transport.driver_contact_id)
      .map((c) => ({ id: c.id, display_name: c.display_name, role: c.roles.includes("carrier") ? "carrier" as const : "employee" as const }))
  }, [contacts, org, transport.driver_contact_id])

  const hasStockedLine = stockedIds !== null && lines.some((l) => l.articleId !== null && stockedIds.has(l.articleId))
  const corrected = links.find((l) => l.type === "corrects" && l.relation === "source")

  const title = doc
    ? `${type.singular} ${documentNumber(doc)}`
    : type.newLabel

  return (
    <OriginalLayout files={documentFiles.files} open={showOriginal}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold">{title}</h1>
            {doc && (
              <div className="flex gap-2">
                <StatusBadge doc={doc} />
                {closed && <Badge variant="secondary">Clôturée</Badge>}
              </div>
            )}
            {isNote && corrected && (
              <p className="text-sm">
                Corrige la facture{" "}
                <Link className="underline hover:no-underline" href={docHref(corrected)}>{documentNumber(corrected)}</Link>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {editable && (
              <Button onClick={onSave} disabled={busy}>{busy ? "Enregistrement..." : "Enregistrer"}</Button>
            )}
            {editable && doc && <Button variant="outline" onClick={() => onIssue()} disabled={busy}>{issueVerb}</Button>}
            {editable && doc && isInvoice && hasStockedLine && (
              <Button variant="outline" onClick={() => onIssue("deliver")} disabled={busy}>Émettre et livrer</Button>
            )}
            {editable && doc && type.key === "credit_note" && (
              <Button variant="outline" onClick={() => onIssue("restock")} disabled={busy}>Émettre avec retour en stock</Button>
            )}
            {editable && doc && toReceive && (
              <Button variant="outline" onClick={openReceive} disabled={busy}>Valider et réceptionner</Button>
            )}
            {editable && doc && type.key === "purchase_credit_note" && (
              <Button variant="outline" onClick={() => onIssue("restock")} disabled={busy}>Valider avec retour au fournisseur</Button>
            )}
            {editable && doc && <Button variant="outline" onClick={onDelete} disabled={busy}>Supprimer le brouillon</Button>}
            {doc?.status === "issued" && type.key === "quote" && (
              <>
                <Button onClick={() => onDerive(DOC_TYPES.order)} disabled={busy}>Créer la commande</Button>
                <Button variant="outline" onClick={onInvoice} disabled={busy}>Facturer directement</Button>
              </>
            )}
            {doc?.status === "issued" && type.key === "purchase_quote" && (
              <>
                <Button onClick={() => onDerive(DOC_TYPES.purchase_order)} disabled={busy}>Commander</Button>
                <Button variant="outline" onClick={onInvoice} disabled={busy}>Facturer directement</Button>
              </>
            )}
            {doc?.status === "issued" && type.key === "order" && (
              <Button
                onClick={() => onDerive(DOC_TYPES.delivery)}
                disabled={busy || closed || nothingToDeliver}
                title={closed ? "Commande clôturée" : undefined}
              >
                Créer un bon de livraison
              </Button>
            )}
            {doc?.status === "issued" && type.key === "order" && (
              <Button variant="outline" onClick={onInvoice} disabled={busy}>Créer la facture</Button>
            )}
            {doc?.status === "issued" && type.key === "delivery" && (
              <>
                <Button onClick={() => onDerive(DOC_TYPES.client_return)} disabled={busy}>Créer un retour</Button>
                <Button variant="outline" onClick={() => onDerive(DOC_TYPES.returnable_back)} disabled={busy}>Retour de casiers</Button>
                <Button
                  variant="outline"
                  onClick={onInvoice}
                  disabled={busy || deliveryInvoiced}
                  title={deliveryInvoiced ? "Déjà facturé" : undefined}
                >
                  Créer la facture
                </Button>
              </>
            )}
            {doc?.status === "issued" && type.key === "purchase_order" && (
              <>
                <Button
                  onClick={() => onDerive(DOC_TYPES.receipt)}
                  disabled={busy || closed || nothingToDeliver}
                  title={closed ? "Commande clôturée" : undefined}
                >
                  Réceptionner
                </Button>
                <Button variant="outline" onClick={onInvoice} disabled={busy}>Créer la facture</Button>
              </>
            )}
            {doc?.status === "issued" && type.key === "receipt" && (
              <>
                <Button onClick={() => onDerive(DOC_TYPES.supplier_return)} disabled={busy}>Créer un retour</Button>
                <Button variant="outline" onClick={() => onDerive(DOC_TYPES.supplier_returnable_back)} disabled={busy}>Rendre des casiers</Button>
                <Button
                  variant="outline"
                  onClick={onInvoice}
                  disabled={busy || deliveryInvoiced}
                  title={deliveryInvoiced ? "Déjà facturé" : undefined}
                >
                  Créer la facture
                </Button>
              </>
            )}
            {doc?.status === "issued" && toReceive && (
              <Button onClick={openReceive} disabled={busy}>Réceptionner</Button>
            )}
            {doc?.status === "issued" && hasDueDate && (
              <>
                <Button onClick={() => onNote("credit_note", createCreditNote)} disabled={busy}>Créer un avoir</Button>
                <Button variant="outline" onClick={() => onNote("debit_note", createDebitNote)} disabled={busy}>Créer une note de débit</Button>
              </>
            )}
            {canClose && (
              <Button variant="outline" onClick={() => onClose(true)} disabled={busy}>Clôturer la commande</Button>
            )}
            {closed && (
              <Button variant="outline" onClick={() => onClose(false)} disabled={busy}>Rouvrir la commande</Button>
            )}
            {doc?.status === "issued" && (type.kind !== "invoice" || purchase) && (
              <Button variant="outline" onClick={() => onCancel()} disabled={busy}>Annuler</Button>
            )}
            {documentFiles.files.length > 0 && (
              <Button variant="outline" onClick={() => setShowOriginal((v) => !v)}>
                {showOriginal ? "Masquer l'original" : "Voir l'original"}
              </Button>
            )}
            {doc && !theirPaper && <DocumentPreviewButton id={doc.id} dirty={dirty} />}
            {doc?.status === "issued" && !theirPaper && (
              <Button asChild variant="outline"><Link href={`/print/${doc.id}`} target="_blank">Imprimer</Link></Button>
            )}
          </div>
        </div>

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-red-50 p-3 text-sm text-red-700">
            <span>{error}</span>
            {movementRefused && editable && (
              <Button size="sm" variant="outline" onClick={() => { onDate(today()); setError(null); setMovementRefused(false) }}>
                Mettre la date du jour
              </Button>
            )}
          </div>
        )}
        {message && <div className="rounded-md bg-green-50 p-3 text-sm text-green-700">{message}</div>}
        {overInvoiced && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            <span>Facturé plus que {purchase ? "reçu" : "livré"} : créez un avoir pour la différence</span>
            <Button asChild size="sm" variant="outline">
              <Link href={docHref({ id: overInvoiced, kind: "invoice", subtype: null, flow: type.flow })}>Voir la facture</Link>
            </Button>
          </div>
        )}

        {terms?.status === "watch" && contact && (
          <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            <span>{purchase ? "Fournisseur" : "Client"} sous surveillance</span>
            <Button asChild size="sm" variant="outline"><Link href={`/dashboard/contacts/${contact.id}`}>Voir le {party}</Link></Button>
          </div>
        )}
        {terms?.status === "blocked" && contact && (
          <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            <span>{purchase ? "Fournisseur" : "Client"} bloqué</span>
            <Button asChild size="sm" variant="outline"><Link href={`/dashboard/contacts/${contact.id}`}>Voir le {party}</Link></Button>
          </div>
        )}
        {editable && !contactId && (
          <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            Choisissez un {party} avant {purchase ? "de valider" : "d'émettre"} le document.
          </div>
        )}
        {reading && doc && editable && (
          <ReadingBanners
            result={reading}
            type={type}
            draftId={doc.id}
            currency={org?.base_currency ?? "TND"}
            total={full?.financials?.total == null ? null : Number(full.financials.total)}
            contactId={contactId}
            parties={parties}
            organizations={organizations}
            links={links}
            busy={busy}
            onContact={onContact}
            onCreateContact={() => setCreating({ what: "contact" })}
            onLink={(source) => onLink(source, false)}
            onUnlink={(source) => onLink(source, true)}
          />
        )}
        {isSupplierPaper(type) && (
          <SupplierWarnings
            type={type}
            editable={editable}
            cancelled={doc?.status === "cancelled"}
            organizationId={orgId}
            contactId={contactId}
            documentId={doc?.id ?? null}
            externalNumber={externalNumber}
            checkedNumber={checkedNumber}
            financials={full?.financials ?? null}
          />
        )}

        <Card>
          <CardHeader><CardTitle>Informations</CardTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Société</Label>
              {editable && !doc ? (
                <Select value={orgId || undefined} onValueChange={onOrg}>
                  <SelectTrigger><SelectValue placeholder="Choisir une société" /></SelectTrigger>
                  <SelectContent>
                    {writable.map((o) => <SelectItem key={o.id} value={o.id}>{organizationName(o)}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <div className="text-sm">{organizationName(org)}</div>
              )}
            </div>
            <div className="space-y-2">
              <Label>{purchase ? "Fournisseur" : "Client"}</Label>
              {editable ? (
                <Select value={contactId || undefined} onValueChange={onContact}>
                  <SelectTrigger><SelectValue placeholder={`Choisir un ${party}`} /></SelectTrigger>
                  <SelectContent>
                    {parties.map((c) => <SelectItem key={c.id} value={c.id}>{c.display_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <div className="text-sm">
                  {contact ? <Link className="underline hover:no-underline" href={`/dashboard/contacts/${contact.id}`}>{contact.display_name}</Link> : "-"}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              {editable ? <Input type="date" value={date} onChange={(e) => onDate(e.target.value)} /> : <div className="text-sm">{date}</div>}
            </div>
            {showTerms && (
              <div className="space-y-2">
                <Label>Conditions de paiement</Label>
                {editable
                  ? <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
                  : <div className="text-sm">{paymentTerms || "-"}</div>}
              </div>
            )}
            {hasDueDate && (
              <div className="space-y-2">
                <Label>Échéance</Label>
                {editable
                  ? <Input type="date" value={dueDate} onChange={(e) => { dueTouched.current = true; setDueDate(e.target.value) }} />
                  : <div className="text-sm">{dueDate || "-"}</div>}
              </div>
            )}
            {isInvoice && (editable || periodStart || periodEnd) && (
              <div className="space-y-2">
                <Label>Période de prestation</Label>
                {editable ? (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">du</span>
                    <Input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
                    <span className="text-sm text-muted-foreground">au</span>
                    <Input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
                  </div>
                ) : (
                  <div className="text-sm">du {periodStart || "-"} au {periodEnd || "-"}</div>
                )}
              </div>
            )}
            {purchase && (
              <PurchaseFields
                type={type}
                editable={editable}
                externalNumber={externalNumber}
                onExternalNumber={setExternalNumber}
                onExternalNumberBlur={() => setCheckedNumber(externalNumber)}
                printedTotal={printedTotal}
                onPrintedTotal={setPrintedTotal}
                stamp={isPurchaseInvoice ? { tax: stampTax, checked: stamp, onChange: setStampChoice } : null}
              />
            )}
            {type.key === "order" && (editable || externalNumber) && (
              <div className="space-y-2">
                <Label>N° de commande du client</Label>
                {editable
                  ? <Input value={externalNumber} onChange={(e) => setExternalNumber(e.target.value)} />
                  : <div className="text-sm">{externalNumber}</div>}
              </div>
            )}
          </CardContent>
        </Card>

        {hasTransport && (
          <TransportCard
            value={transport}
            onChange={setTransport}
            addresses={addresses}
            drivers={drivers}
            locked={!editable}
            canCorrect={doc?.status === "issued"}
            onSave={doc && !editable ? onSaveTransport : undefined}
            saving={busy}
            delivery={doc && !editable ? {
              deliveredAt: full?.delivery?.delivered_at ?? null,
              receivedBy: full?.delivery?.received_by ?? null,
              onConfirm: () => setConfirming(true),
            } : undefined}
          />
        )}
        {confirming && doc && (
          <ConfirmDeliveryDialog
            documentId={doc.id}
            number={documentNumber(doc)}
            deliveredAt={full?.delivery?.delivered_at ?? null}
            receivedBy={full?.delivery?.received_by ?? null}
            onClose={() => setConfirming(false)}
            onSaved={async () => { setConfirming(false); await reload() }}
          />
        )}

        <Card>
          <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {!orgId && editable && <div className="text-sm text-muted-foreground">Choisissez une société pour ajouter des lignes.</div>}
            <DocumentLinesTable
              type={type}
              editable={editable}
              lines={lines}
              articles={articles}
              packagings={packagings}
              taxes={taxes}
              warnings={lineWarnings}
              progress={progress}
              closed={closed}
              vat={vat}
              onArticle={onArticle}
              onPackaging={onPackaging}
              onQuantity={onQuantity}
              onQuantityBlur={onQuantityBlur}
              onPrice={(key, text) => patchLine(key, { unitPrice: text, priceTouched: true, docAmount: null })}
              onCalculate={(key) => patchLine(key, { docAmount: null })}
              onDescription={(key, text) => patchLine(key, { description: text })}
              onRemove={onRemove}
              onComponent={onComponent}
              onAddDiscount={onAddDiscount}
            />
            {editable && (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={!orgId} onClick={() => setLines((prev) => [...prev, emptyLine()])}>
                  Ajouter une ligne
                </Button>
                {type.calculated && type.kind !== "stock" && (
                  <Button variant="outline" size="sm" disabled={!orgId} onClick={() => setLines((prev) => [...prev, emptyLine(true)])}>
                    Ajouter une ligne libre
                  </Button>
                )}
              </div>
            )}
            {editable && type.calculated && doc && (
              <p className="text-xs text-muted-foreground">Les montants, remises et taxes sont recalculés à l&apos;enregistrement.</p>
            )}
          </CardContent>
        </Card>

        {type.calculated && (
          <TotalsBox
            financials={full?.financials ?? null}
            components={full?.components ?? []}
            taxes={taxes}
            edit={editable && doc ? {
              total: edits.total,
              taxIds: edits.taxIds,
              onTotal: () => setEdits((e) => ({ ...e, total: true })),
              onTax: (taxId) => setEdits((e) => ({ ...e, taxIds: [...e.taxIds, taxId] })),
              // with several rates, which line takes which is not known
              onVatOnLines: documentVatTaxes.length === 1 ? () => {
                const taxId = documentVatTaxes[0].id
                setEdits((e) => ({ ...e, vatOnLines: true }))
                setLines((prev) => prev.map((l) => ({ ...l, vat: { taxId, deductible: true } })))
              } : undefined,
            } : undefined}
          />
        )}
        {hasDueDate && doc?.status === "issued" && balance && <InvoiceBalanceBox balance={balance} />}
        {type.key === "credit_note" && editable && balance && <CreditCeilingBox balance={balance} />}

        <LinkedDocuments links={links} />
        <FilesCard
          organizationId={orgId}
          documentId={doc?.id ?? null}
          files={documentFiles.files}
          loadError={documentFiles.error}
          reload={documentFiles.reload}
          writable={writable.some((o) => o.id === orgId)}
          deletable={doc?.status === "draft"}
        />
        {creating?.what === "contact" && reading?.document && org && (
          <CreateContactDialog
            role={purchase ? "supplier" : "customer"}
            party={reading.document.issuer}
            tenantId={org.tenant_id}
            onClose={() => setCreating(null)}
            onCreated={(id) => { setCreating(null); onContact(id) }}
          />
        )}
        {createLine && org && (
          <CreateArticleDialog
            label={createLine.printedLabel ?? createLine.description}
            read={createMatch?.read ?? null}
            pick={createMatch?.decision?.article ?? null}
            articles={articles}
            tenantId={org.tenant_id}
            date={date}
            onClose={() => setCreating(null)}
            onChoose={(id) => { setCreating(null); onArticle(createLine.key, id) }}
            onCreated={(a) => onArticleCreated(createLine.key, a.id, a.name)}
          />
        )}
        {receive && (
          <ReceiveDialog
            issue={receive.issue}
            rows={receive.rows}
            busy={busy}
            onClose={() => { setReceive(null); if (receive.issue) void reload() }}
            onConfirm={onReceive}
          />
        )}
      </div>
    </OriginalLayout>
  )
}
