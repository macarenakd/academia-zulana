/* =========================================================
   ACADEMIA ZULANA · Registro de cuotas y cursos
   Datos guardados en el navegador (localStorage) y, si está
   configurada, sincronizados con la nube (nube.js).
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
const crearFormClave = () => { if (!db.config.formClave) { db.config.formClave = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join(""); save(); } };
let currentView = "panel";
const ui = { alumnosQ: "", pagosMes: "", pagosQ: "", cuotasFiltro: "todas", cuotasQ: "", cuotasCursoQ: "", cuotasCursoId: "", cuotasCursoAbierto: false, alumnosEstado: "activos" };

/* ---------------- Persistencia ---------------- */
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultData();
    const d = { ...defaultData(), ...JSON.parse(raw) };
    // Limpieza: teléfonos que se completaron con un texto (p. ej. "ACEPTO") en vez de un número
    (d.alumnos || []).forEach((al) => ["telefono", "telTutor", "telUrgencias"].forEach((k) => {
      if (al[k] && !/\d/.test(al[k])) al[k] = "";
    }));
    return d;
  } catch {
    return defaultData();
  }
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  Nube.cambio();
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
const esLibre = (c) => c?.tipoHorario === "libre";
const cursoLabel = (c) => (c ? `${c.nombre}${!esLibre(c) && c.horario ? ` — ${c.horario}` : ""}` : "?");
// Nombre de una inscripción: curso + horario (el del curso, o el que eligió el alumno si el horario es libre)
const insLabel = (i) => {
  const c = cursoById(i?.cursoId);
  if (!c) return "?";
  return esLibre(c) ? `${c.nombre}${i.horario ? ` — ${i.horario}` : ""}` : cursoLabel(c);
};
// Etiqueta activo / inactivo de cursos y alumnos (lo que no tiene la marca cuenta como activo)
const esActivo = (x) => x?.activo !== false;
const etiquetaActivo = (x) => (esActivo(x) ? '<span class="badge ok etiqueta-estado">Activo</span>' : '<span class="badge muted etiqueta-estado">Inactivo</span>');
const campoActivo = (x, ayuda) => field("Estado", `<select name="activo"><option value="si" ${esActivo(x) ? "selected" : ""}>Activo</option><option value="no" ${!esActivo(x) ? "selected" : ""}>Inactivo</option></select>${ayuda ? `<p class="muted" style="margin:6px 0 0">${ayuda}</p>` : ""}`);
// Para inscribir solo se ofrecen los cursos activos
const cursosOptions = (vacio) => (vacio ? `<option value="">${vacio}</option>` : "") +
  db.cursos.filter(esActivo).sort((x, y) => cursoLabel(x).localeCompare(cursoLabel(y))).map((c) => `<option value="${c.id}">${esc(cursoLabel(c))}</option>`).join("");
// Campo "horario elegido" que aparece solo si el curso elegido tiene horario libre
const campoHorario = (id, valor = "") => `<div class="field full" id="${id}" hidden><label>Horario elegido por el alumno (opcional)</label>
  <input name="horario" value="${esc(valor)}" placeholder="Ej: Lunes y miércoles de 9 a 15 h"><p class="muted" style="margin:6px 0 0">Este curso no tiene horario fijo. Si todavía no lo eligió, dejalo vacío y completalo después desde su ficha.</p></div>`;
const MEDIOS_PAGO = ["Efectivo", "Transferencia", "Mercado Pago", "Tarjeta de débito", "Tarjeta de crédito"];
// Precios de la inscripción: cada alumno puede tener su propia cuota y matrícula (promociones, aumentos)
const camposPrecio = (p) => `
  ${field("Cuota mensual acordada *", `<input name="cuotaMensual" id="${p}-cuota" type="number" min="0" inputmode="numeric">`)}
  ${field("Valor de la inscripción (matrícula)", `<input name="matricula" id="${p}-mat" type="number" min="0" inputmode="numeric">`)}
  <p class="muted full" style="margin:-4px 0 0">Se completan con el precio actual del curso. Cambialos si este alumno tiene otro precio o una promoción.</p>
  <div class="field" id="${p}-medio-wrap"><label>Medio de pago de la inscripción</label><select name="medioMatricula">${MEDIOS_PAGO.map((m) => `<option>${m}</option>`).join("")}</select></div>`;
function bindPrecios(p, cursoSelect) {
  const mw = document.getElementById(`${p}-medio-wrap`), mat = document.getElementById(`${p}-mat`);
  const syncPago = () => { mw.hidden = !(Number(mat.value) > 0); };
  mat.oninput = syncPago;
  const syncCurso = () => {
    const c = cursoById(cursoSelect.value);
    const cu = document.getElementById(`${p}-cuota`);
    cu.value = c ? c.cuotaMensual : ""; mat.value = c ? (c.matricula ?? 0) : "";
    cu.required = !!c;
    syncPago();
  };
  return syncCurso;
}
function registrarPagoMatricula(ins, d) {
  // Al anotarse siempre se paga la inscripción
  if (!(Number(ins.matricula) > 0)) return null;
  const pago = { id: uid(), inscripcionId: ins.id, periodo: "matricula", monto: Number(ins.matricula), fecha: ins.fechaInscripcion || today(), metodo: d.medioMatricula || "Efectivo", nota: "Pagada al inscribirse" };
  db.pagos.push(pago);
  return pago.id;
}
// Fecha de comienzo: puede no saberse todavía. Sin fecha no corren cuotas ni aumentos.
const campoComienzo = (p, valor = today(), requerido = false) => `
  <div class="field"><label>Fecha de comienzo del curso${requerido ? " *" : ""}</label>
    <select id="${p}-tipo-ini"><option value="con" ${valor ? "selected" : ""}>Ya tiene fecha</option><option value="sin" ${valor ? "" : "selected"}>Sin fecha todavía</option></select></div>
  <div class="field" id="${p}-ini-wrap"><label>Comienza el</label><input name="fechaInicio" type="date" value="${esc(valor || today())}"></div>
  <p class="muted full" id="${p}-ini-hint" style="margin:-4px 0 0">Las cuotas empiezan a correr desde el mes de comienzo.</p>`;
function bindComienzo(p) {
  const t = document.getElementById(`${p}-tipo-ini`), w = document.getElementById(`${p}-ini-wrap`), h = document.getElementById(`${p}-ini-hint`);
  const sync = () => {
    const sin = t.value === "sin";
    w.hidden = sin; w.querySelector("input").disabled = sin; w.querySelector("input").required = !sin;
    h.textContent = sin ? "Mientras no tenga fecha no se le cobran cuotas. Cuando la sepas, cargala desde su ficha con el botón Fecha de comienzo." : "Las cuotas empiezan a correr desde el mes de comienzo.";
  };
  t.onchange = sync; sync();
}
const sinComienzo = (i) => !i.fechaInicio;
function syncHorario(select, wrapId) {
  const w = document.getElementById(wrapId);
  if (!w) return;
  const libre = esLibre(cursoById(select.value));
  w.hidden = !libre;
  w.querySelector("input").disabled = !libre;
}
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
    out.push({ ins, curso, periodo: "matricula", monto: Number(ins.matricula), pagado: pg, vence: ins.fechaInscripcion || ins.fechaInicio });
  }

  if (sinComienzo(ins)) return out.map(finCuota);
  const inicio = ins.fechaInicio.slice(0, 7);
  const dur = Number(curso.duracionMeses) || 1;
  const fin = addMonths(inicio, dur - 1);
  let limite = thisPeriod();
  if (ins.estado !== "activa" && ins.fechaFin) limite = ins.fechaFin.slice(0, 7);
  if (cmpPeriod(fin, limite) < 0) limite = fin;

  for (let p = inicio; cmpPeriod(p, limite) <= 0; p = addMonths(p, 1)) {
    const dia = String(Math.min(Number(db.config.diaVencimiento) || 10, 28)).padStart(2, "0");
    const monto = cuotaEn(ins, p);
    const r = recargoCuota(p, monto, pagosIns.filter((x) => x.periodo === p), today());
    out.push({ ins, curso, periodo: p, monto: monto + r, base: monto, recargo: r, pagado: pagado(p), vence: `${p}-${dia}` });
  }
  return out.map(finCuota);
}
function finCuota(c) {
  const saldo = Math.max(c.monto - c.pagado, 0);
  let estado = "pagada";
  if (saldo > 0) estado = c.vence < today() ? "vencida" : c.pagado > 0 ? "parcial" : "pendiente";
  else if (c.pagado > 0 && c.pagado < c.monto) estado = "parcial";
  return { ...c, saldo, estado };
}
/* ---------------- Recargos por pago fuera de término ----------------
   Del 1 al día de vencimiento (10): cuota regular.
   Del 11 al 20: recargo 1 ($8.000). Del 21 al último día del mes: recargo 2 ($10.000).
   Cada mes que termina sin pagar suma $15.000 (mes atrasado), y en el mes en curso
   se vuelve a sumar $8.000 del 11 al 20 o $10.000 del 21 a fin de mes.
   Ej.: cuota de diciembre $10.000 → 1 al 10 de enero $25.000, 11 al 20 $33.000, 21 al 31 $35.000, 1 al 10 de febrero $40.000. */
const RECARGOS = { r1: 8000, r2: 10000, r3: 15000 };
const recargos = () => ({ ...RECARGOS, ...(db.config.recargos || {}) });
function recargoEn(periodo, fecha) {
  const mes = fecha.slice(0, 7);
  if (cmpPeriod(mes, periodo) < 0) return 0; // pago adelantado
  if (db.config.recargosDesde && cmpPeriod(periodo, db.config.recargosDesde) < 0) return 0; // cuotas anteriores a los recargos
  const r = recargos();
  const atrasados = mesesEntre(periodo, mes);
  const dia = Number(fecha.slice(8, 10));
  const tramo = dia <= (Number(db.config.diaVencimiento) || 10) ? 0 : dia <= 20 ? Number(r.r1) || 0 : Number(r.r2) || 0;
  return atrasados * (Number(r.r3) || 0) + tramo;
}
const mesesEntre = (desde, hasta) => (Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4))) * 12 + Number(hasta.slice(5, 7)) - Number(desde.slice(5, 7));
// El recargo queda fijo el día en que se completa el pago; si todavía se debe, se calcula a la fecha indicada.
function recargoCuota(periodo, monto, pagos, alDia) {
  let acum = 0;
  for (const p of [...pagos].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    acum += Number(p.monto);
    const r = recargoEn(periodo, p.fecha);
    if (acum >= monto + r) return r;
  }
  return recargoEn(periodo, alDia);
}
// Líneas del recargo de una cuota pagada en una fecha: un recargo por cada mes atrasado + el del día
function lineasRecargo(periodo, fecha) {
  const r = recargos();
  const dv = Number(db.config.diaVencimiento) || 10;
  const mesPago = fecha.slice(0, 7);
  const dia = Number(fecha.slice(8, 10));
  const out = [];
  if (db.config.recargosDesde && cmpPeriod(periodo, db.config.recargosDesde) < 0) return out;
  for (let m = periodo; cmpPeriod(m, mesPago) < 0; m = addMonths(m, 1))
    out.push([`Recargo por mes atrasado: ${periodLabel(m)}`, Number(r.r3) || 0]);
  if (dia > dv)
    out.push([dia <= 20 ? `Recargo por pagar el ${fmtDate(fecha)}, entre el ${dv + 1} y el 20 de ${periodLabel(mesPago)}` : `Recargo por pagar el ${fmtDate(fecha)}, entre el 21 y el último día de ${periodLabel(mesPago)}`, dia <= 20 ? Number(r.r1) || 0 : Number(r.r2) || 0]);
  return out.filter(([, v]) => v > 0);
}
// Detalle de un pago para el recibo: cuota, cada recargo, lo pagado antes y lo que queda
function detallePago(pagoId) {
  const { p, ins } = datosRecibo(pagoId);
  if (p.periodo === "matricula") return null;
  const base = cuotaEn(ins, p.periodo);
  let lineas = lineasRecargo(p.periodo, p.fecha);
  const sumaR = lineas.reduce((t, [, v]) => t + v, 0);
  if (p.recargo && p.recargo !== sumaR) lineas = [["Recargo por pago fuera de término", p.recargo]]; // los montos cambiaron después del pago
  const recargo = lineas.reduce((t, [, v]) => t + v, 0);
  if (!recargo) return null;
  const idx = db.pagos.indexOf(p);
  const previo = db.pagos.filter((x, k) => k < idx && x.inscripcionId === p.inscripcionId && x.periodo === p.periodo).reduce((t, x) => t + Number(x.monto), 0);
  const total = base + recargo;
  return { base, lineas, total, previo, pendiente: Math.max(total - previo - Number(p.monto), 0) };
}
// Explicación línea por línea del recargo, para poder contársela al alumno
function detalleRecargo(ins, periodo, fecha) {
  const r = recargos();
  const dv = Number(db.config.diaVencimiento) || 10;
  const { monto, recargo, saldo } = saldoAl(ins, periodo, fecha);
  const pagado = db.pagos.filter((x) => x.inscripcionId === ins.id && x.periodo === periodo).reduce((s, x) => s + Number(x.monto), 0);
  const mesPago = fecha.slice(0, 7);
  const dia = Number(fecha.slice(8, 10));
  const lineas = [[`Cuota de ${periodLabel(periodo)}`, monto]];
  if (recargo) {
    for (let m = periodo; cmpPeriod(m, mesPago) < 0; m = addMonths(m, 1))
      lineas.push([`Recargo por mes atrasado: ${periodLabel(m)}`, Number(r.r3) || 0]);
    if (dia > dv)
      lineas.push([dia <= 20 ? `Recargo por pagar el ${fmtDate(fecha)}, entre el ${dv + 1} y el 20 de ${periodLabel(mesPago)}` : `Recargo por pagar el ${fmtDate(fecha)}, entre el 21 y el último día de ${periodLabel(mesPago)}`, dia <= 20 ? Number(r.r1) || 0 : Number(r.r2) || 0]);
  }
  if (pagado) lineas.push(["Ya pagado a cuenta", -pagado]);
  return `<p class="dr-titulo">Por qué se cobra ${money(saldo)}</p>
    <div class="dr-tabla">${lineas.map(([t, v]) => `<div class="dr-fila"><span>${esc(t)}</span><span class="num">${v < 0 ? "− " + money(-v) : money(v)}</span></div>`).join("")}
    <div class="dr-fila dr-total"><span>Total a pagar</span><span class="num">${money(saldo)}</span></div></div>
    <p class="muted dr-regla">La cuota vence el ${dv} de cada mes. Si se paga del ${dv + 1} al 20 se suman ${money(r.r1)}; del 21 a fin de mes, ${money(r.r2)}. Por cada mes que termina sin pagar la cuota se suman ${money(r.r3)}, y en el mes en que se paga vuelve a correr el recargo según el día.</p>`;
}
// Lo que falta pagar de una cuota mensual si se paga en la fecha indicada
function saldoAl(ins, periodo, fecha) {
  const monto = cuotaEn(ins, periodo);
  const pagos = db.pagos.filter((x) => x.inscripcionId === ins.id && x.periodo === periodo);
  const pagado = pagos.reduce((s, x) => s + Number(x.monto), 0);
  const r = recargoCuota(periodo, monto, pagos, fecha);
  return { monto, recargo: r, saldo: Math.max(monto + r - pagado, 0) };
}
/* ---------------- Aumentos por IPC ----------------
   Cada inscripción aumenta cada 3 meses desde su mes de inicio.
   Para el aumento del mes M se suman los últimos 3 IPC publicados
   al día 1 de M (normalmente M-4, M-3 y M-2). */
