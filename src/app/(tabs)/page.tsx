import { redirect } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { TalkSkeleton } from "@/components/rumbo/talk-skeleton"
import { needsOnboarding } from "@/lib/data/onboarding"
import { createClient } from "@/lib/supabase/server"

/**
 * Polo es la app: la voz entra y la respuesta es una pantalla generada (OpenUI). La home
 * solo decide adónde ir: el onboarding por voz la primera vez, si no la charla con Polo.
 */
async function Gate(): Promise<never> {
  await connection()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (user && (await needsOnboarding(supabase, user.id))) redirect("/onboarding")
  redirect("/talk")
}

export default function Home() {
  return (
    <Suspense fallback={<TalkSkeleton />}>
      <Gate />
    </Suspense>
  )
}
