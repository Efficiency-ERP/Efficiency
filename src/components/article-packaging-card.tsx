"use client"

// Packagings (pack of 6, crate of 24...) and barcodes of one article.
import { useEffect, useState } from "react"
import { Trash2 } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useArticlesStore } from "@/contexts/articles-store"
import {
  addBarcode, deleteBarcode, deletePackaging, getBarcodes, getPackagings, savePackaging,
  type ArticleWithTaxes,
} from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import type { ArticleBarcode, ArticlePackaging } from "@/types/database"

const NONE = "__none__"

export function ArticlePackagingCard({ article, editable }: { article: ArticleWithTaxes; editable: boolean }) {
  const { articles } = useArticlesStore()
  const [packagings, setPackagings] = useState<ArticlePackaging[]>([])
  const [barcodes, setBarcodes] = useState<ArticleBarcode[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pkg, setPkg] = useState({ name: "", units: "", returnable: NONE })
  const [code, setCode] = useState({ barcode: "", packaging: NONE })

  useEffect(() => {
    Promise.all([getPackagings(article.id), getBarcodes(article.id)])
      .then(([p, b]) => { setPackagings(p); setBarcodes(b) })
      .catch((err) => setError(errorMessage(err)))
  }, [article.id])

  const returnables = articles.filter((a) => a.nature === "returnable" && a.id !== article.id)
  const articleName = (id: string | null) => articles.find((a) => a.id === id)?.name

  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn() } catch (err) { setError(errorMessage(err)) }
  }

  const addPkg = () => run(async () => {
    const units = Number(pkg.units.replace(",", "."))
    if (!pkg.name.trim() || !(units > 0)) { setError("Nom et nombre d'unités requis"); return }
    const p = await savePackaging({
      article_id: article.id, name: pkg.name.trim(), units_per_package: units,
      returnable_article_id: pkg.returnable === NONE ? null : pkg.returnable,
    })
    setPackagings((prev) => [...prev, p])
    setPkg({ name: "", units: "", returnable: NONE })
  })

  const addCode = () => run(async () => {
    if (!code.barcode.trim()) return
    const b = await addBarcode({
      tenant_id: article.tenant_id, article_id: article.id, barcode: code.barcode.trim(),
      packaging_id: code.packaging === NONE ? null : code.packaging,
    })
    setBarcodes((prev) => [...prev, b])
    setCode({ barcode: "", packaging: NONE })
  })

  return (
    <Card>
      <CardHeader><CardTitle>Conditionnements et codes-barres</CardTitle></CardHeader>
      <CardContent className="space-y-6 text-sm">
        <div className="space-y-2">
          <div className="font-medium">Conditionnements</div>
          {packagings.length === 0 && <p className="text-muted-foreground">Vendu à l&apos;unité uniquement.</p>}
          {packagings.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-md border p-2">
              <span>
                {p.name} — {p.units_per_package} unités
                {p.returnable_article_id && <span className="text-muted-foreground"> · consigne : {articleName(p.returnable_article_id)}</span>}
              </span>
              {editable && (
                <Button variant="ghost" size="icon" aria-label="Supprimer"
                  onClick={() => run(async () => { await deletePackaging(p.id); setPackagings((prev) => prev.filter((x) => x.id !== p.id)) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          {editable && (
            <div className="flex flex-wrap items-center gap-2">
              <Input className="w-[180px]" placeholder="ex. Pack de 6" value={pkg.name} onChange={(e) => setPkg({ ...pkg, name: e.target.value })} />
              <Input className="w-[110px]" inputMode="decimal" placeholder="Unités" value={pkg.units} onChange={(e) => setPkg({ ...pkg, units: e.target.value })} />
              <Select value={pkg.returnable} onValueChange={(v) => setPkg({ ...pkg, returnable: v })}>
                <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sans consigne</SelectItem>
                  {returnables.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button type="button" size="sm" variant="outline" onClick={addPkg}>Ajouter</Button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="font-medium">Codes-barres</div>
          {barcodes.length === 0 && <p className="text-muted-foreground">Aucun code-barres.</p>}
          {barcodes.map((b) => (
            <div key={b.id} className="flex items-center justify-between rounded-md border p-2">
              <span className="font-mono">{b.barcode}
                <span className="font-sans text-muted-foreground"> · {packagings.find((p) => p.id === b.packaging_id)?.name ?? "unité"}</span>
              </span>
              {editable && (
                <Button variant="ghost" size="icon" aria-label="Supprimer"
                  onClick={() => run(async () => { await deleteBarcode(b.id); setBarcodes((prev) => prev.filter((x) => x.id !== b.id)) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          {editable && (
            <div className="flex flex-wrap items-center gap-2">
              <Input className="w-[200px]" placeholder="Code-barres" value={code.barcode} onChange={(e) => setCode({ ...code, barcode: e.target.value })} />
              <Select value={code.packaging} onValueChange={(v) => setCode({ ...code, packaging: v })}>
                <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Unité</SelectItem>
                  {packagings.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button type="button" size="sm" variant="outline" onClick={addCode}>Ajouter</Button>
            </div>
          )}
        </div>
        {error && <div className="rounded-md bg-destructive/10 p-2 text-destructive">{error}</div>}
      </CardContent>
    </Card>
  )
}