// Cuota que corresponde a un período, según los aumentos aplicados
function cuotaEn(ins, periodo) {
  const aum = [...(ins.aumentos || [])].filter((a) => a.estado === "aplicado").sort((a, b) => cmpPeriod(a.desde, b.desde));
  let v = aum.length ? Number(aum[0].anterior) : Number(ins.cuotaMensual);
  for (const a of aum) if (cmpPeriod(a.desde, periodo) <= 0) v = Number(a.monto);
  return v;
}
const IPC_URL = "https://apis.datos.gob.ar/series/api/series/?ids=145.3_INGNACNAL_DICI_M_15&representation_mode=percent_change&last=36&format=json";
const ipcStore = () => (db.config.ipc ||= { oficial: {}, manual: {}, actualizado: "" });
const ipcDe = (mes) => { const s = ipcStore(); return s.manual[mes] ?? s.oficial[mes]; };
async function actualizarIPC(forzar = false) {
  const st = ipcStore();
  if (!forzar && st.actualizado === today() && Object.keys(st.oficial).length) return;
  const cargar = (obj) => { for (const [mes, v] of Object.entries(obj)) if (v != null) st.oficial[mes] = Number(v); };
  let ok = false;
  // 1) ipc.json: lo actualiza todos los días una tarea automática del repositorio (mismo sitio, sin bloqueos)
  try {
    const r = await fetch(`ipc.json?t=${Date.now()}`, { cache: "no-store" });
    if (r.ok) { const j = await r.json(); if (j.ipc && Object.keys(j.ipc).length) { cargar(j.ipc); ok = true; } }
  } catch {}
  // 2) Respaldo: la API oficial directo
  if (!ok) {
    try {
      const r = await fetch(IPC_URL);
      const j = await r.json();
      cargar(Object.fromEntries((j.data || []).filter(([, v]) => v != null).map(([f, v]) => [f.slice(0, 7), Math.round(Number(v) * 10000) / 100])));
      ok = true;
    } catch {}
  }
  if (ok) { st.actualizado = today(); st.error = ""; }
  else st.error = "No se pudo leer el IPC oficial. Podés cargarlo a mano en Ajustes.";
  autoAplicarAumentos(); save();
  if (["panel", "ajustes"].includes(currentView)) render();
  return ok;
}
// Los 3 IPC a sumar para un aumento en el mes `mes`
function ipcParaAumento(mes) {
  const meses = [];
  for (let m = addMonths(mes, -2); meses.length < 3 && cmpPeriod(m, addMonths(mes, -14)) > 0; m = addMonths(m, -1)) {
    if (ipcDe(m) != null) meses.unshift(m); else if (meses.length) break;
  }
  if (meses.length < 3) return null;
  return { meses, pct: Math.round(meses.reduce((s, m) => s + Number(ipcDe(m)), 0) * 100) / 100 };
}
const redondear = (v) => { const r = Number(db.config.redondeo) || 1000; return Math.round(v / r) * r; };
// Meses en que le toca aumento a una inscripción (cada 3 meses desde el inicio, dentro de la duración)
function mesesDeAumento(ins, hasta) {
  const c = cursoById(ins.cursoId);
  if (sinComienzo(ins)) return [];
  const ini = ins.fechaInicio.slice(0, 7);
  const fin = addMonths(ini, (Number(c?.duracionMeses) || 1) - 1);
  const out = [];
  // Solo meses posteriores a la carga en la app: la cuota cargada ya incluye los aumentos anteriores
  const desde = (ins.creada || today()).slice(0, 7);
  for (let m = addMonths(ini, 3); cmpPeriod(m, hasta) <= 0 && cmpPeriod(m, fin) <= 0; m = addMonths(m, 3)) if (cmpPeriod(m, desde) > 0) out.push(m);
  return out;
}
// Aumentos pendientes de aplicar hasta el mes `hasta` (incluido)
function aumentosPendientes(hasta = thisPeriod()) {
  const out = [];
  for (const ins of db.inscripciones.filter((i) => i.estado === "activa")) {
    for (const mes of mesesDeAumento(ins, hasta)) {
      if ((ins.aumentos || []).some((a) => a.desde === mes)) continue;
      const anterior = cuotaEn(ins, mes);
      const ipc = ipcParaAumento(mes);
      out.push({ ins, mes, anterior, ipc, nueva: ipc ? redondear(anterior * (1 + ipc.pct / 100)) : null });
    }
  }
  return out.sort((a, b) => cmpPeriod(a.mes, b.mes) || nombreAlumno(alumnoById(a.ins.alumnoId)).localeCompare(nombreAlumno(alumnoById(b.ins.alumnoId))));
}
function aplicarAumento(insId, mes, omitir = false) {
  const ins = inscById(insId);
  const p = aumentosPendientes(mes).find((x) => x.ins.id === insId && x.mes === mes);
  if (!p) return;
  ins.aumentos ||= [];
  if (omitir) ins.aumentos.push({ desde: mes, estado: "omitido", anterior: p.anterior, monto: p.anterior });
  else {
    if (!p.ipc) return toast("Falta el IPC de algún mes para calcular este aumento");
    ins.aumentos.push({ desde: mes, estado: "aplicado", anterior: p.anterior, monto: p.nueva, pct: p.ipc.pct, ipcMeses: p.ipc.meses, fecha: today() });
    if (!ins.aumentos.some((a) => a.estado === "aplicado" && cmpPeriod(a.desde, mes) > 0)) ins.cuotaMensual = p.nueva;
  }
}
// Aplica solos los aumentos que ya corresponden y tienen IPC
function autoAplicarAumentos() {
  const pend = aumentosPendientes().filter((x) => x.ipc);
  pend.forEach((x) => aplicarAumento(x.ins.id, x.mes));
  return pend.length;
}
// WhatsApp
function numeroWhatsApp(tel) {
  let d = String(tel || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("54")) d = d.slice(2);
  d = d.replace(/^9/, "").replace(/^0/, "");
  if (d.length === 12 && d.startsWith("11") && d.slice(2, 4) === "15") d = "11" + d.slice(4);
  else { const m = d.match(/^(\d{3,4})15(\d{6,7})$/); if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2]; }
  return "549" + d;
}
const MSG_AUMENTO = "¡Hola {nombre}! ¿Cómo estás? Queríamos avisarte que este mes corre un pequeño aumento: tu cuota mensual a partir de ahora es de {cuota}, correspondiente al curso de {curso}. Recordá que la fecha de pago es hasta el 10 del mes corriente. ¡Muchas gracias!";
function mensajeAumento(x) {
  const a = alumnoById(x.ins.alumnoId);
  return (db.config.msgAumento || MSG_AUMENTO)
    .replaceAll("{nombre}", a?.nombre || "").replaceAll("{curso}", cursoById(x.ins.cursoId)?.nombre || "").replaceAll("{mes}", `${MESES[Number(x.mes.slice(5, 7)) - 1].toLowerCase()} de ${x.mes.slice(0, 4)}`)
    .replaceAll("{anterior}", money(x.anterior)).replaceAll("{cuota}", money(x.nueva)).replaceAll("{porcentaje}", x.pct != null ? pctFmt(x.pct) : "");
}
const pctFmt = (n) => `${String(n).replace(".", ",")}%`;
const mesCorto = (m) => `${MESES[Number(m.slice(5, 7)) - 1].slice(0, 3)} ${m.slice(2, 4)}`;

