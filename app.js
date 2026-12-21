// Captura de vouchers: ingreso con patente y RUT (sesión anónima de Firebase), cámara o galería,
// lectura automática (OCR) y guardado en Firestore, que funciona sin señal.
const C = window.APP_CONFIG;
const $ = (s) => document.querySelector(s);
// Clave genérica para todos los conductores: solo filtra el acceso, no es seguridad fuerte.
const CLAVE_GENERICA = '1234';

// ---------- Instalación en el teléfono ----------
let promptInstalar = null;
const enModoApp = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const esIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptInstalar = e;
  $('#btnInstalar').hidden = false;
  $('#instalar').hidden = false;
});
$('#btnInstalar').addEventListener('click', async () => {
  if (!promptInstalar) return;
  promptInstalar.prompt();
  await promptInstalar.userChoice;
  promptInstalar = null;
  $('#instalar').hidden = true;
});
window.addEventListener('appinstalled', () => { $('#instalar').hidden = true; });
if (!enModoApp && esIos) {
  $('#instalar').hidden = false;
  $('#instalarIos').hidden = false;
}

firebase.initializeApp(C.firebase);
const auth = firebase.auth();
const db = firebase.firestore();
db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

let perfil = JSON.parse(localStorage.getItem('perfil') || 'null');
let photoBlob = null;
let capturedAt = null;
let stream = null;
let unsubPendientes = null;

// ---------- Borrador local: la foto y los campos se guardan al tomarla y al escribir ----------
const dbp = new Promise((resolve, reject) => {
  const r = indexedDB.open('pesajes-borrador', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('borrador', { keyPath: 'id' });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

async function tx(mode, fn) {
  const local = await dbp;
  return new Promise((resolve, reject) => {
    const t = local.transaction('borrador', mode);
    const req = fn(t.objectStore('borrador'));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
  });
}
const guardarBorrador = (datos) => tx('readwrite', (st) => st.put({ id: 'actual', ...datos }));
const leerBorrador = () => tx('readonly', (st) => st.get('actual'));
const borrarBorrador = () => tx('readwrite', (st) => st.delete('actual'));

// ---------- Utilidades ----------
const blobToDataURL = (blob) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(fr.result);
  fr.onerror = reject;
  fr.readAsDataURL(blob);
});

// El RUT se convierte en el correo de la cuenta: 16013010-5 -> 160130105@pesajes.app
const correoDeRut = (rut) => rut.replace(/[.\-\s]/g, '').toLowerCase() + '@pesajes.app';

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function pintarEstado() {
  const online = navigator.onLine;
  $('#status').textContent = online ? 'En línea' : 'Sin conexión';
  $('#status').className = 'pill ' + (online ? 'ok' : 'warn');
}

// ---------- Ingreso ----------
// Ingreso sin clave: patente, nombre, RUT y empresa. La sesión es anónima de Firebase.
auth.onAuthStateChanged(() => mostrarSeccion());

// ---------- Listas desplegables de ingreso: empresa -> conductor y patente ----------
const FLOTA = window.FLOTA || [];
const unicos = (arr) => [...new Set(arr)].sort((a, b) => a.localeCompare(b, 'es'));

function llenar(select, valores, placeholder) {
  select.innerHTML = '';
  const op0 = document.createElement('option');
  op0.value = '';
  op0.textContent = placeholder;
  select.appendChild(op0);
  valores.forEach((v) => {
    const op = document.createElement('option');
    op.value = v;
    op.textContent = v;
    select.appendChild(op);
  });
}

function cargarEmpresas() {
  llenar($('#selEmpresa'), unicos(FLOTA.map((r) => r.empresa)), 'Elige empresa');
  llenarConductores();
}

function llenarConductores() {
  const emp = $('#selEmpresa').value;
  const filas = FLOTA.filter((r) => r.empresa === emp);
  llenar($('#selConductor'), unicos(filas.map((r) => r.conductor)), 'Elige conductor');
  llenar($('#selPatente'), unicos(filas.map((r) => r.patente)), 'Elige patente');
}

$('#selEmpresa').addEventListener('change', llenarConductores);

$('#selConductor').addEventListener('change', () => {
  const fila = FLOTA.find((r) => r.empresa === $('#selEmpresa').value && r.conductor === $('#selConductor').value);
  if (fila) $('#selPatente').value = fila.patente;
});

$('#selPatente').addEventListener('change', () => {
  const fila = FLOTA.find((r) => r.empresa === $('#selEmpresa').value && r.patente === $('#selPatente').value);
  if (fila) $('#selConductor').value = fila.conductor;
});

cargarEmpresas();

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const datos = {
    patente: f.patente.value,
    nombre: f.conductor.value,
    rut: '',
    empresa: f.empresa.value,
  };
  if (!datos.empresa || !datos.nombre || !datos.patente) return toast('Elige empresa, conductor y patente.');
  if (f.clave.value !== CLAVE_GENERICA) return toast('Clave incorrecta.');
  try {
    // La primera vez necesita señal para crear la sesión; después funciona sin conexión.
    if (!auth.currentUser) await auth.signInAnonymously();
    perfil = { uid: auth.currentUser.uid, ...datos };
    localStorage.setItem('perfil', JSON.stringify(perfil));
    f.reset();
    mostrarSeccion();
  } catch {
    toast('Necesitas conexión la primera vez para ingresar.');
  }
});

