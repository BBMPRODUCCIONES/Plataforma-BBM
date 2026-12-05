import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Check, X, Loader2, Tag, Magnet, FileText, Trash2, Pause, Play, Boxes,
} from "lucide-react";
import {
  Etiquetado, NuevaUnidad, TipoTag, Unidad,
  normalizarEpc, sugerirCodigoInterno,
} from "@/hooks/useBodegaRfid";
import { pitar } from "./pitar";
import { useFiltroDeRepetidos } from "./lectorContinuo";
import { cn } from "@/lib/utils";

/**
 * Asignar tags a las unidades de un renglon.
 *
 * Esto es la mesa de enrolamiento: el lector de escritorio USB se comporta
 * como un teclado -- teclea el EPC muy rapido y manda un Enter -- asi que
 * aqui no hay driver ni permisos, solo un campo enfocado que recoge lo que
 * llegue. Lo mismo sirve para teclear el codigo a mano si el tag ya venia
 * impreso.
 *
 * El flujo es de a uno y seguido: se abre un renglon, se pegan y disparan sus
 * unidades una tras otra, y el dialogo lleva la cuenta. Nadie tiene que
 * volver a la lista entre tag y tag, porque etiquetar 10 pares LED son 10
 * disparos, no 10 formularios.
 */

interface Props {
  renglon: Etiquetado | null;
  /** Las unidades que ya tiene este renglon, para mostrarlas y no repetir. */
  unidadesDelRenglon: Unidad[];
  codigosUsados: Set<string>;
  /** De las 10 tiras antimetalicas compradas, cuantas quedan sin usar. */
  antimetalLibres: number;
  abierto: boolean;
  onCerrar: () => void;
  onEnrolar: (datos: NuevaUnidad) => Promise<boolean>;
  onRetirar: (id: string, motivo: string) => Promise<boolean>;
  /** Lleva a ver las piezas del renglon. La pregunta que sigue a un tag
   *  puesto siempre es la misma: y donde quedo. */
  onVerPiezas: (renglon: Etiquetado) => void;
}

/** Un EPC de fabrica Gen2 son 24 caracteres hex. Cualquier otra cosa se avisa. */
const pareceEpcDeFabrica = (epc: string) => /^[0-9A-F]{16,32}$/.test(epc) && epc.length % 4 === 0;

