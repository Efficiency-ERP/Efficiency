// @ts-nocheck -- legacy screen, not yet on the V1 tables (see src/lib/v1-scope.ts)
"use client"

import { useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useContactsStore } from "@/contexts/contacts-store"
import { useArticlesStore } from "@/contexts/articles-store"
import { useMyOrganization } from "@/hooks/use-my-organization"
import { useActionLog } from "@/hooks/use-action-log"
import { createOrder, getNextDocumentNumber } from "@/lib/supabase/invoices"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { OrganizationBadge, organizationItemClassName, sortMyOrganizationsFirst } from "@/components/organization-option"

export default function CreateOrderPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const orderType = (searchParams.get("type") || "supplier") as "supplier" | "customer"
  const { selectedOrgId } = useOrganizationSelection()
  const { contacts, organizations } = useContactsStore()
  const { articles } = useArticlesStore()
  const { isContactMyOrganization, isArticleMyOrganization } = useMyOrganization()
  const logAction = useActionLog("orders")
  const [organizationId, setOrganizationId] = useState(selectedOrgId !== "all" ? selectedOrgId : "")
  const [counterpartyId, setCounterpartyId] = useState("")
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [lines, setLines] = useState<Array<{ code: string; designation: string; unit: string | null; quantity: number; unit_price_excl_tax: number | null }>>([])
  const [loading, setLoading] = useState(false)

  const addFromArticle = (articleId: string) => {
    const article = articles.find((a) => a.id === articleId)
    if (!article) return
    setLines([...lines, { code: article.code, designation: article.designation, unit: article.unit, quantity: 1, unit_price_excl_tax: article.unit_price_puht }])
  }
  const addFreeformLine = () => setLines([...lines, { code: "", designation: "", unit: null, quantity: 1, unit_price_excl_tax: null }])
  const updateLine = (i: number, patch: Partial<typeof lines[0]>) => { const u = [...lines]; u[i] = { ...u[i], ...patch }; setLines(u) }
  const removeLine = (i: number) => setLines(lines.filter((_, idx) => idx !== i))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!organizationId) { alert("Sélectionner une organisation"); return }
    if (!counterpartyId) { alert("Sélectionner un tiers"); return }
    if (lines.length === 0) { alert("Ajoutez au moins une ligne"); return }
    setLoading(true)
    try {
      const order = await createOrder({ number: await getNextDocumentNumber(organizationId, "O"), date, organization_id: organizationId, counterparty_id: counterpartyId, type: orderType, status: "draft" }, lines)
      await logAction(`Created ${orderType} order ${order.number}`, order.id, organizationId)
      router.push("/dashboard/orders")
    } catch { alert("Échec de la création de la commande") } finally { setLoading(false) }
  }

  const filteredContacts = sortMyOrganizationsFirst(
    contacts.filter((c) => c.internal_organization_id !== organizationId && (orderType === "supplier" ? c.party_type !== "customer" : c.party_type !== "supplier")),
    isContactMyOrganization
  )
  const sortedArticles = sortMyOrganizationsFirst(articles, isArticleMyOrganization)

  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-2xl font-bold">Create Order (BC) — {orderType}</h1>
      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>En-tête</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Organisation *</Label>
                <Select value={organizationId} onValueChange={setOrganizationId}>
                  <SelectTrigger><SelectValue placeholder="Sélectionner une organisation" /></SelectTrigger>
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
                    {filteredContacts.map((c) => (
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
              <div className="grid gap-2"><Label>Numéro</Label><Input value="Auto-generated on save" readOnly /></div>
              <div className="grid gap-2"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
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
              <Button type="button" variant="outline" onClick={addFreeformLine}>Libre</Button>
            </div>
          </CardHeader>
          <CardContent>
            {lines.length === 0 ? <div className="text-center py-8 text-muted-foreground">Aucune ligne</div> : (
              <table className="w-full text-sm"><thead><tr className="border-b"><th className="text-left p-2">Code</th><th className="text-left p-2">Désignation</th><th className="text-right p-2">Qté</th><th className="text-left p-2">Unité</th><th className="text-right p-2">Prix</th><th></th></tr></thead>
                <tbody>{lines.map((line, i) => (<tr key={i} className="border-b"><td className="p-1"><Input value={line.code} onChange={(e) => updateLine(i, { code: e.target.value })} className="h-8" /></td><td className="p-1"><Input value={line.designation} onChange={(e) => updateLine(i, { designation: e.target.value })} className="h-8" /></td><td className="p-1"><Input type="number" value={line.quantity} onChange={(e) => updateLine(i, { quantity: Number(e.target.value) })} className="h-8 w-20 text-right" /></td><td className="p-1"><Input value={line.unit || ""} onChange={(e) => updateLine(i, { unit: e.target.value || null })} className="h-8 w-20" /></td><td className="p-1"><Input type="number" step="0.01" value={line.unit_price_excl_tax || 0} onChange={(e) => updateLine(i, { unit_price_excl_tax: Number(e.target.value) })} className="h-8 w-24 text-right" /></td><td className="p-1"><Button type="button" variant="ghost" size="sm" onClick={() => removeLine(i)}>X</Button></td></tr>))}</tbody></table>
            )}
          </CardContent>
        </Card>
        <div className="flex gap-4"><Button type="submit" disabled={loading}>{loading ? "Enregistrement..." : "Enregistrer la commande"}</Button><Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button></div>
      </form>
    </div>
  )
}
