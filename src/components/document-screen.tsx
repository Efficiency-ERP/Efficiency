"use client"

// One screen for the four sales documents. A draft is edited here; an issued or
// cancelled document is shown read-only, with the actions that continue it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ConfirmDeliveryDialog } from "@/components/confirm-delivery-dialog"
import { DocumentPreviewButton } from "@/components/document-print"
import { DocumentLinesTable, type LineQuantities, type LineWarning } from "@/components/document-lines-table"
import {
  LinkedDocuments, StatusBadge, TotalsBox, TransportCard, emptyTransport, transportPatch,
  type DriverOption, type TransportState,
} from "@/components/document-cards"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { DOC_TYPES, docHref, docTypeOf, documentNumber, parseNumber, type DocType } from "@/lib/documents/kinds"
import {
  baseQuantity, emptyLine, lineError, linesFromFull, syncCrates, toDraftLines, type LineState,
} from "@/lib/documents/draft"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { getContactTerms } from "@/lib/supabase/contacts"
import {
  cancelDocument, deleteDraft, deliveredKey, deriveDocument, getAllPackagings,
  getCatalogue, getDefaultUnitPrice, getDeliveredQuantities, getDocument, getLinkedDocuments,
  getStockBalances, getStockedArticleIds, issueDocument, saveDelivery, saveDraft,
  type FullDocument, type LinkedDocument,
} from "@/lib/supabase/documents"
import type { ArticlePackaging, ContactTerms, OrganizationArticle, StockBalance } from "@/types/database"

type Loaded = {
  full: FullDocument | null
  links: LinkedDocument[]
  packagings: ArticlePackaging[]
  delivered: Map<string, number> | null
  version: number
}

