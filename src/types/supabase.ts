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
      ai_readings: {
        Row: {
          attachment_id: string | null
          created_at: string
          created_by: string | null
          credits: number
          error: string | null
          id: string
          organization_id: string | null
          pages: number
          result: Json | null
          status: string
          updated_at: string
          usage: Json | null
        }
        ComputedFields: never
        Insert: {
          attachment_id?: string | null
          created_at?: string
          created_by?: string | null
          credits?: number
          error?: string | null
          id?: string
          organization_id?: string | null
          pages: number
          result?: Json | null
          status?: string
          updated_at?: string
          usage?: Json | null
        }
        Update: {
          attachment_id?: string | null
          created_at?: string
          created_by?: string | null
          credits?: number
          error?: string | null
          id?: string
          organization_id?: string | null
          pages?: number
          result?: Json | null
          status?: string
          updated_at?: string
          usage?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_readings_attachment_id_fkey"
            columns: ["attachment_id"]
            isOneToOne: false
            referencedRelation: "attachments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_readings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_readings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "ai_readings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      amount_choices: {
        Row: {
          contact_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          lines: string
          organization_id: string
          subtype: string | null
          taxes: string
          total: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          lines?: string
          organization_id: string
          subtype?: string | null
          taxes?: string
          total?: string
          updated_at?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          lines?: string
          organization_id?: string
          subtype?: string | null
          taxes?: string
          total?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "amount_choices_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "amount_choices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "amount_choices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "amount_choices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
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
          family_id: string | null
          id: string
          labels: NonNullable<Json>
          name: string
          organization_id: string | null
          purchases_account_number: string | null
          returnable: boolean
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
          family_id?: string | null
          id?: string
          labels?: NonNullable<Json>
          name: string
          organization_id?: string | null
          purchases_account_number?: string | null
          returnable?: boolean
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
          family_id?: string | null
          id?: string
          labels?: NonNullable<Json>
          name?: string
          organization_id?: string | null
          purchases_account_number?: string | null
          returnable?: boolean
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
      attachments: {
        Row: {
          created_at: string
          created_by: string | null
          document_id: string | null
          file_name: string
          id: string
          mime_type: string
          organization_id: string | null
          sha256: string
          size_bytes: number
          storage_path: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          document_id?: string | null
          file_name: string
          id?: string
          mime_type: string
          organization_id?: string | null
          sha256: string
          size_bytes: number
          storage_path: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_id?: string | null
          file_name?: string
          id?: string
          mime_type?: string
          organization_id?: string | null
          sha256?: string
          size_bytes?: number
          storage_path?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attachments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attachments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attachments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "attachments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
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
      document_deliveries: {
        Row: {
          created_at: string
          created_by: string | null
          delivered_at: string | null
          delivery_address: string | null
          document_id: string
          driver_contact_id: string | null
          id: string
          received_by: string | null
          updated_at: string
          vehicle: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          delivery_address?: string | null
          document_id: string
          driver_contact_id?: string | null
          id?: string
          received_by?: string | null
          updated_at?: string
          vehicle?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          delivery_address?: string | null
          document_id?: string
          driver_contact_id?: string | null
          id?: string
          received_by?: string | null
          updated_at?: string
          vehicle?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "document_deliveries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_deliveries_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: true
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_deliveries_driver_contact_id_fkey"
            columns: ["driver_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      document_financials: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          document_id: string
          due_date: string | null
          exchange_rate: number
          id: string
          payment_terms: string | null
          printed_total: number | null
          total: number | null
          total_base: number | null
          total_charges: number | null
          total_discounts: number | null
          total_net: number | null
          total_tax: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          document_id: string
          due_date?: string | null
          exchange_rate?: number
          id?: string
          payment_terms?: string | null
          printed_total?: number | null
          total?: number | null
          total_base?: number | null
          total_charges?: number | null
          total_discounts?: number | null
          total_net?: number | null
          total_tax?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          document_id?: string
          due_date?: string | null
          exchange_rate?: number
          id?: string
          payment_terms?: string | null
          printed_total?: number | null
          total?: number | null
          total_base?: number | null
          total_charges?: number | null
          total_discounts?: number | null
          total_net?: number | null
          total_tax?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_financials_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_financials_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "document_financials_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: true
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      document_line_prices: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          line_id: string
          net_amount: number | null
          net_amount_base: number | null
          price_base_quantity: number | null
          unit_cost: number | null
          unit_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          line_id: string
          net_amount?: number | null
          net_amount_base?: number | null
          price_base_quantity?: number | null
          unit_cost?: number | null
          unit_price?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          line_id?: string
          net_amount?: number | null
          net_amount_base?: number | null
          price_base_quantity?: number | null
          unit_cost?: number | null
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_line_prices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_line_prices_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: true
            referencedRelation: "document_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      document_lines: {
        Row: {
          article_id: string | null
          base_quantity: number
          created_at: string
          created_by: string | null
          description: string
          direction: string | null
          document_id: string
          id: string
          packaging_id: string | null
          position: number
          printed_code: string | null
          printed_label: string | null
          quantity: number
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          article_id?: string | null
          base_quantity?: number
          created_at?: string
          created_by?: string | null
          description?: string
          direction?: string | null
          document_id: string
          id?: string
          packaging_id?: string | null
          position?: number
          printed_code?: string | null
          printed_label?: string | null
          quantity: number
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          article_id?: string | null
          base_quantity?: number
          created_at?: string
          created_by?: string | null
          description?: string
          direction?: string | null
          document_id?: string
          id?: string
          packaging_id?: string | null
          position?: number
          printed_code?: string | null
          printed_label?: string | null
          quantity?: number
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_lines_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_lines_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_lines_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_lines_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_lines_packaging_id_fkey"
            columns: ["packaging_id"]
            isOneToOne: false
            referencedRelation: "article_packagings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_lines_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      document_links: {
        Row: {
          amount: number | null
          created_at: string
          created_by: string | null
          from_document_id: string
          id: string
          to_document_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          created_by?: string | null
          from_document_id: string
          id?: string
          to_document_id: string
          type: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          created_at?: string
          created_by?: string | null
          from_document_id?: string
          id?: string
          to_document_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_links_from_document_id_fkey"
            columns: ["from_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_links_to_document_id_fkey"
            columns: ["to_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      document_series: {
        Row: {
          created_at: string
          created_by: string | null
          current_period: string
          flow: string
          id: string
          kind: string
          next_number: number
          organization_id: string
          period: string
          prefix: string
          subtype: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          current_period?: string
          flow?: string
          id?: string
          kind: string
          next_number?: number
          organization_id: string
          period?: string
          prefix: string
          subtype?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          current_period?: string
          flow?: string
          id?: string
          kind?: string
          next_number?: number
          organization_id?: string
          period?: string
          prefix?: string
          subtype?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_series_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_series_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "document_series_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          closed_at: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          date: string
          external_number: string | null
          flow: string
          id: string
          issued_at: string | null
          issued_by: string | null
          kind: string
          number: string | null
          organization_id: string
          origin: string
          series_id: string | null
          service_period_end: string | null
          service_period_start: string | null
          status: string
          subtype: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          date?: string
          external_number?: string | null
          flow?: string
          id?: string
          issued_at?: string | null
          issued_by?: string | null
          kind: string
          number?: string | null
          organization_id: string
          origin?: string
          series_id?: string | null
          service_period_end?: string | null
          service_period_start?: string | null
          status?: string
          subtype?: string | null
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          date?: string
          external_number?: string | null
          flow?: string
          id?: string
          issued_at?: string | null
          issued_by?: string | null
          kind?: string
          number?: string | null
          organization_id?: string
          origin?: string
          series_id?: string | null
          service_period_end?: string | null
          service_period_start?: string | null
          status?: string
          subtype?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "documents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "document_series"
            referencedColumns: ["id"]
          },
        ]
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
          base_currency: string
          contact_id: string
          convention: string
          created_at: string
          created_by: string | null
          exchange_rate_rule: string
          fiscal_year_start: number
          id: string
          legal_form: string | null
          logo_attachment_id: string | null
          settings: NonNullable<Json>
          stamp_duty: boolean
          start_date: string
          tenant_id: string
          updated_at: string
          vat_status: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          base_currency?: string
          contact_id: string
          convention?: string
          created_at?: string
          created_by?: string | null
          exchange_rate_rule?: string
          fiscal_year_start?: number
          id?: string
          legal_form?: string | null
          logo_attachment_id?: string | null
          settings?: NonNullable<Json>
          stamp_duty?: boolean
          start_date?: string
          tenant_id: string
          updated_at?: string
          vat_status?: string
        }
        Update: {
          active?: boolean
          base_currency?: string
          contact_id?: string
          convention?: string
          created_at?: string
          created_by?: string | null
          exchange_rate_rule?: string
          fiscal_year_start?: number
          id?: string
          legal_form?: string | null
          logo_attachment_id?: string | null
          settings?: NonNullable<Json>
          stamp_duty?: boolean
          start_date?: string
          tenant_id?: string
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
            foreignKeyName: "organizations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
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
      price_components: {
        Row: {
          base_amount: number
          code: string
          computed_amount: number
          computed_amount_base: number
          created_at: string
          created_by: string | null
          document_id: string
          id: string
          line_id: string | null
          method: string
          origin: string
          override_reason: string | null
          reason: string | null
          sequence: number
          state: string
          tax_id: string | null
          type: string
          updated_at: string
          value: number
          vat_deductible: boolean
        }
        ComputedFields: never
        Insert: {
          base_amount?: number
          code: string
          computed_amount?: number
          computed_amount_base?: number
          created_at?: string
          created_by?: string | null
          document_id: string
          id?: string
          line_id?: string | null
          method: string
          origin?: string
          override_reason?: string | null
          reason?: string | null
          sequence?: number
          state?: string
          tax_id?: string | null
          type: string
          updated_at?: string
          value: number
          vat_deductible?: boolean
        }
        Update: {
          base_amount?: number
          code?: string
          computed_amount?: number
          computed_amount_base?: number
          created_at?: string
          created_by?: string | null
          document_id?: string
          id?: string
          line_id?: string | null
          method?: string
          origin?: string
          override_reason?: string | null
          reason?: string | null
          sequence?: number
          state?: string
          tax_id?: string | null
          type?: string
          updated_at?: string
          value?: number
          vat_deductible?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "price_components_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_components_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_components_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "document_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_components_tax_id_fkey"
            columns: ["tax_id"]
            isOneToOne: false
            referencedRelation: "taxes"
            referencedColumns: ["id"]
          },
        ]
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
      stock_balances: {
        Row: {
          article_id: string
          average_cost: number
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          quantity: number
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          article_id: string
          average_cost?: number
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          quantity?: number
          updated_at?: string
          value?: number
        }
        Update: {
          article_id?: string
          average_cost?: number
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          quantity?: number
          updated_at?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_balances_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_balances_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_balances_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_balances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "stock_balances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          article_id: string
          average_cost_after: number
          contact_id: string | null
          created_at: string
          created_by: string | null
          date: string
          document_id: string
          document_line_id: string
          id: string
          organization_id: string
          quantity: number
          quantity_after: number
          reason: string
          unit_cost: number
          updated_at: string
          value: number
          value_after: number
        }
        ComputedFields: never
        Insert: {
          article_id: string
          average_cost_after: number
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          date: string
          document_id: string
          document_line_id: string
          id?: string
          organization_id: string
          quantity: number
          quantity_after: number
          reason: string
          unit_cost: number
          updated_at?: string
          value: number
          value_after: number
        }
        Update: {
          article_id?: string
          average_cost_after?: number
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          date?: string
          document_id?: string
          document_line_id?: string
          id?: string
          organization_id?: string
          quantity?: number
          quantity_after?: number
          reason?: string
          unit_cost?: number
          updated_at?: string
          value?: number
          value_after?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_document_line_id_fkey"
            columns: ["document_line_id"]
            isOneToOne: false
            referencedRelation: "document_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_article_refs: {
        Row: {
          article_id: string
          created_at: string
          created_by: string | null
          id: string
          normalized_label: string | null
          raw_label: string | null
          supplier_code: string | null
          supplier_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          normalized_label?: never
          raw_label?: string | null
          supplier_code?: string | null
          supplier_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          article_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          normalized_label?: never
          raw_label?: string | null
          supplier_code?: string | null
          supplier_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_article_refs_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_article_refs_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_article_refs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_article_refs_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_article_refs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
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
          family_id: string | null
          id: string | null
          labels: Json | null
          name: string | null
          organization_id: string | null
          purchases_account_number: string | null
          returnable: boolean | null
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
      returnable_balances: {
        Row: {
          article_id: string | null
          contact_id: string | null
          organization_id: string | null
          quantity: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "stock_movements_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organization_articles"
            referencedColumns: ["viewing_organization_id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      cancel_document: { Args: { p_document: string }; Returns: undefined }
      close_order: {
        Args: { p_closed?: boolean; p_order: string }
        Returns: undefined
      }
      create_credit_note: { Args: { p_invoice: string }; Returns: string }
      create_debit_note: { Args: { p_invoice: string }; Returns: string }
      create_invoice: { Args: { p_sources: string[] }; Returns: string }
      default_purchase_price: {
        Args: {
          p_article: string
          p_currency?: string
          p_organization: string
          p_supplier: string
        }
        Returns: unknown
      }
      default_unit_price: {
        Args: {
          p_article: string
          p_contact: string
          p_date?: string
          p_organization: string
          p_quantity?: number
        }
        Returns: unknown
      }
      derive_document: {
        Args: { p_from: string; p_kind: string; p_subtype?: string }
        Returns: string
      }
      issue_and_receive_invoice: {
        Args: { p_date?: string; p_invoice: string; p_received?: Json }
        Returns: string
      }
      issue_credit_note: {
        Args: { p_document: string; p_restock?: boolean }
        Returns: string
      }
      issue_document: { Args: { p_document: string }; Returns: string }
      issue_invoice: {
        Args: { p_deliver?: boolean; p_document: string }
        Returns: string
      }
      receive_invoice: {
        Args: { p_date?: string; p_invoice: string; p_received?: Json }
        Returns: string
      }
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
