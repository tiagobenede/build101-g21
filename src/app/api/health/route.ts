import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Chequeo de salud y keep-alive: una consulta chiquita a la base para que Supabase (plan
 * gratis) no pause el proyecto por inactividad. Lo llama el cron diario de vercel.json.
 * Con CRON_SECRET configurado, solo responde a quien lo manda (Vercel lo agrega solo).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 })
  }

  const t0 = performance.now()
  try {
    const { error } = await createAdminClient().from("places").select("id", { count: "exact", head: true })
    if (error) throw new Error(error.message)
    return Response.json({ ok: true, db: "ok", ms: Math.round(performance.now() - t0) }, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("[health]", err instanceof Error ? err.message : err)
    return Response.json({ ok: false, db: "error" }, { status: 503, headers: { "Cache-Control": "no-store" } })
  }
}