$('#cambiar').addEventListener('click', async () => {
  // Se conserva la sesión anónima para que los pesajes pendientes sigan enviándose.
  await borrarBorrador();
  localStorage.removeItem('perfil');
  perfil = null;
  mostrarSeccion();
});

function mostrarSeccion() {
  const logueado = !!perfil && !!auth.currentUser;
  $('#login').hidden = logueado;
  $('#captura').hidden = !logueado;
  if (logueado) {
    $('#who').textContent = `${perfil.nombre} · ${perfil.patente}`;
    iniciarCamara();
    restaurarBorrador();
    escucharPendientes();
  } else {
    if (unsubPendientes) { unsubPendientes(); unsubPendientes = null; }
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  }
  pintarEstado();
}

// ---------- Pendientes: lo que aún no llegó al servidor (Firestore lo guarda sin señal) ----------
function escucharPendientes() {
  if (unsubPendientes) unsubPendientes();
  unsubPendientes = db.collection('vouchers').where('uid', '==', perfil.uid)
    .onSnapshot({ includeMetadataChanges: true }, (snap) => {
      const pend = snap.docs.filter((d) => d.metadata.hasPendingWrites);
      $('#count').textContent = pend.length;
      $('#queue').innerHTML = '';
      pend.forEach((d) => {
        const v = d.data();
        const li = document.createElement('li');
        li.textContent = `Ticket ${v.ticket} · ${v.patente} · se enviará al recuperar señal`;
        $('#queue').appendChild(li);
      });
    }, () => {});
}

// ---------- Cámara en vivo (solo captura desde la cámara) ----------
async function iniciarCamara() {
  if (stream) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    $('#video').srcObject = stream;
  } catch {
    toast('No se pudo abrir la cámara. Revisa los permisos del navegador.');
  }
}

// Convierte la imagen (cámara o galería) en JPEG liviano y arranca la lectura del voucher.
function fotoDesde(fuente, ancho, alto) {
  const c = $('#canvas');
  const escala = Math.min(1, 1280 / ancho);
  c.width = Math.round(ancho * escala);
  c.height = Math.round(alto * escala);
  c.getContext('2d').drawImage(fuente, 0, 0, c.width, c.height);
  capturedAt = new Date().toISOString();
  c.toBlob(async (b) => {
    photoBlob = b;
    await guardarBorrador({ capturedAt, foto: photoBlob, campos: {} });
    mostrarFormulario();
    leerVoucher(photoBlob);
  }, 'image/jpeg', 0.8);
}

