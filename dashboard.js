// Tablero de jefatura: lee los vouchers de Firestore y calcula los KPI en el navegador.
const C = window.APP_CONFIG;
firebase.initializeApp(C.firebase);
const auth = firebase.auth();
const db = firebase.firestore();

const $ = (s) => document.querySelector(s);
const kg = (n) => (Number(n || 0) / 1000).toLocaleString('es-CL', { maximumFractionDigits: 1 });
const correoDeRut = (rut) => rut.replace(/[.\-\s]/g, '').toLowerCase() + '@pesajes.app';

function fila(cells) {
  const tr = document.createElement('tr');
  cells.forEach((c, i) => {
    const td = document.createElement('td');
    td.textContent = c;
    if (i > 0) td.className = 'num';
    tr.appendChild(td);
  });
  return tr;
}

function renderBase(id, grupos) {
  const body = $(id);
  body.innerHTML = '';
  grupos.forEach((g) => body.appendChild(fila([g.nombre, g.viajes, kg(g.origen), kg(g.destino)])));
}

function agrupar(docs, clave) {
  const mapa = {};
  docs.forEach((v) => {
    const k = v[clave] || '—';
    if (!mapa[k]) mapa[k] = { nombre: k, viajes: 0, origen: 0, destino: 0 };
    mapa[k].viajes += 1;
    mapa[k].origen += v.origNeto;
    mapa[k].destino += v.destNeto;
  });
  return Object.values(mapa).sort((a, b) => b.destino - a.destino);
}

async function cargar() {
  $('#estado').textContent = 'Actualizando…';
  try {
    const snap = await db.collection('vouchers').get();
    const docs = snap.docs.map((d) => d.data());
    const origen = docs.reduce((s, v) => s + v.origNeto, 0);
    const destino = docs.reduce((s, v) => s + v.destNeto, 0);
    const dif = destino - origen;
    const alertas = docs.filter((v) => v.estado === 'ALERTA').length;

    $('#tOrigen').textContent = `${kg(origen)} t`;
    $('#tDestino').textContent = `${kg(destino)} t`;
    $('#nViajes').textContent = `${docs.length} viajes`;
    $('#tDif').textContent = `${kg(dif)} t`;
    $('#pDif').textContent = destino ? `${((dif / destino) * 100).toFixed(2)} % sobre destino` : '';
    $('#tAlertas').textContent = alertas;
    renderBase('#porCond', agrupar(docs, 'conductor'));
    renderBase('#porPat', agrupar(docs, 'patente'));

    $('#estado').textContent = `Actualizado ${new Date().toLocaleTimeString('es-CL')}`;
    $('#estado').className = 'pill ok';
  } catch {
    $('#estado').textContent = 'Sin acceso a los datos';
    $('#estado').className = 'pill warn';
  }
}

auth.onAuthStateChanged(async (user) => {
  $('#login').hidden = !!user;
  $('#panel').hidden = !user;
  if (!user) {
    $('#estado').textContent = 'Ingresa para ver los KPI';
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