function cardAumentos() {
  const mes = thisPeriod(), prox = addMonths(mes, 1);
  // Aumentos de este mes (ya aplicados solos) y los que esperan IPC
  const delMes = db.inscripciones.flatMap((ins) => (ins.aumentos || []).filter((x) => x.estado === "aplicado" && x.desde === mes)
    .map((x) => ({ ins, mes, anterior: Number(x.anterior), nueva: Number(x.monto), pct: x.pct, meses: x.ipcMeses, avisado: x.avisado })));
  const sinIPC = aumentosPendientes(mes).filter((x) => !x.ipc);
  const proximos = aumentosPendientes(prox).filter((x) => x.mes === prox && x.ipc)
    .map((x) => ({ ...x, pct: x.ipc.pct, meses: x.ipc.meses, avisado: x.ins.avisos?.[prox] }));
  const fila = (x) => {
    const a = alumnoById(x.ins.alumnoId);
    const tel = numeroWhatsApp(a?.telefono || a?.telTutor);
    return `<tr>
      <td class="td-nombre"><strong>${esc(nombreAlumno(a))}</strong><div class="muted">${esc(insLabel(x.ins))}</div></td>
      <td class="num">${money(x.anterior)}</td>
      <td class="num"><span title="IPC ${(x.meses || []).map(mesCorto).join(" + ")}">+${pctFmt(x.pct)}</span></td>
      <td class="num deuda">${money(x.nueva)}</td>
      <td class="actions">${tel ? `<button class="btn ${x.avisado ? "link" : "gold sm"}" data-act="avisar-aumento" data-ins="${x.ins.id}" data-mes="${x.mes}">${x.avisado ? "✓ Avisado · reenviar" : "Avisar por WhatsApp"}</button>` : '<span class="muted">Sin celular</span>'}</td>
    </tr>`;
  };
  const tabla = (lista) => `<div class="table-wrap"><table>
    <thead><tr><th>Alumno</th><th class="num">Cuota anterior</th><th class="num">IPC</th><th class="num">Cuota nueva</th><th></th></tr></thead>
    <tbody>${lista.map(fila).join("")}</tbody></table></div>`;
  const ipcMes = ipcParaAumento(mes);
  const err = ipcStore().error;
  const mesNom = (m) => MESES[Number(m.slice(5, 7)) - 1];
  return `<div class="card">
    <h2>Aumentos del mes</h2>
    <p class="muted">${ipcMes ? `Aumento de ${mesNom(mes)}: IPC de ${ipcMes.meses.map(mesNom).join(", ")} = <strong>+${pctFmt(ipcMes.pct)}</strong>. Se aplica solo a cada alumno que cumple 3 meses.` : "Todavía no hay IPC suficiente para calcular el aumento de este mes."} ${err ? `<span class="badge warn">${esc(err)}</span>` : ""}</p>
    ${delMes.length ? tabla(delMes) : '<div class="empty">Ningún alumno tiene aumento este mes.</div>'}
    ${sinIPC.length ? `<p class="muted"><span class="badge warn">${sinIPC.length} aumento${sinIPC.length === 1 ? "" : "s"} esperando el IPC</span> Se aplican solos cuando esté el dato${Nube.esTitular() ? ", o cargalo a mano en Ajustes" : ""}.</p>` : ""}
    ${proximos.length ? `<h3 class="form-sub">Aumentan en ${periodLabel(prox)} (estimado)</h3>${tabla(proximos)}<p class="muted">Valor estimado con el IPC publicado hoy. Se confirma solo el 1 de ${mesNom(prox).toLowerCase()}.</p>` : ""}
  </div>`;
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
function openModal({ title, body, okText = "Guardar", onSubmit, onOpen, popup = false }) {
  const dlg = $("#modal");
  dlg.classList.toggle("popup", popup); // ventana chica y centrada, también en el celular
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
  $("#modal-x").onclick = () => $("#modal-cancel").click(); // la cruz hace lo mismo que el botón de abajo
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
  if (view === "ajustes" && !Nube.esTitular()) view = "panel"; // los ajustes son solo de la titular
  currentView = view;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (autoAplicarAumentos()) save();
  const views = { panel: viewPanel, alumnos: viewAlumnos, cursos: viewCursos, cuotas: viewCuotas, pagos: viewPagos, ajustes: viewAjustes, movimientos: Nube.vistaMovimientos };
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

  return `<div class="vista-panel">
  <div class="view-head">
    <h1>Panel</h1>
  </div>
  ${Nube.esTitular() ? `<div class="kpis">
    <div class="kpi dark"><div class="label">Cobrado en ${MESES[new Date().getMonth()]}</div><div class="value">${money(cobradoMes)}</div></div>
    <div class="kpi"><div class="label">Alumnos activos</div><div class="value">${activos}</div></div>
    <div class="kpi gold"><div class="label">Cuotas vencidas</div><div class="value">${vencidas.length}</div></div>
    <div class="kpi"><div class="label">Deuda total</div><div class="value">${money(deudaTotal)}</div></div>
  </div>` : ""}
  ${db.inscripciones.length ? cardAumentos() : ""}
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
  </div></div>`;
}

// Íconos de las acciones (siguen el color del botón)
const svgIcono = (d) => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONO = {
  ficha: svgIcono('<rect x="5" y="3.5" width="14" height="17.5" rx="2"/><path d="M9 2.5v2.5M15 2.5v2.5M8.5 10h7M8.5 13.5h7M8.5 17h4"/>'),
  editar: svgIcono('<path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
  eliminar: svgIcono('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>'),
};

// Eliminar un alumno: se borran también sus inscripciones y sus pagos (y por lo tanto sus recibos)
function eliminarAlumno(id) {
  const a = alumnoById(id);
  const ins = db.inscripciones.filter((i) => i.alumnoId === id);
  const idsIns = new Set(ins.map((i) => i.id));
  const pagos = db.pagos.filter((p) => idsIns.has(p.inscripcionId));
  const total = pagos.reduce((t, p) => t + Number(p.monto), 0);
  openModal({
    title: "Eliminar alumno",
    popup: true,
    body: `<p>¿Seguro que querés eliminar a <strong>${esc(nombreAlumno(a))}</strong>? No se puede deshacer.</p>
      ${ins.length || pagos.length ? `<p>También se borran ${ins.length ? (ins.length === 1 ? "su inscripción" : `sus ${ins.length} inscripciones`) : ""}${ins.length && pagos.length ? " y " : ""}${pagos.length ? `${pagos.length === 1 ? "su pago" : `sus ${pagos.length} pagos`} (${money(total)}) con sus recibos` : ""}.</p>` : ""}
      ${pagos.length ? `<p class="aviso-cambio">Esos pagos dejan de contar en lo cobrado y en los totales. Si el alumno dejó de venir, conviene pasarlo a <strong>Inactivo</strong>: no aparece más en la lista pero se guarda todo lo que pagó.</p>` : ""}
      <div class="toolbar">
        <button type="button" class="btn rojo" id="el-si">Eliminar</button>
        ${pagos.length && esActivo(a) ? `<button type="button" class="btn borde-dorado" id="el-inactivo">Pasar a Inactivo</button>` : ""}
        <button type="button" class="btn ghost" id="el-no">Cancelar</button>
      </div>`,
    okText: "Cancelar",
    onSubmit: () => {},
    onOpen: () => {
      $("#modal-cancel").style.display = "none";
      $("#el-si").onclick = () => {
        db.inscripciones = db.inscripciones.filter((i) => i.alumnoId !== id);
        db.pagos = db.pagos.filter((p) => !idsIns.has(p.inscripcionId));
        db.alumnos = db.alumnos.filter((x) => x.id !== id);
        $("#modal").close(); save(); render(); toast("Alumno eliminado");
      };
      $("#el-no").onclick = () => $("#modal").close();
      const ina = $("#el-inactivo");
      if (ina) ina.onclick = () => { a.activo = false; $("#modal").close(); save(); render(); toast("Alumno pasado a Inactivo"); };
    },
  });
}

function viewAlumnos() {
  const q = ui.alumnosQ.toLowerCase();
  const est = ui.alumnosEstado;
  const lista = db.alumnos
    .filter((a) => est === "todos" || (est === "inactivos" ? !esActivo(a) : esActivo(a)))
    .filter((a) => !q || `${a.nombre} ${a.apellido} ${a.dni} ${a.telefono}`.toLowerCase().includes(q))
    .sort((a, b) => nombreAlumno(a).localeCompare(nombreAlumno(b)));
  return `
  <div class="view-head">
    ${tituloVista("alumnos", "Alumnos")}
    <div class="toolbar">
      <input type="search" id="q-alumnos" placeholder="Buscar por nombre, DNI o teléfono" value="${esc(ui.alumnosQ)}">
      <select id="f-alumnos">${[["activos", "Activos"], ["inactivos", "Inactivos"], ["todos", "Todos"]].map(([v, t]) => `<option value="${v}" ${ui.alumnosEstado === v ? "selected" : ""}>${t}</option>`).join("")}</select>
      <button class="btn bordo" data-act="nuevo-alumno">+ Nuevo alumno</button>
    </div>
  </div>
  <div class="card table-wrap">
    <table class="tabla-alumnos">
      <thead><tr><th>Alumno</th><th>DNI</th><th>Teléfono</th><th>Cursos</th><th class="num">Deuda</th><th></th></tr></thead>
      <tbody>
      ${
        lista.length
          ? lista
              .map((a) => {
                const ins = db.inscripciones.filter((i) => i.alumnoId === a.id);
                const deuda = deudaAlumno(a.id);
                return `<tr>
                  <td class="td-nombre"><strong>${esc(nombreAlumno(a))}</strong>${esActivo(a) ? "" : ' <span class="badge muted">Inactivo</span>'}<div class="muted">${esc(a.email)}</div></td>
                  <td>${esc(a.dni)}</td>
                  <td>${esc(a.telefono)}</td>
                  <td><div class="chips">${
                    ins
                      .map((i) => `<span class="badge ${i.estado === "activa" ? "bordo" : "muted"}">${esc(insLabel(i))}${i.estado !== "activa" ? ` (${i.estado})` : ""}</span>`)
                      .join("") || '<span class="muted">Sin cursos</span>'
                  }</div></td>
                  <td class="num">${deuda > 0 ? `<span class="badge danger">${money(deuda)}</span>` : '<span class="badge ok">Al día</span>'}</td>
                  <td class="actions">
                    <button class="btn link" data-act="inscribir" data-id="${a.id}">Inscribir</button>
                    <button class="btn-icono" data-act="ficha-alumno" data-id="${a.id}" title="Ver ficha" aria-label="Ver ficha">${ICONO.ficha}</button>
                    <button class="btn-icono" data-act="editar-alumno" data-id="${a.id}" title="Editar" aria-label="Editar">${ICONO.editar}</button>
                    <button class="btn-icono" data-act="eliminar-alumno" data-id="${a.id}" title="Eliminar" aria-label="Eliminar">${ICONO.eliminar}</button>
                  </td>
                </tr>`;
              })
              .join("")
          : `<tr><td colspan="6" class="empty">${db.alumnos.length ? (est === "activos" && !q ? "No hay alumnos activos." : "Sin resultados.") : "Todavía no hay alumnos cargados."}</td></tr>`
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
      ? `<div class="kpis">${[...db.cursos].sort((x, y) => esActivo(y) - esActivo(x))
          .map((c) => {
            const act = db.inscripciones.filter((i) => i.cursoId === c.id && i.estado === "activa").length;
            return `<div class="card course-card ${esActivo(c) ? "" : "inactivo"}">
              ${etiquetaActivo(c)}
              <h2>${esc(c.nombre)}</h2>
              <div class="price">${money(c.cuotaMensual)} <span class="muted">/ mes</span></div>
              <p class="muted">${esc(c.duracionMeses)} ${Number(c.duracionMeses) === 1 ? "mes" : "meses"} · Matrícula ${money(c.matricula)}${c.horario ? ` · ${esc(c.horario)}` : ""}</p>
              ${c.descripcion ? `<p>${esc(c.descripcion)}</p>` : ""}
              <p><span class="badge bordo">${act} alumno${act === 1 ? "" : "s"} activo${act === 1 ? "" : "s"}</span></p>
              <div class="curso-acciones">
                <button class="btn-icono" data-act="editar-curso" data-id="${c.id}" title="Editar curso" aria-label="Editar curso">${ICONO.editar}</button>
                <button class="btn-icono" data-act="borrar-curso" data-id="${c.id}" title="Eliminar curso" aria-label="Eliminar curso">${ICONO.eliminar}</button>
              </div>
            </div>`;
          })
          .join("")}</div>`
      : `<div class="card empty">Cargá los cursos de la academia (Corte, Colorimetría, Peinados, Barbería…) con su cuota mensual y duración.</div>`
  }`;
}

// Cursos que coinciden con el filtro de Cuotas: el elegido de la lista, o los que contienen lo escrito
function cursosFiltroCuotas() {
  if (ui.cuotasCursoId) return db.cursos.filter((c) => c.id === ui.cuotasCursoId);
  const q = norm(ui.cuotasCursoQ);
  return q ? db.cursos.filter((c) => esActivo(c) && norm(cursoLabel(c)).includes(q)) : null;
}
function sugerenciasCurso() {
  if (!ui.cuotasCursoAbierto || ui.cuotasCursoId) return "";
  const q = norm(ui.cuotasCursoQ);
  const lista = db.cursos.filter(esActivo).filter((c) => !q || norm(cursoLabel(c)).includes(q)).sort((x, y) => cursoLabel(x).localeCompare(cursoLabel(y)));
  if (!lista.length) return `<div class="sugerencias"><div class="sug-vacia">Ningún curso coincide</div></div>`;
  return `<div class="sugerencias" role="listbox">${lista
    .map((c) => {
      const n = db.inscripciones.filter((i) => i.cursoId === c.id && i.estado === "activa").length;
      return `<button type="button" class="sug" data-curso-sug="${c.id}">${esc(cursoLabel(c))}<span>${n} ${n === 1 ? "alumno" : "alumnos"}</span></button>`;
    })
    .join("")}</div>`;
}
function cardAlumnosDelCurso(cursos) {
  const ids = new Set(cursos.map((c) => c.id));
  const titulo = cursos.length === 1 ? esc(cursoLabel(cursos[0])) : `${cursos.length} cursos que coinciden`;
  const filas = db.inscripciones
    .filter((i) => ids.has(i.cursoId) && i.estado === "activa")
    .map((i) => {
      const deb = cuotasDeInscripcion(i).filter((c) => c.saldo > 0 && c.periodo !== "matricula");
      return { i, a: alumnoById(i.alumnoId), deb, deuda: deb.reduce((s, c) => s + c.saldo, 0), vencidas: deb.filter((c) => c.estado === "vencida").length };
    })
    .sort((x, y) => y.deuda - x.deuda || nombreAlumno(x.a).localeCompare(nombreAlumno(y.a)));
  const deben = filas.filter((f) => f.deuda > 0);
  const total = deben.reduce((s, f) => s + f.deuda, 0);
  return `<div class="card">
    <div class="card-head"><h2>Alumnos de ${titulo}</h2></div>
    <p class="muted" style="margin-top:0">${filas.length} ${filas.length === 1 ? "alumno inscripto" : "alumnos inscriptos"} · ${deben.length ? `<strong class="deuda">${deben.length} ${deben.length === 1 ? "debe" : "deben"} ${money(total)}</strong>` : "todos al día"}</p>
    ${
      filas.length
        ? `<div class="table-wrap"><table>
      <thead><tr><th>Alumno</th><th>Curso</th><th>Debe</th><th class="num">Deuda</th><th></th></tr></thead>
      <tbody>${filas
        .map(
          (f) => `<tr>
          <td class="td-nombre">${esc(nombreAlumno(f.a))}</td>
          <td>${esc(insLabel(f.i))}</td>
          <td>${f.deb.length ? `${f.deb.map((c) => `<span class="badge ${c.estado === "vencida" ? "danger" : "warn"}">${periodLabel(c.periodo)}</span>`).join(" ")}` : '<span class="badge ok">Al día</span>'}</td>
          <td class="num ${f.deuda > 0 ? "deuda" : ""}">${money(f.deuda)}</td>
          <td class="actions"><button class="btn link gris" data-act="ficha-alumno" data-id="${f.i.alumnoId}">Ficha</button></td>
        </tr>`
        )
        .join("")}</tbody></table></div>`
        : `<div class="empty">No hay alumnos activos en este curso.</div>`
    }
  </div>`;
}

// Flecha para volver a la lista completa cuando hay un filtro puesto
const FILTRADO = {
  alumnos: () => !!ui.alumnosQ || ui.alumnosEstado !== "activos",
  cuotas: () => !!(ui.cuotasQ || ui.cuotasCursoQ || ui.cuotasCursoId) || ui.cuotasFiltro !== "todas",
  pagos: () => !!(ui.pagosMes || ui.pagosQ),
};
const LIMPIAR_FILTRO = {
  alumnos: () => Object.assign(ui, { alumnosQ: "", alumnosEstado: "activos" }),
  cuotas: () => Object.assign(ui, { cuotasQ: "", cuotasCursoQ: "", cuotasCursoId: "", cuotasCursoAbierto: false, cuotasFiltro: "todas" }),
  pagos: () => Object.assign(ui, { pagosMes: "", pagosQ: "" }),
};
const tituloVista = (vista, texto) => `<div class="titulo-vista">${FILTRADO[vista]() ? `<button class="btn-volver" data-act="volver-filtro" data-vista="${vista}" title="Volver a la lista completa" aria-label="Volver a la lista completa"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button>` : ""}<h1>${texto}</h1></div>`;

function viewCuotas() {
  const q = ui.cuotasQ.toLowerCase();
  const cursosF = cursosFiltroCuotas();
  let cuotas = todasLasCuotas().filter((c) => c.periodo !== "matricula"); // en Cuotas se ven solo las cuotas mensuales
  if (cursosF) { const ids = new Set(cursosF.map((c) => c.id)); cuotas = cuotas.filter((c) => ids.has(c.ins.cursoId)); }
  if (ui.cuotasFiltro === "adeudadas") cuotas = cuotas.filter((c) => c.saldo > 0);
  else if (ui.cuotasFiltro !== "todas") cuotas = cuotas.filter((c) => c.estado === ui.cuotasFiltro);
  if (q) cuotas = cuotas.filter((c) => `${nombreAlumno(alumnoById(c.ins.alumnoId))} ${c.curso.nombre}`.toLowerCase().includes(q));
  cuotas.sort((a, b) => b.vence.localeCompare(a.vence));
  const opt = (v, t) => `<option value="${v}" ${ui.cuotasFiltro === v ? "selected" : ""}>${t}</option>`;
  return `
  <div class="view-head">
    ${tituloVista("cuotas", "Cuotas")}
    <div class="toolbar">
      <div class="filtro-curso">
        <input type="search" id="q-curso-cuotas" placeholder="Filtrar por curso" autocomplete="off" value="${esc(ui.cuotasCursoQ)}">
        ${sugerenciasCurso()}
      </div>
      <input type="search" id="q-cuotas" placeholder="Buscar alumno" value="${esc(ui.cuotasQ)}">
      <select id="f-cuotas">${opt("todas", "Todas")}${opt("adeudadas", "Adeudadas")}${opt("vencida", "Vencidas")}${opt("pendiente", "Pendientes")}${opt("parcial", "Pago parcial")}${opt("pagada", "Pagadas")}</select>
    </div>
  </div>
  <p class="muted">Las cuotas se generan solas cada mes para cada inscripción activa. Vencen el día ${db.config.diaVencimiento} de cada mes; después se suma el recargo (${money(recargos().r1)} hasta el 20, ${money(recargos().r2)} hasta fin de mes y ${money(recargos().r3)} por cada mes que pasa sin pagar, más el recargo del mes en curso).</p>
  ${cursosF ? (cursosF.length ? cardAlumnosDelCurso(cursosF) : `<div class="card empty">Ningún curso coincide con “${esc(ui.cuotasCursoQ)}”.</div>`) : ""}
  ${cursosF && cursosF.length ? `<h2 class="sub-titulo">Cuotas del curso</h2>` : ""}
  <div class="card">${tablaCuotas(cuotas, false)}</div>`;
}

function tablaCuotas(cuotas, compacto) {
  if (!cuotas.length) return `<div class="empty">${compacto ? "No hay cuotas vencidas. ¡Todo al día!" : "No hay cuotas para mostrar."}</div>`;
  return `<div class="table-wrap"><table>
    <thead><tr><th>Alumno</th><th>Curso</th><th>Período</th>${compacto ? "" : "<th>Vence</th>"}<th class="num">Saldo</th>${compacto ? "" : "<th>Estado</th>"}<th></th></tr></thead>
    <tbody>${cuotas
      .map(
        (c) => `<tr>
        <td class="td-nombre">${esc(nombreAlumno(alumnoById(c.ins.alumnoId)))}</td>
        <td>${esc(insLabel(c.ins))}</td>
        <td>${periodLabel(c.periodo)}</td>
        ${compacto ? "" : `<td>${fmtDate(c.vence)}</td>`}
        <td class="num ${c.saldo > 0 ? "deuda" : ""}">${c.saldo > 0 ? money(c.saldo) : money(c.monto)}${c.recargo ? `<div class="muted nota-recargo">incluye recargo ${money(c.recargo)}</div>` : ""}</td>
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
  const qp = norm(ui.pagosQ);
  if (qp) pagos = pagos.filter((p) => { const ins = inscById(p.inscripcionId); const a = ins && alumnoById(ins.alumnoId); return qp.split(" ").every((w) => norm(`${nombreAlumno(a)} ${a?.dni || ""}`).includes(w)); });
  pagos.sort((a, b) => (b.fecha + b.id).localeCompare(a.fecha + a.id));
  const total = pagos.reduce((s, p) => s + Number(p.monto), 0);
  const porMetodo = {};
  pagos.forEach((p) => (porMetodo[p.metodo] = (porMetodo[p.metodo] || 0) + Number(p.monto)));
  return `
  <div class="view-head">
    ${tituloVista("pagos", "Pagos")}
    <div class="toolbar">
      <input type="search" id="q-pagos" placeholder="Buscar alumno" value="${esc(ui.pagosQ)}">
      <select id="f-pagos"><option value="">Todos los meses</option>${meses.map((m) => `<option value="${m}" ${ui.pagosMes === m ? "selected" : ""}>${periodLabel(m)}</option>`).join("")}</select>
      <button class="btn ghost" data-act="exportar-csv">Exportar CSV</button>
      <button class="btn bordo" data-act="nuevo-pago">+ Registrar pago</button>
    </div>
  </div>
  ${Nube.esTitular() ? `<div class="kpis">
    <div class="kpi dark"><div class="label">Total ${ui.pagosMes ? periodLabel(ui.pagosMes) : "histórico"}</div><div class="value">${money(total)}</div></div>
    ${Object.entries(porMetodo).map(([m, v]) => `<div class="kpi"><div class="label">${esc(m)}</div><div class="value">${money(v)}</div></div>`).join("")}
  </div>` : ""}
  <div class="card">${tablaPagos(pagos, false)}</div>`;
}

function tablaPagos(pagos, compacto) {
  if (!pagos.length) return `<div class="empty">Todavía no hay pagos registrados.</div>`;
  return `<div class="table-wrap"><table class="${compacto ? "" : "tabla-pagos"}">
    <thead><tr><th>Fecha</th><th>Alumno</th>${compacto ? "" : "<th>Curso</th>"}<th>Concepto</th>${compacto ? "" : "<th>Medio</th>"}<th class="num">Monto</th>${compacto ? "" : "<th></th>"}</tr></thead>
    <tbody>${pagos
      .map((p) => {
        const ins = inscById(p.inscripcionId);
        const al = ins && alumnoById(ins.alumnoId);
        const cu = ins && cursoById(ins.cursoId);
        return `<tr>
          <td>${fmtDate(p.fecha)}</td>
          <td class="td-nombre">${esc(nombreAlumno(al))}</td>
          ${compacto ? "" : `<td>${esc(cu?.nombre || "—")}</td>`}
          <td>${periodLabel(p.periodo)}</td>
          ${compacto ? "" : `<td>${esc(p.metodo)}</td>`}
          <td class="num">${money(p.monto)}</td>
          ${compacto ? "" : `<td class="actions acciones-pago"><button class="btn link gris" data-act="recibo" data-id="${p.id}">Recibo</button><button class="btn link gris" data-act="mail-recibo" data-id="${p.id}" title="${p.enviado ? `Enviado a ${esc(p.enviado.a)} el ${fmtDate(p.enviado.fecha)}` : "Enviar el recibo al mail del alumno"}">${p.enviado ? "Reenviar mail" : "Enviar mail"}</button><button class="btn link gris" data-act="fecha-pago" data-id="${p.id}">Cambiar fecha</button><button class="btn link danger" data-act="borrar-pago" data-id="${p.id}">Anular</button></td>`}
        </tr>`;
      })
      .join("")}</tbody></table></div>`;
}

function viewAjustes() {
  return `
  <div class="view-head"><h1>Ajustes</h1></div>
  ${Nube.tarjeta()}
  <div class="grid-2">
    <div class="card">
      <h2>Vencimiento</h2>
      <div class="field"><label>Día del mes en que vence la cuota</label>
        <input type="number" id="cfg-dia" min="1" max="28" value="${db.config.diaVencimiento}"></div>
      <h3 class="form-sub">Recargos por pago fuera de término</h3>
      <div class="field"><label>Del día ${(Number(db.config.diaVencimiento) || 10) + 1} al 20</label><input type="number" id="cfg-r1" min="0" step="1" value="${recargos().r1}"></div>
      <div class="field"><label>Del 21 al último día del mes</label><input type="number" id="cfg-r2" min="0" step="1" value="${recargos().r2}"></div>
      <div class="field"><label>Por cada mes atrasado (se suma al terminar cada mes)</label><input type="number" id="cfg-r3" min="0" step="1" value="${recargos().r3}"></div>
      <div class="field"><label>Aplicar recargos desde la cuota de</label><input type="month" id="cfg-rdesde" value="${esc(db.config.recargosDesde || thisPeriod())}"></div>
      <p class="muted">Se suman solos a la cuota que no se pagó a tiempo. Las cuotas anteriores a ese mes no tienen recargo. La matrícula tampoco.</p>
      <h3 class="form-sub">Mail de la academia</h3>
      <div class="field"><label>Mail de la academia (aparece al pie de los recibos)</label><input type="email" id="cfg-mail" value="${esc(db.config.mailAcademia || "")}" placeholder="info@academiazulana.com"></div>
      <p class="muted">Aparece al pie de los recibos.</p>
      <p><button class="btn bordo" data-act="guardar-config">Guardar</button></p>
    </div>
    <div class="card">
      <h2>Copia de seguridad</h2>
      <p class="muted">${Nube.activa ? "Los datos ya se guardan en la nube. Igual conviene descargar una copia cada tanto." + (Nube.esTitular() ? " Restaurar una copia o borrar todo cambia los datos en todos los dispositivos." : "") : "Los datos se guardan en este navegador. Descargá una copia seguido y usala para pasar los datos a otra computadora."}</p>
      <div class="toolbar">
        <button class="btn dark" data-act="backup">Descargar copia</button>
        ${Nube.esTitular() ? '<label class="btn ghost">Restaurar copia<input type="file" id="restore" accept="application/json" hidden></label>' : ""}
      </div>
      ${Nube.esTitular() ? `<hr style="border:none;border-top:1px solid var(--linea);margin:18px 0">
      <div class="toolbar">
        ${Nube.activa ? "" : '<button class="btn ghost" data-act="demo">Cargar datos de ejemplo</button>'}
        <button class="btn link danger" data-act="reset">Borrar todo</button>
      </div>` : ""}
    </div>
  </div>
  ${cardIPC()}
  ${cardFormularioOnline()}
  ${cardRecibosMail()}`;
}

function cardIPC() {
  const st = ipcStore();
  const meses = [];
  for (let k = 13; k >= 2; k--) meses.push(addMonths(thisPeriod(), -k));
  const r = Number(db.config.redondeo) || 1000;
  return `<div class="card">
    <h2>Aumentos por IPC</h2>
    <p class="muted">Las cuotas aumentan solas cada 3 meses desde el mes de inicio de cada alumno, sumando los últimos 3 IPC publicados por el INDEC. La app lee el IPC oficial sola${st.actualizado ? ` (última consulta: ${fmtDate(st.actualizado)})` : ""}. Si falta un mes o querés corregirlo, escribilo en la columna “Manual”.</p>
    ${st.error ? `<p><span class="badge warn">${esc(st.error)}</span></p>` : ""}
    <div class="field" style="max-width:320px"><label>Redondear la cuota nueva a</label>
      <select id="cfg-redondeo">${[100, 500, 1000].map((v) => `<option value="${v}" ${v === r ? "selected" : ""}>$ ${v.toLocaleString("es-AR")} más cercanos</option>`).join("")}</select></div>
    <div class="table-wrap" style="margin-top:14px"><table>
      <thead><tr><th>Mes</th><th class="num">IPC oficial</th><th>Manual</th></tr></thead>
      <tbody>${meses.reverse().map((m) => `<tr><td>${periodLabel(m)}</td><td class="num">${st.oficial[m] != null ? pctFmt(st.oficial[m]) : '<span class="muted">sin dato</span>'}</td>
        <td><input data-ipc-mes="${m}" inputmode="decimal" placeholder="%" value="${st.manual[m] != null ? String(st.manual[m]).replace(".", ",") : ""}" style="max-width:110px"></td></tr>`).join("")}</tbody>
    </table></div>
    <div class="field" style="margin-top:16px"><label>Mensaje de WhatsApp para avisar el aumento</label>
      <textarea id="cfg-msg" rows="5">${esc(db.config.msgAumento || MSG_AUMENTO)}</textarea>
      <p class="muted" style="margin:6px 0 0">Podés usar {nombre}, {curso}, {mes}, {anterior}, {cuota} y {porcentaje}.</p></div>
    <div class="toolbar" style="margin-top:14px">
      <button class="btn bordo" data-act="guardar-ipc">Guardar</button>
      <button class="btn ghost" data-act="actualizar-ipc">Actualizar IPC oficial</button>
    </div>
  </div>`;
}
function cardFormularioOnline() {
  const cfg = db.config;
  return `<div class="card">
    <h2>Formulario online</h2>
    <p class="muted">Conectá la planilla de respuestas del Google Form. Así, al crear un alumno, tocás <strong>Completar con formulario online</strong> y la app trae sus datos sola.</p>
    <p>${cfg.formUrl ? '<span class="badge ok">Conectado</span>' : '<span class="badge muted">Sin conectar</span>'}${cfg.formUrl && (cfg.formVersion || 1) < 2 ? ' <span class="badge warn">Código del script desactualizado</span>' : ""}</p>
    <details class="pasos" ${cfg.formUrl && (cfg.formVersion || 1) >= 2 ? "" : "open"}>
      <summary>Cómo conectarlo (una sola vez, mejor desde la computadora)</summary>
      <ol>
        <li>Abrí la <strong>planilla de respuestas</strong> del formulario en Google Sheets.</li>
        <li>Andá a <strong>Extensiones → Apps Script</strong>. Borrá lo que aparece y pegá el código de abajo (botón <strong>Copiar código</strong>).</li>
        <li>Tocá <strong>Implementar → Nueva implementación</strong>. En tipo elegí <strong>Aplicación web</strong>. En “Ejecutar como” dejá <strong>Yo</strong> y en “Quién tiene acceso” elegí <strong>Cualquier usuario</strong>. Tocá <strong>Implementar</strong> y autorizá con tu cuenta de Google.</li>
        <li>Copiá la <strong>URL de la aplicación web</strong> (termina en <code>/exec</code>) y pegala acá abajo.</li>
      </ol>
      <p><strong>Si ya lo tenías conectado y hay que actualizar el código:</strong> en Apps Script borrá todo, pegá el código nuevo y guardá. Después andá a <strong>Implementar → Gestionar implementaciones</strong>, tocá el lápiz (editar), en <strong>Versión</strong> elegí <strong>Nueva versión</strong> y tocá <strong>Implementar</strong>. La URL no cambia. Al final tocá <strong>Guardar y probar</strong> acá abajo.</p>
      <p class="muted">El código ya trae tu clave secreta. Sin esa clave, el script no devuelve ningún dato, y solo responde con las filas del nombre buscado.</p>
      <textarea id="cfg-script" rows="6" readonly>${esc(appsScript(cfg.formClave || ""))}</textarea>
      <div class="toolbar" style="margin-top:10px"><button class="btn ghost" data-act="copiar-script">Copiar código</button></div>
    </details>
    <div class="field" style="margin-top:16px"><label>Clave secreta</label>
      <input id="cfg-form-clave" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(cfg.formClave || "")}">
      <p class="muted" style="margin:6px 0 0">Para usarlo en otro celular o computadora, poné ahí la misma URL y la misma clave.</p></div>
    <div class="field" style="margin-top:16px"><label>URL de la aplicación web</label>
      <input id="cfg-form-url" type="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(cfg.formUrl || "")}"></div>
    <div class="toolbar" style="margin-top:12px">
      <button class="btn bordo" data-act="guardar-form">Guardar y probar</button>
      ${cfg.formUrl ? '<button class="btn link danger" data-act="desconectar-form">Desconectar</button>' : ""}
    </div>
  </div>`;
}
function cardRecibosMail() {
  const cfg = db.config;
  if (!cfg.hostClave) { cfg.hostClave = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""); save(); }
  return `<div class="card">
    <h2>Recibos por mail</h2>
    <p class="muted">Los recibos salen con el PDF adjunto desde el mail de la academia, a través de un archivo que se sube una sola vez al hosting de Hostinger.</p>
    <p>${!cfg.hostUrl ? '<span class="badge muted">Sin conectar</span>' : cfg.hostEstado?.ok ? `<span class="badge ok">Conectado</span> <span class="muted">Salen desde ${esc(cfg.hostEstado.desde || "")}</span>` : cfg.hostEstado ? '<span class="badge danger">No conecta</span>' : '<span class="badge warn">Sin probar: tocá Guardar y probar</span>'}</p>
    ${cfg.hostUrl && cfg.hostEstado && !cfg.hostEstado.ok ? `<p class="muted host-error">${esc(cfg.hostEstado.msg || "")}</p>` : ""}
    <div class="field"><label>Clave secreta (va en el archivo config-recibos.php)</label>
      <input id="cfg-host-clave" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(cfg.hostClave)}">
      <div class="toolbar" style="margin-top:8px"><button class="btn ghost sm" data-act="copiar-host-clave">Copiar clave</button></div>
      <p class="muted" style="margin:6px 0 0">Para usar la app en otro celular o computadora, poné ahí la misma dirección y la misma clave.</p></div>
    <div class="field"><label>Dirección del archivo de envío</label>
      <input id="cfg-host-url" type="url" placeholder="https://recibos.academiazulana.com/recibos/enviar-recibo.php" value="${esc(cfg.hostUrl || "")}"></div>
    <div class="toolbar" style="margin-top:12px">
      <button class="btn bordo" data-act="guardar-host">Guardar y probar</button>
      ${cfg.hostUrl ? '<button class="btn link danger" data-act="desconectar-host">Desconectar</button>' : ""}
    </div>
  </div>`;
}
// Prueba el archivo de Hostinger y explica qué falla, si falla
async function probarHost(url, clave) {
  let r;
  try {
    r = await fetch(url, { method: "POST", body: JSON.stringify({ clave, probar: 1 }) });
  } catch {
    return { ok: false, msg: `No hubo respuesta de ${url}. Abrí esa dirección en el navegador: si dice “El archivo de envío está funcionando”, avisame; si da error 404, el archivo no está en esa carpeta.` };
  }
  let d = null;
  try { d = await r.json(); } catch { /* no es JSON */ }
  if (!d) return { ok: false, msg: `La dirección respondió, pero no es el archivo de envío (código ${r.status}). Revisá que enviar-recibo.php esté en la carpeta recibos dentro de public_html.` };
  if (d.ok && d.desde) return { ok: true, desde: d.desde, fecha: today() };
  if (d.error === "clave") return { ok: false, msg: "La clave no coincide: copiá de nuevo la clave de acá y pegala en config-recibos.php." };
  if (d.error === "config") return { ok: false, msg: d.detalle || "No encuentro config-recibos.php." };
  return { ok: false, msg: d.detalle || d.mensaje || d.error || "Respuesta inesperada del archivo de envío." };
}
function appsScript(clave) {
  return `// Academia Zulana · conexión con la app (no compartas este código: tiene tu clave)
const CLAVE = "${clave}";

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.clave !== CLAVE) return json({ error: "clave" });
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  // Se revisan todas las pestañas (primero las de "Respuestas") y en cada una se busca la fila de títulos
  const hojas = libro.getSheets().sort((a, b) => (/^respuestas/i.test(b.getName()) ? 1 : 0) - (/^respuestas/i.test(a.getName()) ? 1 : 0));
  const tablas = [];
  hojas.forEach((h) => {
    const datos = h.getDataRange().getDisplayValues();
    const fila = datos.slice(0, 15).findIndex((f) => f.some((t) => norm(t).includes("nombre")));
    if (fila < 0) return;
    const titulos = datos[fila];
    let colNombre = titulos.findIndex((t) => norm(t).includes("nombre") && norm(t).includes("apellido"));
    if (colNombre < 0) colNombre = titulos.findIndex((t) => norm(t).includes("nombre"));
    const colDni = titulos.findIndex((t) => norm(t).includes("dni"));
    tablas.push({ hoja: h.getName(), titulos, colNombre, colDni, filas: datos.slice(fila + 1).filter((f) => f.some((x) => String(x).trim())) });
  });
  if (p.test) return json({ ok: true, v: 2, filas: tablas.reduce((t, x) => t + x.filas.length, 0), hojas: tablas.map((t) => ({ nombre: t.hoja, filas: t.filas.length, columna: t.titulos[t.colNombre] })) });
  if (!tablas.length) return json({ error: "sin-columna", v: 2 });
  const q = norm(p.q);
  const palabras = q.split(" ").filter(Boolean);
  const soloNumeros = q.replace(/\\D/g, "");
  if (!palabras.length) return json({ rows: [], v: 2 });
  let rows = [];
  tablas.forEach((t) => {
    t.filas.forEach((f) => {
      const nombre = norm(f[t.colNombre]);
      const dni = t.colDni < 0 ? "" : String(f[t.colDni] || "").replace(/\\D/g, "");
      if ((soloNumeros.length >= 6 && dni === soloNumeros) || palabras.every((w) => nombre.split(" ").some((n) => n.startsWith(w))))
        rows.push(Object.fromEntries(t.titulos.map((x, i) => [x, f[i]])));
    });
  });
  rows = rows.reverse().slice(0, 15);
  return json({ rows, v: 2 });
}

function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

/* ======================= ACCIONES ======================= */

function bind() {
  $("#app").querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", () => actions[el.dataset.act]?.(el.dataset)));
  $("#app").querySelectorAll("[data-go]").forEach((el) => el.addEventListener("click", () => go(el.dataset.go)));
  const qa = $("#q-alumnos");
  if (qa) qa.oninput = (e) => { ui.alumnosQ = e.target.value; rerenderKeepFocus("#q-alumnos"); };
  const qpg = $("#q-pagos");
  if (qpg) qpg.oninput = (e) => { ui.pagosQ = e.target.value; rerenderKeepFocus("#q-pagos"); };
  const qc = $("#q-cuotas");
  if (qc) qc.oninput = (e) => { ui.cuotasQ = e.target.value; rerenderKeepFocus("#q-cuotas"); };
  const qcc = $("#q-curso-cuotas");
  if (qcc) {
    qcc.onfocus = () => { if (!ui.cuotasCursoAbierto && !ui.cuotasCursoId) { ui.cuotasCursoAbierto = true; rerenderKeepFocus("#q-curso-cuotas"); } };
    qcc.oninput = (e) => { ui.cuotasCursoQ = e.target.value; ui.cuotasCursoId = ""; ui.cuotasCursoAbierto = true; rerenderKeepFocus("#q-curso-cuotas"); };
    qcc.onblur = () => setTimeout(() => { if (ui.cuotasCursoAbierto && document.activeElement?.id !== "q-curso-cuotas") { ui.cuotasCursoAbierto = false; render(); } }, 150);
    qcc.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); const b = $("[data-curso-sug]"); if (b) b.dispatchEvent(new Event("pointerdown")); }
      if (e.key === "Escape") { ui.cuotasCursoAbierto = false; qcc.blur(); render(); }
    };
  }
  $("#app").querySelectorAll("[data-curso-sug]").forEach((el) =>
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault?.();
      const c = cursoById(el.dataset.cursoSug);
      ui.cuotasCursoId = c.id; ui.cuotasCursoQ = cursoLabel(c); ui.cuotasCursoAbierto = false;
      render();
    })
  );
  const fa = $("#f-alumnos");
  if (fa) fa.onchange = (e) => { ui.alumnosEstado = e.target.value; render(); };
  const fc = $("#f-cuotas");
  if (fc) fc.onchange = (e) => { ui.cuotasFiltro = e.target.value; render(); };
  const fp = $("#f-pagos");
  if (fp) fp.onchange = (e) => { ui.pagosMes = e.target.value; render(); };
  const ck = $("#cfg-form-clave");
  if (ck) ck.oninput = () => ($("#cfg-script").value = appsScript(ck.value.trim()));
  const rs = $("#restore");
  if (rs) rs.onchange = restoreBackup;
  Nube.enlazar();
}
function rerenderKeepFocus(sel) {
  const pos = $(sel).selectionStart;
  render();
  const el = $(sel);
  el.focus();
  el.setSelectionRange(pos, pos);
}

const actions = {
  "volver-filtro": ({ vista }) => { LIMPIAR_FILTRO[vista](); render(); window.scrollTo(0, 0); },
  "nuevo-alumno": () => formAlumno(),
  "editar-alumno": ({ id }) => formAlumno(alumnoById(id)),
  "ficha-alumno": ({ id }) => fichaAlumno(id),
  "eliminar-alumno": ({ id }) => eliminarAlumno(id),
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
  "fecha-pago": ({ id }) => cambiarFechaPago(id),
  recibo: ({ id }) => imprimirRecibo(id),
  "mail-recibo": ({ id }) => pedirMailRecibo(id),
  "exportar-csv": exportCSV,
  "guardar-config": () => {
    const d = Math.min(Math.max(Number($("#cfg-dia").value) || 10, 1), 28);
    db.config.diaVencimiento = d;
    db.config.recargosDesde = $("#cfg-rdesde").value || thisPeriod();
    db.config.mailAcademia = ($("#cfg-mail").value || "").trim();
    db.config.recargos = { r1: Math.max(Number($("#cfg-r1").value) || 0, 0), r2: Math.max(Number($("#cfg-r2").value) || 0, 0), r3: Math.max(Number($("#cfg-r3").value) || 0, 0) };
    save(); render(); toast("Ajustes guardados");
  },
  "avisar-aumento": ({ ins, mes }) => {
    const i = inscById(ins);
    const ap = (i.aumentos || []).find((x) => x.desde === mes && x.estado === "aplicado");
    const x = ap ? { ins: i, mes, anterior: ap.anterior, nueva: ap.monto, pct: ap.pct }
      : (() => { const p = aumentosPendientes(mes).find((y) => y.ins.id === ins && y.mes === mes); return p && { ...p, pct: p.ipc?.pct }; })();
    if (!x) return;
    const a = alumnoById(i.alumnoId);
    window.open(`https://wa.me/${numeroWhatsApp(a?.telefono || a?.telTutor)}?text=${encodeURIComponent(mensajeAumento(x))}`, "_blank");
    if (ap) ap.avisado = today(); else { i.avisos ||= {}; i.avisos[mes] = today(); }
    save(); render();
  },
  "actualizar-ipc": async () => { toast("Consultando IPC oficial…"); const ok = await actualizarIPC(true); render(); toast(ok ? "IPC actualizado" : "No se pudo leer el IPC oficial"); },
  "guardar-ipc": () => {
    const st = ipcStore();
    document.querySelectorAll("[data-ipc-mes]").forEach((inp) => {
      const v = inp.value.trim().replace(",", ".");
      if (v === "") delete st.manual[inp.dataset.ipcMes]; else st.manual[inp.dataset.ipcMes] = Number(v);
    });
    db.config.redondeo = Number($("#cfg-redondeo").value) || 1000;
    db.config.msgAumento = $("#cfg-msg").value.trim() || MSG_AUMENTO;
    save(); render(); toast("Ajustes de IPC guardados");
  },
  "copiar-script": async () => {
    const t = $("#cfg-script");
    try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand("copy"); }
    toast("Código copiado");
  },
  "guardar-form": async () => {
    const url = $("#cfg-form-url").value.trim();
    const clave = $("#cfg-form-clave").value.trim();
    if (clave.length < 8) return toast("La clave tiene que tener al menos 8 caracteres");
    db.config.formClave = clave;
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) return toast("Pegá la URL que te dio Apps Script (empieza con https://script.google.com)");
    db.config.formUrl = url; save();
    toast("Probando conexión…");
    try {
      const r = await fetch(`${url}?clave=${encodeURIComponent(db.config.formClave)}&test=1`);
      const d = await r.json();
      if (d.error) throw new Error(d.error === "clave" ? "La clave no coincide: volvé a copiar el código y a implementarlo." : d.error);
      db.config.formVersion = d.v || 1; save();
      render();
      if (!d.v) toast("Conecta, pero el código del script es viejo. Copiá el código nuevo y actualizá la implementación (pasos en Ajustes).");
      else if (!d.hojas?.length) toast("Conecta, pero no encontré ninguna columna con “Nombre” en la planilla.");
      else toast(`Conectado: ${d.filas} respuestas (${d.hojas.map((h) => `${h.nombre}: ${h.filas}`).join(", ")})`);
    } catch (e) {
      render(); toast(e.message && e.message.includes("clave") ? e.message : "No pude conectar. Revisá la URL y que el acceso sea “Cualquier usuario”.");
    }
  },
  "copiar-host-clave": () => { navigator.clipboard?.writeText($("#cfg-host-clave").value); toast("Clave copiada"); },
  "guardar-host": async () => {
    const url = $("#cfg-host-url").value.trim();
    const clave = $("#cfg-host-clave").value.trim();
    if (clave.length < 16) return toast("La clave tiene que tener al menos 16 caracteres");
    if (!/^https:\/\/[^/]+\/.+\.php$/.test(url)) return toast("Pegá la dirección completa del archivo (empieza con https:// y termina en .php)");
    db.config.hostClave = clave; db.config.hostUrl = url; save();
    toast("Probando conexión…");
    db.config.hostEstado = await probarHost(url, clave);
    save(); render();
    toast(db.config.hostEstado.ok ? `Conectado: los recibos van a salir desde ${db.config.hostEstado.desde}` : "No se pudo conectar. Mirá el detalle en Recibos por mail.");
  },
  "desconectar-host": () => {
    if (!confirm("¿Desconectar el envío de recibos por mail?")) return;
    db.config.hostUrl = ""; db.config.hostEstado = null; save(); render(); toast("Envío de recibos desconectado");
  },
  "desconectar-form": () => {
    if (!confirm("¿Desconectar la planilla del formulario?")) return;
    db.config.formUrl = ""; save(); render(); toast("Formulario desconectado");
  },
  backup: () => download(`zulana-backup-${today()}.json`, JSON.stringify(db, null, 2), "application/json"),
  demo: () => {
    if (db.alumnos.length && !confirm("Esto reemplaza los datos actuales por datos de ejemplo. ¿Continuar?")) return;
    const keep = { formUrl: db.config.formUrl, formClave: db.config.formClave, formVersion: db.config.formVersion, hostUrl: db.config.hostUrl, hostClave: db.config.hostClave, hostEstado: db.config.hostEstado, ipc: db.config.ipc, redondeo: db.config.redondeo, msgAumento: db.config.msgAumento, recargos: db.config.recargos, recargosDesde: db.config.recargosDesde, mailAcademia: db.config.mailAcademia };
    db = demoData(); Object.assign(db.config, keep); save(); go("panel"); toast("Datos de ejemplo cargados");
  },
  reset: () => {
    if (!Nube.esTitular()) return toast("Solo la titular puede borrar todo");
    if (Nube.activa) { if ((prompt("Esto borra TODOS los datos en todos los dispositivos. Para confirmar, escribí BORRAR.") || "").trim().toUpperCase() !== "BORRAR") return; }
    else if (!confirm("¿Borrar TODOS los datos? Esta acción no se puede deshacer.")) return;
    const keep = { formUrl: db.config.formUrl, formClave: db.config.formClave, formVersion: db.config.formVersion, hostUrl: db.config.hostUrl, hostClave: db.config.hostClave, hostEstado: db.config.hostEstado, ipc: db.config.ipc, redondeo: db.config.redondeo, msgAumento: db.config.msgAumento, recargos: db.config.recargos, recargosDesde: db.config.recargosDesde, mailAcademia: db.config.mailAcademia };
    db = defaultData(); Object.assign(db.config, keep); save(); go("panel"); toast("Datos borrados");
  },
};

