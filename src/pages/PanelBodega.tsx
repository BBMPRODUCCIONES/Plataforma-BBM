import { useCallback, useMemo, useState } from "react";
import Layout from "@/components/Layout";
import { PanelHeader } from "@/components/PanelHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Plus, Search, Loader2, ArrowUpRight, ArrowDownLeft, AlertTriangle, ScanLine, ClipboardList,
  Package, Wrench, History, Boxes, RefreshCw, HelpCircle, ListTodo, Tag, RadioTower, Barcode,
  Eye, EyeOff,
} from "lucide-react";
import { useBodega, Activo } from "@/hooks/useBodega";
import { useBodegaRfid, Etiquetado } from "@/hooks/useBodegaRfid";
import { useProjects } from "@/contexts/ProjectsContext";
import { MovimientoDialog } from "@/components/bodega/MovimientoDialog";
import { ActivoDialog } from "@/components/bodega/ActivoDialog";
import { EscanerBodega } from "@/components/bodega/EscanerBodega";
import { NovedadDialog } from "@/components/bodega/NovedadDialog";
import { PanelNovedades } from "@/components/bodega/PanelNovedades";
import { ObservacionDialog } from "@/components/bodega/ObservacionDialog";
import { PanelObservaciones } from "@/components/bodega/PanelObservaciones";
import { PanelUnidades } from "@/components/bodega/PanelUnidades";
import { PortalRfid } from "@/components/bodega/PortalRfid";
import { EnrolarDialog } from "@/components/bodega/EnrolarDialog";
import { cn } from "@/lib/utils";

const pesos = (v: number) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(v || 0);
const numero = (v: number) => new Intl.NumberFormat("es-CO").format(v || 0);

/** Que significa cada casilla del resumen, en palabras de bodega. */
type Ayuda = { que: string; como: string; ojo?: string };

/**
 * Un numero grande con su etiqueta. Si trae `ayuda`, la casilla completa se
 * vuelve un boton: en bodega la gente no pasa el mouse por encima para ver un
 * tooltip, toca la pantalla. Por eso es click y no hover.
 */
function Dato({
  etiqueta, valor, pie, tono, ayuda, onAyuda,
}: {
  etiqueta: string; valor: string; pie?: string; tono?: string;
  ayuda?: Ayuda; onAyuda?: () => void;
}) {
  const cuerpo = (
    <CardContent className="relative p-3">
      <p className="pr-4 text-[11px] uppercase tracking-wide text-muted-foreground">{etiqueta}</p>
      <p className={cn("mt-0.5 text-xl font-bold tabular-nums", tono)}>{valor}</p>
      {pie && <p className="text-[11px] text-muted-foreground">{pie}</p>}
      {ayuda && (
        <HelpCircle className="absolute right-2 top-2 h-3.5 w-3.5 text-muted-foreground/50" aria-hidden />
      )}
    </CardContent>
  );

  if (!ayuda) return <Card>{cuerpo}</Card>;

  return (
    <Card
      role="button"
      tabIndex={0}
      aria-label={`${etiqueta}: ${valor}. Toca para ver que significa.`}
      onClick={onAyuda}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onAyuda?.(); }
      }}
      className="cursor-pointer text-left transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {cuerpo}
    </Card>
  );
}

/**
 * Lo que explica cada casilla. Vive fuera del componente para que no se
 * vuelva a construir en cada render, y para que quede en un solo sitio el dia
 * que cambie como se calcula alguno de estos numeros.
 */
