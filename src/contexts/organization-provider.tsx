"use client"

import React, { useMemo, useState } from "react"
import { OrganizationContext, type OrganizationSelection } from "./organization-context"
import type { OrganizationWithContact } from "@/types/database"
import { organizationName } from "@/lib/labels"

export function OrganizationProvider({ children, organizations }: { children: React.ReactNode; organizations: OrganizationWithContact[] }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>("all")

  const selectedOrgName = useMemo(() => {
    if (selectedOrgId === "all") return null
    const org = organizations.find((o) => o.id === selectedOrgId)
    return org ? organizationName(org) : null
  }, [selectedOrgId, organizations])

  const value: OrganizationSelection = {
    selectedOrgId,
    setSelectedOrgId,
    selectedOrgName,
  }

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>
}