/* ---------------- Formularios ---------------- */
const COMO_CONOCIO = ["Recomendación", "Redes sociales", "Soy de la zona"];

function formAlumno(a = null, despues = null) {
  const nuevo = !a;
  const opt = (v, sel) => `<option ${norm(v) === norm(sel) ? "selected" : ""}>${esc(v)}</option>`;
  const cursosOpts = cursosOptions("— Inscribir más tarde —");
  openModal({
    title: nuevo ? "Nuevo alumno" : "Editar alumno",
    body: `<div class="form-grid">
      ${field("Nombre *", `<input name="nombre" id="al-nombre" required value="${esc(a?.nombre)}" autocomplete="off">`)}
      ${field("Apellido *", `<input name="apellido" id="al-apellido" required value="${esc(a?.apellido)}" autocomplete="off">`)}
      ${nuevo ? `<div class="field full">
        <button type="button" class="btn ghost online-btn" id="al-online">Completar con formulario online</button>
        <div id="al-online-res" class="online-res"></div>
      </div>` : ""}
      ${campoActivo(a, "Inactivo: ya terminó o dejó. No aparece en la lista de Alumnos salvo que elijas ver Inactivos o Todos.")}
      ${field("DNI", `<input name="dni" inputmode="numeric" value="${esc(a?.dni)}">`)}
      ${field("Fecha de nacimiento", `<input name="fechaNacimiento" type="date" value="${esc(a?.fechaNacimiento)}">`)}
      ${field("Nacionalidad", `<input name="nacionalidad" value="${esc(a?.nacionalidad)}">`)}
      ${field("Mail", `<input name="email" type="email" value="${esc(a?.email)}">`)}
      ${field("Domicilio", `<input name="domicilio" value="${esc(a?.domicilio)}">`)}
      ${field("Localidad", `<input name="localidad" value="${esc(a?.localidad)}">`)}
      ${field("Celular personal", `<input name="telefono" type="tel" value="${esc(a?.telefono)}">`)}
      ${field("Celular de madre, padre o tutor (menores)", `<input name="telTutor" type="tel" value="${esc(a?.telTutor)}">`)}
      ${field("Celular para urgencias", `<input name="telUrgencias" type="tel" value="${esc(a?.telUrgencias)}">`)}
      ${field("¿Cómo nos conoció?", `<select name="comoConocio"><option value=""></option>${COMO_CONOCIO.map((v) => opt(v, a?.comoConocio)).join("")}${a?.comoConocio && !COMO_CONOCIO.some((v) => norm(v) === norm(a.comoConocio)) ? `<option selected>${esc(a.comoConocio)}</option>` : ""}</select>`)}
      ${field("Enfermedad que necesitemos saber", `<input name="enfermedad" value="${esc(a?.enfermedad)}">`, true)}
      ${field("Medicación de importancia", `<input name="medicacion" value="${esc(a?.medicacion)}">`, true)}
      ${field("Notas", `<textarea name="notas" rows="2">${esc(a?.notas)}</textarea>`, true)}
    </div>
    ${nuevo ? `<h3 class="form-sub">Inscripción</h3>
    ${db.cursos.length ? `<div class="form-grid">
      ${field("Curso", `<select name="cursoId" id="al-curso">${cursosOpts}</select>`, true)}
      ${campoHorario("al-hor")}
      <p class="muted full online-hint" id="al-curso-hint" hidden></p>
      ${field("Fecha de inscripción", `<input name="fechaInscripcion" type="date" value="${today()}">`)}
      ${campoComienzo("al")}
      ${camposPrecio("al")}
    </div>` : `<p class="muted">Todavía no hay cursos. Creá uno en <strong>Cursos</strong> y después inscribí al alumno desde su ficha.</p>`}` : ""}`,
    onOpen: (form) => {
      const curso = $("#al-curso");
      if (curso) {
        bindComienzo("al");
        const precios = bindPrecios("al", curso);
        const sync = () => { syncHorario(curso, "al-hor"); precios(); };
        curso.onchange = sync;
        sync();
      }
      const btn = $("#al-online");
      if (btn) btn.onclick = () => buscarFormularioOnline(form);
    },
    onSubmit: (d) => {
      const { cursoId, horario, fechaInicio, fechaInscripcion, cuotaMensual, matricula, medioMatricula, ...datos } = d;
      datos.activo = datos.activo !== "no";
      if (a) { Object.assign(a, datos); save(); render(); toast("Alumno actualizado"); if (despues) setTimeout(despues, 50); return; }
      const dniLimpio = String(datos.dni || "").replace(/\D/g, "");
      if (dniLimpio && db.alumnos.some((x) => String(x.dni || "").replace(/\D/g, "") === dniLimpio)) {
        if (!confirm("Ya hay un alumno con ese DNI. ¿Crear igual?")) return false;
      }
      const alumno = { id: uid(), fechaAlta: today(), ...datos };
      db.alumnos.push(alumno);
      let pagoMat = null;
      if (cursoId) {
        const ins = { id: uid(), creada: today(), estado: "activa", alumnoId: alumno.id, cursoId, fechaInscripcion: fechaInscripcion || today(), fechaInicio: fechaInicio || "", cuotaMensual: Number(cuotaMensual) || 0, matricula: Number(matricula) || 0, horario: horario || "" };
        db.inscripciones.push(ins);
        pagoMat = registrarPagoMatricula(ins, { medioMatricula });
      }
      save(); render(); toast(cursoId ? "Alumno creado e inscripto" : "Alumno creado");
      // Opcional: imprimir o mandar por mail el recibo de la inscripción
      if (pagoMat) setTimeout(() => opcionesRecibo(pagoMat), 250);
    },
  });
}

