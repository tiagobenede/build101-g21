import { BackToPolo } from "@/components/nav/back-to-polo"

/**
 * Las pantallas de antes (mapa, viaje, perfil) quedan por URL y desde el menú de Polo:
 * sin barra de abajo, solo la vuelta a la charla.
 */
export default function TabsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <BackToPolo />
    </>
  )
}
