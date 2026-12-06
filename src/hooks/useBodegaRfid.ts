import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

/**
 * La capa de piezas de la bodega.
 *
 * El inventario por renglones (useBodega) sabe cuantas unidades hay de cada
 * cosa. Este hook sabe CUALES. Son dos niveles del mismo inventario, no dos
 * inventarios: cada movimiento que se registra aqui es un movimiento normal
 * de movimientos_bodega con la pieza apuntada, asi que lo disponible que
 * muestra el panel sigue saliendo de la misma cuenta de siempre.
 *
 * El estado de una pieza no se guarda: lo calcula la vista a partir de su
 * ultimo movimiento. Si alguna vez el estado y los movimientos se
 * contradicen, los movimientos tienen la razon.
 */

export type EstadoUnidad = "en_bodega" | "en_evento" | "retirada";
export type TipoTag = "papel" | "antimetal";

export interface Unidad {
  id: string;
  activo_id: string;
  epc: string;
  codigo_interno: string | null;
  serial: string | null;
  tipo_tag: TipoTag;
  ubicacion: string | null;
  notas: string | null;
  retirada: boolean;
  retirada_motivo: string | null;
  enrolada_por_nombre: string;
  created_at: string;
  updated_at: string;
  /** Del renglon al que pertenece, para no tener que cruzar en pantalla. */
  activo_codigo: string;
  elemento: string;
  categoria: string;
  estado: EstadoUnidad;
  ultimo_movimiento: string | null;
  ultimo_tipo: "salida" | "entrada" | null;
  ultimo_evento: string | null;
  ultimo_project_id: string | null;
  ultimo_responsable: string | null;
}

/** Una fila de la lista de trabajo de quien esta pegando tags. */
export interface Etiquetado {
  activo_id: string;
  codigo: string;
  elemento: string;
  categoria: string;
  cantidad_total: number;
  en_mantenimiento: number;
  ubicacion: string | null;
  activo: boolean;
  etiquetadas: number;
  sin_etiquetar: number;
  con_antimetal: number;
  /** En null para quien no tiene permiso de ver cifras de bodega. */
  precio_unitario: number | null;
  valor_sin_etiquetar: number | null;
}

/** Una lectura cruda, como llega del portal fijo o del lector de escritorio. */
export interface Lectura {
  id: string;
  epc: string;
  unidad_id: string | null;
  lector: "escritorio" | "portal";
  rssi: number | null;
  sesion_id: string | null;
  modo: "salida" | "entrada" | "enrolar" | "conteo" | null;
  ts: string;
}

export interface NuevaUnidad {
  activo_id: string;
  epc: string;
  codigo_interno?: string | null;
  serial?: string | null;
  tipo_tag?: TipoTag;
  ubicacion?: string | null;
  notas?: string | null;
}

/**
 * El resultado de pasar un tag por el portal, en palabras para la pantalla.
 *
 * El discriminante es texto y no un booleano a proposito: este proyecto
 * compila con strict:false, y sin strictNullChecks TypeScript no estrecha
 * una union por un campo booleano. Ademas se lee mejor, porque cada valor
 * nombra lo que paso en vez de decir solo que no salio bien.
 */
export type ResultadoLectura =
  | { estado: "movido"; unidad: Unidad; texto: string }
  | { estado: "desconocido" | "repetido" | "rechazado"; epc: string; texto: string };

/** Normaliza igual que el trigger de la base, para poder comparar en memoria. */
export const normalizarEpc = (crudo: string) =>
  crudo.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/**
 * Sugiere el codigo interno que va impreso al lado del tag.
 *
 * Formato BBM + dos letras de la categoria + consecutivo de cinco cifras
 * (BBMPA00014). No es decorativo: es lo que un humano busca con los ojos
 * cuando el lector no lee, y lo que permite reconstruir el inventario si
 * algun dia hay que restaurar la base.
 */
