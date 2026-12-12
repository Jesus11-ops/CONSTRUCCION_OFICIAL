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
let cotizacionesGlobal = [];
let cuadresGlobal     = []; // conteos reales de la caja; cada uno guarda la diferencia con el sistema
let capitalNegocio  = null; // null = aún no definido; es la suma de lo aportado por los socios
let sociosGlobal    = [];   // [{ nombre, monto }]
let metasGlobal     = {};   // { gananciaDiaria, margenObjetivo }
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
  onSnapshot(doc(db, "Config", "metas"), snap => { metasGlobal = snap.exists() ? snap.data() : {}; actualizarResumen(); renderProductos(); calcularCarrito(); });
  onSnapshot(query(collection(db, "Cotizaciones"), orderBy("creadoEn","desc")), snap => { cotizacionesGlobal = snap.docs.map(d=>({id:d.id,...d.data()})); renderCotizaciones(); actualizarResumen(); });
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
  // Lo fiado no entró a la caja: solo cuentan las ventas de contado
  const ventasContadoPer = ventasPer.filter(v => !v.fiado).reduce((s,v) => s + (v.total||0), 0);
  const cajaSaldo        = ventasContadoPer - comprasDeCaja - gastosDeCaja;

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
      : "Ventas de contado − compras de caja − gastos de caja (fechas del filtro)";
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
  renderMiDia();
  renderPedido();
  poblarListaClientes();
  if (seccionActual === "analisis") renderAnalisis();
}

// Ganancia de un grupo de registros. Es la misma cuenta en Resumen, Informes y Análisis:
// contables = precio − costo de lo vendido; granel = ventas − cargamentos pagados; menos gastos.
function gananciaDe(ventas, compras, gastos) {
  const contable = ventas.filter(v => v.tipoStock !== "granel").reduce((s,v) => s + (v.gananciaVenta||0), 0);
  const granel   = ventas.filter(v => v.tipoStock === "granel").reduce((s,v) => s + (v.total||0), 0)
                 - compras.filter(c => c.tipoCompra === "granel").reduce((s,c) => s + (c.costoTotal||0), 0);
  return contable + granel - gastos.reduce((s,g) => s + (g.monto||0), 0);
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
  // "flujo" = lo que la caja tendría según los registros, sin contar la plata
  const flujo   = ventas - compras - gastos - partido - afuera;
  // Si ya se contó la caja, manda el ÚLTIMO conteo: lo contado + lo que entró y salió después.
  // Los conteos anteriores ya no influyen.
  const ult = ultimoCuadre();
  const desdeConteo = ult ? flujo - baseCuadre(ult) : 0;
  return { ventas, compras, gastos, partido, afuera, flujo, ult, desdeConteo, caja: ult ? ult.cajaReal + desdeConteo : flujo };
}

// ── Cuadres de caja: el último manda ──
function ultimoCuadre() { return cuadresGlobal[0] || null; } // el listener los trae del más nuevo al más viejo

// "flujo" que había en el momento del conteo. Los cuadres viejos no lo guardaban: se deduce
// de lo que el sistema decía en ese momento menos las diferencias de los cuadres anteriores.
function baseCuadre(q) {
  if (q.flujoBase != null) return q.flujoBase;
  const anteriores = cuadresGlobal.filter(x => (x.creadoEn||"") < (q.creadoEn||""));
  return (q.cajaSistema||0) - anteriores.reduce((s,x) => s + (x.diferencia||0), 0);
}

function esAntesDelCuadre(creadoEn) {
  const u = ultimoCuadre();
  return !!u && (creadoEn||"") < (u.creadoEn||"");
}

// Cuando se corrige algo que pasó ANTES del último conteo, la plata contada ya lo reflejaba:
// se mueve la base del conteo para que la caja de hoy no cambie.
async function compensarCuadre(d) {
  const u = ultimoCuadre(); if (!u) return;
  const df = (d.ventas||0) - (d.compras||0) - (d.gastos||0) - (d.partido||0) - (d.afuera||0);
  if (!df) return;
  const upd = { flujoBase: baseCuadre(u) + df };
  if (u.base) upd.base = Object.fromEntries(Object.entries(u.base).map(([k,v]) => [k, v + (d[k]||0)]));
  await updateDoc(doc(db, "CuadresCaja", u.id), upd);
}

// ── Listas largas: se ven las primeras y el resto se despliega con un botón ──
const listasAbiertas = new Set();
function listaPlegable(key, itemsHtml, visibles = 5, etiqueta = "más") {
  if (itemsHtml.length <= visibles) return itemsHtml.join("");
  const abierta = listasAbiertas.has(key);
  const resto = itemsHtml.length - visibles;
  return itemsHtml.slice(0, visibles).join("") +
    `<div class="plegado" ${abierta ? "" : "hidden"}>${itemsHtml.slice(visibles).join("")}</div>
     <button class="btn-ver-mas" data-txt="▼ Ver ${resto} ${etiqueta}" onclick="togglePlegable(this,'${key}')">${abierta ? "▲ Ver menos" : `▼ Ver ${resto} ${etiqueta}`}</button>`;
}
window.togglePlegable = function(btn, key) {
  const div = btn.previousElementSibling;
  div.hidden = !div.hidden;
  if (div.hidden) listasAbiertas.delete(key); else listasAbiertas.add(key);
  btn.textContent = div.hidden ? btn.dataset.txt : "▲ Ver menos";
};

// Tipos de deuda: "venta" (fiado registrado en Ventas), "plata" (préstamo de caja),
// "material" (fiado sin registrar venta: el material sigue contado en el inventario).
// Las deudas anteriores a esta separación no tienen tipo y se tratan como "material".
function tipoDeuda(d) { return d.tipo || "material"; }
function deudaEnMercancia(d) { return tipoDeuda(d) === "material"; }

