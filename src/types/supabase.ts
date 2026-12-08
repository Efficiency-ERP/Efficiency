export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      article_barcodes: {
        Row: {
          article_id: string
          barcode: string
          created_at: string
          created_by: string | null
          id: string
          packaging_id: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          barcode: string
          created_at?: string
          created_by?: string | null
          id?: string
          packaging_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          article_id?: string
          barcode?: string
          created_at?: string
          created_by?: string | null
          id?: string
          packaging_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "article_barcodes_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_barcodes_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_barcodes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_barcodes_packaging_id_fkey"
            columns: ["packaging_id"]
            isOneToOne: false
            referencedRelation: "article_packagings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_barcodes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      article_categories: {
        Row: {
          active: boolean
          code: string
          conventions: string[]
          created_at: string
          created_by: string | null
          id: string
          labels: NonNullable<Json>
          purchases_account_number: string | null
          sales_account_number: string | null
          stock_account_number: string | null
          tenant_id: string | null
          updated_at: string
          variation_account_number: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          conventions?: string[]
          created_at?: string
          created_by?: string | null
          id?: string
          labels?: NonNullable<Json>
          purchases_account_number?: string | null
          sales_account_number?: string | null
          stock_account_number?: string | null
          tenant_id?: string | null
          updated_at?: string
          variation_account_number?: string | null
        }
        Update: {
          active?: boolean
          code?: string
          conventions?: string[]
          created_at?: string
          created_by?: string | null
          id?: string
          labels?: NonNullable<Json>
          purchases_account_number?: string | null
          sales_account_number?: string | null
          stock_account_number?: string | null
          tenant_id?: string | null
          updated_at?: string
          variation_account_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "article_categories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_categories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      article_families: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          id: string
          labels: NonNullable<Json>
          name: string
          parent_id: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          labels?: NonNullable<Json>
          name: string
          parent_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          labels?: NonNullable<Json>
          name?: string
          parent_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "article_families_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_families_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "article_families"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_families_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      article_packagings: {
        Row: {
          article_id: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          returnable_article_id: string | null
          units_per_package: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          returnable_article_id?: string | null
          units_per_package: number
          updated_at?: string
        }
        Update: {
          article_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          returnable_article_id?: string | null
          units_per_package?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "article_packagings_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_packagings_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_packagings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_packagings_returnable_article_id_fkey"
            columns: ["returnable_article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_packagings_returnable_article_id_fkey"
            columns: ["returnable_article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
        ]
      }
      article_taxes: {
        Row: {
          article_id: string
          created_at: string
          created_by: string | null
          flow: string
          id: string
          tax_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          created_at?: string
          created_by?: string | null
          flow: string
          id?: string
          tax_id: string
          updated_at?: string
        }
        Update: {
          article_id?: string
          created_at?: string
          created_by?: string | null
          flow?: string
          id?: string
          tax_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "article_taxes_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_taxes_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_taxes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_taxes_tax_id_fkey"
            columns: ["tax_id"]
            isOneToOne: false
            referencedRelation: "taxes"
            referencedColumns: ["id"]
          },
        ]
      }
      articles: {
        Row: {
          active: boolean
          base_unit_id: string
          category_id: string
          code: string
          created_at: string
          created_by: string | null
          deposit_amount: number | null
          family_id: string | null
          id: string
          labels: NonNullable<Json>
          name: string
          organization_id: string | null
          ownership: string | null
          purchases_account_number: string | null
          sales_account_number: string | null
          stock_account_number: string | null
          tenant_id: string
          updated_at: string
          variation_account_number: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          base_unit_id: string
          category_id: string
          code: string
          created_at?: string
          created_by?: string | null
          deposit_amount?: number | null
          family_id?: string | null
          id?: string
          labels?: NonNullable<Json>
          name: string
          organization_id?: string | null
          ownership?: string | null
          purchases_account_number?: string | null
          sales_account_number?: string | null
          stock_account_number?: string | null
          tenant_id: string
          updated_at?: string
          variation_account_number?: string | null
        }
        Update: {
          active?: boolean
          base_unit_id?: string
          category_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          deposit_amount?: number | null
          family_id?: string | null
          id?: string
          labels?: NonNullable<Json>
          name?: string
          organization_id?: string | null
          ownership?: string | null
          purchases_account_number?: string | null
          sales_account_number?: string | null
          stock_account_number?: string | null
          tenant_id?: string
          updated_at?: string
          variation_account_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "articles_base_unit_id_fkey"
            columns: ["base_unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "article_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "article_families"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "articles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_roles: {
        Row: {
          contact_id: string
          created_at: string
          created_by: string | null
          id: string
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          role: string
          updated_at?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_roles_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_roles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_terms: {
        Row: {
          contact_id: string
          created_at: string
          created_by: string | null
          credit_limit: number | null
          default_expense_account_id: string | null
          default_withholding_category: string | null
          delivery_print_override: string | null
          discount_percent: number | null
          exemption_certificate_ref: string | null
          id: string
          organization_id: string
          payment_method: string | null
          payment_terms_days: number | null
          price_list_id: string | null
          status: string
          updated_at: string
          vat_exemption: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          created_by?: string | null
          credit_limit?: number | null
          default_expense_account_id?: string | null
          default_withholding_category?: string | null
          delivery_print_override?: string | null
          discount_percent?: number | null
          exemption_certificate_ref?: string | null
          id?: string
          organization_id: string
          payment_method?: string | null
          payment_terms_days?: number | null
          price_list_id?: string | null
          status?: string
          updated_at?: string
          vat_exemption?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          created_by?: string | null
          credit_limit?: number | null
          default_expense_account_id?: string | null
          default_withholding_category?: string | null
          delivery_print_override?: string | null
          discount_percent?: number | null
          exemption_certificate_ref?: string | null
          id?: string
          organization_id?: string
          payment_method?: string | null
          payment_terms_days?: number | null
          price_list_id?: string | null
          status?: string
          updated_at?: string
          vat_exemption?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_terms_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_terms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_terms_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "contact_terms_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_terms_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          active: boolean
          bank_details: NonNullable<Json>
          billing_address: string | null
          contact_persons: NonNullable<Json>
          created_at: string
          created_by: string | null
          delivery_addresses: NonNullable<Json>
          display_name: string
          email: string | null
          id: string
          internal_organization_id: string | null
          legal_name: string
          phone: string | null
          registry_id: string | null
          tax_id: string | null
          tenant_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          bank_details?: NonNullable<Json>
          billing_address?: string | null
          contact_persons?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          delivery_addresses?: NonNullable<Json>
          display_name: string
          email?: string | null
          id?: string
          internal_organization_id?: string | null
          legal_name: string
          phone?: string | null
          registry_id?: string | null
          tax_id?: string | null
          tenant_id: string
          type?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          bank_details?: NonNullable<Json>
          billing_address?: string | null
          contact_persons?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          delivery_addresses?: NonNullable<Json>
          display_name?: string
          email?: string | null
          id?: string
          internal_organization_id?: string | null
          legal_name?: string
          phone?: string | null
          registry_id?: string | null
          tax_id?: string | null
          tenant_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_internal_organization_id_fkey"
            columns: ["internal_organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "contacts_internal_organization_id_fkey"
            columns: ["internal_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      currencies: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          decimals: number
          id: string
          labels: NonNullable<Json>
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          decimals: number
          id?: string
          labels?: NonNullable<Json>
          symbol: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          decimals?: number
          id?: string
          labels?: NonNullable<Json>
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      logs: {
        Row: {
          action: string
          after: Json | null
          at: string
          before: Json | null
          created_at: string
          created_by: string | null
          entity: string
          entity_id: string
          id: string
          note_id: string | null
          organization_id: string | null
          tenant_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          after?: Json | null
          at?: string
          before?: Json | null
          created_at?: string
          created_by?: string | null
          entity: string
          entity_id: string
          id?: string
          note_id?: string | null
          organization_id?: string | null
          tenant_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          after?: Json | null
          at?: string
          before?: Json | null
          created_at?: string
          created_by?: string | null
          entity?: string
          entity_id?: string
          id?: string
          note_id?: string | null
          organization_id?: string | null
          tenant_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "logs_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organization_id: string | null
          role: string
          tenant_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string | null
          role: string
          tenant_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string | null
          role?: string
          tenant_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          organization_id: string | null
          target_id: string
          target_type: string
          tenant_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string | null
          target_id: string
          target_type: string
          tenant_id?: string | null
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string | null
          target_id?: string
          target_type?: string
          tenant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          active: boolean
          address: string | null
          base_currency: string
          convention: string
          created_at: string
          created_by: string | null
          email: string | null
          exchange_rate_rule: string
          fiscal_year_start: number
          id: string
          legal_form: string | null
          legal_name: string
          logo_attachment_id: string | null
          phone: string | null
          registry_id: string | null
          settings: NonNullable<Json>
          stamp_duty: boolean
          start_date: string
          tax_id: string | null
          tenant_id: string
          trade_name: string | null
          updated_at: string
          vat_status: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string | null
          base_currency?: string
          convention?: string
          created_at?: string
          created_by?: string | null
          email?: string | null
          exchange_rate_rule?: string
          fiscal_year_start?: number
          id?: string
          legal_form?: string | null
          legal_name: string
          logo_attachment_id?: string | null
          phone?: string | null
          registry_id?: string | null
          settings?: NonNullable<Json>
          stamp_duty?: boolean
          start_date?: string
          tax_id?: string | null
          tenant_id: string
          trade_name?: string | null
          updated_at?: string
          vat_status?: string
        }
        Update: {
          active?: boolean
          address?: string | null
          base_currency?: string
          convention?: string
          created_at?: string
          created_by?: string | null
          email?: string | null
          exchange_rate_rule?: string
          fiscal_year_start?: number
          id?: string
          legal_form?: string | null
          legal_name?: string
          logo_attachment_id?: string | null
          phone?: string | null
          registry_id?: string | null
          settings?: NonNullable<Json>
          stamp_duty?: boolean
          start_date?: string
          tax_id?: string | null
          tenant_id?: string
          trade_name?: string | null
          updated_at?: string
          vat_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_base_currency_fkey"
            columns: ["base_currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organizations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          action: string
          code: string
          created_at: string
          created_by: string | null
          feature: string
          id: string
          labels: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action: string
          code: string
          created_at?: string
          created_by?: string | null
          feature: string
          id?: string
          labels?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          action?: string
          code?: string
          created_at?: string
          created_by?: string | null
          feature?: string
          id?: string
          labels?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      price_list_items: {
        Row: {
          article_id: string
          created_at: string
          created_by: string | null
          id: string
          min_quantity: number
          price: number
          price_list_id: string
          updated_at: string
          valid_from: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          min_quantity?: number
          price: number
          price_list_id: string
          updated_at?: string
          valid_from?: string
        }
        Update: {
          article_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          min_quantity?: number
          price?: number
          price_list_id?: string
          updated_at?: string
          valid_from?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_items_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      price_lists: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          id: string
          is_default: boolean
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          is_default?: boolean
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          is_default?: boolean
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_lists_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "price_lists_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "price_lists_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          permission_code: string
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          permission_code: string
          role: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          permission_code?: string
          role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_code_fkey"
            columns: ["permission_code"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
        ]
      }
      taxes: {
        Row: {
          applies_to: string
          code: string
          compounding: boolean
          conventions: string[]
          created_at: string
          created_by: string | null
          due_on: string | null
          fixed_amount: number | null
          id: string
          kind: string
          labels: NonNullable<Json>
          method: string
          pending_account_number: string | null
          purchases_account_number: string | null
          rate: number | null
          sales_account_number: string | null
          sequence: number
          tenant_id: string | null
          updated_at: string
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          applies_to: string
          code: string
          compounding?: boolean
          conventions?: string[]
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          fixed_amount?: number | null
          id?: string
          kind: string
          labels?: NonNullable<Json>
          method: string
          pending_account_number?: string | null
          purchases_account_number?: string | null
          rate?: number | null
          sales_account_number?: string | null
          sequence?: number
          tenant_id?: string | null
          updated_at?: string
          valid_from?: string
          valid_to?: string | null
        }
        Update: {
          applies_to?: string
          code?: string
          compounding?: boolean
          conventions?: string[]
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          fixed_amount?: number | null
          id?: string
          kind?: string
          labels?: NonNullable<Json>
          method?: string
          pending_account_number?: string | null
          purchases_account_number?: string | null
          rate?: number | null
          sales_account_number?: string | null
          sequence?: number
          tenant_id?: string | null
          updated_at?: string
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "taxes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "taxes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          reporting_currency: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          reporting_currency?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          reporting_currency?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenants_reporting_currency_fkey"
            columns: ["reporting_currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      units: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          id: string
          labels: NonNullable<Json>
          tenant_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          labels?: NonNullable<Json>
          tenant_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          labels?: NonNullable<Json>
          tenant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "units_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string
          created_by: string | null
          full_name: string
          id: string
          language: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          full_name?: string
          id: string
          language?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          full_name?: string
          id?: string
          language?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      organization_articles: {
        Row: {
          active: boolean | null
          base_unit_id: string | null
          category_id: string | null
          code: string | null
          created_at: string | null
          created_by: string | null
          default_price: number | null
          deposit_amount: number | null
          family_id: string | null
          id: string | null
          labels: Json | null
          name: string | null
          organization_id: string | null
          ownership: string | null
          purchases_account_number: string | null
          sales_account_number: string | null
          stock_account_number: string | null
          tenant_id: string | null
          updated_at: string | null
          variation_account_number: string | null
          viewing_organization_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "articles_base_unit_id_fkey"
            columns: ["base_unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "article_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "article_families"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "articles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "articles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

