import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Search, Loader2, Magnet, FileText, History, Trash2, RotateCcw, X,
} from "lucide-react";
import { Unidad } from "@/hooks/useBodegaRfid";
import { cn } from "@/lib/utils";

/**
 * El inventario pieza por pieza.
 *
 * La pestaña Inventario responde "de los pares LED, cuantos hay libres". Esta
 * responde "y donde esta el par LED numero 7". Son preguntas distintas y las
 * dos hacen falta: la primera para cotizar, la segunda cuando una pieza no
 * vuelve y hay que saber con quien salio.
 *
 * El estado de cada pieza no esta guardado en ninguna parte: lo calcula la
 * vista a partir de su ultimo movimiento. Por eso aqui no hay forma de
 * "corregir" el estado a mano, y es a proposito: se corrige moviendo la
 * pieza, no editando un campo.
 */

const numero = (v: number) => new Intl.NumberFormat("es-CO").format(v || 0);

const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" }) : "—";

interface Props {
  unidades: Unidad[];
  categorias: string[];
  cargando: boolean;
  /** Cuando se llega desde la lista de etiquetado, ya filtrado por renglón. */
  filtroInicial?: { activoId: string; elemento: string } | null;
  onLimpiarFiltro: () => void;
  onRetirar: (id: string, motivo: string) => Promise<boolean>;
  onReactivar: (id: string) => Promise<boolean>;
  historial: (unidadId: string) => Promise<Record<string, unknown>[]>;
}

