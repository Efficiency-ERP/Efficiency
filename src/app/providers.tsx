"use client"

import { NavigationProvider } from "@/contexts/navigation-context"
import { UserProvider } from "@/contexts/user-provider"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <NavigationProvider>
      <UserProvider>
        {children}
      </UserProvider>
    </NavigationProvider>
  )
}
