"use client"

import { useMyOrganization } from "@/hooks/use-my-organization"
import { IntercoBadge } from "@/components/organization-option"
import { useState, useEffect, useMemo } from "react"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { useRouter } from "next/navigation"
import { formatTND, castJson } from "@/lib/utils"
import { getInvoices, getPendingIntercoInvoices, correctionSign, netCashFlow } from "@/lib/supabase/invoices"
import { useContactsStore } from "@/contexts/contacts-store"
import type { Invoice, InvoiceTotals, InvoiceType } from "@/types/database"

export default function AllInvoicesPage() {
  const router = useRouter()
  const { isInterco, organizationByContactId } = useMyOrganization()
  const { organizations } = useContactsStore()
  const { selectedOrgId } = useOrganizationSelection()
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState<string>("all")
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  // Interco invoices a sister organization recorded that still have to be
  // booked on this side (for the selected organization, or any of ours).
  const [pendingInterco, setPendingInterco] = useState<Invoice[]>([])

  useEffect(() => {
    getPendingIntercoInvoices(organizationByContactId, selectedOrgId !== "all" ? selectedOrgId : undefined)
      .then(setPendingInterco)
      .catch((err) => console.error("Failed to load interco invoices to book:", err))
  }, [organizationByContactId, selectedOrgId])

  const organizationName = (id: string | undefined) => organizations.find((o) => o.id === id)?.name ?? "—"

  useEffect(() => {
    async function load() {
      try {
        const orgId = selectedOrgId !== "all" ? selectedOrgId : undefined
        const data = await getInvoices(orgId)
        setInvoices(data)
      } catch (err) {
        console.error("Failed to load invoices:", err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [selectedOrgId])

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (search) {
        const q = search.toLowerCase()
        if (!inv.number.toLowerCase().includes(q)) return false
      }
      if (typeFilter !== "all" && inv.subtype !== typeFilter) return false
      return true
    })
  }, [invoices, search, typeFilter])

  const totalCount = invoices.length
  const moneyIn = invoices.filter((i) => i.direction === "in").reduce((s, i) => s + correctionSign((i.subtype as InvoiceType) || "standard") * ((castJson<InvoiceTotals>(i.totals)).total_incl_tax || 0), 0)
  const moneyOut = invoices.filter((i) => i.direction === "out").reduce((s, i) => s + correctionSign((i.subtype as InvoiceType) || "standard") * ((castJson<InvoiceTotals>(i.totals)).total_incl_tax || 0), 0)

  if (loading) return <div className="text-muted-foreground">Chargement des factures...</div>

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Factures</h1>
        <div className="flex gap-2">
          <Button onClick={() => router.push("/dashboard/invoices/create")}>Créer une facture</Button>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Total</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{totalCount}</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Encaissements</CardTitle></CardHeader><CardContent className="text-2xl font-semibold text-emerald-600">{formatTND(moneyIn)}</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Décaissements</CardTitle></CardHeader><CardContent className="text-2xl font-semibold text-red-600">{formatTND(moneyOut)}</CardContent></Card>
      </div>
      {pendingInterco.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Factures interco à comptabiliser ({pendingInterco.length})</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <tbody>
                {pendingInterco.map((inv) => (
                  <tr key={inv.id} className="border-b last:border-0">
                    <td className="p-2">
                      <button onClick={() => router.push(`/dashboard/invoices/${inv.id}`)} className="underline hover:no-underline">{inv.number}</button>
                    </td>
                    <td className="p-2">{organizationName(inv.organization_id)} → {organizationName(organizationByContactId.get(inv.counterparty_id))}</td>
                    <td className="p-2"><Badge variant="outline">{inv.subtype}</Badge></td>
                    <td className="p-2">{inv.date}</td>
                    <td className="p-2 text-right">{formatTND(castJson<InvoiceTotals>(inv.totals).total_incl_tax || 0)}</td>
                    <td className="p-2 text-right">
                      <Button size="sm" onClick={() => router.push(`/dashboard/invoices/${inv.id}/book`)}>Comptabiliser</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <div className="flex gap-4">
        <Input
          placeholder="Rechercher par numéro..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-[150px]"><SelectValue placeholder="Tous les types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les types</SelectItem>
            <SelectItem value="standard">Standard</SelectItem>
            <SelectItem value="credit">Avoir</SelectItem>
            <SelectItem value="debit">Débit</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="text-left p-3">Numéro</th>
              <th className="text-left p-3">Date</th>
              <th className="text-left p-3">Type</th>
              <th className="text-right p-3">Trésorerie</th>
              <th className="text-right p-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredInvoices.length === 0 ? (
              <tr><td colSpan={5} className="text-center p-8 text-muted-foreground">Aucune facture</td></tr>
            ) : filteredInvoices.map((inv) => {
              const flow = netCashFlow(inv)
              return (
                <tr key={inv.id} className="border-b hover:bg-muted/30">
                  <td className="p-3">
                    <button onClick={() => router.push(`/dashboard/invoices/${inv.id}`)} className="underline hover:no-underline">
                      {inv.number}
                    </button>
                    {isInterco(inv) && <IntercoBadge />}
                  </td>
                  <td className="p-3">{inv.date}</td>
                  <td className="p-3"><Badge variant="outline">{inv.subtype}</Badge></td>
                  <td className={`p-3 text-right font-medium ${flow >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                    {flow >= 0 ? "+" : ""}{formatTND(flow)}
                  </td>
                  <td className="p-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => router.push(`/dashboard/invoices/${inv.id}`)}>Voir</Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
