// Extrae los datos del voucher desde el texto que entrega el OCR.
// Funciona en el navegador (global) y en Node (para pruebas).

function numerosEn(texto, max) {
  const out = [];
  const re = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g;
  let m;
  while ((m = re.exec(texto)) && out.length < max) {
    // "44.090,00" -> 44090 (kg, sin decimales)
    out.push(Number(m[0].replace(/\./g, '').split(',')[0]));
  }
  return out;
}

function parsearVoucher(textoOriginal) {
  const t = String(textoOriginal || '').toUpperCase();
  const d = {};

  const ticket = t.match(/N[°º\s]*(\d{6,9})/);
  if (ticket) d.ticket = ticket[1];

  const guia = t.match(/GU[IÍ]A[\s\S]{0,25}?(\d{3,8})/);
  if (guia) d.guia = guia[1];

  const patente = t.match(/CAMI[OÓ]N[\s\S]{0,25}?([A-Z]{2,4}\d{2,4})/) || t.match(/\b([A-Z]{4}\d{2})\b/);
  if (patente) d.patente = patente[1];

  // Bloques de pesos: "PESOS ORIGEN" y "PESOS DESTINO". Dentro de cada bloque
  // aparecen en orden BRUTO, TARA, NETO.
  const i = t.indexOf('ORIGEN');
  if (i >= 0) {
    const j = t.indexOf('DESTINO', i);
    const [bruto, tara, neto] = numerosEn(t.slice(i, j > i ? j : undefined), 3);
    if (bruto !== undefined && tara !== undefined) {
      d.origBruto = bruto;
      d.origTara = tara;
      if (neto !== undefined && bruto - tara !== neto) d.avisoOrigen = 'El neto del voucher no cuadra con bruto − tara.';
    }
  }
  const j = t.indexOf('DESTINO');
  if (j >= 0) {
    const k = t.indexOf('DIFEREN', j);
    const [bruto, tara, neto] = numerosEn(t.slice(j, k > j ? k : undefined), 3);
    if (bruto !== undefined && tara !== undefined) {
      d.destBruto = bruto;
      d.destTara = tara;
      if (neto !== undefined && bruto - tara !== neto) d.avisoDestino = 'El neto del voucher no cuadra con bruto − tara.';
    }
  }
  return d;
}

if (typeof module !== 'undefined') module.exports = { parsearVoucher, numerosEn };
