-- ============================================================
-- BODEGA · RFID  ·  la unidad fisica
-- ============================================================
-- La bodega hoy se cuenta por renglones: "pares LED, 10 unidades, 7 libres".
-- Eso responde que hay, pero no responde cual. Y cuando de un evento vuelven
-- 9 de 10, nadie sabe cual de los diez se quedo en el salon.
--
-- El RFID obliga a bajar un nivel: un tag no etiqueta un renglon, etiqueta
-- una pieza. Asi que aqui se agrega la capa que faltaba:
--
--   unidades_bodega   la pieza fisica. Una fila por unidad etiquetada, con su
--                     EPC. Es hija de activos: 10 unidades del renglon
--                     "pares LED" son 10 filas aqui y una sola alla.
--
--   lecturas_rfid     cada vez que un lector vio un tag. No se borra nunca:
--                     es la evidencia el dia que alguien discuta un faltante.
--
-- Lo que NO se hace aqui, a proposito:
--
-- · No se toca la tabla activos ni la vista activos_disponibilidad. El panel
--   de bodega, el escaner de codigo de barras y la cuenta de lo disponible
--   siguen funcionando exactamente igual. Si manana el RFID se abandona, lo
--   que queda es lo que ya habia.
--
-- · No se crea una segunda forma de contar. Una salida leida por RFID escribe
--   un movimiento normal en movimientos_bodega, con cantidad 1 y la unidad
--   apuntada. Por eso "disponible" sale bien sin cambiar la vista: el RFID no
--   es otro inventario, es una manera mas precisa de alimentar el mismo.
--
-- · No se guarda el estado de la unidad. Se calcula de sus movimientos, como
--   ya se calcula lo disponible. Un estado guardado y unos movimientos que lo
--   contradicen es el error que hunde estos sistemas: nadie sabe cual creer.
-- ============================================================