$('#shoot').addEventListener('click', () => {
  const v = $('#video');
  if (!v.videoWidth) return toast('La cámara aún no está lista.');
  fotoDesde(v, v.videoWidth, v.videoHeight);
});

$('#galeriaBtn').addEventListener('click', () => $('#galeria').click());
$('#galeria').addEventListener('change', async (e) => {
  const archivo = e.target.files[0];
  e.target.value = '';
  if (!archivo) return;
  try {
    const img = await createImageBitmap(archivo);
    fotoDesde(img, img.width, img.height);
  } catch {
    toast('No se pudo abrir esa imagen.');
  }
});

function mostrarFormulario() {
  $('#viewfinder').hidden = true;
  $('#shoot').hidden = true;
  $('#galeriaBtn').hidden = true;
  $('#notaCaptura').hidden = true;
  $('#voucherForm').hidden = false;
}

function ocultarFormulario() {
  $('#viewfinder').hidden = false;
  $('#shoot').hidden = false;
  $('#galeriaBtn').hidden = false;
  $('#notaCaptura').hidden = false;
  $('#voucherForm').hidden = true;
  $('#ocr').hidden = true;
}

function limpiar() {
  photoBlob = null;
  capturedAt = null;
  $('#voucherForm').reset();
  ocultarFormulario();
  actualizarNetos();
}

$('#retake').addEventListener('click', async () => {
  await borrarBorrador();
  limpiar();
});

// ---------- Lectura automática del voucher (OCR en el teléfono) ----------
// Solo completa campos vacíos; el conductor siempre revisa antes de guardar.
async function leerVoucher(blob) {
  const aviso = $('#ocr');
  aviso.hidden = false;
  aviso.className = 'diff';
  aviso.textContent = 'Leyendo el voucher…';
  try {
    if (typeof Tesseract === 'undefined') throw new Error('sin OCR');
    const { data } = await Tesseract.recognize(blob, 'eng');
    const d = parsearVoucher(data.text);
    const f = $('#voucherForm');
    ['ticket', 'guia', 'origBruto', 'origTara', 'destBruto', 'destTara'].forEach((n) => {
      if (d[n] !== undefined && !f[n].value) f[n].value = d[n];
    });
    actualizarNetos();
    await guardarCamposBorrador();

    const faltan = ['ticket', 'origBruto', 'origTara', 'destBruto', 'destTara'].filter((n) => !f[n].value);
    const avisos = [d.avisoOrigen, d.avisoDestino].filter(Boolean);
    if (perfil && d.patente && d.patente !== perfil.patente) {
      avisos.push(`La patente del voucher (${d.patente}) no coincide con tu camión.`);
    }
    if (faltan.length) {
      aviso.className = 'diff warn';
      aviso.textContent = `No pude leer: ${faltan.join(', ')}. Complétalos a mano.`;
    } else if (avisos.length) {
      aviso.className = 'diff warn';
      aviso.textContent = `Revisa los datos leídos. ${avisos.join(' ')}`;
    } else {
      aviso.className = 'diff ok';
      aviso.textContent = 'Datos leídos del voucher. Revísalos antes de guardar.';
    }
  } catch {
    aviso.className = 'diff warn';
    aviso.textContent = 'No se pudo leer el voucher. Complétalo a mano.';
  }
}

