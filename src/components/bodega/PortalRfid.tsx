import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  ArrowUpRight, ArrowDownLeft, Check, X, Loader2, Radio, RadioTower,
  Hand, AlertTriangle, ListChecks, Magnet, Pause, Play,
} from "lucide-react";
import {
  Lectura, ResultadoLectura, Unidad, nuevaSesion, usePortalEscuchado,
} from "@/hooks/useBodegaRfid";
import { NuevaNovedad } from "@/hooks/useBodega";
import { Project } from "@/types";
import { pitar } from "./pitar";
import { useFiltroDeRepetidos } from "./lectorContinuo";
import { cn } from "@/lib/utils";

/**
 * El portal: lo que entra y lo que sale de bodega.
 *
 * Dos modos, y no son simetricos aunque lo parezcan:
 *
 *   SACAR    no hay lista previa contra la que cerrar. El inventario del
 *            evento en el planner es texto libre ("4 pares LED"), no apunta a
 *            piezas, asi que no se puede saber de antemano cual de los diez
 *            pares va a salir. Lo que se hace es al reves: lo que pasa por el
 *            portal ES la remision. Se escribe sola mientras se carga el
 *            camion, y queda firmada con quien despacho y a que hora.
 *
 *   RECIBIR  aqui si hay lista, y es la buena: lo que salio. Esa es la
 *            pregunta que duele en BBM -- "del evento del sabado volvio todo?"
 *            -- y es la unica que el inventario por cantidades nunca pudo
 *            responder. Verde lo que volvio, gris lo que falta, y al cerrar,
 *            lo que siga gris queda como novedad abierta con su valor.
 *
 * El lector de escritorio USB se comporta como un teclado, igual que la
 * pistola de codigo de barras: teclea el EPC y manda Enter. El portal fijo de
 * la puerta no puede hablarle al navegador (vive en la red local y habla TCP),
 * asi que sus lecturas llegan por la base, en vivo. Las dos fuentes caen en
 * el mismo sitio y la pantalla no distingue: un tag leido es un tag leido.
 */

const pesos = (v: number) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(v || 0);

type Modo = "salida" | "entrada";

interface Props {
  unidades: Unidad[];
  proyectos: Project[];
  /** Precio unitario por renglon. En null para quien no ve cifras. */
  precioPorActivo: Map<string, number | null>;
  puedeVerValores: boolean;
  escucharPortal: (cb: (l: Lectura) => void) => () => void;
  onMover: (
    epc: string,
    opciones: {
      tipo: Modo;
      projectId?: string | null;
      eventoNombre?: string | null;
      lector?: "escritorio" | "portal";
      sesionId?: string | null;
      rssi?: number | null;
      yaEnLaTanda?: Set<string>;
      origen?: "manual" | "rfid_escritorio" | "rfid_portal";
    }
  ) => Promise<ResultadoLectura>;
  onNovedad: (datos: NuevaNovedad) => Promise<boolean>;
  onTerminar: () => void;
}