// txt: para mostrar algo que no es plata (porcentajes, días, conteos)
function filaEstado(lbl, valor, { cls = "", detalle = "", txt = null } = {}) {
  return `<div class="estado-fila ${cls}">
    <div><div class="estado-lbl">${lbl}</div>${detalle ? `<div class="estado-det">${detalle}</div>` : ""}</div>
    <div class="estado-val">${txt ?? fmt(valor)}</div>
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
      ${filaEstado("💰 Plata en caja", c.caja, { cls: c.caja < 0 ? "neg" : "", detalle: c.ult
        ? `Contaste ${fmt(c.ult.cajaReal)} el ${c.ult.fecha} ${c.desdeConteo >= 0 ? "+" : "−"} ${fmt(Math.abs(c.desdeConteo))} que ${c.desdeConteo >= 0 ? "entró" : "salió"} después (ventas, abonos, compras, gastos…). Detalle en “💰 Cuadre de caja”.`
        : `Ventas ${fmt(c.ventas)} − fiados y préstamos sin pagar ${fmt(c.afuera)} − compras pagadas de caja ${fmt(c.compras)} − gastos de caja ${fmt(c.gastos)}` +
          (c.partido ? ` − ya partido ${fmt(c.partido)}` : "") + ". Cuenta la caja en “💰 Cuadre de caja” para que sea exacta." })}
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
  ultimaCaja = c;
  ultimaCajaSistema = c.caja;
  renderCuadre();
  renderPartir();
}

// ===== CUADRE DE CAJA =====
let ultimaCajaSistema = 0;
let ultimaCaja = null;

function renderCuadre() {
  calcularPreviewCuadre();
  const actual = document.getElementById("cuadreActual");
  const c = ultimaCaja;
  if (actual && c) {
    if (!c.ult) {
      actual.innerHTML = `<div class="msg-estado info">💡 Todavía no has contado la caja. Ahora el sistema calcula que hay <strong>${fmt(c.caja)}</strong> según lo registrado. Cuéntala y escríbela abajo para que quede exacta.</div>`;
    } else {
      const b = c.ult.base;
      const dAfuera = b ? c.afuera - b.afuera : 0;
      actual.innerHTML = `<div class="estado-tabla">
        ${filaEstado(`🧮 Último conteo (${c.ult.fecha})`, c.ult.cajaReal, { detalle: "La plata que contaste. Los conteos anteriores ya no cuentan." })}
        <div class="estado-sep">Lo que ha entrado y salido después del conteo:</div>
        ${b ? `
          ${filaEstado("➕ Ventas", c.ventas - b.ventas, { detalle: "De contado y fiadas." })}
          ${filaEstado(dAfuera >= 0 ? "➖ Lo vendido fiado o prestado (aún no lo pagan)" : "➕ Abonos y pagos de deudas", -dAfuera)}
          ${filaEstado("➖ Compras pagadas de caja", -(c.compras - b.compras))}
          ${filaEstado("➖ Gastos pagados de caja", -(c.gastos - b.gastos))}
          ${c.partido - b.partido ? filaEstado("➖ Ganancias partidas", -(c.partido - b.partido)) : ""}`
        : filaEstado("± Movimientos registrados", c.desdeConteo, { detalle: "Ventas, abonos, compras y gastos registrados después de este conteo." })}
        ${filaEstado("= Debería haber en caja ahora", c.caja, { cls: "total" })}
      </div>
      <button class="btn-outline btn-sm" style="margin-bottom:10px" onclick="eliminarCuadre('${c.ult.id}')">↩️ Borrar este último conteo (si fue un error)</button>`;
    }
  }
  const cont = document.getElementById("listaCuadres"); if(!cont) return;
  const anteriores = cuadresGlobal.slice(1);
  if (!anteriores.length) { cont.innerHTML = '<p class="empty-txt">No hay conteos anteriores.</p>'; return; }
  cont.innerHTML = listaPlegable("cuadres", anteriores.map(q => `
    <div class="mov-deuda">
      <span>${q.fecha} · Contaste ${fmt(q.cajaReal)} (sistema decía ${fmt(q.cajaSistema)})${q.nota ? " — " + esc(q.nota) : ""}</span>
      <span style="display:flex;gap:10px;align-items:center">
        <strong style="color:${q.diferencia >= 0 ? "var(--verde)" : "var(--rojo)"}">${q.diferencia >= 0 ? "Sobró " : "Faltó "}${fmt(Math.abs(q.diferencia))}</strong>
        <button class="btn-outline btn-sm" onclick="eliminarCuadre('${q.id}')">🗑️</button>
      </span>
    </div>`), 0, "conteos anteriores");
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
  if (!confirm(`💰 La caja quedará en ${fmt(cajaReal)}.\nEl sistema decía ${fmt(cajaSistema)}: ${diferencia >= 0 ? "sobran" : "faltan"} ${fmt(Math.abs(diferencia))}.\nDesde ahora se cuenta a partir de este conteo; los anteriores ya no influyen.\n\n¿Confirmar?`)) return;
  try {
    await crearCuadre({ fecha, cajaReal, nota });
    ["cuadreMonto","cuadreNota"].forEach(id => document.getElementById(id).value = "");
    document.getElementById("cuadreFecha").value = hoy();
  } catch(e) { alert("❌ Error: " + e.message); }
};

// Guarda un conteo de caja. tipo: "conteo" (cuadre suelto), "apertura" o "cierre" del día.
// Guarda la "base" del sistema en ese momento para que la caja siga desde aquí.
async function crearCuadre({ fecha, cajaReal, nota = "", tipo = "conteo" }) {
  const c = ultimaCaja, cajaSistema = ultimaCajaSistema;
  await addDoc(collection(db, "CuadresCaja"), {
    fecha, cajaReal, cajaSistema, diferencia: cajaReal - cajaSistema, nota, tipo,
    flujoBase: c.flujo,
    base: { ventas: c.ventas, compras: c.compras, gastos: c.gastos, partido: c.partido, afuera: c.afuera },
    creadoEn: new Date().toISOString()
  });
}

window.eliminarCuadre = async function(id) {
  if (!esAdmin || !confirm("⚠️ ¿Eliminar este conteo?\nSi es el último, la caja vuelve a calcularse desde el conteo anterior.")) return;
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
  const p = particionesGlobal.find(x => x.id === id);
  try {
    await deleteDoc(doc(db, "Particiones", id));
    if (p && esAntesDelCuadre(p.creadoEn)) await compensarCuadre({ partido: -(p.monto||0) });
  }
  catch(e) { alert("❌ " + e.message); }
};

function renderParticiones() {
  const cont = document.getElementById("listaParticiones"); if(!cont) return;
  if (!particionesGlobal.length) { cont.innerHTML = '<p class="empty-txt">Aún no has partido ganancias.</p>'; return; }
  cont.innerHTML = listaPlegable("particiones", particionesGlobal.map(p => `
    <div class="mov-deuda">
      <span>${p.fecha} · ✂️ ${p.nota ? esc(p.nota) : "Partición"}</span>
      <span style="display:flex;gap:10px;align-items:center">
        <strong>${fmt(p.monto)}</strong>
        <button class="btn-outline btn-sm" onclick="eliminarParticion('${p.id}')">🗑️</button>
      </span>
    </div>`), 3, "particiones más");
}

// ===== DEUDORES =====
const TIPOS_DEUDA = {
  venta:    "🧾 Fiado (venta registrada)",
  plata:    "💵 Plata prestada",
  material: "📦 Material (en la mercancía)"
};

// Cuánto de una deuda cuenta como plata "afuera" (las de material ya están en la mercancía)
function deudaAfuera(d, tipo = tipoDeuda(d)) { return tipo === "material" ? 0 : (d.monto||0); }

window.cambiarTipoDeuda = async function(id, tipo) {
  const d = deudoresGlobal.find(x => x.id === id); if(!d) return;
  try {
    await updateDoc(doc(db, "Deudores", id), { tipo });
    // Es una corrección de algo que ya pasó: no debe mover la caja ya contada
    await compensarCuadre({ afuera: deudaAfuera(d, tipo) - deudaAfuera(d) });
  }
  catch(e) { alert("❌ " + e.message); }
};

// Crea la deuda del cliente o le suma la venta fiada a la que ya tiene
async function anotarFiado(cliente, fecha, monto, nota, ventaId) {
  await anotarFiadoVarios(cliente, fecha, [{ monto, nota, ventaId }]);
}

// Varios productos de una misma factura fiada: una sola escritura en la deuda del cliente
async function anotarFiadoVarios(cliente, fecha, items, telefono = "") {
  const existente = deudoresGlobal.find(d => d.tipo === "venta" && d.nombre.trim().toLowerCase() === cliente.trim().toLowerCase());
  const suma = items.reduce((s,i) => s + (i.monto||0), 0);
  const movs = items.map((i, k) => ({ fecha, tipo: existente || k > 0 ? "aumento" : "inicial", monto: i.monto, nota: i.nota, ventaId: i.ventaId }));
  if (existente) {
    const upd = { monto: (existente.monto||0) + suma, movimientos: [...(existente.movimientos || []), ...movs] };
    if (telefono && !existente.telefono) upd.telefono = telefono;
    await updateDoc(doc(db, "Deudores", existente.id), upd);
  } else {
    await addDoc(collection(db, "Deudores"), {
      nombre: cliente, fecha, monto: suma, montoInicial: suma, tipo: "venta", telefono,
      movimientos: movs, creadoEn: new Date().toISOString()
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
    // Lo que se llevó es del pasado: si ya se contó la caja, esa plata ya estaba reflejada
    await compensarCuadre({ ventas: total, afuera: d.monto||0 });
    cerrarModal("modalLlevo");
    alert(`✅ Listo. Lo que se llevó ${d.nombre} salió del inventario y su deuda de ${fmt(d.monto)} quedó como fiado.`);
  } catch(e) { alert("❌ Error: " + e.message); }
};

// Si se elimina una venta fiada, se le quita ese valor a la deuda del cliente.
// Devuelve cuánto bajó la plata "afuera".
async function quitarFiado(ventaId) {
  const d = deudoresGlobal.find(x => (x.movimientos || []).some(m => m.ventaId === ventaId));
  if (!d) return 0;
  const mov = d.movimientos.find(m => m.ventaId === ventaId);
  const nuevoMonto = (d.monto||0) - (mov.monto||0);
  const baja = deudaAfuera(d) - deudaAfuera({ ...d, monto: Math.max(0, nuevoMonto) });
  if (nuevoMonto <= 0) { await deleteDoc(doc(db, "Deudores", d.id)); return baja; }
  await updateDoc(doc(db, "Deudores", d.id), {
    monto: nuevoMonto,
    movimientos: d.movimientos.filter(m => m.ventaId !== ventaId)
  });
  return baja;
}

// Si se cambia el precio de una venta fiada, la deuda cambia igual. Devuelve cuánto subió la plata "afuera".
async function ajustarFiado(ventaId, diferencia) {
  const d = deudoresGlobal.find(x => (x.movimientos || []).some(m => m.ventaId === ventaId));
  if (!d || !diferencia) return 0;
  await updateDoc(doc(db, "Deudores", d.id), {
    monto: (d.monto||0) + diferencia,
    movimientos: d.movimientos.map(m => m.ventaId === ventaId ? { ...m, monto: (m.monto||0) + diferencia } : m)
  });
  return deudaEnMercancia(d) ? 0 : diferencia;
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
  // Antigüedad de la cartera: mientras más vieja la deuda, más difícil cobrarla
  const edades = [["🟢 1 a 15 días", 0, 15, "verde"], ["🟡 16 a 30 días", 16, 30, "amarillo"], ["🟠 31 a 60 días", 31, 60, "naranja"], ["🔴 Más de 60 días", 61, 1e9, "rojo"]]
    .map(([lbl, a, b, cls]) => { const ds = deudoresGlobal.filter(d => { const x = diasDesde(d.fecha); return x >= a && x <= b; }); return { lbl, cls, n: ds.length, monto: ds.reduce((s,d) => s + (d.monto||0), 0) }; });
  const ed = document.getElementById("deudaEdades");
  if (ed) ed.innerHTML = total ? edades.map(e => `<div class="edad ${e.cls}"><div class="edad-lbl">${e.lbl}</div><div class="edad-val">${fmt(e.monto)}</div><div class="edad-n">${e.n} persona(s)</div></div>`).join("") +
    `<small class="ayuda" style="grid-column:1/-1">Hace cuánto te deben. Las deudas de más de 60 días son las más difíciles de cobrar: empieza por ahí. Con <strong>📲 Cobrar</strong> le mandas un mensaje amable por WhatsApp.</small>` : "";
  if (!deudoresGlobal.length) { container.innerHTML = '<p class="empty-txt">🎉 Nadie te debe nada.</p>'; return; }

  container.innerHTML = listaPlegable("deudores", deudoresGlobal.map(d => {
    const dias = diasDesde(d.fecha);
    const nivel = dias > 30 ? "gasto-h" : "cobro-h";
    const diasTxt = dias === 0 ? "desde hoy" : dias === 1 ? "1 día debiendo" : `${dias} días debiendo`;
    const lblTipo = { inicial: "📌 Deuda inicial", aumento: "➕ Aumentó", abono: "➖ Abonó", detalle: "📦 Se llevó" };
    const signo   = { abono: "−", detalle: "" };
    const movs = listaPlegable(`mov-${d.id}`, (d.movimientos || []).slice().reverse().map(m => `
      <div class="mov-deuda ${m.tipo}">
        <span>${m.fecha} · ${lblTipo[m.tipo] || m.tipo}${m.nota ? " — " + esc(m.nota) : ""}</span>
        <strong>${signo[m.tipo] ?? "+"}${fmt(m.monto)}</strong>
      </div>`), 3, "movimientos más");
    return `
    <div class="reg-card">
      <div class="reg-head ${nivel}">
        <div class="reg-head-left">
          <h4>👤 ${esc(d.nombre)} <span class="tag-deuda">${TIPOS_DEUDA[tipoDeuda(d)]}</span>${d.telefono ? ` <span class="tag-deuda">📱 ${esc(d.telefono)}</span>` : ""}</h4>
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
        <button class="btn-outline btn-sm" onclick="cobrarWhatsApp('${d.id}')">📲 Cobrar por WhatsApp</button>
      </div>
      <small class="ayuda" style="padding:0 16px 10px;background:#f8f9fb">
        ${deudaEnMercancia(d) ? "📦 Anotar lo que se llevó: sacar del inventario lo que se llevó · " : ""}🔽 Tipo: de dónde es esta deuda ·
        ➕ Aumentar: le prestaste más plata · ➖ Abonó: pagó una parte (entra a caja) · ✅ Pagó todo: queda a paz y salvo y sale de la lista
      </small>
    </div>`;
  }), 10, "personas más");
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
window.guardarNota = async function() {
  const editId   = document.getElementById("notaEditId").value;
  const fecha    = document.getElementById("notaFecha").value;
  const texto    = document.getElementById("notaTexto").value.trim();
  if (!fecha) { alert("⚠️ Ingrese la fecha"); return; }
  if (!texto) { alert("⚠️ Escribe algo en el apunte"); return; }
  // Las notas viejas pueden tener apertura/cierre: al editarlas se conservan
  const data = { fecha, diaSemana: getDia(fecha), texto };
  try {
    if (editId) await updateDoc(doc(db, "Notas", editId), data);
    else        await addDoc(collection(db, "Notas"), { ...data, creadoEn: new Date().toISOString() });
    limpiarFormNota();
  } catch(e) { alert("❌ Error: " + e.message); }
};

window.limpiarFormNota = function() {
  ["notaEditId","notaTexto"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("notaFecha").value = hoy();
  document.getElementById("btnGuardarNota").textContent = "💾 Guardar nota";
  document.getElementById("btnCancelarNota").style.display = "none";
};

window.editarNota = function(id) {
  const n = notasGlobal.find(x => x.id === id); if(!n) return;
  document.getElementById("notaEditId").value   = id;
  document.getElementById("notaFecha").value    = n.fecha;
  document.getElementById("notaTexto").value    = n.texto || "";
  document.getElementById("btnGuardarNota").textContent = "💾 Actualizar nota";
  document.getElementById("btnCancelarNota").style.display = "inline-block";
  document.getElementById("notaFecha").scrollIntoView({ behavior: "smooth", block: "center" });
};

window.eliminarNota = async function(id) {
  if (!confirm("⚠️ ¿Eliminar esta nota?")) return;
  try { await deleteDoc(doc(db, "Notas", id)); }
  catch(e) { alert("❌ " + e.message); }
};

function renderNotas() {
  renderApuntesHoy();
  const container = document.getElementById("listaNotas"); if(!container) return;
  if (!notasGlobal.length) { container.innerHTML = '<p class="empty-txt">Aún no hay notas.</p>'; return; }
  const data = [...notasGlobal].sort((a,b) => {
    if (b.fecha !== a.fecha) return b.fecha.localeCompare(a.fecha);
    return (b.creadoEn||"").localeCompare(a.creadoEn||"");
  });
  container.innerHTML = listaPlegable("notas", data.map(n => {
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
  }), 3, "notas más");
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

// ===== ANÁLISIS =====
function sumarDias(f, n) {
  const [a,m,d] = f.split("-").map(Number);
  return new Date(Date.UTC(a, m-1, d + n)).toISOString().slice(0,10);
}
const MESES = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];

// Período actual y el anterior del mismo largo, para comparar justo
function rangosAnalisis(tipo) {
  const h = hoy();
  if (tipo === "semana") {
    return { desde: sumarDias(h,-6), hasta: h, antDesde: sumarDias(h,-13), antHasta: sumarDias(h,-7),
             txt: "los últimos 7 días", txtAnt: "los 7 días anteriores" };
  }
  if (tipo === "trimestre") {
    return { desde: sumarDias(h,-89), hasta: h, antDesde: sumarDias(h,-179), antHasta: sumarDias(h,-90),
             txt: "los últimos 3 meses", txtAnt: "los 3 meses anteriores" };
  }
  // Mes: del 1 a hoy, contra los mismos días del mes pasado
  const [a,m,d] = h.split("-").map(Number);
  const am = m === 1 ? a-1 : a, mm = m === 1 ? 12 : m-1;
  const diasMesAnt = new Date(Date.UTC(am, mm, 0)).getUTCDate();
  const p2 = n => String(n).padStart(2,"0");
  return { desde: `${a}-${p2(m)}-01`, hasta: h,
           antDesde: `${am}-${p2(mm)}-01`, antHasta: `${am}-${p2(mm)}-${p2(Math.min(d, diasMesAnt))}`,
           txt: `este mes (1 al ${d} de ${MESES[m-1]})`, txtAnt: `los mismos días del mes pasado (1 al ${Math.min(d, diasMesAnt)} de ${MESES[mm-1]})` };
}

function metricas(desde, hasta) {
  const en = f => f >= desde && f <= hasta;
  const ventas  = ventasGlobal.filter(v => en(v.fecha));
  const compras = comprasGlobal.filter(c => en(c.fecha));
  const gastos  = gastosGlobal.filter(g => en(g.fecha));
  const total   = ventas.reduce((s,v) => s + (v.total||0), 0);
  const fiado   = ventas.filter(v => v.fiado).reduce((s,v) => s + (v.total||0), 0);
  const cont    = ventas.filter(v => v.tipoStock !== "granel");
  const vCont   = cont.reduce((s,v) => s + (v.total||0), 0);
  return {
    ventas, compras, gastos, total, fiado,
    margen: vCont ? cont.reduce((s,v) => s + (v.gananciaVenta||0), 0) / vCont * 100 : 0,
    n: ventas.length,
    ganancia: gananciaDe(ventas, compras, gastos),
    gastosTotal: gastos.reduce((s,g) => s + (g.monto||0), 0),
    promedio: ventas.length ? total / ventas.length : 0,
    pctFiado: total ? fiado / total * 100 : 0
  };
}

// Tarjeta "antes vs ahora". mejorSiBaja: para gastos y fiado, bajar es bueno.
function tarjetaComparar(lbl, act, ant, { mejorSiBaja = false, esPct = false, esNum = false, ayuda = "", antLbl = "Antes" } = {}) {
  const f = v => esPct ? v.toFixed(1) + "%" : esNum ? String(Math.round(v)) : fmt(v);
  let cambio = 0, estado = "igual";
  // Un porcentaje se compara en puntos (de 5% a 8% son 3 puntos), lo demás en % de cambio
  if (esPct) cambio = act - ant;
  else if (ant !== 0) cambio = (act - ant) / Math.abs(ant) * 100;
  else if (act !== 0) cambio = 100;
  if (Math.abs(cambio) >= (esPct ? 1 : 3)) estado = (cambio > 0) !== mejorSiBaja ? "mejor" : "peor";
  const flecha = cambio > 0 ? "▲" : cambio < 0 ? "▼" : "＝";
  const cuanto = esPct ? `${Math.abs(cambio).toFixed(1)} puntos` : Math.abs(cambio) > 300 ? "mucho" : `${Math.abs(cambio).toFixed(0)}%`;
  return { estado, lbl, cambio, html: `
    <div class="cmp-card ${estado}">
      <div class="cmp-lbl">${lbl}</div>
      <div class="cmp-val">${f(act)}</div>
      <div class="cmp-ant">${antLbl}: ${f(ant)}</div>
      <div class="cmp-cambio">${flecha} ${cuanto} ${estado === "mejor" ? "· mejoró" : estado === "peor" ? "· empeoró" : "· igual"}</div>
      ${ayuda ? `<div class="cmp-ayuda">${ayuda}</div>` : ""}
    </div>` };
}

function barraFila(lbl, valor, max, { sub = "", color = "var(--azul)", txt = null } = {}) {
  const ancho = max > 0 ? Math.max(2, Math.abs(valor) / max * 100) : 0;
  return `<div class="barra-fila">
    <div class="barra-top"><span class="barra-lbl">${lbl}</span><strong style="color:${valor < 0 ? "var(--rojo)" : "inherit"}">${txt ?? fmt(valor)}</strong></div>
    <div class="barra-track"><div class="barra-fill" style="width:${ancho}%;background:${valor < 0 ? "var(--rojo-cl)" : color}"></div></div>
    ${sub ? `<div class="barra-sub">${sub}</div>` : ""}
  </div>`;
}

// Agrupa ventas por producto
function porProducto(ventas) {
  const g = {};
  ventas.forEach(v => {
    const k = v.productoNombre || "—";
    g[k] ??= { nombre: k, unidad: v.productoUnidad || "", total: 0, cantidad: 0, n: 0, ganancia: 0, esGranel: v.tipoStock === "granel" };
    g[k].total += v.total || 0; g[k].cantidad += v.cantidad || 0; g[k].n++;
    if (v.tipoStock !== "granel") g[k].ganancia += v.gananciaVenta || 0;
  });
  return Object.values(g);
}

window.renderAnalisis = function() {
  if (!document.getElementById("sec-analisis")) return;
  const r = rangosAnalisis(document.getElementById("anaPeriodo")?.value || "mes");
  const A = metricas(r.desde, r.hasta), B = metricas(r.antDesde, r.antHasta);
  setText("anaEtiqueta", `Comparando ${r.txt} contra ${r.txtAnt}.`);

  // ── Comparación ──
  const cmps = [
    tarjetaComparar("💵 Ventas", A.total, B.total, { ayuda: "Todo lo vendido, contado y fiado." }),
    tarjetaComparar("📈 Ganancia neta", A.ganancia, B.ganancia, { ayuda: "Lo que dejó lo vendido menos los gastos." }),
    tarjetaComparar("📊 Margen", A.margen, B.margen, { esPct: true, ayuda: "De cada $100 vendidos, cuánto queda. En ferreterías suele ser 25–35%." }),
    tarjetaComparar("🧾 Número de ventas", A.n, B.n, { esNum: true, ayuda: "Cuántas ventas registraste." }),
    tarjetaComparar("🛍️ Venta promedio", A.promedio, B.promedio, { ayuda: "Cuánto deja cada venta en promedio." }),
    tarjetaComparar("💸 Gastos", A.gastosTotal, B.gastosTotal, { mejorSiBaja: true, ayuda: "Si bajan, mejor." }),
    tarjetaComparar("🤝 Vendido fiado", A.pctFiado, B.pctFiado, { mejorSiBaja: true, esPct: true, ayuda: "Qué parte de las ventas se fió. Si baja, mejor." })
  ];
  document.getElementById("anaComparacion").innerHTML = cmps.map(c => c.html).join("");

  // ── Últimos 6 meses ──
  const h = hoy(); const [ya, ym] = h.split("-").map(Number);
  const meses = [];
  for (let i = 5; i >= 0; i--) {
    let y = ya, m = ym - i; while (m < 1) { m += 12; y--; }
    const k = `${y}-${String(m).padStart(2,"0")}`;
    const fin = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mt = metricas(`${k}-01`, `${k}-${String(fin).padStart(2,"0")}`);
    meses.push({ lbl: `${MESES[m-1]} ${y}${i === 0 ? " (en curso)" : ""}`, ventas: mt.total, ganancia: mt.ganancia });
  }
  const maxV = Math.max(...meses.map(x => x.ventas), 1), maxG = Math.max(...meses.map(x => Math.abs(x.ganancia)), 1);
  document.getElementById("anaMeses").innerHTML = `
    <div class="dos-columnas" style="gap:20px">
      <div><h4 class="sub-titulo">💵 Ventas por mes</h4>${meses.map(x => barraFila(x.lbl, x.ventas, maxV, { color: "var(--verde)" })).join("")}</div>
      <div><h4 class="sub-titulo">📈 Ganancia por mes</h4>${meses.map(x => barraFila(x.lbl, x.ganancia, maxG)).join("")}</div>
    </div>`;
  // Tendencia: los 3 meses completos más recientes
  const [m1, m2, m3] = [meses[2], meses[3], meses[4]];
  const tendencia = m3.ganancia > m2.ganancia && m2.ganancia > m1.ganancia ? "sube"
                  : m3.ganancia < m2.ganancia && m2.ganancia < m1.ganancia ? "baja" : "mixta";

  // ── Lo que más se vende y lo que más deja ──
  const prods = porProducto(A.ventas);
  const topV = [...prods].sort((a,b) => b.total - a.total).slice(0,10);
  const maxTV = topV[0]?.total || 1;
  document.getElementById("anaTopVentas").innerHTML = topV.length
    ? topV.map((p,i) => barraFila(`${i+1}. ${esc(p.nombre)}`, p.total, maxTV, { color: "var(--verde)",
        sub: `${+p.cantidad.toFixed(2)} ${esc(p.unidad)} · ${p.n} venta(s)${p.esGranel ? " · granel" : ""}` })).join("")
    : '<p class="empty-txt">Sin ventas en estas fechas.</p>';

  const contables = prods.filter(p => !p.esGranel);
  const topG = [...contables].sort((a,b) => b.ganancia - a.ganancia).slice(0,10);
  const maxTG = Math.max(...topG.map(p => Math.abs(p.ganancia)), 1);
  const margen = p => p.total ? p.ganancia / p.total * 100 : 0;
  const bajoMargen = contables.filter(p => p.total > 0 && margen(p) < 10).sort((a,b) => margen(a) - margen(b)).slice(0,5);
  document.getElementById("anaTopGanancia").innerHTML = (topG.length
    ? topG.map((p,i) => barraFila(`${i+1}. ${esc(p.nombre)}`, p.ganancia, maxTG, { color: "var(--naranja)",
        sub: `Margen ${margen(p).toFixed(1)}% · vendiste ${fmt(p.total)}` })).join("")
    : '<p class="empty-txt">Sin ventas de productos por unidad en estas fechas.</p>') +
    (bajoMargen.length ? `<div class="msg-estado mal" style="margin-top:10px">⚠️ <strong>Dejan muy poco (menos del 10%):</strong> ${bajoMargen.map(p => `${esc(p.nombre)} (${margen(p).toFixed(1)}%)`).join(", ")}. Revisa el precio de venta o lo que te cuestan.</div>` : "") +
    `<small class="ayuda" style="margin-top:8px">Los productos a granel no salen aquí porque su ganancia se ve en el balance del volco (ventas − lo que pagaste por el cargamento).</small>`;

  // ── Reponer pronto: a este ritmo de venta, ¿para cuántos días alcanza? ──
  const reponer = calcReponer(10).slice(0,10);
  document.getElementById("anaReponer").innerHTML = reponer.length
    ? reponer.map(x => `<div class="mov-deuda">
        <span><strong>${esc(x.p.nombre)}</strong><br><small class="estado-det">Quedan ${x.p.stock||0} ${esc(x.p.unidad)} · vendes ~${x.ritmo < 1 ? x.ritmo.toFixed(1) : Math.round(x.ritmo)} al día</small></span>
        <strong style="color:${x.dias <= 3 ? "var(--rojo)" : "var(--naranja)"}">${x.dias < 1 ? "¡Se acaba ya!" : `Alcanza ~${Math.round(x.dias)} día(s)`}</strong>
      </div>`).join("")
    : '<p class="empty-txt">✅ Nada se está por acabar al ritmo que vendes.</p>';

  // ── Plata quieta: mercancía que no se mueve ──
  const { quietos, total: totQuieta } = calcQuieta();
  document.getElementById("anaQuieta").innerHTML = quietos.length
    ? `<div class="msg-estado info">💡 Tienes <strong>${fmt(totQuieta)}</strong> en ${quietos.length} producto(s) que no se han vendido en 45 días. Es plata parada: puedes hacer promoción o comprar menos de eso.</div>` +
      listaPlegable("quietos", quietos.map(x => `<div class="mov-deuda"><span>${esc(x.p.nombre)} <small class="estado-det">(${x.p.stock} ${esc(x.p.unidad)})</small></span><strong>${fmt(x.plata)}</strong></div>`), 8, "productos más")
    : '<p class="empty-txt">✅ Toda la mercancía se ha movido en los últimos 45 días.</p>';

  // ── Qué días se vende más (últimas 8 semanas) ──
  const hace56 = sumarDias(h, -55);
  const DIAS = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
  const porDia = Object.fromEntries(DIAS.map(d => [d, 0]));
  ventasGlobal.filter(v => v.fecha >= hace56).forEach(v => { const d = getDia(v.fecha); porDia[d] = (porDia[d]||0) + (v.total||0); });
  const maxD = Math.max(...Object.values(porDia), 1);
  const mejorDia = DIAS.reduce((a,b) => porDia[b] > porDia[a] ? b : a);
  document.getElementById("anaDias").innerHTML = DIAS.map(d => barraFila(d, porDia[d] / 8, maxD / 8, { color: d === mejorDia ? "var(--naranja)" : "var(--azul)" })).join("") +
    `<small class="ayuda" style="margin-top:6px">Promedio vendido cada día de la semana en las últimas 8 semanas. El que más vende sale en naranja: ese día conviene tener buen surtido.</small>`;

  // ── Gastos por categoría ──
  const catA = {}, catB = {};
  A.gastos.forEach(g => catA[g.categoria] = (catA[g.categoria]||0) + (g.monto||0));
  B.gastos.forEach(g => catB[g.categoria] = (catB[g.categoria]||0) + (g.monto||0));
  const cats = [...new Set([...Object.keys(catA), ...Object.keys(catB)])].sort((a,b) => (catA[b]||0) - (catA[a]||0));
  const maxC = Math.max(...cats.map(k => catA[k]||0), 1);
  document.getElementById("anaGastos").innerHTML = cats.length
    ? cats.map(k => {
        const a = catA[k]||0, b = catB[k]||0;
        const sub = b ? `Antes: ${fmt(b)} · ${a > b ? `▲ subió ${fmt(a-b)}` : a < b ? `▼ bajó ${fmt(b-a)}` : "igual"}` : "Antes: $0";
        return barraFila(esc(k), a, maxC, { color: "var(--rojo-cl)", sub });
      }).join("")
    : '<p class="empty-txt">Sin gastos en estas fechas.</p>';

  // ── Punto de equilibrio y proyección del mes ──
  const cd = costoDiario();
  const v90 = metricas(sumarDias(h, -89), h);
  const margenReal = v90.total ? (v90.ganancia + v90.gastosTotal) / v90.total * 100 : 0; // margen bruto de todo lo vendido
  const [, mesN, diaN] = h.split("-").map(Number);
  const diasMes = new Date(Date.UTC(ya, mesN, 0)).getUTCDate();
  const mesAct = metricas(`${h.slice(0,7)}-01`, h);
  const proyVentas = mesAct.total / diaN * diasMes;
  const equilibrioMes = margenReal > 0 ? cd * 30 / (margenReal / 100) : 0;
  const mesPasado = meses[4];
  document.getElementById("anaEquilibrio").innerHTML = `<div class="estado-tabla">
      ${filaEstado("💸 Tus gastos al mes", cd * 30, { detalle: "Promedio de los últimos 90 días." })}
      ${filaEstado("📊 Tu margen real", 0, { txt: `${margenReal.toFixed(1)}%`, detalle: "De cada $100 vendidos, lo que te queda antes de gastos (últimos 90 días)." })}
      ${filaEstado("⚖️ Punto de equilibrio: tienes que vender al mes", equilibrioMes, { cls: "total", detalle: `≈ ${fmt(equilibrioMes / 30)} al día. Por debajo de eso, el mes da pérdida.` })}
      ${filaEstado("🔮 Si sigues a este ritmo, este mes venderás", proyVentas, { cls: proyVentas >= equilibrioMes ? "pos" : "neg", detalle: `Llevas ${fmt(mesAct.total)} en ${diaN} días. El mes pasado vendiste ${fmt(mesPasado.ventas)}.` })}
    </div>
    ${equilibrioMes ? (proyVentas >= equilibrioMes
      ? `<div class="msg-estado ok">✅ A este ritmo cubres los gastos del mes y te quedan unos <strong>${fmt((proyVentas - equilibrioMes) * margenReal / 100)}</strong> de ganancia.</div>`
      : `<div class="msg-estado mal">⚠️ A este ritmo te faltarían <strong>${fmt(equilibrioMes - proyVentas)}</strong> en ventas para cubrir los gastos del mes: unos ${fmt((equilibrioMes - mesAct.total) / Math.max(1, diasMes - diaN))} al día de aquí a fin de mes.</div>`) : ""}`;

  // ── Salud del inventario ──
  const enBodega = productosGlobal.reduce((s,p) => s + (p.stock||0) * (p.costoUnitario||0), 0);
  const v30 = ventasGlobal.filter(v => v.fecha >= sumarDias(h, -29) && v.tipoStock !== "granel");
  const costo30 = v30.reduce((s,v) => s + (v.costoVenta||0), 0);
  const gan30 = v30.reduce((s,v) => s + (v.gananciaVenta||0), 0);
  const diasInv = costo30 ? enBodega / (costo30 / 30) : 0;
  document.getElementById("anaInventario").innerHTML = `<div class="estado-tabla">
      ${filaEstado("📦 Plata en mercancía", enBodega, { detalle: "Todo lo que hay en bodega, a lo que te costó." })}
      ${filaEstado("🛒 Costo de lo que vendiste en 30 días", costo30)}
      ${filaEstado("⏳ Tu mercancía dura", 0, { cls: "total", txt: costo30 ? Math.round(diasInv) + " días" : "—", detalle: "A este ritmo de venta, en cuántos días se vendería todo lo de la bodega. En ferreterías bien manejadas: 45 a 90 días." })}
      ${filaEstado("💰 Por cada $100 en bodega ganas al mes", enBodega ? gan30 / enBodega * 100 : 0, { detalle: "Mientras más alto, mejor está trabajando tu plata." })}
    </div>
    ${costo30 ? (diasInv > 120 ? `<div class="msg-estado mal">😴 Tu mercancía dura ${Math.round(diasInv)} días: tienes mucha plata quieta en bodega. Compra menos de lo que no rota y más de lo que se vende.</div>`
      : diasInv < 20 ? `<div class="msg-estado mal">🔄 Tu mercancía dura solo ${Math.round(diasInv)} días: puedes quedarte sin surtido. Revisa “Reponer pronto”.</div>`
      : `<div class="msg-estado ok">✅ Tu mercancía rota bien (${Math.round(diasInv)} días).</div>`) : ""}`;

  // ── Regla 80/20: pocos productos hacen la mayoría de las ventas ──
  const ordenados = [...prods].sort((a,b) => b.total - a.total);
  let acum = 0; const top80 = [];
  for (const p of ordenados) { if (acum >= A.total * 0.8) break; top80.push(p); acum += p.total; }
  document.getElementById("anaPareto").innerHTML = ordenados.length
    ? `<div class="msg-estado info">💡 <strong>${top80.length} de ${ordenados.length}</strong> productos hacen el <strong>80%</strong> de tus ventas. Esos <strong>nunca</strong> deben faltar en la bodega.</div>` +
      listaPlegable("pareto", top80.map((p,i) => `<div class="mov-deuda"><span>${i+1}. ${esc(p.nombre)}</span><strong>${(p.total / A.total * 100).toFixed(0)}% de las ventas</strong></div>`), 6, "productos más")
    : '<p class="empty-txt">Sin ventas en estas fechas.</p>';

  // ── Mejores clientes ──
  const clis = clientesDe(A.ventas).sort((a,b) => b.total - a.total).slice(0,8);
  const sinNombre = A.ventas.filter(v => !(v.cliente||"").trim()).length;
  document.getElementById("anaClientes").innerHTML = (clis.length
    ? clis.map((x,i) => `<div class="mov-deuda"><span>${i+1}. <strong>${esc(x.nombre)}</strong><br><small class="estado-det">${x.n} compra(s) · última hace ${diasDesde(x.ultima)} días${x.fiado ? ` · fiado ${fmt(x.fiado)}` : ""}</small></span><strong>${fmt(x.total)}</strong></div>`).join("")
    : '<p class="empty-txt">No hay ventas con nombre de cliente en estas fechas.</p>') +
    (sinNombre ? `<small class="ayuda" style="margin-top:6px">${sinNombre} venta(s) sin nombre de cliente. Escribe el nombre cuando puedas: así sabes quiénes son tus mejores clientes y a quién llamar.</small>` : "");

  // ── Vendido por debajo del costo ──
  const perdidas = A.ventas.filter(v => v.tipoStock !== "granel" && (v.gananciaVenta||0) < 0);
  document.getElementById("anaBajoCosto").innerHTML = perdidas.length
    ? `<div class="msg-estado mal">🚨 ${perdidas.length} venta(s) por debajo de lo que te costó: perdiste <strong>${fmt(-perdidas.reduce((s,v) => s + v.gananciaVenta, 0))}</strong>.</div>` +
      listaPlegable("perdidas", perdidas.map(v => `<div class="mov-deuda"><span>${v.fecha} · ${esc(v.productoNombre)} <small class="estado-det">(${v.cantidad} a ${fmt(v.precioUnitario)}, costaba ${fmt((v.costoVenta||0) / (v.cantidad||1))})</small></span><strong style="color:var(--rojo)">${fmt(v.gananciaVenta)}</strong></div>`), 5, "más")
    : '<p class="empty-txt">✅ Ninguna venta por debajo del costo.</p>';

  // ── Días que cumpliste la meta ──
  const meta = metaDiaria(), mg = margenGranel();
  const diasP = []; for (let f = r.desde; f <= r.hasta; f = sumarDias(f, 1)) { const x = resumenDia(f, mg); if (x.n) diasP.push(x); }
  const okP = diasP.filter(x => meta.valor && x.bruta >= meta.valor).length, cubreP = diasP.filter(x => x.bruta >= cd).length;
  document.getElementById("anaMetas").innerHTML = diasP.length ? `<div class="estado-tabla">
      ${filaEstado("🟢 Días que cumpliste la meta", 0, { txt: `${okP} de ${diasP.length}` })}
      ${filaEstado("🟡 Días que cubriste los gastos", 0, { txt: `${cubreP} de ${diasP.length}` })}
      ${filaEstado("📈 Ganancia promedio por día", diasP.reduce((s,x) => s + x.bruta, 0) / diasP.length, { detalle: `Tu meta: ${fmt(meta.valor)}${meta.sugerida ? " (sugerida)" : ""}` })}
    </div>` : '<p class="empty-txt">Sin días con ventas en estas fechas.</p>';

  // ── Cotizaciones: cuántas se vuelven venta ──
  const cots = cotizacionesGlobal.filter(q => q.fecha >= r.desde && q.fecha <= r.hasta);
  const cVend = cots.filter(q => q.estado === "vendida"), cPerd = cots.filter(q => q.estado === "perdida"), cPend = cots.filter(q => q.estado === "pendiente");
  const cerradas = cVend.length + cPerd.length;
  const tasa = cerradas ? cVend.length / cerradas * 100 : null;
  document.getElementById("anaCotizaciones").innerHTML = cots.length ? `<div class="ana-grid">
      <div class="cmp-card"><div class="cmp-lbl">📝 Cotizaciones hechas</div><div class="cmp-val">${cots.length}</div><div class="cmp-ant">por ${fmt(cots.reduce((s,q) => s + (q.total||0), 0))}</div></div>
      <div class="cmp-card mejor"><div class="cmp-lbl">✅ Se vendieron</div><div class="cmp-val">${cVend.length}</div><div class="cmp-ant">${fmt(cVend.reduce((s,q) => s + (q.total||0), 0))}</div></div>
      <div class="cmp-card peor"><div class="cmp-lbl">❌ Se perdieron</div><div class="cmp-val">${cPerd.length}</div><div class="cmp-ant">${fmt(cPerd.reduce((s,q) => s + (q.total||0), 0))} que no entraron</div></div>
      <div class="cmp-card"><div class="cmp-lbl">⏳ Sin respuesta</div><div class="cmp-val">${cPend.length}</div><div class="cmp-ant">${fmt(cPend.reduce((s,q) => s + (q.total||0), 0))}</div></div>
    </div>
    ${tasa !== null ? `<div class="msg-estado ${tasa >= 50 ? "ok" : "mal"}" style="margin-top:10px">${tasa >= 50 ? "✅" : "⚠️"} De cada 10 cotizaciones que se cierran, <strong>${Math.round(tasa / 10)}</strong> se vuelven venta (${tasa.toFixed(0)}%).${tasa < 50 ? " Muchas se pierden: llama al día siguiente, ofrece entrega o revisa si tus precios están altos." : ""}</div>` : ""}`
    : '<p class="empty-txt">No hiciste cotizaciones en estas fechas. Cuando un cliente pida precio, guárdala desde 💰 Ventas para hacerle seguimiento.</p>';

  // ── Diagnóstico en palabras ──
  const msgs = [];
  const mejoras = cmps.filter(c => c.estado === "mejor"), peores = cmps.filter(c => c.estado === "peor");
  if (!A.n && !B.n) msgs.push(`<div class="msg-estado info">💡 Todavía no hay ventas suficientes para comparar. Registra las ventas del día a día y aquí verás cómo vas.</div>`);
  else if (mejoras.length > peores.length)
    msgs.push(`<div class="msg-estado ok">✅ <strong>Vas MEJORANDO.</strong> Comparado con ${r.txtAnt}, mejoraron ${mejoras.length} de ${cmps.length} cosas: ${mejoras.map(c => c.lbl.replace(/^\S+\s/,"")).join(", ")}.</div>`);
  else if (peores.length > mejoras.length)
    msgs.push(`<div class="msg-estado mal">⚠️ <strong>Vas DESMEJORANDO.</strong> Comparado con ${r.txtAnt}, empeoraron ${peores.length} de ${cmps.length} cosas: ${peores.map(c => c.lbl.replace(/^\S+\s/,"")).join(", ")}.</div>`);
  else msgs.push(`<div class="msg-estado info">💡 <strong>Vas PAREJO</strong> con ${r.txtAnt}: lo que mejoró y lo que empeoró se equilibra.</div>`);
  const granelComprado = A.compras.filter(c => c.tipoCompra === "granel").reduce((s,c) => s + (c.costoTotal||0), 0);
  const granelVendido  = A.ventas.filter(v => v.tipoStock === "granel").reduce((s,v) => s + (v.total||0), 0);
  if (A.ganancia < 0 && granelComprado > granelVendido)
    msgs.push(`<div class="msg-estado info">💡 La ganancia sale negativa en parte porque pagaste ${fmt(granelComprado)} en cargamentos a granel y de eso has vendido ${fmt(granelVendido)}. No es plata perdida: está en el material que aún no vendes.</div>`);
  else if (A.ganancia < B.ganancia && A.total > B.total)
    msgs.push(`<div class="msg-estado mal">⚠️ Vendes más pero ganas menos: puede que estés vendiendo más barato, que hayan subido los costos o los gastos.</div>`);
  if (tendencia === "sube") msgs.push(`<div class="msg-estado ok">📈 La ganancia viene subiendo 3 meses seguidos (${m1.lbl} → ${m2.lbl} → ${m3.lbl}).</div>`);
  if (tendencia === "baja") msgs.push(`<div class="msg-estado mal">📉 La ganancia viene bajando 3 meses seguidos (${m1.lbl} → ${m2.lbl} → ${m3.lbl}). Revisa precios y gastos.</div>`);
  if (topV[0]) msgs.push(`<div class="msg-estado info">🏆 Lo que más vendes ahora es <strong>${esc(topV[0].nombre)}</strong> (${fmt(topV[0].total)})${topG[0] && topG[0].nombre !== topV[0].nombre ? ` y lo que más ganancia deja es <strong>${esc(topG[0].nombre)}</strong> (${fmt(topG[0].ganancia)})` : ""}.</div>`);
  if (reponer.some(x => x.dias <= 3)) msgs.push(`<div class="msg-estado mal">🔄 Se te está por acabar: <strong>${reponer.filter(x => x.dias <= 3).map(x => esc(x.p.nombre)).join(", ")}</strong>. Compra pronto para no perder ventas.</div>`);
  if (totQuieta > 0 && capitalNegocio && totQuieta > capitalNegocio * 0.15)
    msgs.push(`<div class="msg-estado mal">😴 Tienes ${fmt(totQuieta)} en mercancía quieta (más del 15% del capital). Muévela antes de comprar más de lo mismo.</div>`);
  if (A.pctFiado > 30) msgs.push(`<div class="msg-estado mal">🤝 El ${A.pctFiado.toFixed(0)}% de lo que vendes es fiado. Mucha plata está en la calle: cobra antes de fiar más.</div>`);
  if (A.margen && A.margen < 25) msgs.push(`<div class="msg-estado mal">📊 Tu margen es ${A.margen.toFixed(1)}%. En ferreterías suele estar entre 25% y 35%: sube un poco los precios de lo que menos deja (mira “Lo que más ganancia deja”).</div>`);
  if (equilibrioMes && proyVentas < equilibrioMes) msgs.push(`<div class="msg-estado mal">⚖️ A este ritmo el mes no alcanza a cubrir los gastos. Mira “Punto de equilibrio”.</div>`);
  if (perdidas.length) msgs.push(`<div class="msg-estado mal">🚨 Hubo ${perdidas.length} venta(s) por debajo del costo. Revísalas abajo.</div>`);
  if (tasa !== null && tasa < 50) msgs.push(`<div class="msg-estado mal">📝 Solo ${tasa.toFixed(0)}% de las cotizaciones se volvieron venta. Haz seguimiento a las pendientes.</div>`);
  document.getElementById("anaDiagnostico").innerHTML = msgs.join("");
};

// ===== CÁLCULOS COMPARTIDOS (Mi Día y Análisis) =====
// Lo que se va a acabar a este ritmo de venta (últimos 30 días)
function calcReponer(limiteDias = 10) {
  const hace30 = sumarDias(hoy(), -29);
  const vend30 = {};
  ventasGlobal.filter(v => v.fecha >= hace30 && v.tipoStock !== "granel").forEach(v => { vend30[v.productoId] = (vend30[v.productoId]||0) + (v.cantidad||0); });
  return productosGlobal.filter(p => p.tipoStock !== "granel" && vend30[p.id] > 0)
    .map(p => ({ p, ritmo: vend30[p.id] / 30, dias: (p.stock||0) / (vend30[p.id] / 30) }))
    .filter(x => x.dias <= limiteDias || (x.p.stock||0) <= (x.p.stockMin||0))
    .sort((a,b) => a.dias - b.dias);
}

// Mercancía que no se vende hace 45 días
function calcQuieta() {
  const hace45 = sumarDias(hoy(), -44);
  const vendidos = new Set(ventasGlobal.filter(v => v.fecha >= hace45).map(v => v.productoId));
  const quietos = productosGlobal.filter(p => (p.stock||0) > 0 && (p.costoUnitario||0) > 0 && !vendidos.has(p.id))
    .map(p => ({ p, plata: (p.stock||0) * (p.costoUnitario||0) })).sort((a,b) => b.plata - a.plata);
  return { quietos, total: quietos.reduce((s,x) => s + x.plata, 0) };
}

// Margen de cada producto por unidad en un grupo de ventas
function margenesDe(ventas) {
  return porProducto(ventas.filter(v => v.tipoStock !== "granel"))
    .map(p => ({ ...p, margen: p.total ? p.ganancia / p.total * 100 : 0 }));
}

// Clientes con nombre, agrupados
function clientesDe(ventas) {
  const g = {};
  ventas.filter(v => (v.cliente||"").trim()).forEach(v => {
    const k = v.cliente.trim().toLowerCase();
    g[k] ??= { nombre: v.cliente.trim(), total: 0, n: 0, ultima: "" , fiado: 0 };
    g[k].total += v.total||0; g[k].n++; if (v.fecha > g[k].ultima) g[k].ultima = v.fecha;
    if (v.fiado) g[k].fiado += v.total||0;
  });
  return Object.values(g);
}

// Margen que deja el granel (gravilla, arena): ventas vs. cargamentos de los últimos 6 meses
function margenGranel() {
  const desde = sumarDias(hoy(), -179);
  const vg = ventasGlobal.filter(v => v.fecha >= desde && v.tipoStock === "granel").reduce((s,v) => s + (v.total||0), 0);
  const cg = comprasGlobal.filter(c => c.fecha >= desde && c.tipoCompra === "granel").reduce((s,c) => s + (c.costoTotal||0), 0);
  return vg ? Math.min(0.6, Math.max(0, (vg - cg) / vg)) : 0;
}

// Lo que cuesta abrir el negocio cada día: gastos de los últimos 90 días repartidos por día
function costoDiario() {
  const desde = sumarDias(hoy(), -89);
  const total = gastosGlobal.filter(g => g.fecha >= desde).reduce((s,g) => s + (g.monto||0), 0);
  const fechas = [...ventasGlobal, ...gastosGlobal].map(x => x.fecha).filter(Boolean).sort();
  const dias = fechas.length ? Math.min(90, Math.max(30, diasDesde(fechas[0]) + 1)) : 30;
  return total / dias;
}

// Resultado de un día. La ganancia "bruta" es lo que dejó lo vendido (sin gastos);
// el granel se estima con su margen promedio porque no tiene costo por unidad.
function resumenDia(f, mg = margenGranel()) {
  const vs = ventasGlobal.filter(v => v.fecha === f);
  const vendido = vs.reduce((s,v) => s + (v.total||0), 0);
  const granel  = vs.filter(v => v.tipoStock === "granel").reduce((s,v) => s + (v.total||0), 0);
  const bruta   = vs.filter(v => v.tipoStock !== "granel").reduce((s,v) => s + (v.gananciaVenta||0), 0) + granel * mg;
  return {
    fecha: f, ventas: vs, vendido, bruta, n: vs.length,
    margen: vendido ? bruta / vendido * 100 : 0,
    fiado: vs.filter(v => v.fiado).reduce((s,v) => s + (v.total||0), 0),
    gastos: gastosGlobal.filter(g => g.fecha === f).reduce((s,g) => s + (g.monto||0), 0),
    bajoCosto: vs.filter(v => v.tipoStock !== "granel" && (v.gananciaVenta||0) < 0)
  };
}

// Meta de ganancia diaria: la que puso el dueño, o una sugerida (gastos del día × 1,5)
function metaDiaria() {
  if (metasGlobal.gananciaDiaria) return { valor: metasGlobal.gananciaDiaria, sugerida: false };
  const cd = costoDiario();
  return { valor: cd ? Math.ceil(cd * 1.5 / 10000) * 10000 : 0, sugerida: true };
}
function margenObjetivo() { return metasGlobal.margenObjetivo || 25; }

// 🟢 cumplió la meta · 🟡 cubrió los gastos del día · 🔴 no alcanzó ni para los gastos · ⚪ sin ventas
function veredictoDia(r, meta, cd) {
  if (!r.n) return { cls: "gris", icono: "⚪", txt: "Sin ventas" };
  if (meta && r.bruta >= meta) return { cls: "verde", icono: "🟢", txt: "Cumplió la meta" };
  if (r.bruta >= cd) return { cls: "amarillo", icono: "🟡", txt: "Cubrió gastos" };
  return { cls: "rojo", icono: "🔴", txt: "No cubrió gastos" };
}

function nombreFecha(f) {
  const [, m, d] = f.split("-").map(Number);
  return `${getDia(f)} ${d} de ${["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"][m-1]}`;
}
function horaDe(iso) {
  try { return new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" }); }
  catch { return ""; }
}

// ===== MI DÍA =====
function renderMiDia() {
  if (!document.getElementById("sec-midia")) return;
  const h = hoy(), mg = margenGranel(), cd = costoDiario(), meta = metaDiaria(), mObj = margenObjetivo();
  const r = resumenDia(h, mg);
  setText("diaTitulo", `📅 Hoy, ${nombreFecha(h)}`);

  // Promedio de los últimos 30 días con ventas (sin contar hoy)
  const pasados = [];
  for (let i = 1; i <= 30; i++) { const x = resumenDia(sumarDias(h, -i), mg); if (x.n) pasados.push(x); }
  const prom = k => pasados.length ? pasados.reduce((s,x) => s + x[k], 0) / pasados.length : 0;
  const promBruta = prom("bruta"), promVendido = prom("vendido"), promN = prom("n");
  const ganPorVenta = pasados.reduce((s,x) => s + x.n, 0) ? pasados.reduce((s,x) => s + x.bruta, 0) / pasados.reduce((s,x) => s + x.n, 0) : 0;
  const semanaPasada = resumenDia(sumarDias(h, -7), mg);

  // ── Semáforo y progreso hacia la meta ──
  const v = veredictoDia(r, meta.valor, cd);
  document.getElementById("diaSemaforo").innerHTML = `<div class="semaforo ${v.cls}">${v.icono}<span>${v.txt}</span></div>`;
  const pct = meta.valor ? Math.min(100, r.bruta / meta.valor * 100) : 0;
  const falta = Math.max(0, meta.valor - r.bruta);
  const pctGastos = meta.valor ? Math.min(100, cd / meta.valor * 100) : 0;
  document.getElementById("diaProgreso").innerHTML = meta.valor ? `
    <div class="meta-top"><span>🎯 Ganancia de hoy: <strong>${fmt(r.bruta)}</strong> de una meta de <strong>${fmt(meta.valor)}</strong>${meta.sugerida ? ' <span class="tag-sug">sugerida</span>' : ""}</span><strong>${pct.toFixed(0)}%</strong></div>
    <div class="meta-track"><div class="meta-fill ${v.cls}" style="width:${pct}%"></div><div class="meta-marca" style="left:${pctGastos}%" title="Lo que cuestan los gastos del día"></div></div>
    <div class="meta-pie"><span>│ La rayita marca ${fmt(cd)}: lo que cuestan tus gastos cada día. Por debajo de ahí, el día no alcanza.</span>
      ${falta > 0 ? `<span>Te faltan <strong>${fmt(falta)}</strong>${ganPorVenta > 0 ? ` ≈ <strong>${Math.ceil(falta / ganPorVenta)}</strong> venta(s) como tu promedio` : ""}</span>` : `<span class="ok-txt">✅ ¡Meta cumplida!</span>`}</div>`
    : `<div class="msg-estado info">💡 Todavía no hay suficientes registros para calcular una meta. Pon tu meta en “🎯 Mi meta diaria”.</div>`;

  // ── Indicadores de hoy contra el promedio ──
  const k = [
    tarjetaComparar("💵 Vendido hoy", r.vendido, promVendido, { antLbl: "Promedio diario", ayuda: `El ${getDia(sumarDias(h,-7)).toLowerCase()} pasado: ${fmt(semanaPasada.vendido)}` }),
    tarjetaComparar("📈 Ganancia hoy", r.bruta, promBruta, { antLbl: "Promedio diario", ayuda: "Lo que deja lo vendido (precio − costo)." }),
    tarjetaComparar("📊 Margen", r.margen, mObj, { esPct: true, antLbl: "Tu objetivo", ayuda: "De cada $100 vendidos, cuánto te queda." }),
    tarjetaComparar("🧾 Ventas", r.n, promN, { esNum: true, antLbl: "Promedio diario", ayuda: "Cuántas ventas llevas." }),
    tarjetaComparar("🛍️ Venta promedio", r.n ? r.vendido / r.n : 0, promN ? promVendido / promN : 0, { antLbl: "Normalmente", ayuda: "Cuánto compra cada cliente." }),
    tarjetaComparar("🤝 Fiado hoy", r.fiado, 0, { mejorSiBaja: true, antLbl: "Ideal", ayuda: "Lo que se llevaron sin pagar." })
  ];
  document.getElementById("diaKpis").innerHTML = k.map(x => x.html).join("");

  // ── Mensajes del día ──
  const msgs = [];
  if (!r.n) msgs.push(`<div class="msg-estado info">💡 Todavía no hay ventas registradas hoy. Registra cada venta en <strong>💰 Ventas</strong> y aquí verás al momento si el día va bien.</div>`);
  else if (v.cls === "verde") msgs.push(`<div class="msg-estado ok">✅ <strong>¡Vas bien!</strong> Ya cumpliste la meta del día. Todo lo que vendas de aquí en adelante es ganancia extra.</div>`);
  else if (v.cls === "amarillo") msgs.push(`<div class="msg-estado info">🟡 <strong>Vas regular:</strong> ya cubriste los gastos del día (${fmt(cd)}), pero te faltan ${fmt(falta)} para la meta.</div>`);
  else msgs.push(`<div class="msg-estado mal">🔴 <strong>Vas por debajo:</strong> lo que llevas ganado (${fmt(r.bruta)}) todavía no alcanza para los gastos del día (${fmt(cd)}).</div>`);
  if (r.n && r.margen < mObj) {
    const flojos = margenesDe(r.ventas).filter(p => p.margen < mObj).sort((a,b) => a.margen - b.margen).slice(0,3);
    msgs.push(`<div class="msg-estado mal">📉 Tu margen hoy es <strong>${r.margen.toFixed(1)}%</strong> y tu objetivo es ${mObj}%. Estás dejando poca ganancia por venta${flojos.length ? `: ${flojos.map(p => `${esc(p.nombre)} (${p.margen.toFixed(0)}%)`).join(", ")}` : ""}. Revisa esos precios.</div>`);
  } else if (r.n) msgs.push(`<div class="msg-estado ok">📊 Buen margen: <strong>${r.margen.toFixed(1)}%</strong> (tu objetivo es ${mObj}%).</div>`);
  if (r.bajoCosto.length) msgs.push(`<div class="msg-estado mal">🚨 <strong>Vendiste por debajo de lo que te costó:</strong> ${r.bajoCosto.map(x => `${esc(x.productoNombre)} (perdiste ${fmt(-x.gananciaVenta)})`).join(", ")}. Revisa el precio.</div>`);
  if (r.vendido && r.fiado / r.vendido > 0.3) msgs.push(`<div class="msg-estado mal">🤝 El ${(r.fiado / r.vendido * 100).toFixed(0)}% de lo vendido hoy fue fiado. Esa plata no está en la caja.</div>`);
  if (r.gastos) msgs.push(`<div class="msg-estado info">💸 Hoy registraste ${fmt(r.gastos)} en gastos.</div>`);
  // Racha de días cumpliendo la meta
  let racha = 0;
  for (let i = 1; i <= 60 && meta.valor; i++) {
    const x = resumenDia(sumarDias(h, -i), mg);
    if (!x.n) continue;
    if (x.bruta >= meta.valor) racha++; else break;
  }
  if (racha >= 2) msgs.push(`<div class="msg-estado ok">🔥 Llevas <strong>${racha} días seguidos</strong> cumpliendo la meta. ¡No la rompas hoy!</div>`);
  document.getElementById("diaMensajes").innerHTML = msgs.join("");

  // ── Últimos 14 días con ventas (más hoy, aunque no haya vendido) ──
  const dias14 = [];
  for (let i = 13; i >= 0; i--) { const x = resumenDia(sumarDias(h, -i), mg); if (x.n || i === 0) dias14.push(x); }
  const max14 = Math.max(...dias14.map(x => Math.abs(x.bruta)), meta.valor, 1);
  const colorV = { verde: "var(--verde)", amarillo: "var(--naranja-cl)", rojo: "var(--rojo-cl)", gris: "#cbd5e1" };
  document.getElementById("diaGrafica").innerHTML = dias14.map(x => {
    const vv = veredictoDia(x, meta.valor, cd);
    return barraFila(`${vv.icono} ${getDia(x.fecha).slice(0,3)} ${x.fecha.slice(8)}${x.fecha === h ? " (hoy)" : ""}`, x.bruta, max14,
      { color: colorV[vv.cls], sub: x.n ? `Vendido ${fmt(x.vendido)} · margen ${x.margen.toFixed(0)}% · ${x.n} venta(s)` : "Sin ventas" });
  }).join("");

  // ── Historial día por día (últimos 60 días con movimiento) ──
  const hist = [];
  for (let i = 0; i < 60; i++) { const x = resumenDia(sumarDias(h, -i), mg); if (x.n || x.gastos) hist.push(x); }
  const cumplidos = hist.filter(x => x.n && meta.valor && x.bruta >= meta.valor).length, conVentas = hist.filter(x => x.n).length;
  document.getElementById("diaHistorial").innerHTML = (conVentas ? `<div class="msg-estado ${cumplidos / conVentas >= 0.5 ? "ok" : "mal"}">🎯 En los últimos 60 días cumpliste la meta <strong>${cumplidos} de ${conVentas}</strong> días con ventas (${(cumplidos / conVentas * 100).toFixed(0)}%).</div>` : "") +
    tablaDias(hist, meta.valor, cd, mObj);

  renderCajaDia();
  renderMeta(meta, cd);
  renderConsejos(r);
}

// Tabla día por día: se ven 7 días y el resto se despliega
function tablaDias(hist, meta, cd, mObj) {
  if (!hist.length) return '<p class="empty-txt">Aún no hay días con ventas.</p>';
  const fila = x => {
    const vv = veredictoDia(x, meta, cd);
    return `<tr><td>${nombreFecha(x.fecha)}</td><td>${fmt(x.vendido)}</td><td><strong>${fmt(x.bruta)}</strong></td>
      <td style="color:${x.margen < mObj ? "var(--rojo)" : "var(--verde)"}">${x.n ? x.margen.toFixed(1) + "%" : "—"}</td>
      <td>${x.gastos ? fmt(x.gastos) : "—"}</td><td><span class="badge-dia ${vv.cls}">${vv.icono} ${vv.txt}</span></td></tr>`;
  };
  const cab = "<tr><th>Día</th><th>Vendido</th><th>Ganancia</th><th>Margen</th><th>Gastos</th><th>Resultado</th></tr>";
  const tabla = (filas, conCab) => `<div class="tabla-scroll"><table class="informe-tabla">${conCab ? cab : ""}${filas.map(fila).join("")}</table></div>`;
  if (hist.length <= 7) return tabla(hist, true);
  const abierta = listasAbiertas.has("historialDias");
  return tabla(hist.slice(0,7), true) +
    `<div class="plegado" ${abierta ? "" : "hidden"}>${tabla(hist.slice(7), false)}</div>
     <button class="btn-ver-mas" data-txt="▼ Ver ${hist.length - 7} días más" onclick="togglePlegable(this,'historialDias')">${abierta ? "▲ Ver menos" : `▼ Ver ${hist.length - 7} días más`}</button>`;
}

// ── Caja del día: abrir en la mañana, cerrar en la noche ──
function renderCajaDia() {
  const el = document.getElementById("cajaDiaEstado"); if (!el || !ultimaCaja) return;
  const h = hoy();
  const apertura = cuadresGlobal.find(q => q.tipo === "apertura" && q.fecha === h);
  const cierre   = cuadresGlobal.find(q => q.tipo === "cierre" && q.fecha === h);
  const difTxt = q => q.diferencia ? ` <span style="color:${q.diferencia > 0 ? "var(--verde)" : "var(--rojo)"}">(el sistema esperaba ${fmt(q.cajaSistema)}: ${q.diferencia > 0 ? "sobraron" : "faltaron"} ${fmt(Math.abs(q.diferencia))})</span>` : " ✅ cuadró exacto";
  let html = "";
  if (!apertura) html += `<div class="paso-dia"><span class="paso-n">1</span><div><strong>🌅 Abre el día:</strong> cuenta la plata que hay en la caja al llegar, escríbela abajo y toca <strong>Abrir el día</strong>.<br><small class="estado-det">El sistema calcula que debería haber ${fmt(ultimaCajaSistema)}.</small></div></div>`;
  else html += `<div class="paso-dia hecho"><span class="paso-n">✓</span><div><strong>🌅 Abriste</strong> a las ${horaDe(apertura.creadoEn)} con <strong>${fmt(apertura.cajaReal)}</strong>${difTxt(apertura)}
    <br><button class="btn-mini" onclick="deshacerConteoDia('${apertura.id}','apertura')">↩️ Deshacer apertura</button></div></div>`;
  html += `<div class="paso-dia ${apertura ? "hecho" : ""}"><span class="paso-n">${apertura ? "✓" : "2"}</span><div><strong>💰 Durante el día</strong> registra cada venta, abono, gasto y compra. Así la caja se va calculando sola.
    ${apertura ? `<br><small class="estado-det">Ahora debería haber en caja: <strong>${fmt(ultimaCajaSistema)}</strong></small>` : ""}</div></div>`;
  if (!cierre) html += `<div class="paso-dia"><span class="paso-n">3</span><div><strong>🌙 Cierra el día:</strong> al terminar, cuenta la plata, escríbela abajo y toca <strong>Cerrar el día</strong>. Te dice si sobró o faltó.</div></div>`;
  else html += `<div class="paso-dia hecho"><span class="paso-n">✓</span><div><strong>🌙 Cerraste</strong> a las ${horaDe(cierre.creadoEn)} con <strong>${fmt(cierre.cajaReal)}</strong>${difTxt(cierre)}
    ${apertura ? `<br><small class="estado-det">Entraron ${fmt(cierre.cajaReal - apertura.cajaReal)} a la caja en el día. Ojo: eso no es la ganancia, porque incluye lo que te costó la mercancía; la ganancia está arriba.</small>` : ""}
    <br><button class="btn-mini" onclick="deshacerConteoDia('${cierre.id}','cierre')">↩️ Deshacer cierre</button></div></div>`;
  el.innerHTML = html;
  const btnA = document.getElementById("btnAbrirDia"), btnC = document.getElementById("btnCerrarDia");
  if (btnA) btnA.classList.toggle("btn-apagado", !!apertura);
  if (btnC) btnC.classList.toggle("btn-apagado", !apertura || !!cierre);
}

// Para corregir una apertura o un cierre hecho por error: la caja vuelve a calcularse desde el conteo anterior
window.deshacerConteoDia = async function(id, tipo) {
  if (!esAdmin) { alert("⛔ Solo el administrador puede deshacer la apertura o el cierre."); return; }
  const otro = tipo === "apertura" && cuadresGlobal.find(q => q.tipo === "cierre" && q.fecha === hoy());
  if (otro) { alert("⚠️ Primero deshaz el cierre del día, y después la apertura."); return; }
  if (!confirm(`↩️ ¿Deshacer ${tipo === "apertura" ? "la apertura" : "el cierre"} de hoy?\nSe borra ese conteo y la caja vuelve a calcularse desde el conteo anterior. No se borra ninguna venta ni gasto.`)) return;
  try { await deleteDoc(doc(db, "CuadresCaja", id)); }
  catch(e) { alert("❌ " + e.message); }
};

window.registrarCajaDia = async function(tipo) {
  if (!esAdmin) { alert("⛔ Solo el administrador puede abrir o cerrar la caja."); return; }
  const v = document.getElementById("diaConteo").value.trim();
  if (!v) { alert("⚠️ Cuenta la plata que hay en la caja y escribe el total."); document.getElementById("diaConteo").focus(); return; }
  const real = parseMonto(v), sis = ultimaCajaSistema, dif = real - sis;
  const yaHay = cuadresGlobal.find(q => q.tipo === tipo && q.fecha === hoy());
  const nombre = tipo === "apertura" ? "🌅 Abrir el día" : "🌙 Cerrar el día";
  if (!confirm(`${nombre} con ${fmt(real)}.\n` +
    (dif ? `El sistema esperaba ${fmt(sis)}: ${dif > 0 ? "sobran" : "faltan"} ${fmt(Math.abs(dif))}.\n` : "Cuadra exacto con el sistema ✅\n") +
    (yaHay ? `\nYa ${tipo === "apertura" ? "abriste" : "cerraste"} hoy; esto lo reemplaza como el último conteo.\n` : "") + "\n¿Confirmar?")) return;
  try {
    await crearCuadre({ fecha: hoy(), cajaReal: real, nota: tipo === "apertura" ? "🌅 Apertura del día" : "🌙 Cierre del día", tipo });
    document.getElementById("diaConteo").value = "";
  } catch(e) { alert("❌ Error: " + e.message); }
};

// ── Meta diaria ──
function renderMeta(meta, cd) {
  const el = document.getElementById("metaInfo"); if (!el) return;
  const desde = sumarDias(hoy(), -89);
  const v90 = ventasGlobal.filter(v => v.fecha >= desde && v.tipoStock !== "granel");
  const margenReal = v90.reduce((s,v) => s + (v.total||0), 0) ? v90.reduce((s,v) => s + (v.gananciaVenta||0), 0) / v90.reduce((s,v) => s + (v.total||0), 0) * 100 : 0;
  const ventasParaMeta = margenReal > 0 ? meta.valor / (margenReal / 100) : 0;
  el.innerHTML = `<div class="estado-tabla">
    ${filaEstado("💸 Lo que cuestan tus gastos cada día", cd, { detalle: "Promedio de los gastos de los últimos 90 días. Es lo mínimo que tienes que ganar para no perder." })}
    ${filaEstado(`🎯 Meta de ganancia diaria${meta.sugerida ? " (sugerida)" : ""}`, meta.valor, { cls: "total", detalle: meta.sugerida ? "La calculé como tus gastos diarios + 50%. Ponle la tuya abajo." : "La que pusiste tú." })}
    ${margenReal ? filaEstado("💵 Para lograrla tienes que vender al día", ventasParaMeta, { detalle: `Con tu margen real de los últimos 90 días (${margenReal.toFixed(1)}%).` }) : ""}
  </div>
  ${margenReal && margenReal < 25 ? `<div class="msg-estado mal">📉 Tu margen real es ${margenReal.toFixed(1)}%. En ferreterías bien manejadas suele estar entre 25% y 35%: subir un poco los precios de lo que menos deja te ayuda a llegar a la meta vendiendo lo mismo.</div>` : ""}`;
  const inpM = document.getElementById("metaGanancia"), inpP = document.getElementById("metaMargen");
  if (inpM && document.activeElement !== inpM && !inpM.value) inpM.placeholder = `Ej: ${(meta.valor || 100000).toLocaleString("es-CO")}`;
  if (inpP && document.activeElement !== inpP && !inpP.value) inpP.placeholder = `Ej: ${margenObjetivo()}`;
  const inpL = document.getElementById("metaLimiteFiado");
  if (inpL && !inpL.value) inpL.placeholder = metasGlobal.limiteFiado ? `Ahora: ${fmt(metasGlobal.limiteFiado)}` : "Ej: 300.000";
}

window.guardarMeta = async function() {
  if (!esAdmin) { alert("⛔ Solo el administrador puede cambiar la meta."); return; }
  const g = parseMonto(document.getElementById("metaGanancia").value);
  const m = parseFloat(document.getElementById("metaMargen").value) || 0;
  const lim = parseMonto(document.getElementById("metaLimiteFiado").value);
  if (!g && !m && !lim) { alert("⚠️ Escribe tu meta de ganancia diaria, tu margen objetivo o el límite de fiado."); return; }
  const data = { ...metasGlobal };
  if (g) data.gananciaDiaria = g;
  if (m) data.margenObjetivo = Math.min(90, Math.max(1, m));
  if (lim) data.limiteFiado = lim;
  try {
    await setDoc(doc(db, "Config", "metas"), data);
    ["metaGanancia","metaMargen","metaLimiteFiado"].forEach(id => document.getElementById(id).value = "");
    alert(`✅ Guardado${g ? `\n🎯 Ganar ${fmt(g)} al día` : ""}${m ? `\n📊 Margen objetivo ${data.margenObjetivo}%` : ""}${lim ? `\n🤝 Fiar máximo ${fmt(lim)} por cliente` : ""}`);
  } catch(e) { alert("❌ " + e.message); }
};

// ── Qué hacer hoy para vender más ──
function renderConsejos(r) {
  const el = document.getElementById("diaConsejos"); if (!el) return;
  const h = hoy(), c = [];
  const add = (icono, titulo, texto, tipo = "info") => c.push(`<div class="consejo ${tipo}"><div class="consejo-ico">${icono}</div><div><strong>${titulo}</strong><br>${texto}</div></div>`);

  // 1. Cobrar
  const porCobrar = [...deudoresGlobal].map(d => ({ d, dias: diasDesde(d.fecha) })).filter(x => x.dias >= 7).sort((a,b) => b.dias - a.dias).slice(0,3);
  if (porCobrar.length) add("📞", "Cobra hoy", porCobrar.map(x => `${esc(x.d.nombre)}: ${fmt(x.d.monto)} hace ${x.dias} días <button class="btn-mini" onclick="cobrarWhatsApp('${x.d.id}')">📲 Cobrar</button>`).join(" · ") + "<br>Esa plata te sirve para surtir.", "mal");
  // 1b. Cotizaciones sin respuesta
  const cotPend = cotizacionesGlobal.filter(q => q.estado === "pendiente");
  if (cotPend.length) {
    const viejas = cotPend.filter(q => diasDesde(q.fecha) >= 2).slice(0,3);
    add("📝", `${cotPend.length} cotización(es) esperando respuesta (${fmt(cotPend.reduce((s,q) => s + (q.total||0), 0))})`,
      (viejas.length ? `Llama o escribe a: ${viejas.map(q => `${esc(q.cliente)} (hace ${diasDesde(q.fecha)} días) <button class="btn-mini" onclick="whatsappCotizacion('${q.id}')">📲</button>`).join(" · ")}. ` : "") +
      "Un mensaje a tiempo cierra la venta antes de que compre en otro lado.");
  }
  // 2. Reponer
  const rep = calcReponer(5);
  if (rep.length) add("🔄", "Compra pronto", rep.slice(0,4).map(x => `${esc(x.p.nombre)} (alcanza ~${Math.max(0, Math.round(x.dias))} días)`).join(" · ") + ". Si se acaba, pierdes la venta y el cliente se va a otro lado.", "mal");
  // 3. Ofrecer lo que más deja
  const m60 = margenesDe(ventasGlobal.filter(v => v.fecha >= sumarDias(h, -59)));
  const stockDe = n => productosGlobal.find(p => p.nombre === n)?.stock || 0;
  const estrellas = m60.filter(p => p.n >= 2 && stockDe(p.nombre) > 0 && p.margen >= Math.min(20, margenObjetivo())).sort((a,b) => b.margen - a.margen).slice(0,3);
  if (estrellas.length) add("⭐", "Ofrece lo que más te deja", estrellas.map(p => `${esc(p.nombre)} (${p.margen.toFixed(0)}% de ganancia)`).join(" · ") + ". Ponlos a la vista y ofrécelos cuando alguien compre algo relacionado.", "ok");
  // 4. Subir precio
  const flojos = m60.filter(p => p.total > 0 && p.margen < 10).sort((a,b) => a.margen - b.margen).slice(0,3);
  if (flojos.length) add("💲", "Revisa estos precios", flojos.map(p => `${esc(p.nombre)} solo deja ${p.margen.toFixed(0)}%`).join(" · ") + ". Súbeles un poco: vendiendo lo mismo ganas más.", "mal");
  // 5. Plata quieta
  const q = calcQuieta();
  if (q.quietos.length) add("😴", "Mueve la mercancía quieta", q.quietos.slice(0,2).map(x => `${esc(x.p.nombre)} (${fmt(x.plata)} parados)`).join(" · ") + ". Haz una promoción o un combo con lo que más se vende.");
  // 6. Clientes que no han vuelto
  const clientes = clientesDe(ventasGlobal.filter(v => v.fecha >= sumarDias(h, -179)));
  const perdidos = clientes.filter(x => x.n >= 3 && diasDesde(x.ultima) >= 21).sort((a,b) => b.total - a.total).slice(0,3);
  if (perdidos.length) add("👥", "Clientes que no han vuelto", perdidos.map(x => `${esc(x.nombre)} (hace ${diasDesde(x.ultima)} días)`).join(" · ") + ". Compraban seguido: escríbeles para saber si necesitan algo.");
  // 7. Mejor día
  const porDia = {};
  ventasGlobal.filter(v => v.fecha >= sumarDias(h, -55)).forEach(v => { const d = getDia(v.fecha); porDia[d] = (porDia[d]||0) + (v.total||0); });
  const mejor = Object.entries(porDia).sort((a,b) => b[1] - a[1])[0]?.[0];
  if (mejor && mejor === getDia(h)) add("📆", "Hoy suele ser tu mejor día", "Ten bien surtido lo que más se vende y atiende rápido.", "ok");
  else if (mejor && mejor === getDia(sumarDias(h, 1))) add("📆", `Mañana (${mejor.toLowerCase()}) suele ser tu mejor día`, "Revisa hoy que no te falte nada de lo que más se vende.");
  // 8. Sin meta propia
  if (metaDiaria().sugerida) add("🎯", "Ponle tu meta al negocio", "Escribe abajo cuánto quieres ganar al día. Con una meta clara sabes cada día si vas bien o mal.");
  // 9. Si no hay ventas hoy y ya es tarde
  if (!r.n) add("📝", "Registra las ventas al momento", "Mientras más rápido registres cada venta, más exacto es lo que te dice esta página.");

  el.innerHTML = c.length ? c.join("") : '<p class="empty-txt">✅ Todo en orden. Sigue registrando para recibir consejos.</p>';
}

// ── Apuntes rápidos del día (van al Block de notas) ──
window.guardarApunte = async function() {
  const t = document.getElementById("apunteRapido").value.trim();
  if (!t) { alert("⚠️ Escribe el apunte"); return; }
  try {
    await addDoc(collection(db, "Notas"), { fecha: hoy(), diaSemana: getDia(hoy()), texto: t, creadoEn: new Date().toISOString() });
    document.getElementById("apunteRapido").value = "";
  } catch(e) { alert("❌ " + e.message); }
};
function renderApuntesHoy() {
  const el = document.getElementById("apuntesHoy"); if (!el) return;
  const hoyN = notasGlobal.filter(n => n.fecha === hoy() && n.texto).sort((a,b) => (b.creadoEn||"").localeCompare(a.creadoEn||""));
  el.innerHTML = hoyN.length
    ? hoyN.map(n => `<div class="mov-deuda"><span><small class="estado-det">${horaDe(n.creadoEn)}</small> ${esc(n.texto)}</span><button class="btn-outline btn-sm" onclick="eliminarNota('${n.id}')">🗑️</button></div>`).join("")
    : '<p class="empty-txt" style="padding:12px">Sin apuntes hoy.</p>';
}

// ===== NAVEGACIÓN =====
let seccionActual = "midia";
window.mostrarSeccion = function(id) {
  seccionActual = id;
  if (id === "analisis") renderAnalisis();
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
  const precioVenta = parseMonto(document.getElementById("prodPrecioVenta").value);
  if (!nombre) { alert("⚠️ Ingrese el nombre del producto"); return; }
  if (!categoria) { alert("⚠️ Seleccione la categoría"); return; }
  try {
    await addDoc(collection(db,"Productos"), { nombre, categoria, unidad, tipoStock, stockMin, descripcion, precioVenta, stock:0, costoUnitario:0, creadoEn: new Date().toISOString() });
    alert("✅ Producto creado: " + nombre);
    cancelarNuevoProducto();
    ["prodNombre","prodDescripcion","prodPrecioVenta"].forEach(id=>document.getElementById(id).value="");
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
        ${p.tipoStock !== "granel" ? (() => {
          const pv = precioReferencia(p), m = margenDePrecio(p, pv);
          return pv ? `<div class="prod-fila"><span class="prod-lbl">Precio de venta</span><span class="prod-val">${fmt(pv)} <span class="margen-chip ${claseMargen(m)}">${m === null ? "" : `deja ${m.toFixed(0)}%`}</span></span></div>` +
            (m !== null && m < margenObjetivo() && p.costoUnitario ? `<div class="prod-fila"><span class="prod-lbl">💡 Precio para ganar ${margenObjetivo()}%</span><span class="prod-val">${fmt(precioSugerido(p))}</span></div>` : "")
            : (p.costoUnitario ? `<div class="prod-fila"><span class="prod-lbl">💡 Precio sugerido (${margenObjetivo()}%)</span><span class="prod-val">${fmt(precioSugerido(p))}</span></div>` : "");
        })() : ""}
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
  document.getElementById("editProdPrecioVenta").value = p.precioVenta ? p.precioVenta.toLocaleString("es-CO") : "";
  setText("editProdPrecioAyuda", p.costoUnitario
    ? `Te cuesta ${fmt(p.costoUnitario)}. Para ganar ${margenObjetivo()}% véndelo a ${fmt(precioSugerido(p))}.`
    : "A cuánto lo vendes normalmente. Se llena solo en cada venta.");
  document.getElementById("modalEditarProducto").style.display = "flex";
};

window.guardarEdicionProducto = async function() {
  const id     = document.getElementById("editProdId").value;
  const nombre = document.getElementById("editProdNombre").value.trim();
  const cat    = document.getElementById("editProdCategoria").value;
  const min    = Number(document.getElementById("editProdStockMin").value)||0;
  const ajuste = document.getElementById("editProdStockAjuste").value;
  const desc   = document.getElementById("editProdDescripcion").value.trim();
  const precioVenta = parseMonto(document.getElementById("editProdPrecioVenta").value);
  if (!nombre) { alert("⚠️ El nombre no puede quedar vacío"); return; }
  try {
    const upd = { nombre, categoria: cat, stockMin: min, descripcion: desc, precioVenta };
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
function opcionesProductos() {
  return '<option value="">— Seleccione producto —</option>' +
    productosGlobal.map(p=>`<option value="${p.id}">${esc(p.nombre)} (Stock: ${p.stock||0} ${esc(p.unidad)})</option>`).join("");
}
function poblarSelectsProductos() {
  const opciones = opcionesProductos();
  ["compraProducto"].forEach(sid => {
    const sel = document.getElementById(sid); if(!sel) return;
    const val = sel.value;
    sel.innerHTML = opciones;
    if (val) sel.value = val;
  });
  // Las filas de la factura se crean dinámicamente: se refrescan conservando lo escogido
  document.querySelectorAll("#carrito .carrito-prod").forEach(sel => { const val = sel.value; sel.innerHTML = opciones; sel.value = val; });
  calcularCarrito();
}

// ===== PRECIOS Y MARGEN =====
// Precio con que se ofrece un producto: el que fijó el dueño, o el último al que se vendió
function precioReferencia(p) {
  if (p.precioVenta) return p.precioVenta;
  const ult = ventasGlobal.filter(v => v.productoId === p.id && v.precioUnitario).sort((a,b) => (b.fecha + (b.creadoEn||"")).localeCompare(a.fecha + (a.creadoEn||"")))[0];
  return ult ? ult.precioUnitario : 0;
}
// Precio para lograr el margen objetivo, redondeado a $100 hacia arriba
function precioSugerido(p) {
  const c = p.costoUnitario || 0; if (!c) return 0;
  return Math.ceil(c / (1 - margenObjetivo() / 100) / 100) * 100;
}
function margenDePrecio(p, precio) {
  if (!precio || p.tipoStock === "granel" || !p.costoUnitario) return null;
  return (precio - p.costoUnitario) / precio * 100;
}
function claseMargen(m) {
  if (m === null) return "";
  return m < 0 ? "rojo" : m < margenObjetivo() * 0.6 ? "amarillo" : "verde";
}

// ===== FACTURA: VARIOS PRODUCTOS =====
function filaCarritoHtml(item = {}) {
  return `<div class="carrito-fila">
    <select class="carrito-prod">${opcionesProductos()}</select>
    <input type="number" class="carrito-cant" placeholder="Cant." min="0.01" step="0.01" value="${item.cantidad ?? ""}">
    <input type="text" class="carrito-precio" placeholder="Precio c/u" inputmode="numeric" value="${item.precio ? item.precio.toLocaleString("es-CO") : ""}">
    <span class="carrito-sub">$0</span>
    <button class="btn-rojo btn-sm" title="Quitar" onclick="quitarFilaCarrito(this)">🗑️</button>
    <div class="carrito-info"></div>
  </div>`;
}

window.agregarFilaCarrito = function(item) {
  const cont = document.getElementById("carrito"); if (!cont) return;
  cont.insertAdjacentHTML("beforeend", filaCarritoHtml(item));
  const fila = cont.lastElementChild;
  if (item?.productoId) fila.querySelector(".carrito-prod").value = item.productoId;
  calcularCarrito();
};

window.quitarFilaCarrito = function(btn) {
  btn.closest(".carrito-fila").remove();
  if (!document.querySelector("#carrito .carrito-fila")) agregarFilaCarrito();
  calcularCarrito();
};

function leerCarrito() {
  return [...document.querySelectorAll("#carrito .carrito-fila")].map(f => {
    const prod = productosGlobal.find(p => p.id === f.querySelector(".carrito-prod").value);
    const cantidad = parseFloat(f.querySelector(".carrito-cant").value) || 0;
    const precio = parseMonto(f.querySelector(".carrito-precio").value);
    return { fila: f, prod, cantidad, precio, total: cantidad * precio };
  });
}

window.calcularCarrito = function() {
  const filas = leerCarrito();
  let total = 0, ganancia = 0, conCosto = 0;
  const avisos = [];
  filas.forEach(r => {
    r.fila.querySelector(".carrito-sub").textContent = fmt(r.total);
    const info = r.fila.querySelector(".carrito-info");
    if (!r.prod) { info.innerHTML = ""; return; }
    total += r.total;
    const partes = [];
    if (r.prod.tipoStock !== "granel") {
      partes.push(`Quedan ${r.prod.stock||0} ${esc(r.prod.unidad)}`);
      if (r.cantidad > (r.prod.stock||0)) partes.push(`<span class="txt-rojo">⚠️ no alcanza el stock</span>`);
    }
    const m = margenDePrecio(r.prod, r.precio);
    if (m !== null) {
      const g = r.total - r.cantidad * r.prod.costoUnitario;
      ganancia += g; conCosto += r.total;
      partes.push(`<span class="margen-chip ${claseMargen(m)}">${m < 0 ? "🔴 Pierdes" : m < margenObjetivo() * 0.6 ? "🟡 Ganas" : "🟢 Ganas"} ${fmt(Math.abs(g))} (${m.toFixed(0)}%)</span>`);
      if (m < 0) avisos.push(`🚨 <strong>${esc(r.prod.nombre)}</strong> está por debajo de lo que te costó (${fmt(r.prod.costoUnitario)} c/u).`);
      if (m >= 0 && m < margenObjetivo() * 0.6) partes.push(`Para ganar ${margenObjetivo()}%: ${fmt(precioSugerido(r.prod))}`);
    } else if (r.prod.tipoStock === "granel") partes.push("Granel: la ganancia se ve en el balance del volco");
    info.innerHTML = partes.join(" · ");
  });
  const margen = conCosto ? ganancia / conCosto * 100 : null;
  const tot = document.getElementById("carritoTotales");
  if (tot) tot.innerHTML = total ? `
    ${filaEstado("💰 Total de la factura", total, { cls: "total" })}
    ${margen !== null ? filaEstado("📈 Te deja de ganancia", ganancia, { cls: margen >= margenObjetivo() * 0.6 ? "pos" : "neg", detalle: `Margen ${margen.toFixed(1)}% (tu objetivo: ${margenObjetivo()}%)` }) : ""}` : "";
  const av = document.getElementById("carritoAvisos");
  if (av) av.innerHTML = avisos.map(a => `<div class="msg-estado mal">${a}</div>`).join("");
};

// Cuando se escoge un producto, el precio se llena solo
function alCambiarProductoCarrito(sel) {
  const p = productosGlobal.find(x => x.id === sel.value);
  const inp = sel.closest(".carrito-fila").querySelector(".carrito-precio");
  if (p && (!inp.value || inp.dataset.auto === "1")) {
    // Si el último precio quedó por debajo del costo, no se repite el error: se usa el sugerido
    const ref = precioReferencia(p);
    const pr = ref && (!p.costoUnitario || ref >= p.costoUnitario) ? ref : (precioSugerido(p) || ref);
    inp.value = pr ? pr.toLocaleString("es-CO") : "";
    inp.dataset.auto = "1";
  }
  const cant = sel.closest(".carrito-fila").querySelector(".carrito-cant");
  if (!cant.value) cant.focus();
}

// ── Cliente: datos que ayudan antes de vender ──
function deudaDeCliente(nombre) {
  const n = (nombre||"").trim().toLowerCase(); if (!n) return [];
  return deudoresGlobal.filter(d => d.nombre.trim().toLowerCase() === n);
}
window.mostrarInfoCliente = function() {
  const el = document.getElementById("infoCliente"); if (!el) return;
  const nombre = document.getElementById("ventaCliente").value.trim();
  if (!nombre) { el.innerHTML = ""; return; }
  const deudas = deudaDeCliente(nombre);
  const debe = deudas.reduce((s,d) => s + (d.monto||0), 0);
  const dias = deudas.length ? Math.max(...deudas.map(d => diasDesde(d.fecha))) : 0;
  const compras = clientesDe(ventasGlobal).find(c => c.nombre.toLowerCase() === nombre.toLowerCase());
  const tel = document.getElementById("ventaTelefono");
  const telGuardado = deudas.find(d => d.telefono)?.telefono || cotizacionesGlobal.find(c => (c.cliente||"").toLowerCase() === nombre.toLowerCase() && c.telefono)?.telefono;
  if (tel && !tel.value && telGuardado) tel.value = telGuardado;
  const partes = [];
  if (compras) partes.push(`👤 Cliente conocido: ${compras.n} compra(s) por ${fmt(compras.total)} · última hace ${diasDesde(compras.ultima)} días`);
  if (debe) partes.push(`<span class="txt-rojo">🧾 Ya debe ${fmt(debe)}${dias ? ` (hace ${dias} días)` : ""}</span>`);
  const lim = metasGlobal.limiteFiado;
  if (lim && debe >= lim) partes.push(`<span class="txt-rojo">⛔ Ya llegó a tu límite de fiado (${fmt(lim)})</span>`);
  el.innerHTML = partes.length ? `<div class="msg-estado ${debe ? "mal" : "info"}">${partes.join("<br>")}</div>` : "";
};

function poblarListaClientes() {
  const dl = document.getElementById("listaClientes"); if (!dl) return;
  const nombres = new Set([...ventasGlobal.map(v => (v.cliente||"").trim()), ...deudoresGlobal.map(d => d.nombre.trim()), ...cotizacionesGlobal.map(c => (c.cliente||"").trim())].filter(Boolean));
  dl.innerHTML = [...nombres].sort().map(n => `<option value="${esc(n)}">`).join("");
}

window.guardarVenta = async function() {
  const fecha       = document.getElementById("ventaFecha").value;
  const cliente     = document.getElementById("ventaCliente").value.trim();
  const telefono    = document.getElementById("ventaTelefono").value.trim();
  const observacion = document.getElementById("ventaObservacion").value.trim();
  const fiado       = document.querySelector("input[name='ventaPago']:checked")?.value === "fiado";
  const cotId       = document.getElementById("ventaCotizacionId").value;
  const filas       = leerCarrito().filter(r => r.prod || r.cantidad || r.precio);

  if (!fecha)    { alert("⚠️ Ingrese la fecha"); return; }
  if (fiado && !cliente) { alert("⚠️ Para una venta fiada escribe el nombre del cliente"); return; }
  if (!filas.length) { alert("⚠️ Agrega al menos un producto"); return; }
  for (const r of filas) {
    if (!r.prod)         { alert("⚠️ Falta escoger un producto en una de las filas"); return; }
    if (r.cantidad <= 0) { alert(`⚠️ Falta la cantidad de ${r.prod.nombre}`); return; }
    if (r.precio <= 0)   { alert(`⚠️ Falta el precio de ${r.prod.nombre}`); return; }
  }
  const total = filas.reduce((s,r) => s + r.total, 0);

  // Avisos antes de vender
  const sinStock = filas.filter(r => r.prod.tipoStock === "contable" && r.cantidad > (r.prod.stock||0));
  if (sinStock.length && !confirm(`⚠️ No alcanza el stock de: ${sinStock.map(r => `${r.prod.nombre} (hay ${r.prod.stock||0})`).join(", ")}.\n¿Registrar la venta de todas formas?`)) return;
  const perdida = filas.filter(r => (margenDePrecio(r.prod, r.precio) ?? 0) < 0);
  if (perdida.length && !confirm(`🚨 Estás vendiendo por debajo de lo que te costó: ${perdida.map(r => `${r.prod.nombre} a ${fmt(r.precio)} (te costó ${fmt(r.prod.costoUnitario)})`).join(", ")}.\n¿Seguir de todas formas?`)) return;
  if (fiado) {
    const deudas = deudaDeCliente(cliente);
    const debe = deudas.reduce((s,d) => s + (d.monto||0), 0);
    const dias = deudas.length ? Math.max(...deudas.map(d => diasDesde(d.fecha))) : 0;
    const lim = metasGlobal.limiteFiado;
    if (lim && debe + total > lim && !confirm(`⛔ ${cliente} ya debe ${fmt(debe)}. Con esta venta quedaría debiendo ${fmt(debe + total)}, más que tu límite de ${fmt(lim)}.\n¿Fiarle de todas formas?`)) return;
    if (dias > 30 && !confirm(`⚠️ ${cliente} tiene una deuda de hace ${dias} días sin pagar (${fmt(debe)}).\n¿Seguro que le vas a fiar más?`)) return;
  }

  try {
    const fiados = [];
    for (const r of filas) {
      const { id: ventaId, total: t } = await registrarVentaDoc(r.prod, { fecha, cliente, cantidad: r.cantidad, precio: r.precio, observacion, fiado });
      fiados.push({ monto: t, nota: `${r.cantidad} ${r.prod.unidad} de ${r.prod.nombre}`, ventaId });
    }
    if (fiado) await anotarFiadoVarios(cliente, fecha, fiados, telefono);
    if (cotId) await updateDoc(doc(db, "Cotizaciones", cotId), { estado: "vendida", vendidaEn: new Date().toISOString(), ventaIds: fiados.map(f => f.ventaId) });
    const enviar = telefono && confirm(`✅ Venta registrada: ${fmt(total)}${fiado ? `\n🧾 Fiado: se anotó la deuda de ${cliente}` : ""}\n\n¿Le mandas el comprobante por WhatsApp a ${cliente || "el cliente"}?`);
    if (enviar) abrirWhatsApp(telefono, textoFactura("venta", { cliente, fecha, filas, total, fiado }));
    else if (!telefono) alert(`✅ Venta registrada: ${fmt(total)}${fiado ? `\n🧾 Fiado: se anotó la deuda de ${cliente}` : ""}`);
    limpiarFormVenta();
  } catch(e) { alert("❌ Error: "+e.message); }
};

// ===== COTIZACIONES =====
window.guardarCotizacion = async function() {
  const fecha    = document.getElementById("ventaFecha").value || hoy();
  const cliente  = document.getElementById("ventaCliente").value.trim();
  const telefono = document.getElementById("ventaTelefono").value.trim();
  const obs      = document.getElementById("ventaObservacion").value.trim();
  const filas    = leerCarrito().filter(r => r.prod && r.cantidad > 0 && r.precio > 0);
  if (!cliente) { alert("⚠️ Escribe el nombre del cliente para poder hacerle seguimiento a la cotización"); return; }
  if (!filas.length) { alert("⚠️ Agrega al menos un producto con cantidad y precio"); return; }
  const total = filas.reduce((s,r) => s + r.total, 0);
  try {
    await addDoc(collection(db, "Cotizaciones"), {
      fecha, cliente, telefono, observacion: obs, total, estado: "pendiente",
      items: filas.map(r => ({ productoId: r.prod.id, nombre: r.prod.nombre, unidad: r.prod.unidad, cantidad: r.cantidad, precio: r.precio })),
      creadoEn: new Date().toISOString()
    });
    const enviar = confirm(`📝 Cotización guardada para ${cliente}: ${fmt(total)}.\nNo se descontó nada del inventario.\n\n¿Se la mandas por WhatsApp?`);
    if (enviar) abrirWhatsApp(telefono, textoFactura("cotizacion", { cliente, fecha, filas, total }));
    limpiarFormVenta();
  } catch(e) { alert("❌ " + e.message); }
};

function renderCotizaciones() {
  const el = document.getElementById("listaCotizaciones"); if (!el) return;
  const pend = cotizacionesGlobal.filter(c => c.estado === "pendiente");
  if (!pend.length) { el.innerHTML = '<p class="empty-txt">No hay cotizaciones pendientes.</p>'; return; }
  const totalPend = pend.reduce((s,c) => s + (c.total||0), 0);
  el.innerHTML = `<div class="msg-estado info">💡 Tienes <strong>${pend.length}</strong> cotización(es) por <strong>${fmt(totalPend)}</strong> esperando respuesta. Llama a los clientes: es plata que puede entrar.</div>` +
    listaPlegable("cotizaciones", pend.map(c => {
      const dias = diasDesde(c.fecha);
      return `<div class="reg-card">
        <div class="reg-head cobro-h">
          <div class="reg-head-left"><h4>📝 ${esc(c.cliente)}</h4><p>${c.fecha} · hace ${dias} día(s)${c.telefono ? ` · 📱 ${esc(c.telefono)}` : ""}</p></div>
          <div class="reg-monto">${fmt(c.total)}</div>
        </div>
        <div class="reg-body" style="flex-direction:column">${(c.items||[]).map(i => `<div class="mov-deuda"><span>${i.cantidad} ${esc(i.unidad||"")} de ${esc(i.nombre)}</span><strong>${fmt(i.cantidad * i.precio)}</strong></div>`).join("")}</div>
        <div class="reg-actions" style="flex-wrap:wrap">
          <button class="btn-verde btn-sm" onclick="cargarCotizacion('${c.id}')">🛒 Convertir en venta</button>
          <button class="btn-outline btn-sm" onclick="whatsappCotizacion('${c.id}')">📲 WhatsApp</button>
          <button class="btn-outline btn-sm" onclick="marcarCotizacion('${c.id}','perdida')">❌ No la compró</button>
          <button class="btn-rojo btn-sm" onclick="eliminarCotizacion('${c.id}')">🗑️</button>
        </div>
        <small class="ayuda" style="padding:0 16px 10px;background:#f8f9fb">🛒 Convertir: la pasa al formulario de arriba para registrarla como venta (puedes cambiar cantidades) · ❌ No la compró: sale de la lista y cuenta como perdida en el Análisis</small>
      </div>`;
    }), 5, "cotizaciones más");
}

window.cargarCotizacion = function(id) {
  const c = cotizacionesGlobal.find(x => x.id === id); if (!c) return;
  limpiarFormVenta();
  document.getElementById("ventaCotizacionId").value = id;
  document.getElementById("ventaCliente").value = c.cliente || "";
  document.getElementById("ventaTelefono").value = c.telefono || "";
  document.getElementById("ventaObservacion").value = c.observacion || "";
  document.getElementById("carrito").innerHTML = "";
  (c.items||[]).forEach(i => agregarFilaCarrito(i));
  document.getElementById("ventaDeCotizacion").innerHTML = `<div class="msg-estado info">📝 Estás convirtiendo la cotización de <strong>${esc(c.cliente)}</strong> del ${c.fecha}. Revisa cantidades y precios y toca <strong>Registrar venta</strong>.</div>`;
  mostrarInfoCliente();
  document.getElementById("formVenta").scrollIntoView({ behavior: "smooth" });
};

window.marcarCotizacion = async function(id, estado) {
  if (estado === "perdida" && !confirm("❌ ¿El cliente no compró? La cotización sale de la lista y queda como perdida.")) return;
  try { await updateDoc(doc(db, "Cotizaciones", id), { estado, cerradaEn: new Date().toISOString() }); }
  catch(e) { alert("❌ " + e.message); }
};
window.eliminarCotizacion = async function(id) {
  if (!confirm("⚠️ ¿Eliminar esta cotización?")) return;
  try { await deleteDoc(doc(db, "Cotizaciones", id)); } catch(e) { alert("❌ " + e.message); }
};

// ===== WHATSAPP =====
const NOMBRE_NEGOCIO = "Materiales de Construcción";
function abrirWhatsApp(telefono, texto) {
  let num = String(telefono||"").replace(/\D/g, "");
  if (num.length === 10 && num.startsWith("3")) num = "57" + num; // celular colombiano sin indicativo
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(texto)}`, "_blank");
}
function textoFactura(tipo, { cliente, fecha, filas, total, fiado }) {
  const lineas = filas.map(r => `• ${r.cantidad} ${r.prod?.unidad ?? r.unidad ?? ""} ${r.prod?.nombre ?? r.nombre} — ${fmt(r.total ?? r.cantidad * r.precio)}`).join("\n");
  return (tipo === "cotizacion"
    ? `Hola${cliente ? " " + cliente : ""} 👋\nTe comparto la *cotización* de ${NOMBRE_NEGOCIO} (${fecha}):\n\n${lineas}\n\n*Total: ${fmt(total)}*\n\nPrecios sujetos a disponibilidad. ¡Quedamos atentos para separarte el material!`
    : `Hola${cliente ? " " + cliente : ""} 👋\n*Comprobante de compra* — ${NOMBRE_NEGOCIO} (${fecha}):\n\n${lineas}\n\n*Total: ${fmt(total)}*${fiado ? "\n🧾 Queda pendiente de pago." : "\n✅ Pagado."}\n\n¡Gracias por tu compra!`);
}
window.whatsappCarrito = function() {
  const filas = leerCarrito().filter(r => r.prod && r.cantidad > 0 && r.precio > 0);
  if (!filas.length) { alert("⚠️ Agrega al menos un producto con cantidad y precio"); return; }
  const cliente = document.getElementById("ventaCliente").value.trim();
  abrirWhatsApp(document.getElementById("ventaTelefono").value, textoFactura("cotizacion", { cliente, fecha: document.getElementById("ventaFecha").value || hoy(), filas, total: filas.reduce((s,r) => s + r.total, 0) }));
};
window.whatsappCotizacion = function(id) {
  const c = cotizacionesGlobal.find(x => x.id === id); if (!c) return;
  abrirWhatsApp(c.telefono, textoFactura("cotizacion", { cliente: c.cliente, fecha: c.fecha, filas: c.items || [], total: c.total }));
};
window.cobrarWhatsApp = async function(id) {
  const d = deudoresGlobal.find(x => x.id === id); if (!d) return;
  let tel = d.telefono;
  if (!tel) {
    tel = (prompt(`📱 Celular de ${d.nombre} (se guarda para la próxima vez):`) || "").trim();
    if (!tel) return;
    try { await updateDoc(doc(db, "Deudores", id), { telefono: tel }); } catch(e) {}
  }
  const dias = diasDesde(d.fecha);
  abrirWhatsApp(tel, `Hola ${d.nombre} 👋, te saluda ${NOMBRE_NEGOCIO}.\nTe recuerdo que tienes un saldo pendiente de *${fmt(d.monto)}* desde el ${d.fecha}${dias > 1 ? ` (hace ${dias} días)` : ""}.\n¿Cuándo puedes pasar a abonar? ¡Muchas gracias!`);
};