const AYUDAS: Record<string, Ayuda> = {
  renglones: {
    que: "Cuantas lineas distintas tiene el inventario. Un renglon es un tipo de equipo, no una unidad suelta.",
    como: "Debajo del numero grande van las unidades, que es la suma de las cantidades de todos los renglones. Ejemplo: \u201c10 pares LED\u201d es 1 renglon y 10 unidades.",
    ojo: "Solo cuenta lo que esta activo. Un renglon dado de baja deja de sumar.",
  },
  disponibles: {
    que: "Unidades libres hoy, listas para salir a un evento.",
    como: "Es el total de unidades menos lo que esta en evento y menos lo que esta en taller.",
  },
  enEvento: {
    que: "Unidades que ya salieron de bodega y estan en un evento.",
    como: "Suben cuando se registra una salida y vuelven a disponibles cuando se registra la entrada.",
    ojo: "Si un equipo volvio pero nadie registro la entrada, va a seguir contando aqui.",
  },
  enTaller: {
    que: "Unidades en mantenimiento o reparacion.",
    como: "No cuentan como disponibles, asi que el sistema no deja reservarlas para un evento mientras esten aqui.",
  },
  valor: {
    que: "Lo que costo el inventario.",
    como: "Es el precio unitario por la cantidad de cada renglon, sumado todo. Debajo va el valor de mercado.",
    ojo: "Esta casilla solo la ven bayron.bocanegra@bbmproducciones.com.co y bbmadministracion86@gmail.com.",
  },
  novedades: {
    que: "Danos, observaciones, mantenimientos y bajas que estan sin resolver.",
    como: "El numero son novedades, no unidades. Se abren desde el boton de alerta de cada renglon y se cierran con una nota de como se resolvio.",
    ojo: "Una novedad es solo una anotacion: no cambia las cantidades del inventario. Si una baja es definitiva hay que ajustar la cantidad a mano.",
  },
  observaciones: {
    que: "Pendientes de la bodega que no son de un equipo puntual: lo que hay que comprar, lo que hay que mandar a arreglar, ideas de organizacion.",
    como: "El numero son observaciones abiertas, no unidades. Se agregan desde la pestana Observaciones con el boton Nueva.",
    ojo: "Marcar algo como comprado no lo mete al inventario. Cuando el equipo llegue a bodega hay que crearlo en Inventario con su codigo.",
  },
  etiquetadas: {
    que: "Piezas que ya tienen un tag RFID pegado y por lo tanto nombre propio.",
    como: "Debajo va cuantas unidades siguen sin tag. Una pieza etiquetada es la unica que el portal de la puerta puede reconocer: lo que no tiene tag se sigue despachando a mano o con la pistola de codigo de barras, como siempre.",
    ojo: "Hay unas 300 etiquetas para 1.151 renglones. No alcanza para todo, y no es un problema: en la pestana Etiquetas la lista viene ordenada por lo que mas conviene etiquetar primero.",
  },
  revisar: {
    que: "Renglones que quedaron marcados al importar el Excel porque traian algo dudoso.",
    como: "Lo tipico es un codigo repetido o una cantidad en cero. El motivo aparece arriba cuando abres el renglon.",
    ojo: "Al abrir el renglon, corregirlo y guardarlo, la marca se quita sola.",
  },
};

