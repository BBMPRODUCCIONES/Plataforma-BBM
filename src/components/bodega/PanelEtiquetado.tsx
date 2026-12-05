import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Search, Loader2, Tag, Magnet, ArrowUpRight, Check } from "lucide-react";
import { Etiquetado, Unidad } from "@/hooks/useBodegaRfid";
import { cn } from "@/lib/utils";

/**
 * La lista de trabajo de quien esta pegando tags.
 *
 * Hay 1.151 renglones y unas 300 etiquetas: no alcanza, y eso no es un
 * problema a resolver sino la condicion con la que hay que trabajar. Asi que
 * esta pantalla no pregunta "ya etiquetamos todo" -- la respuesta va a ser no
 * durante meses -- sino "de lo que mas vale, que falta".
 *
 * Por eso el orden por omision es por valor de lo que falta, y no alfabetico:
 * la primera fila de la lista es la siguiente pieza que conviene etiquetar.
 * Para quien no ve cifras el orden cae a "lo que mas unidades le faltan", que
 * es la mejor aproximacion sin ver precios.
 */

const pesos = (v: number) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(v || 0);
const numero = (v: number) => new Intl.NumberFormat("es-CO").format(v || 0);

interface Props {
  etiquetado: Etiquetado[];
  unidades: Unidad[];
  categorias: string[];
  cargando: boolean;
  puedeVerValores: boolean;
  /**
   * Los renglones que se tocaron en esta sesion de etiquetado.
   *
   * Sin esto, el renglon al que le acabas de poner el ultimo tag deja de
   * cumplir el filtro "falta algo por etiquetar" y se sale solo de la lista.
   * Etiquetando en serie eso es lo peor que puede pasar: la fila se desvanece
   * justo despues de tocarla, se pierde el punto donde ibas, y no queda
   * ninguna senal de que funciono. Asi que lo que completas se queda a la
   * vista hasta que recargues.
   */
  tocadosEnLaSesion: Set<string>;
  onEtiquetar: (renglon: Etiquetado) => void;
  onVerUnidades: (renglon: Etiquetado) => void;
}

type Orden = "prioridad" | "faltan" | "nombre";