// ===== PEDIDO SUGERIDO =====
function calcPedido(diasCobertura) {
  const hace30 = sumarDias(hoy(), -29), vend = {};
  ventasGlobal.filter(v => v.fecha >= hace30 && v.tipoStock !== "granel").forEach(v => { vend[v.productoId] = (vend[v.productoId]||0) + (v.cantidad||0); });
  return productosGlobal.filter(p => p.tipoStock !== "granel").map(p => {
    const ritmo = (vend[p.id]||0) / 30, stock = p.stock||0;
    let pedir = Math.ceil(ritmo * diasCobertura - stock);
    // Lo que no se ha vendido pero quedó por debajo del mínimo, se repone hasta el doble del mínimo
    if (pedir <= 0 && p.stockMin && stock <= p.stockMin && ritmo > 0) pedir = Math.ceil(p.stockMin * 2 - stock);
    return { p, ritmo, stock, pedir, costo: Math.max(0, pedir) * (p.costoUnitario||0) };
  }).filter(x => x.pedir > 0).sort((a,b) => (a.stock / (a.ritmo || 1e-9)) - (b.stock / (b.ritmo || 1e-9)));
}
window.renderPedido = function() {
  const el = document.getElementById("pedidoSugerido"); if (!el) return;
  const dias = Number(document.getElementById("pedidoDias")?.value || 15);
  const lista = calcPedido(dias);
  if (!lista.length) { el.innerHTML = '<p class="empty-txt">✅ Con lo que tienes alcanza para ese tiempo. No necesitas comprar nada por ahora.</p>'; return; }
  const total = lista.reduce((s,x) => s + x.costo, 0);
  el.innerHTML = `<div class="tabla-scroll"><table class="informe-tabla">
    <tr><th>Producto</th><th>Tienes</th><th>Vendes al día</th><th>Te alcanza</th><th>Comprar</th><th>Costo aprox.</th></tr>
    ${lista.map(x => `<tr>
      <td><strong>${esc(x.p.nombre)}</strong></td><td>${x.stock} ${esc(x.p.unidad)}</td>
      <td>${x.ritmo < 1 ? x.ritmo.toFixed(1) : Math.round(x.ritmo)}</td>
      <td style="color:${x.stock / (x.ritmo||1e-9) <= 3 ? "var(--rojo)" : "inherit"}">${x.ritmo ? `~${Math.max(0, Math.round(x.stock / x.ritmo))} días` : "—"}</td>
      <td><strong>${x.pedir} ${esc(x.p.unidad)}</strong></td><td>${x.p.costoUnitario ? fmt(x.costo) : "—"}</td></tr>`).join("")}
    <tr class="total-row"><td colspan="5">TOTAL APROXIMADO</td><td>${fmt(total)}</td></tr>
  </table></div>` +
  (ultimaCaja && total > ultimaCaja.caja ? `<div class="msg-estado mal">⚠️ El pedido (${fmt(total)}) es más de lo que hay en caja (${fmt(ultimaCaja.caja)}). Empieza por los de arriba, que son los que se acaban primero.</div>` : "");
};
window.whatsappPedido = function() {
  const dias = Number(document.getElementById("pedidoDias")?.value || 15);
  const lista = calcPedido(dias);
  if (!lista.length) { alert("✅ No hay nada que pedir por ahora."); return; }
  abrirWhatsApp("", `Hola 👋, de ${NOMBRE_NEGOCIO} quiero hacer este pedido:\n\n${lista.map(x => `• ${x.pedir} ${x.p.unidad} de ${x.p.nombre}`).join("\n")}\n\n¿Me confirmas precios y cuándo lo pueden traer? ¡Gracias!`);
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

window.limpiarFormVenta = function() {
  ["ventaCliente","ventaTelefono","ventaObservacion","ventaCotizacionId"].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=""; });
  document.getElementById("ventaFecha") && (document.getElementById("ventaFecha").value=hoy());
  const contado = document.querySelector("input[name='ventaPago'][value='contado']"); if(contado) contado.checked = true;
  ["ventaDeCotizacion","infoCliente"].forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = ""; });
  const car = document.getElementById("carrito"); if (car) car.innerHTML = "";
  agregarFilaCarrito();
};