// ---------- Netos y diferencia en vivo ----------
function actualizarNetos() {
  const f = $('#voucherForm');
  const on = Number(f.origBruto.value) - Number(f.origTara.value);
  const dn = Number(f.destBruto.value) - Number(f.destTara.value);
  $('#origNeto').textContent = Number.isFinite(on) ? on.toLocaleString('es-CL') : '0';
  $('#destNeto').textContent = Number.isFinite(dn) ? dn.toLocaleString('es-CL') : '0';
  if (dn > 0 && on > 0) {
    const dif = dn - on;
    const pct = (dif / dn) * 100;
    const alerta = Math.abs(pct) > C.umbralPct;
    $('#diff').textContent = `Diferencia: ${dif.toLocaleString('es-CL')} kg (${pct.toFixed(2)} %)` +
      (alerta ? ` · supera ${C.umbralPct} %, quedará para revisión` : '');
    $('#diff').className = 'diff ' + (alerta ? 'warn' : 'ok');
  } else {
    $('#diff').textContent = '';
    $('#diff').className = 'diff';
  }
}

async function guardarCamposBorrador() {
  if (!photoBlob) return;
  const f = $('#voucherForm');
  const campos = {};
  ['ticket', 'guia', 'origBruto', 'origTara', 'destBruto', 'destTara', 'carga'].forEach((n) => {
    campos[n] = f[n].value;
  });
  await guardarBorrador({ capturedAt, foto: photoBlob, campos });
}

$('#voucherForm').addEventListener('input', () => {
  actualizarNetos();
  guardarCamposBorrador();
});

async function restaurarBorrador() {
  const b = await leerBorrador().catch(() => null);
  if (!b || !b.foto || photoBlob) return;
  photoBlob = b.foto;
  capturedAt = b.capturedAt;
  const f = $('#voucherForm');
  Object.entries(b.campos || {}).forEach(([n, v]) => { if (f[n]) f[n].value = v; });
  mostrarFormulario();
  actualizarNetos();
  toast('Se recuperó la foto del voucher en curso');
}

// ---------- Guardar voucher ----------
$('#voucherForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const origBruto = Number(f.origBruto.value);
  const origTara = Number(f.origTara.value);
  const destBruto = Number(f.destBruto.value);
  const destTara = Number(f.destTara.value);
  const origNeto = origBruto - origTara;
  const destNeto = destBruto - destTara;
  const ticket = f.ticket.value.trim();

  if (!ticket) return toast('Falta el N° de ticket.');
  if (origNeto <= 0 || destNeto <= 0) return toast('Los netos deben ser mayores que cero.');
  if (!photoBlob) return toast('Falta la foto del voucher.');

  if (navigator.onLine) {
    const dup = await db.collection('vouchers').where('uid', '==', perfil.uid)
      .where('ticket', '==', ticket).limit(1).get();
    if (!dup.empty) return toast('Ese ticket ya está registrado.');
  }

  const difNeto = destNeto - origNeto;
  const difPct = Number(((difNeto / destNeto) * 100).toFixed(3));
  const id = crypto.randomUUID();
  const imagen = await blobToDataURL(photoBlob);

  const voucher = {
    uid: perfil.uid,
    rut: perfil.rut,
    conductor: perfil.nombre,
    patente: perfil.patente,
    empresa: perfil.empresa,
    ticket,
    guia: f.guia.value.trim(),
    carga: f.carga.value.trim(),
    origBruto, origTara, origNeto,
    destBruto, destTara, destNeto,
    difNeto, difPct,
    estado: Math.abs(difPct) > C.umbralPct ? 'ALERTA' : 'OK',
    capturedAt,
    creadoEn: firebase.firestore.FieldValue.serverTimestamp(),
  };

  // Sin señal, Firestore guarda ambos documentos y los envía al recuperar conexión.
  db.batch()
    .set(db.collection('vouchers').doc(id), voucher)
    .set(db.collection('fotos').doc(id), { uid: perfil.uid, imagen })
    .commit()
    .catch(() => toast('Error al enviar un voucher. Revisa la conexión.'));

  await borrarBorrador();
  toast(navigator.onLine ? 'Voucher guardado' : 'Guardado sin señal; se enviará al recuperar conexión');
  limpiar();
});

// ---------- Eventos de conexión y service worker ----------
window.addEventListener('online', pintarEstado);
window.addEventListener('offline', pintarEstado);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}
