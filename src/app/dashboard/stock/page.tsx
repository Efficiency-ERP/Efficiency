"use client"

import { Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { SectionTabs } from "@/components/section-tabs"
import { StockAdjustmentsTab } from "@/components/stock-adjustments-tab"
import { StockLevelsTab } from "@/components/stock-levels-tab"
import { StockMovementsTab } from "@/components/stock-movements-tab"
import { ARTICLES_TABS } from "@/lib/section-tabs-config"
import { cn } from "@/lib/utils"

const TABS = [
  { value: "etat", label: "État du stock" },
  { value: "mouvements", label: "Mouvements" },
  { value: "ajustements", label: "Ajustements" },
] as const

function StockScreen() {
  const params = useSearchParams()
  const requested = params.get("tab")
  const tab = TABS.find((t) => t.value === requested)?.value ?? "etat"

  return (
    <div className="space-y-4">
      <SectionTabs tabs={ARTICLES_TABS} />
      <h1 className="text-2xl font-bold">Stock</h1>
      <div className="flex gap-1 border-b">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === "etat" ? "/dashboard/stock" : `/dashboard/stock?tab=${t.value}`}
            className={cn(
              "px-3 py-2 text-sm border-b-2 -mb-px transition-colors",
              tab === t.value
                ? "border-primary text-foreground font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {tab === "etat" && <StockLevelsTab />}
      {tab === "mouvements" && <StockMovementsTab initialArticleId={params.get("article")} />}
      {tab === "ajustements" && <StockAdjustmentsTab />}
    </div>
  )
}

export default function StockPage() {
  return (
    <Suspense fallback={<div className="text-muted-foreground">Chargement...</div>}>
      <StockScreen />
    </Suspense>
  )
}