function renderVentas(lista) {
  const container = document.getElementById("listaVentas"); if(!container) return;
  let data = lista ? [...lista] : [...ventasGlobal];
  data.sort((a,b) => {
    if (b.fecha !== a.fecha) return b.fecha.localeCompare(a.fecha);
    return (b.creadoEn||"").localeCompare(a.creadoEn||"");
  });
  if (!data.length) { container.innerHTML='<p class="empty-txt">No hay ventas registradas.</p>'; return; }
  container.innerHTML = listaPlegable("ventas", data.map(v => `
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
    </div>`), 10, "ventas más");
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
  if (precio <= 0) { alert("⚠️ Ingrese el precio de venta"); return; }
  const diferencia = total - (v.total||0);
  try {
    await updateDoc(doc(db,"Ventas",id), { cliente, precioUnitario:precio, total, gananciaVenta:total-costo, observacion:obs });
    // Si era fiada, la deuda del cliente cambia con el precio
    const dAfuera = v.fiado ? await ajustarFiado(id, diferencia) : 0;
    if (esAntesDelCuadre(v.creadoEn)) await compensarCuadre({ ventas: diferencia, afuera: dAfuera });
    alert("✅ Venta actualizada" + (v.fiado && diferencia ? `\n🧾 La deuda del cliente también se ajustó ${diferencia > 0 ? "+" : "−"}${fmt(Math.abs(diferencia))}` : ""));
    cerrarModal("modalEditarVenta");
  } catch(e) { alert("❌ "+e.message); }
};

