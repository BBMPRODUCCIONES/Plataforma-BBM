-- Andres Benavidez salio; Evelin Moya (auxiliar contable) toma el correo
-- administrativo@bbmproducciones.com.co y deja auxbbm@gmail.com (bloqueado).
-- Lo que hacia auxbbm@ (verificar y cerrar costos, exportar, facturas) pasa a
-- administrativo@. Misma lista en lib/permisosCostos.ts y lib/permisosFactura.ts.

create or replace function public.puede_verificar_costos(p_email text)
returns boolean language sql immutable set search_path = public as $$
  select lower(trim(coalesce(p_email, ''))) = any (array[
    'administrativo@bbmproducciones.com.co',
    'bayron.bocanegra@bbmproducciones.com.co'
  ]);
$$;

create or replace function public.puede_exportar_costos(p_email text)
returns boolean language sql immutable set search_path = public as $f$
  select lower(trim(coalesce(p_email, ''))) = any (array[
    'administrativo@bbmproducciones.com.co',
    'abraham.varela@bbmproducciones.com.co',
    'gerencia.administrativa@bbmproducciones.com.co',
    'contabilidadbbm@gmail.com',
    'bayron.bocanegra@bbmproducciones.com.co',
    'contadorbbm@gmail.com'
  ]);
$f$;

create or replace function public.puede_gestionar_factura(p_email text)
returns boolean language sql immutable set search_path = public as $$
  select lower(trim(coalesce(p_email, ''))) = any (array[
    'administrativo@bbmproducciones.com.co',
    'abraham.varela@bbmproducciones.com.co',
    'gerencia.administrativa@bbmproducciones.com.co',
    'contabilidadbbm@gmail.com',
    'bayron.bocanegra@bbmproducciones.com.co'
  ]);
$$;
