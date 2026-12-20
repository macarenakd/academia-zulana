/* =========================================================
   ACADEMIA ZULANA · Registro de cuotas y cursos
   Datos guardados en el navegador (localStorage).
   ========================================================= */

const STORAGE_KEY = "zulana-data-v1";

const defaultData = () => ({
  config: { diaVencimiento: 10, academia: "ACADEMIA ZULANA" },
  cursos: [],
  alumnos: [],
  inscripciones: [],
  pagos: [],
});

let db = load();
let currentView = "panel";
const ui = { alumnosQ: "", pagosMes: "", cuotasFiltro: "todas", cuotasQ: "" };

/* ---------------- Persistencia ---------------- */
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultData();
    return { ...defaultData(), ...JSON.parse(raw) };
  } catch {
    return defaultData();
  }
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

/* ---------------- Utilidades ---------------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(Number(n) || 0);
const today = () => new Date().toISOString().slice(0, 10);
const thisPeriod = () => today().slice(0, 7);
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const periodLabel = (p) => (p === "matricula" ? "Matrícula" : `${MESES[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`);
const fmtDate = (d) => (d ? d.split("-").reverse().join("/") : "");
const addMonths = (period, n) => {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const cmpPeriod = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const alumnoById = (id) => db.alumnos.find((a) => a.id === id);
const cursoById = (id) => db.cursos.find((c) => c.id === id);
const inscById = (id) => db.inscripciones.find((i) => i.id === id);
const nombreAlumno = (a) => (a ? `${a.apellido}, ${a.nombre}` : "—");

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2200);
}

/* ---------------- Lógica de cuotas ----------------
   Por cada inscripción activa se genera una cuota por mes,
   desde el mes de inicio hasta el mes actual (sin pasar la
   duración del curso). Además, la matrícula si el curso la tiene. */
function cuotasDeInscripcion(ins) {
  const curso = cursoById(ins.cursoId);
  if (!curso) return [];
  const out = [];
  const pagosIns = db.pagos.filter((p) => p.inscripcionId === ins.id);
  const pagado = (periodo) => pagosIns.filter((p) => p.periodo === periodo).reduce((s, p) => s + Number(p.monto), 0);

  if (Number(ins.matricula) > 0) {
    const pg = pagado("matricula");
    out.push({ ins, curso, periodo: "matricula", monto: Number(ins.matricula), pagado: pg, vence: ins.fechaInicio });
  }

  const inicio = ins.fechaInicio.slice(0, 7);
  const dur = Number(curso.duracionMeses) || 1;
  const fin = addMonths(inicio, dur - 1);
  let limite = thisPeriod();
  if (ins.estado !== "activa" && ins.fechaFin) limite = ins.fechaFin.slice(0, 7);
  if (cmpPeriod(fin, limite) < 0) limite = fin;

  for (let p = inicio; cmpPeriod(p, limite) <= 0; p = addMonths(p, 1)) {
    const dia = String(Math.min(Number(db.config.diaVencimiento) || 10, 28)).padStart(2, "0");
    out.push({ ins, curso, periodo: p, monto: Number(ins.cuotaMensual), pagado: pagado(p), vence: `${p}-${dia}` });
  }
  return out.map((c) => {
    const saldo = Math.max(c.monto - c.pagado, 0);
    let estado = "pagada";
    if (saldo > 0) estado = c.vence < today() ? "vencida" : c.pagado > 0 ? "parcial" : "pendiente";
    else if (c.pagado > 0 && c.pagado < c.monto) estado = "parcial";
    return { ...c, saldo, estado };
  });
}
function todasLasCuotas() {
  return db.inscripciones.flatMap(cuotasDeInscripcion);
}
function deudaAlumno(alumnoId) {
  return db.inscripciones
    .filter((i) => i.alumnoId === alumnoId)
    .flatMap(cuotasDeInscripcion)
    .reduce((s, c) => s + c.saldo, 0);
}

const estadoBadge = (e) =>
  ({
    pagada: '<span class="badge ok">Pagada</span>',
    pendiente: '<span class="badge warn">Pendiente</span>',
    parcial: '<span class="badge warn">Pago parcial</span>',
    vencida: '<span class="badge danger">Vencida</span>',
  }[e]);

/* ---------------- Modal genérico ---------------- */
function openModal({ title, body, okText = "Guardar", onSubmit, onOpen }) {
  const dlg = $("#modal");
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = body;
  $("#modal-ok").textContent = okText;
  $("#modal-cancel").style.display = "";
  const form = $("#modal-form");
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    if (onSubmit(data, form) !== false) dlg.close();
  };
  $("#modal-cancel").onclick = () => dlg.close();
  dlg.showModal();
  onOpen?.(form);
}
const field = (label, html, full = false) => `<div class="field ${full ? "full" : ""}"><label>${label}</label>${html}</div>`;