window.eliminarVenta = async function(id, prodId, cantidad) {
  if (!esAdmin) return;
  const v = ventasGlobal.find(x=>x.id===id);
  if (!confirm("⚠️ ¿Eliminar esta venta? El stock se devolverá." + (v?.fiado ? "\nTambién se le quitará ese valor a la deuda del cliente." : ""))) return;
  try {
    await deleteDoc(doc(db,"Ventas",id));
    const bajaAfuera = v?.fiado ? await quitarFiado(id) : 0;
    if (v && esAntesDelCuadre(v.creadoEn)) await compensarCuadre({ ventas: -(v.total||0), afuera: -bajaAfuera });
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
    // Si la venta es de antes del conteo, esa plata nunca estuvo en la caja contada
    if (esAntesDelCuadre(v.creadoEn)) await compensarCuadre({ afuera: v.total||0 });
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
      await revisarPrecioTrasCompra(prod, costoActual, costoUnitario, costoPromedio);
    } else {
      // Granel: actualizar costo de referencia solamente
      await updateDoc(doc(db, "Productos", prodId), { ultimoCompraCosto: costoTotal });
      alert(`✅ Compra registrada\n🪣 ${prod.nombre} (granel)\n💵 Pagaste: ${fmt(costoTotal)}\n📈 La ganancia se verá conforme vayas vendiendo`);
    }

    limpiarFormCompra();
  } catch(e) { alert("❌ " + e.message); }
};

