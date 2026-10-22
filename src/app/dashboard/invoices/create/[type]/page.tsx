"use client"

import { use, useState, useEffect, Fragment } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useContactsStore } from "@/contexts/contacts-store"
import { useArticlesStore } from "@/contexts/articles-store"
import { useMyOrganization } from "@/hooks/use-my-organization"
import { useActionLog } from "@/hooks/use-action-log"
import { createInvoice, getNextDocumentNumber, getPendingIntercoInvoices, defaultDirectionFor, computeInvoiceTotals, consignmentsForLine, coveredQuantity, getConsignments, getInvoice, getInvoiceLines, getOrder, getOrderLines, getQuote, getQuoteLines, markOrderFinal, markQuoteAccepted } from "@/lib/supabase/invoices"
import type { ConsignmentCharge } from "@/lib/supabase/invoices"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { OrganizationBadge, organizationItemClassName, sortMyOrganizationsFirst } from "@/components/organization-option"
import { PAYMENT_METHODS, castJson } from "@/lib/utils"
import { TaxChargesEditor, defaultTaxCharges, cloneTaxCharges, formatTaxCharges } from "@/components/tax-charges-editor"
import { DocumentChargesEditor, stampCharge } from "@/components/document-charges-editor"
import type { DocumentCharge, Invoice, Json, PaymentMethod, TaxCharge, InvoiceDirection } from "@/types/database"

