/**
 * Puente de bodega · PRO-12RF  ->  PLANNER
 * ---------------------------------------------------------------------------
 * El lector de la puerta vive en la red local y habla TCP crudo. El planner se
 * sirve por HTTPS, y un navegador no puede abrir un socket TCP ni consultar un
 * http:// de la red local sin que Chrome lo bloquee. Asi que no hay forma de
 * que se hablen directo, por bien configurados que esten.
 *
 * Este programa es el traductor: oye al lector por el socket y mete cada
 * lectura en la base. El planner las recibe de la base en vivo. Los dos hablan
 * con Supabase; ninguno toca la red del otro.
 *
 *   node puente-bodega.js
 *
 * Se queda corriendo. Mientras este abierto, lo que pase por la puerta aparece
 * en el Portal del planner. Cierra con Ctrl+C.
 * ---------------------------------------------------------------------------
 */

const net = require("net");
const fs = require("fs");
const path = require("path");

// --------------------------------------------------------------- configuracion
function leerEnv() {
  const archivo = path.join(__dirname, ".env");
  if (!fs.existsSync(archivo)) {
    console.error("\n  Falta el archivo .env al lado de este programa.\n");
    process.exit(1);
  }
  const env = {};
  for (const linea of fs.readFileSync(archivo, "utf8").split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/);
    // Las comillas sobran: vienen del .env del planner y romperian la URL.
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = leerEnv();
const URL_BASE = env.SUPABASE_URL;
const ANON = env.SUPABASE_ANON_KEY;
const CORREO = env.PUENTE_EMAIL;
const CLAVE = env.PUENTE_PASSWORD;
const IP = env.LECTOR_IP || "192.168.1.200";
const PUERTO = Number(env.LECTOR_PUERTO || 100);

if (!URL_BASE || !ANON) { console.error("\n  El .env no tiene SUPABASE_URL o SUPABASE_ANON_KEY.\n"); process.exit(1); }
if (!CORREO || !CLAVE) {
  console.error("\n  Falta llenar PUENTE_EMAIL y PUENTE_PASSWORD en el .env.");
  console.error("  Es un usuario del planner con el panel de Bodega marcado.\n");
  process.exit(1);
}

const hora = () => new Date().toLocaleTimeString("es-CO");
const log = (t) => console.log(`[${hora()}] ${t}`);

// --------------------------------------------------------------- sesion
/**
 * El puente entra a la base como un usuario mas, no con una llave maestra.
 * Asi las mismas reglas que aplican a una persona aplican al puente: si
 * manana se le quita el panel de Bodega a ese usuario, el puente deja de
 * escribir, y eso es exactamente lo que deberia pasar.
 */
let token = null;
let venceEn = 0;

async function entrar() {
  const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: CORREO, password: CLAVE }),
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error(`no se pudo entrar a la base (${r.status}): ${t.slice(0, 200)}`);
  }
  const d = await r.json();
  token = d.access_token;
  // Se renueva un minuto antes de vencer, para que nunca caduque en mitad de
  // un despacho.
  venceEn = Date.now() + (d.expires_in - 60) * 1000;
  return d.user?.email || CORREO;
}

async function sesionViva() {
  if (!token || Date.now() >= venceEn) await entrar();
}

// --------------------------------------------------------------- la cola
/**
 * Sin internet la bodega no para.
 *
 * Si la base no contesta, la lectura se guarda en disco y se sube sola cuando
 * vuelva la conexion. Perder una lectura es perder la prueba de que un equipo
 * paso por la puerta, y esa prueba es justo la que hace falta el dia que
 * alguien discuta un faltante.
 */
const COLA = path.join(__dirname, "cola-pendiente.jsonl");
let subiendo = false;

function encolar(fila) {
  fs.appendFileSync(COLA, JSON.stringify(fila) + "\n");
}

async function subirCola() {
  if (subiendo || !fs.existsSync(COLA)) return;
  subiendo = true;
  try {
    const lineas = fs.readFileSync(COLA, "utf8").split("\n").filter(Boolean);
    if (!lineas.length) { fs.unlinkSync(COLA); return; }
    await sesionViva();
    const quedan = [];
    for (const l of lineas) {
      try {
        await insertar(JSON.parse(l), false);
      } catch {
        quedan.push(l);
      }
    }
    if (quedan.length) fs.writeFileSync(COLA, quedan.join("\n") + "\n");
    else { fs.unlinkSync(COLA); log(`cola vaciada: ${lineas.length} lectura(s) subida(s)`); }
  } catch {
    /* seguira intentando en el proximo ciclo */
  } finally {
    subiendo = false;
  }
}