/* ---------------- Navegación ---------------- */
$("#logo").src = LOGO_SRC;
$("#favicon").href = ISOLOGO_SRC;
document.querySelector("[data-home]").addEventListener("click", (e) => { e.preventDefault(); go("panel"); });
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-view]");
  if (!b) return;
  go(b.dataset.view);
});
function go(view) {
  currentView = view;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  render();
  window.scrollTo(0, 0);
}
function render() {
  const views = { panel: viewPanel, alumnos: viewAlumnos, cursos: viewCursos, cuotas: viewCuotas, pagos: viewPagos, ajustes: viewAjustes };
  $("#app").innerHTML = views[currentView]();
  etiquetarTablas($("#app"));
  bind();
}
// En celular las tablas se muestran como tarjetas: cada celda lleva el nombre de su columna.
function etiquetarTablas(root) {
  root.querySelectorAll("table").forEach((t) => {
    const heads = [...t.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    t.querySelectorAll("tbody tr").forEach((tr) =>
      [...tr.children].forEach((td, i) => { if (heads[i] && !td.hasAttribute("colspan")) td.dataset.label = heads[i]; })
    );
  });
}

/* ======================= VISTAS ======================= */

function viewPanel() {
  const cuotas = todasLasCuotas();
  const mes = thisPeriod();
  const cobradoMes = db.pagos.filter((p) => p.fecha.slice(0, 7) === mes).reduce((s, p) => s + Number(p.monto), 0);
  const vencidas = cuotas.filter((c) => c.estado === "vencida");
  const deudaTotal = cuotas.reduce((s, c) => s + c.saldo, 0);
  const activos = new Set(db.inscripciones.filter((i) => i.estado === "activa").map((i) => i.alumnoId)).size;

  const ultimos = [...db.pagos].sort((a, b) => (b.fecha + b.id).localeCompare(a.fecha + a.id)).slice(0, 6);
  const porCurso = db.cursos
    .map((c) => ({ c, n: db.inscripciones.filter((i) => i.cursoId === c.id && i.estado === "activa").length }))
    .sort((a, b) => b.n - a.n);

  return `
  <div class="view-head">
    <h1>Panel</h1>
    <div class="toolbar">
      <button class="btn bordo" data-act="nuevo-pago">+ Registrar pago</button>
      <button class="btn ghost" data-act="nueva-inscripcion">+ Inscribir alumno</button>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi dark"><div class="label">Cobrado en ${MESES[new Date().getMonth()]}</div><div class="value">${money(cobradoMes)}</div></div>
    <div class="kpi"><div class="label">Alumnos activos</div><div class="value">${activos}</div></div>
    <div class="kpi gold"><div class="label">Cuotas vencidas</div><div class="value">${vencidas.length}</div></div>
    <div class="kpi"><div class="label">Deuda total</div><div class="value">${money(deudaTotal)}</div></div>
  </div>
  <div class="grid-2">
    <div class="card">
      <h2>Cuotas vencidas</h2>
      ${tablaCuotas(vencidas.slice(0, 8), true)}
      ${vencidas.length > 8 ? `<p class="muted">y ${vencidas.length - 8} más… <button class="btn link" data-go="cuotas">Ver todas</button></p>` : ""}
    </div>
    <div class="card">
      <h2>Últimos pagos</h2>
      ${tablaPagos(ultimos, true)}
    </div>
  </div>
  <div class="card">
    <h2>Alumnos por curso</h2>
    ${
      porCurso.length
        ? `<div class="table-wrap"><table><thead><tr><th>Curso</th><th class="num">Cuota</th><th class="num">Alumnos activos</th></tr></thead><tbody>
      ${porCurso.map(({ c, n }) => `<tr><td>${esc(c.nombre)}</td><td class="num">${money(c.cuotaMensual)}</td><td class="num">${n}</td></tr>`).join("")}
      </tbody></table></div>`
        : `<div class="empty">Todavía no cargaste cursos. <button class="btn link" data-go="cursos">Crear el primero</button></div>`
    }
  </div>`;
}

function viewAlumnos() {
  const q = ui.alumnosQ.toLowerCase();
  const lista = db.alumnos
    .filter((a) => !q || `${a.nombre} ${a.apellido} ${a.dni} ${a.telefono}`.toLowerCase().includes(q))
    .sort((a, b) => nombreAlumno(a).localeCompare(nombreAlumno(b)));
  return `
  <div class="view-head">
    <h1>Alumnos</h1>
    <div class="toolbar">
      <input type="search" id="q-alumnos" placeholder="Buscar por nombre, DNI o teléfono" value="${esc(ui.alumnosQ)}">
      <button class="btn bordo" data-act="nuevo-alumno">+ Nuevo alumno</button>
    </div>
  </div>
  <div class="card table-wrap">
    <table>
      <thead><tr><th>Alumno</th><th>DNI</th><th>Teléfono</th><th>Cursos</th><th class="num">Deuda</th><th></th></tr></thead>
      <tbody>
      ${
        lista.length
          ? lista
              .map((a) => {
                const ins = db.inscripciones.filter((i) => i.alumnoId === a.id);
                const deuda = deudaAlumno(a.id);
                return `<tr>
                  <td><strong>${esc(nombreAlumno(a))}</strong><div class="muted">${esc(a.email)}</div></td>
                  <td>${esc(a.dni)}</td>
                  <td>${esc(a.telefono)}</td>
                  <td><div class="chips">${
                    ins
                      .map((i) => `<span class="badge ${i.estado === "activa" ? "bordo" : "muted"}">${esc(cursoById(i.cursoId)?.nombre || "?")}${i.estado !== "activa" ? ` (${i.estado})` : ""}</span>`)
                      .join("") || '<span class="muted">Sin cursos</span>'
                  }</div></td>
                  <td class="num">${deuda > 0 ? `<span class="badge danger">${money(deuda)}</span>` : '<span class="badge ok">Al día</span>'}</td>
                  <td class="actions">
                    <button class="btn link" data-act="ficha-alumno" data-id="${a.id}">Ficha</button>
                    <button class="btn link" data-act="inscribir" data-id="${a.id}">Inscribir</button>
                    <button class="btn link" data-act="editar-alumno" data-id="${a.id}">Editar</button>
                  </td>
                </tr>`;
              })
              .join("")
          : `<tr><td colspan="6" class="empty">${db.alumnos.length ? "Sin resultados." : "Todavía no hay alumnos cargados."}</td></tr>`
      }
      </tbody>
    </table>
  </div>`;
}

function viewCursos() {
  return `
  <div class="view-head">
    <h1>Cursos</h1>
    <div class="toolbar"><button class="btn bordo" data-act="nuevo-curso">+ Nuevo curso</button></div>
  </div>
  ${
    db.cursos.length
      ? `<div class="kpis">${db.cursos
          .map((c) => {
            const act = db.inscripciones.filter((i) => i.cursoId === c.id && i.estado === "activa").length;
            return `<div class="card course-card">
              <h2>${esc(c.nombre)}</h2>
              <div class="price">${money(c.cuotaMensual)} <span class="muted">/ mes</span></div>
              <p class="muted">${esc(c.duracionMeses)} ${Number(c.duracionMeses) === 1 ? "mes" : "meses"} · Matrícula ${money(c.matricula)}${c.horario ? ` · ${esc(c.horario)}` : ""}</p>
              ${c.descripcion ? `<p>${esc(c.descripcion)}</p>` : ""}
              <p><span class="badge bordo">${act} alumno${act === 1 ? "" : "s"} activo${act === 1 ? "" : "s"}</span></p>
              <button class="btn ghost sm" data-act="editar-curso" data-id="${c.id}">Editar</button>
              <button class="btn link danger sm" data-act="borrar-curso" data-id="${c.id}">Eliminar</button>
            </div>`;
          })
          .join("")}</div>`
      : `<div class="card empty">Cargá los cursos de la academia (Corte, Colorimetría, Peinados, Barbería…) con su cuota mensual y duración.</div>`
  }`;
}

function viewCuotas() {
  const q = ui.cuotasQ.toLowerCase();
  let cuotas = todasLasCuotas();
  if (ui.cuotasFiltro === "adeudadas") cuotas = cuotas.filter((c) => c.saldo > 0);
  else if (ui.cuotasFiltro !== "todas") cuotas = cuotas.filter((c) => c.estado === ui.cuotasFiltro);
  if (q) cuotas = cuotas.filter((c) => `${nombreAlumno(alumnoById(c.ins.alumnoId))} ${c.curso.nombre}`.toLowerCase().includes(q));
  cuotas.sort((a, b) => b.vence.localeCompare(a.vence));
  const opt = (v, t) => `<option value="${v}" ${ui.cuotasFiltro === v ? "selected" : ""}>${t}</option>`;
  return `
  <div class="view-head">
    <h1>Cuotas</h1>
    <div class="toolbar">
      <input type="search" id="q-cuotas" placeholder="Buscar alumno o curso" value="${esc(ui.cuotasQ)}">
      <select id="f-cuotas">${opt("todas", "Todas")}${opt("adeudadas", "Adeudadas")}${opt("vencida", "Vencidas")}${opt("pendiente", "Pendientes")}${opt("parcial", "Pago parcial")}${opt("pagada", "Pagadas")}</select>
    </div>
  </div>
  <p class="muted">Las cuotas se generan solas cada mes para cada inscripción activa. Vencen el día ${db.config.diaVencimiento} de cada mes.</p>
  <div class="card">${tablaCuotas(cuotas, false)}</div>`;
}

function tablaCuotas(cuotas, compacto) {
  if (!cuotas.length) return `<div class="empty">${compacto ? "No hay cuotas vencidas. ¡Todo al día!" : "No hay cuotas para mostrar."}</div>`;
  return `<div class="table-wrap"><table>
    <thead><tr><th>Alumno</th><th>Curso</th><th>Período</th>${compacto ? "" : "<th>Vence</th>"}<th class="num">Saldo</th>${compacto ? "" : "<th>Estado</th>"}<th></th></tr></thead>
    <tbody>${cuotas
      .map(
        (c) => `<tr>
        <td>${esc(nombreAlumno(alumnoById(c.ins.alumnoId)))}</td>
        <td>${esc(c.curso.nombre)}</td>
        <td>${periodLabel(c.periodo)}</td>
        ${compacto ? "" : `<td>${fmtDate(c.vence)}</td>`}
        <td class="num ${c.saldo > 0 ? "deuda" : ""}">${c.saldo > 0 ? money(c.saldo) : money(c.monto)}</td>
        ${compacto ? "" : `<td>${estadoBadge(c.estado)}</td>`}
        <td class="actions">${c.saldo > 0 ? `<button class="btn gold sm" data-act="cobrar" data-ins="${c.ins.id}" data-periodo="${c.periodo}" data-monto="${c.saldo}">Cobrar</button>` : ""}</td>
      </tr>`
      )
      .join("")}</tbody></table></div>`;
}

function viewPagos() {
  const meses = [...new Set(db.pagos.map((p) => p.fecha.slice(0, 7)))].sort().reverse();
  let pagos = [...db.pagos];
  if (ui.pagosMes) pagos = pagos.filter((p) => p.fecha.slice(0, 7) === ui.pagosMes);
  pagos.sort((a, b) => (b.fecha + b.id).localeCompare(a.fecha + a.id));
  const total = pagos.reduce((s, p) => s + Number(p.monto), 0);
  const porMetodo = {};
  pagos.forEach((p) => (porMetodo[p.metodo] = (porMetodo[p.metodo] || 0) + Number(p.monto)));
  return `
  <div class="view-head">
    <h1>Pagos</h1>
    <div class="toolbar">
      <select id="f-pagos"><option value="">Todos los meses</option>${meses.map((m) => `<option value="${m}" ${ui.pagosMes === m ? "selected" : ""}>${periodLabel(m)}</option>`).join("")}</select>
      <button class="btn ghost" data-act="exportar-csv">Exportar CSV</button>
      <button class="btn bordo" data-act="nuevo-pago">+ Registrar pago</button>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi dark"><div class="label">Total ${ui.pagosMes ? periodLabel(ui.pagosMes) : "histórico"}</div><div class="value">${money(total)}</div></div>
    ${Object.entries(porMetodo).map(([m, v]) => `<div class="kpi"><div class="label">${esc(m)}</div><div class="value">${money(v)}</div></div>`).join("")}
  </div>
  <div class="card">${tablaPagos(pagos, false)}</div>`;
}

function tablaPagos(pagos, compacto) {
  if (!pagos.length) return `<div class="empty">Todavía no hay pagos registrados.</div>`;
  return `<div class="table-wrap"><table>
    <thead><tr><th>Fecha</th><th>Alumno</th>${compacto ? "" : "<th>Curso</th>"}<th>Concepto</th>${compacto ? "" : "<th>Medio</th>"}<th class="num">Monto</th>${compacto ? "" : "<th></th>"}</tr></thead>
    <tbody>${pagos
      .map((p) => {
        const ins = inscById(p.inscripcionId);
        const al = ins && alumnoById(ins.alumnoId);
        const cu = ins && cursoById(ins.cursoId);
        return `<tr>
          <td>${fmtDate(p.fecha)}</td>
          <td>${esc(nombreAlumno(al))}</td>
          ${compacto ? "" : `<td>${esc(cu?.nombre || "—")}</td>`}
          <td>${periodLabel(p.periodo)}</td>
          ${compacto ? "" : `<td>${esc(p.metodo)}</td>`}
          <td class="num">${money(p.monto)}</td>
          ${compacto ? "" : `<td class="actions"><button class="btn link" data-act="recibo" data-id="${p.id}">Recibo</button><button class="btn link danger" data-act="borrar-pago" data-id="${p.id}">Anular</button></td>`}
        </tr>`;
      })
      .join("")}</tbody></table></div>`;
}

function viewAjustes() {
  return `
  <div class="view-head"><h1>Ajustes</h1></div>
  <div class="grid-2">
    <div class="card">
      <h2>Vencimiento</h2>
      <div class="field"><label>Día del mes en que vence la cuota</label>
        <input type="number" id="cfg-dia" min="1" max="28" value="${db.config.diaVencimiento}"></div>
      <p><button class="btn bordo" data-act="guardar-config">Guardar</button></p>
    </div>
    <div class="card">
      <h2>Copia de seguridad</h2>
      <p class="muted">Los datos se guardan en este navegador. Descargá una copia seguido y usala para pasar los datos a otra computadora.</p>
      <div class="toolbar">
        <button class="btn dark" data-act="backup">Descargar copia</button>
        <label class="btn ghost">Restaurar copia<input type="file" id="restore" accept="application/json" hidden></label>
      </div>
      <hr style="border:none;border-top:1px solid var(--linea);margin:18px 0">
      <div class="toolbar">
        <button class="btn ghost" data-act="demo">Cargar datos de ejemplo</button>
        <button class="btn link danger" data-act="reset">Borrar todo</button>
      </div>
    </div>
  </div>`;
}

/* ======================= ACCIONES ======================= */

function bind() {
  $("#app").querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", () => actions[el.dataset.act]?.(el.dataset)));
  $("#app").querySelectorAll("[data-go]").forEach((el) => el.addEventListener("click", () => go(el.dataset.go)));
  const qa = $("#q-alumnos");
  if (qa) qa.oninput = (e) => { ui.alumnosQ = e.target.value; rerenderKeepFocus("#q-alumnos"); };
  const qc = $("#q-cuotas");
  if (qc) qc.oninput = (e) => { ui.cuotasQ = e.target.value; rerenderKeepFocus("#q-cuotas"); };
  const fc = $("#f-cuotas");
  if (fc) fc.onchange = (e) => { ui.cuotasFiltro = e.target.value; render(); };
  const fp = $("#f-pagos");
  if (fp) fp.onchange = (e) => { ui.pagosMes = e.target.value; render(); };
  const rs = $("#restore");
  if (rs) rs.onchange = restoreBackup;
}
function rerenderKeepFocus(sel) {
  const pos = $(sel).selectionStart;
  render();
  const el = $(sel);
  el.focus();
  el.setSelectionRange(pos, pos);
}

const actions = {
  "nuevo-alumno": () => formAlumno(),
  "editar-alumno": ({ id }) => formAlumno(alumnoById(id)),
  "ficha-alumno": ({ id }) => fichaAlumno(id),
  inscribir: ({ id }) => formInscripcion(id),
  "nueva-inscripcion": () => formInscripcion(),
  "nuevo-curso": () => formCurso(),
  "editar-curso": ({ id }) => formCurso(cursoById(id)),
  "borrar-curso": ({ id }) => {
    if (db.inscripciones.some((i) => i.cursoId === id)) return toast("No se puede eliminar: tiene alumnos inscriptos");
    if (!confirm("¿Eliminar este curso?")) return;
    db.cursos = db.cursos.filter((c) => c.id !== id);
    save(); render(); toast("Curso eliminado");
  },
  "nuevo-pago": () => formPago(),
  cobrar: ({ ins, periodo, monto }) => formPago({ inscripcionId: ins, periodo, monto }),
  "borrar-pago": ({ id }) => {
    if (!confirm("¿Anular este pago? La cuota vuelve a quedar adeudada.")) return;
    db.pagos = db.pagos.filter((p) => p.id !== id);
    save(); render(); toast("Pago anulado");
  },
  recibo: ({ id }) => imprimirRecibo(id),
  "exportar-csv": exportCSV,
  "guardar-config": () => {
    const d = Math.min(Math.max(Number($("#cfg-dia").value) || 10, 1), 28);
    db.config.diaVencimiento = d;
    save(); render(); toast("Ajustes guardados");
  },
  backup: () => download(`zulana-backup-${today()}.json`, JSON.stringify(db, null, 2), "application/json"),
  demo: () => {
    if (db.alumnos.length && !confirm("Esto reemplaza los datos actuales por datos de ejemplo. ¿Continuar?")) return;
    db = demoData(); save(); go("panel"); toast("Datos de ejemplo cargados");
  },
  reset: () => {
    if (!confirm("¿Borrar TODOS los datos? Esta acción no se puede deshacer.")) return;
    db = defaultData(); save(); go("panel"); toast("Datos borrados");
  },
};

/* ---------------- Formularios ---------------- */
function formAlumno(a = null) {
  openModal({
    title: a ? "Editar alumno" : "Nuevo alumno",
    body: `<div class="form-grid">
      ${field("Nombre *", `<input name="nombre" required value="${esc(a?.nombre)}">`)}
      ${field("Apellido *", `<input name="apellido" required value="${esc(a?.apellido)}">`)}
      ${field("DNI", `<input name="dni" value="${esc(a?.dni)}">`)}
      ${field("Teléfono / WhatsApp", `<input name="telefono" value="${esc(a?.telefono)}">`)}
      ${field("Email", `<input name="email" type="email" value="${esc(a?.email)}">`, true)}
      ${field("Notas", `<textarea name="notas" rows="2">${esc(a?.notas)}</textarea>`, true)}
    </div>`,
    onSubmit: (d) => {
      if (a) Object.assign(a, d);
      else db.alumnos.push({ id: uid(), fechaAlta: today(), ...d });
      save(); render(); toast(a ? "Alumno actualizado" : "Alumno creado");
    },
  });
}

function formCurso(c = null) {
  openModal({
    title: c ? "Editar curso" : "Nuevo curso",
    body: `<div class="form-grid">
      ${field("Nombre del curso *", `<input name="nombre" required value="${esc(c?.nombre)}" placeholder="Ej: Colorimetría profesional">`, true)}
      ${field("Cuota mensual *", `<input name="cuotaMensual" type="number" min="0" step="1" required value="${esc(c?.cuotaMensual)}">`)}
      ${field("Matrícula", `<input name="matricula" type="number" min="0" step="1" value="${esc(c?.matricula ?? 0)}">`)}
      ${field("Duración (meses) *", `<input name="duracionMeses" type="number" min="1" required value="${esc(c?.duracionMeses ?? 6)}">`)}
      ${field("Días y horario", `<input name="horario" value="${esc(c?.horario)}" placeholder="Ej: Lun y Mié 18 a 21 h">`)}
      ${field("Descripción", `<textarea name="descripcion" rows="2">${esc(c?.descripcion)}</textarea>`, true)}
    </div>`,
    onSubmit: (d) => {
      if (c) Object.assign(c, d);
      else db.cursos.push({ id: uid(), ...d });
      save(); render(); toast(c ? "Curso actualizado" : "Curso creado");
    },
  });
}

function formInscripcion(alumnoId = "") {
  if (!db.cursos.length) return toast("Primero creá al menos un curso");
  if (!db.alumnos.length) return toast("Primero cargá al menos un alumno");
  const alumnosOpts = [...db.alumnos].sort((a, b) => nombreAlumno(a).localeCompare(nombreAlumno(b)))
    .map((a) => `<option value="${a.id}" ${a.id === alumnoId ? "selected" : ""}>${esc(nombreAlumno(a))}</option>`).join("");
  const cursosOpts = db.cursos.map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join("");
  openModal({
    title: "Inscribir en un curso",
    body: `<div class="form-grid">
      ${field("Alumno *", `<select name="alumnoId" required>${alumnosOpts}</select>`, true)}
      ${field("Curso *", `<select name="cursoId" id="ins-curso" required>${cursosOpts}</select>`, true)}
      ${field("Fecha de inicio *", `<input name="fechaInicio" type="date" required value="${today()}">`)}
      ${field("Cuota mensual acordada", `<input name="cuotaMensual" id="ins-cuota" type="number" min="0" required>`)}
      ${field("Matrícula", `<input name="matricula" id="ins-mat" type="number" min="0">`)}
    </div>
    <p class="muted">Podés modificar la cuota si el alumno tiene un precio especial o beca.</p>`,
    okText: "Inscribir",
    onOpen: () => {
      const sync = () => {
        const c = cursoById($("#ins-curso").value);
        $("#ins-cuota").value = c?.cuotaMensual ?? 0;
        $("#ins-mat").value = c?.matricula ?? 0;
      };
      $("#ins-curso").onchange = sync;
      sync();
    },
    onSubmit: (d) => {
      if (db.inscripciones.some((i) => i.alumnoId === d.alumnoId && i.cursoId === d.cursoId && i.estado === "activa")) {
        toast("Ese alumno ya está inscripto en ese curso"); return false;
      }
      db.inscripciones.push({ id: uid(), estado: "activa", ...d });
      save(); render(); toast("Inscripción registrada");
    },
  });
}

function formPago(pre = {}) {
  const activas = db.inscripciones.filter((i) => i.estado === "activa" || i.id === pre.inscripcionId);
  if (!activas.length) return toast("No hay inscripciones activas");
  const insOpts = activas
    .map((i) => ({ i, label: `${nombreAlumno(alumnoById(i.alumnoId))} — ${cursoById(i.cursoId)?.nombre || "?"}` }))
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(({ i, label }) => `<option value="${i.id}" ${i.id === pre.inscripcionId ? "selected" : ""}>${esc(label)}</option>`).join("");
  openModal({
    title: "Registrar pago",
    body: `<div class="form-grid">
      ${field("Alumno y curso *", `<select name="inscripcionId" id="pg-ins" required>${insOpts}</select>`, true)}
      ${field("Concepto *", `<select name="periodo" id="pg-periodo" required></select>`)}
      ${field("Monto *", `<input name="monto" id="pg-monto" type="number" min="1" required>`)}
      ${field("Fecha de pago *", `<input name="fecha" type="date" required value="${today()}">`)}
      ${field("Medio de pago *", `<select name="metodo"><option>Efectivo</option><option>Transferencia</option><option>Mercado Pago</option><option>Tarjeta de débito</option><option>Tarjeta de crédito</option></select>`)}
      ${field("Observaciones", `<input name="nota">`, true)}
    </div>`,
    okText: "Registrar pago",
    onOpen: () => {
      const fillPeriodos = (first) => {
        const ins = inscById($("#pg-ins").value);
        const cuotas = cuotasDeInscripcion(ins);
        // próximos 3 meses para pagos adelantados
        const curso = cursoById(ins.cursoId);
        const fin = addMonths(ins.fechaInicio.slice(0, 7), (Number(curso?.duracionMeses) || 1) - 1);
        let p = addMonths(thisPeriod(), 1);
        for (let k = 0; k < 3 && cmpPeriod(p, fin) <= 0; k++, p = addMonths(p, 1)) {
          if (cmpPeriod(p, ins.fechaInicio.slice(0, 7)) >= 0 && !cuotas.some((c) => c.periodo === p))
            cuotas.push({ periodo: p, monto: Number(ins.cuotaMensual), saldo: Number(ins.cuotaMensual) - db.pagos.filter((x) => x.inscripcionId === ins.id && x.periodo === p).reduce((s, x) => s + Number(x.monto), 0) });
        }
        const sel = $("#pg-periodo");
        const pend = cuotas.filter((c) => c.saldo > 0);
        sel.innerHTML = (pend.length ? pend : cuotas)
          .map((c) => `<option value="${c.periodo}" data-saldo="${c.saldo}">${periodLabel(c.periodo)}${c.saldo > 0 ? ` — debe ${money(c.saldo)}` : " — pagada"}</option>`).join("");
        if (first && pre.periodo) sel.value = pre.periodo;
        $("#pg-monto").value = (first && pre.monto) || sel.selectedOptions[0]?.dataset.saldo || ins.cuotaMensual;
      };
      $("#pg-ins").onchange = () => fillPeriodos(false);
      $("#pg-periodo").onchange = () => ($("#pg-monto").value = $("#pg-periodo").selectedOptions[0].dataset.saldo);
      fillPeriodos(true);
    },
    onSubmit: (d) => {
      const pago = { id: uid(), ...d, monto: Number(d.monto) };
      db.pagos.push(pago);
      save(); render();
      toast("Pago registrado");
      setTimeout(() => confirm("Pago registrado. ¿Querés imprimir el recibo?") && imprimirRecibo(pago.id), 250);
    },
  });
}

function fichaAlumno(id) {
  const a = alumnoById(id);
  const ins = db.inscripciones.filter((i) => i.alumnoId === id);
  const body = `
    <p><strong>DNI:</strong> ${esc(a.dni) || "—"} · <strong>Tel:</strong> ${esc(a.telefono) || "—"} · <strong>Email:</strong> ${esc(a.email) || "—"}</p>
    ${a.notas ? `<p class="muted">${esc(a.notas)}</p>` : ""}
    ${ins.length ? ins.map((i) => {
      const c = cursoById(i.cursoId);
      const cuotas = cuotasDeInscripcion(i);
      return `<div class="card ins-card" style="padding:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <strong>${esc(c?.nombre)}</strong>
          <span>${i.estado === "activa" ? '<span class="badge ok">Activa</span>' : `<span class="badge muted">${esc(i.estado)}</span>`}
          ${i.estado === "activa" ? `<button type="button" class="btn link sm" data-baja="${i.id}">Dar de baja</button><button type="button" class="btn link sm" data-fin="${i.id}">Finalizó</button>` : `<button type="button" class="btn link sm" data-reactivar="${i.id}">Reactivar</button>`}</span>
        </div>
        <p class="muted">Desde ${fmtDate(i.fechaInicio)} · Cuota ${money(i.cuotaMensual)}</p>
        <div class="chips">${cuotas.map((q) => `<span class="badge ${q.estado === "pagada" ? "ok" : q.estado === "vencida" ? "danger" : "warn"}" title="${q.estado}">${periodLabel(q.periodo)}</span>`).join("")}</div>
      </div>`;
    }).join("") : '<p class="muted">No está inscripto en ningún curso.</p>'}
    <p><strong>Deuda total:</strong> ${money(deudaAlumno(id))}</p>
    ${a.telefono ? `<p><a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/${esc(String(a.telefono).replace(/\D/g, ""))}">Abrir WhatsApp</a></p>` : ""}`;
  openModal({
    title: nombreAlumno(a),
    body,
    okText: "Cerrar",
    onSubmit: () => {},
    onOpen: (form) => {
      $("#modal-cancel").style.display = "none";
      const setEstado = (insId, estado) => {
        const i = inscById(insId);
        i.estado = estado;
        i.fechaFin = estado === "activa" ? "" : today();
        save(); $("#modal").close(); render(); fichaAlumno(id);
      };
      form.querySelectorAll("[data-baja]").forEach((b) => (b.onclick = () => confirm("¿Dar de baja esta inscripción? Dejan de generarse cuotas.") && setEstado(b.dataset.baja, "baja")));
      form.querySelectorAll("[data-fin]").forEach((b) => (b.onclick = () => setEstado(b.dataset.fin, "finalizada")));
      form.querySelectorAll("[data-reactivar]").forEach((b) => (b.onclick = () => setEstado(b.dataset.reactivar, "activa")));
    },
  });
}

/* ---------------- Recibo ---------------- */
function imprimirRecibo(pagoId) {
  const p = db.pagos.find((x) => x.id === pagoId);
  const ins = inscById(p.inscripcionId);
  const a = alumnoById(ins.alumnoId);
  const c = cursoById(ins.cursoId);
  const nro = String(db.pagos.indexOf(p) + 1).padStart(5, "0");
  $("#receipt").innerHTML = `
    <div class="r-head">
      <img src="${LOGO_SRC}" alt="Zulana">
      <div class="r-num"><strong>Recibo N° ${nro}</strong><br>${fmtDate(p.fecha)}</div>
    </div>
    <p style="margin-top:20px">Recibimos de <strong>${esc(a.nombre)} ${esc(a.apellido)}</strong>${a.dni ? ` (DNI ${esc(a.dni)})` : ""} la suma de <strong>${money(p.monto)}</strong>.</p>
    <table><thead><tr><th>Curso</th><th>Concepto</th><th>Medio</th><th class="num">Importe</th></tr></thead>
    <tbody><tr><td>${esc(c?.nombre)}</td><td>${periodLabel(p.periodo)}</td><td>${esc(p.metodo)}</td><td class="num">${money(p.monto)}</td></tr></tbody></table>
    ${p.nota ? `<p class="muted">Obs.: ${esc(p.nota)}</p>` : ""}
    <div class="r-total">Total: ${money(p.monto)}</div>
    <div class="r-foot"><span>Documento no válido como factura</span><span>______________________<br>Firma y aclaración</span></div>`;
  window.print();
}

/* ---------------- Exportar / backup ---------------- */
function download(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
function exportCSV() {
  const rows = [["Fecha", "Alumno", "DNI", "Curso", "Concepto", "Medio", "Monto", "Observaciones"]];
  db.pagos
    .filter((p) => !ui.pagosMes || p.fecha.slice(0, 7) === ui.pagosMes)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .forEach((p) => {
      const ins = inscById(p.inscripcionId);
      const a = ins && alumnoById(ins.alumnoId);
      rows.push([fmtDate(p.fecha), nombreAlumno(a), a?.dni || "", cursoById(ins?.cursoId)?.nombre || "", periodLabel(p.periodo), p.metodo, p.monto, p.nota || ""]);
    });
  const csv = "\ufeff" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
  download(`zulana-pagos${ui.pagosMes ? "-" + ui.pagosMes : ""}.csv`, csv, "text/csv;charset=utf-8");
}
function restoreBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!Array.isArray(data.alumnos) || !Array.isArray(data.pagos)) throw new Error();
      if (!confirm("Esto reemplaza los datos actuales por los de la copia. ¿Continuar?")) return;
      db = { ...defaultData(), ...data };
      save(); go("panel"); toast("Copia restaurada");
    } catch {
      toast("El archivo no es una copia válida");
    }
  };
  r.readAsText(file);
}

