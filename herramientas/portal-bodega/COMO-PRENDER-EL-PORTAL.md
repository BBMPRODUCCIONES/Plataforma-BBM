# Portal de bodega · cómo prenderlo

El lector de la puerta (AccessPRO PRO-12RF) no puede hablarle al planner
directamente: vive en la red de la bodega y habla TCP crudo, y el planner es una
página HTTPS. El puente es el traductor. Mientras esté corriendo, lo que pasa
por la puerta aparece en el Portal del planner.

---

## Una sola vez

### 1. Crear el usuario del puente

En el planner → **Usuarios** → nuevo usuario:

- Correo: `portal.bodega@bbmproducciones.com.co` (o el que prefieras)
- Paneles: **solo Bodega**

No es una persona: es el lector. Tiene su propio usuario para que en el
historial se distinga una lectura de la puerta de una que alguien registró a
mano, y para que el día que quieras apagarlo te baste quitarle el panel.

### 2. Poner el correo y la contraseña en el `.env`

Abre `.env` (está en esta misma carpeta, con el Bloc de notas) y llena:

```
PUENTE_EMAIL=portal.bodega@bbmproducciones.com.co
PUENTE_PASSWORD=la-que-le-pusiste
```

La URL y la clave de la base ya están puestas.

**Ese archivo se queda en este computador.** No va a GitHub, no se manda por
WhatsApp, no se copia a otra parte. Es la llave de la bodega.

---

## Cada vez que vayas a despachar

1. El lector prendido y conectado por cable al PC.
2. En esta carpeta, clic derecho → **Abrir en Terminal** (o `cmd` aquí).
3. Escribir:

```
node puente-bodega.js
```

4. Dejar esa ventana abierta. En el planner, abrir **Bodega → Portal** y elegir
   Sacar o Recibir.

Para cerrar: `Ctrl+C` en la ventana del puente.

---

## Lo que vas a ver

```
  Puente de bodega · PRO-12RF -> PLANNER

[3:14:02 p. m.] base conectada como portal.bodega@bbmproducciones.com.co
[3:14:02 p. m.] lector conectado. El portal del planner ya puede escuchar.

  Deja esta ventana abierta mientras despachas.
  Para cerrar: Ctrl+C

[3:14:19 p. m.] tag E2827802000000000A0DAE14
[3:14:25 p. m.] tag E280699500004012FAF658FF
```

Cada línea `tag` es una pieza que pasó por la puerta y ya está en el planner.

---

## Si algo no cuadra

**"No pude entrar a la base"** — el correo o la contraseña del `.env` están
mal, o a ese usuario no le marcaste el panel de Bodega.

**"error con el lector: ECONNREFUSED" / "ETIMEDOUT"** — el lector está apagado,
desconectado del cable, o se le cambió la IP. Debe estar en `192.168.1.200`
puerto `100`, y la tarjeta de red del PC en `192.168.1.10`.

**"sin base: … queda en cola"** — se cayó el internet. No se perdió nada: las
lecturas quedan en `cola-pendiente.jsonl` y el puente las sube solo cuando
vuelva la conexión. Puedes seguir despachando.

**"trama que no entendí"** — alguien le movió la configuración al lector.
Tiene que estar en `First Addr 00`, `Length 16`. Con `Length 04` manda el
código recortado y no sirve.

**El puente se reconecta solo** si el lector se desconecta. No hay que
reiniciarlo.

---

## Pendiente

- El lector **de escritorio** (el chiquito, el de enrolar) todavía está en
  `Length 04` y manda códigos de 8 caracteres en vez de 24. Hay que ajustarle
  `First Addr 00` y `Length 16` en su utilidad, igual que al de la puerta.
- Prueba de alcance antes de etiquetar en serie: 5 tags, uno pegado en una
  caja de aluminio y uno en un bafle, a ver a qué distancia los agarra.
