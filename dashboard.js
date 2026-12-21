// Tablero de jefatura: lee los vouchers de Firestore y muestra KPI y gráficos de tonelaje.
const C = window.APP_CONFIG;
firebase.initializeApp(C.firebase);
const auth = firebase.auth();
const db = firebase.firestore();

const $ = (s) => document.querySelector(s);
const PALETA = ['#E08A00', '#1F2A37', '#2563EB', '#16A34A', '#DC2626', '#7C3AED', '#0891B2', '#CA8A04', '#DB2777', '#65A30D'];
const toT = (kg) => Number(kg || 0) / 1000;
const fmt = (n) => Number(n || 0).toLocaleString('es-CL', { maximumFractionDigits: 1 });
const correoDeRut = (rut) => rut.replace(/[.\-\s]/g, '').toLowerCase() + '@pesajes.app';

let docs = [];
let granularidad = 'dia';
const charts = {};

// ---------- Períodos (en hora local de Chile) ----------
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function clavePeriodo(iso, g) {
  const t = new Date(iso);
  const d = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  if (g === 'dia') return ymd(d);
  if (g === 'mes') return ymd(d).slice(0, 7);
  const lunes = new Date(d);
  lunes.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return 'Sem ' + ymd(lunes); // semana que empieza el lunes
}

function filtrados() {
  const desde = $('#desde').value ? new Date($('#desde').value + 'T00:00:00') : null;
  const hasta = $('#hasta').value ? new Date($('#hasta').value + 'T23:59:59') : null;
  return docs.filter((v) => {
    const t = new Date(v.capturedAt);
    return (!desde || t >= desde) && (!hasta || t <= hasta);
  });
}

function agrupar(lista, clave) {
  const mapa = {};
  lista.forEach((v) => {
    const k = v[clave] || '—';
    if (!mapa[k]) mapa[k] = { nombre: k, viajes: 0, origen: 0, destino: 0 };
    mapa[k].viajes += 1;
    mapa[k].origen += v.origNeto;
    mapa[k].destino += v.destNeto;
  });
  return Object.values(mapa).sort((a, b) => b.destino - a.destino);
}

// ---------- Tarjetas y tablas ----------
function pintarKpis(lista) {
  const origen = lista.reduce((s, v) => s + v.origNeto, 0);
  const destino = lista.reduce((s, v) => s + v.destNeto, 0);
  const dif = destino - origen;
  $('#tOrigen').textContent = `${fmt(toT(origen))} t`;
  $('#tDestino').textContent = `${fmt(toT(destino))} t`;
  $('#nViajes').textContent = `${lista.length} viajes`;
  $('#tDif').textContent = `${fmt(toT(dif))} t`;
  $('#pDif').textContent = destino ? `${((dif / destino) * 100).toFixed(2)} % sobre destino` : '';
  $('#tAlertas').textContent = lista.filter((v) => v.estado === 'ALERTA').length;
}

function fila(cells, links = []) {
  const tr = document.createElement('tr');
  cells.forEach((c, i) => {
    const td = document.createElement('td');
    td.textContent = c;
    if (i > 0 && typeof c === 'string' && /^[\d.,\s-]+$/.test(c)) td.className = 'num';
    tr.appendChild(td);
  });
  if (links.length) {
    const td = document.createElement('td');
    links.forEach((l) => {
      const a = document.createElement('a');
      a.href = l.href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = l.texto;
      td.appendChild(a);
    });
    tr.appendChild(td);
  }
  return tr;
}

function pintarTablas(lista) {
  const base = (id, grupos) => {
    const body = $(id);
    body.innerHTML = '';
    grupos.forEach((g) => body.appendChild(fila([g.nombre, String(g.viajes), fmt(toT(g.origen)), fmt(toT(g.destino))])));
  };
  base('#porCond', agrupar(lista, 'conductor'));
  base('#porPat', agrupar(lista, 'patente'));

  const body = $('#recientes');
  body.innerHTML = '';
  [...lista]
    .sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt))
    .slice(0, 10)
    .forEach((v) => {
      const links = v.fotoDrive ? [{ href: v.fotoDrive, texto: 'Ver en Drive' }] : [];
      body.appendChild(fila(
        [new Date(v.capturedAt).toLocaleString('es-CL'), v.ticket, v.conductor, v.patente, fmt(toT(v.destNeto))],
        links,
      ));
    });
}

// ---------- Gráficos ----------
function pintarGrafico(id, config) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($('#' + id), config);
}

const opcionesBase = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom' } },
};

function graficoPeriodo(lista) {
  const cl = {};
  lista.forEach((v) => {
    const k = clavePeriodo(v.capturedAt, granularidad);
    if (!cl[k]) cl[k] = { o: 0, d: 0 };
    cl[k].o += v.origNeto;
    cl[k].d += v.destNeto;
  });
  const keys = Object.keys(cl).sort();
  pintarGrafico('chartPeriodo', {
    type: 'bar',
    data: {
      labels: keys,
      datasets: [
        { label: 'Origen (t)', data: keys.map((k) => toT(cl[k].o)), backgroundColor: '#1F2A37' },
        { label: 'Destino (t)', data: keys.map((k) => toT(cl[k].d)), backgroundColor: '#E08A00' },
      ],
    },
    options: { ...opcionesBase, scales: { y: { beginAtZero: true, title: { display: true, text: 'toneladas' } } } },
  });
}

