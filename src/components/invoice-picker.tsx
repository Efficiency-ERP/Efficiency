"use client"

// "Nouvelle facture": pick a company and a customer, then what to invoice (orders,
// delivery notes, or quotes for a direct invoice). The database builds the invoice.
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { documentNumber, money } from "@/lib/documents/kinds"
import { isBilled, isDeliveryInvoiced, type BillingState } from "@/lib/documents/invoicing"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { createInvoice, getBillingState, listInvoiceSources, type InvoiceSource } from "@/lib/supabase/documents"

export function InvoicePicker() {
  const router = useRouter()
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts } = useContactsStore()
  const writable = useMemo(() => organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member"), [organizations, roles])

  const [orgId, setOrgId] = useState<string>(() => {
    if (selectedOrgId !== "all" && writable.some((o) => o.id === selectedOrgId)) return selectedOrgId
    return writable.length === 1 ? writable[0].id : ""
  })
  const [contactId, setContactId] = useState("")
  const [sources, setSources] = useState<InvoiceSource[] | null>(null)
  const [billing, setBilling] = useState<BillingState | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showQuotes, setShowQuotes] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const tenant = organizations.find((o) => o.id === orgId)?.tenant_id
  const customers = useMemo(
    () => contacts.filter((c) => c.active && c.roles.includes("customer") && c.tenant_id === tenant),
    [contacts, tenant],
  )

  useEffect(() => {
    if (!orgId || !contactId) return
    let cancelled = false
    Promise.all([listInvoiceSources(orgId, contactId), getBillingState()])
      .then(([s, b]) => { if (!cancelled) { setSources(s); setBilling(b) } })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [orgId, contactId])

  const onOrg = (value: string) => { setOrgId(value); setContactId(""); setSources(null); setSelected(new Set()) }
  const onContact = (value: string) => { setContactId(value); setSources(null); setSelected(new Set()); setError(null) }

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const orders = (sources ?? []).filter((d) => d.kind === "order")
  const deliveries = (sources ?? []).filter((d) => d.kind === "stock")
  const quotes = (sources ?? []).filter((d) => d.kind === "quote")

  const onCreate = async () => {
    setBusy(true)
    setError(null)
    try {
      const id = await createInvoice([...selected])
      router.push(`/dashboard/invoices/${id}`)
    } catch (err) {
      setError(errorMessage(err, "La création de la facture a échoué"))
      setBusy(false)
    }
  }

  const blankHref = `/dashboard/invoices/new?blank=1${orgId ? `&org=${orgId}` : ""}${contactId ? `&contact=${contactId}` : ""}`

  const section = (title: string, docs: InvoiceSource[], badge: (d: InvoiceSource) => { label: string; disabled: boolean } | null) => (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10" />
              <TableHead>Numéro</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Total TTC</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {docs.map((d) => {
              const b = badge(d)
              return (
                <TableRow key={d.id}>
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={selected.has(d.id)}
                      disabled={b?.disabled}
                      onChange={() => toggle(d.id)}
                      aria-label={`Facturer ${documentNumber({ number: d.number, status: "issued" })}`}
                    />
                  </TableCell>
                  <TableCell>{documentNumber({ number: d.number, status: "issued" })}</TableCell>
                  <TableCell>{d.date}</TableCell>
                  <TableCell className="text-right">{d.total === null ? "-" : money(d.total)}</TableCell>
                  <TableCell>{b && <Badge variant="outline">{b.label}</Badge>}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Nouvelle facture</h1>
        <Button asChild variant="outline"><Link href={blankHref}>Facture vide</Link></Button>
      </div>

      <Card>
        <CardHeader><CardTitle>Client</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Société</Label>
            <Select value={orgId || undefined} onValueChange={onOrg}>
              <SelectTrigger><SelectValue placeholder="Choisir une société" /></SelectTrigger>
              <SelectContent>
                {writable.map((o) => <SelectItem key={o.id} value={o.id}>{organizationName(o)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Client</Label>
            <Select value={contactId || undefined} onValueChange={onContact} disabled={!orgId}>
              <SelectTrigger><SelectValue placeholder="Choisir un client" /></SelectTrigger>
              <SelectContent>
                {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.display_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {orgId && contactId && sources === null && !error && <div className="text-muted-foreground">Chargement...</div>}

      {sources && billing && (
        <>
          {orders.length === 0 && deliveries.length === 0 && (
            <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
              Aucune commande ni aucun bon de livraison émis pour ce client. Vous pouvez facturer un devis directement ou créer une facture vide.
            </div>
          )}
          {orders.length > 0 && section("Commandes", orders, (d) => (isBilled(d.id, billing) ? { label: "Facturée", disabled: false } : null))}
          {deliveries.length > 0 && section("Bons de livraison", deliveries, (d) => (
            isDeliveryInvoiced(d.id, billing) ? { label: "Déjà facturé", disabled: true } : null
          ))}
          {quotes.length > 0 && (
            <div className="space-y-2">
              <Button variant="ghost" size="sm" onClick={() => setShowQuotes((v) => !v)}>
                {showQuotes ? "Masquer" : "Afficher"} les devis (facturation directe)
              </Button>
              {showQuotes && section("Devis (facturation directe)", quotes, () => null)}
            </div>
          )}
          <div className="flex gap-2">
            <Button onClick={onCreate} disabled={busy || selected.size === 0}>
              {busy ? "Création..." : "Créer la facture"}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