export default function CreateInvoiceFormPage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = use(params)
  const router = useRouter()
  const searchParams = useSearchParams()
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts, organizations } = useContactsStore()
  const { articles, updateArticle: updateArticleInStore } = useArticlesStore()
  const { isContactMyOrganization, isArticleMyOrganization, organizationByContactId } = useMyOrganization()
  const logAction = useActionLog("invoices")

  const invoiceType = type as "standard" | "credit" | "debit"
  const isAdjustment = invoiceType === "credit" || invoiceType === "debit"
  // Credit/debit note lines always hold real, positive quantities/amounts
  // (e.g. "2 units returned" is quantity 2, never -2) — whether a
  // correction adds or subtracts is decided by invoiceType alone wherever
  // totals get aggregated or displayed, never by a stored sign.
  const sourceOrderId = searchParams.get("sourceOrderId")
  const sourceQuoteId = searchParams.get("sourceQuoteId")
  const originalInvoiceIdParam = searchParams.get("originalInvoiceId")
  const flow: "sale" | "purchase" = sourceOrderId ? "purchase" : "sale"
  const isInferredFlow = Boolean(sourceOrderId || sourceQuoteId || originalInvoiceIdParam)

  const [organizationId, setOrganizationId] = useState(selectedOrgId !== "all" ? selectedOrgId : "")
  const [counterpartyId, setCounterpartyId] = useState(searchParams.get("selectedContact") || "")
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [dueDate, setDueDate] = useState("")
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("")
  const [flowChoice, setFlowChoice] = useState<"sale" | "purchase">(flow)
  const [direction, setDirection] = useState<InvoiceDirection>(defaultDirectionFor(flow))
  const [manualNumber, setManualNumber] = useState("")
  const [originalInvoiceId, setOriginalInvoiceId] = useState("")
  const [notes, setNotes] = useState("")
  const [lines, setLines] = useState<Array<{ code: string; designation: string; unit: string | null; quantity: number; unit_price_excl_tax: number; transfer_price: number; tax_charges: TaxCharge[]; article_id: string | null; consignments: ConsignmentCharge[] }>>([])
  const [documentCharges, setDocumentCharges] = useState<DocumentCharge[]>([])
  const [expandedLine, setExpandedLine] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [prefilling, setPrefilling] = useState(isInferredFlow)
  const [sourceLabel, setSourceLabel] = useState<string | null>(null)

  // A purchase-side correction is normally the supplier's own paperwork
  // (their avoir/debit note, their reference number) arriving the same way
  // the original purchase invoice did — same rule as standard invoices, no
  // carve-out for adjustments.
  const isMoneyOut = direction === "out"

  // A purchase from a sister organization is that organization's sale, so
  // its number comes from the seller's own sequence rather than being typed:
  // the seller books its side under the same number (supabase/23-interco-mirror.sql).
  const intercoSellerId = isMoneyOut ? organizationByContactId.get(counterpartyId) : undefined
  const intercoSeller = intercoSellerId && intercoSellerId !== organizationId
    ? organizations.find((o) => o.id === intercoSellerId)
    : undefined
  const [waitingFromSeller, setWaitingFromSeller] = useState<Invoice[]>([])

  // If the seller already issued its invoices, booking those keeps one
  // invoice per sale instead of a second, unrelated purchase.
  useEffect(() => {
    if (!intercoSeller || !organizationId) { setWaitingFromSeller([]); return }
    getPendingIntercoInvoices(organizationByContactId, organizationId)
      .then((pending) => setWaitingFromSeller(pending.filter((inv) => inv.organization_id === intercoSeller.id)))
      .catch((err) => console.error(err))
  }, [intercoSeller, organizationId, organizationByContactId])

  // Auto-select the issuing organization when there's only one to choose from
  // (the global organization filter already covers the case where one is pre-selected).
  useEffect(() => {
    if (isInferredFlow || organizationId) return
    if (organizations.length === 1) setOrganizationId(organizations[0].id)
  }, [organizations, organizationId, isInferredFlow])

  // Seed the issuing org's timbre fiscal. Only on an invoice we issue
  // ourselves: a supplier's invoice carries their stamp, and an avoir doesn't
  // re-charge it. Seeding only while the list is still empty is what stops an
  // organization switch from clobbering charges the user has already edited.
  useEffect(() => {
    if (isMoneyOut || invoiceType !== "standard") return
    const stampDuty = organizations.find((o) => o.id === organizationId)?.stamp_duty
    if (!stampDuty) return
    setDocumentCharges((current) => (current.length === 0 ? [stampCharge(stampDuty)] : current))
  }, [organizationId, organizations, isMoneyOut, invoiceType])

  useEffect(() => {
    async function prefillFromOriginalInvoice() {
      try {
        const original = await getInvoice(originalInvoiceIdParam!)
        if (!original) return
        const [originalLines, originalConsignments] = await Promise.all([
          getInvoiceLines(original.id),
          getConsignments(original.id),
        ])
        setOrganizationId(original.organization_id)
        setCounterpartyId(original.counterparty_id)
        setOriginalInvoiceId(original.id)
        setLines(originalLines.map((l) => ({
          code: l.code,
          designation: l.designation,
          unit: l.unit,
          quantity: l.quantity,
          unit_price_excl_tax: l.unit_price_excl_tax,
          transfer_price: 0,
          tax_charges: cloneTaxCharges(castJson<TaxCharge[]>(l.tax_charges)),
          article_id: l.article_id,
          // What was actually charged on the original invoice's own line,
          // not a fresh recompute from the article's config — if the
          // article's packaging changed since, a correction still needs to
          // reverse exactly what was originally charged.
          consignments: originalConsignments
            .filter((c) => c.source_line_id === l.id)
            .map((c) => ({ packaging_type: c.packaging_type, units_per_article: c.units_per_article, quantity: c.quantity, deposit_value: c.deposit_value, total: c.total })),
        })))
        setDirection(original.direction || "in")
        setSourceLabel(`invoice ${original.number}`)
      } catch (err) {
        console.error(err)
        alert("Échec du chargement de la facture d'origine")
      } finally {
        setPrefilling(false)
      }
    }
    if (originalInvoiceIdParam) prefillFromOriginalInvoice()
  }, [originalInvoiceIdParam, invoiceType])

  useEffect(() => {
    async function prefillFromSource() {
      try {
        if (sourceOrderId) {
          const order = await getOrder(sourceOrderId)
          if (!order) return
          const orderLines = await getOrderLines(sourceOrderId)
          setOrganizationId(order.organization_id)
          setCounterpartyId(order.counterparty_id)
          setLines(orderLines.map((l) => ({
            code: l.code,
            designation: l.designation,
            unit: l.unit,
            quantity: l.quantity,
            unit_price_excl_tax: l.unit_price_excl_tax ?? 0,
            transfer_price: 0,
            tax_charges: defaultTaxCharges(),
            article_id: null,
            consignments: [],
          })))
          setDirection(defaultDirectionFor("purchase"))
          setSourceLabel(`order ${order.number}`)
        } else if (sourceQuoteId) {
          const quote = await getQuote(sourceQuoteId)
          if (!quote) return
          const quoteLines = await getQuoteLines(sourceQuoteId)
          setOrganizationId(quote.organization_id)
          setCounterpartyId(quote.counterparty_id)
          setNotes(quote.notes || "")
          setLines(quoteLines.map((l) => {
            // Inherit whatever packaging selection was shown/edited on the
            // quote itself, rather than recomputing blind and losing it —
            // only fall back to a fresh suggestion if the quote never had one.
            const quotedConsignments = castJson<ConsignmentCharge[]>(l.consignments)
            const article = l.article_id ? articles.find((a) => a.id === l.article_id) : null
            return {
              code: l.code,
              designation: l.designation,
              unit: l.unit,
              quantity: l.quantity,
              unit_price_excl_tax: l.unit_price_excl_tax,
              transfer_price: 0,
              tax_charges: cloneTaxCharges(castJson<TaxCharge[]>(l.tax_charges)),
              article_id: l.article_id,
              consignments: quotedConsignments.length > 0 ? quotedConsignments : (article ? consignmentsForLine(article, l.quantity) : []),
            }
          }))
          setDirection(defaultDirectionFor("sale"))
          setSourceLabel(`quote ${quote.number}`)
        }
      } catch (err) {
        console.error(err)
        alert("Échec du chargement du document source")
      } finally {
        setPrefilling(false)
      }
    }
    if (sourceOrderId || sourceQuoteId) prefillFromSource()
  }, [sourceOrderId, sourceQuoteId])

  const addFromArticle = (articleId: string) => {
    const article = articles.find((a) => a.id === articleId)
    if (!article) return
    setLines([...lines, {
      code: article.code,
      designation: article.designation,
      unit: article.unit,
      quantity: 1,
      unit_price_excl_tax: article.unit_price_puht,
      transfer_price: article.transfer_price,
      tax_charges: cloneTaxCharges(castJson<TaxCharge[]>(article.tax_charges)),
      article_id: article.id,
      consignments: consignmentsForLine(article, 1),
    }])
  }

  const addFreeformLine = () => {
    setLines([...lines, { code: "", designation: "", unit: null, quantity: 1, unit_price_excl_tax: 0, transfer_price: 0, tax_charges: defaultTaxCharges(), article_id: null, consignments: [] }])
  }

  const updateLine = (i: number, patch: Partial<typeof lines[0]>) => {
    const updated = [...lines]
    updated[i] = { ...updated[i], ...patch }
    // Changing quantity re-suggests the packaging selection from scratch —
    // any manual tweak to it is for the quantity that was there before.
    if (patch.quantity !== undefined) {
      const article = updated[i].article_id ? articles.find((a) => a.id === updated[i].article_id) : null
      updated[i].consignments = article ? consignmentsForLine(article, patch.quantity) : []
    }
    setLines(updated)
  }

  const removeLine = (i: number) => setLines(lines.filter((_, idx) => idx !== i))

  const addConsignmentLine = (lineIndex: number) => {
    const updated = [...lines]
    updated[lineIndex].consignments = [...updated[lineIndex].consignments, { packaging_type: "", units_per_article: 1, quantity: 1, deposit_value: 0, total: 0 }]
    setLines(updated)
  }

  const updateConsignmentLine = (lineIndex: number, pkgIndex: number, patch: Partial<ConsignmentCharge>) => {
    const updated = [...lines]
    const consignments = [...updated[lineIndex].consignments]
    const merged = { ...consignments[pkgIndex], ...patch }
    merged.total = merged.quantity * merged.deposit_value
    consignments[pkgIndex] = merged
    updated[lineIndex] = { ...updated[lineIndex], consignments }
    setLines(updated)
  }

  const removeConsignmentLine = (lineIndex: number, pkgIndex: number) => {
    const updated = [...lines]
    updated[lineIndex] = { ...updated[lineIndex], consignments: updated[lineIndex].consignments.filter((_, idx) => idx !== pkgIndex) }
    setLines(updated)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!organizationId) { alert("Sélectionner l'organisation émettrice"); return }
    if (!counterpartyId) { alert("Sélectionner un tiers"); return }
    if (lines.length === 0) { alert("Ajoutez au moins une ligne"); return }
    if (isAdjustment && !originalInvoiceId) { alert("Sélectionner la facture d'origine"); return }
    if (isMoneyOut && !intercoSeller && !manualNumber.trim()) { alert("Saisissez le numéro de facture du fournisseur"); return }

    setLoading(true)
    try {
      const invoiceLines = lines.map((l) => ({
        article_id: l.article_id,
        code: l.code,
        designation: l.designation,
        unit: l.unit,
        quantity: l.quantity,
        unit_price_excl_tax: l.unit_price_excl_tax,
        discount_percent: 0,
        tax_charges: l.tax_charges as unknown as Json,
        transfer_price: l.transfer_price,
        consignments: l.consignments,
      }))

      const numberPrefix = invoiceType === "credit" ? "CN" : invoiceType === "debit" ? "DN" : "I"
      // A money-out invoice records what the supplier issued to us — their
      // number, not ours to generate.
      const number = intercoSeller
        ? await getNextDocumentNumber(intercoSeller.id, numberPrefix)
        : isMoneyOut ? manualNumber.trim() : await getNextDocumentNumber(organizationId, numberPrefix)
      const { invoice, updatedArticles } = await createInvoice(
        {
          number,
          date,
          due_date: dueDate || null,
          organization_id: organizationId,
          counterparty_kind: "contact",
          counterparty_id: counterpartyId,
          type: invoiceType,
          direction,
          payment_method: paymentMethod || null,
          source_order_id: sourceOrderId || null,
          source_quote_id: sourceQuoteId || null,
          source_delivery_id: null,
          original_invoice_id: isAdjustment ? (originalInvoiceId || null) : null,
          notes: notes || null,
          charges: documentCharges,
        },
        invoiceLines
      )
      for (const article of updatedArticles) updateArticleInStore(article.id, article)
      if (sourceOrderId) await markOrderFinal(sourceOrderId)
      if (sourceQuoteId) await markQuoteAccepted(sourceQuoteId)
      await logAction(`Created ${invoiceType} invoice ${invoice.number}`, invoice.id, organizationId)
      router.push(`/dashboard/invoices/${invoice.id}`)
    } catch (err) {
      console.error(err)
      alert("Échec de la création de la facture")
    } finally {
      setLoading(false)
    }
  }

  const filteredContacts = sortMyOrganizationsFirst(
    contacts.filter((c) =>
      c.internal_organization_id !== organizationId &&
      (invoiceType === "standard" && !sourceOrderId ? c.party_type !== "supplier" : true)
    ),
    isContactMyOrganization
  )
  const sortedArticles = sortMyOrganizationsFirst(articles, isArticleMyOrganization)

  const totals = computeInvoiceTotals(lines, documentCharges)

  if (prefilling) return <div className="text-muted-foreground">Chargement du document source...</div>

  const pageTitle = sourceLabel
    ? isAdjustment
      ? `${invoiceType === "credit" ? "Ajouter un avoir" : "Ajouter une facture de débit"} — depuis ${sourceLabel}`
      : `Confirmer la facture — depuis ${sourceLabel}`
    : invoiceType === "credit"
      ? "Créer un avoir"
      : invoiceType === "debit"
        ? "Créer une facture de débit"
        : "Créer une facture"

  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-2xl font-bold">{pageTitle}</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>En-tête</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {isAdjustment && originalInvoiceIdParam && (
              <div className="text-sm">
                <span className="text-muted-foreground">Facture corrigée :</span>{" "}
                <button type="button" className="underline hover:no-underline" onClick={() => router.push(`/dashboard/invoices/${originalInvoiceIdParam}`)}>
                  {sourceLabel ? sourceLabel.replace(/^invoice /, "") : "…"}
                </button>
              </div>
            )}
            {/* Org and counterparty are locked (not just prefilled) for a credit/debit
                note — they're inherited from the invoice being corrected, and letting
                someone repoint a correction at a different org/customer than its
                original would break the relationship the whole document exists for. */}
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Organisation émettrice *</Label>
                {isAdjustment ? (
                  <div className="text-sm py-2">{organizations.find((o) => o.id === organizationId)?.name || "—"}</div>
                ) : (
                  <Select value={organizationId} onValueChange={setOrganizationId}>
                    <SelectTrigger><SelectValue placeholder="Sélectionner l'organisation émettrice" /></SelectTrigger>
                    <SelectContent>
                      {organizations.map((o) => (
                        <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="grid gap-2">
                <Label>Tiers *</Label>
                {isAdjustment ? (
                  <div className="text-sm py-2">{contacts.find((c) => c.id === counterpartyId)?.company_name || "—"}</div>
                ) : (
                  <Select
                    value={counterpartyId}
                    onValueChange={(v) => {
                      if (v === "__new__") { router.push("/dashboard/contacts/add"); return }
                      setCounterpartyId(v)
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder="Sélectionner un contact" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__new__">+ Nouveau contact</SelectItem>
                      <SelectSeparator />
                      {filteredContacts.map((c) => (
                        <SelectItem key={c.id} value={c.id} className={organizationItemClassName(isContactMyOrganization(c))}>
                          {c.company_name}
                          {isContactMyOrganization(c) && <OrganizationBadge />}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="grid gap-2">
                <Label>Number{isMoneyOut && !intercoSeller ? " *" : ""}</Label>
                {intercoSeller ? (
                  <div className="text-sm text-muted-foreground py-2">Attribué dans la numérotation de {intercoSeller.name} à l&apos;enregistrement</div>
                ) : isMoneyOut ? (
                  <Input value={manualNumber} onChange={(e) => setManualNumber(e.target.value)} placeholder="Numéro de facture du fournisseur" />
                ) : (
                  <div className="text-sm text-muted-foreground py-2">Généré automatiquement à l&apos;enregistrement</div>
                )}
              </div>
              <div className="grid gap-2"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
              <div className="grid gap-2"><Label>Échéance</Label><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
            </div>
            {intercoSeller && waitingFromSeller.length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/20">
                {intercoSeller.name} a déjà émis {waitingFromSeller.length === 1 ? "une facture qui attend" : `${waitingFromSeller.length} factures qui attendent`} d&apos;être comptabilisée{waitingFromSeller.length === 1 ? "" : "s"} ici :{" "}
                {waitingFromSeller.map((inv, i) => (
                  <Fragment key={inv.id}>
                    {i > 0 && ", "}
                    <button type="button" className="underline hover:no-underline" onClick={() => router.push(`/dashboard/invoices/${inv.id}/book`)}>{inv.number}</button>
                  </Fragment>
                ))}
                . Comptabilisez-la plutôt que de saisir un nouvel achat.
              </div>
            )}
            <div className="grid grid-cols-3 gap-4">
              <div className="grid gap-2">
                <Label>Mode de paiement</Label>
                <Select value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}>
                  <SelectTrigger><SelectValue placeholder="Sélectionner le mode de paiement" /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!isInferredFlow && (
                <div className="grid gap-2">
                  <Label>Vente ou achat *</Label>
                  <Select value={flowChoice} onValueChange={(v) => { const f = v as "sale" | "purchase"; setFlowChoice(f); setDirection(defaultDirectionFor(f)) }}>
                    <SelectTrigger><SelectValue placeholder="Sélectionner" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sale">Vente</SelectItem>
                      <SelectItem value="purchase">Achat</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Lignes</CardTitle>
            <div className="flex gap-2">
              <Select onValueChange={addFromArticle}>
                <SelectTrigger className="w-[200px]"><SelectValue placeholder="Ajouter depuis un article" /></SelectTrigger>
                <SelectContent>
                  {sortedArticles.map((a) => (
                    <SelectItem key={a.id} value={a.id} className={organizationItemClassName(isArticleMyOrganization(a))}>
                      {a.code} — {a.designation}
                      {isArticleMyOrganization(a) && <OrganizationBadge />}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" onClick={addFreeformLine}>Ligne libre</Button>
            </div>
          </CardHeader>
          <CardContent>
            {lines.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">Aucune ligne ajoutée</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left p-2">Code</th>
                    <th className="text-left p-2">Désignation</th>
                    <th className="text-right p-2">Qté</th>
                    <th className="text-left p-2">Unité</th>
                    <th className="text-right p-2">PUHT</th>
                    <th className="text-left p-2">Taxes</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, i) => (
                    <Fragment key={i}>
                      <tr className="border-b">
                        <td className="p-1"><Input value={line.code} onChange={(e) => updateLine(i, { code: e.target.value })} className="h-8" /></td>
                        <td className="p-1"><Input value={line.designation} onChange={(e) => updateLine(i, { designation: e.target.value })} className="h-8" /></td>
                        <td className="p-1"><Input type="number" value={line.quantity} onChange={(e) => updateLine(i, { quantity: Number(e.target.value) })} className="h-8 w-20 text-right" /></td>
                        <td className="p-1"><Input value={line.unit || ""} onChange={(e) => updateLine(i, { unit: e.target.value || null })} className="h-8 w-20" /></td>
                        <td className="p-1"><Input type="number" step="0.01" value={line.unit_price_excl_tax} onChange={(e) => updateLine(i, { unit_price_excl_tax: Number(e.target.value) })} className="h-8 w-24 text-right" /></td>
                        <td className="p-1">
                          <Button type="button" variant="outline" size="sm" onClick={() => setExpandedLine(expandedLine === i ? null : i)}>
                            {formatTaxCharges(line.tax_charges)}
                          </Button>
                        </td>
                        <td className="p-1 whitespace-nowrap">
                          <Button type="button" variant="ghost" size="sm" onClick={() => addConsignmentLine(i)} title="Ajouter une consigne d'emballage pour cette ligne">+ Consigne</Button>
                          <Button type="button" variant="ghost" size="sm" onClick={() => removeLine(i)}>X</Button>
                        </td>
                      </tr>
                      {expandedLine === i && (
                        <tr className="border-b bg-muted/30">
                          <td colSpan={7} className="p-3">
                            <TaxChargesEditor charges={line.tax_charges} onChange={(charges) => updateLine(i, { tax_charges: charges })} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {lines.some((l) => l.consignments.length > 0) && (
          <Card>
            <CardHeader><CardTitle>Consignations</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {lines.map((line, i) => {
                if (line.consignments.length === 0) return null
                const covered = coveredQuantity(line.consignments)
                return (
                  <div key={i} className="space-y-2">
                    <div className="text-sm font-medium">{line.designation || "Line"} <span className="text-muted-foreground font-normal">(qty {line.quantity})</span></div>
                    {covered < line.quantity && (
                      <div className="text-sm text-amber-600">⚠ Selected packaging covers {covered} of {line.quantity} units ordered.</div>
                    )}
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b"><th className="text-left p-2">Type</th><th className="text-right p-2">Taille du contenant</th><th className="text-right p-2">Contenants</th><th className="text-right p-2">Consigne/unité</th><th className="text-right p-2">Total</th><th></th></tr>
                      </thead>
                      <tbody>
                        {line.consignments.map((c, j) => (
                          <tr key={j} className="border-b">
                            <td className="p-1"><Input value={c.packaging_type} onChange={(e) => updateConsignmentLine(i, j, { packaging_type: e.target.value })} className="h-8" /></td>
                            <td className="p-1"><Input type="number" value={c.units_per_article} onChange={(e) => updateConsignmentLine(i, j, { units_per_article: Number(e.target.value) })} className="h-8 w-20 text-right" /></td>
                            <td className="p-1"><Input type="number" value={c.quantity} onChange={(e) => updateConsignmentLine(i, j, { quantity: Number(e.target.value) })} className="h-8 w-20 text-right" /></td>
                            <td className="p-1"><Input type="number" step="0.01" value={c.deposit_value} onChange={(e) => updateConsignmentLine(i, j, { deposit_value: Number(e.target.value) })} className="h-8 w-24 text-right" /></td>
                            <td className="p-2 text-right">{c.total.toFixed(2)} TND</td>
                            <td className="p-1"><Button type="button" variant="ghost" size="sm" onClick={() => removeConsignmentLine(i, j)}>X</Button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle>Charges de la facture</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Appliquées une seule fois à la facture entière, pas par ligne — le timbre fiscal notamment.
            </p>
            <DocumentChargesEditor charges={documentCharges} onChange={setDocumentCharges} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Totaux</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Total HT :</span><span>{totals.subtotal_excl_tax.toFixed(2)} TND</span></div>
            {Object.entries(totals.chargesByKey).map(([key, amount]) => (
              <div key={key} className="flex justify-between"><span>{key} :</span><span>{amount.toFixed(2)} TND</span></div>
            ))}
            <div className="flex justify-between font-bold border-t pt-2"><span>TTC :</span><span>{totals.total_incl_tax.toFixed(2)} TND</span></div>
          </CardContent>
        </Card>

        <div className="grid gap-2">
          <Label>Notes</Label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (facultatif)..." />
        </div>

        <div className="flex gap-4">
          <Button type="submit" disabled={loading}>{loading ? "Enregistrement..." : "Enregistrer la facture"}</Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
        </div>
      </form>
    </div>
  )
}
