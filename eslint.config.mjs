import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", "out/**", "build/**", "next-env.d.ts", "admin/**"] },
  {
    // The React Compiler rules arrived with eslint-config-next 16, after most
    // screens were written (loading data in effects, shadcn's sidebar).
    // Reported as warnings until those patterns are reworked.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
  {
    // Screens not yet moved to the V1 tables (see src/lib/v1-scope.ts).
    // They are hidden in the app and skipped here until their slice.
    ignores: [
      "src/app/dashboard/{sales,purchasing,invoices,quotes,orders,deliveries,issues,stock,consignments}/**",
      "src/app/dashboard/organizations/add/**",
      "src/app/(print)/**",
      "src/lib/documents/**",
      "src/components/print/**",
      "src/lib/supabase/{invoices,stock,attachments}.ts",
      "src/components/{document-attachments,document-charges-editor,SalesBarChart,organization-option,tax-charges-editor}.tsx",
      "src/hooks/use-my-organization.ts",
    ],
  },
]

export default eslintConfig