function graficoConductor(lista) {
  const grupos = agrupar(lista, 'conductor');
  pintarGrafico('chartConductor', {
    type: 'bar',
    data: {
      labels: grupos.map((g) => g.nombre),
      datasets: [
        { label: 'Origen (t)', data: grupos.map((g) => toT(g.origen)), backgroundColor: '#1F2A37' },
        { label: 'Destino (t)', data: grupos.map((g) => toT(g.destino)), backgroundColor: '#E08A00' },
      ],
    },
    options: { ...opcionesBase, indexAxis: 'y', scales: { x: { beginAtZero: true, title: { display: true, text: 'toneladas' } } } },
  });
}

function graficoConductorPeriodo(lista) {
  const conductores = [...new Set(lista.map((v) => v.conductor || '—'))].sort();
  const periodos = [...new Set(lista.map((v) => clavePeriodo(v.capturedAt, granularidad)))].sort();
  const datasets = conductores.map((nombre, i) => ({
    label: nombre,
    backgroundColor: PALETA[i % PALETA.length],
    data: periodos.map((p) => toT(
      lista.filter((v) => (v.conductor || '—') === nombre && clavePeriodo(v.capturedAt, granularidad) === p)
        .reduce((s, v) => s + v.destNeto, 0)
    )),
  }));
  pintarGrafico('chartConductorPeriodo', {
    type: 'bar',
    data: { labels: periodos, datasets },
    options: {
      ...opcionesBase,
      scales: {
        x: { stacked: true },
        y: { stacked: true, beginAtZero: true, title: { display: true, text: 'toneladas destino' } },
      },
    },
  });
}

// ---------- Matriz: conductor x día (siempre por día, independiente del agrupamiento) ----------
function pintarMatriz(lista) {
  const dias = [...new Set(lista.map((v) => clavePeriodo(v.capturedAt, 'dia')))].sort();
  const conductores = [...new Set(lista.map((v) => v.conductor || '—'))].sort();
  const celda = {};
  lista.forEach((v) => {
    const k = (v.conductor || '—') + '|' + clavePeriodo(v.capturedAt, 'dia');
    celda[k] = (celda[k] || 0) + v.destNeto;
  });

  const tabla = $('#matriz');
  tabla.innerHTML = '';
  const thead = document.createElement('thead');
  thead.appendChild(fila(['Conductor', ...dias, 'Total']));
  tabla.appendChild(thead);

  const tbody = document.createElement('tbody');
  const totalPorDia = {};
  let totalGeneral = 0;
  conductores.forEach((c) => {
    let total = 0;
    const cols = dias.map((d) => {
      const kg = celda[c + '|' + d] || 0;
      total += kg;
      totalPorDia[d] = (totalPorDia[d] || 0) + kg;
      return fmt(toT(kg));
    });
    totalGeneral += total;
    tbody.appendChild(fila([c, ...cols, fmt(toT(total))]));
  });
  const pie = fila(['Total', ...dias.map((d) => fmt(toT(totalPorDia[d] || 0))), fmt(toT(totalGeneral))]);
  pie.style.fontWeight = '700';
  tbody.appendChild(pie);
  tabla.appendChild(tbody);
}

// ---------- Render ----------
function render() {
  const lista = filtrados();
  pintarKpis(lista);
  graficoPeriodo(lista);
  graficoConductor(lista);
  graficoConductorPeriodo(lista);
  pintarMatriz(lista);
  pintarTablas(lista);
}

async function cargar() {
  $('#estado').textContent = 'Actualizando…';
  try {
    const snap = await db.collection('vouchers').get();
    docs = snap.docs.map((d) => d.data());
    render();
    $('#estado').textContent = `Actualizado ${new Date().toLocaleTimeString('es-CL')}`;
    $('#estado').className = 'pill ok';
  } catch {
    $('#estado').textContent = 'Sin acceso a los datos';
    $('#estado').className = 'pill warn';
  }
}

// ---------- Controles ----------
document.querySelectorAll('#granularidad button').forEach((b) => {
  b.addEventListener('click', () => {
    granularidad = b.dataset.g;
    document.querySelectorAll('#granularidad button').forEach((x) => x.classList.toggle('on', x === b));
    render();
  });
});
$('#desde').addEventListener('change', render);
$('#hasta').addEventListener('change', render);

// ---------- Ingreso de jefatura ----------
auth.onAuthStateChanged(async (user) => {
  $('#login').hidden = !!user;
  $('#panel').hidden = !user;
  if (!user) {
    $('#estado').textContent = 'Ingresa para ver los KPI';
    $('#estado').className = 'pill';
    return;
  }
  // Solo cuentas registradas como jefatura (documento en la colección "jefes").
  const jefe = await db.collection('jefes').doc(user.uid).get().catch(() => null);
  if (!jefe || !jefe.exists) {
    $('#estado').textContent = 'Tu cuenta no tiene acceso de jefatura';
    $('#estado').className = 'pill warn';
    return auth.signOut();
  }
  cargar();
});

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await auth.signInWithEmailAndPassword(correoDeRut(f.rut.value), f.clave.value);
  } catch {
    $('#estado').textContent = 'RUT o clave incorrectos';
    $('#estado').className = 'pill warn';
  }
});

$('#salir').addEventListener('click', () => auth.signOut());
setInterval(() => { if (auth.currentUser) cargar(); }, 60000);
