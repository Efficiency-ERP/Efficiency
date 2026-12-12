// @ts-nocheck -- legacy screen, not yet on the V1 tables (see src/lib/v1-scope.ts)
"use client"

import { useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useContactsStore } from "@/contexts/contacts-store"
import { useMyOrganization } from "@/hooks/use-my-organization"
import { useActionLog } from "@/hooks/use-action-log"
import { createConsignmentReturn, getConsignmentBalances } from "@/lib/supabase/invoices"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { OrganizationBadge, organizationItemClassName, sortMyOrganizationsFirst } from "@/components/organization-option"
import { formatTND } from "@/lib/utils"
import { SectionTabs } from "@/components/section-tabs"
import { SALES_TABS, PURCHASING_TABS } from "@/lib/section-tabs-config"
import type { ConsignmentBalance } from "@/types/legacy-database"

export default function CreateConsignmentReturnPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const side = searchParams.get("side") // "sale" | "purchase" | null
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts, organizations } = useContactsStore()
  const { isContactMyOrganization } = useMyOrganization()
  const logAction = useActionLog("consignments")

  const [organizationId, setOrganizationId] = useState(selectedOrgId !== "all" ? selectedOrgId : "")
  const [counterpartyId, setCounterpartyId] = useState("")
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [notes, setNotes] = useState("")
  const [lines, setLines] = useState<Array<{ packaging_type: string; quantity: number; deposit_value: number }>>([])
  const [balances, setBalances] = useState<ConsignmentBalance[]>([])
  const [loadingBalances, setLoadingBalances] = useState(false)
  const [loading, setLoading] = useState(false)

  const counterparty = contacts.find((c) => c.id === counterpartyId)
  // A supplier owes us the refund back (money in); a customer/other is owed
  // the refund by us (money out) — same inference the invoice flow uses.
  const direction: "in" | "out" = counterparty?.party_type === "supplier" ? "in" : "out"

  useEffect(() => {
    setLines([])
    if (!counterpartyId) { setBalances([]); return }
    setLoadingBalances(true)
    getConsignmentBalances(counterpartyId)
      .then(setBalances)
      .catch((err) => { console.error(err); setBalances([]) })
      .finally(() => setLoadingBalances(false))
  }, [counterpartyId])

  const addFreeformLine = () => setLines([...lines, { packaging_type: "", quantity: 1, deposit_value: 0 }])
  const addFromBalance = (b: ConsignmentBalance) => {
    const unitDeposit = b.quantity_outstanding !== 0 ? b.deposit_outstanding / b.quantity_outstanding : 0
    setLines([...lines, { packaging_type: b.packaging_type, quantity: b.quantity_outstanding, deposit_value: unitDeposit }])
  }
  const updateLine = (i: number, patch: Partial<typeof lines[0]>) => { const u = [...lines]; u[i] = { ...u[i], ...patch }; setLines(u) }
  const removeLine = (i: number) => setLines(lines.filter((_, idx) => idx !== i))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!organizationId) { alert("Sélectionner l'organisation émettrice"); return }
    if (!counterpartyId) { alert("Sélectionner un tiers"); return }
    if (lines.length === 0) { alert("Ajoutez au moins une ligne"); return }
    if (lines.some((l) => !l.packaging_type.trim())) { alert("Chaque ligne doit avoir un type d'emballage"); return }

    setLoading(true)
    try {
      await createConsignmentReturn(
        { organization_id: organizationId, counterparty_id: counterpartyId, date, direction, notes: notes || null },
        lines.map((l) => ({ packaging_type: l.packaging_type, units_per_article: 1, quantity: l.quantity, deposit_value: l.deposit_value }))
      )
      await logAction(`Recorded consignment return for ${counterparty?.company_name || "counterparty"}`, undefined, organizationId)
      router.push(`/dashboard/consignments${side ? `?side=${side}` : ""}`)
    } catch (err) {
      console.error(err)
      alert("Échec de l'enregistrement du retour")
    } finally {
      setLoading(false)
    }
  }

  const scopedContacts = side === "purchase"
    ? contacts.filter((c) => c.party_type === "supplier")
    : side === "sale"
      ? contacts.filter((c) => c.party_type !== "supplier")
      : contacts
  const sortedContacts = sortMyOrganizationsFirst(scopedContacts, isContactMyOrganization)
  const total = lines.reduce((s, l) => s + l.quantity * l.deposit_value, 0)

  return (
    <div className="max-w-4xl space-y-6">
      {side === "sale" && <SectionTabs tabs={SALES_TABS} />}
      {side === "purchase" && <SectionTabs tabs={PURCHASING_TABS} />}
      <h1 className="text-2xl font-bold">Enregistrer un retour de consignation</h1>
      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>En-tête</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Organisation émettrice *</Label>
                <Select value={organizationId} onValueChange={setOrganizationId}>
                  <SelectTrigger><SelectValue placeholder="Sélectionner l'organisation émettrice" /></SelectTrigger>
                  <SelectContent>
                    {organizations.map((o) => (
                      <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Tiers *</Label>
                <Select value={counterpartyId} onValueChange={setCounterpartyId}>
                  <SelectTrigger><SelectValue placeholder="Sélectionner un contact" /></SelectTrigger>
                  <SelectContent>
                    {sortedContacts.map((c) => (
                      <SelectItem key={c.id} value={c.id} className={organizationItemClassName(isContactMyOrganization(c))}>
                        {c.company_name}
                        {isContactMyOrganization(c) && <OrganizationBadge />}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
              {counterpartyId && (
                <div className="grid gap-2">
                  <Label>Trésorerie</Label>
                  <div className="text-sm py-2">{direction === "in" ? "Entrée — ils nous remboursent" : "Sortie — nous les remboursons"}</div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {counterpartyId && (
          <Card>
            <CardHeader><CardTitle>Encours pour ce tiers</CardTitle></CardHeader>
            <CardContent>
              {loadingBalances ? (
                <div className="text-muted-foreground text-sm">Chargement...</div>
              ) : balances.length === 0 ? (
                <div className="text-muted-foreground text-sm">Aucun encours enregistré pour ce tiers.</div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b"><th className="text-left p-2">Type</th><th className="text-right p-2">Qté en cours</th><th className="text-right p-2">Valeur en cours</th><th></th></tr>
                  </thead>
                  <tbody>
                    {balances.map((b) => (
                      <tr key={b.packaging_type} className="border-b">
                        <td className="p-2">{b.packaging_type}</td>
                        <td className="p-2 text-right">{b.quantity_outstanding}</td>
                        <td className="p-2 text-right">{formatTND(b.deposit_outstanding)}</td>
                        <td className="p-2 text-right"><Button type="button" size="sm" variant="outline" onClick={() => addFromBalance(b)}>Tout retourner</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Lignes</CardTitle>
            <Button type="button" variant="outline" onClick={addFreeformLine}>Ajouter une ligne</Button>
          </CardHeader>
          <CardContent>
            {lines.length === 0 ? <div className="text-center py-8 text-muted-foreground">Aucune ligne</div> : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b"><th className="text-left p-2">Type</th><th className="text-right p-2">Qté retournée</th><th className="text-right p-2">Consigne/unité</th><th className="text-right p-2">Total</th><th></th></tr>
                </thead>
                <tbody>
                  {lines.map((line, i) => (
                    <tr key={i} className="border-b">
                      <td className="p-1"><Input value={line.packaging_type} onChange={(e) => updateLine(i, { packaging_type: e.target.value })} className="h-8" /></td>
                      <td className="p-1"><Input type="number" value={line.quantity} onChange={(e) => updateLine(i, { quantity: Number(e.target.value) })} className="h-8 w-24 text-right" /></td>
                      <td className="p-1"><Input type="number" step="0.01" value={line.deposit_value} onChange={(e) => updateLine(i, { deposit_value: Number(e.target.value) })} className="h-8 w-24 text-right" /></td>
                      <td className="p-2 text-right">{formatTND(line.quantity * line.deposit_value)}</td>
                      <td className="p-1"><Button type="button" variant="ghost" size="sm" onClick={() => removeLine(i)}>X</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Totaux</CardTitle></CardHeader>
          <CardContent>
            <div className="flex justify-between font-bold"><span>Total remboursé :</span><span>{formatTND(total)}</span></div>
          </CardContent>
        </Card>

        <div className="grid gap-2">
          <Label>Notes</Label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (facultatif)..." />
        </div>

        <div className="flex gap-4">
          <Button type="submit" disabled={loading}>{loading ? "Enregistrement..." : "Enregistrer le retour"}</Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
        </div>
      </form>
    </div>
  )
}
