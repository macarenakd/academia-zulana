/* =========================================================
   Sincronización con la nube (Cloudflare)
   La app sigue trabajando con los datos del navegador; esto los
   mantiene iguales en todos los dispositivos. Sin conexión se puede
   seguir cargando: los cambios se envían cuando vuelve.
   Usa db, save, render, toast, etc. de app.js.
   ========================================================= */
const Nube = (() => {
  const url = (typeof NUBE_URL === "string" ? NUBE_URL : "").replace(/\/+$/, "");
  const activa = !!url;
  const SESION_KEY = "zulana-nube-sesion", ESTADO_KEY = "zulana-nube-estado", RESPALDO_KEY = "zulana-respaldo-local";
  const COLS = ["cursos", "alumnos", "inscripciones", "pagos"];
  const leerLS = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

  let ses = activa ? leerLS(SESION_KEY) : null; // { token, usuario }
  let cursor = 0;          // último cambio de la nube que ya tenemos
  let revs = {};           // "col/id" → número de cambio
  let base = new Map();    // "col/id" → JSON tal como está en la nube
  let enCurso = null, otraVez = false, timer = null, pintarPendiente = false, iniciada = false, estado = "";
  let alEmpezar = () => {};

  /* ----- La base de la app vista como registros sueltos ----- */
  const registros = (d) => {
    const m = new Map();
    for (const [k, v] of Object.entries(d.config || {})) if (v !== undefined) m.set(`config/${k}`, JSON.stringify({ v }));
    for (const c of COLS) for (const x of d[c] || []) m.set(`${c}/${x.id}`, JSON.stringify(x));
    return m;
  };
  const partir = (k) => { const i = k.indexOf("/"); return [k.slice(0, i), k.slice(i + 1)]; };
  const quitar = (k) => {
    const [c, id] = partir(k);
    if (c === "config") delete db.config[id];
    else { const i = db[c].findIndex((x) => x.id === id); if (i >= 0) db[c].splice(i, 1); }
  };
  // Cambia el objeto en su lugar: si hay un formulario abierto con ese alumno, sigue apuntando al mismo
  const poner = (k, dato) => {
    const [c, id] = partir(k);
    if (c === "config") { db.config[id] = dato.v; return; }
    const x = db[c].find((y) => y.id === id);
    if (!x) { db[c].push(dato); return; }
    for (const p of Object.keys(x)) delete x[p];
    Object.assign(x, dato);
  };
  // Los ajustes los cambia solo la titular. En los demás dispositivos la app completa algunos sola (IPC, estado del
  // envío de mails): eso queda ahí, no se envía, y siempre manda lo que llega de la nube.
  let limitado = false; // se recuerda aunque venza la sesión, para no perder ajustes de la titular sin enviar
  const ajeno = (k) => { if (ses) limitado = !esTitular(); return limitado && k.startsWith("config/"); };
  const pendientes = (ahora = registros(db)) => {
    const p = [];
    for (const [k, j] of ahora) if (base.get(k) !== j && !ajeno(k)) p.push([k, j]);
    for (const k of base.keys()) if (!ahora.has(k) && !ajeno(k)) p.push([k, null]);
    return p;
  };

  /* ----- Memoria en este dispositivo ----- */
  function recordar() {
    // De lo que falta enviar se guarda cómo estaba en la nube; el resto es igual a lo que ya hay en la app
    const falta = {};
    for (const [k] of pendientes()) falta[k] = base.get(k) ?? null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    localStorage.setItem(ESTADO_KEY, JSON.stringify({ cursor, revs, falta }));
  }
  function recuperar() {
    const e = leerLS(ESTADO_KEY), d = leerLS(STORAGE_KEY);
    base = new Map(); revs = {}; cursor = 0;
    if (!e || !d) return false; // si se perdieron los datos locales se vuelve a bajar todo, nunca se interpreta como borrado
    base = registros(d);
    for (const [k, j] of Object.entries(e.falta || {})) j === null ? base.delete(k) : base.set(k, j);
    revs = e.revs || {}; cursor = e.cursor || 0;
    return true;
  }

  /* ----- Servidor ----- */
  async function pedir(metodo, ruta, datos) {
    let r;
    try {
      r = await fetch(url + ruta, {
        method: metodo, cache: "no-store", signal: AbortSignal.timeout(30000),
        headers: { ...(ses ? { Authorization: `Bearer ${ses.token}` } : {}), ...(datos ? { "Content-Type": "application/json" } : {}) },
        body: datos ? JSON.stringify(datos) : undefined,
      });
    } catch { throw Object.assign(new Error("red"), { codigo: "red" }); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw Object.assign(new Error("error"), { codigo: d?.error || "servidor", status: r.status });
    return d;
  }
  // La contraseña no sale del dispositivo: se manda una clave derivada de ella
  async function derivar(email, pass) {
    const te = new TextEncoder();
    const k = await crypto.subtle.importKey("raw", te.encode(pass.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
    const b = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt: te.encode(`academia-zulana|${email.trim().toLowerCase()}`) }, k, 256);
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  /* ----- Sincronizar ----- */
  // Un cambio que llega de la nube. Si acá también se tocó ese registro, se combinan campo por campo.
  function recibir([c, id, rev, dato], locales) {
    const k = `${c}/${id}`;
    const antes = base.get(k), local = locales.get(k);
    const tocado = local !== antes && !ajeno(k);
    revs[k] = rev;
    if (dato === null) { base.delete(k); if (local !== undefined) { quitar(k); return true; } return false; }
    const nuevo = JSON.stringify(dato);
    base.set(k, nuevo);
    if (nuevo === local) return false;
    if (!tocado) { poner(k, dato); return true; }
    if (local === undefined) return false; // se borró acá: el borrado se envía después
    const mio = JSON.parse(local), era = antes ? JSON.parse(antes) : null, junto = { ...dato };
    if (era) for (const p of new Set([...Object.keys(mio), ...Object.keys(era)])) {
      if (JSON.stringify(mio[p]) === JSON.stringify(era[p])) continue;
      if (p in mio) junto[p] = mio[p]; else delete junto[p];
    }
    poner(k, junto);
    return true;
  }
  async function bajar() {
    let cambio = false, mas = true;
    while (mas) {
      const d = await pedir("GET", `/api/datos?desde=${cursor}`);
      const locales = registros(db);
      for (const r of d.registros) if (recibir(r, locales)) cambio = true;
      cursor = d.hasta; mas = d.mas;
      recordar();
    }
    return cambio;
  }
  async function subir() {
    let rechazados = false;
    const cola = pendientes();
    while (cola.length) {
      const lote = [];
      for (let peso = 0; cola.length && lote.length < 200 && (!lote.length || peso + (cola[0][1]?.length || 0) < 400000);) { const x = cola.shift(); peso += x[1]?.length || 0; lote.push(x); }
      const d = await pedir("POST", "/api/datos", { cambios: lote.map(([k, j]) => [...partir(k), revs[k] || 0, j === null ? null : JSON.parse(j)]) });
      const ok = new Set(d.aceptados.map(([c, id]) => `${c}/${id}`));
      for (const [k, j] of lote) {
        if (!ok.has(k)) { rechazados = true; continue; }
        revs[k] = d.rev;
        if (j === null) base.delete(k); else base.set(k, j);
      }
      recordar();
    }
    return rechazados;
  }
  function sincronizar() {
    if (!activa || !ses) return Promise.resolve(false);
    if (enCurso) { otraVez = true; return enCurso; }
    clearTimeout(timer);
    enCurso = (async () => {
      try {
        let cambio = await bajar();
        for (let i = 0; i < 5 && pendientes().length; i++) {
          mostrar("guardando");
          if (!(await subir())) break;
          cambio = (await bajar()) || cambio;
        }
        mostrar(pendientes().length ? "guardando" : "ok");
        if (cambio && iniciada) pintar();
        return true;
      } catch (e) {
        if (e.codigo === "sesion") { ses = null; localStorage.removeItem(SESION_KEY); pantallaEntrar("Tu sesión venció. Entrá de nuevo; lo que cargaste sigue guardado."); }
        else if (e.codigo === "masivo") recuperarBorrados();
        else { if (!e.codigo) console.error(e); mostrar(e.codigo === "red" ? "sinred" : "error"); }
        return false;
      } finally {
        enCurso = null;
        const ya = otraVez; otraVez = false;
        programar(ya ? 300 : 20000);
      }
    })();
    return enCurso;
  }
  // El servidor no deja que alguien que no es titular borre los datos de muchos alumnos juntos: lo borrado vuelve
  function recuperarBorrados() {
    for (const [k, j] of pendientes()) if (j === null) poner(k, JSON.parse(base.get(k)));
    recordar();
    otraVez = true; // para enviar el resto de los cambios
    if (iniciada) render();
    toast("Solo la titular puede borrar tantos datos juntos. No se borró nada.");
  }
  function programar(ms) {
    clearTimeout(timer);
    if (ses && !document.hidden) timer = setTimeout(sincronizar, ms);
  }
  // Lo llama save() cada vez que la app guarda algo
  function cambio() {
    if (!iniciada) return;
    recordar(); // también con la sesión vencida, para que lo cargado se envíe al volver a entrar
    if (!ses || !pendientes().length) return;
    mostrar("guardando");
    if (enCurso) otraVez = true; else programar(600);
  }
  // No se redibuja la pantalla mientras alguien escribe o tiene una ventana abierta
  function pintar() {
    const f = document.activeElement;
    const ocupado = $("#modal").open || ["ajustes", "movimientos"].includes(currentView) || (f && $("#app").contains(f) && /^(INPUT|SELECT|TEXTAREA)$/.test(f.tagName));
    pintarPendiente = ocupado;
    if (!ocupado) render();
  }

  /* ----- Pantallas ----- */
  const TEXTOS = { ok: "Guardado en la nube", guardando: "Guardando…", sinred: "Sin conexión: se guarda al volver", error: "No se pudo guardar en la nube. Reintentando…" };
  function mostrar(e) {
    estado = e;
    const el = $("#nube-estado");
    el.hidden = !ses;
    $("#nube-salir").hidden = !ses;
    $("#tab-movimientos").hidden = !ses || !esTitular();
    $("#tab-ajustes").hidden = !!ses && !esTitular();
    el.className = `nube-estado ${e}`;
    el.textContent = TEXTOS[e] || "";
  }
  const ERRORES = {
    red: "No hay conexión con el servidor. Revisá internet y probá de nuevo.",
    datos: "El mail o la contraseña no coinciden.",
    codigo: "El código no sirve: ya se usó, venció o es de otro mail.",
    intentos: "Demasiados intentos. Esperá 15 minutos y probá de nuevo.",
    email: "Revisá el mail.",
    propio: "No podés quitar tu propia cuenta.",
  };
  const textoError = (e) => ERRORES[e.codigo] || "Algo falló. Probá de nuevo.";

  function pantallaEntrar(aviso = "", crear = false) {
    if ($("#modal").open) $("#modal").close();
    document.body.classList.add("sin-sesion");
    mostrar("");
    $("#app").innerHTML = `<form class="card entrar" id="f-entrar">
      <img src="${LOGO_SRC}" alt="Zulana">
      <h2>${crear ? "Crear tu cuenta" : "Entrar"}</h2>
      ${aviso ? `<p class="muted">${esc(aviso)}</p>` : ""}
      ${crear ? `<div class="field"><label>Código de acceso</label><input name="codigo" required autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="field"><label>Nombre</label><input name="nombre" required maxlength="80" autocomplete="name"></div>` : ""}
      <div class="field"><label>Mail</label><input name="email" type="email" required autocomplete="username"></div>
      <div class="field"><label>Contraseña${crear ? " (10 caracteres o más)" : ""}</label><input name="pass" type="password" required ${crear ? 'minlength="10"' : ""} autocomplete="${crear ? "new-password" : "current-password"}"></div>
      ${crear ? `<div class="field"><label>Repetir contraseña</label><input name="pass2" type="password" required autocomplete="new-password"></div>` : ""}
      <p class="entrar-error" id="entrar-error" role="alert"></p>
      <button class="btn bordo" type="submit">${crear ? "Crear cuenta" : "Entrar"}</button>
      <button class="btn link" type="button" id="entrar-otro">${crear ? "Ya tengo cuenta" : "Tengo un código de acceso"}</button>
      ${crear ? "" : `<p class="muted">¿Olvidaste la contraseña? Pedile un código nuevo a quien administra la app.</p>`}
    </form>`;
    $("#entrar-otro").onclick = () => pantallaEntrar("", !crear);
    $("#f-entrar").onsubmit = async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target).entries());
      const error = (t) => { $("#entrar-error").textContent = t; };
      if (crear && d.pass !== d.pass2) return error("Las contraseñas no son iguales.");
      const boton = ev.target.querySelector("[type=submit]");
      boton.disabled = true; error("");
      try {
        const clave = await derivar(d.email, d.pass);
        const r = await pedir("POST", crear ? "/api/alta" : "/api/entrar", { email: d.email, clave, codigo: d.codigo, nombre: d.nombre });
        ses = { token: r.token, usuario: r.usuario };
        await primerIngreso();
        localStorage.setItem(SESION_KEY, JSON.stringify(ses));
        empezar();
      } catch (e) {
        if (!e.codigo) console.error(e);
        ses = null;
        error(textoError(e)); boton.disabled = false;
      }
    };
  }

  // Primera vez en este dispositivo: decide qué pasa con lo que ya había en el navegador
  async function primerIngreso() {
    if (recuperar()) return;
    const locales = db.alumnos.length + db.cursos.length + db.pagos.length;
    const nube = await pedir("GET", "/api/datos?desde=0");
    const vacia = !nube.registros.some((r) => r[0] !== "config" && r[3]);
    const subirLocal = vacia && locales > 0 && confirm(`Este dispositivo tiene ${db.alumnos.length} alumnos y ${db.pagos.length} pagos cargados.\n\nAceptar: subirlos a la nube.\nCancelar: empezar con la nube vacía (si eran datos de prueba).`);
    if (!subirLocal) {
      if (locales) localStorage.setItem(RESPALDO_KEY, JSON.stringify(db)); // no se pierde: queda para descargar en Ajustes
      const config = db.config;
      db = defaultData();
      if (vacia) db.config = config; else db.config = {}; // los ajustes de la nube mandan
    }
  }
  function empezar() {
    document.body.classList.remove("sin-sesion");
    mostrar("guardando");
    sincronizar().then((ok) => {
      if (!ses) return;
      if (!ok && !cursor && !base.size && !localStorage.getItem(ESTADO_KEY)) {
        // Dispositivo nuevo sin conexión: no se muestra una app vacía como si no hubiera datos
        ses = null; localStorage.removeItem(SESION_KEY);
        return pantallaEntrar("No se pudieron bajar los datos. Revisá la conexión y entrá de nuevo.");
      }
      db.config = { ...defaultData().config, ...db.config };
      iniciada = true;
      alEmpezar();
      save();
    });
  }
  function iniciar(fn) {
    alEmpezar = fn;
    $("#nube-salir").onclick = () => { if (confirm("¿Cerrar sesión en este dispositivo?")) salir(); };
    document.addEventListener("visibilitychange", () => { if (!document.hidden || pendientes().length) sincronizar(); else clearTimeout(timer); });
    window.addEventListener("online", () => sincronizar());
    setInterval(() => { if (pintarPendiente && ses) pintar(); }, 1500);
    if (ses && recuperar()) empezar();
    else { ses = null; pantallaEntrar(); }
  }
  async function salir() {
    await sincronizar();
    if (pendientes().length && !confirm("Hay cambios que todavía no se guardaron en la nube y se van a perder. ¿Salir igual?")) return;
    try { await pedir("POST", "/api/salir"); } catch { /* sin conexión: la sesión vence sola */ }
    ses = null;
    [SESION_KEY, ESTADO_KEY, STORAGE_KEY].forEach((k) => localStorage.removeItem(k));
    location.reload();
  }

  /* ----- Ajustes ----- */
  function tarjeta() {
    if (!activa || !ses) return "";
    const u = ses.usuario;
    return `<div class="card">
      <h2>Cuenta</h2>
      <p>${esc(u.nombre)} <span class="muted">· ${esc(u.email)}</span></p>
      <p class="muted">Los datos se guardan en la nube y se ven en todos los dispositivos donde entres con tu cuenta.</p>
      ${u.rol === "admin" ? `<h3 class="form-sub">Personas con acceso</h3><div id="nube-usuarios" class="muted">Cargando…</div>` : ""}
      <div class="toolbar" style="margin-top:14px">
        ${u.rol === "admin" ? '<button class="btn bordo" id="nube-invitar">Dar acceso a otra persona</button>' : ""}
        ${localStorage.getItem(RESPALDO_KEY) ? '<button class="btn ghost" id="nube-respaldo">Descargar lo que había antes en este dispositivo</button>' : ""}
        ${u.rol === "admin" ? '<button class="btn ghost" data-go="movimientos">Ver movimientos</button>' : ""}
      </div>
    </div>`;
  }
  async function listar() {
    const el = $("#nube-usuarios");
    if (!el) return;
    try {
      const { usuarios } = await pedir("GET", "/api/usuarios");
      el.className = "";
      el.innerHTML = usuarios.map((x) => `<div class="nube-persona"><span>${esc(x.nombre)} <span class="muted">· ${esc(x.email)}${x.rol === "admin" ? " · administra" : ""}</span></span>${x.email === ses.usuario.email ? "" : `<button class="btn link danger" data-quitar="${x.id}">Quitar acceso</button>`}</div>`).join("");
      el.querySelectorAll("[data-quitar]").forEach((b) => (b.onclick = async () => {
        if (!confirm("¿Quitarle el acceso a esta persona? Los datos que cargó no se borran.")) return;
        try { await pedir("DELETE", `/api/usuarios/${b.dataset.quitar}`); toast("Acceso quitado"); } catch (e) { toast(textoError(e)); }
        listar();
      }));
    } catch (e) { el.textContent = textoError(e); }
  }
  /* ----- Movimientos (solo titular) ----- */
  const filtro = { usuario: "", col: "", q: "" };
  const TIPOS = { pagos: "Pagos", inscripciones: "Inscripciones", alumnos: "Alumnos", cursos: "Cursos", config: "Ajustes", accesos: "Accesos" };
  const CAMPOS = {
    nombre: "nombre", apellido: "apellido", dni: "DNI", fechaNacimiento: "fecha de nacimiento", nacionalidad: "nacionalidad", domicilio: "domicilio", localidad: "localidad",
    telefono: "celular", telTutor: "celular del tutor", telUrgencias: "celular de urgencias", email: "mail", comoConocio: "cómo nos conoció", enfermedad: "enfermedad", medicacion: "medicación", notas: "notas",
    cuotaMensual: "cuota mensual", matricula: "matrícula", duracionMeses: "duración en meses", horario: "horario", descripcion: "descripción", tipoHorario: "tipo de horario",
    fechaInicio: "fecha de comienzo", fechaInscripcion: "fecha de inscripción", estado: "estado", activo: "estado", cursoId: "curso", monto: "monto", fecha: "fecha", metodo: "medio de pago", nota: "observaciones",
  };
  const CONFIG = {
    diaVencimiento: "el día de vencimiento", recargos: "los recargos", recargosDesde: "desde cuándo se aplican los recargos", mailAcademia: "el mail de la academia", redondeo: "el redondeo de los aumentos", msgAumento: "el mensaje de aumento",
    formUrl: "la conexión del formulario online", formClave: "la clave del formulario online", hostUrl: "la conexión de los recibos por mail", hostClave: "la clave de los recibos por mail",
  };
  const valor = (k, v) => {
    if (k === "activo") return v === false ? "Inactivo" : "Activo";
    if (v === undefined || v === null || v === "") return "vacío";
    if (["cuotaMensual", "matricula", "monto"].includes(k)) return money(v);
    if (k === "cursoId") return cursoById(v)?.nombre || "otro curso";
    if (/^\d{4}-\d\d-\d\d$/.test(v)) return fmtDate(v);
    return String(v);
  };
  const diferencias = (a, d) => Object.keys(CAMPOS)
    .filter((k) => valor(k, a[k]) !== valor(k, d[k]))
    .map((k) => `${CAMPOS[k]}: ${valor(k, a[k])} → ${valor(k, d[k])}`).join(" · ");
  // Devuelve [acción, detalle] en palabras
  function describir(m) {
    const a = m.antes ? JSON.parse(m.antes) : null, d = m.despues ? JSON.parse(m.despues) : null, x = d || a || {};
    const editar = (que) => [que, diferencias(a, d)];
    if (m.col === "pagos") {
      const curso = cursoById(inscById(x.inscripcionId)?.cursoId)?.nombre;
      const que = [x.periodo === "matricula" ? "Inscripción" : `Cuota de ${periodLabel(x.periodo)}`, curso, money(x.monto), x.metodo].filter(Boolean).join(" · ");
      if (!a) return [x.periodo === "matricula" ? "Cobró la inscripción" : "Cobró una cuota", que];
      if (!d) return ["Anuló un pago", que];
      if (JSON.stringify(a.enviado) !== JSON.stringify(d.enviado) && d.enviado) return ["Envió el recibo por mail", `${que} · a ${d.enviado.a}`];
      if (a.fecha !== d.fecha) return ["Cambió la fecha de un pago", `${que} · ${diferencias(a, d)}`];
      return ["Modificó un pago", `${que} · ${diferencias(a, d)}`];
    }
    if (m.col === "inscripciones") {
      const curso = cursoById(x.cursoId)?.nombre || "";
      if (!a) return ["Inscribió a un curso", [curso, `cuota ${money(x.cuotaMensual)}`].filter(Boolean).join(" · ")];
      if (!d) return ["Eliminó una inscripción", curso];
      const dif = diferencias(a, d), na = (a.aumentos || []).length, nd = (d.aumentos || []).length;
      if (nd > na) { const u = d.aumentos[nd - 1]; return ["Aumento de cuota", [curso, u.estado === "aplicado" ? `${money(u.anterior)} → ${money(u.monto)} desde ${periodLabel(u.desde)} por IPC` : `sin aumento en ${periodLabel(u.desde)}`].filter(Boolean).join(" · ")]; }
      if (!dif && (JSON.stringify(a.aumentos) !== JSON.stringify(d.aumentos) || JSON.stringify(a.avisos) !== JSON.stringify(d.avisos))) return ["Avisó un aumento por WhatsApp", curso];
      return ["Modificó una inscripción", [curso, dif].filter(Boolean).join(" · ")];
    }
    if (m.col === "alumnos") return !a ? ["Creó un alumno", x.dni ? `DNI ${x.dni}` : ""] : !d ? ["Eliminó un alumno", x.dni ? `DNI ${x.dni}` : ""] : editar("Modificó los datos de un alumno");
    if (m.col === "cursos") return !a ? ["Creó un curso", `${x.nombre} · cuota ${money(x.cuotaMensual)}`] : !d ? ["Eliminó un curso", x.nombre] : ["Modificó un curso", [x.nombre, diferencias(a, d)].filter(Boolean).join(" · ")];
    if (m.col === "config") {
      const simple = (j) => (j && typeof j.v !== "object" ? valor("", j.v) : null);
      const va = simple(a), vd = simple(d);
      return ["Cambió los ajustes", (CONFIG[m.reg] || m.reg) + (["diaVencimiento", "recargosDesde", "mailAcademia", "redondeo"].includes(m.reg) && va && vd ? `: ${va} → ${vd}` : "")];
    }
    return { entrar: ["Entró a la app", ""], crear: ["Creó su cuenta", x.email], invitar: ["Dio un código de acceso", x.email], quitar: ["Quitó el acceso", `${x.nombre} · ${x.email}`] }[m.reg] || [m.reg, ""];
  }
  const EN_BLOQUE = { pagos: "pagos", inscripciones: "inscripciones", alumnos: "alumnos", cursos: "cursos", config: "ajustes" };
  // Muchos cambios iguales de una sola vez (restaurar una copia, borrar todo) llegan en un renglón
  const renglon = (m) => {
    if (m.bloque && !filtro.q.trim()) return { ...m, alumno: "", accion: `${m.antes ? (m.despues ? "Modificó" : "Eliminó") : "Cargó"} ${m.bloque} ${EN_BLOQUE[m.col]} de una vez`, detalle: "" };
    const [accion, detalle] = describir(m);
    // Los aumentos por IPC los aplica la app sola, desde el dispositivo que esté abierto
    return { ...m, accion, detalle, nombre: accion === "Aumento de cuota" ? "Automático" : m.nombre };
  };
  let movs = [], pedido = 0;
  function vistaMovimientos() {
    if (!activa || !esTitular()) return "";
    return `<div class="view-head"><h1>Movimientos</h1>
      <div class="toolbar">
        <input type="search" id="mv-q" placeholder="Buscar alumno" value="${esc(filtro.q)}">
        <select id="mv-usuario" aria-label="Usuario"><option value="">Todos los usuarios</option></select>
        <select id="mv-col" aria-label="Tipo"><option value="">Todo</option>${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${filtro.col === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      </div></div>
      <p class="muted">Quién hizo cada cosa y cuándo. Lo anota el servidor según la cuenta con la que se entró, y no se puede borrar desde la app.</p>
      <div class="card" id="mv-lista"><div class="empty">Cargando…</div></div>`;
  }
  async function cargarMovs(mas = false) {
    const el = $("#mv-lista"), yo = ++pedido;
    if (!el) return;
    try {
      const p = new URLSearchParams(filtro);
      if (mas && movs.length) p.set("antes", movs[movs.length - 1].id);
      const r = await pedir("GET", `/api/movimientos?${p}`);
      if (yo !== pedido || !el.isConnected) return;
      movs = mas ? [...movs, ...r.movimientos] : r.movimientos;
      $("#mv-usuario").innerHTML = `<option value="">Todos los usuarios</option>${r.usuarios.map((u) => `<option value="${u.id}" ${String(u.id) === filtro.usuario ? "selected" : ""}>${esc(u.nombre)}</option>`).join("")}`;
      const hora = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
      el.innerHTML = movs.length ? `<div class="table-wrap"><table class="tabla-movs"><thead><tr><th>Fecha y hora</th><th>Usuario</th><th>Movimiento</th><th>Alumno</th><th>Detalle</th></tr></thead><tbody>
        ${movs.map(renglon).map((m) => `<tr><td>${hora.format(m.fecha).replace(",", "")}</td><td><strong>${esc(m.nombre)}</strong></td><td>${esc(m.accion)}</td><td>${esc(m.alumno || "—")}</td><td>${esc(m.detalle || "—")}</td></tr>`).join("")}
        </tbody></table></div>${r.mas ? '<p><button class="btn ghost" id="mv-mas">Ver más</button></p>' : ""}` : '<div class="empty">No hay movimientos para mostrar.</div>';
      etiquetarTablas(el);
      const b = $("#mv-mas");
      if (b) b.onclick = () => { b.disabled = true; cargarMovs(true); };
    } catch (e) {
      if (yo === pedido && el.isConnected) el.innerHTML = `<div class="empty">${esc(textoError(e))}</div>`;
    }
  }
  function enlazarMovimientos() {
    if (!$("#mv-lista")) return;
    let t;
    $("#mv-q").oninput = (e) => { filtro.q = e.target.value; clearTimeout(t); t = setTimeout(() => cargarMovs(), 350); };
    $("#mv-usuario").onchange = (e) => { filtro.usuario = e.target.value; cargarMovs(); };
    $("#mv-col").onchange = (e) => { filtro.col = e.target.value; cargarMovs(); };
    cargarMovs();
  }

  function enlazar() {
    enlazarMovimientos();
    if (!$("#nube-usuarios")) return;
    const r = $("#nube-respaldo");
    if (r) r.onclick = () => download(`zulana-anterior-${today()}.json`, localStorage.getItem(RESPALDO_KEY), "application/json");
    const i = $("#nube-invitar");
    if (i) i.onclick = () => openModal({
      title: "Dar acceso a otra persona",
      okText: "Crear código",
      body: `<div class="form-grid">${field("Mail de la persona *", '<input name="email" type="email" required>', true)}
        ${field("Permiso", '<select name="rol"><option value="usuario">Usa la app, sin ver los totales</option><option value="admin">Titular: ve todo y administra los accesos</option></select>', true)}</div>
        <p class="muted">Si esa persona ya tiene cuenta, el código le sirve para poner una contraseña nueva.</p>`,
      onSubmit: (d) => { invitar(d); return false; },
    });
    listar();
  }
  async function invitar(d) {
    try {
      const { codigo } = await pedir("POST", "/api/invitaciones", d);
      $("#modal").close();
      openModal({
        title: "Código de acceso", okText: "Copiar mensaje",
        body: `<p>Pasale este código a <strong>${esc(d.email)}</strong>. Sirve una sola vez y vence en 7 días.</p><p class="nube-codigo">${codigo}</p>`,
        onSubmit: () => { navigator.clipboard.writeText(`Entrá a ${location.origin}${location.pathname}, tocá "Tengo un código de acceso" y usá este código con tu mail ${d.email}: ${codigo}`).then(() => toast("Mensaje copiado")); return false; },
      });
    } catch (e) { toast(textoError(e)); }
  }

  // Los cuatro números del Panel y los totales de Pagos los ve solo quien administra la app
  const esTitular = () => !activa || ses?.usuario.rol === "admin";

  return { activa, esTitular, vistaMovimientos, iniciar, cambio, tarjeta, enlazar, sincronizar };
})();
