import { DEMO_ACCOUNTS } from "@/lib/demo-accounts"

import { LoginScreen } from "./login-screen"

export default function LoginPage() {
  return <LoginScreen accounts={DEMO_ACCOUNTS} />
}