/* ---------------- Formulario online (Google Sheets) ---------------- */
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Qué columna de la planilla va a qué campo de la app (se revisa en este orden).
// Columna de la planilla → campo de la app. Gana la primera columna que coincide, aunque esté vacía,
// así un dato vacío llega vacío y no se completa con otra columna (como la de aceptar la normativa).
const COLUMNAS_FORM = [
  ["marca temporal", "_fecha"],
  ["menor", "telTutor"], ["tutor", "telTutor"],
  ["urgencia", "telUrgencias"],
  ["celular personal", "telefono"], ["telefono", "telefono"],
  ["nombre y apellido", "_nombreCompleto"],
  ["dni", "dni"],
  ["nacimiento", "fechaNacimiento"],
  ["nacionalidad", "nacionalidad"],
  ["mail", "email"], ["correo", "email"],
  ["domicilio", "domicilio"],
  ["localidad", "localidad"],
  ["medicacion", "medicacion"],
  ["enfermedad", "enfermedad"],
  ["conociste", "comoConocio"], ["conocio", "comoConocio"],
  ["horario", "_horario"],
  ["curso", "_curso"],
];
// Columnas que no son datos del alumno (normativa, puntaje)
const COLUMNAS_IGNORAR = ["normativa", "acepta", "puntuacion", "puntaje"];
const esTelefono = (v) => (String(v).match(/\d/g) || []).length >= 6;
// Solo el mail puede tomarse de una segunda columna (la que agrega Google) si la primera está vacía
const VALIDAR_FORM = { email: (v) => /@/.test(v) };
function mapearFila(fila) {
  const out = {};
  for (const [col, val] of Object.entries(fila)) {
    const h = norm(col);
    if (!h || COLUMNAS_IGNORAR.some((k) => h.includes(k))) continue;
    const regla = COLUMNAS_FORM.find(([k]) => h.includes(k));
    if (!regla) continue;
    const campo = regla[1], v = String(val ?? "").trim();
    if (campo in out && !(VALIDAR_FORM[campo] && !VALIDAR_FORM[campo](out[campo]))) continue;
    out[campo] = v;
  }
  for (const k of ["telefono", "telTutor", "telUrgencias"]) if (out[k] && !esTelefono(out[k])) out[k] = "";
  if (out.email && !VALIDAR_FORM.email(out.email)) out.email = "";
  return out;
}
function fechaISO(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}
// "4/12/2026 8:01:40" → "2026-12-04 08:01:40", para ordenar por fecha y hora
const ordenFecha = (s) => `${fechaISO(s)} ${(String(s || "").match(/\d{1,2}:\d{2}(:\d{2})?/) || [""])[0].padStart(8, "0")}`;
const titulo = (s) => String(s || "").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
async function buscarFormularioOnline(form) {
  const res = $("#al-online-res");
  const cfg = db.config;
  if (!cfg.formUrl || !cfg.formClave) {
    res.innerHTML = Nube.esTitular() ? '<p class="muted">Primero conectá la planilla del formulario en <strong>Ajustes → Formulario online</strong>.</p>' : '<p class="muted">Todavía no está conectada la planilla del formulario. La conecta la titular desde Ajustes.</p>';
    return;
  }
  const nom = form.nombre.value.trim(), ape = form.apellido.value.trim(), dni = form.dni.value.replace(/\D/g, "");
  const q = `${nom} ${ape}`.trim() || dni;
  if (!q) { res.innerHTML = `<p class="muted">Escribí el nombre y apellido (o el DNI) y tocá de nuevo.</p>`; return; }
  res.innerHTML = `<p class="muted">Buscando en el formulario…</p>`;
  // En la planilla el nombre y el apellido están juntos en una columna, en cualquier orden y a veces
  // con un segundo nombre o apellido. Se busca primero con todo lo escrito y, si no aparece, con menos palabras.
  const pal = (t) => norm(t).split(" ").filter((w) => w.length > 1);
  const pn = pal(nom), pa = pal(ape);
  const intentos = [q];
  if (dni.length >= 6 && dni !== q) intentos.push(dni);
  if (pn.length && pa.length) intentos.push(`${pn[0]} ${pa[0]}`, pa.join(" "), pa[0]);
  else if (pn.length > 1) intentos.push(`${pn[0]} ${pn[pn.length - 1]}`, pn[pn.length - 1]);
  try {
    let filas = [], parecido = false, version = 0;
    for (const [k, intento] of [...new Set(intentos.filter(Boolean))].entries()) {
      const r = await fetch(`${cfg.formUrl}?clave=${encodeURIComponent(cfg.formClave)}&q=${encodeURIComponent(intento)}`);
      const data = await r.json();
      if (data.error === "sin-columna") { res.innerHTML = `<p class="muted">La planilla no tiene ninguna columna con “Nombre” en el título, así que no puedo buscar. Revisá la planilla de respuestas.</p>`; return; }
      if (data.error) throw new Error(data.error === "clave" ? "La clave no coincide con la del script." : data.error);
      version = data.v || 1;
      // La planilla tiene varias pestañas (respuestas nuevas y viejas): primero la inscripción más reciente
      filas = (data.rows || []).map(mapearFila).sort((a, b) => ordenFecha(b._fecha).localeCompare(ordenFecha(a._fecha)));
      if (filas.length) { parecido = k > 0 && intento !== dni; break; }
    }
    if (parecido) {
      // Primero los que más se parecen a lo escrito
      const todas = [...pn, ...pa];
      const puntos = (f) => todas.filter((w) => norm(f._nombreCompleto).split(" ").includes(w)).length;
      filas.sort((a, b) => puntos(b) - puntos(a));
    }
    if (!filas.length) {
      res.innerHTML = version < 2
        ? `<p class="muted">No encontré a nadie con “${esc(q)}”. El código de Google que está funcionando es una versión vieja: copiá el código nuevo de <strong>Ajustes → Formulario online</strong> y actualizá la implementación (ahí están los pasos). Después probá de nuevo.</p>`
        : `<p class="muted">No encontré a nadie con “${esc(q)}” en el formulario. Revisá cómo está escrito o completá los datos a mano.</p>`;
      return;
    }
    if (filas.length === 1 && !parecido) { completarDesdeFormulario(form, filas[0]); return; }
    res.innerHTML = `<p class="muted">${parecido ? `No encontré “${esc(q)}” exacto, pero encontré ${filas.length === 1 ? "esta inscripción parecida" : `${filas.length} parecidas`}. Elegí la correcta:` : `Encontré ${filas.length} inscripciones. Elegí cuál:`}</p>` +
      filas.map((f, k) => `<button type="button" class="btn ghost online-opt" data-k="${k}"><strong>${esc(titulo(f._nombreCompleto))}</strong><span>${esc(f.dni ? "DNI " + f.dni : "")}${f._curso ? " · " + esc(titulo(f._curso)) : ""}${f._fecha ? " · " + esc(f._fecha.split(" ")[0]) : ""}</span></button>`).join("");
    res.querySelectorAll(".online-opt").forEach((b) => (b.onclick = () => completarDesdeFormulario(form, filas[b.dataset.k])));
  } catch (e) {
    res.innerHTML = `<p class="muted">No pude conectarme con el formulario. ${esc(e.message || "")} Revisá la conexión en Ajustes.</p>`;
  }
}