export function PortalRfid({
  unidades, proyectos, precioPorActivo, puedeVerValores,
  escucharPortal, onMover, onNovedad, onTerminar,
}: Props) {
  const [fase, setFase] = useState<"config" | "abierto">("config");
  const [modo, setModo] = useState<Modo>("salida");
  const [proyectoId, setProyectoId] = useState("");
  const [sesion, setSesion] = useState(() => nuevaSesion());
  const [pasadas, setPasadas] = useState<{ id: string; texto: string; manual: boolean }[]>([]);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [escuchandoPortal, setEscuchandoPortal] = useState(false);
  /**
   * Los lectores leen en continuo y no distinguen "ya pasó": mientras el
   * equipo esté cerca del portal sigue reportándolo. La pausa deja el portal
   * abierto pero sordo, para acomodar carga, mover el carro o atender a
   * alguien sin que entre nada por error.
   */
  const [pausado, setPausado] = useState(false);

  const campoRef = useRef<HTMLInputElement>(null);
  const { esRepetido, olvidar } = useFiltroDeRepetidos();
  /** Lo que ya paso en esta tanda. En un ref ademas del estado porque el
   *  canal del portal fijo dispara desde fuera de React y no puede depender
   *  de que su closure traiga la lista al dia. */
  const yaPasaron = useRef<Set<string>>(new Set());

  const esSalida = modo === "salida";

  const eventos = useMemo(
    () => proyectos
      .filter((p) => !p.isDeleted && p.evento)
      .sort((a, b) => (b.fechaEjecucionInicio || "").localeCompare(a.fechaEjecucionInicio || ""))
      .slice(0, 120),
    [proyectos]
  );

  const evento = eventos.find((e) => e.id === proyectoId);
  const nombreEvento = evento
    ? `${evento.evento}${evento.cliente ? " · " + evento.cliente : ""}`
    : null;

  /**
   * La lista esperada en el modo recibir: las piezas que figuran afuera por
   * este evento. Se calcula de los movimientos, asi que incluye lo que salio
   * por el portal y lo que salio a mano.
   */
  const esperadas = useMemo(() => {
    if (esSalida || !proyectoId) return [];
    return unidades
      .filter((u) => u.estado === "en_evento" && u.ultimo_project_id === proyectoId)
      .sort((a, b) => a.elemento.localeCompare(b.elemento, "es"));
  }, [esSalida, proyectoId, unidades]);

  /** Lo que sigue sin volver en esta tanda. */
  const faltantes = useMemo(
    () => esperadas.filter((u) => !pasadas.some((p) => p.id === u.id)),
    [esperadas, pasadas]
  );

  const valorFaltante = useMemo(
    () => faltantes.reduce((t, u) => t + Number(precioPorActivo.get(u.activo_id) ?? 0), 0),
    [faltantes, precioPorActivo]
  );

  /** El inventario que el evento pidió, como referencia. No es la remisión. */
  const pedido = useMemo(
    () => (evento?.inventario || []).filter((i) => (i.nombreMaterial || "").trim()),
    [evento]
  );

  const procesar = useCallback(
    async (crudo: string, desde: "escritorio" | "portal", rssi?: number | null) => {
      if (!crudo.trim()) return;
      if (pausado) return;
      // Antes de tocar la base: el mismo tag repetido en menos de 3 segundos
      // es el lector insistiendo, no una pieza que paso dos veces. Sin este
      // corte, pasar un carro por la puerta escribiria cientos de lecturas.
      if (esRepetido(crudo.replace(/[^A-Za-z0-9]/g, "").toUpperCase())) return;
      setOcupado(true);
      const r = await onMover(crudo, {
        tipo: modo,
        projectId: proyectoId || null,
        eventoNombre: nombreEvento,
        lector: desde,
        sesionId: sesion,
        rssi: rssi ?? null,
        yaEnLaTanda: yaPasaron.current,
      });
      setOcupado(false);

      if (r.estado === "movido") {
        yaPasaron.current.add(r.unidad.id);
        setPasadas((l) => [{ id: r.unidad.id, texto: r.texto, manual: false }, ...l]);
        setAviso({ ok: true, texto: r.texto });
        pitar(true);
      } else if (r.estado === "repetido") {
        // Un tag que el portal vuelve a ver mientras pasa no es un error y no
        // tiene que pitar: solo se refresca el ultimo aviso.
        setAviso({ ok: true, texto: r.texto });
      } else {
        setAviso({ ok: false, texto: r.texto });
        pitar(false);
      }
      if (desde === "escritorio") campoRef.current?.focus();
    },
    [esRepetido, modo, nombreEvento, onMover, pausado, proyectoId, sesion]
  );

  // El portal fijo de la puerta, cuando hay puente instalado.
  usePortalEscuchado(
    escucharPortal,
    fase === "abierto" && escuchandoPortal,
    useCallback(
      (l: Lectura) => void procesar(l.epc, "portal", l.rssi),
      [procesar]
    )
  );

  // El lector escribe donde este el cursor.
  useEffect(() => {
    if (fase !== "abierto") return;
    const t = setInterval(() => {
      const act = document.activeElement;
      const enUnCampo = act instanceof HTMLInputElement || act instanceof HTMLTextAreaElement;
      if (!enUnCampo) campoRef.current?.focus();
    }, 800);
    return () => clearInterval(t);
  }, [fase]);

  const abrir = () => {
    yaPasaron.current = new Set();
    setPasadas([]);
    setAviso(null);
    setPausado(false);
    olvidar();
    setSesion(nuevaSesion());
    setFase("abierto");
    setTimeout(() => campoRef.current?.focus(), 150);
  };

  const volver = () => {
    if (pasadas.length) onTerminar();
    setPausado(false);
    olvidar();
    yaPasaron.current = new Set();
    setPasadas([]);
    setAviso(null);
    setFase("config");
  };

  /** "Visto a mano": lo que el lector no alcanzo a leer y el operario confirma. */
  const confirmarAMano = async (u: Unidad) => {
    setOcupado(true);
    const r = await onMover(u.epc, {
      tipo: modo,
      projectId: proyectoId || null,
      eventoNombre: nombreEvento,
      lector: "escritorio",
      sesionId: sesion,
      origen: "manual",
      yaEnLaTanda: yaPasaron.current,
    });
    setOcupado(false);
    if (r.estado === "movido") {
      yaPasaron.current.add(u.id);
      setPasadas((l) => [{ id: u.id, texto: r.texto, manual: true }, ...l]);
      pitar(true);
    } else {
      setAviso({ ok: false, texto: r.texto });
      pitar(false);
    }
  };

  /**
   * Cerrar la entrada.
   *
   * Lo que no volvio no se deja pasar en silencio: cada pieza queda con una
   * novedad abierta a su nombre, con el evento y lo que cuesta reponerla. Esa
   * es toda la diferencia entre darse cuenta hoy y darse cuenta en tres
   * semanas cuando el equipo se necesita para otro montaje.
   */
  const cerrarEntrada = async () => {
    if (!faltantes.length) { volver(); return; }
    setCerrando(true);
    let hechas = 0;
    for (const u of faltantes) {
      const precio = precioPorActivo.get(u.activo_id);
      const ok = await onNovedad({
        activo_id: u.activo_id,
        tipo: "observacion",
        descripcion:
          `No volvió de ${nombreEvento || "el evento"}: ${u.elemento}` +
          `${u.codigo_interno ? ` (${u.codigo_interno})` : ""}, tag ${u.epc}.` +
          ` Salió con ${u.ultimo_responsable || "—"}.`,
        fecha: new Date().toISOString().slice(0, 10),
        unidades: 1,
        valor_estimado: precio ?? null,
        project_id: proyectoId || null,
        evento_nombre: nombreEvento,
      });
      if (ok) hechas++;
    }
    setCerrando(false);
    setAviso({
      ok: false,
      texto: `${hechas} faltante(s) quedaron como novedad abierta`,
    });
    volver();
  };

  // ---------------------------------------------------------------- config
  if (fase === "config") {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <Card>
          <CardContent className="space-y-4 p-4">
            <div>
              <Label>¿Qué vas a hacer?</Label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <Button variant={esSalida ? "default" : "outline"} className="h-12"
                        onClick={() => setModo("salida")}>
                  <ArrowUpRight className="mr-1.5 h-4 w-4" />Sacar
                </Button>
                <Button variant={!esSalida ? "default" : "outline"} className="h-12"
                        onClick={() => setModo("entrada")}>
                  <ArrowDownLeft className="mr-1.5 h-4 w-4" />Recibir
                </Button>
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                El lector no sabe si el equipo entra o sale. Lo eliges una vez aquí y de ahí en
                adelante solo pasas equipos.
              </p>
            </div>

            <div>
              <Label>¿De qué evento?</Label>
              <Select value={proyectoId} onValueChange={setProyectoId}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder={esSalida
                    ? "Sin evento (préstamo, taller, reparación)"
                    : "Elige el evento que está volviendo"} />
                </SelectTrigger>
                <SelectContent>
                  {eventos.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.evento}{e.fechaEjecucionInicio ? ` · ${e.fechaEjecucionInicio}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!esSalida && !proyectoId && (
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Para recibir hace falta el evento: es lo que dice qué piezas se esperan de vuelta.
                </p>
              )}
            </div>

            {!esSalida && proyectoId && (
              <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
                <p className="font-medium">
                  {esperadas.length === 0
                    ? "Este evento no tiene piezas etiquetadas afuera"
                    : `Se esperan ${esperadas.length} pieza(s) de vuelta`}
                </p>
                {esperadas.length === 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    O ya volvieron todas, o salieron antes de que existiera el etiquetado. Puedes
                    recibir igual: cada tag que pases queda registrado.
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 rounded-md border border-border p-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {escuchandoPortal
                    ? <RadioTower className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    : <Radio className="h-4 w-4 text-muted-foreground" />}
                  Portal fijo de la puerta
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Necesita el puente corriendo en el PC de la bodega. Sin él, el lector de
                  escritorio y el teclado funcionan igual.
                </p>
              </div>
              <Button size="sm" variant={escuchandoPortal ? "secondary" : "outline"}
                      onClick={() => setEscuchandoPortal((v) => !v)}>
                {escuchandoPortal ? "Escuchando" : "Escuchar"}
              </Button>
            </div>

            <Button className="h-12 w-full"
                    disabled={!esSalida && !proyectoId}
                    onClick={abrir}>
              {esSalida ? "Abrir portal de salida" : "Abrir portal de entrada"}
            </Button>
          </CardContent>
        </Card>

        <p className="text-center text-[11px] text-muted-foreground">
          Lo que pase por aquí queda registrado al instante, con la hora y con tu nombre. Un
          movimiento no se borra: si algo sale mal se corrige con el movimiento contrario.
        </p>
      </div>
    );
  }

  // --------------------------------------------------------------- abierto
  const volvieron = pasadas.length;

  return (
    <div className="space-y-3">
      {/* cabecera de la tanda */}
      <Card className={cn("border-2", esSalida ? "border-amber-500/50" : "border-emerald-500/50")}>
        <CardContent className="p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-semibold">
                {esSalida
                  ? <><ArrowUpRight className="h-4 w-4" />Sacando de bodega</>
                  : <><ArrowDownLeft className="h-4 w-4" />Recibiendo en bodega</>}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {nombreEvento || "Sin evento (préstamo, taller o reparación)"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold tabular-nums">
                {esSalida ? volvieron : `${volvieron}/${esperadas.length}`}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {esSalida ? "pieza(s) afuera en esta tanda" : "han vuelto"}
              </p>
            </div>
          </div>
          {!esSalida && esperadas.length > 0 && (
            <div className="mt-2 h-2 overflow-hidden rounded-sm bg-muted">
              <div className="h-full rounded-sm bg-emerald-500 transition-all"
                   style={{ width: `${(volvieron / esperadas.length) * 100}%` }} />
            </div>
          )}
        </CardContent>
      </Card>

      {/* el disparo */}
      <div className="flex gap-2">
        <Button variant={pausado ? "default" : "outline"} className="h-12 shrink-0 px-3"
                title={pausado ? "Reanudar la lectura" : "Pausar la lectura"}
                onClick={() => { setPausado((v) => !v); olvidar(); campoRef.current?.focus(); }}>
          {pausado ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
        </Button>
        <Input
          ref={campoRef}
          autoFocus
          disabled={ocupado}
          placeholder={pausado ? "Lector en pausa" : "Pasa el tag por el lector o escribe el código…"}
          className={cn("h-12 text-center font-mono text-lg", pausado && "opacity-50")}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const v = (e.target as HTMLInputElement).value;
            (e.target as HTMLInputElement).value = "";
            void procesar(v, "escritorio");
          }}
        />
        {escuchandoPortal && (
          <div className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 text-xs text-emerald-700 dark:text-emerald-400">
            <RadioTower className="h-4 w-4" />
            <span className="hidden sm:inline">Puerta</span>
          </div>
        )}
      </div>

      {pausado && (
        <p className="rounded-md border border-border bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Lector en pausa.</span> La tanda sigue
          abierta y lo que ya pasó está guardado; nada nuevo se registra hasta que reanudes.
        </p>
      )}

      {aviso && (
        <div className={cn(
          "rounded-md border px-3 py-2.5 text-sm",
          aviso.ok
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : "border-destructive/40 bg-destructive/10 text-destructive"
        )}>
          <span className="mr-1.5 inline-block align-middle">
            {aviso.ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
          </span>
          {aviso.texto}
        </div>
      )}

      {ocupado && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />Registrando…
        </p>
      )}

      {/* recibir: la lista esperada, verde lo que volvio y gris lo que falta */}
      {!esSalida && esperadas.length > 0 && (
        <div className="rounded-lg border border-border">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2">
            <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <ListChecks className="h-3.5 w-3.5" />Lo que salió a este evento
            </p>
            {faltantes.length > 0 && (
              <span className="text-xs text-amber-600 dark:text-amber-500">
                faltan {faltantes.length}
                {puedeVerValores && valorFaltante > 0 && ` · ${pesos(valorFaltante)}`}
              </span>
            )}
          </div>
          <ul className="max-h-80 divide-y overflow-y-auto">
            {esperadas.map((u) => {
              const linea = pasadas.find((p) => p.id === u.id);
              return (
                <li key={u.id}
                    className={cn("flex items-center justify-between gap-2 px-3 py-2 text-sm",
                                  linea ? "bg-emerald-500/5" : "")}>
                  <span className="flex min-w-0 items-center gap-2">
                    {linea
                      ? <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      : <span className="h-4 w-4 shrink-0 rounded-full border border-muted-foreground/30" />}
                    <span className={cn("min-w-0 truncate", !linea && "text-muted-foreground")}>
                      {u.elemento}
                      {u.codigo_interno && (
                        <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                          {u.codigo_interno}
                        </span>
                      )}
                      {u.tipo_tag === "antimetal" && (
                        <Magnet className="ml-1 inline h-3 w-3 text-muted-foreground" />
                      )}
                    </span>
                  </span>
                  <div className="shrink-0">
                    {linea ? (
                      linea.manual && (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          <Hand className="mr-1 h-3 w-3" />manual
                        </Badge>
                      )
                    ) : (
                      <Button size="sm" variant="outline" className="h-7 text-[11px]"
                              disabled={ocupado}
                              onClick={() => void confirmarAMano(u)}>
                        <Hand className="mr-1 h-3 w-3" />Está aquí
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            El portal pierde tags: en metal y en bulto es normal. Lo que esté aquí físicamente y
            no se haya leído se confirma con «Está aquí», y queda marcado como manual.
          </p>
        </div>
      )}

      {/* sacar: la remision que se esta escribiendo sola */}
      {esSalida && pasadas.length > 0 && (
        <div className="rounded-lg border border-border">
          <p className="border-b border-border bg-muted/50 px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Remisión de esta salida
          </p>
          <ul className="max-h-80 divide-y overflow-y-auto">
            {pasadas.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="min-w-0 truncate">{p.texto}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* lo que el evento pidió, como referencia nada mas */}
      {esSalida && pedido.length > 0 && (
        <details className="rounded-lg border border-border">
          <summary className="cursor-pointer px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Lo que pidió el evento ({pedido.length} línea(s))
          </summary>
          <ul className="divide-y border-t border-border">
            {pedido.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                <span className="min-w-0 truncate">{i.nombreMaterial}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {i.cantidad} {i.unidad}
                </span>
              </li>
            ))}
          </ul>
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            Es la lista escrita a mano en el evento, en texto libre: sirve para no olvidar nada,
            pero no apunta a piezas concretas. La remisión de verdad es la de arriba.
          </p>
        </details>
      )}

      <div className="flex gap-2">
        <Button variant="outline" className="h-12 flex-1" onClick={volver}>
          {esSalida ? "Terminar" : "Dejar abierto"}
        </Button>
        {!esSalida && (
          <Button className="h-12 flex-1" disabled={cerrando} onClick={() => void cerrarEntrada()}>
            {cerrando
              ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Cerrando…</>
              : faltantes.length > 0
                ? <><AlertTriangle className="mr-1.5 h-4 w-4" />Cerrar con {faltantes.length} faltante(s)</>
                : <><Check className="mr-1.5 h-4 w-4" />Cerrar, volvió todo</>}
          </Button>
        )}
      </div>

      {!esSalida && faltantes.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Al cerrar, cada pieza que falte queda como novedad abierta en la pestaña Novedades, con
          el evento, quién la sacó{puedeVerValores ? " y lo que cuesta reponerla" : ""}. Si el
          equipo aparece después, se cierra la novedad y se recibe normal.
        </p>
      )}
    </div>
  );
}
