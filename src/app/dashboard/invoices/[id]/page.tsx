"use client"

import { use, useState, useEffect } from "react"
import { useContactsStore } from "@/contexts/contacts-store"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useRouter } from "next/navigation"
import { formatTND, castJson, paymentMethodLabel } from "@/lib/utils"
import { formatTaxCharges } from "@/components/tax-charges-editor"
import { DocumentAttachments } from "@/components/document-attachments"
import { getInvoice, getInvoiceLines, getConsignments, getCorrectionsForInvoice, getCounterpartInvoice } from "@/lib/supabase/invoices"
import { useMyOrganization } from "@/hooks/use-my-organization"
import { isSelfIssued } from "@/lib/documents/print-config"
import type { Invoice, InvoiceLine, ConsignmentLine, InvoiceTotals, TaxCharge, DocumentAttributes } from "@/types/database"

export default function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { contacts, organizations } = useContactsStore()
  const { isInterco, organizationByContactId } = useMyOrganization()
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [lines, setLines] = useState<InvoiceLine[]>([])
  const [consignments, setConsignments] = useState<ConsignmentLine[]>([])
  const [corrections, setCorrections] = useState<Invoice[]>([])
  const [originalInvoice, setOriginalInvoice] = useState<Invoice | null>(null)
  // The same interco invoice as booked by the other organization.
  const [counterpart, setCounterpart] = useState<Invoice | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      try {
        const inv = await getInvoice(id)
        setInvoice(inv)
        if (inv) {
          const [lns, cons, corr, orig, other] = await Promise.all([
            getInvoiceLines(inv.id),
            getConsignments(inv.id),
            getCorrectionsForInvoice(inv.id),
            inv.subtype !== "standard" && inv.source_document_id ? getInvoice(inv.source_document_id) : Promise.resolve(null),
            getCounterpartInvoice(inv),
          ])
          setLines(lns)
          setConsignments(cons)
          setCorrections(corr)
          setOriginalInvoice(orig)
          setCounterpart(other)
        }
      } catch (err) {
        console.error(err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id])

  const counterparty = invoice ? contacts.find((c) => c.id === invoice.counterparty_id) : null
  const issuingOrg = invoice ? organizations.find((o) => o.id === invoice.organization_id) : null

  if (loading) return <div className="text-muted-foreground">Chargement...</div>

  if (!invoice) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Facture introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/invoices")}>Retour aux factures</Button>
    </div>
  )

  const totals = castJson<InvoiceTotals>(invoice.totals)
  const otherSide = organizations.find((o) => o.id === (counterpart?.organization_id ?? organizationByContactId.get(invoice.counterparty_id)))
  const awaitingOtherSide = isInterco(invoice) && !counterpart

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{invoice.number}</h1>
          <p className="text-muted-foreground">{invoice.date}</p>
        </div>
        <div className="flex gap-2">
          {awaitingOtherSide && (
            <Button onClick={() => router.push(`/dashboard/invoices/${invoice.id}/book`)}>
              Comptabiliser chez {otherSide?.name}
            </Button>
          )}
          {invoice.subtype === "standard" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">Ajouter une note</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => router.push(`/dashboard/invoices/create/credit?originalInvoiceId=${invoice.id}`)}>Facture d&apos;avoir</DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(`/dashboard/invoices/create/debit?originalInvoiceId=${invoice.id}`)}>Facture de débit</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {isSelfIssued("invoice", invoice) && (
            <Button variant="outline" onClick={() => router.push(`/documents/invoice/${invoice.id}`)}>
              Imprimer / PDF
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>En-tête</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div><span className="text-muted-foreground">Émetteur:</span> {issuingOrg?.name || "N/A"}</div>
          <div><span className="text-muted-foreground">{invoice.direction === "in" ? "Client" : "Fournisseur"}:</span> {counterparty?.company_name || "N/A"}</div>
          <div><span className="text-muted-foreground">Type :</span> <Badge variant="outline">{invoice.subtype}</Badge></div>
          <div><span className="text-muted-foreground">Vente/Achat :</span> <Badge variant={invoice.direction === "in" ? "default" : "destructive"}>{invoice.direction === "in" ? "Vente" : "Achat"}</Badge></div>
          <div><span className="text-muted-foreground">Échéance :</span> {invoice.due_date || "N/A"}</div>
          <div><span className="text-muted-foreground">Mode de paiement:</span> {paymentMethodLabel(castJson<DocumentAttributes>(invoice.attributes).payment_method)}</div>
          {isInterco(invoice) && (
            <div>
              <span className="text-muted-foreground">{invoice.mirror_of_document_id ? "Copie de la facture" : `Chez ${otherSide?.name ?? "l'autre organisation"}`} :</span>{" "}
              {counterpart ? (
                <button className="underline hover:no-underline" onClick={() => router.push(`/dashboard/invoices/${counterpart.id}`)}>
                  {invoice.mirror_of_document_id ? `${counterpart.number} (${otherSide?.name})` : `comptabilisée — ${counterpart.number}`}
                </button>
              ) : (
                <span className="text-amber-600">pas encore comptabilisée</span>
              )}
            </div>
          )}
          {originalInvoice && (
            <div>
              <span className="text-muted-foreground">Corrige la facture :</span>{" "}
              <button className="underline hover:no-underline" onClick={() => router.push(`/dashboard/invoices/${originalInvoice.id}`)}>
                {originalInvoice.number}
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b"><th className="text-left p-2">Code</th><th className="text-left p-2">Désignation</th><th className="text-right p-2">Qté</th><th className="text-left p-2">Unité</th><th className="text-right p-2">PUHT</th><th className="text-left p-2">Taxes</th></tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-b">
                  <td className="p-2">{line.code}</td>
                  <td className="p-2">{line.designation}</td>
                  <td className="p-2 text-right">{line.quantity}</td>
                  <td className="p-2">{line.unit || "-"}</td>
                  <td className="p-2 text-right">{line.unit_price_excl_tax}</td>
                  <td className="p-2">{formatTaxCharges(castJson<TaxCharge[]>(line.tax_charges))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {consignments.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Consignations</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead><tr className="border-b"><th className="text-left p-2">Type</th><th className="text-right p-2">Unités/Art</th><th className="text-right p-2">Qté</th><th className="text-right p-2">Consigne/unité</th><th className="text-right p-2">Total</th></tr></thead>
              <tbody>
                {consignments.map((c) => (
                  <tr key={c.id} className="border-b">
                    <td className="p-2">{c.packaging_type}</td>
                    <td className="p-2 text-right">{c.units_per_article}</td>
                    <td className="p-2 text-right">{c.quantity}</td>
                    <td className="p-2 text-right">{formatTND(c.deposit_value)}</td>
                    <td className="p-2 text-right">{formatTND(c.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Totaux</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between"><span>Total HT :</span><span>{formatTND(totals.subtotal_excl_tax || 0)}</span></div>
          {Object.entries(totals.chargesByKey || {}).map(([key, amount]) => (
            <div key={key} className="flex justify-between"><span>{key} :</span><span>{formatTND(amount)}</span></div>
          ))}
          <div className="flex justify-between font-bold border-t pt-2"><span>TTC :</span><span>{formatTND(totals.total_incl_tax || 0)}</span></div>
        </CardContent>
      </Card>

      {corrections.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Corrections</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b"><th className="text-left p-2">Numéro</th><th className="text-left p-2">Type</th><th className="text-left p-2">Date</th><th className="text-right p-2">TTC</th></tr>
              </thead>
              <tbody>
                {corrections.map((c) => {
                  const cTotals = castJson<InvoiceTotals>(c.totals)
                  return (
                    <tr key={c.id} className="border-b">
                      <td className="p-2">
                        <button className="underline hover:no-underline" onClick={() => router.push(`/dashboard/invoices/${c.id}`)}>
                          {c.number}
                        </button>
                      </td>
                      <td className="p-2"><Badge variant="outline">{c.subtype}</Badge></td>
                      <td className="p-2">{c.date}</td>
                      <td className={`p-2 text-right font-medium ${c.subtype === "credit" ? "text-red-600" : "text-emerald-600"}`}>
                        {c.subtype === "credit" ? "-" : "+"}{formatTND(cTotals.total_incl_tax || 0)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <DocumentAttachments documentType="invoice" documentId={invoice.id} organizationId={invoice.organization_id} />
    </div>
  )
}