function completarDesdeFormulario(form, f) {
  const set = (name, v) => { if (form[name] && v) form[name].value = v; };
  const yaEscrito = form.nombre.value.trim() && form.apellido.value.trim();
  if (f._nombreCompleto && !yaEscrito) {
    const partes = titulo(f._nombreCompleto).split(/\s+/).filter(Boolean);
    if (partes.length > 1) { set("apellido", partes.pop()); set("nombre", partes.join(" ")); }
    else set("nombre", partes[0]);
  }
  set("dni", String(f.dni || "").replace(/\D/g, ""));
  set("fechaNacimiento", fechaISO(f.fechaNacimiento));
  set("nacionalidad", titulo(f.nacionalidad));
  set("email", String(f.email || "").toLowerCase());
  set("domicilio", f.domicilio);
  set("localidad", titulo(f.localidad));
  set("telefono", f.telefono);
  set("telTutor", f.telTutor);
  set("telUrgencias", f.telUrgencias);
  set("enfermedad", f.enfermedad);
  set("medicacion", f.medicacion);
  if (f.comoConocio) {
    const sel = form.comoConocio;
    const op = [...sel.options].find((o) => norm(o.value) === norm(f.comoConocio));
    if (op) sel.value = op.value;
    else { sel.add(new Option(titulo(f.comoConocio), titulo(f.comoConocio), true, true)); }
  }
  const hint = $("#al-curso-hint");
  if (hint && (f._curso || f._horario)) {
    hint.hidden = false;
    hint.innerHTML = `En el formulario online eligió: <strong>${esc(titulo(f._curso) || "—")}</strong>${f._horario ? `, horario <strong>${esc(f._horario)}</strong>` : ""}. Es solo de referencia: elegí arriba el curso y horario correctos.`;
  }
  $("#al-online-res").innerHTML = `<p class="online-ok">Listo, completé los datos del formulario. Revisalos antes de guardar.</p>`;
}

function formCurso(c = null) {
  openModal({
    title: c ? "Editar curso" : "Nuevo curso",
    body: `<div class="form-grid">
      ${field("Nombre del curso *", `<input name="nombre" required value="${esc(c?.nombre)}" placeholder="Ej: Colorimetría profesional">`, true)}
      ${field("Cuota mensual *", `<input name="cuotaMensual" type="number" min="0" step="1" required value="${esc(c?.cuotaMensual)}">`)}
      ${field("Matrícula", `<input name="matricula" type="number" min="0" step="1" value="${esc(c?.matricula ?? 0)}">`)}
      ${field("Duración (meses) *", `<input name="duracionMeses" type="number" min="1" required value="${esc(c?.duracionMeses ?? 6)}">`)}
      ${field("Tipo de horario", `<select name="tipoHorario" id="cu-tipo"><option value="fijo" ${!esLibre(c) ? "selected" : ""}>Horario fijo</option><option value="libre" ${esLibre(c) ? "selected" : ""}>A elección de cada alumno</option></select>`)}
      <div class="field" id="cu-hor"><label>Días y horario</label><input name="horario" value="${esc(c?.horario)}" placeholder="Ej: Martes 17 h"></div>
      <p class="muted full" id="cu-libre-hint" hidden>Cada alumno tiene su propio horario: se completa al inscribirlo y se puede cambiar desde su ficha.</p>
      ${field("Descripción", `<textarea name="descripcion" rows="2">${esc(c?.descripcion)}</textarea>`, true)}
      ${campoActivo(c, "Pasalo a Inactivo cuando el curso terminó y están cobradas todas las cuotas. Los cursos inactivos no aparecen para inscribir ni en el filtro de Cuotas.")}
    </div>`,
    onOpen: () => {
      const t = $("#cu-tipo");
      const sync = () => { const libre = t.value === "libre"; $("#cu-hor").hidden = libre; $("#cu-libre-hint").hidden = !libre; };
      t.onchange = sync; sync();
    },
    onSubmit: (d) => {
      if (d.tipoHorario === "libre") d.horario = "";
      d.activo = d.activo !== "no";
      if (c && !d.activo && esActivo(c)) {
        const deudores = db.inscripciones.filter((i) => i.cursoId === c.id && cuotasDeInscripcion(i).some((q) => q.saldo > 0));
        if (deudores.length) {
          alert(`Todavía no se puede pasar a Inactivo: ${deudores.length === 1 ? "1 alumno debe" : `${deudores.length} alumnos deben`} cuotas de este curso (${deudores.map((i) => nombreAlumno(alumnoById(i.alumnoId))).join(", ")}). Cuando estén todas cobradas, volvé a intentarlo.`);
          return false;
        }
      }
      if (c) Object.assign(c, d);
      else db.cursos.push({ id: uid(), ...d });
      save(); render(); toast(c ? "Curso actualizado" : "Curso creado");
    },
  });
}

// Después de inscribir: si pagó matrícula se ofrece el recibo; si venía de la ficha, se vuelve a ella
function despuesDeInscribir(pagoMat, alumnoId, volverAFicha) {
  const volver = volverAFicha ? () => fichaAlumno(alumnoId) : null;
  if (pagoMat) setTimeout(() => opcionesRecibo(pagoMat, volver), 250);
  else if (volver) setTimeout(volver, 50);
}
function crearInscripcion(d) {
  const { medioMatricula, ...datos } = d;
  const ins = { id: uid(), creada: today(), estado: "activa", horario: "", fechaInicio: "", ...datos, cuotaMensual: Number(datos.cuotaMensual) || 0, matricula: Number(datos.matricula) || 0 };
  db.inscripciones.push(ins);
  return registrarPagoMatricula(ins, d);
}
function formInscripcion(alumnoId = "", volverAFicha = false) {
  if (!db.cursos.length) return toast("Primero creá al menos un curso");
  if (!db.alumnos.length) return toast("Primero cargá al menos un alumno");
  const alumnosOpts = db.alumnos.filter((a) => esActivo(a) || a.id === alumnoId).sort((a, b) => nombreAlumno(a).localeCompare(nombreAlumno(b)))
    .map((a) => `<option value="${a.id}" ${a.id === alumnoId ? "selected" : ""}>${esc(nombreAlumno(a))}</option>`).join("");
  const cursosOpts = cursosOptions();
  openModal({
    title: "Inscribir en un curso",
    body: `<div class="form-grid">
      ${field("Alumno *", `<select name="alumnoId" required>${alumnosOpts}</select>`, true)}
      ${field("Curso *", `<select name="cursoId" id="ins-curso" required>${cursosOpts}</select>`, true)}
      ${campoHorario("ins-hor")}
      ${field("Fecha de inscripción *", `<input name="fechaInscripcion" type="date" required value="${today()}">`)}
      ${campoComienzo("ins")}
      ${camposPrecio("ins")}
    </div>`,
    okText: "Inscribir",
    onOpen: () => {
      bindComienzo("ins");
      const precios = bindPrecios("ins", $("#ins-curso"));
      const sync = () => { syncHorario($("#ins-curso"), "ins-hor"); precios(); };
      $("#ins-curso").onchange = sync;
      sync();
    },
    onSubmit: (d) => {
      if (db.inscripciones.some((i) => i.alumnoId === d.alumnoId && i.cursoId === d.cursoId && i.estado === "activa")) {
        if (esLibre(cursoById(d.cursoId)) && confirm("Ese alumno ya está inscripto en ese curso. ¿Inscribirlo otra vez, en otro horario?")) {
          const pm = crearInscripcion(d);
          save(); render(); toast("Inscripción registrada");
          despuesDeInscribir(pm, d.alumnoId, volverAFicha);
          return;
        }
        toast("Ese alumno ya está inscripto en ese curso"); return false;
      }
      const pm = crearInscripcion(d);
      save(); render(); toast("Inscripción registrada");
      despuesDeInscribir(pm, d.alumnoId, volverAFicha);
    },
  });
}

