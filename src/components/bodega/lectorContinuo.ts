import { useCallback, useRef } from "react";

/**
 * El filtro de lectura continua.
 *
 * El lector de escritorio y el portal fijo no leen "una vez": leen todo el
 * tiempo, y el mismo tag llega decenas de veces por segundo mientras esté a
 * su alcance. Sin este filtro, pasar una pieza por la puerta escribiria
 * cientos de lecturas en la base en un par de segundos, y etiquetar con el
 * lector de escritorio intentaria asignar el mismo tag una y otra vez.
 *
 * La ventana es de 3 segundos y se cuenta por tag, no por pantalla: dos
 * piezas distintas pasando juntas tienen que registrarse las dos. Lo que se
 * descarta es la repeticion del mismo EPC, que nunca significa "paso dos
 * veces" sino "sigue ahi".
 */
export function useFiltroDeRepetidos(ventanaMs = 3000) {
  const vistos = useRef<Map<string, number>>(new Map());

  const esRepetido = useCallback(
    (epc: string) => {
      const ahora = Date.now();
      const antes = vistos.current.get(epc);
      if (antes !== undefined && ahora - antes < ventanaMs) return true;
      vistos.current.set(epc, ahora);
      // La memoria se limpia sola: sin esto, una jornada de bodega deja miles
      // de EPC en el mapa y el filtro se vuelve el problema.
      if (vistos.current.size > 400) {
        for (const [k, t] of vistos.current) {
          if (ahora - t > ventanaMs) vistos.current.delete(k);
        }
      }
      return false;
    },
    [ventanaMs]
  );

  const olvidar = useCallback(() => vistos.current.clear(), []);

  return { esRepetido, olvidar };
}