export function DocumentScreen({ type, id, initial }: {
  type: DocType
  id?: string
  initial?: { organizationId?: string; contactId?: string }
}) {
  const router = useRouter()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const packagings = await getAllPackagings()
      if (!id) {
        setLoaded({ full: null, links: [], packagings, delivered: null, version: 0 })
        return
      }
      const full = await getDocument(id)
      if (!full) { setNotFound(true); return }
      const [links, delivered] = await Promise.all([
        getLinkedDocuments(id),
        full.doc.kind === "order" && full.doc.status === "issued" ? getDeliveredQuantities(id) : Promise.resolve(null),
      ])
      setLoaded((prev) => ({ full, links, packagings, delivered, version: (prev?.version ?? 0) + 1 }))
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
  reload: () => Promise<void>
}) {
  const router = useRouter()
  const { full, links, packagings, delivered } = loaded
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts } = useContactsStore()
  const { taxes } = useArticlesStore()

  const doc = full?.doc ?? null
  const editable = !doc || doc.status === "draft"
  const writable = useMemo(() => organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member"), [organizations, roles])

  const [orgId, setOrgId] = useState<string>(() => {
    if (doc) return doc.organization_id
    if (initial?.organizationId) return initial.organizationId
    if (selectedOrgId !== "all" && writable.some((o) => o.id === selectedOrgId)) return selectedOrgId
    return writable.length === 1 ? writable[0].id : ""
  })
  const [contactId, setContactId] = useState<string>(doc?.contact_id ?? initial?.contactId ?? "")
  const [date, setDate] = useState<string>(doc?.date ?? new Date().toISOString().slice(0, 10))
  const [paymentTerms, setPaymentTerms] = useState<string>(full?.financials?.payment_terms ?? "")
  const [lines, setLines] = useState<LineState[]>(() => (full ? linesFromFull(full, packagings) : []))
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
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  // Unsaved changes: what is on screen against what was loaded.
  const formSnapshot = () => JSON.stringify([
    contactId, date, paymentTerms, transport,
    lines.map(({ key: _key, ...rest }) => rest),
  ])
  const [loadedSnapshot] = useState(formSnapshot)
  const dirty = editable && formSnapshot() !== loadedSnapshot

  const org = organizations.find((o) => o.id === orgId)
  const contact = contacts.find((c) => c.id === contactId)
  const hasTransport = type.key === "delivery"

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
      .then((all) => { if (!cancelled) setTerms(all.find((t) => t.organization_id === orgId) ?? null) })
      .catch(() => { if (!cancelled) setTerms(null) })
    return () => { cancelled = true }
  }, [orgId, contactId])

  // Stock on hand, to warn before a delivery goes below zero.
  useEffect(() => {
    if (!orgId || type.key !== "delivery" || !editable) return
    let cancelled = false
    getStockBalances(orgId)
      .then((b) => { if (!cancelled) setStock(b) })
      .catch(() => { if (!cancelled) setStock([]) })
    return () => { cancelled = true }
  }, [orgId, type.key, editable])

  const customers = useMemo(() => {
    const tenant = org?.tenant_id
    return contacts.filter((c) => (c.active && c.roles.includes("customer") && c.tenant_id === tenant) || c.id === contactId)
  }, [contacts, org, contactId])

  // Stock documents only take stocked articles (not services or expenses).
  const isStockDoc = type.key === "delivery" || type.key === "client_return" || type.key === "returnable_back"
  useEffect(() => {
    if (!isStockDoc) return
    let cancelled = false
    getStockedArticleIds()
      .then((ids) => { if (!cancelled) setStockedIds(ids) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement du catalogue a échoué")) })
    return () => { cancelled = true }
  }, [isStockDoc])

  const articles = useMemo(() => {
    const stocked = isStockDoc ? catalogue.filter((a) => a.id !== null && stockedIds?.has(a.id)) : catalogue
    return type.key === "returnable_back" ? stocked.filter((a) => a.returnable) : stocked
  }, [catalogue, type.key, isStockDoc, stockedIds])

  // ---- price ----------------------------------------------------------------

  const refreshPrice = useCallback(async (
    key: string, articleId: string, quantityText: string, packagingId: string | null, forContact: string | null = contactId || null,
  ) => {
    if (!type.priced || !orgId) return
    const upp = Number(packagings.find((p) => p.id === packagingId)?.units_per_package ?? 1)
    const qty = (parseNumber(quantityText) ?? 1) * upp
    try {
      const price = await getDefaultUnitPrice({ organizationId: orgId, contactId: forContact, articleId, baseQuantity: qty, date })
      setLines((prev) => prev.map((l) => (l.key === key && !l.priceTouched
        ? { ...l, unitPrice: price === null ? "" : String(price).replace(".", ",") }
        : l)))
    } catch (err) {
      setError(errorMessage(err, "Le prix par défaut n'a pas pu être lu"))
    }
  }, [type.priced, orgId, contactId, date, packagings])

  const articleOf = (articleId: string | null) => catalogue.find((a) => a.id === articleId)

  // ---- lines ---------------------------------------------------------------

  const patchLine = (key: string, patch: Partial<LineState>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  // Applies the container sync, then prices the container lines just added.
  const applyLines = (next: LineState[], createFor?: string) => {
    const synced = syncCrates(next, packagings, catalogue, createFor)
    setLines(synced.lines)
    for (const key of synced.added) {
      const crate = synced.lines.find((l) => l.key === key)
      if (crate?.articleId) void refreshPrice(key, crate.articleId, crate.quantity, null)
    }
  }

  const onArticle = (key: string, articleId: string) => {
    const a = articleOf(articleId)
    const next = lines.map((l) => (l.key === key
      ? { ...l, articleId, description: a?.name ?? "", packagingId: null, priceTouched: false, unitPrice: "" }
      : l))
    applyLines(next)
    const line = next.find((l) => l.key === key)
    if (line) void refreshPrice(key, articleId, line.quantity, null)
  }

  const onPackaging = (key: string, packagingId: string | null) => {
    const next = lines.map((l) => (l.key === key ? { ...l, packagingId, priceTouched: false } : l))
    applyLines(next, key)
    const line = next.find((l) => l.key === key)
    if (line?.articleId) void refreshPrice(key, line.articleId, line.quantity, packagingId)
  }

  const onQuantity = (key: string, text: string) => {
    applyLines(lines.map((l) => (l.key === key ? { ...l, quantity: text, crateQtyTouched: l.crateOf ? true : l.crateQtyTouched } : l)))
  }

  const onQuantityBlur = (key: string) => {
    for (const l of lines.filter((x) => x.key === key || x.crateOf === key)) {
      if (l.articleId && !l.priceTouched) void refreshPrice(l.key, l.articleId, l.quantity, l.packagingId)
    }
  }

  const onRemove = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key && l.crateOf !== key))

  const onComponent = (key: string, index: number, patch: Partial<LineState["components"][number]>) =>
    setLines((prev) => prev.map((l) => (l.key === key
      ? { ...l, components: l.components.map((c, i) => (i === index ? { ...c, ...patch } : c)) }
      : l)))

  const onAddDiscount = (key: string) =>
    setLines((prev) => prev.map((l) => (l.key === key
      ? {
        ...l,
        components: [...l.components, {
          id: null, type: "discount" as const, code: "REMISE", taxId: null, method: "percent", value: "0",
          state: "applied", computedAmount: 0, origValue: "", origState: "",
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

  const onContact = (value: string) => {
    setContactId(value)
    applyDeliveryAddress(value)
    getContactTerms(value)
      .then((all) => {
        const t = all.find((x) => x.organization_id === orgId)
        if (t?.payment_terms_days !== null && t?.payment_terms_days !== undefined) {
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
    if (!editable) return result
    const add = (key: string, w: LineWarning) => { (result[key] ??= []).push(w) }
    const needed = new Map<string, number>()
    for (const l of lines) {
      if (type.priced) {
        const price = parseNumber(l.unitPrice)
        if (price === null || price <= 0) {
          add(l.key, {
            text: "Prix manquant",
            href: l.articleId ? `/dashboard/articles/${l.articleId}` : undefined,
            action: "Ajouter un prix",
          })
        }
      }
      if (type.key === "delivery" && l.articleId) {
        needed.set(l.articleId, (needed.get(l.articleId) ?? 0) + baseQuantity(l, packagings))
      }
    }
    for (const l of lines) {
      if (type.key !== "delivery" || !l.articleId) continue
      const available = Number(stock.find((b) => b.article_id === l.articleId)?.quantity ?? 0)
      if ((needed.get(l.articleId) ?? 0) > available) {
        add(l.key, { text: `Stock insuffisant : ${available} disponible(s)`, href: `/dashboard/articles/${l.articleId}`, action: "Voir l'article" })
      }
    }
    return result
  }, [lines, editable, type, packagings, stock])

  // ---- order progress -------------------------------------------------------

  const progress = useMemo(() => {
    if (!delivered) return undefined
    const result: Record<string, LineQuantities | null> = {}
    for (const l of lines) {
      if (!l.articleId) { result[l.key] = null; continue }
      const ordered = parseNumber(l.quantity) ?? 0
      const done = delivered.get(deliveredKey(l.articleId, l.packagingId)) ?? 0
      result[l.key] = { ordered, delivered: done, remaining: Math.max(0, ordered - done) }
    }
    return result
  }, [delivered, lines])
  const nothingToDeliver = progress !== undefined &&
    Object.values(progress).every((q) => q === null || q.remaining === 0)

  // ---- actions -------------------------------------------------------------

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err, "L'opération a échoué"))
    } finally {
      setBusy(false)
    }
  }

  // Validates and writes the draft; returns the document's id.
  const write = async (): Promise<string> => {
    if (!orgId) throw new Error("Choisissez une société")
    if (!date) throw new Error("Choisissez une date")
    for (const l of lines) {
      const problem = lineError(l)
      if (problem) throw new Error(problem)
    }
    const termsChanged = paymentTerms !== (full?.financials?.payment_terms ?? "")
    return saveDraft({
      id: doc?.id ?? null,
      type,
      organizationId: orgId,
      currency: org?.base_currency ?? "TND",
      contactId: contactId || null,
      date,
      paymentTerms: paymentTerms.trim() || null,
      paymentTermsChanged: termsChanged,
      lines: toDraftLines(lines, (articleId) => catalogue.find((a) => a.id === articleId)?.base_unit_id ?? null),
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

  const onIssue = () => run(async () => {
    if (!confirm(`Émettre ce document ? Il ne pourra plus être modifié.${type.kind === "stock" ? " Le stock sera mis à jour." : ""}`)) return
    const savedId = await write()
    await issueDocument(savedId)
    if (!doc) router.replace(`${type.route}/${savedId}`)
    else await reload()
  })

  const onDelete = () => run(async () => {
    if (!doc || !confirm("Supprimer ce brouillon ? Cette action est définitive.")) return
    await deleteDraft(doc.id)
    router.push(type.route)
  })

  const onCancel = () => run(async () => {
    if (!doc) return
    if (doc.status === "draft") return          // a draft is deleted, never cancelled
    const text = type.kind === "stock"
      ? "Annuler ce document ? Le stock sera remis comme avant par des mouvements inverses, à la date du jour."
      : "Annuler ce document ?"
    if (!confirm(text)) return
    await cancelDocument(doc.id)
    await reload()
  })

  const onDerive = (target: DocType) => run(async () => {
    if (!doc) return
    const newId = await deriveDocument(doc.id, target)
    router.push(docHref({ id: newId, kind: target.kind, subtype: target.subtype }))
  })

  const onSaveTransport = () => run(async () => {
    if (!doc) return
    await saveDelivery(doc.id, transportPatch(transport))
    await reload()
  })

  const addresses = contact ? customerAddresses(contact) : []

  const drivers = useMemo<DriverOption[]>(() => {
    const tenant = org?.tenant_id
    return contacts
      .filter((c) => (c.active && c.tenant_id === tenant && (c.roles.includes("employee") || c.roles.includes("carrier")))
        || c.id === transport.driver_contact_id)
      .map((c) => ({ id: c.id, display_name: c.display_name, role: c.roles.includes("carrier") ? "carrier" as const : "employee" as const }))
  }, [contacts, org, transport.driver_contact_id])

  const title = doc
    ? `${type.singular} ${documentNumber(doc)}`
    : type.newLabel

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">{title}</h1>
          {doc && <StatusBadge doc={doc} />}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button onClick={onSave} disabled={busy}>{busy ? "Enregistrement..." : "Enregistrer"}</Button>
          )}
          {editable && doc && <Button variant="outline" onClick={onIssue} disabled={busy}>Émettre</Button>}
          {editable && doc && <Button variant="outline" onClick={onDelete} disabled={busy}>Supprimer le brouillon</Button>}
          {doc?.status === "issued" && type.key === "quote" && (
            <Button onClick={() => onDerive(DOC_TYPES.order)} disabled={busy}>Créer la commande</Button>
          )}
          {doc?.status === "issued" && type.key === "order" && (
            <Button onClick={() => onDerive(DOC_TYPES.delivery)} disabled={busy || nothingToDeliver}>Créer un bon de livraison</Button>
          )}
          {doc?.status === "issued" && type.key === "delivery" && (
            <>
              <Button onClick={() => onDerive(DOC_TYPES.client_return)} disabled={busy}>Créer un retour</Button>
              <Button variant="outline" onClick={() => onDerive(DOC_TYPES.returnable_back)} disabled={busy}>Retour de casiers</Button>
            </>
          )}
          {doc?.status === "issued" && (
            <Button variant="outline" onClick={() => onCancel()} disabled={busy}>Annuler</Button>
          )}
          {doc && <DocumentPreviewButton id={doc.id} dirty={dirty} />}
          {doc?.status === "issued" && (
            <Button asChild variant="outline"><Link href={`/print/${doc.id}`} target="_blank">Imprimer</Link></Button>
          )}
        </div>
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {message && <div className="rounded-md bg-green-50 p-3 text-sm text-green-700">{message}</div>}

      {terms?.status === "watch" && contact && (
        <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          <span>Client sous surveillance</span>
          <Button asChild size="sm" variant="outline"><Link href={`/dashboard/contacts/${contact.id}`}>Voir le client</Link></Button>
        </div>
      )}
      {terms?.status === "blocked" && contact && (
        <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          <span>Client bloqué</span>
          <Button asChild size="sm" variant="outline"><Link href={`/dashboard/contacts/${contact.id}`}>Voir le client</Link></Button>
        </div>
      )}
      {editable && !contactId && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Choisissez un client avant d&apos;émettre le document.</div>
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
            <Label>Client</Label>
            {editable ? (
              <Select value={contactId || undefined} onValueChange={onContact}>
                <SelectTrigger><SelectValue placeholder="Choisir un client" /></SelectTrigger>
                <SelectContent>
                  {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.display_name}</SelectItem>)}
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
            {editable ? <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /> : <div className="text-sm">{date}</div>}
          </div>
          {type.calculated && (
            <div className="space-y-2">
              <Label>Conditions de paiement</Label>
              {editable
                ? <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
                : <div className="text-sm">{paymentTerms || "-"}</div>}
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
            warnings={warnings}
            progress={progress}
            onArticle={onArticle}
            onPackaging={onPackaging}
            onQuantity={onQuantity}
            onQuantityBlur={onQuantityBlur}
            onPrice={(key, text) => patchLine(key, { unitPrice: text, priceTouched: true })}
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
              {type.calculated && (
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

      {type.calculated && <TotalsBox financials={full?.financials ?? null} components={full?.components ?? []} taxes={taxes} />}

      <LinkedDocuments links={links} />
    </div>
  )
}
