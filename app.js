import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, query, orderBy,
  deleteDoc, doc, updateDoc, getDoc, where, getDocs, setDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDsc59q9cnB9oXxBA7M4hjlknnXH4z3MRg",
  authDomain: "construcion-4754c.firebaseapp.com",
  projectId: "construcion-4754c",
  storageBucket: "construcion-4754c.firebasestorage.app",
  messagingSenderId: "1087205398803",
  appId: "1:1087205398803:web:8cd3f8d607817cf658a2e6"
};

const app  = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db   = getFirestore(app);
const auth = getAuth(app);

const ADMIN_EMAIL = "Adminventas@gmail.com";

// ===== ESTADO GLOBAL =====
let esAdmin = false;
let productosGlobal = [];
let ventasGlobal    = [];
let comprasGlobal   = [];
let gastosGlobal    = [];
let cobrosGlobal    = [];
let deudoresGlobal  = [];
let notasGlobal     = [];
let particionesGlobal = [];
let cuadresGlobal     = []; // conteos reales de la caja; cada uno guarda la diferencia con el sistema
let capitalNegocio  = null; // null = aún no definido; es la suma de lo aportado por los socios
let sociosGlobal    = [];   // [{ nombre, monto }]
let estadoNegocio   = null; // último cálculo de valor/ganancia, usado por "Partir ganancias"
let filtroDesde = null;
let filtroHasta = null;

// ===== PRODUCTOS PREDEFINIDOS (de tu Excel) =====
const PRODUCTOS_INICIALES = [
  { nombre: "Gravilla",        categoria: "Áridos y Graneles",   unidad: "Lata",   tipoStock: "granel",   stockMin: 10, descripcion: "Gravilla por latas/galones" },
  { nombre: "Cemento",         categoria: "Cementos y Pegantes", unidad: "Bulto",  tipoStock: "contable", stockMin: 5,  descripcion: "Bultos de cemento gris" },
  { nombre: "Barilla / Varilla", categoria: "Hierros y Metales", unidad: "Unidad", tipoStock: "contable", stockMin: 10, descripcion: "Varillas de hierro" },
  { nombre: "Tubo",            categoria: "Tubería y Plomería",  unidad: "Unidad", tipoStock: "contable", stockMin: 5,  descripcion: "Tubos PVC/galvanizados" },
  { nombre: "Codo",            categoria: "Tubería y Plomería",  unidad: "Unidad", tipoStock: "contable", stockMin: 10, descripcion: "Codos de tubería" },
  { nombre: "Torofil (Galón)", categoria: "Pinturas",            unidad: "Galón",  tipoStock: "contable", stockMin: 3,  descripcion: "Torofil en galón" },
  { nombre: "Unión Amarilla",  categoria: "Tubería y Plomería",  unidad: "Unidad", tipoStock: "contable", stockMin: 5,  descripcion: "Unión amarilla PVC" },
  { nombre: "Acronal",         categoria: "Pinturas",            unidad: "Galón",  tipoStock: "contable", stockMin: 2,  descripcion: "Acronal pegante" },
  { nombre: "Soldadura",       categoria: "Hierros y Metales",   unidad: "Kilogramo", tipoStock: "contable", stockMin: 2, descripcion: "Soldadura para metales" },
  { nombre: "Arena",           categoria: "Áridos y Graneles",   unidad: "Metro³", tipoStock: "granel",   stockMin: 2,  descripcion: "Arena de río o peña" },
  { nombre: "Palautre",        categoria: "Herramientas",        unidad: "Unidad", tipoStock: "contable", stockMin: 2,  descripcion: "Palutre para construcción" },
  { nombre: "Rejilla 20x20",   categoria: "Otros",               unidad: "Unidad", tipoStock: "contable", stockMin: 5,  descripcion: "Rejilla metálica 20x20" },
];

// ===== FORMATO MONEDA =====
function fmt(n) {
  const v = Math.round(Number(n || 0));
  return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("es-CO");
}
function parseMonto(str) { return Number(String(str).replace(/\D/g, "")) || 0; }
function hoy() {
  // Usamos America/Bogota explícitamente en vez de toISOString() (que da la fecha en UTC).
  // Colombia es UTC-5, así que entre las 7pm y medianoche, toISOString() ya mostraba el día siguiente.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
}
function diasDesde(f) {
  if (!f) return 0;
  const [a1,m1,d1] = f.split("-").map(Number);
  const [a2,m2,d2] = hoy().split("-").map(Number);
  return Math.max(0, Math.round((Date.UTC(a2,m2-1,d2) - Date.UTC(a1,m1-1,d1)) / 86400000));
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function getDia(f) {
  const dias = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
  const [a,m,d] = f.split("-");
  return dias[new Date(a, m-1, d).getDay()];
}

// ===== AUTH =====
onAuthStateChanged(auth, async user => {
  if (!user) { window.location.href = "index.html"; return; }
  esAdmin = user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const badge = document.getElementById("rolBadge");
  if (badge) {
    badge.textContent = esAdmin ? "👑 Administrador" : "👁️ Empleado";
    badge.className   = esAdmin ? "rol-badge admin" : "rol-badge lectura";
  }

  document.getElementById("btnNuevoProducto") && (document.getElementById("btnNuevoProducto").style.display = esAdmin ? "inline-block" : "none");
  document.getElementById("formCompraAdmin")  && (document.getElementById("formCompraAdmin").style.display  = esAdmin ? "block" : "none");
  document.getElementById("formGastoAdmin")   && (document.getElementById("formGastoAdmin").style.display   = esAdmin ? "block" : "none");
  document.getElementById("btnEditarCapital") && (document.getElementById("btnEditarCapital").style.display = esAdmin ? "inline-block" : "none");
  document.getElementById("cardPartir")       && (document.getElementById("cardPartir").style.display       = esAdmin ? "block" : "none");
  document.getElementById("cardCuadre")       && (document.getElementById("cardCuadre").style.display       = esAdmin ? "block" : "none");

  iniciarFechasFiltro();
  await verificarProductosIniciales();
  iniciarListeners();
});

window.cerrarSesion = async () => { await signOut(auth); window.location.href = "index.html"; };

// ===== PRODUCTOS INICIALES =====
async function verificarProductosIniciales() {
  const snap = await getDocs(collection(db, "Productos"));
  if (snap.empty && esAdmin) {
    for (const p of PRODUCTOS_INICIALES) {
      await addDoc(collection(db, "Productos"), { ...p, stock: 0, costoUnitario: 0, creadoEn: new Date().toISOString() });
    }
  }
}

// ===== FECHAS FILTRO =====
function iniciarFechasFiltro() {
  const now  = new Date();
  const ini  = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split("T")[0];
  const fin  = hoy();
  filtroDesde = ini; filtroHasta = fin;
  ["fechaDesde","informeDesde","ventaFiltroDesde"].forEach(id => { const el = document.getElementById(id); if(el) el.value = ini; });
  ["fechaHasta","informeHasta","ventaFiltroHasta"].forEach(id => { const el = document.getElementById(id); if(el) el.value = fin; });
  ["ingresoFecha","ventaFecha","compraFecha","egresoFecha","gastoFecha","deudaFecha","notaFecha","partirFecha","cuadreFecha"].forEach(id => { const el = document.getElementById(id); if(el) el.value = hoy(); });
}

window.filtroMesActual = () => { iniciarFechasFiltro(); actualizarResumen(); };
window.aplicarFiltro = () => {
  filtroDesde = document.getElementById("fechaDesde")?.value || filtroDesde;
  filtroHasta = document.getElementById("fechaHasta")?.value || filtroHasta;
  actualizarResumen();
};

// ===== LISTENERS =====
function iniciarListeners() {
  onSnapshot(query(collection(db, "Productos"), orderBy("nombre")), snap => {
    productosGlobal = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderProductos(); poblarSelectsProductos(); actualizarResumen();
  });
  onSnapshot(query(collection(db, "Ventas"),   orderBy("fecha","desc")), snap => { ventasGlobal   = snap.docs.map(d=>({id:d.id,...d.data()})); renderVentas(); actualizarResumen(); });
  onSnapshot(query(collection(db, "Compras"),  orderBy("fecha","desc")), snap => { comprasGlobal  = snap.docs.map(d=>({id:d.id,...d.data()})); renderCompras(); actualizarResumen(); });
  onSnapshot(query(collection(db, "Gastos"),   orderBy("fecha","desc")), snap => { gastosGlobal   = snap.docs.map(d=>({id:d.id,...d.data()})); renderGastos(); actualizarResumen(); });
  onSnapshot(query(collection(db, "CuentasCobrar"), orderBy("fecha","desc")), snap => { cobrosGlobal = snap.docs.map(d=>({id:d.id,...d.data()})); actualizarResumen(); });
  onSnapshot(query(collection(db, "Deudores"), orderBy("fecha")),        snap => { deudoresGlobal = snap.docs.map(d=>({id:d.id,...d.data()})); renderDeudores(); actualizarResumen(); });
  onSnapshot(query(collection(db, "Notas"),    orderBy("fecha","desc")), snap => { notasGlobal    = snap.docs.map(d=>({id:d.id,...d.data()})); renderNotas(); });
  onSnapshot(query(collection(db, "Particiones"), orderBy("fecha","desc")), snap => { particionesGlobal = snap.docs.map(d=>({id:d.id,...d.data()})); actualizarResumen(); });
  onSnapshot(query(collection(db, "CuadresCaja"), orderBy("creadoEn","desc")), snap => { cuadresGlobal = snap.docs.map(d=>({id:d.id,...d.data()})); actualizarResumen(); });
  onSnapshot(doc(db, "Config", "capital"), snap => {
    const data = snap.exists() ? snap.data() : {};
    // Capital guardado antes de existir los socios: se toma como un solo socio
    sociosGlobal = Array.isArray(data.socios) ? data.socios
      : (data.monto ? [{ nombre: "Socio 1", monto: data.monto }] : []);
    capitalNegocio = sociosGlobal.length ? sociosGlobal.reduce((s,x) => s + (x.monto||0), 0) : null;
    actualizarResumen();
  });
}

// ===== RESUMEN =====
function enPeriodo(fecha) {
  if (!filtroDesde || !filtroHasta) return true;
  return fecha >= filtroDesde && fecha <= filtroHasta;
}

// Ganancia de HOY (independiente del filtro de fechas del período), para el badge discreto.
function calcGananciaHoy() {
  const h = hoy();
  const ventasHoy  = ventasGlobal.filter(v => v.fecha === h);
  const comprasHoy = comprasGlobal.filter(c => c.fecha === h);
  const gastosHoy  = gastosGlobal.filter(g => g.fecha === h);

  const gananciaContableHoy = ventasHoy.filter(v => v.tipoStock !== "granel").reduce((s,v) => s + (v.gananciaVenta||0), 0);
  const ventasGranelHoy     = ventasHoy.filter(v => v.tipoStock === "granel").reduce((s,v) => s + (v.total||0), 0);
  const comprasGranelHoy    = comprasHoy.filter(c => c.tipoCompra === "granel").reduce((s,c) => s + (c.costoTotal||0), 0);
  const gananciaGranelHoy   = ventasGranelHoy - comprasGranelHoy;
  const totalGastosHoy      = gastosHoy.reduce((s,g) => s + (g.monto||0), 0);

  return {
    ganancia: gananciaContableHoy + gananciaGranelHoy - totalGastosHoy,
    numMovs: ventasHoy.length + comprasHoy.length + gastosHoy.length
  };
}

function actualizarResumen() {
  const ventasPer   = ventasGlobal.filter(v => enPeriodo(v.fecha));
  const comprasPer  = comprasGlobal.filter(c => enPeriodo(c.fecha));
  const gastosPer   = gastosGlobal.filter(g => enPeriodo(g.fecha));

  const totalVentas  = ventasPer.reduce((s,v) => s + (v.total||0), 0);
  const totalCompras = comprasPer.reduce((s,c) => s + (c.costoTotal||0), 0);
  const totalGastos  = gastosPer.reduce((s,g)  => s + (g.monto||0), 0);

  // ── Contables (varillas, cemento): ganancia = precio venta − costo unitario × cantidad
  const gananciaContable = ventasPer
    .filter(v => v.tipoStock !== "granel")
    .reduce((s,v) => s + (v.gananciaVenta||0), 0);

  // ── Granel (gravilla, arena): ganancia = ventas de granel − compras granel del período
  // Si aún no recuperaste lo del volco, el saldo será negativo (normal)
  const ventasGranelPer  = ventasPer.filter(v => v.tipoStock === "granel").reduce((s,v) => s+(v.total||0), 0);
  const comprasGranelPer = comprasPer.filter(c => c.tipoCompra === "granel").reduce((s,c) => s+(c.costoTotal||0), 0);
  const gananciaGranel   = ventasGranelPer - comprasGranelPer;

  // Ganancia neta total = contable + granel − gastos operativos
  const ganancia = gananciaContable + gananciaGranel - totalGastos;

  setText("resIngresos",  fmt(totalVentas));
  setText("resCompras",   fmt(totalCompras));
  setText("resGastos",    fmt(totalGastos));
  setText("resGanancia",  fmt(ganancia));
  setText("resCntVentas",  ventasPer.length  + " ventas");
  setText("resCntCompras", comprasPer.length + " compras");
  setText("resCntGastos",  gastosPer.length  + " gastos");

  const card = document.getElementById("cardGanancia");
  if (card) card.className = "res-card " + (ganancia >= 0 ? "azul" : "rojo");

  // ── CAJA Y CAPITAL ──
  const comprasDeCaja    = comprasPer.reduce((s,c) => s + compraDeCaja(c), 0);
  const comprasDeCapital = comprasPer.reduce((s,c) => s + (c.montoDeCapital || (c.fuenteDinero==="capital" ? c.costoTotal : 0) || 0), 0);
  const gastosDeCaja     = gastosPer.reduce((s,g) => s + gastoDeCaja(g), 0);
  const gastosDeCapital  = gastosPer.reduce((s,g) => {
    if (g.fuenteDinero === "capital") return s + (g.monto||0);
    if (g.fuenteDinero === "mixto")   return s + (g.montoDeCapital||0);
    return s;
  }, 0);
  const cajaSaldo        = totalVentas - comprasDeCaja - gastosDeCaja;

  setText("cajaSaldo",        fmt(cajaSaldo));
  setText("capitalExterno",   fmt(comprasDeCapital + gastosDeCapital));
  setText("comprasDeCaja",    fmt(comprasDeCaja));
  setText("comprasDeCapital", fmt(comprasDeCapital));

  const cajaSaldoEl = document.getElementById("cajaSaldo");
  if (cajaSaldoEl) cajaSaldoEl.style.color = cajaSaldo >= 0 ? "#1e8449" : "#c0392b";

  const alertaCaja = document.getElementById("alertaCaja");
  if (alertaCaja) {
    if (cajaSaldo < 0) {
      alertaCaja.style.display = "block";
      alertaCaja.textContent = `⚠️ Tu caja está en negativo (${fmt(cajaSaldo)}). Has gastado más en compras y gastos de lo que has recaudado en ventas en este período.`;
    } else {
      alertaCaja.style.display = "none";
    }
  }

  const comprasSinFuente = comprasPer.filter(c => !c.fuenteDinero).length;
  const gastosSinFuente  = gastosPer.filter(g => !g.fuenteDinero).length;
  const subEl = document.getElementById("cajaSub");
  if (subEl) {
    const total = comprasSinFuente + gastosSinFuente;
    subEl.textContent = total > 0
      ? `⚠️ ${total} registro(s) sin fuente de dinero`
      : "Ventas cobradas − compras de caja − gastos de caja";
    subEl.style.color = total > 0 ? "#c0392b" : "#6b7c93";
  }

  // Capital en stock
  const capital = productosGlobal.reduce((s,p) => s + ((p.stock||0) * (p.costoUnitario||0)), 0);
  setText("capitalStock", fmt(capital));
  const totalProd = productosGlobal.length;
  setText("capitalSub", totalProd + " productos en inventario");

  // ── Badge discreto: ganancia de hoy ──
  const elBadgeHoy = document.getElementById("gananciaHoyBadge");
  if (elBadgeHoy) {
    const gh = calcGananciaHoy();
    elBadgeHoy.classList.remove("pos", "neg");
    if (gh.numMovs === 0) {
      elBadgeHoy.textContent = "Sin movimientos hoy";
    } else if (gh.ganancia >= 0) {
      elBadgeHoy.classList.add("pos");
      elBadgeHoy.textContent = "▲ Hoy: +" + fmt(gh.ganancia);
    } else {
      elBadgeHoy.classList.add("neg");
      elBadgeHoy.textContent = "▼ Hoy: -" + fmt(Math.abs(gh.ganancia));
    }
  }

  renderCapitalNegocio();
  renderMensajesEstado({ ganancia, gananciaContable, ventasGranelPer, comprasGranelPer, totalGastos, totalVentas, capitalStock: capital });
  renderTopProductos(ventasPer);
}

// ===== CAPITAL DEL NEGOCIO =====
function renderCapitalNegocio() {
  if (capitalNegocio === null) {
    setText("capitalNegocio", "Sin definir");
    setText("capitalNegocioSub", esAdmin ? "Toca “Editar capital” para ponerlo" : "El administrador aún no lo ha definido");
  } else {
    setText("capitalNegocio", fmt(capitalNegocio));
    setText("capitalNegocioSub", `Suma de ${sociosGlobal.length} socio(s)`);
  }
  const lista = document.getElementById("listaSocios");
  if (lista) lista.innerHTML = sociosGlobal.map(s => `
    <div class="mov-deuda">
      <span>👤 ${esc(s.nombre)} <span class="estado-det">(${pctSocio(s)}% del negocio)</span></span>
      <strong>${fmt(s.monto)}</strong>
    </div>`).join("");
}

function pctSocio(s) {
  return capitalNegocio ? ((s.monto||0) / capitalNegocio * 100).toFixed(1) : "0";
}

// ── Editor de socios ──
function filaSocioHtml(nombre = "", monto = 0) {
  return `<div class="socio-fila">
    <input type="text" class="socio-nombre" placeholder="Nombre del socio" value="${esc(nombre)}">
    <input type="text" class="socio-monto" placeholder="Lo que aportó" inputmode="numeric" value="${monto ? monto.toLocaleString("es-CO") : ""}">
    <button class="btn-rojo btn-sm" title="Quitar socio" onclick="quitarFilaSocio(this)">🗑️</button>
  </div>`;
}

function totalSociosEditor() {
  const total = [...document.querySelectorAll("#sociosEditor .socio-monto")].reduce((s,i) => s + parseMonto(i.value), 0);
  setText("sociosTotal", fmt(total));
}

window.agregarFilaSocio = function() {
  document.getElementById("sociosEditor").insertAdjacentHTML("beforeend", filaSocioHtml());
  document.querySelector("#sociosEditor .socio-fila:last-child .socio-nombre")?.focus();
};

window.quitarFilaSocio = function(btn) {
  btn.closest(".socio-fila").remove();
  totalSociosEditor();
};

window.toggleEditorCapital = function(abrir) {
  const ed  = document.getElementById("capitalEditor");
  const btn = document.getElementById("btnEditarCapital");
  if (ed)  ed.style.display  = abrir ? "block" : "none";
  if (btn) btn.style.display = abrir ? "none" : "inline-block";
  if (abrir) {
    const filas = sociosGlobal.length ? sociosGlobal : [{ nombre: "", monto: 0 }];
    document.getElementById("sociosEditor").innerHTML = filas.map(s => filaSocioHtml(s.nombre, s.monto)).join("");
    totalSociosEditor();
  }
};

window.guardarCapital = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede cambiar el capital."); return; }
  const socios = [];
  for (const fila of document.querySelectorAll("#sociosEditor .socio-fila")) {
    const nombre = fila.querySelector(".socio-nombre").value.trim();
    const monto  = parseMonto(fila.querySelector(".socio-monto").value);
    if (!nombre && !monto) continue; // fila vacía
    if (!nombre)    { alert("⚠️ Falta el nombre de un socio"); return; }
    if (monto <= 0) { alert(`⚠️ Ingrese lo que aportó ${nombre}`); return; }
    socios.push({ nombre, monto });
  }
  if (!socios.length) { alert("⚠️ Agregue al menos un socio con su aporte"); return; }
  const monto = socios.reduce((s,x) => s + x.monto, 0);
  try {
    await setDoc(doc(db, "Config", "capital"), { socios, monto, actualizadoEn: new Date().toISOString() });
    toggleEditorCapital(false);
  } catch(e) { alert("❌ Error: " + e.message); }
};