/* ---------------- Datos de ejemplo ---------------- */
function demoData() {
  const d = defaultData();
  const cursos = [
    { nombre: "Peluquería Integral", cuotaMensual: 45000, matricula: 20000, duracionMeses: 10, horario: "Lun y Mié 18 a 21 h", descripcion: "Corte, color, peinado y técnicas de salón." },
    { nombre: "Colorimetría Profesional", cuotaMensual: 52000, matricula: 15000, duracionMeses: 4, horario: "Mar 14 a 18 h", descripcion: "Teoría del color, mechas, balayage y corrección." },
    { nombre: "Barbería", cuotaMensual: 40000, matricula: 15000, duracionMeses: 6, horario: "Jue y Vie 19 a 22 h", descripcion: "Fades, perfilado de barba y navaja." },
    { nombre: "Peinados y Recogidos", cuotaMensual: 35000, matricula: 0, duracionMeses: 3, horario: "Sáb 10 a 14 h", descripcion: "Novias, fiestas y trenzas." },
  ].map((c) => ({ id: uid(), ...c }));
  d.cursos = cursos;
  const nombres = [["Valentina", "Gómez"], ["Lucía", "Fernández"], ["Martín", "Rodríguez"], ["Camila", "López"], ["Sofía", "Martínez"], ["Joaquín", "Pérez"], ["Florencia", "Díaz"], ["Agustina", "Romero"]];
  d.alumnos = nombres.map(([n, a], k) => ({ id: uid(), nombre: n, apellido: a, dni: String(40100200 + k * 1371), telefono: `11 5${k}23-45${k}${k}`, email: `${n.toLowerCase()}.${a.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}@mail.com`, fechaAlta: today(), notas: "" }));
  const asign = [0, 0, 2, 1, 0, 2, 3, 1];
  const metodos = ["Efectivo", "Transferencia", "Mercado Pago"];
  d.alumnos.forEach((a, k) => {
    const c = cursos[asign[k]];
    const inicio = addMonths(thisPeriod(), -((k % 3) + 1));
    const ins = { id: uid(), alumnoId: a.id, cursoId: c.id, fechaInicio: `${inicio}-03`, cuotaMensual: c.cuotaMensual, matricula: c.matricula, estado: "activa" };
    d.inscripciones.push(ins);
    if (c.matricula > 0) d.pagos.push({ id: uid(), inscripcionId: ins.id, periodo: "matricula", monto: c.matricula, fecha: `${inicio}-03`, metodo: metodos[k % 3], nota: "" });
    // pagan todas menos algunas para tener deudas
    for (let p = inicio, j = 0; cmpPeriod(p, thisPeriod()) <= 0; p = addMonths(p, 1), j++) {
      if ((k + j) % 4 === 3 || (p === thisPeriod() && k % 2)) continue;
      d.pagos.push({ id: uid(), inscripcionId: ins.id, periodo: p, monto: c.cuotaMensual, fecha: `${p}-0${(j % 8) + 1}`, metodo: metodos[(k + j) % 3], nota: "" });
    }
  });
  return d;
}

render();
