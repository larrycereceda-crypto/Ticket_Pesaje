// Guarda la foto de cada voucher en una carpeta de Google Drive y enlaza el archivo al voucher.
// Se activa cuando la app crea un documento en "fotos".
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { google } = require('googleapis');
const { Readable } = require('stream');

initializeApp();

exports.guardarFotoEnDrive = onDocumentCreated('fotos/{id}', async (event) => {
  const id = event.params.id;
  const folderId = process.env.DRIVE_FOLDER_ID;
  if (!folderId) throw new Error('Falta DRIVE_FOLDER_ID en functions/.env');

  const datos = event.data.data();
  if (!datos || !datos.imagen) return;

  const firestore = getFirestore();
  const voucherRef = firestore.collection('vouchers').doc(id);
  const voucher = await voucherRef.get();
  const v = voucher.exists ? voucher.data() : {};
  const nombre = `ticket_${v.ticket || 'sin-ticket'}_${v.patente || 'sin-patente'}_${id}.jpg`;

  const auth = new google.auth.GoogleAuth({ scopes: ['https://www.googleapis.com/auth/drive'] });
  const drive = google.drive({ version: 'v3', auth });
  const bytes = Buffer.from(datos.imagen.split(',')[1], 'base64');

  const res = await drive.files.create({
    requestBody: { name: nombre, parents: [folderId] },
    media: { mimeType: 'image/jpeg', body: Readable.from(bytes) },
    fields: 'id, webViewLink',
    supportsAllDrives: true,
  });

  // El voucher recibe el enlace a Drive; la copia en Firestore se borra para mantener la base liviana.
  await voucherRef.set({ fotoDrive: res.data.webViewLink, fotoDriveId: res.data.id, fotoGuardadaEn: FieldValue.serverTimestamp() }, { merge: true });
  await firestore.collection('fotos').doc(id).delete();
});