// ===== MENSAJES: ¿CÓMO VOY? =====
// Lo que salió de la caja (no del capital) en una compra o un gasto
function compraDeCaja(c) { return c.montoDeCaja || (c.fuenteDinero === "caja" ? c.costoTotal : 0) || 0; }
function gastoDeCaja(g) {
  if (!g.fuenteDinero || g.fuenteDinero === "caja") return g.monto || 0;
  if (g.fuenteDinero === "capital") return 0;
  return g.montoDeCaja || 0; // mixto
}

// Caja acumulada de todo el tiempo (no depende del filtro de fechas). Las notas NO entran aquí.
function cajaAcumulada() {
  const ventas  = ventasGlobal.reduce((s,v) => s + (v.total||0), 0);
  const compras = comprasGlobal.reduce((s,c) => s + compraDeCaja(c), 0);
  const gastos  = gastosGlobal.reduce((s,g) => s + gastoDeCaja(g), 0);
  const partido = particionesGlobal.reduce((s,p) => s + (p.monto||0), 0);
  // Fiados de ventas y plata prestada: es plata que no está en caja sino afuera
  const afuera  = deudoresGlobal.filter(d => !deudaEnMercancia(d)).reduce((s,d) => s + (d.monto||0), 0);
  // Diferencias encontradas al contar la caja de verdad (sobrantes suman, faltantes restan)
  const ajustes = cuadresGlobal.reduce((s,q) => s + (q.diferencia||0), 0);
  return { ventas, compras, gastos, partido, afuera, ajustes, caja: ventas - compras - gastos - partido - afuera + ajustes };
}

// Tipos de deuda: "venta" (fiado registrado en Ventas), "plata" (préstamo de caja),
// "material" (fiado sin registrar venta: el material sigue contado en el inventario).
// Las deudas anteriores a esta separación no tienen tipo y se tratan como "material".
function tipoDeuda(d) { return d.tipo || "material"; }
function deudaEnMercancia(d) { return tipoDeuda(d) === "material"; }

function filaEstado(lbl, valor, { cls = "", detalle = "" } = {}) {
  return `<div class="estado-fila ${cls}">
    <div><div class="estado-lbl">${lbl}</div>${detalle ? `<div class="estado-det">${detalle}</div>` : ""}</div>
    <div class="estado-val">${fmt(valor)}</div>
  </div>`;
}

function renderMensajesEstado(p) {
  const container = document.getElementById("mensajesEstado"); if(!container) return;
  const totalDeudas = deudoresGlobal.reduce((s,d) => s + (d.monto||0), 0);
  const deudasEnMercancia = deudoresGlobal.filter(deudaEnMercancia).reduce((s,d) => s + (d.monto||0), 0);
  const c = cajaAcumulada();
  let html = "";

  // ── 1. Estado general frente al capital (todo el tiempo) ──
  html += `<h4 class="sub-titulo">1️⃣ ¿Cuánto vale hoy tu negocio frente a lo que invertiste?</h4>`;
  if (capitalNegocio === null) {
    estadoNegocio = null;
    html += `<div class="msg-estado info">💡 Primero define tu capital en la tarjeta “Capital del Negocio”. Sin ese número no se puede saber si vas ganando o perdiendo.</div>`;
  } else {
    const valor = p.capitalStock + c.afuera + c.caja;
    const gan   = valor - capitalNegocio;
    const pct   = capitalNegocio > 0 ? (gan / capitalNegocio * 100).toFixed(1) : "0";
    estadoNegocio = { valor, ganancia: gan, caja: c.caja, disponible: Math.max(0, Math.min(gan, c.caja)) };

    html += `<div class="estado-tabla">
      ${filaEstado("🏦 Capital de los socios", capitalNegocio, { detalle: sociosGlobal.map(s => `${esc(s.nombre)} ${fmt(s.monto)}`).join(" + ") + ". Esto no se toca: es la base para medir si ganan o pierden." })}
      <div class="estado-sep">Lo que tiene tu negocio hoy:</div>
      ${filaEstado("📦 Mercancía en bodega", p.capitalStock, { detalle: "Lo que tienes en inventario, a lo que te costó." +
        (deudasEnMercancia ? ` Aquí adentro va incluido el material fiado sin registrar venta (te deben ${fmt(deudasEnMercancia)} por eso), por eso no se suma otra vez.` : "") })}
      ${filaEstado("🧾 Plata que te deben (fiados y préstamos)", c.afuera, { detalle: "Fiados registrados en Ventas y plata prestada de la caja. Aún no está en caja." })}
      ${filaEstado("💰 Plata en caja", c.caja, { cls: c.caja < 0 ? "neg" : "", detalle:
        `Ventas ${fmt(c.ventas)} − fiados y préstamos sin pagar ${fmt(c.afuera)} − compras pagadas de caja ${fmt(c.compras)} − gastos de caja ${fmt(c.gastos)}` +
        (c.partido ? ` − ya partido ${fmt(c.partido)}` : "") +
        (c.ajustes ? ` ${c.ajustes >= 0 ? "+" : "−"} ajustes al contar la caja ${fmt(Math.abs(c.ajustes))}` : "") + "." })}
      ${filaEstado("= Lo que vale tu negocio", valor, { cls: "total" })}
      ${filaEstado(gan >= 0 ? "📈 Ganancia sobre tu capital" : "📉 Pérdida sobre tu capital", gan, { cls: gan >= 0 ? "pos" : "neg",
        detalle: `Lo que vale tu negocio (${fmt(valor)}) − tu capital (${fmt(capitalNegocio)}).` })}
    </div>`;

    html += gan >= 0
      ? `<div class="msg-estado ok">✅ <strong>Vas GANANDO ${fmt(gan)} (+${pct}%).</strong> Si vendieras toda la mercancía a lo que te costó y te pagaran todo lo que te deben, tendrías ${fmt(gan)} más de lo que invertiste.</div>`
      : `<div class="msg-estado mal">⚠️ <strong>Vas PERDIENDO ${fmt(Math.abs(gan))} (${pct}%).</strong> Hoy tu negocio vale menos que lo que invertiste. Revisa gastos, precios de venta y lo que te deben.</div>`;
  }

  // ── 2. Resultado del período seleccionado ──
  html += `<h4 class="sub-titulo">2️⃣ ¿Cómo te fue del ${filtroDesde || "—"} al ${filtroHasta || "—"}?</h4>
    <div class="estado-tabla">
      ${filaEstado("💵 Total vendido", p.totalVentas)}
      ${filaEstado("➕ Ganancia en productos por unidad", p.gananciaContable, { detalle: "Precio de venta − lo que te costó cada producto (cemento, varillas, etc.)." })}
      ${p.ventasGranelPer || p.comprasGranelPer ? `
      ${filaEstado("➕ Ventas a granel", p.ventasGranelPer, { detalle: "Gravilla, arena, etc." })}
      ${filaEstado("➖ Cargamentos a granel comprados", -p.comprasGranelPer, { detalle: "Se resta completo el volco/camión que pagaste en estas fechas." })}` : ""}
      ${filaEstado("➖ Gastos", -p.totalGastos, { detalle: "Flete, arriendo, servicios, nómina…" })}
      ${filaEstado(p.ganancia >= 0 ? "= Ganaste en estas fechas" : "= Perdiste en estas fechas", p.ganancia, { cls: p.ganancia >= 0 ? "pos" : "neg" })}
    </div>`;
  if (p.ganancia >= 0) {
    html += `<div class="msg-estado ok">✅ En estas fechas el negocio dejó ${fmt(p.ganancia)} de ganancia.</div>`;
  } else if (p.comprasGranelPer > p.ventasGranelPer) {
    html += `<div class="msg-estado info">💡 Sale negativo porque en estas fechas pagaste ${fmt(p.comprasGranelPer)} en cargamentos a granel y de eso has vendido ${fmt(p.ventasGranelPer)}. No es plata perdida: está en el material que aún no vendes. Se recupera a medida que vendas.</div>`;
  } else {
    html += `<div class="msg-estado mal">⚠️ En estas fechas salió más de lo que entró (${fmt(p.ganancia)}). Revisa gastos y precios de venta.</div>`;
  }

  // ── 3. Alertas ──
  const alertas = [];
  const viejos = deudoresGlobal.filter(d => diasDesde(d.fecha) > 30);
  if (viejos.length) alertas.push(`<div class="msg-estado mal">⚠️ ${viejos.length} persona(s) llevan más de 30 días debiendo: <strong>${viejos.map(d => `${esc(d.nombre)} (${diasDesde(d.fecha)} días, ${fmt(d.monto)})`).join(", ")}</strong>. Toca cobrar.</div>`);
  if (capitalNegocio && totalDeudas > capitalNegocio * 0.25)
    alertas.push(`<div class="msg-estado mal">⚠️ Te deben ${fmt(totalDeudas)}, más del 25% de tu capital. Estás fiando mucho.</div>`);
  if (c.caja < 0)
    alertas.push(`<div class="msg-estado mal">⚠️ La caja da negativa (${fmt(c.caja)}): ha salido de caja más plata de la que ha entrado por ventas. Revisa que las compras pagadas con tu capital estén marcadas como “Capital Externo”.</div>`);
  if (alertas.length) html += `<h4 class="sub-titulo">3️⃣ Ojo con esto</h4>` + alertas.join("");

  container.innerHTML = html;
  ultimaCajaSistema = c.caja;
  renderCuadre();
  renderPartir();
}