export function PanelUnidades({
  unidades, categorias, cargando, filtroInicial,
  onLimpiarFiltro, onRetirar, onReactivar, historial,
}: Props) {
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("todas");
  const [estado, setEstado] = useState("activas");
  const [viendo, setViendo] = useState<Unidad | null>(null);
  const [movs, setMovs] = useState<Record<string, unknown>[] | null>(null);

  useEffect(() => {
    if (!viendo) { setMovs(null); return; }
    setMovs(null);
    void historial(viendo.id).then(setMovs);
  }, [historial, viendo]);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return unidades.filter((u) => {
      if (filtroInicial && u.activo_id !== filtroInicial.activoId) return false;
      if (categoria !== "todas" && u.categoria !== categoria) return false;
      if (estado === "activas" && u.retirada) return false;
      if (estado === "en_bodega" && u.estado !== "en_bodega") return false;
      if (estado === "en_evento" && u.estado !== "en_evento") return false;
      if (estado === "retiradas" && !u.retirada) return false;
      if (estado === "antimetal" && u.tipo_tag !== "antimetal") return false;
      if (!t) return true;
      return (
        u.elemento.toLowerCase().includes(t) ||
        u.epc.toLowerCase().includes(t) ||
        (u.codigo_interno || "").toLowerCase().includes(t) ||
        u.activo_codigo.toLowerCase().includes(t) ||
        u.categoria.toLowerCase().includes(t)
      );
    });
  }, [busca, categoria, estado, filtroInicial, unidades]);

  const insignia = (u: Unidad) => {
    if (u.retirada) return <Badge variant="outline" className="text-muted-foreground">retirada</Badge>;
    if (u.estado === "en_evento")
      return <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-500">afuera</Badge>;
    return <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400">en bodega</Badge>;
  };

  return (
    <div>
      {filtroInicial && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-md border border-primary/30 bg-accent/40 px-3 py-2 text-sm">
          <span className="min-w-0 truncate">
            Viendo solo las piezas de <span className="font-medium">{filtroInicial.elemento}</span>
          </span>
          <Button size="sm" variant="ghost" className="h-7" onClick={onLimpiarFiltro}>
            <X className="mr-1 h-3.5 w-3.5" />Ver todas
          </Button>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Buscar por equipo, tag o código impreso…"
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
            <SelectItem value="activas">Activas</SelectItem>
            <SelectItem value="en_bodega">En bodega</SelectItem>
            <SelectItem value="en_evento">Afuera</SelectItem>
            <SelectItem value="antimetal">Con antimetal</SelectItem>
            <SelectItem value="retiradas">Retiradas</SelectItem>
            <SelectItem value="todas">Todas</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {cargando ? (
        <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />Cargando las piezas…
        </div>
      ) : lista.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
          {unidades.length === 0
            ? "Todavía no hay piezas etiquetadas. Empieza en la pestaña Etiquetas."
            : "No hay piezas que coincidan con el filtro."}
        </CardContent></Card>
      ) : (
        <div className="mobile-scroll-container rounded-lg border border-border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="p-2">Código impreso</th>
                <th className="p-2">Equipo</th>
                <th className="p-2">Tag</th>
                <th className="p-2">Estado</th>
                <th className="p-2">Dónde / último movimiento</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.id} className={cn("border-t border-border hover:bg-accent/40",
                                             u.retirada && "opacity-60")}>
                  <td className="p-2 font-mono text-xs">{u.codigo_interno || "—"}</td>
                  <td className="p-2">
                    <button className="text-left hover:underline" onClick={() => setViendo(u)}>
                      {u.elemento}
                    </button>
                    <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                      {u.activo_codigo}
                    </span>
                  </td>
                  <td className="p-2">
                    <span className="flex items-center gap-1.5">
                      {u.tipo_tag === "antimetal"
                        ? <Magnet className="h-3.5 w-3.5 text-muted-foreground" />
                        : <FileText className="h-3.5 w-3.5 text-muted-foreground" />}
                      <span className="font-mono text-[11px] text-muted-foreground">
                        …{u.epc.slice(-10)}
                      </span>
                    </span>
                  </td>
                  <td className="p-2">{insignia(u)}</td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {u.estado === "en_evento" ? (
                      <>
                        <span className="text-foreground">{u.ultimo_evento || "sin evento"}</span>
                        <span className="block">
                          salió {fecha(u.ultimo_movimiento)}
                          {u.ultimo_responsable ? ` · ${u.ultimo_responsable}` : ""}
                        </span>
                      </>
                    ) : u.ultimo_movimiento ? (
                      <>volvió {fecha(u.ultimo_movimiento)}</>
                    ) : (
                      <>{u.ubicacion || "sin movimientos todavía"}</>
                    )}
                  </td>
                  <td className="p-2">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" className="h-7 px-2"
                              title="Hoja de vida" onClick={() => setViendo(u)}>
                        <History className="h-3.5 w-3.5" />
                      </Button>
                      {u.retirada ? (
                        <Button size="sm" variant="outline" className="h-7 px-2"
                                title="Volver a poner en servicio"
                                onClick={() => void onReactivar(u.id)}>
                          <RotateCcw className="h-3.5 w-3.5" />
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" className="h-7 px-2"
                                title="Retirar el tag"
                                disabled={u.estado === "en_evento"}
                                onClick={() => void onRetirar(u.id, "Tag retirado desde el panel")}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-2 text-[11px] text-muted-foreground">
        {numero(lista.length)} pieza(s). El estado sale del último movimiento de cada una, no de un
        campo editable: una pieza que figura afuera y ya está en bodega se arregla recibiéndola en
        el portal, no cambiándole el estado.
      </p>

      {/* hoja de vida */}
      <Dialog open={!!viendo} onOpenChange={(v) => !v && setViendo(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{viendo?.elemento}</DialogTitle>
            <DialogDescription className="text-left">
              {viendo?.codigo_interno && (
                <span className="font-mono">{viendo.codigo_interno}</span>
              )}
              {viendo && <span className="ml-1.5 font-mono text-xs">· {viendo.epc}</span>}
            </DialogDescription>
          </DialogHeader>

          {viendo && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                <p className="text-muted-foreground">Estado</p>
                <div>{insignia(viendo)}</div>
                <p className="text-muted-foreground">Tipo de tag</p>
                <p>{viendo.tipo_tag === "antimetal" ? "Tira antimetálica" : "Etiqueta de papel"}</p>
                <p className="text-muted-foreground">Ubicación</p>
                <p>{viendo.ubicacion || "—"}</p>
                <p className="text-muted-foreground">Etiquetada por</p>
                <p>{viendo.enrolada_por_nombre}</p>
                <p className="text-muted-foreground">Etiquetada el</p>
                <p>{fecha(viendo.created_at)}</p>
              </div>

              {viendo.retirada && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[13px]">
                  <span className="font-semibold">Retirada: </span>
                  {viendo.retirada_motivo || "sin motivo anotado"}
                </p>
              )}

              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Hoja de vida
                </p>
                {movs === null ? (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />Leyendo…
                  </p>
                ) : movs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Esta pieza no ha salido nunca desde que tiene tag.
                  </p>
                ) : (
                  <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
                    {movs.map((m, i) => (
                      <li key={String(m.id ?? i)} className="px-2 py-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="outline" className={cn("text-[10px]",
                            m.tipo === "salida" && "border-amber-500/40 text-amber-700 dark:text-amber-500",
                            m.tipo === "entrada" && "border-emerald-500/40 text-emerald-700 dark:text-emerald-400")}>
                            {String(m.tipo)}
                          </Badge>
                          <span className="text-muted-foreground">
                            {fecha(String(m.fecha ?? ""))}
                          </span>
                        </div>
                        <span className="mt-0.5 block text-muted-foreground">
                          {String(m.evento_nombre ?? "sin evento")} · {String(m.responsable_nombre ?? "—")}
                          {m.origen === "manual" && " · confirmado a mano"}
                          {m.origen === "rfid_portal" && " · leído en la puerta"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