// Si el proveedor subió el precio, el precio de venta puede quedar dejando poca ganancia: se avisa y se ofrece corregirlo
async function revisarPrecioTrasCompra(prod, costoAntes, costoNuevo, costoPromedio) {
  if (!costoAntes || costoNuevo <= costoAntes * 1.03) return;
  const subio = (costoNuevo - costoAntes) / costoAntes * 100;
  const p = { ...prod, costoUnitario: costoPromedio };
  const pv = prod.precioVenta || precioReferencia(prod);
  const sug = precioSugerido(p);
  const mAhora = pv ? (pv - costoPromedio) / pv * 100 : null;
  if (pv && mAhora >= margenObjetivo()) {
    alert(`📈 Ojo: ${prod.nombre} te salió ${subio.toFixed(0)}% más caro (${fmt(costoAntes)} → ${fmt(costoNuevo)}).\nCon tu precio de ${fmt(pv)} todavía ganas ${mAhora.toFixed(0)}%, así que vas bien.`);
    return;
  }
  const msg = `📈 ${prod.nombre} te salió ${subio.toFixed(0)}% más caro (${fmt(costoAntes)} → ${fmt(costoNuevo)}).\n` +
    (pv ? `Con tu precio de ${fmt(pv)} ahora ${mAhora < 0 ? `pierdes ${Math.abs(mAhora).toFixed(0)}% en cada venta` : `ganas solo ${mAhora.toFixed(0)}%`}.\n` : "") +
    `\n¿Quieres poner el precio de venta en ${fmt(sug)} para ganar ${margenObjetivo()}%?`;
  if (sug && confirm(msg)) {
    try { await updateDoc(doc(db, "Productos", prod.id), { precioVenta: sug }); } catch(e) { alert("❌ " + e.message); }
  }
}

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
  container.innerHTML = listaPlegable("compras", data.map(c => {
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
  }), 10, "compras más");
}

