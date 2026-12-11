import type { Metadata, Viewport } from "next"
import { Suspense } from "react"

import { LangProvider } from "@/components/i18n/lang-provider"
import { LocationProvider } from "@/components/location/location-provider"
import { NotificationsProvider } from "@/components/notifications/notifications-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { getUiLang } from "@/lib/i18n/server"

import "./globals.css"

export const metadata: Metadata = {
  title: "Polo",
  description: "A voice travel guide that answers with screens: it knows where you are, what you like and how much time you have.",
  // iPhone: al agregarla a la pantalla de inicio abre a pantalla completa, como una app.
  appleWebApp: { capable: true, title: "Polo", statusBarStyle: "default" },
}

export const viewport: Viewport = {
  themeColor: "#F5F5F7",
  width: "device-width",
  initialScale: 1,
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // El idioma real lo pone el script de WithLang antes de hidratar (sale de una cookie).
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        {/* El idioma sale de una cookie (dato del pedido): se lee dentro de un Suspense. */}
        <Suspense>
          <WithLang>
            <TooltipProvider>
              <LocationProvider>
                <NotificationsProvider>{children}</NotificationsProvider>
              </LocationProvider>
            </TooltipProvider>
          </WithLang>
        </Suspense>
        <Toaster theme="light" position="top-center" />
      </body>
    </html>
  )
}

async function WithLang({ children }: { children: React.ReactNode }) {
  const lang = await getUiLang()
  return (
    <LangProvider lang={lang}>
      {/* Para lectores de pantalla y traducción del navegador. */}
      <script dangerouslySetInnerHTML={{ __html: `document.documentElement.lang=${JSON.stringify(lang)}` }} />
      {children}
    </LangProvider>
  )
}
