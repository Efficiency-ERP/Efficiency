// @ts-nocheck -- legacy screen, not yet on the V1 tables (see src/lib/v1-scope.ts)
"use client"

import { useState, useEffect, useMemo } from "react"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useContactsStore } from "@/contexts/contacts-store"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useRouter, useSearchParams } from "next/navigation"
import { formatTND } from "@/lib/utils"
import { getAllConsignmentBalances } from "@/lib/supabase/invoices"
import { SectionTabs } from "@/components/section-tabs"
import { SALES_TABS, PURCHASING_TABS } from "@/lib/section-tabs-config"
import type { ConsignmentBalance } from "@/types/legacy-database"

export default function ConsignmentsPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const side = searchParams.get("side") // "sale" | "purchase" | null (direct nav, shows both)
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts } = useContactsStore()
  const [balances, setBalances] = useState<ConsignmentBalance[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      try {
        const orgId = selectedOrgId !== "all" ? selectedOrgId : undefined
        const data = await getAllConsignmentBalances(orgId)
        setBalances(data)
      } catch (err) {
        console.error("Failed to load consignment balances:", err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [selectedOrgId])

  // A supplier's deposit is a purchase-side balance (they owe us); a
  // customer/other's is sale-side (we owe them) — same split used
  // everywhere else a document infers its side from the counterparty.
  const scopedBalances = useMemo(() => {
    if (!side) return balances
    return balances.filter((b) => {
      const party_type = contacts.find((c) => c.id === b.counterparty_id)?.party_type
      return side === "purchase" ? party_type === "supplier" : party_type !== "supplier"
    })
  }, [balances, contacts, side])

  const totalOutstanding = useMemo(() => scopedBalances.reduce((s, b) => s + b.deposit_outstanding, 0), [scopedBalances])

  return (
    <div className="space-y-4">
      {side === "sale" && <SectionTabs tabs={SALES_TABS} />}
      {side === "purchase" && <SectionTabs tabs={PURCHASING_TABS} />}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Consignations</h1>
        <Button onClick={() => router.push(`/dashboard/consignments/return${side ? `?side=${side}` : ""}`)}>Enregistrer le retour</Button>
      </div>
      {loading ? (
        <div className="text-muted-foreground">Chargement des consignations...</div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Tiers avec un solde</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{new Set(scopedBalances.map((b) => b.counterparty_id)).size}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Total des consignes en cours</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{formatTND(totalOutstanding)}</CardContent></Card>
          </div>
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-3">Tiers</th>
                  <th className="text-left p-3">Type d&apos;emballage</th>
                  <th className="text-right p-3">Qté en cours</th>
                  <th className="text-right p-3">Valeur en cours</th>
                  <th className="text-right p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {scopedBalances.length === 0 ? (
                  <tr><td colSpan={5} className="text-center p-8 text-muted-foreground">Aucune consignation en cours</td></tr>
                ) : scopedBalances.map((b) => {
                  const contact = contacts.find((c) => c.id === b.counterparty_id)
                  return (
                    <tr key={`${b.counterparty_id}-${b.packaging_type}`} className="border-b hover:bg-muted/30">
                      <td className="p-3">{contact?.company_name || "Inconnu"}</td>
                      <td className="p-3">{b.packaging_type}</td>
                      <td className="p-3 text-right">{b.quantity_outstanding}</td>
                      <td className="p-3 text-right">{formatTND(b.deposit_outstanding)}</td>
                      <td className="p-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => router.push(`/dashboard/contacts/${b.counterparty_id}`)}>Voir le contact</Button>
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
