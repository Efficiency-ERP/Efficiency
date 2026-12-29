"use client"

// An adjustment of stock (document kind stock, subtype correction): a draft is
// edited here; an issued or cancelled one is shown read-only.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { StatusBadge } from "@/components/document-cards"
import { formatQuantity } from "@/components/stock-levels-tab"
import { confirmAction } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useArticlesStore } from "@/contexts/articles-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { DOC_TYPES, documentNumber, money, parseNumber } from "@/lib/documents/kinds"
import { numText } from "@/lib/documents/draft"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import {
  cancelDocument, deleteDraft, getCatalogue, getDocument, getStockBalances, getStockedArticleIds,
  issueDocument, saveAdjustment, type FullDocument,
} from "@/lib/supabase/documents"
import type { OrganizationArticle, StockBalance } from "@/types/database"

const ROUTE = DOC_TYPES.correction.route

type AdjustmentLine = {
  key: string
  articleId: string
  direction: "in" | "out"
  quantity: string
  unitCost: string
  costTouched: boolean
}

let counter = 0
const newLine = (): AdjustmentLine => ({
  key: `a${Date.now().toString(36)}${(counter++).toString(36)}`,
  articleId: "", direction: "in", quantity: "1", unitCost: "", costTouched: false,
})

function linesFromFull(full: FullDocument): AdjustmentLine[] {
  return full.lines.map((l) => ({
    key: l.id, articleId: l.article_id ?? "", direction: l.direction === "out" ? "out" : "in",
    quantity: numText(l.quantity), unitCost: l.price ? numText(l.price.unit_price) : "", costTouched: true,
  }))
}

export function StockAdjustmentScreen({ id }: { id?: string }) {
  const router = useRouter()
  const [loaded, setLoaded] = useState<{ full: FullDocument | null; version: number } | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      if (!id) { setLoaded({ full: null, version: 0 }); return }
      const full = await getDocument(id)
      if (!full) { setNotFound(true); return }
      setLoaded((prev) => ({ full, version: (prev?.version ?? 0) + 1 }))
    } catch (err) {
      setLoadError(errorMessage(err, "Le chargement a échoué"))
    }
  }, [id])

  useEffect(() => { load() }, [load])

  if (notFound) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Ajustement introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/stock?tab=ajustements")}>Retour à la liste</Button>
    </div>
  )
  if (loadError) return <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{loadError}</div>
  if (!loaded) return <div className="text-muted-foreground">Chargement...</div>
  return <AdjustmentForm key={loaded.version} full={loaded.full} reload={load} />
}