export default function PanelBodega() {
  const {
    activos, movimientos, categorias, resumen, cargando, error,
    recargar, registrarMovimiento, guardarActivo,
    novedadesDeEquipo, observacionesGenerales,
    abiertasPorActivo, guardarNovedad, resolverNovedad, firmarFotos,
    puedeVerValores,
  } = useBodega();
  const { projects } = useProjects();
  const {
    unidades, etiquetado, resumen: rfid, cargando: cargandoRfid, error: errorRfid,
    recargar: recargarRfid, enrolar, guardarUnidad, moverPorEpc, escucharPortal, historialUnidad,
    codigosUsados, consultar,
  } = useBodegaRfid();

  const [ayuda, setAyuda] = useState<{ etiqueta: string; ayuda: Ayuda } | null>(null);
  const [observacionAbierta, setObservacionAbierta] = useState(false);

  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("todas");
  const [estado, setEstado] = useState("todos");
  const [orden, setOrden] = useState("categoria");

  const [movDe, setMovDe] = useState<{ activo: Activo; tipo: "salida" | "entrada" } | null>(null);
  const [escaneando, setEscaneando] = useState(false);
  const [novedadDe, setNovedadDe] = useState<Activo | null>(null);
  const [editando, setEditando] = useState<Activo | null>(null);
  const [creando, setCreando] = useState(false);

  // Las pestanas se controlan desde aqui porque la lista de etiquetado manda
  // a la de piezas filtrada por un renglon: sin control no se puede cambiar
  // de pestana por codigo.
  const [tab, setTab] = useState("inventario");
  const [enrolando, setEnrolando] = useState<Etiquetado | null>(null);
  const [soloRenglon, setSoloRenglon] = useState<{ activoId: string; elemento: string } | null>(null);
  /**
   * Los renglones que se tocaron etiquetando, desde que se abrio el panel.
   *
   * Existe para que el renglon al que le pones el ultimo tag no se salga solo
   * de la lista de trabajo: deja de "faltarle algo", el filtro lo descarta y
   * la fila se evapora justo despues de tocarla. Etiquetando 3.000 unidades
   * eso hace perder el punto donde ibas y no deja ninguna senal de que
   * funciono. Se limpia al recargar, que es cuando ya no estorba.
   */
  const [tocadosEnLaSesion, setTocadosEnLaSesion] = useState<Set<string>>(new Set());

  /**
   * Tapar las cifras en pantalla.
   *
   * No es un permiso: quien llega aqui ya puede verlas, y la base se las
   * sigue mandando. Es para el momento en que la pantalla deja de ser
   * privada -- mostrarle el panel a alguien en bodega, proyectar en una
   * reunion, mandar una captura -- y lo ultimo que uno quiere es que lo
   * primero que se vea sea cuanto vale el inventario.
   *
   * Se recuerda entre recargas a proposito: si se olvidara al refrescar, en
   * mitad de una capacitacion las cifras volverian solas a la pantalla.
   */
  const [ocultarCifras, setOcultarCifras] = useState(() => {
    try {
      return localStorage.getItem("bbm-bodega-ocultar-cifras") === "1";
    } catch {
      return false;
    }
  });

  const alternarCifras = useCallback(() => {
    setOcultarCifras((v) => {
      const nuevo = !v;
      try {
        localStorage.setItem("bbm-bodega-ocultar-cifras", nuevo ? "1" : "0");
      } catch {
        /* sin almacenamiento el interruptor sigue sirviendo, solo no se recuerda */
      }
      // La pestana Valor es solo cifras: dejarla abierta y vacia se veria
      // como que el panel se rompio.
      if (nuevo) setTab((t) => (t === "valor" ? "inventario" : t));
      return nuevo;
    });
  }, []);

  /**
   * Lo que la PANTALLA muestra, que no es lo mismo que lo que el usuario
   * tiene permiso de ver. Todo lo que pinta dinero mira esto; la logica de
   * guardado sigue mirando el permiso de verdad, para que tapar las cifras
   * nunca pueda borrarlas.
   */
  const mostrarValores = puedeVerValores && !ocultarCifras;

  /**
   * El avance de etiquetado de cada renglon.
   *
   * Vive junto al inventario y no en una pestana aparte porque son la misma
   * lista de renglones con columnas distintas: "cuantos pares LED tengo
   * libres" y "a cuantos les falta tag" se preguntan sobre la misma fila.
   * Ademas etiquetar es un trabajo con final: el dia que las 3.021 unidades
   * tengan tag, una pestana dedicada no serviria para nada.
   */
  const etiquetadoPorActivo = useMemo(
    () => new Map(etiquetado.map((e) => [e.activo_id, e])),
    [etiquetado]
  );

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const filas = activos.filter((a) => {
      if (!a.activo) return false;
      if (categoria !== "todas" && a.categoria !== categoria) return false;
      if (estado === "disponibles" && a.disponible <= 0) return false;
      if (estado === "en_evento" && a.en_evento <= 0) return false;
      if (estado === "mantenimiento" && a.en_mantenimiento <= 0) return false;
      if (estado === "revisar" && !a.revisar) return false;
      if (estado === "agotados" && a.disponible > 0) return false;

      // Filtros de etiquetado. El renglon que acabas de completar se queda
      // en la lista aunque ya no le falte: si se evaporara al poner el
      // ultimo tag, se perderia el punto donde ibas.
      const e = etiquetadoPorActivo.get(a.id);
      const falta = e ? e.sin_etiquetar > 0 : a.cantidad_total > 0;
      const tocado = tocadosEnLaSesion.has(a.id);
      if (estado === "sin_tag" && !falta && !tocado) return false;
      if (estado === "sin_empezar" && (!e || e.etiquetadas > 0)) return false;
      if (estado === "con_tag" && falta) return false;

      if (!t) return true;
      return (
        a.elemento.toLowerCase().includes(t) ||
        a.codigo.toLowerCase().includes(t) ||
        a.categoria.toLowerCase().includes(t)
      );
    });

    if (orden === "categoria") return filas;

    const sinTag = (a: Activo) => etiquetadoPorActivo.get(a.id)?.sin_etiquetar ?? a.cantidad_total;
    const valorSinTag = (a: Activo) =>
      Number(etiquetadoPorActivo.get(a.id)?.valor_sin_etiquetar ?? 0);
    const porNombre = (x: Activo, y: Activo) => x.elemento.localeCompare(y.elemento, "es");

    const copia = [...filas];
    if (orden === "nombre") return copia.sort(porNombre);
    if (orden === "falta_tag") return copia.sort((x, y) => sinTag(y) - sinTag(x) || porNombre(x, y));
    // valor_sin_tag: lo que mas conviene etiquetar primero
    return copia.sort(
      (x, y) => valorSinTag(y) - valorSinTag(x) || sinTag(y) - sinTag(x) || porNombre(x, y)
    );
  }, [activos, busca, categoria, estado, etiquetadoPorActivo, orden, tocadosEnLaSesion]);

  /** Lo que esta en la calle, agrupado por evento. */
  const porEvento = useMemo(() => {
    const m = new Map<string, { nombre: string; piezas: { a: Activo; n: number }[]; total: number }>();
    for (const a of activos) {
      if (a.en_evento <= 0) continue;
      // El ultimo movimiento de salida dice a que evento se fue.
      const sal = movimientos.find((x) => x.activo_id === a.id && x.tipo === "salida");
      const clave = sal?.project_id || sal?.evento_nombre || "sin-evento";
      const nombre = sal?.evento_nombre || "Sin evento (préstamo o taller)";
      if (!m.has(clave)) m.set(clave, { nombre, piezas: [], total: 0 });
      const g = m.get(clave)!;
      g.piezas.push({ a, n: a.en_evento });
      g.total += a.en_evento;
    }
    return [...m.values()].sort((x, y) => y.total - x.total);
  }, [activos, movimientos]);

  /** Valor por categoria, de mayor a menor. */
  const valorPorCategoria = useMemo(() => {
    const m = new Map<string, { compra: number; mercado: number; dep: number; n: number }>();
    for (const a of activos) {
      if (!a.activo) continue;
      const g = m.get(a.categoria) || { compra: 0, mercado: 0, dep: 0, n: 0 };
      g.compra += Number(a.precio_unitario ?? 0) * a.cantidad_total;
      g.mercado += Number(a.valor_mercado ?? 0);
      g.dep += Number(a.depreciacion ?? 0);
      g.n += a.cantidad_total;
      m.set(a.categoria, g);
    }
    const filas = [...m.entries()].map(([cat, v]) => ({ cat, ...v })).sort((x, y) => y.compra - x.compra);
    const tope = filas[0]?.compra || 1;
    return { filas, tope };
  }, [activos]);

  /** El precio de cada renglon, para valorar lo que no vuelve de un evento. */
  const precioPorActivo = useMemo(
    () => new Map(activos.map((a) => [a.id, a.precio_unitario])),
    [activos]
  );

  /**
   * El renglon que se esta etiquetando, releido de la lista recargada.
   *
   * No se usa el objeto que se clickeo: cada tag asignado recarga el
   * etiquetado, y si el dialogo siguiera mirando la copia del primer clic
   * mostraria "3 de 10" para siempre. Se busca por id en la lista viva.
   */
  const renglonEnrolando = useMemo(
    () => (enrolando ? etiquetado.find((e) => e.activo_id === enrolando.activo_id) ?? enrolando : null),
    [enrolando, etiquetado]
  );

  /** Las piezas del renglon que se esta etiquetando. */
  const unidadesDelRenglon = useMemo(
    () => (enrolando ? unidades.filter((u) => u.activo_id === enrolando.activo_id) : []),
    [enrolando, unidades]
  );

  // De las 10 tiras antimetalicas compradas, las que siguen sin usar. Es un
  // recurso escaso de verdad y la pantalla tiene que decirlo en todo momento.
  const antimetalLibres = Math.max(10 - rfid.antimetalUsados, 0);

  /**
   * Recargar las dos capas a la vez.
   *
   * Un movimiento de una pieza cambia las dos cosas: la cuenta por renglones
   * (lo disponible) y el estado de la pieza. Recargar solo una dejaria la
   * pantalla diciendo dos verdades distintas sobre el mismo equipo.
   */
  const recargarTodo = useCallback(async () => {
    setTocadosEnLaSesion(new Set());
    await Promise.all([recargar(), recargarRfid()]);
  }, [recargar, recargarRfid]);

  const enrolarYRecordar = useCallback(
    async (datos: Parameters<typeof enrolar>[0]) => {
      const ok = await enrolar(datos);
      if (ok) setTocadosEnLaSesion((s) => new Set(s).add(datos.activo_id));
      return ok;
    },
    [enrolar]
  );

  /**
   * Guardar un renglon y refrescar las dos capas.
   *
   * guardarActivo recarga el inventario por renglones, pero el etiquetado y
   * las piezas salen de otras dos consultas. Sin esto, corregir el codigo de
   * barras de un equipo lo dejaba con el codigo viejo en Etiquetas y en
   * Piezas, y al buscarlo por el codigo nuevo no aparecia.
   */
  const guardarActivoYRecargar = useCallback(
    async (datos: Parameters<typeof guardarActivo>[0], id?: string) => {
      const ok = await guardarActivo(datos, id);
      if (ok) await recargarRfid();
      return ok;
    },
    [guardarActivo, recargarRfid]
  );

  const retirarUnidad = useCallback(
    (id: string, motivo: string) => guardarUnidad(id, { retirada: true, retirada_motivo: motivo }),
    [guardarUnidad]
  );
  const reactivarUnidad = useCallback(
    (id: string) => guardarUnidad(id, { retirada: false, retirada_motivo: null }),
    [guardarUnidad]
  );

  /**
   * El avance de etiquetado de un renglon, en una celda.
   *
   * Sin tags todavia no se dibuja nada: una barra vacia en 1.163 filas seria
   * ruido. Lo que se ve es lo que ya tiene algo, y lo completo en verde.
   */
  const celdaTag = (a: Activo) => {
    const e = etiquetadoPorActivo.get(a.id);
    if (!e || a.cantidad_total <= 0) return <span className="text-xs text-muted-foreground">—</span>;
    if (e.etiquetadas === 0) {
      return <span className="text-xs text-muted-foreground">sin tag</span>;
    }
    const completo = e.sin_etiquetar === 0;
    return (
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-14 shrink-0 overflow-hidden rounded-sm bg-muted">
          <span className={cn("block h-full rounded-sm", completo ? "bg-emerald-500" : "bg-primary")}
                style={{ width: `${(e.etiquetadas / a.cantidad_total) * 100}%` }} />
        </span>
        <span className={cn("text-xs tabular-nums",
                            completo ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
          {e.etiquetadas}/{a.cantidad_total}
        </span>
      </span>
    );
  };

  const badgeEstado = (a: Activo) => {
    if (a.disponible > 0) return <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400">{a.disponible} libre</Badge>;
    if (a.en_evento > 0) return <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-500">todo afuera</Badge>;
    if (a.en_mantenimiento > 0) return <Badge variant="outline" className="border-rose-500/40 text-rose-700 dark:text-rose-400">en taller</Badge>;
    return <Badge variant="outline" className="text-muted-foreground">sin unidades</Badge>;
  };

  return (
    <Layout>
      <PanelHeader
        title="Bodega"
        description="Qué tenemos, qué está en la calle y qué queda libre."
        actions={
          <div className="flex gap-2">
            {puedeVerValores && (
              <Button variant={ocultarCifras ? "secondary" : "outline"} size="sm"
                      onClick={alternarCifras}
                      title={ocultarCifras
                        ? "Mostrar las cifras otra vez"
                        : "Tapar las cifras en pantalla (no cambia permisos)"}
                      aria-pressed={ocultarCifras}>
                {ocultarCifras
                  ? <><EyeOff className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Cifras ocultas</span></>
                  : <Eye className="h-4 w-4" />}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => void recargarTodo()}
                    disabled={cargando || cargandoRfid}>
              <RefreshCw className={cn("h-4 w-4", (cargando || cargandoRfid) && "animate-spin")} />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setTab("portal")}>
              <RadioTower className="mr-1.5 h-4 w-4" />Portal
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEscaneando(true)}>
              <Barcode className="mr-1.5 h-4 w-4" />Código de barras
            </Button>
            <Button size="sm" onClick={() => setCreando(true)}>
              <Plus className="mr-1.5 h-4 w-4" />Nuevo equipo
            </Button>
          </div>
        }
      />

      {error && (
        <Card className="mb-4 border-destructive/40">
          <CardContent className="p-3 text-sm">
            No se pudo leer la bodega: {error}
            <span className="block text-xs text-muted-foreground">
              Si dice que la tabla no existe, falta correr la migración de bodega en la base.
            </span>
          </CardContent>
        </Card>
      )}

      {errorRfid && (
        <Card className="mb-4 border-destructive/40">
          <CardContent className="p-3 text-sm">
            No se pudo leer el etiquetado RFID: {errorRfid}
            <span className="block text-xs text-muted-foreground">
              Si dice que la tabla o la vista no existe, falta correr la migración
              20261205120000_bodega_rfid.sql en la base. El resto del panel funciona igual.
            </span>
          </CardContent>
        </Card>
      )}

      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-6">
        <Dato etiqueta="Renglones" valor={numero(resumen.renglones)} pie={`${numero(resumen.unidades)} unidades`}
              ayuda={AYUDAS.renglones}
              onAyuda={() => setAyuda({ etiqueta: "Renglones", ayuda: AYUDAS.renglones })} />
        <Dato etiqueta="Disponibles" valor={numero(resumen.disponibles)} tono="text-emerald-600 dark:text-emerald-400"
              ayuda={AYUDAS.disponibles}
              onAyuda={() => setAyuda({ etiqueta: "Disponibles", ayuda: AYUDAS.disponibles })} />
        <Dato etiqueta="En evento" valor={numero(resumen.enEvento)} tono="text-amber-600 dark:text-amber-500"
              ayuda={AYUDAS.enEvento}
              onAyuda={() => setAyuda({ etiqueta: "En evento", ayuda: AYUDAS.enEvento })} />
        <Dato etiqueta="En taller" valor={numero(resumen.enMantenimiento)}
              ayuda={AYUDAS.enTaller}
              onAyuda={() => setAyuda({ etiqueta: "En taller", ayuda: AYUDAS.enTaller })} />
        {mostrarValores && (
          <Dato etiqueta="Valor de compra" valor={pesos(resumen.valorCompra)} pie={`mercado ${pesos(resumen.valorMercado)}`}
                ayuda={AYUDAS.valor}
                onAyuda={() => setAyuda({ etiqueta: "Valor de compra", ayuda: AYUDAS.valor })} />
        )}
        <Dato etiqueta="Novedades" valor={numero(resumen.novedadesAbiertas)}
              tono={resumen.novedadesAbiertas ? "text-amber-600 dark:text-amber-500" : undefined}
              pie="abiertas"
              ayuda={AYUDAS.novedades}
              onAyuda={() => setAyuda({ etiqueta: "Novedades", ayuda: AYUDAS.novedades })} />
        <Dato etiqueta="Observaciones" valor={numero(resumen.observacionesAbiertas)}
              tono={resumen.observacionesAbiertas ? "text-emerald-600 dark:text-emerald-400" : undefined}
              pie={mostrarValores && resumen.porComprarEstimado > 0
                ? `${pesos(resumen.porComprarEstimado)} por comprar`
                : "abiertas"}
              ayuda={AYUDAS.observaciones}
              onAyuda={() => setAyuda({ etiqueta: "Observaciones", ayuda: AYUDAS.observaciones })} />
        <Dato etiqueta="Con tag RFID" valor={numero(rfid.etiquetadas)}
              tono={rfid.etiquetadas ? "text-emerald-600 dark:text-emerald-400" : undefined}
              pie={`${numero(rfid.sinEtiquetar)} sin tag`}
              ayuda={AYUDAS.etiquetadas}
              onAyuda={() => setAyuda({ etiqueta: "Con tag RFID", ayuda: AYUDAS.etiquetadas })} />
        <Dato etiqueta="Por revisar" valor={numero(resumen.porRevisar)}
              tono={resumen.porRevisar ? "text-amber-600 dark:text-amber-500" : undefined} pie="renglones marcados"
              ayuda={AYUDAS.revisar}
              onAyuda={() => setAyuda({ etiqueta: "Por revisar", ayuda: AYUDAS.revisar })} />
      </div>

      <Dialog open={!!ayuda} onOpenChange={(abierto) => { if (!abierto) setAyuda(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{ayuda?.etiqueta}</DialogTitle>
            <DialogDescription>{ayuda?.ayuda.que}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">{ayuda?.ayuda.como}</p>
            {ayuda?.ayuda.ojo && (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[13px] leading-snug">
                <span className="font-semibold">Ojo: </span>{ayuda.ayuda.ojo}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {ocultarCifras && puedeVerValores && (
        <Card className="mb-3 border-border">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">
              <EyeOff className="h-4 w-4" />
              Las cifras están tapadas en tu pantalla. Nadie perdió permisos y nada cambió en la
              base.
            </span>
            <Button size="sm" variant="outline" className="h-7" onClick={alternarCifras}>
              <Eye className="mr-1.5 h-3.5 w-3.5" />Mostrar
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-3">
          <TabsTrigger value="inventario"><Package className="mr-1.5 h-4 w-4" />Inventario</TabsTrigger>
          <TabsTrigger value="portal"><RadioTower className="mr-1.5 h-4 w-4" />Portal</TabsTrigger>
          <TabsTrigger value="piezas"><Boxes className="mr-1.5 h-4 w-4" />Piezas</TabsTrigger>
          <TabsTrigger value="eventos"><Boxes className="mr-1.5 h-4 w-4" />En eventos</TabsTrigger>
          <TabsTrigger value="novedades">
            <ClipboardList className="mr-1.5 h-4 w-4" />Novedades
            {resumen.novedadesAbiertas > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 text-[10px] text-amber-700 dark:text-amber-500">
                {resumen.novedadesAbiertas}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="observaciones">
            <ListTodo className="mr-1.5 h-4 w-4" />Observaciones
            {resumen.observacionesAbiertas > 0 && (
              <span className="ml-1.5 rounded-full bg-emerald-500/20 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                {resumen.observacionesAbiertas}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="movimientos"><History className="mr-1.5 h-4 w-4" />Movimientos</TabsTrigger>
          {mostrarValores && (
            <TabsTrigger value="valor"><Wrench className="mr-1.5 h-4 w-4" />Valor</TabsTrigger>
          )}
        </TabsList>

        {/* ---------------- inventario ---------------- */}
        <TabsContent value="inventario">
          <div className="mb-3 flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar por nombre, código o categoría…"
                     value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger className="w-[190px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas las categorías</SelectItem>
                {categorias.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={estado} onValueChange={setEstado}>
              <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todo</SelectItem>
                <SelectItem value="disponibles">Con unidades libres</SelectItem>
                <SelectItem value="en_evento">Algo en la calle</SelectItem>
                <SelectItem value="agotados">Sin nada libre</SelectItem>
                <SelectItem value="mantenimiento">En taller</SelectItem>
                <SelectItem value="revisar">Por revisar</SelectItem>
                <SelectItem value="sin_tag">Le falta tag RFID</SelectItem>
                <SelectItem value="sin_empezar">Sin ningún tag</SelectItem>
                <SelectItem value="con_tag">Ya tiene todos sus tags</SelectItem>
              </SelectContent>
            </Select>
            <Select value={orden} onValueChange={setOrden}>
              <SelectTrigger className="w-[185px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="categoria">Por categoría</SelectItem>
                <SelectItem value="nombre">Por nombre</SelectItem>
                <SelectItem value="falta_tag">Lo que más falta por etiquetar</SelectItem>
                {mostrarValores && (
                  <SelectItem value="valor_sin_tag">Lo que más vale sin etiquetar</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          {cargando ? (
            <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />Cargando la bodega…
            </div>
          ) : lista.length === 0 ? (
            <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
              No hay equipos que coincidan con el filtro.
            </CardContent></Card>
          ) : (
            <div className="mobile-scroll-container rounded-lg border border-border">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-muted/50">
                  <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="p-2">Código</th>
                    <th className="p-2">Elemento</th>
                    <th className="p-2">Categoría</th>
                    <th className="p-2 text-right">Total</th>
                    <th className="p-2 text-right">Libre</th>
                    <th className="p-2 text-right">Afuera</th>
                    <th className="p-2">Estado</th>
                    <th className="p-2">Tag RFID</th>
                    {mostrarValores && <th className="p-2 text-right">Valor</th>}
                    <th className="p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((a) => (
                    <tr key={a.id} className="border-t border-border hover:bg-accent/40">
                      <td className="p-2 font-mono text-xs">{a.codigo}</td>
                      <td className="p-2">
                        <button className="text-left hover:underline" onClick={() => setEditando(a)}>
                          {a.elemento}
                        </button>
                        {a.revisar && (
                          <span title={a.revisar_motivo || ""}>
                            <AlertTriangle className="ml-1.5 inline h-3.5 w-3.5 text-amber-600" />
                          </span>
                        )}
                      </td>
                      <td className="p-2 text-xs text-muted-foreground">{a.categoria}</td>
                      <td className="p-2 text-right tabular-nums">{a.cantidad_total}</td>
                      <td className="p-2 text-right font-semibold tabular-nums">{a.disponible}</td>
                      <td className="p-2 text-right tabular-nums text-muted-foreground">{a.en_evento || "—"}</td>
                      <td className="p-2">{badgeEstado(a)}</td>
                      <td className="p-2">{celdaTag(a)}</td>
                      {mostrarValores && (
                        <td className="p-2 text-right text-xs tabular-nums text-muted-foreground">
                          {pesos(Number(a.precio_unitario ?? 0) * a.cantidad_total)}
                        </td>
                      )}
                      <td className="p-2">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" className="h-7 px-2"
                                  disabled={a.disponible <= 0}
                                  onClick={() => setMovDe({ activo: a, tipo: "salida" })}>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2"
                                  disabled={a.en_evento <= 0}
                                  onClick={() => setMovDe({ activo: a, tipo: "entrada" })}>
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2"
                                  title={(etiquetadoPorActivo.get(a.id)?.sin_etiquetar ?? a.cantidad_total) > 0
                                    ? "Asignar tags RFID a este equipo"
                                    : "Ver las piezas etiquetadas"}
                                  onClick={() => {
                                    const e = etiquetadoPorActivo.get(a.id);
                                    if (!e) return;
                                    if (e.sin_etiquetar > 0) { setEnrolando(e); return; }
                                    setSoloRenglon({ activoId: a.id, elemento: a.elemento });
                                    setTab("piezas");
                                  }}>
                            <Tag className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2"
                                  title="Reportar novedad"
                                  onClick={() => setNovedadDe(a)}>
                            <AlertTriangle className={cn("h-3.5 w-3.5",
                              (abiertasPorActivo.get(a.id) || 0) > 0 && "text-amber-600 dark:text-amber-500")} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            {numero(lista.length)} renglón(es). La flecha hacia arriba saca de bodega, la de abajo
            devuelve, y la etiqueta asigna tags RFID a las unidades del renglón.
          </p>
        </TabsContent>

        {/* ---------------- portal rfid ---------------- */}
        <TabsContent value="portal">
          <PortalRfid
            unidades={unidades}
            proyectos={projects}
            precioPorActivo={precioPorActivo}
            puedeVerValores={mostrarValores}
            escucharPortal={escucharPortal}
            onMover={moverPorEpc}
            onConsultar={consultar}
            onNovedad={guardarNovedad}
            onTerminar={recargarTodo}
          />
        </TabsContent>


        {/* ---------------- piezas ---------------- */}
        <TabsContent value="piezas">
          <PanelUnidades
            unidades={unidades}
            categorias={categorias}
            cargando={cargandoRfid}
            filtroInicial={soloRenglon}
            onLimpiarFiltro={() => setSoloRenglon(null)}
            onRetirar={retirarUnidad}
            onReactivar={reactivarUnidad}
            historial={historialUnidad}
          />
        </TabsContent>

        {/* ---------------- en eventos ---------------- */}
        <TabsContent value="eventos">
          {porEvento.length === 0 ? (
            <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
              No hay nada fuera de bodega ahora mismo.
            </CardContent></Card>
          ) : (
            <div className="space-y-3">
              {porEvento.map((g) => (
                <Card key={g.nombre}>
                  <CardContent className="p-3">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <p className="font-semibold">{g.nombre}</p>
                      <span className="text-xs text-muted-foreground">{numero(g.total)} unidad(es)</span>
                    </div>
                    <ul className="space-y-1">
                      {g.piezas.map(({ a, n }) => (
                        <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate">
                            <span className="font-mono text-xs text-muted-foreground">{a.codigo}</span>{" "}
                            {a.elemento}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums">{n}</span>
                            <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]"
                                    onClick={() => setMovDe({ activo: a, tipo: "entrada" })}>
                              Devolver
                            </Button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ---------------- movimientos ---------------- */}
        <TabsContent value="novedades">
          <PanelNovedades
            novedades={novedadesDeEquipo}
            activos={activos}
            firmarFotos={firmarFotos}
            onResolver={resolverNovedad}
          />
        </TabsContent>

        <TabsContent value="observaciones">
          <PanelObservaciones
            observaciones={observacionesGenerales}
            puedeVerValores={mostrarValores}
            firmarFotos={firmarFotos}
            onResolver={resolverNovedad}
            onNueva={() => setObservacionAbierta(true)}
          />
        </TabsContent>

        <TabsContent value="movimientos">
          <div className="mobile-scroll-container rounded-lg border border-border">
            <table className="w-full min-w-[700px] text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="p-2">Fecha</th>
                  <th className="p-2">Movimiento</th>
                  <th className="p-2">Equipo</th>
                  <th className="p-2 text-right">Cant.</th>
                  <th className="p-2">Evento</th>
                  <th className="p-2">Quién</th>
                </tr>
              </thead>
              <tbody>
                {movimientos.map((m) => {
                  const a = activos.find((x) => x.id === m.activo_id);
                  return (
                    <tr key={m.id} className="border-t border-border">
                      <td className="p-2 whitespace-nowrap text-xs text-muted-foreground">
                        {new Date(m.fecha).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" })}
                      </td>
                      <td className="p-2">
                        <Badge variant="outline" className={cn(
                          m.tipo === "salida" && "border-amber-500/40 text-amber-700 dark:text-amber-500",
                          m.tipo === "entrada" && "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                        )}>
                          {m.tipo}
                        </Badge>
                      </td>
                      <td className="p-2">{a?.elemento || "—"}</td>
                      <td className="p-2 text-right tabular-nums">{m.cantidad}</td>
                      <td className="p-2 text-xs">{m.evento_nombre || "—"}</td>
                      <td className="p-2 text-xs text-muted-foreground">{m.responsable_nombre}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {movimientos.length === 0 && (
            <p className="p-8 text-center text-sm text-muted-foreground">Todavía no hay movimientos.</p>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            Los últimos 400 movimientos. Un movimiento no se edita ni se borra: si hubo un error,
            se corrige con el movimiento contrario, y así el historial dice lo que de verdad pasó.
          </p>
        </TabsContent>

        {/* ---------------- valor ---------------- */}
        {mostrarValores && (
        <TabsContent value="valor">
          <div className="mobile-scroll-container rounded-lg border border-border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="p-2">Categoría</th>
                  <th className="p-2 text-right">Unidades</th>
                  <th className="p-2">Valor de compra</th>
                  <th className="p-2 text-right">Valor de mercado</th>
                  <th className="p-2 text-right">Depreciación</th>
                </tr>
              </thead>
              <tbody>
                {valorPorCategoria.filas.map((f) => (
                  <tr key={f.cat} className="border-t border-border">
                    <td className="p-2 font-medium">{f.cat}</td>
                    <td className="p-2 text-right tabular-nums">{numero(f.n)}</td>
                    <td className="p-2">
                      {/* Una sola barra, un solo tono: aqui el color no
                          identifica nada, solo dice cuanto. */}
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-sm bg-muted">
                          <div className="h-full rounded-sm bg-primary"
                               style={{ width: `${Math.max(2, (f.compra / valorPorCategoria.tope) * 100)}%` }} />
                        </div>
                        <span className="w-32 shrink-0 text-right text-xs tabular-nums">{pesos(f.compra)}</span>
                      </div>
                    </td>
                    <td className="p-2 text-right text-xs tabular-nums">{pesos(f.mercado)}</td>
                    <td className="p-2 text-right text-xs tabular-nums text-muted-foreground">{pesos(f.dep)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border font-semibold">
                  <td className="p-2">Total</td>
                  <td className="p-2 text-right tabular-nums">{numero(resumen.unidades)}</td>
                  <td className="p-2 text-right tabular-nums">{pesos(resumen.valorCompra)}</td>
                  <td className="p-2 text-right tabular-nums">{pesos(resumen.valorMercado)}</td>
                  <td className="p-2 text-right tabular-nums">{pesos(resumen.depreciacion)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            El valor de compra se calcula como precio unitario × cantidad. El de mercado y la
            depreciación son los que venían del avalúo: son una estimación gerencial, no un avalúo
            formal.
          </p>
        </TabsContent>
        )}
      </Tabs>

      <MovimientoDialog
        activo={movDe?.activo ?? null}
        tipo={movDe?.tipo ?? "salida"}
        proyectos={projects}
        abierto={!!movDe}
        onCerrar={() => setMovDe(null)}
        onGuardar={registrarMovimiento}
      />
      <NovedadDialog
        activo={novedadDe}
        proyectos={projects}
        abierto={!!novedadDe}
        onCerrar={() => setNovedadDe(null)}
        onGuardar={guardarNovedad}
      />

      <ObservacionDialog
        abierto={observacionAbierta}
        puedeVerValores={mostrarValores}
        onCerrar={() => setObservacionAbierta(false)}
        onGuardar={guardarNovedad}
      />

      <EscanerBodega
        activos={activos}
        proyectos={projects}
        abierto={escaneando}
        onCerrar={() => setEscaneando(false)}
        onGuardar={registrarMovimiento}
        onTerminar={recargarTodo}
      />

      <EnrolarDialog
        renglon={renglonEnrolando}
        unidadesDelRenglon={unidadesDelRenglon}
        codigosUsados={codigosUsados}
        antimetalLibres={antimetalLibres}
        abierto={!!enrolando}
        onCerrar={() => setEnrolando(null)}
        onEnrolar={enrolarYRecordar}
        onRetirar={retirarUnidad}
        onVerPiezas={(r) => {
          setEnrolando(null);
          setSoloRenglon({ activoId: r.activo_id, elemento: r.elemento });
          setTab("piezas");
        }}
      />

      <ActivoDialog
        puedeVerValores={mostrarValores}
        activo={editando}
        categorias={categorias}
        abierto={!!editando || creando}
        onCerrar={() => { setEditando(null); setCreando(false); }}
        onGuardar={guardarActivoYRecargar}
      />
    </Layout>
  );
}
