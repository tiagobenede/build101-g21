"use client"

import { ChevronRightIcon, MicIcon } from "lucide-react"
import { Fragment, useActionState, useEffect, useState } from "react"
import { toast } from "sonner"

import { useT } from "@/components/i18n/lang-provider"
import { DEFAULT_SPEED, useLocation } from "@/components/location/location-provider"
import { UserAvatar } from "@/components/rumbo/user-avatar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { DEMO_ACCOUNT_EMAIL, type DemoAccount } from "@/lib/demo-accounts"

import { loginAsDemo, type LoginState } from "./actions"

interface AccountPickerProps {
  accounts: readonly DemoAccount[]
}

const INITIAL_STATE: LoginState = { error: null }

export function AccountPicker({ accounts }: AccountPickerProps) {
  const [state, formAction, pending] = useActionState(loginAsDemo, INITIAL_STATE)
  const [selected, setSelected] = useState<string | null>(null)
  const { teleport, setSpeed } = useLocation()
  const t = useT()

  useEffect(() => {
    if (state.error) toast.error(t(state.error))
  }, [state, t])

  // La cuenta de la demo arranca en su lugar (el server lo guarda como primer ping).
  const startAt = (account: DemoAccount | undefined) => {
    if (!account?.start) return
    setSpeed(DEFAULT_SPEED)
    teleport(account.start)
  }
  const demo = accounts.find((a) => a.email === DEMO_ACCOUNT_EMAIL)

  return (
    <div className="mt-8 w-full">
      {demo && (
        // Un toque y ya estás hablando con Polo: Lucas, en París, a pasos del Louvre.
        <form action={formAction}>
          <input type="hidden" name="email" value={demo.email} />
          <input type="hidden" name="next" value="/talk" />
          <Button
            type="submit"
            disabled={pending}
            onClick={() => {
              setSelected("demo")
              startAt(demo)
            }}
            className="h-14 w-full rounded-2xl text-[16px] font-semibold"
          >
            {pending && selected === "demo" ? <Spinner /> : <MicIcon className="size-5" />}
            {t("Probar la demo")}
          </Button>
          <p className="text-muted-foreground mt-2 px-1 text-center text-[13px]">
            {t("Sos Lucas, en París, a 3 minutos del Louvre. Sin micrófono también anda.")}
          </p>
        </form>
      )}
      <form action={formAction}>
        <h2 className="text-muted-foreground mt-10 mb-2 px-4 text-[13px] uppercase">{t("O elegí una cuenta")}</h2>
        <Card className="gap-0 overflow-hidden py-0 shadow-none ring-0">
          {accounts.map((account, i) => (
            <Fragment key={account.email}>
              {i > 0 && <Separator className="ml-[68px] w-auto" />}
              <Item asChild className="rounded-none px-4 py-3 hover:bg-muted/60">
                <button
                  type="submit"
                  name="email"
                  value={account.email}
                  disabled={pending}
                  onClick={() => {
                    setSelected(account.email)
                    startAt(account)
                  }}
                  className="text-left disabled:cursor-wait"
                >
                  <ItemMedia>
                    <UserAvatar initials={account.initials} tint={account.tint} />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle className="text-[15px]">{account.name}</ItemTitle>
                    <ItemDescription className="text-[13px]">{t(account.tagline)}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    {pending && selected === account.email ? (
                      <Spinner className="text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="text-muted-foreground/60 size-4" />
                    )}
                  </ItemActions>
                </button>
              </Item>
            </Fragment>
          ))}
        </Card>
        <p className="text-muted-foreground mt-2 px-4 text-[13px]">{t("Cuentas de demo con un viaje de ejemplo en París.")}</p>
      </form>
    </div>
  )
}
