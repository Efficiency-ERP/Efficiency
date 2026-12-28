"use client"

// Each supplier's own code and wording for one article.
import { useEffect, useState } from "react"
import Link from "next/link"
import { Pencil, Trash2 } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { deleteSupplierRef, getArticleSupplierRefs, saveSupplierRef } from "@/lib/supabase/supplier-refs"
import type { ArticleWithTaxes } from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import type { SupplierArticleRef } from "@/types/database"

const empty = { id: null as string | null, supplier: "", code: "", label: "" }

export function ArticleSuppliersCard({ article }: { article: ArticleWithTaxes }) {
  const { contacts } = useContactsStore()
  const { organizations, roles } = useUser()
  const [refs, setRefs] = useState<SupplierArticleRef[]>([])
  const [form, setForm] = useState(empty)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getArticleSupplierRefs(article.id).then(setRefs).catch((err) => setError(errorMessage(err)))
  }, [article.id])

  const editable = organizations.some((o) => o.tenant_id === article.tenant_id && (roles[o.id] === "admin" || roles[o.id] === "member"))
  const taken = new Set(refs.filter((r) => r.id !== form.id).map((r) => r.supplier_id))
  const suppliers = contacts.filter((c) => c.tenant_id === article.tenant_id && !taken.has(c.id)
    && ((c.active && c.roles.includes("supplier")) || c.id === form.supplier))

  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn() } catch (err) { setError(errorMessage(err)) }
  }

  const save = () => run(async () => {
    if (!form.supplier) { setError("Choisissez un fournisseur"); return }
    const saved = await saveSupplierRef({
      id: form.id, tenant_id: article.tenant_id, supplier_id: form.supplier, article_id: article.id,
      supplier_code: form.code.trim() || null, raw_label: form.label.trim() || null,
    })
    setRefs((prev) => (form.id ? prev.map((r) => (r.id === saved.id ? saved : r)) : [...prev, saved]))
    setForm(empty)
  })

  const remove = (id: string) => run(async () => {
    await deleteSupplierRef(id)
    setRefs((prev) => prev.filter((r) => r.id !== id))
    if (form.id === id) setForm(empty)
  })

  return (
    <Card>
      <CardHeader><CardTitle>Fournisseurs</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        {refs.length === 0 && <p className="text-muted-foreground">Aucune référence fournisseur.</p>}
        {refs.map((r) => (
          <div key={r.id} className="flex items-center justify-between rounded-md border p-2">
            <span>
              <Link className="underline hover:no-underline" href={`/dashboard/contacts/${r.supplier_id}`}>
                {contacts.find((c) => c.id === r.supplier_id)?.display_name ?? "-"}
              </Link>
              {r.supplier_code && <span className="font-mono"> · {r.supplier_code}</span>}
              {r.raw_label && <span className="text-muted-foreground"> · {r.raw_label}</span>}
            </span>
            {editable && (
              <span className="flex">
                <Button variant="ghost" size="icon" aria-label="Modifier"
                  onClick={() => setForm({ id: r.id, supplier: r.supplier_id, code: r.supplier_code ?? "", label: r.raw_label ?? "" })}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Supprimer" onClick={() => remove(r.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </span>
            )}
          </div>
        ))}
        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={form.supplier} onValueChange={(v) => setForm((f) => ({ ...f, supplier: v }))}>
              <SelectTrigger className="w-[200px]"><SelectValue placeholder="Fournisseur" /></SelectTrigger>
              <SelectContent>
                {suppliers.map((c) => <SelectItem key={c.id} value={c.id}>{c.display_name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input className="w-[150px]" placeholder="Code fournisseur" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <Input className="w-[240px]" placeholder="Désignation fournisseur" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
            <Button type="button" size="sm" variant="outline" onClick={save}>{form.id ? "Enregistrer" : "Ajouter"}</Button>
            {form.id && <Button type="button" size="sm" variant="ghost" onClick={() => setForm(empty)}>Annuler</Button>}
          </div>
        )}
        {error && <div className="rounded-md bg-destructive/10 p-2 text-destructive">{error}</div>}
      </CardContent>
    </Card>
  )
}