// ===== CUADRE DE CAJA =====
let ultimaCajaSistema = 0;

function renderCuadre() {
  calcularPreviewCuadre();
  const cont = document.getElementById("listaCuadres"); if(!cont) return;
  if (!cuadresGlobal.length) { cont.innerHTML = '<p class="empty-txt">Aún no has cuadrado la caja.</p>'; return; }
  cont.innerHTML = cuadresGlobal.map(q => `
    <div class="mov-deuda">
      <span>${q.fecha} · Contaste ${fmt(q.cajaReal)} (sistema decía ${fmt(q.cajaSistema)})${q.nota ? " — " + esc(q.nota) : ""}</span>
      <span style="display:flex;gap:10px;align-items:center">
        <strong style="color:${q.diferencia >= 0 ? "var(--verde)" : "var(--rojo)"}">${q.diferencia >= 0 ? "Sobró " : "Faltó "}${fmt(Math.abs(q.diferencia))}</strong>
        <button class="btn-outline btn-sm" onclick="eliminarCuadre('${q.id}')">🗑️</button>
      </span>
    </div>`).join("");
}

window.calcularPreviewCuadre = function() {
  const el = document.getElementById("cuadrePreview"); if(!el) return;
  const v = document.getElementById("cuadreMonto")?.value.trim();
  if (!v) { el.innerHTML = `<div class="msg-estado info">💡 Ahora el sistema dice que en caja hay <strong>${fmt(ultimaCajaSistema)}</strong>.</div>`; return; }
  const real = parseMonto(v), dif = real - ultimaCajaSistema;
  el.innerHTML = dif === 0
    ? `<div class="msg-estado ok">✅ Cuadra exacto con el sistema (${fmt(ultimaCajaSistema)}). No hay diferencia.</div>`
    : dif > 0
      ? `<div class="msg-estado info">💡 El sistema dice ${fmt(ultimaCajaSistema)} y contaste ${fmt(real)}: <strong>sobran ${fmt(dif)}</strong>. Puede ser una venta o un abono que no se registró. Al cuadrar, la caja y la ganancia suben ${fmt(dif)}.</div>`
      : `<div class="msg-estado mal">⚠️ El sistema dice ${fmt(ultimaCajaSistema)} y contaste ${fmt(real)}: <strong>faltan ${fmt(-dif)}</strong>. Puede ser un gasto, una compra o un préstamo que no se registró. Al cuadrar, la caja y la ganancia bajan ${fmt(-dif)}.</div>`;
};

window.guardarCuadre = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede cuadrar la caja."); return; }
  const v = document.getElementById("cuadreMonto").value.trim();
  const fecha = document.getElementById("cuadreFecha").value;
  const nota  = document.getElementById("cuadreNota").value.trim();
  if (!v)     { alert("⚠️ Escribe cuánta plata contaste en la caja"); return; }
  if (!fecha) { alert("⚠️ Ingrese la fecha"); return; }
  const cajaReal = parseMonto(v), cajaSistema = ultimaCajaSistema, diferencia = cajaReal - cajaSistema;
  if (!confirm(`💰 La caja quedará en ${fmt(cajaReal)}.\nEl sistema decía ${fmt(cajaSistema)}: ${diferencia >= 0 ? "sobran" : "faltan"} ${fmt(Math.abs(diferencia))}.\n\n¿Confirmar?`)) return;
  try {
    await addDoc(collection(db, "CuadresCaja"), { fecha, cajaReal, cajaSistema, diferencia, nota, creadoEn: new Date().toISOString() });
    ["cuadreMonto","cuadreNota"].forEach(id => document.getElementById(id).value = "");
    document.getElementById("cuadreFecha").value = hoy();
  } catch(e) { alert("❌ Error: " + e.message); }
};

window.eliminarCuadre = async function(id) {
  if (!esAdmin || !confirm("⚠️ ¿Eliminar este cuadre? La caja vuelve a como estaba antes de él.")) return;
  try { await deleteDoc(doc(db, "CuadresCaja", id)); }
  catch(e) { alert("❌ " + e.message); }
};

// ===== PARTIR GANANCIAS =====
function renderPartir() {
  const cont = document.getElementById("partirResumen"); if(!cont) return;
  if (!estadoNegocio) {
    cont.innerHTML = `<div class="msg-estado info">💡 Define tu capital primero para saber cuánto puedes partir.</div>`;
  } else {
    const e = estadoNegocio;
    const nota = e.ganancia <= 0
      ? `<div class="msg-estado mal">⚠️ Ahora no hay ganancia para partir: cualquier cosa que saques sería del capital.</div>`
      : e.caja <= 0
        ? `<div class="msg-estado mal">⚠️ Hay ganancia, pero no hay plata en caja: está en mercancía o en lo que te deben. Cuando vendas o te paguen, podrás partir.</div>`
        : e.ganancia > e.caja
          ? `<div class="msg-estado info">💡 Tu ganancia es ${fmt(e.ganancia)}, pero en caja solo hay ${fmt(e.caja)}. El resto está en mercancía o en lo que te deben, por eso solo puedes partir lo que hay en caja.</div>`
          : "";
    cont.innerHTML = `<div class="estado-tabla">
      ${filaEstado("📈 Ganancia sobre tu capital", e.ganancia, { cls: e.ganancia >= 0 ? "pos" : "neg" })}
      ${filaEstado("💰 Plata en caja", e.caja, { cls: e.caja < 0 ? "neg" : "" })}
      ${filaEstado("✂️ Ya partido antes", particionesGlobal.reduce((s,p) => s + (p.monto||0), 0), { detalle: `${particionesGlobal.length} partición(es). Ya está descontado de la caja.` })}
      ${filaEstado("✅ Puedes partir hasta", e.disponible, { cls: "total" })}
    </div>${nota}`;
  }
  calcularPreviewParticion();
  renderParticiones();
}

window.calcularPreviewParticion = function() {
  const el = document.getElementById("partirPreview"); if(!el) return;
  const x = parseMonto(document.getElementById("partirMonto")?.value);
  if (!x || !estadoNegocio) { el.innerHTML = ""; return; }
  const e = estadoNegocio;
  if (x > e.disponible) {
    el.innerHTML = `<div class="msg-estado mal">⚠️ Te pasas por ${fmt(x - e.disponible)}. Solo puedes partir ${fmt(e.disponible)} sin tocar el capital.</div>`;
    return;
  }
  el.innerHTML = `<div class="msg-estado ok">
    Si partes <strong>${fmt(x)}</strong>:<br>
    • Te quedan <strong>${fmt(e.disponible - x)}</strong> que todavía podrías partir.<br>
    • La caja queda en <strong>${fmt(e.caja - x)}</strong>.<br>
    • La ganancia sobre el capital queda en <strong>${fmt(e.ganancia - x)}</strong>.<br>
    • El capital de <strong>${fmt(capitalNegocio)}</strong> sigue intacto.
    ${sociosGlobal.length > 1 ? `<br><br>Repartido según lo que aportó cada socio:<br>` +
      sociosGlobal.map(s => `• ${esc(s.nombre)} (${pctSocio(s)}%): <strong>${fmt(x * (s.monto||0) / capitalNegocio)}</strong>`).join("<br>") : ""}
  </div>`;
};

window.guardarParticion = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede partir ganancias."); return; }
  const monto = parseMonto(document.getElementById("partirMonto").value);
  const fecha = document.getElementById("partirFecha").value;
  const nota  = document.getElementById("partirNota").value.trim();
  if (!fecha)     { alert("⚠️ Ingrese la fecha"); return; }
  if (monto <= 0) { alert("⚠️ Ingrese cuánto vas a partir"); return; }
  if (!estadoNegocio) { alert("⚠️ Define tu capital primero."); return; }
  const e = estadoNegocio;
  if (monto > e.disponible) {
    if (!confirm(`⚠️ Solo puedes partir ${fmt(e.disponible)} sin tocar el capital.\nSi partes ${fmt(monto)} estarías tocando ${fmt(monto - e.disponible)} del capital o de plata que no hay en caja.\n\n¿Registrarlo de todas formas?`)) return;
  } else if (!confirm(`✂️ Vas a partir ${fmt(monto)}.\nTe quedarán ${fmt(e.disponible - monto)} disponibles para partir.\n\n¿Confirmar?`)) return;
  try {
    await addDoc(collection(db, "Particiones"), { fecha, monto, nota, creadoEn: new Date().toISOString() });
    ["partirMonto","partirNota"].forEach(id => document.getElementById(id).value = "");
    document.getElementById("partirFecha").value = hoy();
    calcularPreviewParticion();
  } catch(e) { alert("❌ Error: " + e.message); }
};

window.eliminarParticion = async function(id) {
  if (!esAdmin || !confirm("⚠️ ¿Eliminar esta partición? La plata vuelve a contar en la caja.")) return;
  try { await deleteDoc(doc(db, "Particiones", id)); }
  catch(e) { alert("❌ " + e.message); }
};

function renderParticiones() {
  const cont = document.getElementById("listaParticiones"); if(!cont) return;
  if (!particionesGlobal.length) { cont.innerHTML = '<p class="empty-txt">Aún no has partido ganancias.</p>'; return; }
  cont.innerHTML = particionesGlobal.map(p => `
    <div class="mov-deuda">
      <span>${p.fecha} · ✂️ ${p.nota ? esc(p.nota) : "Partición"}</span>
      <span style="display:flex;gap:10px;align-items:center">
        <strong>${fmt(p.monto)}</strong>
        <button class="btn-outline btn-sm" onclick="eliminarParticion('${p.id}')">🗑️</button>
      </span>
    </div>`).join("");
}

// ===== DEUDORES =====
const TIPOS_DEUDA = {
  venta:    "🧾 Fiado (venta registrada)",
  plata:    "💵 Plata prestada",
  material: "📦 Material (en la mercancía)"
};

window.cambiarTipoDeuda = async function(id, tipo) {
  try { await updateDoc(doc(db, "Deudores", id), { tipo }); }
  catch(e) { alert("❌ " + e.message); }
};

// Crea la deuda del cliente o le suma la venta fiada a la que ya tiene
async function anotarFiado(cliente, fecha, monto, nota, ventaId) {
  const existente = deudoresGlobal.find(d => d.tipo === "venta" && d.nombre.trim().toLowerCase() === cliente.toLowerCase());
  const mov = { fecha, tipo: existente ? "aumento" : "inicial", monto, nota, ventaId };
  if (existente) {
    await updateDoc(doc(db, "Deudores", existente.id), {
      monto: (existente.monto||0) + monto,
      movimientos: [...(existente.movimientos || []), mov]
    });
  } else {
    await addDoc(collection(db, "Deudores"), {
      nombre: cliente, fecha, monto, montoInicial: monto, tipo: "venta",
      movimientos: [mov], creadoEn: new Date().toISOString()
    });
  }
}

// ── Anotar lo que se llevó (convierte una deuda de material en fiado con ventas registradas) ──
function filaLlevoHtml() {
  return `<div class="llevo-fila">
    <select class="llevo-prod">
      <option value="">— Producto —</option>
      ${productosGlobal.map(p => `<option value="${p.id}">${esc(p.nombre)} (Stock: ${p.stock||0} ${esc(p.unidad)})</option>`).join("")}
    </select>
    <input type="number" class="llevo-cant" placeholder="Cantidad" min="0.01" step="0.01">
    <input type="text" class="llevo-precio" placeholder="Precio c/u" inputmode="numeric">
    <span class="llevo-sub">$0</span>
    <button class="btn-rojo btn-sm" title="Quitar" onclick="this.closest('.llevo-fila').remove(); calcularLlevo()">🗑️</button>
  </div>`;
}