async function insertar(fila, puedeEncolar = true) {
  try {
    await sesionViva();
    const r = await fetch(`${URL_BASE}/rest/v1/lecturas_rfid`, {
      method: "POST",
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(fila),
    });
    if (!r.ok) {
      const t = await r.text();
      // 401 = el token caduco; se fuerza a entrar de nuevo en el proximo intento
      if (r.status === 401) token = null;
      throw new Error(`${r.status} ${t.slice(0, 160)}`);
    }
    return true;
  } catch (e) {
    if (puedeEncolar) {
      encolar(fila);
      log(`sin base: ${fila.epc.slice(-8)} queda en cola (${e.message})`);
    }
    throw e;
  }
}

// --------------------------------------------------------------- el lector
/**
 * La trama del PRO-12RF, tal como la mide este equipo:
 *
 *   02  "C8"  "11"  "00" + <EPC 24 hex> + <cola>  0D 0A
 *   STX tipo  largo        <-- lo unico que importa -->
 *
 * El EPC va en texto, no en binario: el lector manda los caracteres "E2",
 * "82", ... uno por uno. Por eso se lee como ASCII y no como bytes.
 *
 * Se busca por posicion y se comprueba; si algun dia el formato cambia, el
 * programa lo dice en vez de inventarse un EPC, que seria peor.
 */
function epcDeLaTrama(buf) {
  const texto = buf.toString("latin1").replace(/[\x00-\x1F]/g, "");
  if (!texto.startsWith("C8")) return null;
  const cuerpo = texto.slice(4); // sin el tipo y el largo
  const porPosicion = cuerpo.slice(2, 26);
  if (/^[0-9A-F]{24}$/.test(porPosicion) && porPosicion !== "0".repeat(24)) return porPosicion;
  // Respaldo: los tags de BBM empiezan en E2. Si la posicion falla, se busca.
  const m = cuerpo.match(/E2[0-9A-F]{22}/);
  return m ? m[0] : null;
}

/** El mismo tag quieto frente al lector llega muchas veces por segundo. */
const vistos = new Map();
const VENTANA = 3000;
function repetido(epc) {
  const ahora = Date.now();
  const antes = vistos.get(epc);
  if (antes !== undefined && ahora - antes < VENTANA) return true;
  vistos.set(epc, ahora);
  if (vistos.size > 500) for (const [k, t] of vistos) if (ahora - t > VENTANA) vistos.delete(k);
  return false;
}

let leidas = 0, subidas = 0, desconocidas = 0;

function conectar() {
  log(`conectando al lector ${IP}:${PUERTO} …`);
  const sock = net.createConnection({ host: IP, port: PUERTO });
  sock.setNoDelay(true);
  let resto = "";

  sock.on("connect", () => {
    log(`lector conectado. El portal del planner ya puede escuchar.`);
    console.log("\n  Deja esta ventana abierta mientras despachas.");
    console.log("  Para cerrar: Ctrl+C\n");
  });

  sock.on("data", (buf) => {
    // Las tramas llegan separadas por CR/LF, pero TCP puede partirlas o
    // juntarlas: se acumula y se corta por el salto de linea.
    resto += buf.toString("latin1");
    const partes = resto.split(/\r?\n/);
    resto = partes.pop() || "";
    for (const p of partes) {
      if (!p.trim()) continue;
      leidas++;
      const epc = epcDeLaTrama(Buffer.from(p, "latin1"));
      if (!epc) {
        desconocidas++;
        log(`trama que no entendi: ${p.replace(/[^\x20-\x7E]/g, ".").slice(0, 60)}`);
        continue;
      }
      if (repetido(epc)) continue;
      log(`tag ${epc}`);
      insertar({ epc, lector: "portal" })
        .then(() => { subidas++; })
        .catch(() => {});
    }
  });

  sock.on("error", (e) => log(`error con el lector: ${e.message}`));
  sock.on("close", () => {
    log("el lector se desconecto. Reintentando en 5 s …");
    setTimeout(conectar, 5000);
  });
}

// --------------------------------------------------------------- arranque
(async () => {
  console.log("\n  Puente de bodega · PRO-12RF -> PLANNER\n");
  try {
    const quien = await entrar();
    log(`base conectada como ${quien}`);
  } catch (e) {
    console.error(`\n  No pude entrar a la base: ${e.message}`);
    console.error("  Revisa PUENTE_EMAIL y PUENTE_PASSWORD en el .env, y que");
    console.error("  ese usuario tenga marcado el panel de Bodega.\n");
    process.exit(1);
  }
  await subirCola();
  setInterval(subirCola, 15000);
  conectar();
})();

process.on("SIGINT", () => {
  console.log(`\n\n  ${leidas} trama(s) · ${subidas} lectura(s) subida(s)` +
              (desconocidas ? ` · ${desconocidas} sin entender` : ""));
  console.log("  Puente cerrado.\n");
  process.exit(0);
});
