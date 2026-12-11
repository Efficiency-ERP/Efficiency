"use client"

import React, { createContext, useContext, useMemo, useState, useEffect } from "react"
import type { OrganizationWithContact } from "@/types/database"
import { getContacts, getOrganizations, type ContactWithRoles } from "@/lib/supabase/contacts"

type Contact = ContactWithRoles

interface ContactsStore {
  contacts: Contact[]
  organizations: OrganizationWithContact[]
  loading: boolean
  error: string | null
  addContact: (c: Contact) => void
  updateContact: (id: string, patch: Partial<Contact>) => void
  setContactActive: (id: string, active: boolean) => void
  addOrganization: (o: OrganizationWithContact) => void
  updateOrganization: (id: string, patch: Partial<OrganizationWithContact>) => void
}

const ContactsContext = createContext<ContactsStore | undefined>(undefined)

export function ContactsProvider({ children }: { children: React.ReactNode }) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [organizations, setOrganizations] = useState<OrganizationWithContact[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function loadData() {
      try {
        const [orgsData, contactsData] = await Promise.all([
          getOrganizations(),
          getContacts(),
        ])
        setOrganizations(orgsData)
        setContacts(contactsData)
      } catch (err) {
        console.error("Failed to load contacts data:", err)
        setError("Failed to load contacts")
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [])

  const store = useMemo<ContactsStore>(() => ({
    contacts,
    organizations,
    loading,
    error,
    addContact: (c: Contact) =>
      setContacts((prev) => [...prev, c].sort((a, b) => a.display_name.localeCompare(b.display_name))),
    updateContact: (id: string, patch: Partial<Contact>) =>
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c))),
    setContactActive: (id: string, active: boolean) =>
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, active } : c))),
    addOrganization: (o: OrganizationWithContact) => setOrganizations((prev) => [o, ...prev]),
    updateOrganization: (id: string, patch: Partial<OrganizationWithContact>) =>
      setOrganizations((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o))),
  }), [contacts, organizations, loading, error])

  return <ContactsContext.Provider value={store}>{children}</ContactsContext.Provider>
}

export function useContactsStore() {
  const ctx = useContext(ContactsContext)
  if (!ctx) throw new Error("useContactsStore must be used within ContactsProvider")
  return ctx
}
