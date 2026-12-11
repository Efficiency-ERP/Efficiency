"use client"

import React, { useEffect, useMemo, useState, useCallback, useRef } from "react"
import { useRouter } from "next/navigation"
import { organizationName } from "@/lib/labels"
import { createClient, resetClient } from "@/lib/supabase/client"
import { UserContext, type AppUser, type OrganizationRoles, type TenantMembership, type UserContextType } from "./user-context"
import type { Language, OrganizationWithContact, Role } from "@/types/database"

const EMPTY_USER: AppUser = { id: "", name: "", email: "", role: "", language: "fr", avatarUrl: undefined }

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser>(EMPTY_USER)
  const [organizations, setOrganizations] = useState<OrganizationWithContact[]>([])
  const [tenants, setTenants] = useState<TenantMembership[]>([])
  const [roles, setRoles] = useState<OrganizationRoles>({})
  const [loading, setLoading] = useState(true)
  const router = useRouter()
  const loadIdRef = useRef(0)

  const loadUser = useCallback(async () => {
    const myId = ++loadIdRef.current
    try {
      const supabase = createClient()
      // getClaims verifies the JWT locally against a cached JWKS (the browser
      // client is a singleton, so the JWKS is fetched once per session). With
      // asymmetric JWT keys this avoids an Auth-server round-trip on every load.
      const { data: claimsData, error } = await supabase.auth.getClaims()
      const authUser = claimsData?.claims

      if (myId !== loadIdRef.current) return

      if (error || !authUser) {
        setUser(EMPTY_USER)
        setOrganizations([])
        setTenants([])
        setLoading(false)
        return
      }

      const authUserId = authUser.sub as string
      const authUserEmail = (authUser.email as string) || ""

      setUser({
        id: authUserId,
        name: authUserEmail,
        email: authUserEmail,
        role: "",
        language: "fr",
        avatarUrl: undefined,
      })

      // Row-level security already limits every query to what this user may see.
      const [profileResult, membershipResult, orgResult, tenantResult] = await Promise.all([
        supabase.from("users").select("id, full_name, language").eq("id", authUserId).maybeSingle(),
        supabase.from("memberships").select("tenant_id, organization_id, role").eq("user_id", authUserId),
        supabase.from("organizations").select("*, contact:contacts!organizations_contact_id_fkey(*)").eq("active", true),
        supabase.from("tenants").select("id, name"),
      ])

      if (myId !== loadIdRef.current) return

      const memberships = membershipResult.data ?? []
      const tenantRole = memberships.find((m) => m.organization_id === null)?.role ?? ""
      const p = profileResult.data
      setUser({
        id: authUserId,
        name: p?.full_name || authUserEmail,
        email: authUserEmail,
        role: tenantRole,
        language: (p?.language as Language) || "fr",
        avatarUrl: undefined,
      })

      const orgs = ((orgResult.data ?? []) as OrganizationWithContact[])
        .sort((a, b) => organizationName(a).localeCompare(organizationName(b)))
      setOrganizations(orgs)

      const names = new Map((tenantResult.data ?? []).map((t) => [t.id, t.name]))
      setTenants(memberships
        .filter((m) => m.organization_id === null && m.role !== "none")
        .map((m) => ({
          id: m.tenant_id,
          name: names.get(m.tenant_id) || "",
          role: m.role === "admin" ? "admin" : "member",
        })))

      // Same rule as private.org_role(): a company membership wins over the group one.
      const nextRoles: OrganizationRoles = {}
      for (const o of orgs) {
        const own = memberships.find((m) => m.organization_id === o.id)
        const group = memberships.find((m) => m.organization_id === null && m.tenant_id === o.tenant_id)
        nextRoles[o.id] = ((own ?? group)?.role as Role) ?? "none"
      }
      setRoles(nextRoles)
    } catch (err) {
      console.error("Failed to load user:", err)
      if (myId !== loadIdRef.current) return
      setUser(EMPTY_USER)
      setOrganizations([])
      setTenants([])
      setRoles({})
    } finally {
      if (myId === loadIdRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    const supabase = createClient()

    loadUser()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event: string) => {
        if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
          // Defer the Supabase calls out of this callback. Calling auth/db
          // methods synchronously here deadlocks the supabase-js auth lock,
          // which leaves `loading` stuck on `true` forever after login.
          setTimeout(() => { loadUser() }, 0)
        } else if (event === "SIGNED_OUT") {
          loadIdRef.current++
          resetClient()
          setUser(EMPTY_USER)
          setOrganizations([])
          setLoading(false)
        }
      }
    )

    return () => subscription.unsubscribe()
  }, [loadUser])

  useEffect(() => {
    if (loading) return
    if (!user.id && typeof window !== "undefined" && window.location.pathname !== "/login") {
      router.replace("/login")
    }
  }, [loading, user, router])

  const value = useMemo<UserContextType>(() => ({
    user,
    organizations,
    tenants,
    roles,
    loading,
    addOrganization: (organization: OrganizationWithContact, tenant?: TenantMembership) => {
      setOrganizations((prev) => (prev.some((o) => o.id === organization.id) ? prev : [...prev, organization]))
      if (tenant) setTenants((prev) => (prev.some((t) => t.id === tenant.id) ? prev : [...prev, tenant]))
    },
    updateOrganization: (organization: OrganizationWithContact) => {
      setOrganizations((prev) => prev.map((o) => (o.id === organization.id ? organization : o)))
    },
    updateUser: async (patch: Partial<AppUser>) => {
      setUser((prev) => ({ ...prev, ...patch }))
      if (patch.name !== undefined || patch.language !== undefined) {
        const supabase = createClient()
        const { error } = await supabase.from("users").update({
          ...(patch.name !== undefined ? { full_name: patch.name } : {}),
          ...(patch.language !== undefined ? { language: patch.language } : {}),
        }).eq("id", user.id)
        if (error) throw error
      }
    },
  }), [user, organizations, tenants, roles, loading])

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>
}