export function PanelEtiquetado({
  etiquetado, unidades, categorias, cargando, puedeVerValores,
  tocadosEnLaSesion, onEtiquetar, onVerUnidades,
}: Props) {
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("todas");
  const [avance, setAvance] = useState("pendientes");
  const [orden, setOrden] = useState<Orden>("prioridad");

  /** Cuantas unidades de cada renglon estan en la calle ahora mismo. */
  const afueraPorRenglon = useMemo(() => {
    const m = new Map<string, number>();
    unidades.forEach((u) => {
      if (u.estado !== "en_evento") return;
      m.set(u.activo_id, (m.get(u.activo_id) || 0) + 1);
    });
    return m;
  }, [unidades]);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const filas = etiquetado.filter((e) => {
      if (categoria !== "todas" && e.categoria !== categoria) return false;
      // El que acabas de completar se queda, aunque ya no "falte".
      if (avance === "pendientes" && e.sin_etiquetar <= 0 && !tocadosEnLaSesion.has(e.activo_id))
        return false;
      if (avance === "empezados" && !(e.etiquetadas > 0 && e.sin_etiquetar > 0)) return false;
      if (avance === "completos" && e.sin_etiquetar > 0) return false;
      if (avance === "sin_empezar" && e.etiquetadas > 0) return false;
      if (!t) return true;
      return (
        e.elemento.toLowerCase().includes(t) ||
        e.codigo.toLowerCase().includes(t) ||
        e.categoria.toLowerCase().includes(t)
      );
    });

    const porNombre = (x: Etiquetado, y: Etiquetado) =>
      x.elemento.localeCompare(y.elemento, "es");

    if (orden === "nombre") return filas.sort(porNombre);
    if (orden === "faltan") return filas.sort((x, y) => y.sin_etiquetar - x.sin_etiquetar || porNombre(x, y));
    // prioridad: lo que mas vale de lo que falta. Sin permiso de ver cifras
    // todos los valores llegan en null y el criterio cae solo a las unidades.
    return filas.sort(
      (x, y) =>
        Number(y.valor_sin_etiquetar ?? 0) - Number(x.valor_sin_etiquetar ?? 0) ||
        y.sin_etiquetar - x.sin_etiquetar ||
        porNombre(x, y)
    );
  }, [avance, busca, categoria, etiquetado, orden, tocadosEnLaSesion]);

  /** Cuantos de los visibles son renglones completados en esta sesion. */
  const completadosVisibles = lista.filter(
    (e) => e.sin_etiquetar === 0 && tocadosEnLaSesion.has(e.activo_id)
  ).length;

  return (
    <div>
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
        <Select value={avance} onValueChange={setAvance}>
          <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pendientes">Falta algo por etiquetar</SelectItem>
            <SelectItem value="sin_empezar">Sin empezar</SelectItem>
            <SelectItem value="empezados">A medias</SelectItem>
            <SelectItem value="completos">Ya completos</SelectItem>
            <SelectItem value="todos">Todo</SelectItem>
          </SelectContent>
        </Select>
        <Select value={orden} onValueChange={(v) => setOrden(v as Orden)}>
          <SelectTrigger className="w-[175px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="prioridad">
              {puedeVerValores ? "Lo que más vale" : "Lo más urgente"}
            </SelectItem>
            <SelectItem value="faltan">Lo que más falta</SelectItem>
            <SelectItem value="nombre">Por nombre</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {cargando ? (
        <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />Cargando el etiquetado…
        </div>
      ) : lista.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
          No hay renglones que coincidan con el filtro.
        </CardContent></Card>
      ) : (
        <div className="mobile-scroll-container rounded-lg border border-border">
          <table className="w-full min-w-[800px] text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="p-2">Código</th>
                <th className="p-2">Elemento</th>
                <th className="p-2">Categoría</th>
                <th className="p-2 text-right">Unidades</th>
                <th className="p-2">Etiquetado</th>
                <th className="p-2 text-right">Faltan</th>
                {puedeVerValores && <th className="p-2 text-right">Valor sin tag</th>}
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {lista.map((e) => {
                const avanceP = e.cantidad_total > 0 ? (e.etiquetadas / e.cantidad_total) * 100 : 0;
                const afuera = afueraPorRenglon.get(e.activo_id) || 0;
                return (
                  <tr key={e.activo_id} className="border-t border-border hover:bg-accent/40">
                    <td className="p-2 font-mono text-xs">{e.codigo}</td>
                    <td className="p-2">
                      <button className="text-left hover:underline"
                              onClick={() => onVerUnidades(e)}>
                        {e.elemento}
                      </button>
                      {e.con_antimetal > 0 && (
                        <span title={`${e.con_antimetal} con tira antimetálica`}>
                          <Magnet className="ml-1.5 inline h-3 w-3 text-muted-foreground" />
                        </span>
                      )}
                      {afuera > 0 && (
                        <span className="ml-1.5 text-[11px] text-amber-600 dark:text-amber-500">
                          {afuera} afuera
                        </span>
                      )}
                    </td>
                    <td className="p-2 text-xs text-muted-foreground">{e.categoria}</td>
                    <td className="p-2 text-right tabular-nums">{e.cantidad_total}</td>
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 shrink-0 overflow-hidden rounded-sm bg-muted">
                          <div className={cn("h-full rounded-sm",
                                            e.sin_etiquetar === 0 ? "bg-emerald-500" : "bg-primary")}
                               style={{ width: `${Math.min(100, avanceP)}%` }} />
                        </div>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {e.etiquetadas}/{e.cantidad_total}
                        </span>
                      </div>
                    </td>
                    <td className={cn("p-2 text-right font-semibold tabular-nums",
                                      e.sin_etiquetar === 0 && "text-emerald-600 dark:text-emerald-400")}>
                      {e.sin_etiquetar || "—"}
                    </td>
                    {puedeVerValores && (
                      <td className="p-2 text-right text-xs tabular-nums text-muted-foreground">
                        {e.valor_sin_etiquetar ? pesos(Number(e.valor_sin_etiquetar)) : "—"}
                      </td>
                    )}
                    <td className="p-2">
                      <div className="flex justify-end">
                        {e.sin_etiquetar > 0 ? (
                          <Button size="sm" variant="outline" className="h-7"
                                  onClick={() => onEtiquetar(e)}>
                            <Tag className="mr-1.5 h-3.5 w-3.5" />Etiquetar
                          </Button>
                        ) : (
                          // Completo no es un callejon sin salida: la pregunta
                          // inmediata despues de poner el ultimo tag es "y
                          // donde quedo", asi que la insignia lleva alli.
                          <Button size="sm" variant="outline"
                                  className="h-7 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                                  onClick={() => onVerUnidades(e)}>
                            <Check className="mr-1.5 h-3.5 w-3.5" />
                            {tocadosEnLaSesion.has(e.activo_id) ? "Listo · ver pieza" : "Ver piezas"}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2 space-y-1">
        {completadosVisibles > 0 && (
          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
            {completadosVisibles} renglón(es) que acabas de completar siguen en la lista a
            propósito, para que no se te pierda el punto donde ibas. Al recargar salen de aquí y
            quedan en Piezas.
          </p>
        )}
        <p className="text-[11px] text-muted-foreground">
          {numero(lista.length)} renglón(es).{" "}
          {puedeVerValores
            ? "El orden por omisión pone arriba lo que más vale de lo que todavía no tiene tag."
            : "El orden por omisión pone arriba los renglones a los que más unidades les faltan."}
        </p>
        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <ArrowUpRight className="mt-0.5 h-3 w-3 shrink-0" />
          Antes de etiquetar un lote grande, prueba 5 piezas y pásalas por el portal. En metal el
          tag de papel casi no lee, y es mejor descubrirlo con 5 que con 300.
        </p>
      </div>
    </div>
  );
}
