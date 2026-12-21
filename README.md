# Control de pesajes

Registro de vouchers de pesaje desde el celular, con ingreso por RUT y clave, lectura automática del voucher, funcionamiento sin señal y tablero de KPI de tonelaje (origen y destino independientes).

## Componentes

| Parte | Archivo | Qué hace |
|---|---|---|
| App del conductor | `index.html`, `app.js`, `styles.css` | Ingreso, cámara en vivo, lectura del voucher, envío |
| Lectura del voucher | `parser.js` (+ Tesseract.js) | Extrae ticket, guía, patente y pesos del texto del OCR |
| Tablero de jefatura | `dashboard.html`, `dashboard.js` | KPI de tonelaje, base por conductor y por patente |
| Backend | Firebase Authentication, Firestore | Usuarios, vouchers y fotos |
| Reglas de seguridad | `firestore.rules` | Quién puede leer y escribir cada colección |

## Modelo de datos (Firestore)

- `conductores/{uid}`: perfil del conductor (rut, nombre, patente, empresa).
- `jefes/{uid}`: cuentas con acceso al tablero. Solo existencia del documento.
- `vouchers/{id}`: un documento por voucher, con netos de origen y destino, diferencia, estado (OK o ALERTA) y hora de captura.
- `fotos/{id}`: la foto del voucher (data URL), separada para que los vouchers sean livianos.

El id del voucher es un UUID generado en el teléfono: si la misma captura se envía dos veces, no se duplica.

## Puesta en marcha

1. **Proyecto Firebase:** en <https://console.firebase.google.com> crea un proyecto. Activa:
   - **Authentication > Método de acceso > Correo electrónico/contraseña.**
   - **Firestore Database** (modo producción).
   - Plan Spark (gratis) alcanza para el piloto; no se usa Storage.
2. **Configuración web:** en *Configuración del proyecto > Tus apps > Web*, registra la app y copia el objeto `firebaseConfig` dentro de `config.js`.
3. **Dominios autorizados:** en *Authentication > Configuración > Dominios autorizados* agrega `<usuario>.github.io`, donde se publicará la app.
4. **Reglas:** en *Firestore > Reglas* pega el contenido de `firestore.rules` y publica.
5. **Jefatura:** en *Authentication > Usuarios > Agregar usuario* crea la cuenta de jefatura con correo `RUT_sin_guion@pesajes.app` y una clave de 6 o más caracteres. En Firestore crea la colección `jefes` y un documento cuyo id sea el **UID** de esa cuenta (el UID aparece en Authentication).
6. **Conductores:** por cada conductor:
   - En *Authentication > Usuarios* crea la cuenta con correo `RUT_sin_guion@pesajes.app` (por ejemplo `160130105@pesajes.app`) y clave de 6 dígitos.
   - Copia su UID y crea en Firestore el documento `conductores/{UID}` con los campos `rut`, `nombre`, `patente` (en mayúsculas) y `empresa`.
   - Para muchos conductores conviene un script de importación con el SDK de administración; para el piloto basta la consola.
7. **GitHub Pages:** en el repositorio, *Settings > Pages > Deploy from a branch > main / (root)*. La cámara solo funciona en HTTPS, y Pages lo entrega.
8. **Probar:**
   - App del conductor: `https://<usuario>.github.io/<repo>/`
   - Tablero: `https://<usuario>.github.io/<repo>/dashboard.html`

## Ver los KPI

- **Tablero:** `dashboard.html`, con ingreso de jefatura. Muestra tonelaje de origen y destino, diferencia, viajes con alerta y las bases por conductor y por patente.
- **Consola de Firebase:** en Firestore se ven los vouchers uno por uno, con sus campos. Los totales y gráficos están en el tablero, porque la consola no los agrupa.

## Reglas incluidas

- Neto = bruto − tara, en origen y en destino.
- Diferencia origen-destino en kg y %, sobre destino. Alerta sobre 0,5 %.
- El conductor solo ve y crea sus propios vouchers; jefatura ve todos.
- Los vouchers no se pueden editar ni borrar desde la app.
- La foto se toma solo con la cámara en vivo.

## Fotos en Google Drive

Una función de Firebase (`functions/index.js`) copia cada foto a una carpeta de Drive y enlaza el archivo al voucher (campo `fotoDrive`). Requiere el plan Blaze de Firebase (con cobro por uso; el consumo del piloto es mínimo).

1. Crea una carpeta en Drive y copia su ID.
2. Comparte la carpeta con la cuenta de servicio de las funciones (`<ID_PROYECTO>@appspot.gserviceaccount.com`), con permiso de editor.
3. En `functions/`, copia `.env.example` a `.env` y pega el ID de la carpeta en `DRIVE_FOLDER_ID`. No subas `.env`.
4. Activa la API de Google Drive en el proyecto de Google Cloud asociado a Firebase.
5. Instala y despliega: `cd functions && npm install`, y luego desde la raíz `firebase deploy --only functions,firestore:rules`.

Después de desplegar, la foto se borra de Firestore y queda solo en Drive.

## Tablero

- **Filtros:** rango de fechas y agrupación por día, semana o mes. Afectan a todos los gráficos y tablas.
- **Gráficos:** tonelaje por período (origen y destino), tonelaje por conductor y tonelaje destino por conductor en cada período.
- **Matriz:** total movido por conductor y por día, con totales por día y general.

## Limitaciones del piloto

- **Usuarios:** la creación de cuentas es manual en la consola. Con muchos conductores hay que automatizarla.
- **Clave:** Firebase exige 6 caracteres como mínimo; la clave de 4 dígitos no sirve.
- **OCR:** la lectura corre en el teléfono (Tesseract.js). La primera vez necesita conexión para bajar el idioma. El conductor siempre revisa los datos antes de guardar. Conviene probar con más vouchers reales.
- **Datos personales:** el RUT de conductores exige acceso restringido y cumplir la ley de protección de datos personales vigente en Chile. Revisa las reglas antes de cargar datos reales.
- **Ticket duplicado:** la revisión de tickets repetidos solo funciona con conexión.
