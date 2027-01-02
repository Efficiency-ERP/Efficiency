// V1 types. The generated file (supabase.ts) is the source; this file only
// gives the rows short names and types the JSON columns the screens use.
import type { Database, Json } from "./supabase"

export type { Database, Json }

type Tables = Database["public"]["Tables"]
type Row<T extends keyof Tables> = Tables[T]["Row"]
export type Insert<T extends keyof Tables> = Tables[T]["Insert"]
export type Update<T extends keyof Tables> = Tables[T]["Update"]

export type User = Row<"users">
export type Tenant = Row<"tenants">
export type Organization = Row<"organizations">
export type Membership = Row<"memberships">
export type Log = Row<"logs">
export type Currency = Row<"currencies">

export type Contact = Row<"contacts">
// A company with its own contact (its identity: name, ids, address, phone, email).
export type OrganizationWithContact = Organization & { contact: Contact }
export type ContactRole = Row<"contact_roles">
export type ContactTerms = Row<"contact_terms">

export type Unit = Row<"units">
export type Tax = Row<"taxes">
export type ArticleFamily = Row<"article_families">
export type ArticleCategory = Row<"article_categories">
export type Article = Row<"articles">
export type ArticleTax = Row<"article_taxes">
export type ArticlePackaging = Row<"article_packagings">
export type ArticleBarcode = Row<"article_barcodes">
export type SupplierArticleRef = Row<"supplier_article_refs">
export type PriceList = Row<"price_lists">
export type PriceListItem = Row<"price_list_items">
export type Document = Row<"documents">
export type DocumentLine = Row<"document_lines">
export type DocumentLinePrice = Row<"document_line_prices">
export type PriceComponent = Row<"price_components">
export type DocumentFinancials = Row<"document_financials">
export type DocumentDelivery = Row<"document_deliveries">
export type Attachment = Row<"attachments">
export type AiReading = Row<"ai_readings">
export type AmountChoice = Row<"amount_choices">
export type StockBalance = Row<"stock_balances">
export type ReturnableBalance = Database["public"]["Views"]["returnable_balances"]["Row"]
export type OrganizationArticle = Database["public"]["Views"]["organization_articles"]["Row"]

export type Role = "admin" | "member" | "none"
export type Language = "fr" | "en" | "ar"

export type ContactType = "company" | "individual" | "public_body"
export type ContactRoleName =
  | "customer" | "supplier" | "employee" | "lender"
  | "landlord" | "tax_authority" | "carrier" | "partner"
export type PaymentMethod = "cash" | "cheque" | "transfer" | "bill" | "card"
export type TermsStatus = "active" | "watch" | "blocked" | "litigation"
export type VatExemption = "none" | "exempt" | "suspended"

export type TaxFlow = "sales" | "purchases"

// JSON columns
export type ContactPerson = { name: string; role?: string; phone?: string; email?: string }
export type BankAccount = { bank: string; iban: string }

export interface OrganizationSettings {
  delivery_print?: "separate" | "combined"
  deposits_enabled?: boolean
  tax_variants?: boolean
  withholding?: { enabled: boolean; threshold: number; categories: { code: string; label: string; rate: number }[] }
  sales_terms?: string
}