// Al cambiar el mes de comienzo, los aumentos se vuelven a calcular desde el nuevo mes
function reiniciarAumentos(i) {
  const ap = [...(i.aumentos || [])].filter((x) => x.estado === "aplicado").sort((x, y) => cmpPeriod(x.desde, y.desde));
  if (ap.length) i.cuotaMensual = Number(ap[0].anterior);
  i.aumentos = [];
  i.avisos = {};
}
function formFechaComienzo(insId) {
  const i = inscById(insId);
  openModal({
    title: "Fecha de comienzo del curso",
    body: `<p><strong>${esc(insLabel(i))}</strong> · ${esc(nombreAlumno(alumnoById(i.alumnoId)))}</p>
      ${field("Fecha de comienzo *", `<input name="fechaInicio" type="date" required value="${esc(i.fechaInicio || today())}">`)}
      <p class="muted">Las cuotas corren desde este mes. El primer aumento por IPC es 3 meses después: si comienza en marzo, aumenta en junio.</p>`,
    onSubmit: (d) => {
      if (i.fechaInicio && d.fechaInicio.slice(0, 7) !== i.fechaInicio.slice(0, 7)) reiniciarAumentos(i);
      i.fechaInicio = d.fechaInicio;
      save(); render(); toast("Fecha de comienzo actualizada");
      setTimeout(() => fichaAlumno(i.alumnoId), 50);
    },
  });
}
function formEditarInscripcion(insId) {
  const i = inscById(insId);
  const c = cursoById(i.cursoId);
  const alumnoId = i.alumnoId;
  openModal({
    title: "Editar inscripción",
    body: `<p><strong>${esc(c?.nombre)}</strong> · ${esc(nombreAlumno(alumnoById(alumnoId)))}</p>
    <div class="form-grid">
      ${esLibre(c) ? field("Horario elegido por el alumno", `<input name="horario" value="${esc(i.horario)}" placeholder="Ej: Lunes y miércoles de 9 a 15 h">`, true) : field("Horario", `<input value="${esc(c?.horario || "—")}" disabled>`, true)}
      ${field("Fecha de inscripción", `<input name="fechaInscripcion" type="date" value="${esc(i.fechaInscripcion || "")}">`)}
      ${campoComienzo("ed", i.fechaInicio)}
      ${field("Cuota mensual acordada *", `<input name="cuotaMensual" type="number" min="0" required value="${esc(i.cuotaMensual)}">`)}
      ${field("Valor de la inscripción (matrícula)", `<input name="matricula" type="number" min="0" value="${esc(i.matricula ?? 0)}">`)}
    </div>
    ${esLibre(c) ? "" : '<p class="muted">Este curso tiene horario fijo. Para pasarlo a otro horario, dale de baja acá e inscribilo en el curso del otro horario.</p>'}`,
    onOpen: () => bindComienzo("ed"),
    onSubmit: (d) => {
      const nueva = Number(d.cuotaMensual) || 0;
      const ult = [...(i.aumentos || [])].filter((x) => x.estado === "aplicado").sort((x, y) => cmpPeriod(y.desde, x.desde))[0];
      if (ult && nueva !== Number(i.cuotaMensual)) ult.monto = nueva; // corrige el valor vigente
      d.fechaInicio = d.fechaInicio || "";
      if ((d.fechaInicio || "").slice(0, 7) !== (i.fechaInicio || "").slice(0, 7)) reiniciarAumentos(i);
      Object.assign(i, d, { cuotaMensual: nueva, matricula: Number(d.matricula) || 0 });
      save(); render(); toast("Inscripción actualizada");
      setTimeout(() => fichaAlumno(alumnoId), 50);
    },
  });
}

