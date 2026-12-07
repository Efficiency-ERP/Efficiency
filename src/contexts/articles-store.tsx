"use client"

import React, { createContext, useContext, useMemo, useState, useEffect } from "react"
import type { ArticleFamily, Tax, Unit } from "@/types/database"
import {
  getArticles, getFamilies, getTaxes, getUnits, type ArticleWithTaxes,
} from "@/lib/supabase/articles"

type Article = ArticleWithTaxes

// The group's catalogue plus the reference lists the article screens need.
interface ArticlesStore {
  articles: Article[]
  units: Unit[]
  taxes: Tax[]
  families: ArticleFamily[]
  loading: boolean
  error: string | null
  addArticle: (a: Article) => void
  updateArticle: (id: string, patch: Partial<Article>) => void
  setActive: (id: string, active: boolean) => void
  addFamily: (f: ArticleFamily) => void
  addUnit: (u: Unit) => void
}

const ArticlesContext = createContext<ArticlesStore | undefined>(undefined)

export function ArticlesProvider({ children }: { children: React.ReactNode }) {
  const [articles, setArticles] = useState<Article[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [taxes, setTaxes] = useState<Tax[]>([])
  const [families, setFamilies] = useState<ArticleFamily[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function loadData() {
      try {
        const [a, u, t, f] = await Promise.all([getArticles(), getUnits(), getTaxes(), getFamilies()])
        setArticles(a)
        setUnits(u)
        setTaxes(t)
        setFamilies(f)
      } catch (err) {
        console.error("Failed to load articles:", err)
        setError("Failed to load articles")
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [])

  const store = useMemo<ArticlesStore>(() => ({
    articles,
    units,
    taxes,
    families,
    loading,
    error,
    addArticle: (a: Article) =>
      setArticles((prev) => [...prev, a].sort((x, y) => x.code.localeCompare(y.code))),
    updateArticle: (id: string, patch: Partial<Article>) =>
      setArticles((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x))),
    setActive: (id: string, active: boolean) =>
      setArticles((prev) => prev.map((x) => (x.id === id ? { ...x, active } : x))),
    addUnit: (u: Unit) =>
      setUnits((prev) => [...prev, u].sort((x, y) => x.code.localeCompare(y.code))),
    addFamily: (f: ArticleFamily) =>
      setFamilies((prev) => [...prev, f].sort((x, y) => x.name.localeCompare(y.name))),
  }), [articles, units, taxes, families, loading, error])

  return <ArticlesContext.Provider value={store}>{children}</ArticlesContext.Provider>
}

export function useArticlesStore() {
  const ctx = useContext(ArticlesContext)
  if (!ctx) throw new Error("useArticlesStore must be used within ArticlesProvider")
  return ctx
}