-- ------------------------------------------------------------
-- 1 · Las unidades
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.unidades_bodega (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activo_id uuid NOT NULL REFERENCES public.activos(id) ON DELETE CASCADE,

  -- El identificador que lleva el tag. Se guarda normalizado (mayusculas, sin
  -- espacios) por el trigger de abajo: el lector de escritorio y el portal
  -- fijo no siempre entregan el EPC con el mismo formato, y "e280..." y
  -- "E280..." tienen que ser el mismo equipo.
  --
  -- Acepta tanto el EPC de fabrica (24 caracteres hex para un Gen2 de 96
  -- bits) como un codigo propio grabado con el emisor de escritorio
  -- (BBMPL00014). Los dos caminos son validos; el ancho no se fuerza porque
  -- hay tags de 64 y de 128 bits en los lotes comprados.
  epc text NOT NULL CHECK (epc ~ '^[A-Z0-9]{6,64}$'),

  -- Lo que va IMPRESO en texto legible al lado del tag. No es decoracion:
  -- cuando el lector falla -- y va a fallar, el metal mata la senal -- el
  -- humano tiene que poder leer la pieza con los ojos y buscarla a mano.
  codigo_interno text,

  serial text,

  -- Solo hay 10 tiras antimetalicas. Saber cual unidad lleva cual tipo de tag
  -- es lo que permite explicar despues por que una pieza no se leyo.
  tipo_tag text NOT NULL DEFAULT 'papel' CHECK (tipo_tag IN ('papel', 'antimetal')),

  ubicacion text,
  notas text,

  -- El tag se arranco, se mojo o la pieza se dio de baja. No se borra la fila:
  -- sus movimientos son historia, y el EPC sigue ocupado para que nadie lo
  -- reutilice sin darse cuenta.
  retirada boolean NOT NULL DEFAULT false,
  retirada_motivo text,

  enrolada_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  enrolada_por_nombre text NOT NULL,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.unidades_bodega IS
  'La pieza fisica etiquetada con un tag RFID. Hija de activos: un renglon de 10 unidades son 10 filas aqui.';
COMMENT ON COLUMN public.unidades_bodega.epc IS
  'El identificador del tag, normalizado en mayusculas y sin espacios. Unico en toda la bodega.';
COMMENT ON COLUMN public.unidades_bodega.codigo_interno IS
  'El codigo impreso en texto junto al tag. Es el plan B cuando el lector no lee.';

-- UNIQUE, al contrario que activos.codigo, que a proposito no lo es.
-- Alla un codigo repetido se tolera porque lo trajo asi el Excel y un humano
-- desambigua mirando el equipo. Aqui no hay humano: el portal recibe un EPC y
-- tiene que saber sin preguntar de que pieza se trata. Dos unidades con el
-- mismo EPC harian que una salida se le cargue a la pieza equivocada.
CREATE UNIQUE INDEX IF NOT EXISTS unidades_por_epc ON public.unidades_bodega (epc);
CREATE INDEX IF NOT EXISTS unidades_por_activo ON public.unidades_bodega (activo_id) WHERE NOT retirada;
CREATE INDEX IF NOT EXISTS unidades_por_codigo_interno
  ON public.unidades_bodega (codigo_interno) WHERE codigo_interno IS NOT NULL;


-- Normalizar el EPC antes de guardarlo y antes de compararlo.
CREATE OR REPLACE FUNCTION public.normaliza_epc()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.epc := upper(regexp_replace(COALESCE(NEW.epc, ''), '[^A-Za-z0-9]', '', 'g'));
  IF NEW.codigo_interno IS NOT NULL THEN
    NEW.codigo_interno := upper(btrim(NEW.codigo_interno));
    IF NEW.codigo_interno = '' THEN NEW.codigo_interno := NULL; END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_unidades_normaliza ON public.unidades_bodega;
CREATE TRIGGER trg_unidades_normaliza
  BEFORE INSERT OR UPDATE ON public.unidades_bodega
  FOR EACH ROW EXECUTE FUNCTION public.normaliza_epc();


-- No se puede etiquetar mas piezas de las que la empresa tiene.
--
-- Si el renglon dice 10 pares LED, la unidad 11 es un error: o se etiqueto dos
-- veces la misma pieza, o el renglon esta mal contado. Las dos cosas hay que
-- resolverlas antes de seguir, no despues, porque desde el momento en que hay
-- una unidad de sobra el inventario por renglones y el inventario por piezas
-- dejan de cuadrar y ya no se sabe cual esta bien.
CREATE OR REPLACE FUNCTION public.valida_cupo_de_unidades()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  tope integer;
  ya   integer;
  elem text;
BEGIN
  IF NEW.retirada THEN RETURN NEW; END IF;

  SELECT cantidad_total, elemento INTO tope, elem
  FROM public.activos WHERE id = NEW.activo_id;

  SELECT count(*) INTO ya
  FROM public.unidades_bodega
  WHERE activo_id = NEW.activo_id
    AND NOT retirada
    AND id <> NEW.id;

  IF ya >= tope THEN
    RAISE EXCEPTION
      'De "%" ya estan etiquetadas las % unidades que hay en el inventario. Si de verdad hay otra, primero sube la cantidad del renglon.',
      elem, tope
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_unidades_cupo ON public.unidades_bodega;
CREATE TRIGGER trg_unidades_cupo
  BEFORE INSERT OR UPDATE OF activo_id, retirada ON public.unidades_bodega
  FOR EACH ROW EXECUTE FUNCTION public.valida_cupo_de_unidades();


-- ------------------------------------------------------------
-- 2 · El movimiento aprende a apuntar a una unidad
-- ------------------------------------------------------------
ALTER TABLE public.movimientos_bodega
  ADD COLUMN IF NOT EXISTS unidad_id uuid REFERENCES public.unidades_bodega(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'manual';

-- Los movimientos viejos quedan en 'manual', que es lo que eran.
ALTER TABLE public.movimientos_bodega DROP CONSTRAINT IF EXISTS movimientos_origen_valido;
ALTER TABLE public.movimientos_bodega ADD CONSTRAINT movimientos_origen_valido
  CHECK (origen IN ('manual', 'codigo_barras', 'rfid_escritorio', 'rfid_portal'));

-- Un movimiento de unidad mueve una pieza, no tres. Si alguien manda cantidad
-- 3 con una unidad apuntada, o se equivoco de formulario o esta intentando
-- cuadrar un faltante por la puerta de atras.
ALTER TABLE public.movimientos_bodega DROP CONSTRAINT IF EXISTS movimientos_unidad_una_sola;
ALTER TABLE public.movimientos_bodega ADD CONSTRAINT movimientos_unidad_una_sola
  CHECK (unidad_id IS NULL OR cantidad = 1);

COMMENT ON COLUMN public.movimientos_bodega.unidad_id IS
  'La pieza concreta que se movio, cuando se sabe. En NULL en los movimientos a granel, que siguen siendo validos.';
COMMENT ON COLUMN public.movimientos_bodega.origen IS
  'Como entro el movimiento: a mano, con la pistola de codigo de barras, con el lector RFID de escritorio o por el portal fijo.';

CREATE INDEX IF NOT EXISTS movimientos_por_unidad
  ON public.movimientos_bodega (unidad_id, fecha DESC) WHERE unidad_id IS NOT NULL;


-- La misma pieza no puede salir dos veces sin haber vuelto.
--
-- Esta es la regla que el inventario por renglones no podia hacer cumplir. Con
-- cantidades, dos salidas de 1 sobre un renglon de 10 son perfectamente
-- validas. Con piezas, la segunda salida de la MISMA pieza es imposible: o no
-- volvio y nadie registro la entrada, o alguien esta despachando a dos eventos
-- lo mismo. En los dos casos hay que enterarse en la puerta, no al cierre.
CREATE OR REPLACE FUNCTION public.valida_movimiento_de_unidad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u        record;
  anterior text;
  donde    text;
BEGIN
  IF NEW.unidad_id IS NULL THEN RETURN NEW; END IF;

  SELECT ub.*, a.elemento INTO u
  FROM public.unidades_bodega ub
  JOIN public.activos a ON a.id = ub.activo_id
  WHERE ub.id = NEW.unidad_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La unidad ya no existe.' USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- El movimiento y la unidad tienen que hablar del mismo renglon. Si no,
  -- la salida le restaria disponibilidad a un equipo que no se movio.
  IF u.activo_id <> NEW.activo_id THEN
    RAISE EXCEPTION 'La unidad % pertenece a otro renglon del inventario.', COALESCE(u.codigo_interno, u.epc)
      USING ERRCODE = 'check_violation';
  END IF;

  IF u.retirada AND NEW.tipo IN ('salida', 'entrada') THEN
    RAISE EXCEPTION 'La unidad % esta retirada (%). No puede moverse.',
      COALESCE(u.codigo_interno, u.epc), COALESCE(u.retirada_motivo, 'sin motivo anotado')
      USING ERRCODE = 'check_violation';
  END IF;

  -- Donde esta ahora: lo dice su ultimo movimiento, no una columna.
  SELECT m.tipo, m.evento_nombre INTO anterior, donde
  FROM public.movimientos_bodega m
  WHERE m.unidad_id = NEW.unidad_id
    AND m.tipo IN ('salida', 'entrada')
  ORDER BY m.fecha DESC, m.created_at DESC
  LIMIT 1;

  IF NEW.tipo = 'salida' AND anterior = 'salida' THEN
    RAISE EXCEPTION '% (%) todavia figura afuera%. Registra primero su entrada.',
      u.elemento, COALESCE(u.codigo_interno, u.epc),
      CASE WHEN donde IS NOT NULL THEN ' en ' || donde ELSE '' END
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.tipo = 'entrada' AND COALESCE(anterior, 'entrada') = 'entrada' THEN
    RAISE EXCEPTION '% (%) ya figura en bodega. No se puede recibir dos veces.',
      u.elemento, COALESCE(u.codigo_interno, u.epc)
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_valida_unidad ON public.movimientos_bodega;
CREATE TRIGGER trg_movimientos_valida_unidad
  BEFORE INSERT ON public.movimientos_bodega
  FOR EACH ROW EXECUTE FUNCTION public.valida_movimiento_de_unidad();


-- ------------------------------------------------------------
-- 3 · Las lecturas crudas
-- ------------------------------------------------------------
-- Todo lo que un lector vio, haya producido un movimiento o no. Lo que no lo
-- produjo es justamente lo interesante: un EPC desconocido es un tag sin
-- enrolar, y un tag leido 40 veces en la puerta es el portal pasado de
-- potencia leyendo lo que esta quieto adentro.
CREATE TABLE IF NOT EXISTS public.lecturas_rfid (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  epc text NOT NULL,
  -- En NULL cuando el EPC no esta enrolado. Es un dato, no un error.
  unidad_id uuid REFERENCES public.unidades_bodega(id) ON DELETE SET NULL,

  lector text NOT NULL DEFAULT 'escritorio' CHECK (lector IN ('escritorio', 'portal')),
  rssi integer,

  -- La tanda de despacho. Agrupa las lecturas de una misma salida o entrada,
  -- que es lo que permite reconstruir despues "que paso por la puerta el
  -- sabado a las 6" sin tener que adivinar por la hora.
  sesion_id text,
  modo text CHECK (modo IN ('salida', 'entrada', 'enrolar', 'conteo')),

  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  -- El movimiento que esta lectura genero, si genero alguno.
  movimiento_id uuid REFERENCES public.movimientos_bodega(id) ON DELETE SET NULL,

  usuario_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  usuario_nombre text,

  ts timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.lecturas_rfid IS
  'Cada lectura de un tag, haya movido inventario o no. No se edita ni se borra: es la evidencia cuando se discute un faltante.';

CREATE INDEX IF NOT EXISTS lecturas_por_sesion ON public.lecturas_rfid (sesion_id, ts DESC);
CREATE INDEX IF NOT EXISTS lecturas_por_epc ON public.lecturas_rfid (epc, ts DESC);
CREATE INDEX IF NOT EXISTS lecturas_recientes ON public.lecturas_rfid (ts DESC);


-- ------------------------------------------------------------
-- 4 · Las unidades con su estado  (vista, no columna)
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.unidades_bodega_vista AS
SELECT
  u.id,
  u.activo_id,
  u.epc,
  u.codigo_interno,
  u.serial,
  u.tipo_tag,
  u.ubicacion,
  u.notas,
  u.retirada,
  u.retirada_motivo,
  u.enrolada_por_nombre,
  u.created_at,
  u.updated_at,
  a.codigo        AS activo_codigo,
  a.elemento,
  a.categoria,
  CASE
    WHEN u.retirada THEN 'retirada'
    WHEN ult.tipo = 'salida' THEN 'en_evento'
    ELSE 'en_bodega'
  END AS estado,
  ult.fecha         AS ultimo_movimiento,
  ult.tipo          AS ultimo_tipo,
  ult.evento_nombre AS ultimo_evento,
  ult.project_id    AS ultimo_project_id,
  ult.responsable_nombre AS ultimo_responsable
FROM public.unidades_bodega u
JOIN public.activos a ON a.id = u.activo_id
LEFT JOIN LATERAL (
  SELECT m.tipo, m.fecha, m.evento_nombre, m.project_id, m.responsable_nombre
  FROM public.movimientos_bodega m
  WHERE m.unidad_id = u.id AND m.tipo IN ('salida', 'entrada')
  ORDER BY m.fecha DESC, m.created_at DESC
  LIMIT 1
) ult ON true;

COMMENT ON VIEW public.unidades_bodega_vista IS
  'Cada pieza etiquetada con donde esta, calculado de su ultimo movimiento. El estado no se guarda en ninguna parte.';

ALTER VIEW public.unidades_bodega_vista SET (security_invoker = on);
GRANT SELECT ON public.unidades_bodega_vista TO authenticated;


-- ------------------------------------------------------------
-- 5 · Cuanto falta por etiquetar
-- ------------------------------------------------------------
-- Hay 1.151 renglones y unas 300 etiquetas. No alcanza, y por eso la pregunta
-- operativa no es "ya etiquetamos todo" sino "de lo que mas vale, cuanto nos
-- falta". Esta vista responde eso: es la lista de trabajo del personal que
-- esta pegando tags, ordenable por valor.
CREATE OR REPLACE VIEW public.activos_etiquetado AS
SELECT
  a.id   AS activo_id,
  a.codigo,
  a.elemento,
  a.categoria,
  a.cantidad_total,
  a.en_mantenimiento,
  a.ubicacion,
  a.activo,
  COALESCE(u.etiquetadas, 0) AS etiquetadas,
  GREATEST(a.cantidad_total - COALESCE(u.etiquetadas, 0), 0) AS sin_etiquetar,
  COALESCE(u.antimetal, 0) AS con_antimetal,
  -- Las cifras se enmascaran igual que en activos_disponibilidad: esta vista
  -- se ordena por valor, y ordenar por un dato que no puedes ver es la forma
  -- mas facil de filtrarlo sin darte cuenta.
  CASE WHEN public.puede_ver_valores_bodega() THEN a.precio_unitario END AS precio_unitario,
  CASE WHEN public.puede_ver_valores_bodega()
       THEN a.precio_unitario * GREATEST(a.cantidad_total - COALESCE(u.etiquetadas, 0), 0) END
       AS valor_sin_etiquetar
FROM public.activos a
LEFT JOIN (
  SELECT activo_id,
         count(*) AS etiquetadas,
         count(*) FILTER (WHERE tipo_tag = 'antimetal') AS antimetal
  FROM public.unidades_bodega
  WHERE NOT retirada
  GROUP BY activo_id
) u ON u.activo_id = a.id;

COMMENT ON VIEW public.activos_etiquetado IS
  'Progreso de etiquetado por renglon. Es la lista de trabajo de quien esta pegando tags: cuanto falta y cuanto vale lo que falta.';

ALTER VIEW public.activos_etiquetado SET (security_invoker = on);
GRANT SELECT ON public.activos_etiquetado TO authenticated;


-- ------------------------------------------------------------
-- 6 · Quien puede
-- ------------------------------------------------------------
-- La misma puerta que el resto de la bodega: administradores y quien tenga el
-- panel bodega. No se inventa un permiso nuevo porque es la misma gente: la
-- persona que pega los tags es la que ya despacha.
ALTER TABLE public.unidades_bodega ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lecturas_rfid   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Bodega lee unidades" ON public.unidades_bodega;
CREATE POLICY "Bodega lee unidades" ON public.unidades_bodega
  FOR SELECT TO authenticated USING (public.puede_bodega());

DROP POLICY IF EXISTS "Bodega enrola unidades" ON public.unidades_bodega;
CREATE POLICY "Bodega enrola unidades" ON public.unidades_bodega
  FOR INSERT TO authenticated WITH CHECK (public.puede_bodega());

DROP POLICY IF EXISTS "Bodega corrige unidades" ON public.unidades_bodega;
CREATE POLICY "Bodega corrige unidades" ON public.unidades_bodega
  FOR UPDATE TO authenticated USING (public.puede_bodega()) WITH CHECK (public.puede_bodega());

-- Borrar una unidad no esta permitido: se marca retirada. Una unidad borrada
-- se lleva por delante los movimientos que la mencionan, y con ellos la
-- respuesta a "quien se llevo esta pieza".

DROP POLICY IF EXISTS "Bodega lee lecturas" ON public.lecturas_rfid;
CREATE POLICY "Bodega lee lecturas" ON public.lecturas_rfid
  FOR SELECT TO authenticated USING (public.puede_bodega());

DROP POLICY IF EXISTS "Bodega registra lecturas" ON public.lecturas_rfid;
CREATE POLICY "Bodega registra lecturas" ON public.lecturas_rfid
  FOR INSERT TO authenticated WITH CHECK (public.puede_bodega());

-- Sin politicas de UPDATE ni DELETE: una lectura es un hecho. Si se registro
-- mal, se corrige con un movimiento de ajuste, no borrando la evidencia.


-- ------------------------------------------------------------
-- 7 · El portal fijo habla por aqui
-- ------------------------------------------------------------
-- El lector PRO-12RF vive en la red local de la bodega y habla TCP crudo: el
-- navegador no puede abrirle un socket, y el planner se sirve por HTTPS, asi
-- que tampoco puede consultar un http:// de la red local sin que Chrome lo
-- bloquee por contenido mixto.
--
-- La solucion es que el puente que corre en el PC de la bodega INSERTE las
-- lecturas aqui, y que la pantalla las reciba por realtime. Asi el navegador
-- nunca tiene que alcanzar la red local: los dos hablan con Supabase.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.lecturas_rfid;
EXCEPTION
  WHEN duplicate_object THEN NULL;  -- ya estaba publicada
  WHEN undefined_object THEN NULL;  -- no hay publicacion realtime en este entorno
END $$;

ALTER TABLE public.lecturas_rfid REPLICA IDENTITY FULL;


-- ------------------------------------------------------------
-- Comprobacion
-- ------------------------------------------------------------
SELECT
  (SELECT count(*) FROM public.unidades_bodega)                   AS unidades_etiquetadas,
  (SELECT count(*) FROM public.lecturas_rfid)                     AS lecturas,
  (SELECT count(*) FROM public.activos WHERE activo)              AS renglones,
  (SELECT sum(sin_etiquetar) FROM public.activos_etiquetado WHERE activo) AS unidades_por_etiquetar;