window.eliminarCompra = async function(id, prodId, cantidad) {
  if (!esAdmin||!confirm("⚠️ ¿Eliminar esta compra? El stock se descontará.")) return;
  const c = comprasGlobal.find(x => x.id === id);
  try {
    await deleteDoc(doc(db,"Compras",id));
    if (c && esAntesDelCuadre(c.creadoEn)) await compensarCuadre({ compras: -compraDeCaja(c) });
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
  container.innerHTML = listaPlegable("gastos", gastosGlobal.map(g => {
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
  }), 10, "gastos más");
}

window.eliminarGasto = async function(id) {
  if (!esAdmin||!confirm("⚠️ ¿Eliminar este gasto?")) return;
  const g = gastosGlobal.find(x => x.id === id);
  try {
    await deleteDoc(doc(db,"Gastos",id));
    if (g && esAntesDelCuadre(g.creadoEn)) await compensarCuadre({ gastos: -gastoDeCaja(g) });
  } catch(e) { alert("❌ "+e.message); }
};

// ===== INFORMES =====
window.generarInforme = function() {
  const desde = document.getElementById("informeDesde")?.value;
  const hasta = document.getElementById("informeHasta")?.value;
  if (!desde||!hasta) { alert("⚠️ Seleccione el rango de fechas"); return; }

  const ventas  = ventasGlobal.filter(v=>v.fecha>=desde&&v.fecha<=hasta);
  const compras = comprasGlobal.filter(c=>c.fecha>=desde&&c.fecha<=hasta);
  const gastos  = gastosGlobal.filter(g=>g.fecha>=desde&&g.fecha<=hasta);
  const totVentas  = ventas.reduce((s,v)=>s+(v.total||0),0);
  const totCompras = compras.reduce((s,c)=>s+(c.costoTotal||0),0);
  const totGastos  = gastos.reduce((s,g)=>s+(g.monto||0),0);
  // Misma cuenta que el Resumen: ganancia de lo vendido (y balance de granel) − gastos
  const totGanancia = gananciaDe(ventas, compras, gastos);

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

  const ganProductos = Object.values(porProd).reduce((s,d)=>s+d.ganancia,0);

  // Lo que deben hoy (Deudas y Notas) + cuentas por cobrar del sistema anterior que sigan pendientes
  const pendientes = cobrosGlobal.filter(c=>c.estado==="pendiente");
  const totDeudores = deudoresGlobal.reduce((s,d)=>s+(d.monto||0),0);
  const totPendiente = totDeudores + pendientes.reduce((s,c)=>s+(c.monto||0),0);

  const panel = document.getElementById("panelInforme");
  panel.style.display = "block";
  panel.innerHTML = `
    <div class="informe-seccion">
      <h3>📊 Resumen del Período: ${desde} al ${hasta}</h3>
      <div class="informe-resumen-grid">
        <div class="inf-res-box v"><div class="inf-res-lbl">Total Ventas</div><div class="inf-res-val">${fmt(totVentas)}</div></div>
        <div class="inf-res-box a"><div class="inf-res-lbl">Compras (mercancía)</div><div class="inf-res-val">${fmt(totCompras)}</div></div>
        <div class="inf-res-box r"><div class="inf-res-lbl">Gastos</div><div class="inf-res-val">${fmt(totGastos)}</div></div>
        <div class="inf-res-box ${totGanancia>=0?'v':'r'}"><div class="inf-res-lbl">Ganancia Neta</div><div class="inf-res-val">${fmt(totGanancia)}</div></div>
        <div class="inf-res-box n"><div class="inf-res-lbl">Te deben hoy</div><div class="inf-res-val">${fmt(totPendiente)}</div></div>
      </div>
      <small class="ayuda" style="margin-top:8px">La ganancia neta es lo que dejó lo vendido (precio − costo) menos los gastos. Las compras de mercancía no se restan completas porque esa plata sigue en la bodega; solo los cargamentos a granel se restan al comprarlos.</small>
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
        <tr class="total-row"><td><strong>TOTAL (antes de gastos)</strong></td><td>${ventas.length}</td><td>—</td><td>${fmt(totVentas)}</td><td>—</td><td>${fmt(ganProductos)}</td><td>${totVentas>0?((ganProductos/totVentas)*100).toFixed(1):0}%</td></tr>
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
      <h3>🧾 Los que deben hoy</h3>
      <table class="informe-tabla">
        <tr><th>Nombre</th><th>Tipo</th><th>Debe desde</th><th>Días</th><th>Debe</th></tr>
        ${deudoresGlobal.length ? deudoresGlobal.map(d=>`
          <tr>
            <td><strong>${esc(d.nombre)}</strong></td>
            <td>${TIPOS_DEUDA[tipoDeuda(d)]}</td>
            <td>${d.fecha}</td>
            <td style="${diasDesde(d.fecha)>30?'color:#e74c3c;font-weight:800':''}">${diasDesde(d.fecha)}</td>
            <td>${fmt(d.monto)}</td>
          </tr>`).join("") : '<tr><td colspan="5" style="text-align:center;color:#6b7c93">Nadie debe nada 🎉</td></tr>'}
        ${deudoresGlobal.length?`<tr class="total-row"><td colspan="4"><strong>TOTAL</strong></td><td>${fmt(totDeudores)}</td></tr>`:""}
      </table>
    </div>

    ${pendientes.length ? `<div class="informe-seccion">
      <h3>📋 Cuentas por cobrar del sistema anterior</h3>
      <small class="ayuda" style="margin-bottom:10px">Son de antes de que existiera “Deudas y Notas”. Márcalas como cobradas cuando te paguen.</small>
      <table class="informe-tabla">
        <tr><th>Cliente</th><th>Producto</th><th>Monto</th><th>Fecha pago</th><th>Estado</th>${esAdmin?"<th>Acción</th>":""}</tr>
        ${pendientes.map(c=>`
          <tr>
            <td>${c.cliente||"—"}</td>
            <td>${c.productoNombre||"—"}</td>
            <td>${fmt(c.monto)}</td>
            <td>${c.fechaPago||"—"}</td>
            <td><span class="pendiente-badge">PENDIENTE</span></td>
            ${esAdmin?`<td><button class="btn-verde btn-sm" onclick="marcarCobrado('${c.id}')">✅ Cobrado</button></td>`:""}
          </tr>`).join("")}
      </table>
    </div>` : ""}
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
  aplicarFormateo("gastoMonto",  "gastoMontoValue");
  // Factura: filas dinámicas, se manejan por delegación
  const car = document.getElementById("carrito");
  car?.addEventListener("input", e => {
    if (e.target.classList.contains("carrito-precio")) {
      const n = parseMonto(e.target.value);
      e.target.value = n ? n.toLocaleString("es-CO") : "";
      e.target.dataset.auto = "0"; // el precio lo puso la persona: no se reemplaza
    }
    calcularCarrito();
  });
  car?.addEventListener("change", e => {
    if (e.target.classList.contains("carrito-prod")) alCambiarProductoCarrito(e.target);
    calcularCarrito();
  });
  agregarFilaCarrito();
  document.getElementById("ventaCliente")?.addEventListener("input", mostrarInfoCliente);
  ["prodPrecioVenta","editProdPrecioVenta","metaLimiteFiado"].forEach(id => aplicarFormateo(id, ""));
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
  ["deudaMonto","movDeudaMonto","diaConteo","metaGanancia","partirMonto"].forEach(id => aplicarFormateo(id, ""));
  document.getElementById("partirMonto")?.addEventListener("input", calcularPreviewParticion);
  aplicarFormateo("cuadreMonto", "");
  document.getElementById("cuadreMonto")?.addEventListener("input", calcularPreviewCuadre);
  // Formateo precio unitario compra contable
  const cuInp = document.getElementById("compraCostoUnitarioInput");
  if (cuInp) {
    cuInp.addEventListener("input", function() {
      const n = parseMonto(this.value);
      this.value = n ? n.toLocaleString("es-CO") : "";
      calcularCostoUnitario();
    });
  }
});

export { db, auth, ventasGlobal, comprasGlobal, gastosGlobal, productosGlobal, cobrosGlobal };