function leerFilasLlevo() {
  return [...document.querySelectorAll("#llevoItems .llevo-fila")].map(f => {
    const prod     = productosGlobal.find(p => p.id === f.querySelector(".llevo-prod").value);
    const cantidad = parseFloat(f.querySelector(".llevo-cant").value) || 0;
    const precio   = parseMonto(f.querySelector(".llevo-precio").value);
    return { fila: f, prod, cantidad, precio, total: cantidad * precio };
  });
}

window.agregarFilaLlevo = function() {
  document.getElementById("llevoItems").insertAdjacentHTML("beforeend", filaLlevoHtml());
};

window.abrirLlevo = function(id) {
  const d = deudoresGlobal.find(x => x.id === id); if(!d) return;
  document.getElementById("llevoDeudaId").value = id;
  setText("llevoTitulo", `📦 Lo que se llevó ${d.nombre}`);
  setText("llevoDebe", fmt(d.monto));
  document.getElementById("llevoItems").innerHTML = filaLlevoHtml();
  calcularLlevo();
  document.getElementById("modalLlevo").style.display = "flex";
};

window.calcularLlevo = function() {
  const d = deudoresGlobal.find(x => x.id === document.getElementById("llevoDeudaId").value); if(!d) return;
  const filas = leerFilasLlevo();
  filas.forEach(r => r.fila.querySelector(".llevo-sub").textContent = fmt(r.total));
  const total = filas.reduce((s,r) => s + r.total, 0);
  setText("llevoTotal", fmt(total));
  const aviso = document.getElementById("llevoAviso");
  const dif = total - (d.monto||0);
  if (!total)        aviso.innerHTML = "";
  else if (dif === 0) aviso.innerHTML = `<div class="msg-estado ok">✅ Cuadra exacto con lo que debe.</div>`;
  else if (dif > 0)   aviso.innerHTML = `<div class="msg-estado info">💡 Lo que se llevó suma ${fmt(dif)} más de lo que debe ahora. Se anotará que <strong>ya abonó ${fmt(dif)}</strong> y esa plata se cuenta en la caja.</div>`;
  else                aviso.innerHTML = `<div class="msg-estado mal">⚠️ Faltan ${fmt(-dif)} para llegar a lo que debe. Agrega el producto que falta o ajusta los precios.</div>`;
};

window.guardarLlevo = async function() {
  const d = deudoresGlobal.find(x => x.id === document.getElementById("llevoDeudaId").value); if(!d) return;
  const filas = leerFilasLlevo().filter(r => r.prod || r.cantidad || r.precio);
  if (!filas.length) { alert("⚠️ Agrega al menos un producto"); return; }
  for (const r of filas) {
    if (!r.prod)         { alert("⚠️ Falta escoger un producto"); return; }
    if (r.cantidad <= 0) { alert(`⚠️ Falta la cantidad de ${r.prod.nombre}`); return; }
    if (r.precio <= 0)   { alert(`⚠️ Falta el precio de ${r.prod.nombre}`); return; }
  }
  const total = filas.reduce((s,r) => s + r.total, 0);
  const dif = total - (d.monto||0);
  if (dif < 0) { alert(`⚠️ Lo que se llevó (${fmt(total)}) no alcanza a lo que debe (${fmt(d.monto)}). Faltan ${fmt(-dif)}: agrega el producto que falta o ajusta los precios.`); return; }

  const sinStock = filas.filter(r => r.prod.tipoStock === "contable" && r.cantidad > (r.prod.stock||0));
  if (sinStock.length && !confirm(`⚠️ No alcanza el stock de: ${sinStock.map(r => `${r.prod.nombre} (hay ${r.prod.stock||0})`).join(", ")}.\n¿Registrar de todas formas?`)) return;
  if (!confirm(`📦 Se registrarán ${filas.length} producto(s) como venta fiada a ${d.nombre} por ${fmt(total)} y saldrán del inventario.` +
    (dif > 0 ? `\nSe anotará que ya abonó ${fmt(dif)}.` : "") + `\n\n¿Confirmar?`)) return;

  try {
    const movs = [];
    for (const r of filas) {
      const { id: ventaId } = await registrarVentaDoc(r.prod, {
        fecha: d.fecha, cliente: d.nombre, cantidad: r.cantidad, precio: r.precio,
        observacion: "Fiado anotado desde Deudas", fiado: true
      });
      movs.push({ fecha: d.fecha, tipo: "detalle", monto: r.total, nota: `${r.cantidad} ${r.prod.unidad} de ${r.prod.nombre}`, ventaId });
    }
    if (dif > 0) movs.push({ fecha: hoy(), tipo: "abono", monto: dif, nota: "Abonado antes de anotar lo que se llevó" });
    // El saldo no cambia: solo queda claro qué se llevó y la deuda pasa a ser fiado de venta
    await updateDoc(doc(db, "Deudores", d.id), { tipo: "venta", movimientos: [...(d.movimientos || []), ...movs] });
    cerrarModal("modalLlevo");
    alert(`✅ Listo. Lo que se llevó ${d.nombre} salió del inventario y su deuda de ${fmt(d.monto)} quedó como fiado.`);
  } catch(e) { alert("❌ Error: " + e.message); }
};

// Si se elimina una venta fiada, se le quita ese valor a la deuda del cliente
async function quitarFiado(ventaId) {
  const d = deudoresGlobal.find(x => (x.movimientos || []).some(m => m.ventaId === ventaId));
  if (!d) return;
  const mov = d.movimientos.find(m => m.ventaId === ventaId);
  const nuevoMonto = (d.monto||0) - (mov.monto||0);
  if (nuevoMonto <= 0) { await deleteDoc(doc(db, "Deudores", d.id)); return; }
  await updateDoc(doc(db, "Deudores", d.id), {
    monto: nuevoMonto,
    movimientos: d.movimientos.filter(m => m.ventaId !== ventaId)
  });
}
window.guardarDeudor = async function() {
  const nombre = document.getElementById("deudaNombre").value.trim();
  const fecha  = document.getElementById("deudaFecha").value;
  const monto  = parseMonto(document.getElementById("deudaMonto").value);
  const nota   = document.getElementById("deudaNota").value.trim();
  const tipo   = document.getElementById("deudaTipo").value;
  if (!nombre)   { alert("⚠️ Ingrese el nombre"); return; }
  if (!fecha)    { alert("⚠️ Ingrese la fecha"); return; }
  if (monto <= 0){ alert("⚠️ Ingrese el valor que debe"); return; }
  try {
    await addDoc(collection(db, "Deudores"), {
      nombre, fecha, monto, montoInicial: monto, tipo,
      movimientos: [{ fecha: hoy(), tipo: "inicial", monto, nota }],
      creadoEn: new Date().toISOString()
    });
    ["deudaNombre","deudaMonto","deudaNota"].forEach(id => document.getElementById(id).value = "");
    document.getElementById("deudaFecha").value = hoy();
  } catch(e) { alert("❌ Error: " + e.message); }
};

