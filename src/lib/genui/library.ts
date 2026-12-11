/**
 * Biblioteca de UI generativa (OpenUI). Un solo lugar define nombre, esquema y
 * descripción de cada componente; el server la arma sin React (solo para el prompt)
 * y el cliente con nuestros componentes. Así los dos lados hablan el mismo idioma.
 *
 * Los componentes reciben IDs de lugares, nunca datos sueltos: nombre, minutos y
 * rating los pone el server, así el modelo no puede inventarlos.
 */
import { createLibrary, defineComponent } from "@openuidev/lang-core"
import { z } from "zod"

export const GENUI_COMPONENTS = [
  "Screen",
  "Say",
  "PlaceHero",
  "PlaceList",
  "RouteMap",
  "Compare",
  "Stop",
  "Timeline",
  "Weather",
  "Phrase",
  "Story",
  "Seen",
  "Menu",
  "Day",
  "Refine",
] as const
export type GenUiComponentName = (typeof GENUI_COMPONENTS)[number]

const placeId = z.string().describe("id de un lugar de la lista `places` (nunca inventes ids)")

export const genUiSchemas = {
  Say: z.object({ text: z.string().describe("Una frase corta (máx. 20 palabras) que acompaña lo que dice la voz") }),
  PlaceHero: z.object({
    placeId,
    reason: z.string().describe("Por qué se lo recomendás, en pocas palabras"),
  }),
  PlaceList: z.object({ placeIds: z.array(placeId).describe("2 o 3 alternativas") }),
  RouteMap: z.object({ placeId: placeId.describe("Destino de la caminata desde donde está el viajero") }),
  Compare: z.object({ placeIds: z.array(placeId).describe("2 o 3 lugares para comparar a pie y por rating") }),
  Stop: z.object({
    time: z.string().describe("Hora local HH:MM"),
    placeId: placeId.optional(),
    title: z.string().optional().describe("Solo si no es un lugar de la lista (ej. una actividad del itinerario)"),
  }),
  Weather: z.object({}),
  Phrase: z.object({}),
  Story: z.object({}),
  Seen: z.object({}),
  Menu: z.object({}),
  Day: z.object({}),
  Refine: z.object({
    options: z
      .array(z.string())
      .describe("2 o 3 próximos pedidos, en la voz del viajero y de máx. 4 palabras: \"Algo más cerca\", \"Armame la tarde\""),
  }),
} as const

const descriptions: Record<GenUiComponentName, string> = {
  Screen: "Raíz: la pantalla que acompaña la respuesta de voz. Ordená los bloques de lo más importante a lo menos.",
  Say: "Frase corta arriba de todo.",
  PlaceHero: "Un lugar destacado con foto, minutos a pie, tiempo de visita y por qué. Para LA recomendación principal.",
  PlaceList: "Lista compacta de alternativas.",
  RouteMap: "Mapa con la caminata hasta un lugar y cuánto tarda. Para 'llevame a…' o '¿cómo llego?'.",
  Compare: "Tabla para elegir entre 2 o 3 lugares.",
  Stop: "Una parada de un Timeline.",
  Timeline: "Plan de varias paradas con horario, para 'armame la tarde'. Respetá las actividades fijas del itinerario.",
  Weather: "Chip con el clima actual. Solo si cambia la recomendación (lluvia, frío, calor).",
  Phrase: "La frase de `phrase` para decirle a alguien del lugar, con traducción, cómo se lee y botón para escucharla. Solo si hay `phrase`.",
  Story: "Los datos y la anécdota de `story`, como un guía. Solo si hay `story`.",
  Seen: "Lo que reconoció la cámara (`seen`): la foto del viajero, qué es y dónde está. Solo si hay `seen`; va primero.",
  Menu: "La carta que leyó la cámara (`menu`): los platos traducidos, lo que le conviene arriba y lo que choca con su dieta marcado; tocar un plato muestra cómo pedirlo y lo dice en voz alta. Solo si hay `menu`.",
  Day: "El plan de hoy (`day`): actividades con horario, lo fijo, lo que sumó Polo y qué sigue; se puede marcar hecho y tocar un lugar para ir. Solo si hay `day`.",
  Refine: "Chips al final con lo que el viajero probablemente quiera pedir después. Tocar uno pide la pantalla siguiente, sin escribir ni hablar.",
}