function AdjustmentForm({ full, reload }: { full: FullDocument | null; reload: () => Promise<void> }) {
  const router = useRouter()
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const { units } = useArticlesStore()
  const doc = full?.doc ?? null
  const editable = !doc || doc.status === "draft"
  const writable = useMemo(
    () => organizations.filter((o) => roles[o.id] === "admin" || roles[o.id] === "member"),
    [organizations, roles],
  )

  const [orgId, setOrgId] = useState<string>(() => {
    if (doc) return doc.organization_id
    if (selectedOrgId !== "all" && writable.some((o) => o.id === selectedOrgId)) return selectedOrgId
    return writable.length === 1 ? writable[0].id : ""
  })
  const [date, setDate] = useState<string>(doc?.date ?? new Date().toISOString().slice(0, 10))
  const [lines, setLines] = useState<AdjustmentLine[]>(() => (full ? linesFromFull(full) : []))
  const [catalogue, setCatalogue] = useState<OrganizationArticle[]>([])
  const [stockedIds, setStockedIds] = useState<Set<string> | null>(null)
  const [balances, setBalances] = useState<StockBalance[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const org = organizations.find((o) => o.id === orgId)

  useEffect(() => {
    let cancelled = false
    getStockedArticleIds()
      .then((ids) => { if (!cancelled) setStockedIds(ids) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement du catalogue a échoué")) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    Promise.all([getCatalogue(orgId), getStockBalances(orgId)])
      .then(([c, b]) => { if (!cancelled) { setCatalogue(c); setBalances(b) } })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement du catalogue a échoué")) })
    return () => { cancelled = true }
  }, [orgId])

  const articles = useMemo(
    () => catalogue.filter((a) => a.id !== null && stockedIds?.has(a.id)),
    [catalogue, stockedIds],
  )
  const articleOf = (articleId: string) => catalogue.find((a) => a.id === articleId)
  const unitCode = (articleId: string) => {
    const unitId = articleOf(articleId)?.base_unit_id
    return units.find((u) => u.id === unitId)?.code ?? ""
  }
  const balanceOf = (articleId: string) => balances.find((b) => b.article_id === articleId)

  // The cost an incoming line starts from: the article's current average cost.
  const defaultCost = (articleId: string) => {
    const b = balanceOf(articleId)
    return b ? numText(b.average_cost) : ""
  }

  const patchLine = (key: string, patch: Partial<AdjustmentLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const onArticle = (key: string, articleId: string) =>
    patchLine(key, { articleId, unitCost: defaultCost(articleId), costTouched: false })

  const onDirection = (key: string, direction: "in" | "out") => {
    const line = lines.find((l) => l.key === key)
    patchLine(key, direction === "in" && line && !line.costTouched
      ? { direction, unitCost: line.articleId ? defaultCost(line.articleId) : "" }
      : { direction })
  }

  // Warning, never blocking: an outgoing line that brings an article below zero.
  const warnings = useMemo(() => {
    const result: Record<string, string> = {}
    if (!editable) return result
    const net = new Map<string, number>()
    for (const l of lines) {
      if (!l.articleId) continue
      const q = parseNumber(l.quantity) ?? 0
      net.set(l.articleId, (net.get(l.articleId) ?? 0) + (l.direction === "in" ? q : -q))
    }
    for (const l of lines) {
      if (!l.articleId || l.direction !== "out") continue
      const available = Number(balances.find((b) => b.article_id === l.articleId)?.quantity ?? 0)
      const after = available + (net.get(l.articleId) ?? 0)
      if (after < 0) result[l.key] = `Le stock deviendra négatif : ${formatQuantity(after)} ${unitCode(l.articleId)}`.trim()
    }
    return result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, balances, editable, catalogue, units])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err, "L'opération a échoué"))
    } finally {
      setBusy(false)
    }
  }

  const write = async (): Promise<string> => {
    if (!orgId) throw new Error("Choisissez une société")
    if (!date) throw new Error("Choisissez une date")
    for (const l of lines) {
      if (!l.articleId) throw new Error("Choisissez un article pour chaque ligne")
      const q = parseNumber(l.quantity)
      if (q === null || q <= 0) throw new Error("Chaque ligne doit avoir une quantité supérieure à zéro")
      if (l.direction === "in" && l.unitCost.trim() !== "") {
        const c = parseNumber(l.unitCost)
        if (c === null || c < 0) throw new Error("Le coût unitaire doit être un nombre positif")
      }
    }
    return saveAdjustment({
      id: doc?.id ?? null,
      organizationId: orgId,
      date,
      lines: lines.map((l) => ({
        articleId: l.articleId,
        unitId: articleOf(l.articleId)?.base_unit_id ?? null,
        direction: l.direction,
        quantity: parseNumber(l.quantity) ?? 0,
        unitCost: l.direction === "in" ? parseNumber(l.unitCost) : null,
      })),
    })
  }

  const afterWrite = async (savedId: string) => {
    if (!doc) router.replace(`${ROUTE}/${savedId}`)
    else await reload()
  }

  const onSave = () => run(async () => { await afterWrite(await write()) })

  const onIssue = () => run(async () => {
    if (!(await confirmAction("Émettre cet ajustement ? Il ne pourra plus être modifié et le stock sera mis à jour."))) return
    const savedId = await write()
    await issueDocument(savedId)
    await afterWrite(savedId)
  })

  const onDelete = () => run(async () => {
    if (!doc || !(await confirmAction("Supprimer ce brouillon ? Cette action est définitive."))) return
    await deleteDraft(doc.id)
    router.push("/dashboard/stock?tab=ajustements")
  })

  const onCancel = () => run(async () => {
    if (!doc || !(await confirmAction("Annuler cet ajustement ? Le stock reviendra à son état d'avant."))) return
    await cancelDocument(doc.id)
    await reload()
  })

  const columns = editable ? 6 : 4

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">
            {doc ? `${DOC_TYPES.correction.singular} ${documentNumber(doc)}` : DOC_TYPES.correction.newLabel}
          </h1>
          {doc && <StatusBadge doc={doc} />}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && <Button onClick={onSave} disabled={busy}>{busy ? "Enregistrement..." : "Enregistrer"}</Button>}
          {editable && <Button variant="outline" onClick={onIssue} disabled={busy}>Émettre</Button>}
          {editable && doc && <Button variant="outline" onClick={onDelete} disabled={busy}>Supprimer le brouillon</Button>}
          {doc?.status === "issued" && <Button variant="outline" onClick={onCancel} disabled={busy}>Annuler</Button>}
          <Button asChild variant="outline"><Link href="/dashboard/stock?tab=ajustements">Retour à la liste</Link></Button>
        </div>
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {doc?.status === "issued" && doc.number && (
        <div className="rounded-md bg-green-50 p-3 text-sm text-green-700">Ajustement émis : {doc.number}</div>
      )}

      <Card>
        <CardHeader><CardTitle>Informations</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Société</Label>
            {editable && !doc ? (
              <Select value={orgId || undefined} onValueChange={(v) => { setOrgId(v); setLines([]) }}>
                <SelectTrigger><SelectValue placeholder="Choisir une société" /></SelectTrigger>
                <SelectContent>
                  {writable.map((o) => <SelectItem key={o.id} value={o.id}>{organizationName(o)}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : (
              <div className="text-sm">{organizationName(org)}</div>
            )}
          </div>
          <div className="space-y-2">
            <Label>Date</Label>
            {editable ? <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /> : <div className="text-sm">{date}</div>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {!orgId && editable && <div className="text-sm text-muted-foreground">Choisissez une société pour ajouter des lignes.</div>}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Article</TableHead>
                <TableHead className="w-[140px]">Sens</TableHead>
                <TableHead className="w-[170px]">Quantité</TableHead>
                <TableHead className="w-[160px]">Coût unitaire</TableHead>
                {editable && <TableHead className="w-[60px]" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 && (
                <TableRow><TableCell colSpan={columns} className="text-center text-muted-foreground">Aucune ligne</TableCell></TableRow>
              )}
              {lines.map((l) => {
                const article = articleOf(l.articleId)
                const warning = warnings[l.key]
                return (
                  <Fragment key={l.key}>
                    <TableRow>
                      <TableCell className="min-w-[240px]">
                        {editable ? (
                          <Select value={l.articleId || undefined} onValueChange={(v) => onArticle(l.key, v)}>
                            <SelectTrigger><SelectValue placeholder="Choisir un article" /></SelectTrigger>
                            <SelectContent>
                              {articles.map((a) => <SelectItem key={a.id!} value={a.id!}>{a.code} — {a.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        ) : (
                          <span>{article ? `${article.code} — ${article.name}` : l.articleId}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {editable ? (
                          <Select value={l.direction} onValueChange={(v) => onDirection(l.key, v as "in" | "out")}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="in">Entrée</SelectItem>
                              <SelectItem value="out">Sortie</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <span>{l.direction === "in" ? "Entrée" : "Sortie"}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {editable
                            ? <Input inputMode="decimal" value={l.quantity} onChange={(e) => patchLine(l.key, { quantity: e.target.value })} />
                            : <span>{l.quantity}</span>}
                          <span className="text-sm text-muted-foreground">{l.articleId ? unitCode(l.articleId) : ""}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {l.direction === "out" ? (
                          <span className="text-sm text-muted-foreground">Au coût moyen</span>
                        ) : editable ? (
                          <Input inputMode="decimal" value={l.unitCost}
                            onChange={(e) => patchLine(l.key, { unitCost: e.target.value, costTouched: true })} />
                        ) : (
                          <span>{l.unitCost === "" ? "-" : money(parseNumber(l.unitCost))}</span>
                        )}
                      </TableCell>
                      {editable && (
                        <TableCell>
                          <Button variant="ghost" size="sm" aria-label="Supprimer la ligne"
                            onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}>✕</Button>
                        </TableCell>
                      )}
                    </TableRow>
                    {warning && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={columns} className="py-1">
                          <div className="flex items-center justify-between rounded-md bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
                            <span>{warning}</span>
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/dashboard/articles/${l.articleId}`}>Voir l&apos;article</Link>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
          {editable && (
            <Button variant="outline" size="sm" disabled={!orgId} onClick={() => setLines((prev) => [...prev, newLine()])}>
              Ajouter une ligne
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
