# Nirvana Café Gourmet - Menú Digital

Web app completa para usar una tablet vertical como menú visual interactivo frente a caja/barra. No incluye carrito, checkout ni pedidos: el cliente navega, mira productos, variantes y sugerencias, y luego pide a la cajera.

## Stack

- React + Vite
- Firebase Auth
- Firestore
- Firebase Storage
- Lucide React
- CSS moderno con variables, modo claro/oscuro y sombras automáticas para productos

## Instalación

```bash
npm install
npm run dev
```

La app pública queda en `/` y el panel admin en `/admin`.

## Variables Firebase

Copiá `.env.example` a `.env` y completá:

```env
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

El código no hardcodea credenciales: todo se lee desde `import.meta.env`.

## Crear usuario admin

1. Entrá a Firebase Console.
2. Authentication -> Sign-in method -> activá Email/Password.
3. Authentication -> Users -> Add user.
4. Usá ese email y contraseña en `/admin/login`.

## Firestore

Colecciones usadas:

- `categories`
- `products`
- `variantGroups`
- `settings/main`

Si Firestore está vacío, la vista pública muestra datos demo locales. Desde `/admin` podés usar el botón **Cargar demo** para sembrar categorías, productos, variantes y settings reales en Firestore.

### Reglas de Firestore y Storage

El repo incluye reglas listas en:

- `firestore.rules`
- `storage.rules`

La vista publica puede leer `categories`, `products`, `variantGroups`, `settings/main` e imagenes. Solo usuarios autenticados en Firebase Auth pueden crear, editar, eliminar o subir archivos.

Para aplicarlas desde la CLI de Firebase:

```bash
firebase deploy --only firestore:rules,storage
```

## Cargar productos

En `/admin/products` podés crear, editar, eliminar, activar/desactivar, destacar, cambiar orden, asociar categoría, variantes y productos sugeridos.

Los campos de tags se cargan separados por coma.

## Cargar imágenes

El componente `ImageUploader` permite:

- subir PNG/JPG/WebP a Firebase Storage
- pegar una URL manual
- previsualizar antes de guardar
- reemplazar imagen principal o destacada

Las imágenes se renderizan con `object-fit: contain`, sin deformarse ni recortarse, y reciben sombra automática por CSS.

### Compresión reversible de las fotos

El catálogo respaldado el 26 de noviembre de 2026 conserva sus URLs originales
en Firebase. El menú público usa copias WebP en `public/assets/menu-optimized/`,
asociadas mediante `src/data/menuImageVariants.json`. La conversión conserva la
transparencia, la proporción y los márgenes; limita el lado mayor a 1600 px con
calidad 88. Los editores continúan usando las fotos originales.

Para volver a la calidad anterior, entrar en **Admin → Configuración → Imágenes
del menú → Originales → Guardar configuración**. El menú conectado recibe el
cambio desde Firebase. Una tablet desconectada necesita conectarse para recibir
esa preferencia y descargar los originales que todavía no tenga guardados.
Volver a **Optimizadas** habilita nuevamente las copias comprimidas. Este cambio
no restaura ni modifica productos, precios o categorías.

Las fotos nuevas o reemplazadas conservan su imagen original hasta preparar una
nueva copia optimizada. Si una copia WebP no está disponible, la vista intenta
cargar la foto original. Los nombres de Storage generados por el uploader son
únicos; no se deben sobrescribir objetos existentes por fuera de ese flujo.

Para preparar otro lote con respaldo privado fuera del repositorio:

```powershell
python -m pip install Pillow
python scripts/prepare_menu_images.py --backup-dir "C:/ruta/privada/respaldo-nuevo"
```

El script solo lee Firebase: descarga primero todas las imágenes originales y
guarda snapshots del catálogo y la configuración, verifica sus SHA-256 y después
genera las copias. Las URLs con tokens permanecen en el respaldo privado. Para
reanudar el mismo lote se puede añadir `--resume`; esto conserva su snapshot.
El manifest público contiene únicamente identidades de objetos y rutas locales.
Revisar la hoja de comparación del respaldo antes de publicar el nuevo lote.

La versión del código previa a esta mejora quedó marcada en Git como
`backup/antes-compresion-2026-11-26`. El respaldo privado contiene además una
copia ZIP del código y los originales descargados. Los snapshots son de
referencia: no restaurar todo Firestore para cambiar de calidad, porque eso
podría pisar ediciones posteriores del dueño.

## Modo claro/oscuro y apariencia

En `/admin/appearance` podés editar:

- modo claro / oscuro
- color acento
- intensidad de sombra: `none`, `soft`, `medium`, `strong`
- radio de bordes
- marca, subtítulos y título del menú
- logo
- footer

La configuración se guarda en `settings/main` y afecta la vista pública.

## Publicación

Para compilar:

```bash
npm run build
```

Podés publicar `dist` en Firebase Hosting, Vercel o cualquier hosting estático compatible con SPAs.

### Dominio Nirvana en Cloudflare

`cloudflare/proxy-worker.js` monta la publicación de GitHub Pages en
`https://www.nirvana.com.py/menu/`. Adapta las rutas de archivos y del router,
redirige HTTP a HTTPS y el dominio sin `www` a `www`. Las actualizaciones del
menú siguen publicándose con el workflow existente de GitHub Pages.
La raíz `https://www.nirvana.com.py/` muestra una portada negra con el logo y
un enlace «Ver menú»; esa portada se publica junto con el Worker.

La configuración de la cuenta, el Worker `nirvana-menu` y los dos dominios está
en `cloudflare/cloudflare.config.ts`. Para publicar desde una cuenta autorizada:

```bash
npm run test:cloudflare
npm run deploy:cloudflare
```

La prueba opcional contra la publicación real se habilita con
`NIRVANA_LIVE_SMOKE=1`. El service worker conserva su alcance `/menu/` en el
dominio nuevo; la tablet debe completar una primera carga con conexión.