function formPago(pre = {}) {
  const activas = db.inscripciones.filter((i) => i.estado === "activa" || i.id === pre.inscripcionId);
  if (!activas.length) return toast("No hay inscripciones activas");
  const insOpts = activas
    .map((i) => ({ i, label: `${nombreAlumno(alumnoById(i.alumnoId))} — ${insLabel(i)}` }))
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(({ i, label }) => `<option value="${i.id}" ${i.id === pre.inscripcionId ? "selected" : ""}>${esc(label)}</option>`).join("");
  openModal({
    title: "Registrar pago",
    body: `<div class="form-grid">
      ${field("Alumno y curso *", `<select name="inscripcionId" id="pg-ins" required>${insOpts}</select>`, true)}
      ${field("Concepto *", `<select name="periodo" id="pg-periodo" required></select>`)}
      ${field("Monto *", `<input name="monto" id="pg-monto" type="number" min="1" required readonly class="solo-lectura" title="Se cobra la cuota completa con sus recargos">`)}
      ${field("Fecha de pago *", `<input name="fecha" id="pg-fecha" type="date" required value="${today()}">`)}
      <div class="full detalle-recargo" id="pg-recargo" hidden></div>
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
        const fin = ins.fechaInicio ? addMonths(ins.fechaInicio.slice(0, 7), (Number(curso?.duracionMeses) || 1) - 1) : "0000-00";
        let p = addMonths(thisPeriod(), 1);
        for (let k = 0; k < 3 && cmpPeriod(p, fin) <= 0; k++, p = addMonths(p, 1)) {
          if (ins.fechaInicio && cmpPeriod(p, ins.fechaInicio.slice(0, 7)) >= 0 && !cuotas.some((c) => c.periodo === p))
            cuotas.push({ periodo: p, ...saldoAl(ins, p, today()) });
        }
        const fecha = $("#pg-fecha").value || today();
        cuotas.forEach((c) => { if (c.periodo !== "matricula") c.saldo = saldoAl(ins, c.periodo, fecha).saldo; });
        const sel = $("#pg-periodo");
        const previo = sel.value;
        const pend = cuotas.filter((c) => c.saldo > 0);
        sel.innerHTML = (pend.length ? pend : cuotas)
          .map((c) => `<option value="${c.periodo}" data-saldo="${c.saldo}">${periodLabel(c.periodo)}${c.saldo > 0 ? ` — debe ${money(c.saldo)}` : " — pagada"}</option>`).join("");
        if (first && pre.periodo) sel.value = pre.periodo;
        else if (previo && [...sel.options].some((o) => o.value === previo)) sel.value = previo;
        $("#pg-monto").value = sel.selectedOptions[0]?.dataset.saldo || ins.cuotaMensual;
        avisoRecargo();
      };
      const avisoRecargo = () => {
        const ins = inscById($("#pg-ins").value);
        const per = $("#pg-periodo").value;
        const fecha = $("#pg-fecha").value || today();
        const h = $("#pg-recargo");
        const r = per && per !== "matricula" ? saldoAl(ins, per, fecha) : null;
        h.hidden = !(r && r.recargo && r.saldo);
        if (!h.hidden) h.innerHTML = detalleRecargo(ins, per, fecha);
      };
      $("#pg-ins").onchange = () => fillPeriodos(false);
      $("#pg-fecha").onchange = () => fillPeriodos(false);
      $("#pg-periodo").onchange = () => { $("#pg-monto").value = $("#pg-periodo").selectedOptions[0].dataset.saldo; avisoRecargo(); };
      fillPeriodos(true);
    },
    onSubmit: (d) => {
      // Sin pagos a cuenta: siempre se cobra el total que debe (cuota + recargos)
      const pago = { id: uid(), ...d, monto: Number(d.monto) };
      if (d.periodo !== "matricula") {
        const r = saldoAl(inscById(d.inscripcionId), d.periodo, d.fecha);
        if (!r.saldo) { toast("Esa cuota ya está pagada"); return false; }
        pago.monto = r.saldo;
        if (r.recargo) pago.recargo = r.recargo;
      }
      db.pagos.push(pago);
      save(); render();
      toast("Pago registrado");
      setTimeout(() => opcionesRecibo(pago.id), 250);
    },
  });
}

// Corregir la fecha de un pago ya registrado (p. ej. cuotas viejas cargadas después).
// Con la fecha nueva se recalcula el recargo, y el pago y el recibo pasan a tener el monto nuevo.
function cambiarFechaPago(pagoId) {
  const p = db.pagos.find((x) => x.id === pagoId);
  const ins = inscById(p.inscripcionId);
  const esMat = p.periodo === "matricula";
  // Lo que correspondía cobrar en `fecha`, sin contar este pago
  const calcular = (fecha) => {
    const otros = db.pagos;
    db.pagos = otros.filter((x) => x.id !== pagoId);
    try { return esMat ? null : { ...saldoAl(ins, p.periodo, fecha), html: detalleRecargo(ins, p.periodo, fecha) }; }
    finally { db.pagos = otros; }
  };
  openModal({
    title: "Cambiar fecha del pago",
    body: `<p>${esc(nombreAlumno(alumnoById(ins.alumnoId)))} · ${periodLabel(p.periodo)} · registrado el ${fmtDate(p.fecha)} por <strong>${money(p.monto)}</strong></p>
      <div class="form-grid">
        ${field("Fecha real del pago *", `<input name="fecha" id="cf-fecha" type="date" required value="${p.fecha}" max="${today()}">`)}
        <div class="full" id="cf-res"></div>
      </div>`,
    okText: "Guardar fecha",
    onOpen: () => {
      const mostrar = () => {
        const f = $("#cf-fecha").value;
        const box = $("#cf-res");
        if (!f || esMat) { box.innerHTML = ""; return; }
        const r = calcular(f);
        const cambia = r.saldo !== Number(p.monto);
        box.innerHTML = `${r.recargo ? `<div class="detalle-recargo">${r.html}</div>` : `<p>Con esa fecha no lleva recargo: se cobra la cuota de ${money(r.monto)}.</p>`}
          <p class="${cambia ? "aviso-cambio" : "muted"}">${cambia ? `El pago pasa de <strong>${money(p.monto)}</strong> a <strong>${money(r.saldo)}</strong>, y el recibo va a mostrar el monto nuevo.` : "El monto no cambia."}</p>
          ${cambia && p.enviado ? `<p class="muted">El recibo que se mandó por mail tenía el monto anterior. Después podés reenviarlo.</p>` : ""}`;
      };
      $("#cf-fecha").oninput = mostrar;
      mostrar();
    },
    onSubmit: (d) => {
      if (d.fecha > today()) { toast("La fecha no puede ser posterior a hoy"); return false; }
      const r = esMat ? null : calcular(d.fecha);
      if (r && !r.saldo) { toast("Con esa fecha la cuota ya figura pagada"); return false; }
      p.fecha = d.fecha;
      if (r) {
        p.monto = r.saldo;
        if (r.recargo) p.recargo = r.recargo; else delete p.recargo;
      }
      save(); render(); toast("Fecha del pago actualizada");
    },
  });
}

// Después de cobrar: imprimir o mandar el recibo
function opcionesRecibo(pagoId, volver) {
  const { p, a, c } = datosRecibo(pagoId);
  const mat = p.periodo === "matricula";
  openModal({
    title: mat ? "¡Inscripción registrada con éxito!" : "Pago registrado",
    popup: mat,
    body: mat
      ? `<p>${esc(nombreAlumno(a))} · Matrícula de ${esc(c?.nombre || "")} · <strong>${money(p.monto)}</strong></p>
      <div class="toolbar">
        <button type="button" class="btn bordo" id="op-mail">Enviar por mail</button>
        <button type="button" class="btn borde-dorado" id="op-imprimir">Imprimir recibo</button>
      </div>`
      : `<p>${esc(nombreAlumno(a))} · ${periodLabel(p.periodo)} · <strong>${money(p.monto)}</strong></p>
      <div class="toolbar">
        <button type="button" class="btn bordo" id="op-imprimir">Imprimir recibo</button>
        <button type="button" class="btn ghost" id="op-mail">Enviar por mail</button>
      </div>`,
    okText: "Listo",
    onSubmit: () => { if (volver) setTimeout(volver, 50); },
    onOpen: () => {
      $("#modal-cancel").style.display = "none";
      $("#modal-cancel").onclick = () => { $("#modal").close(); if (volver) setTimeout(volver, 50); }; // la cruz
      $("#op-imprimir").onclick = () => { $("#modal").close(); imprimirRecibo(pagoId); if (volver) setTimeout(volver, 50); };
      $("#op-mail").onclick = () => { $("#modal").close(); setTimeout(() => pedirMailRecibo(pagoId, volver), 50); };
    },
  });
}

function fichaAlumno(id) {
  const a = alumnoById(id);
  const ins = db.inscripciones.filter((i) => i.alumnoId === id);
  const dato = (k, v, full = false) => `<div${full ? ' class="full"' : ""}><dt>${k}</dt><dd>${v ? esc(v) : '<span class="muted">—</span>'}</dd></div>`;
  const body = `
    <div class="esquina-estado">${etiquetaActivo(a)}</div>
    <h3 class="form-sub" style="margin-top:0">Datos personales</h3>
    <dl class="datos">
      ${dato("Nombre", a.nombre)}${dato("Apellido", a.apellido)}
      ${dato("DNI", a.dni)}${dato("Fecha de nacimiento", fmtDate(a.fechaNacimiento))}
      ${dato("Nacionalidad", a.nacionalidad)}${dato("Mail", a.email)}
      ${dato("Domicilio", a.domicilio)}${dato("Localidad", a.localidad)}
      ${dato("Celular personal", a.telefono)}${dato("Celular de madre, padre o tutor", a.telTutor)}
      ${dato("Celular para urgencias", a.telUrgencias)}${dato("¿Cómo nos conoció?", a.comoConocio)}
      ${dato("Enfermedad que necesitemos saber", a.enfermedad, true)}
      ${dato("Medicación de importancia", a.medicacion, true)}
      ${dato("Notas", a.notas, true)}
      ${dato("Alta en la app", fmtDate(a.fechaAlta))}
    </dl>
    <div class="ficha-editar"><button type="button" class="btn bordo" data-editar-alumno>Editar datos personales</button></div>

    <h3 class="form-sub">Cursos</h3>
    ${ins.length ? ins.map((i) => {
      const c = cursoById(i.cursoId);
      const cuotas = cuotasDeInscripcion(i);
      const pagoMat = db.pagos.filter((x) => x.inscripcionId === i.id && x.periodo === "matricula");
      const pagosIns = db.pagos.filter((x) => x.inscripcionId === i.id).sort((x, y) => (x.periodo === "matricula" ? -1 : y.periodo === "matricula" ? 1 : y.fecha.localeCompare(x.fecha)));
      const aum = (i.aumentos || []).filter((x) => x.estado === "aplicado").sort((x, y) => cmpPeriod(x.desde, y.desde));
      const comienzo = sinComienzo(i) ? "Sin fecha todavía" : fmtDate(i.fechaInicio);
      return `<div class="card ins-card" style="padding:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
          <strong>${esc(c?.nombre || "?")}</strong>
          ${i.estado === "activa" ? '<span class="badge ok">Activa</span>' : `<span class="badge muted">${esc(i.estado)}</span>`}
        </div>
        <dl class="datos">
          ${dato("Horario", esLibre(c) ? (i.horario || "A definir") : c?.horario)}
          ${dato("Fecha de inscripción", fmtDate(i.fechaInscripcion))}
          ${dato("Fecha de comienzo", comienzo)}
          ${dato("Duración", c?.duracionMeses ? `${c.duracionMeses} ${Number(c.duracionMeses) === 1 ? "mes" : "meses"}` : "")}
          ${dato("Cuota mensual actual", money(i.cuotaMensual))}
          ${dato("Inscripción (matrícula)", Number(i.matricula) > 0 ? `${money(i.matricula)}${pagoMat.length ? ` · pagada (${pagoMat.map((x) => x.metodo).join(", ")})` : " · pendiente"}` : "Sin cargo")}
          ${aum.length ? dato("Aumentos", aum.map((x) => `${periodLabel(x.desde)} +${pctFmt(x.pct)} → ${money(x.monto)}`).join(" · "), true) : ""}
          ${i.fechaFin ? dato(i.estado === "baja" ? "Fecha de baja" : "Fecha de fin", fmtDate(i.fechaFin)) : ""}
        </dl>
        ${pagosIns.length ? `<details class="ficha-pagos"><summary>Pagos y recibos (${pagosIns.length})</summary>${pagosIns
          .map((x) => `<div class="fp-fila"><span><strong>${periodLabel(x.periodo)}</strong> · ${fmtDate(x.fecha)} · ${money(x.monto)}${x.enviado ? ' <span class="badge ok">Mail enviado</span>' : ""}</span>
            <span class="fp-btns"><button type="button" class="btn link gris" data-recibo-ficha="${x.id}">Recibo</button><button type="button" class="btn link gris" data-mail-ficha="${x.id}">${x.enviado ? "Reenviar mail" : "Enviar mail"}</button></span></div>`)
          .join("")}</details>` : ""}
        ${cuotas.length ? `<div class="chips" style="margin-top:12px">${cuotas.map((q) => `<span class="badge ${q.estado === "pagada" ? "ok" : q.estado === "vencida" ? "danger" : "warn"}" title="${q.estado}">${periodLabel(q.periodo)}</span>`).join("")}</div>` : ""}
        <div class="toolbar ins-acciones">
          <button type="button" class="btn ghost sm" data-edit-ins="${i.id}">Editar inscripción</button>
          <button type="button" class="btn ghost sm" data-fecha-ins="${i.id}">Fecha de comienzo</button>
          ${i.estado === "activa" ? `<button type="button" class="btn link sm" data-baja="${i.id}">Dar de baja</button><button type="button" class="btn link sm" data-fin="${i.id}">Finalizó</button>` : `<button type="button" class="btn link sm" data-reactivar="${i.id}">Reactivar</button>`}
        </div>
      </div>`;
    }).join("") : '<p class="muted">No está inscripto en ningún curso.</p>'}
    <p><strong>Deuda total (todos los cursos):</strong> ${money(deudaAlumno(id))}</p>
    <div class="toolbar ficha-acciones">
      <button type="button" class="btn ghost sm" data-inscribir-otro>Inscribir en otro curso</button>
      ${numeroWhatsApp(a.telefono) ? `<a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/${numeroWhatsApp(a.telefono)}">Abrir WhatsApp</a>` : ""}
    </div>`;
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
      form.querySelectorAll("[data-fecha-ins]").forEach((b) => (b.onclick = () => { $("#modal").close(); formFechaComienzo(b.dataset.fechaIns); }));
      form.querySelectorAll("[data-edit-ins]").forEach((b) => (b.onclick = () => { $("#modal").close(); formEditarInscripcion(b.dataset.editIns); }));
      form.querySelector("[data-editar-alumno]").onclick = () => { $("#modal").close(); formAlumno(a, () => fichaAlumno(id)); };
      form.querySelector("[data-inscribir-otro]").onclick = () => { $("#modal").close(); formInscripcion(id, true); };
      form.querySelectorAll("[data-reactivar]").forEach((b) => (b.onclick = () => setEstado(b.dataset.reactivar, "activa")));
      form.querySelectorAll("[data-recibo-ficha]").forEach((b) => (b.onclick = () => { $("#modal").close(); imprimirRecibo(b.dataset.reciboFicha); setTimeout(() => fichaAlumno(id), 50); }));
      form.querySelectorAll("[data-mail-ficha]").forEach((b) => (b.onclick = () => { $("#modal").close(); setTimeout(() => pedirMailRecibo(b.dataset.mailFicha, () => fichaAlumno(id)), 50); }));
    },
  });
}

/* ---------------- Recibo ---------------- */
// Datos de un recibo, para imprimirlo o mandarlo por mail
function datosRecibo(pagoId) {
  const p = db.pagos.find((x) => x.id === pagoId);
  const ins = inscById(p.inscripcionId);
  return { p, ins, a: alumnoById(ins.alumnoId), c: cursoById(ins.cursoId), nro: String(db.pagos.indexOf(p) + 1).padStart(5, "0") };
}
// Texto simple del recibo (para abrirlo en el programa de mail)
function reciboTexto(pagoId) {
  const { p, a, c, nro } = datosRecibo(pagoId);
  return `Hola ${a.nombre}, te enviamos el recibo de tu pago.\n\nRecibo N° ${nro} del ${fmtDate(p.fecha)}\nAlumno: ${a.nombre} ${a.apellido}${a.dni ? ` (DNI ${a.dni})` : ""}\nCurso: ${c?.nombre || ""}\nConcepto: ${periodLabel(p.periodo)}\nMedio de pago: ${p.metodo}\nTotal: ${money(p.monto)}${p.recargo ? `\n(Incluye recargo por pago fuera de término: ${money(p.recargo)})` : ""}\n\nDocumento no válido como factura. ¡Gracias!\n${db.config.academia || "Academia Zulana"}`;
}
const asuntoRecibo = (pagoId) => { const { p, nro } = datosRecibo(pagoId); return `Recibo N° ${nro} · ${periodLabel(p.periodo)} · ${db.config.academia || "Academia Zulana"}`; };
const mailValido = (m) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m);
function abrirEnMiCorreo(pagoId, para) {
  location.href = `mailto:${encodeURIComponent(para)}?subject=${encodeURIComponent(asuntoRecibo(pagoId))}&body=${encodeURIComponent(reciboTexto(pagoId))}`;
}
// Ventana para elegir a qué mail se manda (el del alumno u otro, por ejemplo el de la mamá)
function pedirMailRecibo(pagoId, volver) {
  const { p, a } = datosRecibo(pagoId);
  // Se envía solo si hay archivo de envío guardado y la última prueba no falló
  const auto = !!(db.config.hostUrl && db.config.hostEstado?.ok !== false);
  openModal({
    title: "Enviar recibo por mail",
    body: `<p>${esc(nombreAlumno(a))} · ${periodLabel(p.periodo)} · <strong>${money(p.monto)}</strong></p>
      ${field("Enviar a *", `<input name="para" id="mr-para" type="email" required value="${esc(a.email || "")}" placeholder="mail@ejemplo.com" autocomplete="off">`, true)}
      ${auto ? "" : '<p class="muted">El envío automático todavía no está conectado (Ajustes → Recibos por mail). Se abre tu programa de mail con el recibo escrito.</p>'}`,
    okText: auto ? "Enviar" : "Abrir mi correo",
    onSubmit: (d) => {
      const para = d.para.trim();
      if (!mailValido(para)) { alert("Revisá el mail: no parece válido."); return false; }
      if (auto) enviarReciboMail(pagoId, para).then(() => volver && volver());
      else { abrirEnMiCorreo(pagoId, para); if (volver) setTimeout(volver, 50); }
    },
  });
}
// PDF del recibo (la librería se carga solo cuando hace falta)
function cargarJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf);
  return new Promise((ok, mal) => {
    const sc = document.createElement("script");
    sc.src = "vendor/jspdf.umd.min.js";
    sc.onload = () => ok(window.jspdf);
    sc.onerror = () => mal(new Error("No se pudo cargar el generador de PDF"));
    document.head.appendChild(sc);
  });
}
async function reciboPDF(pagoId) {
  const { jsPDF } = await cargarJsPDF();
  const { p, a, c, nro } = datosRecibo(pagoId);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const bordo = [110, 20, 35], gris = [138, 130, 131];
  const plata = (n) => money(n).replace(/\u00a0/g, " ");
  doc.addImage(LOGO_SRC, "JPEG", 20, 16, 56, 28);
  doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(...bordo);
  doc.text(`Recibo N° ${nro}`, 190, 26, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(11);
  doc.text(fmtDate(p.fecha), 190, 33, { align: "right" });
  doc.setDrawColor(...bordo); doc.setLineWidth(0.5); doc.line(20, 50, 190, 50);
  doc.setTextColor(43, 38, 39); doc.setFontSize(12);
  const intro = `Recibimos de ${a.nombre} ${a.apellido}${a.dni ? ` (DNI ${a.dni})` : ""} la suma de ${plata(p.monto)}.`;
  doc.text(doc.splitTextToSize(intro, 170), 20, 62);
  let y = 80;
  doc.setFontSize(9); doc.setTextColor(...gris);
  ["CURSO", "CONCEPTO", "MEDIO"].forEach((t, k) => doc.text(t, [20, 85, 135][k], y));
  doc.text("IMPORTE", 190, y, { align: "right" });
  doc.setDrawColor(230, 225, 225); doc.setLineWidth(0.2); doc.line(20, y + 3, 190, y + 3);
  y += 11; doc.setFontSize(11); doc.setTextColor(43, 38, 39);
  doc.text(doc.splitTextToSize(c?.nombre || "", 60), 20, y);
  doc.text(periodLabel(p.periodo), 85, y);
  doc.text(doc.splitTextToSize(p.metodo || "", 45), 135, y);
  doc.text(plata(p.monto), 190, y, { align: "right" });
  doc.line(20, y + 8, 190, y + 8);
  y += 18;
  const det = detallePago(pagoId);
  if (det) {
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...bordo);
    doc.text("Detalle del pago", 20, y); y += 8;
    doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(43, 38, 39);
    const fila = (txt, monto, negrita) => {
      if (negrita) doc.setFont("helvetica", "bold");
      const t = doc.splitTextToSize(txt, 135);
      doc.text(t, 20, y); doc.text(monto, 190, y, { align: "right" });
      if (negrita) doc.setFont("helvetica", "normal");
      y += t.length * 5 + 2.5;
      doc.setDrawColor(235, 230, 230); doc.line(20, y - 1.5, 190, y - 1.5); y += 2;
    };
    fila(`Cuota de ${periodLabel(p.periodo)}`, plata(det.base));
    det.lineas.forEach(([t, v]) => fila(t, plata(v)));
    fila("Total con recargos", plata(det.total), true);
    if (det.previo) fila("Pagado antes a cuenta", "- " + plata(det.previo));
    if (det.previo || det.pendiente) fila("Importe de este pago", plata(p.monto), true);
    if (det.pendiente) fila("Queda pendiente", plata(det.pendiente));
    y += 4;
  }
  doc.setFontSize(10); doc.setTextColor(...gris);
  if (p.nota) { doc.text(doc.splitTextToSize(`Obs.: ${p.nota}`, 170), 20, y); y += 7; }
  doc.setFontSize(16); doc.setTextColor(...bordo);
  doc.text(`Total: ${plata(p.monto)}`, 190, y + 8, { align: "right" });
  doc.setFontSize(9); doc.setTextColor(...gris);
  doc.text("Documento no válido como factura", 20, 270);
  doc.text(`${db.config.academia || "Academia Zulana"}${db.config.mailAcademia ? " · " + db.config.mailAcademia : ""}`, 190, 270, { align: "right" });
  return doc.output("datauristring").split(",")[1];
}
async function enviarReciboMail(pagoId, para) {
  const { p, a, c, nro } = datosRecibo(pagoId);
  const cfg = db.config;
  toast(`Enviando recibo a ${para}…`);
  try {
    const pdf = await reciboPDF(pagoId);
    const recibo = { nro, fecha: fmtDate(p.fecha), nombre: a.nombre, alumno: `${a.nombre} ${a.apellido}`, curso: c?.nombre || "", concepto: periodLabel(p.periodo), medio: p.metodo, total: money(p.monto), recargo: p.recargo ? money(p.recargo) : "" };
    const r = await fetch(cfg.hostUrl, { method: "POST", body: JSON.stringify({ clave: cfg.hostClave, para, recibo, pdf }) });
    let data;
    try { data = await r.json(); } catch { data = { error: "conexion" }; }
    const errores = { clave: "La clave no coincide con la del archivo config-recibos.php.", mail: `El mail “${para}” no parece válido.`, limite: "Se llegó al límite de envíos por hora. Probá en un rato.", smtp: `El servidor de correo no aceptó el envío${data.detalle ? ` (${data.detalle})` : ""}.`, conexion: "No hubo respuesta del archivo de envío en Hostinger.", pdf: "No se pudo armar el PDF." };
    if (data.error) throw new Error(errores[data.error] || data.error);
    p.enviado = { a: para, fecha: today(), desde: data.desde || "" };
    db.config.hostEstado = { ok: true, desde: data.desde || "", fecha: today() };
    save(); render();
    toast(`Recibo enviado a ${para}`);
  } catch (e) {
    if (confirm(`No se pudo enviar el recibo. ${e.message || ""}\n\n¿Querés abrir tu programa de mail para enviarlo vos?`)) abrirEnMiCorreo(pagoId, para);
  }
}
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
    ${(() => {
      const det = detallePago(pagoId);
      if (!det) return "";
      const f = (t, v, b) => `<tr${b ? ' style="font-weight:600"' : ""}><td>${esc(t)}</td><td class="num">${v}</td></tr>`;
      return `<h3 style="margin:22px 0 6px;color:var(--bordo);font-size:15px">Detalle del pago</h3><table><tbody>
        ${f(`Cuota de ${periodLabel(p.periodo)}`, money(det.base))}${det.lineas.map(([t, v]) => f(t, money(v))).join("")}
        ${f("Total con recargos", money(det.total), true)}${det.previo ? f("Pagado antes a cuenta", "− " + money(det.previo)) : ""}
        ${det.previo || det.pendiente ? f("Importe de este pago", money(p.monto), true) : ""}${det.pendiente ? f("Queda pendiente", money(det.pendiente)) : ""}</tbody></table>`;
    })()}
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
  if (!Nube.esTitular()) return toast("Solo la titular puede restaurar una copia");
  const file = e.target.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!Array.isArray(data.alumnos) || !Array.isArray(data.pagos)) throw new Error();
      if (!confirm(`Esto reemplaza los datos actuales por los de la copia${Nube.activa ? " en todos los dispositivos" : ""}. ¿Continuar?`)) return;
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
  d.alumnos = nombres.map(([n, a], k) => ({ id: uid(), nombre: n, apellido: a, dni: String(40100200 + k * 1371), telefono: `11 5${k}23-45${k}${k}`, email: `${n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}.${a.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}@mail.com`, fechaAlta: today(), notas: "" }));
  const asign = [0, 0, 2, 1, 0, 2, 3, 1];
  const metodos = ["Efectivo", "Transferencia", "Mercado Pago"];
  d.alumnos.forEach((a, k) => {
    const c = cursos[asign[k]];
    const inicio = addMonths(thisPeriod(), -((k % 3) + 1));
    const ins = { id: uid(), creada: `${inicio}-03`, fechaInscripcion: `${inicio}-03`, alumnoId: a.id, cursoId: c.id, fechaInicio: `${inicio}-03`, cuotaMensual: c.cuotaMensual, matricula: c.matricula, estado: "activa" };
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

function arrancar() {
  if (Nube.esTitular()) crearFormClave();
  if (!db.config.recargosDesde) { db.config.recargosDesde = thisPeriod(); save(); }
  // Inscripciones cargadas antes de los aumentos automáticos: su cuota ya está al día, aumentan desde ahora
  db.inscripciones.forEach((i) => { if (!i.creada) i.creada = today(); });
  render();
  actualizarIPC();
}
if (Nube.activa) Nube.iniciar(arrancar); else arrancar();