export function sugerirCodigoInterno(categoria: string, usados: Set<string>): string {
  const limpia = categoria
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase();
  const prefijo = (limpia.slice(0, 2) || "XX").padEnd(2, "X");
  for (let n = 1; n < 100000; n++) {
    const c = `BBM${prefijo}${String(n).padStart(5, "0")}`;
    if (!usados.has(c)) return c;
  }
  return `BBM${prefijo}${Date.now().toString().slice(-5)}`;
}

export function useBodegaRfid() {
  const { user } = useAuth();
  const [unidades, setUnidades] = useState<Unidad[]>([]);
  const [etiquetado, setEtiquetado] = useState<Etiquetado[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    // Igual que con los activos: PostgREST corta en 1.000 filas y no avisa.
    // Hoy hay 300 etiquetas, pero este inventario tiene 1.151 renglones y la
    // idea es etiquetarlo entero; paginar ahora cuesta diez lineas y evita
    // que el dia que se pase de mil unidades el panel empiece a mentir.
    const porPaginas = async <T,>(vista: string, orden: string[]) => {
      const PAGINA = 1000;
      const todo: T[] = [];
      for (let desde = 0; desde < 100000; desde += PAGINA) {
        let q = supabase.from(vista as never).select("*");
        for (const campo of orden) q = q.order(campo);
        const { data, error } = await q.range(desde, desde + PAGINA - 1);
        if (error) return { data: null, error };
        const pagina = (data as unknown as T[]) || [];
        todo.push(...pagina);
        if (pagina.length < PAGINA) break;
      }
      return { data: todo, error: null };
    };

    const [u, e] = await Promise.all([
      porPaginas<Unidad>("unidades_bodega_vista", ["categoria", "elemento", "id"]),
      porPaginas<Etiquetado>("activos_etiquetado", ["categoria", "elemento", "activo_id"]),
    ]);

    if (u.error) {
      console.error("[rfid] unidades:", u.error);
      setError(u.error.message);
    } else {
      setUnidades(u.data || []);
    }
    if (e.error) console.error("[rfid] etiquetado:", e.error);
    else setEtiquetado((e.data || []).filter((x) => x.activo));

    setCargando(false);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const nombreDelResponsable = useCallback(async (): Promise<string> => {
    if (!user) return "Alguien";
    const { data } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();
    return (data?.full_name || "").trim() || user.email || "Alguien";
  }, [user]);

  /** Busqueda por EPC o por el codigo impreso. Las dos entradas valen. */
  const porEpc = useMemo(() => {
    const m = new Map<string, Unidad>();
    unidades.forEach((u) => {
      m.set(u.epc, u);
      if (u.codigo_interno) m.set(u.codigo_interno, u);
    });
    return m;
  }, [unidades]);

  const codigosUsados = useMemo(
    () => new Set(unidades.map((u) => u.codigo_interno).filter(Boolean) as string[]),
    [unidades]
  );

  /** Deja constancia de la lectura, movida o no. Nunca interrumpe el flujo. */
  const anotarLectura = useCallback(
    async (datos: {
      epc: string;
      unidad_id?: string | null;
      lector?: "escritorio" | "portal";
      modo?: Lectura["modo"];
      sesion_id?: string | null;
      project_id?: string | null;
      movimiento_id?: string | null;
      rssi?: number | null;
    }) => {
      const { error } = await supabase.from("lecturas_rfid" as never).insert({
        epc: normalizarEpc(datos.epc),
        unidad_id: datos.unidad_id ?? null,
        lector: datos.lector ?? "escritorio",
        modo: datos.modo ?? null,
        sesion_id: datos.sesion_id ?? null,
        project_id: datos.project_id ?? null,
        movimiento_id: datos.movimiento_id ?? null,
        rssi: datos.rssi ?? null,
        usuario_id: user?.id ?? null,
        usuario_nombre: null,
      } as never);
      // Una lectura que no se pudo anotar no debe tumbar un despacho: el
      // movimiento, que es lo que cuenta, ya quedo. Se registra en consola
      // para poder revisarlo despues.
      if (error) console.error("[rfid] lectura:", error);
    },
    [user]
  );

  /**
   * Enrola un tag: le asigna un EPC a una pieza del inventario.
   *
   * Esto es lo que hace el personal en la mesa con el lector de escritorio.
   * No mueve inventario -- la pieza ya era de la empresa -- solo le pone
   * nombre propio a una de las unidades del renglon.
   */
  const enrolar = useCallback(
    async (datos: NuevaUnidad): Promise<boolean> => {
      const epc = normalizarEpc(datos.epc);
      if (epc.length < 6) {
        toast.error("Ese código es muy corto", {
          description: "Vuelve a pasar el tag por el lector o escríbelo completo.",
        });
        return false;
      }

      // Se avisa antes de intentar, para poder decir DE QUE equipo es el tag.
      // El indice unico tambien lo frena, pero su mensaje no sirve en bodega.
      const ya = porEpc.get(epc);
      if (ya && ya.epc === epc) {
        toast.error("Ese tag ya está asignado", {
          description: `Está en ${ya.elemento}${ya.codigo_interno ? ` (${ya.codigo_interno})` : ""}. Usa otra etiqueta.`,
        });
        return false;
      }

      const quien = await nombreDelResponsable();
      const { error } = await supabase.from("unidades_bodega" as never).insert({
        activo_id: datos.activo_id,
        epc,
        codigo_interno: datos.codigo_interno ?? null,
        serial: datos.serial ?? null,
        tipo_tag: datos.tipo_tag ?? "papel",
        ubicacion: datos.ubicacion ?? null,
        notas: datos.notas ?? null,
        enrolada_por: user?.id ?? null,
        enrolada_por_nombre: quien,
      } as never);

      if (error) {
        console.error("[rfid] enrolar:", error);
        toast.error("No se pudo asignar el tag", { description: error.message });
        return false;
      }

      await anotarLectura({ epc, modo: "enrolar" });
      await cargar();
      return true;
    },
    [anotarLectura, cargar, nombreDelResponsable, porEpc, user]
  );

  /** Corrige datos de una pieza ya etiquetada, o la retira. */
  const guardarUnidad = useCallback(
    async (id: string, cambios: Partial<NuevaUnidad> & { retirada?: boolean; retirada_motivo?: string | null }): Promise<boolean> => {
      const fila: Record<string, unknown> = {};
      if (cambios.epc !== undefined) fila.epc = normalizarEpc(cambios.epc);
      if (cambios.codigo_interno !== undefined) fila.codigo_interno = cambios.codigo_interno;
      if (cambios.serial !== undefined) fila.serial = cambios.serial;
      if (cambios.tipo_tag !== undefined) fila.tipo_tag = cambios.tipo_tag;
      if (cambios.ubicacion !== undefined) fila.ubicacion = cambios.ubicacion;
      if (cambios.notas !== undefined) fila.notas = cambios.notas;
      if (cambios.retirada !== undefined) fila.retirada = cambios.retirada;
      if (cambios.retirada_motivo !== undefined) fila.retirada_motivo = cambios.retirada_motivo;

      const { data, error } = await supabase
        .from("unidades_bodega" as never)
        .update(fila as never)
        .eq("id", id)
        .select("id");

      // Una actualizacion bloqueada por RLS no da error: devuelve cero filas.
      if (error || !data || (data as unknown[]).length === 0) {
        console.error("[rfid] guardar unidad:", error);
        toast.error("No se pudo guardar", {
          description: error?.message ?? "Tu usuario no tiene permiso para modificar la bodega.",
        });
        return false;
      }
      await cargar();
      return true;
    },
    [cargar]
  );

  /**
   * Pasa un tag por el portal: saca o recibe esa pieza.
   *
   * Devuelve el resultado en palabras en vez de un booleano porque quien
   * despacha esta de pie, con afan y a veces con guantes: necesita saber en
   * una linea si el tag entro, si no esta enrolado o si esa pieza ya estaba
   * afuera. Tres casos distintos con tres acciones distintas.
   *
   * Lo que la base rechaza no se maquilla: si dice que la pieza no volvio del
   * evento anterior, eso es exactamente lo que hay que mostrar.
   */
  const moverPorEpc = useCallback(
    async (
      crudo: string,
      opciones: {
        tipo: "salida" | "entrada";
        projectId?: string | null;
        eventoNombre?: string | null;
        lector?: "escritorio" | "portal";
        sesionId?: string | null;
        rssi?: number | null;
        yaEnLaTanda?: Set<string>;
        /**
         * Para marcar "visto a mano": lo que el portal no alcanzo a leer y el
         * operario confirma tocando la pantalla. Se guarda como manual a
         * proposito, porque al revisar un faltante importa saber si la pieza
         * la vio el lector o la vio una persona con afan.
         */
        origen?: "manual" | "rfid_escritorio" | "rfid_portal";
      }
    ): Promise<ResultadoLectura> => {
      const epc = normalizarEpc(crudo);
      const unidad = porEpc.get(epc);

      if (!unidad) {
        await anotarLectura({
          epc, lector: opciones.lector, modo: opciones.tipo,
          sesion_id: opciones.sesionId, project_id: opciones.projectId, rssi: opciones.rssi,
        });
        return {
          estado: "desconocido", epc,
          texto: `El tag ${epc.slice(-8)} no está asignado a ningún equipo`,
        };
      }

      // La misma pieza leida dos veces en la misma tanda no es un error del
      // operario: el portal reporta el mismo tag muchas veces mientras pasa.
      // Se anota la lectura y se calla, sin pitar error.
      if (opciones.yaEnLaTanda?.has(unidad.id)) {
        await anotarLectura({
          epc, unidad_id: unidad.id, lector: opciones.lector, modo: opciones.tipo,
          sesion_id: opciones.sesionId, project_id: opciones.projectId, rssi: opciones.rssi,
        });
        return {
          estado: "repetido", epc,
          texto: `${unidad.elemento} ya pasó en esta tanda`,
        };
      }

      const quien = await nombreDelResponsable();
      const { data, error } = await supabase
        .from("movimientos_bodega" as never)
        .insert({
          activo_id: unidad.activo_id,
          unidad_id: unidad.id,
          tipo: opciones.tipo,
          cantidad: 1,
          project_id: opciones.tipo === "salida" ? (opciones.projectId ?? null) : null,
          evento_nombre: opciones.tipo === "salida" ? (opciones.eventoNombre ?? null) : null,
          responsable_id: user?.id ?? null,
          responsable_nombre: quien,
          origen:
            opciones.origen ??
            (opciones.lector === "portal" ? "rfid_portal" : "rfid_escritorio"),
          notas: null,
        } as never)
        .select("id");

      const movimientoId = (data as unknown as { id: string }[] | null)?.[0]?.id ?? null;

      await anotarLectura({
        epc, unidad_id: unidad.id, lector: opciones.lector, modo: opciones.tipo,
        sesion_id: opciones.sesionId, project_id: opciones.projectId,
        movimiento_id: movimientoId, rssi: opciones.rssi,
      });

      if (error || !movimientoId) {
        console.error("[rfid] movimiento:", error);
        return {
          estado: "rechazado", epc,
          // El mensaje del trigger esta escrito para leerse en bodega, asi
          // que se muestra tal cual en vez de un "ocurrio un error".
          texto: error?.message ?? "No se pudo registrar el movimiento",
        };
      }

      return {
        estado: "movido",
        unidad,
        // El codigo de barras va en el aviso porque es el numero que la gente
        // de bodega reconoce: lo lleva pegado el equipo desde antes del RFID.
        // El codigo impreso del tag todavia no le dice nada a nadie.
        texto: [unidad.elemento, unidad.activo_codigo, unidad.codigo_interno]
          .filter(Boolean)
          .join(" · "),
      };
    },
    [anotarLectura, nombreDelResponsable, porEpc, user]
  );

  /**
   * Escucha el portal fijo de la puerta.
   *
   * El lector PRO-12RF vive en la red local y habla TCP; el navegador no
   * puede alcanzarlo. El puente que corre en el PC de la bodega inserta las
   * lecturas en la base y aqui llegan por realtime. Mientras no haya puente
   * instalado este canal simplemente no recibe nada, y la pantalla sigue
   * funcionando con el lector de escritorio y con el teclado.
   */
  const escucharPortal = useCallback((alLeer: (l: Lectura) => void) => {
    const canal = supabase
      .channel("rfid-portal")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "lecturas_rfid", filter: "lector=eq.portal" },
        (payload) => alLeer(payload.new as unknown as Lectura)
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, []);

  /**
   * Que equipo es este tag. No mueve inventario ni escribe nada.
   *
   * Acepta el EPC o el codigo impreso al lado del tag, porque en bodega se
   * va a preguntar de las dos formas: con el lector cuando funciona, y con
   * los ojos cuando no.
   */
  const consultar = useCallback(
    (codigo: string) => porEpc.get(normalizarEpc(codigo)),
    [porEpc]
  );

  /** Las piezas de un evento, para cerrar la salida o la entrada contra ellas. */
  const unidadesDeEvento = useCallback(
    (projectId: string) =>
      unidades.filter((u) => u.estado === "en_evento" && u.ultimo_project_id === projectId),
    [unidades]
  );

  /** La hoja de vida de una pieza: todo lo que le ha pasado. */
  const historialUnidad = useCallback(async (unidadId: string) => {
    const { data, error } = await supabase
      .from("movimientos_bodega" as never)
      .select("*")
      .eq("unidad_id", unidadId)
      .order("fecha", { ascending: false });
    if (error) {
      toast.error("No se pudo leer la hoja de vida", { description: error.message });
      return [];
    }
    return (data as unknown as Record<string, unknown>[]) || [];
  }, []);

  const resumen = useMemo(() => {
    const vivas = unidades.filter((u) => !u.retirada);
    return {
      etiquetadas: vivas.length,
      enBodega: vivas.filter((u) => u.estado === "en_bodega").length,
      enEvento: vivas.filter((u) => u.estado === "en_evento").length,
      retiradas: unidades.length - vivas.length,
      antimetalUsados: vivas.filter((u) => u.tipo_tag === "antimetal").length,
      sinEtiquetar: etiquetado.reduce((t, e) => t + e.sin_etiquetar, 0),
      // Lo que falta por etiquetar de lo que mas vale. En null para quien no
      // ve cifras: se suma como cero y la pantalla no lo muestra.
      valorSinEtiquetar: etiquetado.reduce((t, e) => t + Number(e.valor_sin_etiquetar ?? 0), 0),
      renglonesCompletos: etiquetado.filter((e) => e.cantidad_total > 0 && e.sin_etiquetar === 0).length,
      renglonesEmpezados: etiquetado.filter((e) => e.etiquetadas > 0 && e.sin_etiquetar > 0).length,
    };
  }, [etiquetado, unidades]);

  return {
    unidades,
    etiquetado,
    porEpc,
    codigosUsados,
    resumen,
    cargando,
    error,
    recargar: cargar,
    enrolar,
    guardarUnidad,
    moverPorEpc,
    consultar,
    escucharPortal,
    unidadesDeEvento,
    historialUnidad,
    anotarLectura,
  };
}

/**
 * Un identificador de tanda para agrupar las lecturas de un mismo despacho.
 * Vive aqui y no dentro del hook para que la pantalla lo cree una sola vez
 * cuando abre la sesion, y no uno nuevo en cada render.
 */
export const nuevaSesion = () =>
  `s-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${Math.random().toString(36).slice(2, 6)}`;

/** Para no volver a montar el mismo canal en cada render. */
export function usePortalEscuchado(
  escuchar: (cb: (l: Lectura) => void) => () => void,
  activo: boolean,
  alLeer: (l: Lectura) => void
) {
  const ref = useRef(alLeer);
  useEffect(() => { ref.current = alLeer; }, [alLeer]);
  useEffect(() => {
    if (!activo) return;
    return escuchar((l) => ref.current(l));
  }, [activo, escuchar]);
}
