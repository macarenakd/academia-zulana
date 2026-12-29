/* Academia Zulana · servidor de datos (Cloudflare Worker + D1)
   No guarda contraseñas: el navegador manda una clave derivada (PBKDF2) y acá
   solo queda el hash de esa clave. Las sesiones y los códigos también van con hash. */

const DIA = 86400000;
const SESION = 60 * DIA;
const INVITACION = 7 * DIA;
const MAX_CUERPO = 1_500_000;
const MAX_CAMBIOS = 200;
const PAGINA = 1000;
const COLECCIONES = ["config", "cursos", "alumnos", "inscripciones", "pagos"];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (t) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
const azar = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const normEmail = (e) => String(e || "").trim().toLowerCase();
function iguales(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
class Falla extends Error {
  constructor(status, codigo) { super(codigo); this.status = status; this.codigo = codigo; }
}

export default {
  async fetch(req, env) {
    const origen = req.headers.get("Origin");
    const permitido = String(env.ORIGENES || "").split(",").map((x) => x.trim()).includes(origen);
    const cab = { "Cache-Control": "no-store", "Vary": "Origin", "X-Content-Type-Options": "nosniff" };
    if (permitido) {
      cab["Access-Control-Allow-Origin"] = origen;
      cab["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
      cab["Access-Control-Allow-Methods"] = "GET, POST, DELETE";
      cab["Access-Control-Max-Age"] = "86400";
    }
    const responder = (cuerpo, status = 200) =>
      new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), { status, headers: { ...cab, "Content-Type": "application/json; charset=utf-8" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cab });
    if (origen && !permitido) return responder({ error: "origen" }, 403);
    try {
      return responder(await ruta(req, env.DB));
    } catch (e) {
      if (e instanceof Falla) return responder({ error: e.codigo }, e.status);
      console.error(e);
      return responder({ error: "servidor" }, 500);
    }
  },
};

async function ruta(req, DB) {
  const url = new URL(req.url);
  const r = `${req.method} ${url.pathname}`;
  if (r === "GET /") return { ok: true, app: "Academia Zulana" };
  if (r === "POST /api/entrar") return entrar(req, DB);
  if (r === "POST /api/alta") return alta(req, DB);

  const { u, hash } = await sesion(req, DB);
  if (r === "POST /api/salir") {
    await DB.prepare("DELETE FROM sesiones WHERE hash = ?").bind(hash).run();
    return { ok: true };
  }
  if (r === "GET /api/datos") return leer(url, DB);
  if (r === "POST /api/datos") return guardar(req, DB, u);

  if (u.rol !== "admin") throw new Falla(403, "permiso");
  if (r === "GET /api/usuarios") {
    const { results } = await DB.prepare("SELECT id, email, nombre, rol FROM usuarios ORDER BY nombre").all();
    return { usuarios: results };
  }
  if (r === "POST /api/invitaciones") {
    const d = await cuerpo(req);
    const email = normEmail(d.email);
    if (!EMAIL.test(email)) throw new Falla(400, "email");
    const codigo = azar(10);
    await DB.batch([
      DB.prepare("DELETE FROM invitaciones WHERE email = ? OR vence < ?").bind(email, Date.now()),
      DB.prepare("INSERT INTO invitaciones (hash, email, rol, vence) VALUES (?, ?, ?, ?)").bind(await sha(codigo), email, d.rol === "admin" ? "admin" : "usuario", Date.now() + INVITACION),
    ]);
    return { codigo };
  }
  const m = r.match(/^DELETE \/api\/usuarios\/(\d+)$/);
  if (m) {
    const id = Number(m[1]);
    if (id === u.id) throw new Falla(400, "propio");
    await DB.batch([
      DB.prepare("DELETE FROM invitaciones WHERE email = (SELECT email FROM usuarios WHERE id = ?)").bind(id),
      DB.prepare("DELETE FROM sesiones WHERE usuario = ?").bind(id),
      DB.prepare("DELETE FROM usuarios WHERE id = ?").bind(id),
    ]);
    return { ok: true };
  }
  throw new Falla(404, "ruta");
}

async function cuerpo(req) {
  if (Number(req.headers.get("Content-Length") || 0) > MAX_CUERPO) throw new Falla(413, "tamano");
  const t = await req.text();
  if (t.length > MAX_CUERPO) throw new Falla(413, "tamano");
  try {
    const d = JSON.parse(t);
    if (d && typeof d === "object") return d;
  } catch { /* sigue abajo */ }
  throw new Falla(400, "formato");
}

/* ---------- Cuentas ---------- */
async function sesion(req, DB) {
  const t = (req.headers.get("Authorization") || "").match(/^Bearer ([0-9a-f]{64})$/);
  if (!t) throw new Falla(401, "sesion");
  const hash = await sha(t[1]);
  const u = await DB.prepare("SELECT u.id, u.rol, s.vence FROM sesiones s JOIN usuarios u ON u.id = s.usuario WHERE s.hash = ? AND s.vence > ?").bind(hash, Date.now()).first();
  if (!u) throw new Falla(401, "sesion");
  // Se renueva sola mientras se use
  if (u.vence - Date.now() < SESION / 2) await DB.prepare("UPDATE sesiones SET vence = ? WHERE hash = ?").bind(Date.now() + SESION, hash).run();
  return { u, hash };
}
async function nuevaSesion(DB, id) {
  const token = azar(32);
  await DB.batch([
    DB.prepare("DELETE FROM sesiones WHERE vence < ?").bind(Date.now()),
    DB.prepare("INSERT INTO sesiones (hash, usuario, vence) VALUES (?, ?, ?)").bind(await sha(token), id, Date.now() + SESION),
  ]);
  return token;
}
// Frena a quien prueba contraseñas o códigos al azar. Se anota el intento antes de comprobarlo.
async function frenar(req, DB, email) {
  const ip = await sha("ip|" + (req.headers.get("CF-Connecting-IP") || "local"));
  const cuenta = await sha("mail|" + email);
  const desde = Date.now() - 15 * 60000;
  const [, , , c] = await DB.batch([
    DB.prepare("DELETE FROM intentos WHERE fecha < ?").bind(desde),
    DB.prepare("INSERT INTO intentos VALUES (?, ?)").bind(ip, Date.now()),
    DB.prepare("INSERT INTO intentos VALUES (?, ?)").bind(cuenta, Date.now()),
    DB.prepare("SELECT (SELECT COUNT(*) FROM intentos WHERE clave = ?1) AS ip, (SELECT COUNT(*) FROM intentos WHERE clave = ?2) AS cuenta").bind(ip, cuenta),
  ]);
  if (c.results[0].ip > 30 || c.results[0].cuenta > 10) throw new Falla(429, "intentos");
  return () => DB.prepare("DELETE FROM intentos WHERE clave IN (?, ?)").bind(ip, cuenta).run();
}
const claveValida = (c) => typeof c === "string" && /^[0-9a-f]{64}$/.test(c);

async function entrar(req, DB) {
  const d = await cuerpo(req);
  const email = normEmail(d.email);
  if (!EMAIL.test(email) || !claveValida(d.clave)) throw new Falla(401, "datos");
  const ok = await frenar(req, DB, email);
  const u = await DB.prepare("SELECT * FROM usuarios WHERE email = ?").bind(email).first();
  const h = await sha((u ? u.sal : "-") + d.clave);
  if (!u || !iguales(h, u.hash)) throw new Falla(401, "datos");
  await ok();
  return { token: await nuevaSesion(DB, u.id), usuario: { email: u.email, nombre: u.nombre, rol: u.rol } };
}

async function alta(req, DB) {
  const d = await cuerpo(req);
  const email = normEmail(d.email);
  const nombre = String(d.nombre || "").trim().slice(0, 80);
  if (!EMAIL.test(email)) throw new Falla(400, "email");
  if (!nombre || !claveValida(d.clave)) throw new Falla(400, "formato");
  const ok = await frenar(req, DB, email);
  const hashCodigo = await sha(String(d.codigo || "").trim().toLowerCase());
  // El código se gasta en el mismo paso en que se comprueba. Uno sin mail no sirve para pisar una cuenta que ya existe.
  const inv = await DB.prepare(
    "DELETE FROM invitaciones WHERE hash = ?1 AND vence > ?2 AND (email = ?3 OR (email IS NULL AND NOT EXISTS (SELECT 1 FROM usuarios WHERE email = ?3))) RETURNING rol"
  ).bind(hashCodigo, Date.now(), email).first();
  if (!inv) throw new Falla(400, "codigo");
  const sal = azar(16);
  const u = await DB.prepare(
    "INSERT INTO usuarios (email, nombre, rol, sal, hash, creado) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO UPDATE SET nombre = excluded.nombre, rol = excluded.rol, sal = excluded.sal, hash = excluded.hash RETURNING id"
  ).bind(email, nombre, inv.rol, sal, await sha(sal + d.clave), Date.now()).first();
  await DB.prepare("DELETE FROM sesiones WHERE usuario = ?").bind(u.id).run();
  await ok();
  return { token: await nuevaSesion(DB, u.id), usuario: { email, nombre, rol: inv.rol } };
}

/* ---------- Datos ---------- */
async function leer(url, DB) {
  const desde = Math.max(0, Math.floor(Number(url.searchParams.get("desde")) || 0));
  let { results: f } = await DB.prepare("SELECT col, id, json, rev FROM registros WHERE rev > ? ORDER BY rev LIMIT ?").bind(desde, PAGINA).all();
  const mas = f.length === PAGINA;
  // Un mismo guardado comparte rev: si la página lo corta, queda entero para la próxima
  if (mas) { const ult = f[f.length - 1].rev; f = f.filter((x) => x.rev !== ult); }
  const hasta = f.length ? f[f.length - 1].rev : desde;
  return `{"hasta":${hasta},"mas":${mas},"registros":[${f.map((x) => `[${JSON.stringify(x.col)},${JSON.stringify(x.id)},${x.rev},${x.json ?? "null"}]`).join(",")}]}`;
}

async function guardar(req, DB, u) {
  const { cambios } = await cuerpo(req);
  if (!Array.isArray(cambios) || !cambios.length || cambios.length > MAX_CAMBIOS) throw new Falla(400, "formato");
  const vistos = new Set();
  const filas = cambios.map((c) => {
    const [col, id, base, dato] = Array.isArray(c) ? c : [];
    const k = `${col}/${id}`;
    if (!COLECCIONES.includes(col) || typeof id !== "string" || !/^[\w.-]{1,80}$/.test(id) || !Number.isInteger(base) || vistos.has(k)) throw new Falla(400, "formato");
    if (dato !== null && (typeof dato !== "object" || Array.isArray(dato) || (col !== "config" && dato.id !== id))) throw new Falla(400, "formato");
    vistos.add(k);
    return { col, id, base, json: dato === null ? null : JSON.stringify(dato) };
  });
  // Todo en una transacción. Solo se guarda lo que partió de la última versión;
  // lo demás se devuelve como no aceptado y el dispositivo lo combina y reintenta.
  const [, , r] = await DB.batch([
    DB.prepare("UPDATE meta SET valor = valor + 1 WHERE clave = 'rev'"),
    DB.prepare(`INSERT INTO registros (col, id, json, rev, por, fecha)
      SELECT j.value ->> 'col', j.value ->> 'id', j.value ->> 'json', (SELECT valor FROM meta WHERE clave = 'rev'), ?2, ?3
      FROM json_each(?1) j
      WHERE NOT EXISTS (SELECT 1 FROM registros r WHERE r.col = j.value ->> 'col' AND r.id = j.value ->> 'id' AND r.rev <> (j.value ->> 'base'))
      ON CONFLICT (col, id) DO UPDATE SET json = excluded.json, rev = excluded.rev, por = excluded.por, fecha = excluded.fecha`).bind(JSON.stringify(filas), u.id, Date.now()),
    DB.prepare("SELECT col, id, rev FROM registros WHERE rev = (SELECT valor FROM meta WHERE clave = 'rev')"),
  ]);
  return { rev: r.results[0]?.rev ?? null, aceptados: r.results.map((x) => [x.col, x.id]) };
}