function renderDeudores() {
  const container = document.getElementById("listaDeudores"); if(!container) return;
  const total = deudoresGlobal.reduce((s,d) => s + (d.monto||0), 0);
  setText("deudaTotal", "Total que te deben: " + fmt(total));
  if (!deudoresGlobal.length) { container.innerHTML = '<p class="empty-txt">🎉 Nadie te debe nada.</p>'; return; }

  container.innerHTML = deudoresGlobal.map(d => {
    const dias = diasDesde(d.fecha);
    const nivel = dias > 30 ? "gasto-h" : "cobro-h";
    const diasTxt = dias === 0 ? "desde hoy" : dias === 1 ? "1 día debiendo" : `${dias} días debiendo`;
    const lblTipo = { inicial: "📌 Deuda inicial", aumento: "➕ Aumentó", abono: "➖ Abonó", detalle: "📦 Se llevó" };
    const signo   = { abono: "−", detalle: "" };
    const movs = (d.movimientos || []).slice().reverse().map(m => `
      <div class="mov-deuda ${m.tipo}">
        <span>${m.fecha} · ${lblTipo[m.tipo] || m.tipo}${m.nota ? " — " + esc(m.nota) : ""}</span>
        <strong>${signo[m.tipo] ?? "+"}${fmt(m.monto)}</strong>
      </div>`).join("");
    return `
    <div class="reg-card">
      <div class="reg-head ${nivel}">
        <div class="reg-head-left">
          <h4>👤 ${esc(d.nombre)} <span class="tag-deuda">${TIPOS_DEUDA[tipoDeuda(d)]}</span></h4>
          <p>Debe desde el ${d.fecha} · <strong>${diasTxt}</strong>${dias > 30 ? " ⚠️" : ""}</p>
        </div>
        <div class="reg-monto">${fmt(d.monto)}</div>
      </div>
      <div class="reg-body" style="flex-direction:column">${movs}</div>
      ${deudaEnMercancia(d) ? `<div class="aviso-tipo">📦 Esta deuda es de material que <strong>todavía está contado en la mercancía</strong>. Toca <strong>“📦 Anotar lo que se llevó”</strong> para sacarlo del inventario y dejar la cuenta exacta. Si fue plata prestada o la venta ya está registrada en Ventas, cámbiale el tipo en el selector.</div>` : ""}
      <div class="reg-actions" style="flex-wrap:wrap">
        ${deudaEnMercancia(d) ? `<button class="btn-verde btn-sm" onclick="abrirLlevo('${d.id}')">📦 Anotar lo que se llevó</button>` : ""}
        <select class="select-tipo-deuda" onchange="cambiarTipoDeuda('${d.id}', this.value)" title="Tipo de deuda">
          ${Object.entries(TIPOS_DEUDA).map(([k,v]) => `<option value="${k}" ${tipoDeuda(d) === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
        <button class="btn-naranja btn-sm" onclick="abrirMovDeuda('${d.id}','aumento')">➕ Aumentar deuda</button>
        <button class="btn-primary btn-sm" onclick="abrirMovDeuda('${d.id}','abono')">➖ Abonó</button>
        <button class="btn-verde btn-sm" onclick="marcarDeudaPagada('${d.id}')">✅ Pagó todo</button>
      </div>
      <small class="ayuda" style="padding:0 16px 10px;background:#f8f9fb">
        ${deudaEnMercancia(d) ? "📦 Anotar lo que se llevó: sacar del inventario lo que se llevó · " : ""}🔽 Tipo: de dónde es esta deuda ·
        ➕ Aumentar: le prestaste más plata · ➖ Abonó: pagó una parte (entra a caja) · ✅ Pagó todo: queda a paz y salvo y sale de la lista
      </small>
    </div>`;
  }).join("");
}

window.abrirMovDeuda = function(id, tipo) {
  const d = deudoresGlobal.find(x => x.id === id); if(!d) return;
  document.getElementById("movDeudaId").value   = id;
  document.getElementById("movDeudaTipo").value = tipo;
  document.getElementById("movDeudaMonto").value = "";
  document.getElementById("movDeudaNota").value  = "";
  setText("movDeudaTitulo", tipo === "aumento" ? `➕ Aumentar deuda de ${d.nombre}` : `➖ Abono de ${d.nombre}`);
  setText("movDeudaInfo", `Debe actualmente: ${fmt(d.monto)}`);
  document.getElementById("modalMovDeuda").style.display = "flex";
};

window.guardarMovDeuda = async function() {
  const id    = document.getElementById("movDeudaId").value;
  const tipo  = document.getElementById("movDeudaTipo").value;
  const monto = parseMonto(document.getElementById("movDeudaMonto").value);
  const nota  = document.getElementById("movDeudaNota").value.trim();
  const d = deudoresGlobal.find(x => x.id === id); if(!d) return;
  if (monto <= 0) { alert("⚠️ Ingrese el valor"); return; }

  if (tipo === "abono" && monto >= (d.monto||0)) {
    if (confirm(`Con este abono ${d.nombre} queda a paz y salvo. ¿Marcar como pagado y quitarlo de la lista?`)) {
      await deleteDoc(doc(db, "Deudores", id));
      cerrarModal("modalMovDeuda");
    }
    return;
  }

  const nuevoMonto = tipo === "aumento" ? (d.monto||0) + monto : (d.monto||0) - monto;
  try {
    await updateDoc(doc(db, "Deudores", id), {
      monto: nuevoMonto,
      movimientos: [...(d.movimientos || []), { fecha: hoy(), tipo, monto, nota }]
    });
    cerrarModal("modalMovDeuda");
  } catch(e) { alert("❌ " + e.message); }
};

window.marcarDeudaPagada = async function(id) {
  const d = deudoresGlobal.find(x => x.id === id); if(!d) return;
  if (!confirm(`✅ ¿${d.nombre} pagó los ${fmt(d.monto)}? Se quitará de la lista.`)) return;
  try {
    await deleteDoc(doc(db, "Deudores", id));
    if (deudaEnMercancia(d))
      alert(`💡 Esta deuda era de material sin venta registrada.\nPara que la cuenta quede exacta, registra ahora en Ventas (de contado) lo que se llevó ${d.nombre}: así el material sale del inventario y los ${fmt(d.monto)} entran a la caja.`);
  }
  catch(e) { alert("❌ " + e.message); }
};

// ===== BLOCK DE NOTAS =====
function montoOpcional(id) {
  const v = document.getElementById(id)?.value.trim();
  return v ? parseMonto(v) : null;
}

window.calcularDiferenciaNota = function() {
  const a = montoOpcional("notaApertura"), c = montoOpcional("notaCierre");
  const el = document.getElementById("notaDiferencia"); if(!el) return;
  if (a === null || c === null) { el.textContent = "—"; el.style.color = ""; return; }
  const d = c - a;
  el.textContent = (d >= 0 ? "+" : "−") + fmt(Math.abs(d));
  el.style.color = d >= 0 ? "var(--verde)" : "var(--rojo)";
};

window.guardarNota = async function() {
  const editId   = document.getElementById("notaEditId").value;
  const fecha    = document.getElementById("notaFecha").value;
  const apertura = montoOpcional("notaApertura");
  const cierre   = montoOpcional("notaCierre");
  const texto    = document.getElementById("notaTexto").value.trim();
  if (!fecha) { alert("⚠️ Ingrese la fecha"); return; }
  if (apertura === null && cierre === null && !texto) { alert("⚠️ Escribe algo en la nota"); return; }
  const data = { fecha, diaSemana: getDia(fecha), apertura, cierre, texto };
  try {
    if (editId) await updateDoc(doc(db, "Notas", editId), data);
    else        await addDoc(collection(db, "Notas"), { ...data, creadoEn: new Date().toISOString() });
    limpiarFormNota();
  } catch(e) { alert("❌ Error: " + e.message); }
};

window.limpiarFormNota = function() {
  ["notaEditId","notaApertura","notaCierre","notaTexto"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("notaFecha").value = hoy();
  document.getElementById("btnGuardarNota").textContent = "💾 Guardar nota";
  document.getElementById("btnCancelarNota").style.display = "none";
  calcularDiferenciaNota();
};

window.editarNota = function(id) {
  const n = notasGlobal.find(x => x.id === id); if(!n) return;
  document.getElementById("notaEditId").value   = id;
  document.getElementById("notaFecha").value    = n.fecha;
  document.getElementById("notaApertura").value = n.apertura != null ? n.apertura.toLocaleString("es-CO") : "";
  document.getElementById("notaCierre").value   = n.cierre   != null ? n.cierre.toLocaleString("es-CO")   : "";
  document.getElementById("notaTexto").value    = n.texto || "";
  document.getElementById("btnGuardarNota").textContent = "💾 Actualizar nota";
  document.getElementById("btnCancelarNota").style.display = "inline-block";
  calcularDiferenciaNota();
  document.getElementById("notaFecha").scrollIntoView({ behavior: "smooth", block: "center" });
};

window.eliminarNota = async function(id) {
  if (!confirm("⚠️ ¿Eliminar esta nota?")) return;
  try { await deleteDoc(doc(db, "Notas", id)); }
  catch(e) { alert("❌ " + e.message); }
};

function renderNotas() {
  const container = document.getElementById("listaNotas"); if(!container) return;
  if (!notasGlobal.length) { container.innerHTML = '<p class="empty-txt">Aún no hay notas.</p>'; return; }
  const data = [...notasGlobal].sort((a,b) => {
    if (b.fecha !== a.fecha) return b.fecha.localeCompare(a.fecha);
    return (b.creadoEn||"").localeCompare(a.creadoEn||"");
  });
  container.innerHTML = data.map(n => {
    const tieneDia = n.apertura != null && n.cierre != null;
    const dif = tieneDia ? n.cierre - n.apertura : 0;
    return `
    <div class="reg-card">
      <div class="reg-head nota-h">
        <div class="reg-head-left">
          <h4>📓 ${n.diaSemana||""}, ${n.fecha}</h4>
        </div>
        ${tieneDia ? `<div class="reg-monto">${dif >= 0 ? "▲ +" : "▼ −"}${fmt(Math.abs(dif))}</div>` : ""}
      </div>
      <div class="reg-body">
        ${n.apertura != null ? `<div class="reg-dato"><div class="reg-dato-lbl">🌅 Amaneció con</div><div class="reg-dato-val">${fmt(n.apertura)}</div></div>` : ""}
        ${n.cierre   != null ? `<div class="reg-dato"><div class="reg-dato-lbl">🌙 Terminó con</div><div class="reg-dato-val">${fmt(n.cierre)}</div></div>` : ""}
        ${n.texto ? `<div class="reg-dato full-col" style="flex-basis:100%"><div class="reg-dato-lbl">Apuntes</div><div class="nota-texto">${esc(n.texto)}</div></div>` : ""}
      </div>
      <div class="reg-actions">
        <button class="btn-outline btn-sm" onclick="editarNota('${n.id}')">✏️ Editar</button>
        <button class="btn-rojo btn-sm" onclick="eliminarNota('${n.id}')">🗑️ Eliminar</button>
      </div>
    </div>`;
  }).join("");
}

function renderTopProductos(ventasPer) {
  const container = document.getElementById("topProductos"); if(!container) return;
  const comprasPer = comprasGlobal.filter(c => enPeriodo(c.fecha));
  const agrup = {};

  ventasPer.forEach(v => {
    if (!agrup[v.productoNombre]) agrup[v.productoNombre] = {
      ventas: 0, ingresos: 0, ganancia: 0, cantidadVendida: 0,
      esGranel: v.tipoStock === "granel", huboCompraGranel: false
    };
    const d = agrup[v.productoNombre];
    d.ventas++;
    d.ingresos += (v.total || 0);
    d.cantidadVendida += (v.cantidad || 0);
    // Contable: la ganancia real ya quedó calculada al momento de la venta
    // (precio de venta − costo unitario promedio del producto), sin depender de
    // si hubo o no una compra registrada justo en este período.
    if (v.tipoStock !== "granel") d.ganancia += (v.gananciaVenta || 0);
  });

  // Granel: no hay costo unitario por producto, así que la ganancia sí depende del
  // balance del período (ventas del cargamento − lo pagado por ese cargamento).
  comprasPer.filter(c => c.tipoCompra === "granel").forEach(c => {
    if (agrup[c.productoNombre]) {
      agrup[c.productoNombre].ganancia -= (c.costoTotal || 0);
      agrup[c.productoNombre].huboCompraGranel = true;
    }
  });

  const lista = Object.entries(agrup).sort((a,b) => b[1].ingresos - a[1].ingresos).slice(0,6);
  if (!lista.length) { container.innerHTML = '<p class="empty-txt">Sin ventas en el período seleccionado.</p>'; return; }

  container.innerHTML = lista.map(([nombre, d], i) => {
    const gananciaColor = d.ganancia >= 0 ? '#27ae60' : '#e74c3c';
    const notaGranel = d.esGranel && !d.huboCompraGranel
      ? '<div style="font-size:0.72rem;color:#6b7c93;margin-top:2px">Sin compra de cargamento en este período — la ganancia mostrada es solo ingresos.</div>'
      : '';
    return `
    <div class="top-item" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div class="top-item-nombre">${i+1}. ${nombre}${d.esGranel ? ' <span style="font-size:0.7rem;background:#fff3cd;color:#7c5e00;border-radius:4px;padding:1px 6px;font-weight:600">granel</span>' : ''}</div>
        <span style="font-size:0.82rem;color:#6b7c93">${d.ventas} ventas${d.esGranel ? '' : ' · ' + d.cantidadVendida + ' unid.'}</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:0.85rem">
        <span>Ingresos: <strong>${fmt(d.ingresos)}</strong></span>
        <span style="font-weight:700;color:${gananciaColor}">${d.ganancia >= 0 ? '✅ ' : '⚠️ '}${fmt(d.ganancia)}</span>
      </div>
      ${notaGranel}
    </div>`;
  }).join("");
}

// ===== NAVEGACIÓN =====
window.mostrarSeccion = function(id) {
  document.querySelectorAll(".seccion").forEach(s => s.style.display = "none");
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
  const sec = document.getElementById("sec-" + id);
  if (sec) sec.style.display = "block";
  const btn = document.querySelector(`[data-section="${id}"]`);
  if (btn) btn.classList.add("active");
};

// ===== FORMATOS INPUTS =====
function aplicarFormateo(inputId, hiddenId) {
  const inp = document.getElementById(inputId); if(!inp) return;
  inp.addEventListener("input", function() {
    const n = parseMonto(this.value);
    this.value = n ? n.toLocaleString("es-CO") : "";
    const h = document.getElementById(hiddenId); if(h) h.value = n;
  });
}

// ===== INVENTARIO =====
window.mostrarFormProducto = () => {
  const f = document.getElementById("formNuevoProducto");
  if(f) f.style.display = f.style.display === "none" ? "block" : "none";
};
window.cancelarNuevoProducto = () => { document.getElementById("formNuevoProducto").style.display = "none"; };

window.guardarProducto = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede agregar productos."); return; }
  const nombre      = document.getElementById("prodNombre").value.trim();
  const categoria   = document.getElementById("prodCategoria").value;
  const unidad      = document.getElementById("prodUnidad").value;
  const tipoStock   = document.getElementById("prodTipoStock").value;
  const stockMin    = Number(document.getElementById("prodStockMin").value)||0;
  const descripcion = document.getElementById("prodDescripcion").value.trim();
  if (!nombre) { alert("⚠️ Ingrese el nombre del producto"); return; }
  if (!categoria) { alert("⚠️ Seleccione la categoría"); return; }
  try {
    await addDoc(collection(db,"Productos"), { nombre, categoria, unidad, tipoStock, stockMin, descripcion, stock:0, costoUnitario:0, creadoEn: new Date().toISOString() });
    alert("✅ Producto creado: " + nombre);
    cancelarNuevoProducto();
    ["prodNombre","prodDescripcion"].forEach(id=>document.getElementById(id).value="");
    document.getElementById("prodStockMin").value="0";
  } catch(e) { alert("❌ Error: "+e.message); }
};

function renderProductos() {
  const container = document.getElementById("listaProductos"); if(!container) return;
  let lista = [...productosGlobal];
  const buscar = document.getElementById("buscarProducto")?.value.toLowerCase()||"";
  const cat    = document.getElementById("filtroCategoria")?.value||"";
  if (buscar) lista = lista.filter(p => p.nombre.toLowerCase().includes(buscar));
  if (cat)    lista = lista.filter(p => p.categoria === cat);
  if (!lista.length) { container.innerHTML = '<p class="empty-txt">No hay productos que coincidan.</p>'; return; }

  container.innerHTML = lista.map(p => {
    const stock = p.stock || 0;
    const min   = p.stockMin || 0;
    let stockCls = "prod-stock-ok", stockLbl = "✅ OK";
    if (stock <= 0)   { stockCls = "prod-stock-low";  stockLbl = "⛔ Sin stock"; }
    else if (stock <= min) { stockCls = "prod-stock-warn"; stockLbl = "⚠️ Bajo"; }

    const tipoTag = p.tipoStock === "granel"
      ? '<span class="tag-granel">A granel</span>'
      : '<span class="tag-contable">Contable</span>';

    return `
    <div class="prod-card">
      <div class="prod-head">
        <div class="prod-nombre">${p.nombre} ${tipoTag}</div>
        <div class="prod-cat">${p.categoria} · ${p.unidad}</div>
      </div>
      <div class="prod-body">
        <div class="prod-fila"><span class="prod-lbl">Stock actual</span><span class="prod-val ${stockCls}">${stock} ${p.unidad} ${stockLbl}</span></div>
        <div class="prod-fila"><span class="prod-lbl">Mín. alerta</span><span class="prod-val">${min} ${p.unidad}</span></div>
        <div class="prod-fila"><span class="prod-lbl">Costo unitario</span><span class="prod-val">${fmt(p.costoUnitario||0)}</span></div>
        <div class="prod-fila"><span class="prod-lbl">Capital en stock</span><span class="prod-val">${fmt((p.stock||0)*(p.costoUnitario||0))}</span></div>
        ${p.descripcion ? `<div class="prod-fila"><span class="prod-lbl">Descripción</span><span class="prod-val">${p.descripcion}</span></div>` : ""}
      </div>
      ${esAdmin ? `
      <div class="prod-footer">
        <button class="btn-outline btn-sm" onclick="abrirEditarProducto('${p.id}')">✏️ Editar</button>
        <button class="btn-rojo btn-sm" onclick="eliminarProducto('${p.id}')">🗑️ Eliminar</button>
      </div>
      <small class="ayuda" style="padding:0 16px 10px;background:#f8f9fb">✏️ Editar: cambiar nombre o alerta, o corregir el stock después de contar · 🗑️ Eliminar: borra el producto</small>` : ""}
    </div>`;
  }).join("");
}

window.filtrarProductos = () => renderProductos();

window.abrirEditarProducto = async function(id) {
  const p = productosGlobal.find(x=>x.id===id); if(!p) return;
  document.getElementById("editProdId").value          = id;
  document.getElementById("editProdNombre").value      = p.nombre;
  document.getElementById("editProdCategoria").value   = p.categoria;
  document.getElementById("editProdStockMin").value    = p.stockMin||0;
  document.getElementById("editProdStockAjuste").value = "";
  document.getElementById("editProdDescripcion").value = p.descripcion||"";
  document.getElementById("modalEditarProducto").style.display = "flex";
};

window.guardarEdicionProducto = async function() {
  const id     = document.getElementById("editProdId").value;
  const nombre = document.getElementById("editProdNombre").value.trim();
  const cat    = document.getElementById("editProdCategoria").value;
  const min    = Number(document.getElementById("editProdStockMin").value)||0;
  const ajuste = document.getElementById("editProdStockAjuste").value;
  const desc   = document.getElementById("editProdDescripcion").value.trim();
  if (!nombre) { alert("⚠️ El nombre no puede quedar vacío"); return; }
  try {
    const upd = { nombre, categoria: cat, stockMin: min, descripcion: desc };
    if (ajuste !== "") upd.stock = parseFloat(ajuste);
    await updateDoc(doc(db,"Productos",id), upd);
    alert("✅ Producto actualizado");
    cerrarModal("modalEditarProducto");
  } catch(e) { alert("❌ Error: "+e.message); }
};

window.eliminarProducto = async function(id) {
  if (!esAdmin) return;
  if (!confirm("⚠️ ¿Eliminar este producto? Se perderá su historial de stock.")) return;
  await deleteDoc(doc(db,"Productos",id));
};

// ===== SELECTS PRODUCTOS =====
function poblarSelectsProductos() {
  ["ventaProducto","compraProducto"].forEach(sid => {
    const sel = document.getElementById(sid); if(!sel) return;
    const val = sel.value;
    sel.innerHTML = '<option value="">— Seleccione producto —</option>' +
      productosGlobal.map(p=>`<option value="${p.id}">${p.nombre} (Stock: ${p.stock||0} ${p.unidad})</option>`).join("");
    if (val) sel.value = val;
  });
}

// ===== VENTAS =====
window.cargarDatosProductoVenta = function() {
  const sel = document.getElementById("ventaProducto");
  const prod = productosGlobal.find(p=>p.id===sel.value);
  const info = document.getElementById("ventaStockInfo");
  if (prod && info) info.textContent = `Stock disponible: ${prod.stock||0} ${prod.unidad}`;
  calcularTotalVenta();
};

window.calcularTotalVenta = function() {
  const cant   = parseFloat(document.getElementById("ventaCantidad")?.value)||0;
  const precio = parseMonto(document.getElementById("ventaPrecio")?.value);
  const total  = cant * precio;
  document.getElementById("ventaTotal") && (document.getElementById("ventaTotal").textContent = fmt(total));
  // Actualizar hidden
  const h = document.getElementById("ventaPrecioValue"); if(h) h.value = precio;
};

window.guardarVenta = async function() {
  const fecha       = document.getElementById("ventaFecha").value;
  const cliente     = document.getElementById("ventaCliente").value.trim();
  const prodId      = document.getElementById("ventaProducto").value;
  const cantidad    = parseFloat(document.getElementById("ventaCantidad").value)||0;
  const precio      = parseMonto(document.getElementById("ventaPrecio").value);
  const observacion = document.getElementById("ventaObservacion").value.trim();
  const fiado       = document.querySelector("input[name='ventaPago']:checked")?.value === "fiado";

  if (!fecha)    { alert("⚠️ Ingrese la fecha"); return; }
  if (fiado && !cliente) { alert("⚠️ Para una venta fiada escribe el nombre del cliente"); return; }
  if (!prodId)   { alert("⚠️ Seleccione un producto"); return; }
  if (cantidad<=0){ alert("⚠️ Ingrese una cantidad válida"); return; }
  if (precio<=0)  { alert("⚠️ Ingrese el precio de venta"); return; }

  const prod = productosGlobal.find(p=>p.id===prodId);
  if (!prod) { alert("❌ Producto no encontrado"); return; }

  if (prod.tipoStock === "contable" && cantidad > (prod.stock||0)) {
    if (!confirm(`⚠️ El stock actual es ${prod.stock} ${prod.unidad}. ¿Deseas registrar la venta de todas formas?`)) return;
  }

  try {
    const { id: ventaId, total } = await registrarVentaDoc(prod, { fecha, cliente, cantidad, precio, observacion, fiado });
    if (fiado) await anotarFiado(cliente, fecha, total, `${cantidad} ${prod.unidad} de ${prod.nombre}`, ventaId);

    alert("✅ Venta registrada\n" + prod.nombre + " · " + fmt(total) + (fiado ? `\n🧾 Fiado: se anotó la deuda de ${cliente}` : ""));
    limpiarFormVenta();
  } catch(e) { alert("❌ Error: "+e.message); }
};

// Guarda la venta y descuenta el stock. No toca deudas: eso lo decide quien la llama.
async function registrarVentaDoc(prod, { fecha, cliente, cantidad, precio, observacion, fiado }) {
  const total = cantidad * precio;
  // Granel (gravilla, arena): NO tiene costo por unidad.
  // La ganancia real se ve en el balance del período (ventas granel - compras granel).
  // Contable (varillas, cemento): sí tiene costo unitario conocido.
  const esGranel = prod.tipoStock === "granel";
  const costoVenta    = esGranel ? 0 : cantidad * (prod.costoUnitario||0);
  const gananciaVenta = esGranel ? 0 : total - costoVenta; // granel: ganancia = 0 aquí, se calcula en el balance

  const ventaRef = await addDoc(collection(db,"Ventas"), {
    fecha, diaSemana: getDia(fecha), cliente, productoId: prod.id,
    productoNombre: prod.nombre, productoUnidad: prod.unidad, tipoStock: prod.tipoStock,
    cantidad, precioUnitario: precio, total, costoVenta, gananciaVenta,
    observacion, estado: fiado ? "fiado" : "pagado", fiado, creadoEn: new Date().toISOString()
  });

  // Reducir stock (se actualiza también en memoria por si el mismo producto viene dos veces seguidas)
  const nuevoStock = Math.max(0, (prod.stock||0) - cantidad);
  await updateDoc(doc(db,"Productos",prod.id), { stock: nuevoStock });
  prod.stock = nuevoStock;

  return { id: ventaRef.id, total };
}

function limpiarFormVenta() {
  ["ventaCliente","ventaObservacion"].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=""; });
  ["ventaProducto"].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=""; });
  ["ventaCantidad"].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=""; });
  ["ventaPrecio"].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=""; });
  document.getElementById("ventaTotal") && (document.getElementById("ventaTotal").textContent="$0");
  document.getElementById("ventaStockInfo") && (document.getElementById("ventaStockInfo").textContent="");
  document.getElementById("ventaFecha") && (document.getElementById("ventaFecha").value=hoy());
  const contado = document.querySelector("input[name='ventaPago'][value='contado']"); if(contado) contado.checked = true;
}

function renderVentas(lista) {
  const container = document.getElementById("listaVentas"); if(!container) return;
  let data = lista ? [...lista] : [...ventasGlobal];
  data.sort((a,b) => {
    if (b.fecha !== a.fecha) return b.fecha.localeCompare(a.fecha);
    return (b.creadoEn||"").localeCompare(a.creadoEn||"");
  });
  if (!data.length) { container.innerHTML='<p class="empty-txt">No hay ventas registradas.</p>'; return; }
  container.innerHTML = data.map(v => `
    <div class="reg-card">
      <div class="reg-head venta-h">
        <div class="reg-head-left">
          <h4>💰 ${v.productoNombre||"Venta"}${v.fiado ? ' <span class="tag-deuda">🧾 Fiado</span>' : ""}</h4>
          <p>${v.diaSemana||""}, ${v.fecha||""} ${v.cliente ? "· Cliente: "+v.cliente : ""}</p>
        </div>
        <div class="reg-monto">${fmt(v.total)}</div>
      </div>
      <div class="reg-body">
        <div class="reg-dato"><div class="reg-dato-lbl">Cantidad</div><div class="reg-dato-val">${v.cantidad} ${v.productoUnidad||""}</div></div>
        <div class="reg-dato"><div class="reg-dato-lbl">Precio unitario</div><div class="reg-dato-val">${fmt(v.precioUnitario)}</div></div>
        ${v.tipoStock !== "granel" ? `
        <div class="reg-dato"><div class="reg-dato-lbl">Costo</div><div class="reg-dato-val">${fmt(v.costoVenta||0)}</div></div>
        <div class="reg-dato"><div class="reg-dato-lbl">Ganancia</div><div class="reg-dato-val" style="color:var(--verde)">${fmt(v.gananciaVenta||0)}</div></div>
        ` : `<div class="reg-dato full-col"><div class="reg-dato-lbl" style="color:#7c5e00">🪣 Granel — la ganancia se ve en el balance del período (ventas vs. compras del volco)</div></div>`}
        ${v.observacion?`<div class="reg-dato full-col"><div class="reg-dato-lbl">Observación</div><div class="reg-dato-val">${v.observacion}</div></div>`:""}
      </div>
      ${esAdmin?`<div class="reg-actions">
        <button class="btn-outline btn-sm" onclick="abrirEditarVenta('${v.id}')">✏️ Editar</button>
        <button class="btn-rojo btn-sm" onclick="eliminarVenta('${v.id}','${v.productoId}',${v.cantidad||0})">🗑️ Eliminar</button>
        ${v.fiado ? "" : `<button class="btn-naranja btn-sm" onclick="pasarAFiado('${v.id}')">🧾 Pasar a fiado</button>`}
      </div>`:""}
    </div>`).join("");
}

window.filtrarVentas = function() {
  const desde = document.getElementById("ventaFiltroDesde")?.value;
  const hasta = document.getElementById("ventaFiltroHasta")?.value;
  let lista = [...ventasGlobal];
  if (desde) lista = lista.filter(v=>v.fecha>=desde);
  if (hasta) lista = lista.filter(v=>v.fecha<=hasta);
  lista.sort((a,b) => {
    if (b.fecha !== a.fecha) return b.fecha.localeCompare(a.fecha);
    return (b.creadoEn||"").localeCompare(a.creadoEn||"");
  });
  renderVentas(lista);
};

window.abrirEditarVenta = async function(id) {
  const v = ventasGlobal.find(x=>x.id===id); if(!v) return;
  document.getElementById("editVentaId").value          = id;
  document.getElementById("editVentaCliente").value     = v.cliente||"";
  document.getElementById("editVentaPrecio").value      = (v.precioUnitario||0).toLocaleString("es-CO");
  document.getElementById("editVentaPrecioValue").value = v.precioUnitario||0;
  document.getElementById("editVentaObservacion").value = v.observacion||"";
  document.getElementById("modalEditarVenta").style.display = "flex";
};

window.guardarEdicionVenta = async function() {
  const id     = document.getElementById("editVentaId").value;
  const cliente = document.getElementById("editVentaCliente").value.trim();
  const precio  = parseMonto(document.getElementById("editVentaPrecio").value);
  const obs     = document.getElementById("editVentaObservacion").value.trim();
  const v       = ventasGlobal.find(x=>x.id===id); if(!v) return;
  const total   = (v.cantidad||0)*precio;
  const prod    = productosGlobal.find(p=>p.id===v.productoId);
  const costo   = (v.cantidad||0)*(prod?.costoUnitario||0);
  try {
    await updateDoc(doc(db,"Ventas",id), { cliente, precioUnitario:precio, total, gananciaVenta:total-costo, observacion:obs });
    alert("✅ Venta actualizada");
    cerrarModal("modalEditarVenta");
  } catch(e) { alert("❌ "+e.message); }
};

window.eliminarVenta = async function(id, prodId, cantidad) {
  if (!esAdmin) return;
  const v = ventasGlobal.find(x=>x.id===id);
  if (!confirm("⚠️ ¿Eliminar esta venta? El stock se devolverá." + (v?.fiado ? "\nTambién se le quitará ese valor a la deuda del cliente." : ""))) return;
  try {
    await deleteDoc(doc(db,"Ventas",id));
    if (v?.fiado) await quitarFiado(id);
    if (prodId) {
      const prod = productosGlobal.find(p=>p.id===prodId);
      if (prod) await updateDoc(doc(db,"Productos",prodId), { stock: (prod.stock||0)+cantidad });
    }
    alert("✅ Venta eliminada y stock restaurado");
  } catch(e) { alert("❌ "+e.message); }
};

// Una venta registrada de contado que al final quedó debiendo
window.pasarAFiado = async function(ventaId) {
  const v = ventasGlobal.find(x=>x.id===ventaId); if(!v) return;
  const cliente = (prompt("👤 ¿Quién quedó debiendo esta venta? (escríbelo igual que en sus otros fiados)", v.cliente||"") || "").trim();
  if (!cliente) return;
  if (!confirm(`🧾 La venta de ${v.productoNombre} por ${fmt(v.total)} pasará a fiado de ${cliente}.\nSe sumará a su deuda y esa plata dejará de contarse en la caja hasta que pague.\n\n¿Confirmar?`)) return;
  try {
    await updateDoc(doc(db,"Ventas",ventaId), { fiado: true, estado: "fiado", cliente });
    await anotarFiado(cliente, v.fecha, v.total, `${v.cantidad} ${v.productoUnidad||""} de ${v.productoNombre}`, ventaId);
  } catch(e) { alert("❌ "+e.message); }
};

// ===== CUENTAS POR COBRAR =====
window.convertirACuentaCobrar = async function(ventaId) {
  const v = ventasGlobal.find(x=>x.id===ventaId); if(!v) return;
  const cliente = prompt("👤 Nombre del cliente:", v.cliente||"");
  if (cliente===null) return;
  const plazo = prompt("📅 Fecha de pago acordada:", hoy());
  if (plazo===null) return;
  try {
    await addDoc(collection(db,"CuentasCobrar"), {
      fecha: v.fecha, fechaPago: plazo, cliente: cliente||v.cliente||"Sin nombre",
      productoNombre: v.productoNombre, monto: v.total,
      observacion: "Venta del "+v.fecha, estado: "pendiente",
      ventaId, creadoEn: new Date().toISOString()
    });
    alert("✅ Cuenta por cobrar registrada para " + (cliente||"el cliente"));
  } catch(e) { alert("❌ "+e.message); }
};

// ===== COMPRAS =====
window.cargarUnidadCompra = function() {
  const sel  = document.getElementById("compraProducto");
  const prod = productosGlobal.find(p => p.id === sel.value);
  const info = document.getElementById("compraUnidadInfo");

  // Ocultar ambos bloques primero
  document.getElementById("bloqueContable").style.display = "none";
  document.getElementById("bloqueGranel").style.display   = "none";

  if (!prod) { if(info) info.textContent = ""; return; }

  if (info) info.textContent = `Stock actual: ${prod.stock||0} ${prod.unidad}`;

  if (prod.tipoStock === "granel") {
    document.getElementById("bloqueGranel").style.display = "block";
  } else {
    document.getElementById("bloqueContable").style.display = "block";
  }

  // Mostrar selector de fuente de dinero
  const bf = document.getElementById("bloqueFuente");
  if (bf) bf.style.display = "block";

  // Reset fuente selection
  document.querySelectorAll("input[name='fuenteDinero']").forEach(r => r.checked = false);
  const bm = document.getElementById("bloqueMixto"); if(bm) bm.style.display = "none";
  const fh = document.getElementById("fuenteHint"); if(fh) { fh.style.display="block"; fh.textContent="⚠️ Selecciona de dónde sale el dinero para esta compra"; }
};

// Fuente de dinero: mostrar/ocultar bloque mixto
window.actualizarFuente = function() {
  const val = document.querySelector("input[name='fuenteDinero']:checked")?.value;
  const bm = document.getElementById("bloqueMixto");
  if (bm) bm.style.display = val === "mixto" ? "block" : "none";
  const fh = document.getElementById("fuenteHint");
  if (fh) fh.style.display = val ? "none" : "block";
};

window.formatearMixto = function(inputId, hiddenSuffix) {
  const inp = document.getElementById(inputId); if(!inp) return;
  const n = parseMonto(inp.value);
  inp.value = n > 0 ? n.toLocaleString("es-CO") : inp.value;
  const h = document.getElementById(inputId + hiddenSuffix); if(h) h.value = n;
};

// Calcula el total cuando el admin escribe cantidad o precio unitario (modo contable)
window.calcularCostoUnitario = function() {
  const cant = parseFloat(document.getElementById("compraCantidad")?.value) || 0;
  const cu   = parseMonto(document.getElementById("compraCostoUnitarioInput")?.value) || 0;
  const total = cant * cu;
  const el = document.getElementById("compraTotalCalculado");
  if (el) el.textContent = fmt(total);
  const h = document.getElementById("compraCostoValue"); if(h) h.value = total;
};

// Formatea el campo de granel mientras escribe
window.formatearGranel = function() {
  const inp = document.getElementById("compraCostoGranel"); if(!inp) return;
  const n = parseMonto(inp.value);
  inp.value = n ? n.toLocaleString("es-CO") : "";
  const h = document.getElementById("compraCostoGranelValue"); if(h) h.value = n;
  const hc = document.getElementById("compraCostoValue"); if(hc) hc.value = n;
};

window.guardarCompra = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede registrar compras."); return; }

  const fecha     = document.getElementById("compraFecha").value;
  const proveedor = document.getElementById("compraProveedor").value.trim();
  const prodId    = document.getElementById("compraProducto").value;
  const obs       = document.getElementById("compraObservacion").value.trim();

  if (!fecha)  { alert("⚠️ Ingrese la fecha"); return; }
  if (!prodId) { alert("⚠️ Seleccione el producto"); return; }

  const prod = productosGlobal.find(p => p.id === prodId);
  if (!prod) { alert("❌ Producto no encontrado"); return; }

  let cantidad = 0, costoUnitario = 0, costoTotal = 0;

  if (prod.tipoStock === "granel") {
    // GRANEL: solo el total pagado, sin cantidad exacta
    costoTotal = parseMonto(document.getElementById("compraCostoGranel")?.value) ||
                 Number(document.getElementById("compraCostoGranelValue")?.value) || 0;
    if (costoTotal <= 0) { alert("⚠️ Ingrese lo que pagaste por este cargamento"); return; }
    cantidad     = 0;       // no aplica
    costoUnitario = 0;      // no aplica
  } else {
    // CONTABLE: cantidad × precio unitario
    cantidad      = parseFloat(document.getElementById("compraCantidad")?.value) || 0;
    costoUnitario = parseMonto(document.getElementById("compraCostoUnitarioInput")?.value) || 0;
    costoTotal    = cantidad * costoUnitario;

    if (cantidad <= 0)     { alert("⚠️ Ingrese la cantidad comprada"); return; }
    if (costoUnitario <= 0){ alert("⚠️ Ingrese el costo por unidad"); return; }
  }

  // Fuente de dinero
  const fuenteRad = document.querySelector("input[name='fuenteDinero']:checked");
  if (!fuenteRad) { alert("⚠️ Selecciona de dónde sale el dinero (Caja, Capital Externo o Mixto)"); return; }
  const fuenteDinero = fuenteRad.value;
  let montoDeCaja = 0, montoDeCapital = 0;
  if (fuenteDinero === "caja") {
    montoDeCaja = costoTotal;
  } else if (fuenteDinero === "capital") {
    montoDeCapital = costoTotal;
  } else {
    montoDeCaja    = Number(document.getElementById("fuenteMontoCaja_cajav")?.value) || 0;
    montoDeCapital = Number(document.getElementById("fuenteMontoCapital_capv")?.value) || 0;
    if (montoDeCaja <= 0 && montoDeCapital <= 0) { alert("⚠️ Ingresa los montos de Caja y/o Capital Externo"); return; }
  }

  try {
    // Guardar compra
    await addDoc(collection(db, "Compras"), {
      fecha, diaSemana: getDia(fecha), proveedor,
      productoId: prodId, productoNombre: prod.nombre, productoUnidad: prod.unidad,
      cantidad, costoUnitario, costoTotal,
      fuenteDinero, montoDeCaja, montoDeCapital,
      tipoCompra: prod.tipoStock === "granel" ? "granel" : "contable",
      observacion: obs, creadoEn: new Date().toISOString()
    });

    // Actualizar producto
    if (prod.tipoStock === "contable" && cantidad > 0) {
      const nuevoStock = (prod.stock || 0) + cantidad;
      // Promedio ponderado del costo
      const stockActual = prod.stock || 0;
      const costoActual = prod.costoUnitario || 0;
      const costoPromedio = stockActual > 0
        ? ((stockActual * costoActual) + costoTotal) / nuevoStock
        : costoUnitario;
      await updateDoc(doc(db, "Productos", prodId), { stock: nuevoStock, costoUnitario: costoPromedio });
      alert(`✅ Compra registrada\n📦 ${prod.nombre}\n🔢 +${cantidad} ${prod.unidad} · $${costoUnitario.toLocaleString("es-CO")} c/u\n💵 Total: ${fmt(costoTotal)}\n📊 Stock nuevo: ${nuevoStock}`);
    } else {
      // Granel: actualizar costo de referencia solamente
      await updateDoc(doc(db, "Productos", prodId), { ultimoCompraCosto: costoTotal });
      alert(`✅ Compra registrada\n🪣 ${prod.nombre} (granel)\n💵 Pagaste: ${fmt(costoTotal)}\n📈 La ganancia se verá conforme vayas vendiendo`);
    }

    limpiarFormCompra();
  } catch(e) { alert("❌ " + e.message); }
};

function limpiarFormCompra() {
  [["compraProveedor","compraObservacion","compraCantidad","compraCostoUnitarioInput","compraCostoGranel","fuenteMontoCaja","fuenteMontoCapital"]].flat().forEach(id => {
    const e = document.getElementById(id); if(e) e.value = "";
  });
  ["compraCostoValue","compraCostoGranelValue","fuenteMontoCaja_cajav","fuenteMontoCapital_capv"].forEach(id => {
    const e = document.getElementById(id); if(e) e.value = "";
  });
  document.querySelectorAll("input[name='fuenteDinero']").forEach(r => r.checked = false);
  const bm = document.getElementById("bloqueMixto"); if(bm) bm.style.display = "none";
  const bf = document.getElementById("bloqueFuente"); if(bf) bf.style.display = "none";
  const fh = document.getElementById("fuenteHint"); if(fh) { fh.style.display="block"; fh.textContent="⚠️ Selecciona de dónde sale el dinero para esta compra"; }
  const tc = document.getElementById("compraTotalCalculado"); if(tc) tc.textContent = "$0";
  document.getElementById("compraProducto") && (document.getElementById("compraProducto").value = "");
  document.getElementById("bloqueContable").style.display = "none";
  document.getElementById("bloqueGranel").style.display   = "none";
  document.getElementById("compraUnidadInfo") && (document.getElementById("compraUnidadInfo").textContent = "");
  document.getElementById("compraFecha") && (document.getElementById("compraFecha").value = hoy());
}

function renderCompras() {
  const container = document.getElementById("listaCompras"); if(!container) return;
  if (!comprasGlobal.length) { container.innerHTML='<p class="empty-txt">No hay compras registradas.</p>'; return; }
  const data = [...comprasGlobal].sort((a,b) => {
    if (b.fecha !== a.fecha) return b.fecha.localeCompare(a.fecha);
    return (b.creadoEn||"").localeCompare(a.creadoEn||"");
  });
  container.innerHTML = data.map(c => {
    const esGranel = c.tipoCompra === "granel" || !c.cantidad;
    return `
    <div class="reg-card">
      <div class="reg-head compra-h">
        <div class="reg-head-left">
          <h4>🛒 ${c.productoNombre||"Compra"} ${esGranel ? '<span style="font-size:0.72rem;background:#fff3cd;color:#7c5e00;border-radius:4px;padding:2px 6px;font-weight:600">GRANEL</span>' : ''}</h4>
          <p>${c.diaSemana||""}, ${c.fecha||""} ${c.proveedor ? "· "+c.proveedor : ""}</p>
        </div>
        <div class="reg-monto">${fmt(c.costoTotal)}</div>
      </div>
      <div class="reg-body">
        ${!esGranel ? `
          <div class="reg-dato"><div class="reg-dato-lbl">Cantidad</div><div class="reg-dato-val">${c.cantidad} ${c.productoUnidad||""}</div></div>
          <div class="reg-dato"><div class="reg-dato-lbl">Costo por unidad</div><div class="reg-dato-val">${fmt(c.costoUnitario)}</div></div>
          <div class="reg-dato"><div class="reg-dato-lbl">Total pagado</div><div class="reg-dato-val">${fmt(c.costoTotal)}</div></div>
        ` : `
          <div class="reg-dato"><div class="reg-dato-lbl">Total pagado</div><div class="reg-dato-val">${fmt(c.costoTotal)}</div></div>
          <div class="reg-dato"><div class="reg-dato-lbl">Tipo</div><div class="reg-dato-val">🪣 Cargamento granel</div></div>
        `}
        ${c.observacion ? `<div class="reg-dato"><div class="reg-dato-lbl">Observación</div><div class="reg-dato-val">${c.observacion}</div></div>` : ""}
        ${c.fuenteDinero ? (() => {
          const icons = {caja:"💰 Caja (ventas)", capital:"💼 Capital externo", mixto:`🔀 Mixto (Caja: ${fmt(c.montoDeCaja||0)} · Capital: ${fmt(c.montoDeCapital||0)})`};
          const colors = {caja:"#1e8449", capital:"#1a5276", mixto:"#6c3483"};
          return `<div class="reg-dato full-col"><div class="reg-dato-lbl">Fuente de dinero</div><div class="reg-dato-val" style="font-weight:700;color:${colors[c.fuenteDinero]||'#333'}">${icons[c.fuenteDinero]||c.fuenteDinero}</div></div>`;
        })() : `<div class="reg-dato full-col"><div class="reg-dato-lbl">Fuente de dinero</div><div class="reg-dato-val" style="color:#c0392b;font-size:0.82rem">⚠️ No registrada (compra antigua)</div></div>`}
      </div>
      ${esAdmin ? `<div class="reg-actions"><button class="btn-rojo btn-sm" onclick="eliminarCompra('${c.id}','${c.productoId}',${c.cantidad||0})">🗑️ Eliminar</button></div>` : ""}
    </div>`;
  }).join("");
}

window.eliminarCompra = async function(id, prodId, cantidad) {
  if (!esAdmin||!confirm("⚠️ ¿Eliminar esta compra? El stock se descontará.")) return;
  try {
    await deleteDoc(doc(db,"Compras",id));
    const prod = productosGlobal.find(p=>p.id===prodId);
    if (prod) await updateDoc(doc(db,"Productos",prodId), { stock: Math.max(0,(prod.stock||0)-cantidad) });
    alert("✅ Compra eliminada");
  } catch(e) { alert("❌ "+e.message); }
};

// ===== GASTOS =====
window.actualizarFuenteGasto = function() {
  const val = document.querySelector("input[name='gastoFuente']:checked")?.value;
  const bm  = document.getElementById("gastoBloqueMixto");
  const fh  = document.getElementById("gastoFuenteHint");
  if (bm) bm.style.display = val === "mixto" ? "block" : "none";
  if (fh) fh.style.display = val ? "none" : "block";
};

window.formatearMixtoGasto = function(inputId, hiddenSuffix) {
  const inp = document.getElementById(inputId); if (!inp) return;
  const n = parseMonto(inp.value);
  inp.value = n > 0 ? n.toLocaleString("es-CO") : inp.value;
  const h = document.getElementById(inputId + hiddenSuffix); if (h) h.value = n;
};

window.guardarGasto = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede registrar gastos."); return; }
  const fecha       = document.getElementById("gastoFecha").value;
  const categoria   = document.getElementById("gastoCategoria").value;
  const monto       = parseMonto(document.getElementById("gastoMonto").value);
  const descripcion = document.getElementById("gastoDescripcion").value.trim();

  if (!fecha)    { alert("⚠️ Ingrese la fecha"); return; }
  if (!categoria){ alert("⚠️ Seleccione la categoría"); return; }
  if (monto <= 0){ alert("⚠️ Ingrese el monto"); return; }

  // Fuente de dinero
  const fuenteRad = document.querySelector("input[name='gastoFuente']:checked");
  if (!fuenteRad) { alert("⚠️ Selecciona de dónde sale el dinero (Caja, Capital Propio o Mixto)"); return; }
  const fuenteDinero = fuenteRad.value;
  let montoDeCaja = 0, montoDeCapital = 0;
  if (fuenteDinero === "caja") {
    montoDeCaja = monto;
  } else if (fuenteDinero === "capital") {
    montoDeCapital = monto;
  } else {
    montoDeCaja    = Number(document.getElementById("gastoMontoCaja_gv")?.value)    || 0;
    montoDeCapital = Number(document.getElementById("gastoMontoCapital_gpv")?.value) || 0;
    if (montoDeCaja <= 0 && montoDeCapital <= 0) { alert("⚠️ Ingresa los montos de Caja y/o Capital Propio"); return; }
  }

  const iconFuente = { caja:"💰 Caja (ventas)", capital:"💼 Capital propio", mixto:`🔀 Mixto (Caja: ${fmt(montoDeCaja)} · Capital: ${fmt(montoDeCapital)})` };

  try {
    await addDoc(collection(db,"Gastos"), {
      fecha, diaSemana: getDia(fecha), categoria, monto, descripcion,
      fuenteDinero, montoDeCaja, montoDeCapital,
      creadoEn: new Date().toISOString()
    });
    alert(`✅ Gasto registrado: ${fmt(monto)}\n${iconFuente[fuenteDinero]}`);
    // Limpiar formulario
    ["gastoCategoria","gastoMonto","gastoDescripcion","gastoMontoCaja","gastoMontoCapital"].forEach(id => {
      const e = document.getElementById(id); if(e) e.value = "";
    });
    ["gastoMontoValue","gastoMontoCaja_gv","gastoMontoCapital_gpv"].forEach(id => {
      const e = document.getElementById(id); if(e) e.value = "";
    });
    document.querySelectorAll("input[name='gastoFuente']").forEach(r => r.checked = false);
    const bm = document.getElementById("gastoBloqueMixto"); if(bm) bm.style.display = "none";
    const fh = document.getElementById("gastoFuenteHint"); if(fh) fh.style.display = "block";
    document.getElementById("gastoFecha").value = hoy();
  } catch(e) { alert("❌ "+e.message); }
};

function renderGastos() {
  const container = document.getElementById("listaGastos"); if(!container) return;
  if (!gastosGlobal.length) { container.innerHTML='<p class="empty-txt">No hay gastos registrados.</p>'; return; }
  container.innerHTML = gastosGlobal.map(g => {
    const fuenteIcons = { caja:"💰 Caja (ventas)", capital:"💼 Capital propio", mixto:`🔀 Mixto (Caja: ${fmt(g.montoDeCaja||0)} · Capital: ${fmt(g.montoDeCapital||0)})` };
    const fuenteColors = { caja:"#1e8449", capital:"#1a5276", mixto:"#6c3483" };
    const fuenteHtml = g.fuenteDinero
      ? `<div class="reg-dato full-col"><div class="reg-dato-lbl">Fuente de dinero</div><div class="reg-dato-val" style="font-weight:700;color:${fuenteColors[g.fuenteDinero]||'#333'}">${fuenteIcons[g.fuenteDinero]||g.fuenteDinero}</div></div>`
      : `<div class="reg-dato full-col"><div class="reg-dato-lbl">Fuente de dinero</div><div class="reg-dato-val" style="color:#c0392b;font-size:0.82rem">⚠️ No registrada (gasto antiguo)</div></div>`;
    return `
    <div class="reg-card">
      <div class="reg-head gasto-h">
        <div class="reg-head-left">
          <h4>💸 ${g.categoria||"Gasto"}</h4>
          <p>${g.diaSemana||""}, ${g.fecha||""}</p>
        </div>
        <div class="reg-monto">${fmt(g.monto)}</div>
      </div>
      <div class="reg-body">
        ${g.descripcion?`<div class="reg-dato"><div class="reg-dato-lbl">Descripción</div><div class="reg-dato-val">${g.descripcion}</div></div>`:""}
        ${fuenteHtml}
      </div>
      ${esAdmin?`<div class="reg-actions"><button class="btn-rojo btn-sm" onclick="eliminarGasto('${g.id}')">🗑️ Eliminar</button></div>`:""}
    </div>`;
  }).join("");
}

window.eliminarGasto = async function(id) {
  if (!esAdmin||!confirm("⚠️ ¿Eliminar este gasto?")) return;
  await deleteDoc(doc(db,"Gastos",id));
};

// ===== INFORMES =====
window.generarInforme = function() {
  const desde = document.getElementById("informeDesde")?.value;
  const hasta = document.getElementById("informeHasta")?.value;
  if (!desde||!hasta) { alert("⚠️ Seleccione el rango de fechas"); return; }

  const ventas  = ventasGlobal.filter(v=>v.fecha>=desde&&v.fecha<=hasta);
  const compras = comprasGlobal.filter(c=>c.fecha>=desde&&c.fecha<=hasta);
  const gastos  = gastosGlobal.filter(g=>g.fecha>=desde&&g.fecha<=hasta);
  const cobros  = cobrosGlobal.filter(c=>c.fecha>=desde&&c.fecha<=hasta);

  const totVentas  = ventas.reduce((s,v)=>s+(v.total||0),0);
  const totCompras = compras.reduce((s,c)=>s+(c.costoTotal||0),0);
  const totGastos  = gastos.reduce((s,g)=>s+(g.monto||0),0);
  const totGanancia= totVentas - totCompras - totGastos;

  // Por producto
  const porProd = {};
  ventas.forEach(v=>{
    if(!porProd[v.productoNombre]) porProd[v.productoNombre]={ventas:0,ingresos:0,costo:0,ganancia:0,cantidad:0,esGranel:v.tipoStock==="granel"};
    porProd[v.productoNombre].ventas++;
    porProd[v.productoNombre].ingresos += v.total||0;
    porProd[v.productoNombre].cantidad += v.cantidad||0;
    // Contable: acumular costo y ganancia por venta
    if(v.tipoStock !== "granel"){
      porProd[v.productoNombre].costo    += v.costoVenta||0;
      porProd[v.productoNombre].ganancia += v.gananciaVenta||0;
    }
  });
  // Granel: restar lo que se pagó en compras del período a los ingresos
  compras.filter(c=>c.tipoCompra==="granel").forEach(c=>{
    if(porProd[c.productoNombre]){
      porProd[c.productoNombre].costo    += c.costoTotal||0;
      porProd[c.productoNombre].ganancia -= c.costoTotal||0;
    }
  });

  // Cobros pendientes
  const pendientes = cobrosGlobal.filter(c=>c.estado==="pendiente");
  const totPendiente = pendientes.reduce((s,c)=>s+(c.monto||0),0);

  const panel = document.getElementById("panelInforme");
  panel.style.display = "block";
  panel.innerHTML = `
    <div class="informe-seccion">
      <h3>📊 Resumen del Período: ${desde} al ${hasta}</h3>
      <div class="informe-resumen-grid">
        <div class="inf-res-box v"><div class="inf-res-lbl">Total Ventas</div><div class="inf-res-val">${fmt(totVentas)}</div></div>
        <div class="inf-res-box r"><div class="inf-res-lbl">Compras + Gastos</div><div class="inf-res-val">${fmt(totCompras+totGastos)}</div></div>
        <div class="inf-res-box ${totGanancia>=0?'a':'r'}"><div class="inf-res-lbl">Ganancia Neta</div><div class="inf-res-val">${fmt(totGanancia)}</div></div>
        <div class="inf-res-box n"><div class="inf-res-lbl">Cuentas Pendientes</div><div class="inf-res-val">${fmt(totPendiente)}</div></div>
      </div>
    </div>

    <div class="informe-seccion">
      <h3>📦 Ganancia por Producto</h3>
      <table class="informe-tabla">
        <tr><th>Producto</th><th>Ventas</th><th>Cantidad</th><th>Ingresos</th><th>Costo</th><th>Ganancia</th><th>% Margen</th></tr>
        ${Object.entries(porProd).sort((a,b)=>b[1].ganancia-a[1].ganancia).map(([nom,d])=>`
          <tr>
            <td><strong>${nom}</strong>${d.esGranel?' <span style="font-size:0.7rem;background:#fff3cd;color:#7c5e00;border-radius:3px;padding:1px 4px">granel</span>':''}</td>
            <td>${d.ventas}</td>
            <td>${d.cantidad.toFixed(2)}</td>
            <td>${fmt(d.ingresos)}</td>
            <td>${d.esGranel?'<span title="Compras del período">'+fmt(d.costo)+'</span>':fmt(d.costo)}</td>
            <td style="color:${d.ganancia>=0?'var(--verde)':'#e74c3c'};font-weight:800">${fmt(d.ganancia)}${d.esGranel&&d.ganancia<0?' ⚠️':''}</td>
            <td>${d.ingresos>0?((d.ganancia/d.ingresos)*100).toFixed(1):0}%</td>
          </tr>`).join("")}
        <tr class="total-row"><td><strong>TOTAL</strong></td><td>${ventas.length}</td><td>—</td><td>${fmt(totVentas)}</td><td>—</td><td>${fmt(totGanancia)}</td><td>—</td></tr>
      </table>
    </div>

    <div class="informe-seccion">
      <h3>💸 Gastos por Categoría</h3>
      <table class="informe-tabla">
        <tr><th>Categoría</th><th>Registros</th><th>Total</th></tr>
        ${Object.entries(gastos.reduce((acc,g)=>{acc[g.categoria]=(acc[g.categoria]||0)+g.monto;return acc},{}))
          .sort((a,b)=>b[1]-a[1])
          .map(([cat,tot])=>`<tr><td>${cat}</td><td>—</td><td>${fmt(tot)}</td></tr>`).join("")}
        <tr class="total-row"><td><strong>TOTAL GASTOS</strong></td><td>${gastos.length}</td><td>${fmt(totGastos)}</td></tr>
      </table>
    </div>

    <div class="informe-seccion">
      <h3>📋 Cuentas por Cobrar Pendientes</h3>
      <table class="informe-tabla">
        <tr><th>Cliente</th><th>Producto</th><th>Monto</th><th>Fecha pago</th><th>Estado</th>${esAdmin?"<th>Acción</th>":""}</tr>
        ${pendientes.length ? pendientes.map(c=>`
          <tr>
            <td>${c.cliente||"—"}</td>
            <td>${c.productoNombre||"—"}</td>
            <td>${fmt(c.monto)}</td>
            <td>${c.fechaPago||"—"}</td>
            <td><span class="pendiente-badge">PENDIENTE</span></td>
            ${esAdmin?`<td><button class="btn-verde btn-sm" onclick="marcarCobrado('${c.id}')">✅ Cobrado</button></td>`:""}
          </tr>`).join("") : '<tr><td colspan="6" style="text-align:center;color:#6b7c93">Sin cuentas pendientes</td></tr>'}
        ${pendientes.length?`<tr class="total-row"><td colspan="2"><strong>TOTAL PENDIENTE</strong></td><td>${fmt(totPendiente)}</td><td colspan="${esAdmin?3:2}">—</td></tr>`:""}
      </table>
    </div>
  `;
};

window.marcarCobrado = async function(id) {
  if (!confirm("¿Marcar como cobrado?")) return;
  await updateDoc(doc(db,"CuentasCobrar",id), { estado:"cobrado" });
  alert("✅ Marcado como cobrado");
  window.generarInforme();
};

// ===== MODALES =====
window.cerrarModal = function(id) { document.getElementById(id).style.display = "none"; };

// ===== UTILS =====
function setText(id,val) { const e=document.getElementById(id); if(e) e.textContent=val; }

// ===== INPUTS FORMATO =====
window.addEventListener("DOMContentLoaded", () => {
  aplicarFormateo("ventaPrecio", "ventaPrecioValue");
  aplicarFormateo("gastoMonto",  "gastoMontoValue");
  // Montos de socios: las filas se crean dinámicamente, así que se formatean por delegación
  document.getElementById("sociosEditor")?.addEventListener("input", e => {
    if (!e.target.classList.contains("socio-monto")) return;
    const n = parseMonto(e.target.value);
    e.target.value = n ? n.toLocaleString("es-CO") : "";
    totalSociosEditor();
  });
  // Filas de "lo que se llevó": también se crean dinámicamente
  const llevo = document.getElementById("llevoItems");
  llevo?.addEventListener("input", e => {
    if (e.target.classList.contains("llevo-precio")) {
      const n = parseMonto(e.target.value);
      e.target.value = n ? n.toLocaleString("es-CO") : "";
    }
    calcularLlevo();
  });
  llevo?.addEventListener("change", calcularLlevo);
  ["deudaMonto","movDeudaMonto","notaApertura","notaCierre","partirMonto"].forEach(id => aplicarFormateo(id, ""));
  document.getElementById("partirMonto")?.addEventListener("input", calcularPreviewParticion);
  aplicarFormateo("cuadreMonto", "");
  document.getElementById("cuadreMonto")?.addEventListener("input", calcularPreviewCuadre);
  document.getElementById("notaApertura")?.addEventListener("input", calcularDiferenciaNota);
  document.getElementById("notaCierre")?.addEventListener("input", calcularDiferenciaNota);
  // Formateo precio unitario compra contable
  const cuInp = document.getElementById("compraCostoUnitarioInput");
  if (cuInp) {
    cuInp.addEventListener("input", function() {
      const n = parseMonto(this.value);
      this.value = n ? n.toLocaleString("es-CO") : "";
      calcularCostoUnitario();
    });
  }
  document.getElementById("ventaPrecio")?.addEventListener("input", calcularTotalVenta);
  document.getElementById("ventaCantidad")?.addEventListener("input", calcularTotalVenta);
});

export { db, auth, ventasGlobal, comprasGlobal, gastosGlobal, productosGlobal, cobrosGlobal };