export function EnrolarDialog({
  renglon, unidadesDelRenglon, codigosUsados, antimetalLibres,
  abierto, onCerrar, onEnrolar, onRetirar, onVerPiezas,
}: Props) {
  const [tipoTag, setTipoTag] = useState<TipoTag>("papel");
  const [ubicacion, setUbicacion] = useState("");
  const [codigo, setCodigo] = useState("");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string; pie?: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [puestas, setPuestas] = useState<{ id: string; epc: string; codigo: string }[]>([]);
  /**
   * El lector de escritorio lee en continuo: mientras un tag esté sobre la
   * mesa sigue tecleándolo. Con la pausa se puede acomodar la pieza
   * siguiente, pegarle la etiqueta y volver sin que entre nada por error.
   */
  const [pausado, setPausado] = useState(false);

  const campoRef = useRef<HTMLInputElement>(null);
  const { esRepetido, olvidar } = useFiltroDeRepetidos();

  // El codigo interno se sugiere solo y se puede corregir. Se recalcula cuando
  // cambia el renglon o cuando ya se uso el anterior, para que el consecutivo
  // no se repita dentro de la misma tanda.
  const sugerido = useMemo(() => {
    if (!renglon) return "";
    return sugerirCodigoInterno(renglon.categoria, codigosUsados);
  }, [codigosUsados, renglon]);

  useEffect(() => {
    setCodigo(sugerido);
  }, [sugerido]);

  useEffect(() => {
    if (!abierto) {
      setPuestas([]); setAviso(null); setTipoTag("papel"); setUbicacion("");
      setPausado(false); olvidar();
      return;
    }
    setUbicacion(renglon?.ubicacion || "");
    const t = setTimeout(() => campoRef.current?.focus(), 150);
    return () => clearTimeout(t);
  }, [abierto, olvidar, renglon]);

  // El lector escribe donde este el cursor: hay que recuperar el foco si se
  // perdio por un clic en cualquier parte del dialogo.
  useEffect(() => {
    if (!abierto) return;
    const t = setInterval(() => {
      const act = document.activeElement;
      const enUnCampo = act instanceof HTMLInputElement || act instanceof HTMLTextAreaElement;
      if (!enUnCampo) campoRef.current?.focus();
    }, 800);
    return () => clearInterval(t);
  }, [abierto]);

  // La cuenta sale de renglon, que llega recargado despues de cada tag. La
  // lista de puestas es solo la bitacora de esta tanda: sumarla aqui contaria
  // doble cada pieza.
  const faltan = renglon ? Math.max(renglon.cantidad_total - renglon.etiquetadas, 0) : 0;

  const procesar = useCallback(
    async (crudo: string) => {
      if (!renglon) return;
      const epc = normalizarEpc(crudo);
      if (!epc) return;
      if (pausado) return;
      // El mismo tag quieto frente al lector llega muchas veces por segundo.
      // Eso no es un segundo tag: es el mismo, y se descarta sin ruido.
      if (esRepetido(epc)) return;

      if (epc.length < 6) {
        setAviso({ ok: false, texto: `"${epc}" es muy corto para ser un tag` });
        pitar(false);
        return;
      }
      if (faltan <= 0) {
        setAviso({
          ok: false,
          texto: `Ya están etiquetadas las ${renglon.cantidad_total} unidades de este renglón`,
          pie: "Si de verdad hay otra pieza, primero sube la cantidad del renglón en Inventario.",
        });
        pitar(false);
        return;
      }

      const codigoFinal = codigo.trim().toUpperCase() || sugerido;

      setOcupado(true);
      const ok = await onEnrolar({
        activo_id: renglon.activo_id,
        epc,
        codigo_interno: codigoFinal,
        tipo_tag: tipoTag,
        ubicacion: ubicacion.trim() || null,
      });
      setOcupado(false);

      if (ok) {
        setPuestas((l) => [{ id: epc, epc, codigo: codigoFinal }, ...l]);
        setAviso({
          ok: true,
          texto: `${codigoFinal} · ${epc.slice(-10)}`,
          pie: pareceEpcDeFabrica(epc)
            ? undefined
            : "Ese código no parece un EPC de fábrica. Si lo escribiste a mano está bien; si salió del lector, revisa la configuración.",
        });
        pitar(true);
      } else {
        setAviso({ ok: false, texto: `No se pudo asignar ${epc.slice(-10)}` });
        pitar(false);
      }
      campoRef.current?.focus();
    },
    [codigo, esRepetido, faltan, onEnrolar, pausado, renglon, sugerido, tipoTag, ubicacion]
  );

  if (!renglon) return null;

  const hechas = renglon.etiquetadas;
  const avance = renglon.cantidad_total > 0 ? (hechas / renglon.cantidad_total) * 100 : 0;
  /** Las que ya estaban antes de esta tanda, para no listarlas dos veces. */
  const epcsDeLaTanda = new Set(puestas.map((p) => p.epc));

  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Tag className="h-4 w-4" />
            Etiquetar {renglon.elemento}
          </DialogTitle>
          <DialogDescription className="text-left">
            Pega el tag en la pieza y pásalo por el lector de escritorio. Un disparo, una pieza.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* avance del renglon */}
          <div>
            <div className="mb-1 flex items-baseline justify-between text-sm">
              <span className="font-mono text-xs text-muted-foreground">{renglon.codigo}</span>
              <span className="tabular-nums">
                {hechas} de {renglon.cantidad_total} etiquetadas
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-sm bg-muted">
              <div className="h-full rounded-sm bg-primary transition-all"
                   style={{ width: `${Math.min(100, avance)}%` }} />
            </div>
          </div>

          {/* tipo de tag */}
          <div>
            <Label>¿Qué etiqueta le estás poniendo?</Label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Button variant={tipoTag === "papel" ? "default" : "outline"} size="sm"
                      onClick={() => setTipoTag("papel")}>
                <FileText className="mr-1.5 h-4 w-4" />Papel
              </Button>
              <Button variant={tipoTag === "antimetal" ? "default" : "outline"} size="sm"
                      disabled={antimetalLibres <= 0 && tipoTag !== "antimetal"}
                      onClick={() => setTipoTag("antimetal")}>
                <Magnet className="mr-1.5 h-4 w-4" />
                Antimetal ({antimetalLibres})
              </Button>
            </div>
            {tipoTag === "papel" ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Sobre metal el papel casi no lee. Si esta pieza es un case, un bafle o estructura,
                sepáralo con 5–10 mm de espuma o usa una tira antimetálica.
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-500">
                Solo hay 10 tiras antimetálicas. Gástalas en lo que más vale, no en lo más grande.
              </p>
            )}
          </div>

          {/* codigo interno y ubicacion */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="cod-int">Código a imprimir</Label>
              <Input id="cod-int" value={codigo} onChange={(e) => setCodigo(e.target.value)}
                     className="font-mono text-sm" />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Va impreso al lado del tag. Es lo que se busca con los ojos cuando el lector falla.
              </p>
            </div>
            <div>
              <Label htmlFor="ubi">Ubicación en bodega</Label>
              <Input id="ubi" value={ubicacion} onChange={(e) => setUbicacion(e.target.value)}
                     placeholder="Estante, rack, zona…" />
            </div>
          </div>

          {/* el disparo */}
          <div>
            <div className="flex items-baseline justify-between">
              <Label htmlFor="epc">Tag</Label>
              <Button size="sm" variant={pausado ? "default" : "ghost"}
                      className="h-6 px-2 text-[11px]"
                      onClick={() => { setPausado((v) => !v); olvidar(); campoRef.current?.focus(); }}>
                {pausado
                  ? <><Play className="mr-1 h-3 w-3" />Reanudar</>
                  : <><Pause className="mr-1 h-3 w-3" />Pausar lector</>}
              </Button>
            </div>
            <Input
              id="epc"
              ref={campoRef}
              autoFocus
              disabled={ocupado || faltan <= 0}
              placeholder={pausado
                ? "Lector en pausa"
                : faltan > 0 ? "Pasa el tag por el lector…" : "Renglón completo"}
              className={cn("text-center font-mono text-lg", pausado && "opacity-50")}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const v = (e.target as HTMLInputElement).value;
                (e.target as HTMLInputElement).value = "";
                void procesar(v);
              }}
            />
          </div>

          {pausado && (
            <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-[13px] text-muted-foreground">
              El lector puede seguir disparando: nada de lo que lea se va a guardar hasta que
              reanudes.
            </p>
          )}

          {aviso && (
            <div className={cn(
              "rounded-md border px-3 py-2 text-sm",
              aviso.ok
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "border-destructive/40 bg-destructive/10 text-destructive"
            )}>
              <span className="mr-1.5 inline-block align-middle">
                {aviso.ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
              </span>
              {aviso.texto}
              {aviso.pie && (
                <span className="mt-1 block text-[11px] text-muted-foreground">{aviso.pie}</span>
              )}
            </div>
          )}

          {ocupado && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />Guardando…
            </p>
          )}

          {/* lo que ya tiene el renglon */}
          {(puestas.length > 0 || unidadesDelRenglon.length > 0) && (
            <div className="max-h-44 overflow-y-auto rounded-md border">
              <ul className="divide-y text-sm">
                {puestas.map((p) => (
                  <li key={p.epc} className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <span className="min-w-0 truncate">
                      <Badge variant="outline" className="mr-1.5 border-emerald-500/40 text-[10px] text-emerald-700 dark:text-emerald-400">
                        nueva
                      </Badge>
                      <span className="font-mono text-xs">{p.codigo}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {p.epc.slice(-10)}
                    </span>
                  </li>
                ))}
                {unidadesDelRenglon
                  .filter((u) => !u.retirada && !epcsDeLaTanda.has(u.epc))
                  .map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-xs">{u.codigo_interno || "—"}</span>
                      {u.tipo_tag === "antimetal" && (
                        <Magnet className="ml-1.5 inline h-3 w-3 text-muted-foreground" />
                      )}
                      {u.estado === "en_evento" && (
                        <span className="ml-1.5 text-[11px] text-amber-600 dark:text-amber-500">afuera</span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{u.epc.slice(-10)}</span>
                      {/* Un tag mal asignado se retira, no se borra: sus
                          movimientos son historia y el EPC queda ocupado para
                          que nadie lo reutilice sin enterarse. */}
                      <Button size="sm" variant="ghost" className="h-6 w-6 p-0"
                              title="Retirar este tag"
                              disabled={u.estado === "en_evento"}
                              onClick={() => void onRetirar(u.id, "Tag retirado desde el etiquetado")}>
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {faltan > 0 ? (
            <Button className="w-full" onClick={onCerrar}>
              Terminar (faltan {faltan})
            </Button>
          ) : (
            <div className="space-y-2">
              <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
                Renglón completo: sus {renglon.cantidad_total} unidad(es) ya tienen tag. A partir
                de ahora cada una vive en la pestaña <span className="font-medium">Piezas</span>,
                con su propio estado y su hoja de vida.
              </p>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={onCerrar}>
                  Seguir etiquetando
                </Button>
                <Button className="flex-1" onClick={() => onVerPiezas(renglon)}>
                  <Boxes className="mr-1.5 h-4 w-4" />Ver las piezas
                </Button>
              </div>
            </div>
          )}

          <p className="text-[11px] text-muted-foreground">
            Asignar un tag no mueve inventario: la pieza ya era de la empresa. Solo queda
            identificada para que el portal sepa cuál es.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
