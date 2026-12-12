// @ts-nocheck -- legacy screen, not yet on the V1 tables (see src/lib/v1-scope.ts)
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
import { getQuotes } from "@/lib/supabase/invoices"
import { SectionTabs } from "@/components/section-tabs"
import { SALES_TABS } from "@/lib/section-tabs-config"
import { quoteStatusLabel } from "@/lib/documents/status-labels"
import type { Quote, InvoiceTotals } from "@/types/legacy-database"

export default function AllQuotesPage() {
  const router = useRouter()
  const { isInterco } = useMyOrganization()
  const { selectedOrgId } = useOrganizationSelection()
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      try {
        const orgId = selectedOrgId !== "all" ? selectedOrgId : undefined
        const data = await getQuotes(orgId)
        setQuotes(data)
      } catch (err) {
        console.error("Failed to load quotes:", err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [selectedOrgId])

  const filteredQuotes = useMemo(() => {
    return quotes.filter((q) => {
      if (search && !q.number.toLowerCase().includes(search.toLowerCase())) return false
      if (statusFilter !== "all" && q.status !== statusFilter) return false
      return true
    })
  }, [quotes, search, statusFilter])

  const statusVariant = (status: string) => {
    switch (status) {
      case "accepted": return "default" as const
      case "rejected": return "destructive" as const
      case "sent": return "secondary" as const
      default: return "outline" as const
    }
  }

  return (
    <div className="space-y-4">
      <SectionTabs tabs={SALES_TABS} />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Devis</h1>
        <Button onClick={() => router.push("/dashboard/quotes/create")}>Créer un devis</Button>
      </div>
      {loading ? (
        <div className="text-muted-foreground">Chargement des devis...</div>
      ) : (
        <>
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Total</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{quotes.length}</CardContent></Card>
          <div className="flex gap-4">
            <Input
              placeholder="Rechercher par numéro..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-sm"
            />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[150px]"><SelectValue placeholder="Tous les statuts" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les statuts</SelectItem>
                <SelectItem value="draft">Brouillon</SelectItem>
                <SelectItem value="sent">Envoyé</SelectItem>
                <SelectItem value="accepted">Accepté</SelectItem>
                <SelectItem value="rejected">Refusé</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-3">Numéro</th>
                  <th className="text-left p-3">Date</th>
                  <th className="text-left p-3">Statut</th>
                  <th className="text-right p-3">TTC</th>
                  <th className="text-right p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.length === 0 ? (
                  <tr><td colSpan={5} className="text-center p-8 text-muted-foreground">Aucun devis</td></tr>
                ) : filteredQuotes.map((q) => {
                  const totals = castJson<InvoiceTotals>(q.totals)
                  return (
                    <tr key={q.id} className="border-b hover:bg-muted/30">
                      <td className="p-3">
                        <button onClick={() => router.push(`/dashboard/quotes/${q.id}`)} className="underline hover:no-underline">
                          {q.number}
                        </button>
                        {isInterco(q) && <IntercoBadge />}
                      </td>
                      <td className="p-3">{q.date}</td>
                      <td className="p-3"><Badge variant={statusVariant(q.status || "draft")}>{quoteStatusLabel(q.status)}</Badge></td>
                      <td className="p-3 text-right">{formatTND(totals.total_incl_tax || 0)}</td>
                      <td className="p-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => router.push(`/dashboard/quotes/${q.id}`)}>Voir</Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