/** Arma la biblioteca con los renderers que le pases (React en el cliente, null en el server). */
export function buildGenUiLibrary<C>(renderers: Record<GenUiComponentName, C>) {
  const Say = defineComponent({ name: "Say", props: genUiSchemas.Say, description: descriptions.Say, component: renderers.Say })
  const PlaceHero = defineComponent({
    name: "PlaceHero",
    props: genUiSchemas.PlaceHero,
    description: descriptions.PlaceHero,
    component: renderers.PlaceHero,
  })
  const PlaceList = defineComponent({
    name: "PlaceList",
    props: genUiSchemas.PlaceList,
    description: descriptions.PlaceList,
    component: renderers.PlaceList,
  })
  const RouteMap = defineComponent({
    name: "RouteMap",
    props: genUiSchemas.RouteMap,
    description: descriptions.RouteMap,
    component: renderers.RouteMap,
  })
  const Compare = defineComponent({
    name: "Compare",
    props: genUiSchemas.Compare,
    description: descriptions.Compare,
    component: renderers.Compare,
  })
  const Stop = defineComponent({ name: "Stop", props: genUiSchemas.Stop, description: descriptions.Stop, component: renderers.Stop })
  const Timeline = defineComponent({
    name: "Timeline",
    props: z.object({ stops: z.array(Stop.ref) }),
    description: descriptions.Timeline,
    component: renderers.Timeline,
  })
  const Weather = defineComponent({
    name: "Weather",
    props: genUiSchemas.Weather,
    description: descriptions.Weather,
    component: renderers.Weather,
  })
  const Phrase = defineComponent({ name: "Phrase", props: genUiSchemas.Phrase, description: descriptions.Phrase, component: renderers.Phrase })
  const Story = defineComponent({ name: "Story", props: genUiSchemas.Story, description: descriptions.Story, component: renderers.Story })
  const Seen = defineComponent({ name: "Seen", props: genUiSchemas.Seen, description: descriptions.Seen, component: renderers.Seen })
  const Menu = defineComponent({ name: "Menu", props: genUiSchemas.Menu, description: descriptions.Menu, component: renderers.Menu })
  const Day = defineComponent({ name: "Day", props: genUiSchemas.Day, description: descriptions.Day, component: renderers.Day })
  const Refine = defineComponent({
    name: "Refine",
    props: genUiSchemas.Refine,
    description: descriptions.Refine,
    component: renderers.Refine,
  })
  const block = z.union([
    Say.ref,
    PlaceHero.ref,
    PlaceList.ref,
    RouteMap.ref,
    Compare.ref,
    Timeline.ref,
    Weather.ref,
    Phrase.ref,
    Story.ref,
    Seen.ref,
    Menu.ref,
    Day.ref,
    Refine.ref,
  ])
  const Screen = defineComponent({
    name: "Screen",
    props: z.object({ blocks: z.array(block) }),
    description: descriptions.Screen,
    component: renderers.Screen,
  })

  return createLibrary({
    components: [Screen, Say, PlaceHero, PlaceList, RouteMap, Compare, Stop, Timeline, Weather, Phrase, Story, Seen, Menu, Day, Refine],
    root: "Screen",
  })
}

export const GENUI_EXAMPLES = [
  `root = Screen([say, hero, alts, next])
say = Say("Con una hora te da justo para el Picasso.")
hero = PlaceHero("picasso", "Arte y tenés tiempo de sobra")
alts = PlaceList(["carnavalet", "vosges"])
next = Refine(["Comparalos", "Algo al aire libre", "Armame la tarde"])`,
  `root = Screen([say, map])
say = Say("Vamos al Picasso, te muestro por dónde.")
map = RouteMap("picasso")`,
  `root = Screen([say, wx, plan, next])
say = Say("Te armé la tarde para llegar a la clase.")
wx = Weather()
plan = Timeline([s1, s2, s3])
s1 = Stop("16:15", "picasso", null)
s2 = Stop("17:25", "vosges", null)
s3 = Stop("18:00", null, "Clase de cocina")
next = Refine(["Más tranquila", "Con un café"])`,
  `root = Screen([say, cmp, next])
say = Say("El Carnavalet te queda más cerca; el Picasso tiene mejor rating.")
cmp = Compare(["carnavalet", "picasso"])
next = Refine(["Llevame al más cerca", "¿Cuál cierra antes?"])`,
  `root = Screen([say, phrase])
say = Say("Así pedís la mesa:")
phrase = Phrase()`,
  `root = Screen([say, story])
say = Say("El Picasso está en una mansión de 1659.")
story = Story()`,
  `root = Screen([seen, story])
seen = Seen()
story = Story()`,
  `root = Screen([say, menu])
say = Say("Pedite la sopa de cebolla: es el clásico y es liviana.")
menu = Menu()`,
  `root = Screen([say, day, next])
say = Say("Te queda el Louvre a las 17 y la cena con amigos a las 19:30.")
day = Day()
next = Refine(["Armame la tarde", "¿Qué hay cerca?"])`,
]

/** Los mismos ejemplos con textos en inglés: el prompt en inglés usa estos (si no, copia el castellano). */
export const GENUI_EXAMPLES_EN = [
  `root = Screen([say, hero, alts, next])
say = Say("With an hour you have just enough for the Picasso.")
hero = PlaceHero("picasso", "Art, and plenty of time for it")
alts = PlaceList(["carnavalet", "vosges"])
next = Refine(["Compare them", "Something outdoors", "Plan my afternoon"])`,
  `root = Screen([say, map])
say = Say("Off to the Picasso, here's the way.")
map = RouteMap("picasso")`,
  `root = Screen([say, wx, plan, next])
say = Say("Your afternoon, ending in time for class.")
wx = Weather()
plan = Timeline([s1, s2, s3])
s1 = Stop("16:15", "picasso", null)
s2 = Stop("17:25", "vosges", null)
s3 = Stop("18:00", null, "Clase de cocina")
next = Refine(["Something calmer", "Add a coffee"])`,
  `root = Screen([say, cmp, next])
say = Say("The Carnavalet is closer; the Picasso is rated higher.")
cmp = Compare(["carnavalet", "picasso"])
next = Refine(["Take me to the closest", "Which closes first?"])`,
  `root = Screen([say, phrase])
say = Say("Here's how to ask for a table:")
phrase = Phrase()`,
  `root = Screen([say, story])
say = Say("The Picasso lives in a mansion from 1659.")
story = Story()`,
  `root = Screen([seen, story])
seen = Seen()
story = Story()`,
  `root = Screen([say, menu])
say = Say("Go for the onion soup: it's the classic and it's light.")
menu = Menu()`,
  `root = Screen([say, day, next])
say = Say("Next up: the Louvre at 5, then dinner with friends at 7:30.")
day = Day()
next = Refine(["Plan my afternoon", "What's nearby?"])`,
]
