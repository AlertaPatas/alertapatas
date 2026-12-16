# AlertaPatas 🐾

Web de AlertaPatas: tu mascota, protegida pase lo que pase.

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
| --- | --- |
| `index.html` | La página de inicio: textos, servicios y formulario de lista de espera. |
| `estilos.css` | El diseño: colores, tipos de letra y tamaños. Los colores están al principio, en `:root`. |
| `gracias.html` | La página que se ve después de apuntarse. |
| `privacidad.html` | La política de privacidad (borrador, revisar antes de publicar). |
| `entrar.html` | Entrar, crear cuenta y "he olvidado mi contraseña". |
| `nueva-contrasena.html` | Donde se elige la contraseña nueva (se llega desde el email). |
| `mi-cuenta.html` | El panel del propietario: sus mascotas, sus datos y borrar cuenta. |
| `js/conexion.js` | Conecta la web con Supabase (la base de datos). |
| `js/entrar.js`, `js/mi-cuenta.js` | Lo que hacen los botones de esas páginas. |
| `placa.html` | La página que se abre al escanear la placa del collar (`/p/CODIGO`). |
| `tarjeta.html` | La página que se abre al escanear la tarjeta del propietario (`/t/CODIGO`). |
| `_redirects` | Reglas de Cloudflare Pages para que `/p/...` y `/t/...` abran esas páginas. |
| `js/lista-espera.js` | Guarda en Supabase a quien se apunta a la lista de espera de la portada. |
| `invitacion.html` | Donde la persona de confianza acepta la invitación. |
| `js/confianza.js` | Personas de confianza y "Mascotas que cuidas" en Mi cuenta. |
| `js/placa.js` | Lo que hace la página de la placa. |
| `js/avisos.js` | La lista de avisos en Mi cuenta. |
| `js/pdfs.js` | Crea los PDF: cartel de puerta, placa, tarjeta y cartel de búsqueda. |
| `js/jspdf.umd.min.js`, `js/qrcode.js` | Librerías para crear PDF y códigos QR (no hace falta tocarlas). |
| `js/leaflet/` | Librería de mapas (Leaflet + OpenStreetMap) para ver dónde han encontrado a la mascota. |
| `js/especies.js` | La lista de especies de la ficha de mascota. |
| `js/supabase.js` | La librería oficial de Supabase (no hace falta tocarla). |
| `supabase/01-fase1-cuentas-y-mascotas.sql` | Las tablas de la base de datos. Se pega en el SQL Editor de Supabase. |
| `supabase/02-ficha-ampliada-y-fotos.sql` | Sexo, especies, quién ve cada dato, otros datos y fotos. Se pega después del 01. |
| `supabase/03-personas-de-confianza.sql` | Personas de confianza e invitaciones. Se pega después del 02. |
| `supabase/04-placa-tarjeta-y-avisos.sql` | Códigos de placa y tarjeta, avisos y páginas públicas del QR. Se pega después del 03. |
| `supabase/05-confianza-ve-avisos.sql` | Tus personas de confianza ven también los avisos de "la han encontrado" (con mapa). Se pega después del 04. |
| `supabase/06-avisos-en-tiempo-real.sql` | Los avisos nuevos aparecen solos en Mi cuenta, sin refrescar. Se pega después del 05. |
| `supabase/07-avisos-personales.sql` | Las personas de confianza tienen su propio "NUEVO" y pueden quitar avisos de su lista. Se pega después del 06. |
| `supabase/08-lista-de-espera.sql` | La lista de espera de productos (antes estaba en Netlify). Se pega después del 07. |
| `supabase/09-avisos-por-email.sql` | Hace que cada aviso de placa o tarjeta se mande por email (llama a la función de abajo). Se pega después del 08. |
| `supabase/functions/enviar-aviso/` | Función de Supabase que manda el email del aviso con Resend (`index.ts`; el texto del email está en `correo.ts`). Necesita el secreto `RESEND_API_KEY`. |
| `supabase/emails/` | Emails en español (confirmar cuenta, cambiar contraseña, cambiar email, enlace de acceso). Se pegan en Supabase → Authentication → Emails. El asunto está en la primera línea. |
| `supabase/12-panel-de-administracion.sql` | Panel de administración: quién lo puede abrir, los ajustes (límites de la Comunidad, placa y tarjeta) y el contador de estadísticas sin datos personales. Se pega después del 11 (cambia antes tu email al final). |
| `supabase/13-ajustes-gratis-y-suscripcion.sql` | Ajustes con dos valores («Gratis» y «Con suscripción»), precio y días de prueba. Se pega después del 12. |
| `admin.html`, `js/admin.js` | El panel de administración (alertapatas.es/admin): cifras de ahora, histórico en gráficas y ajustes. Solo funciona con una cuenta de administración. |

## Cómo verla en tu ordenador

Haz doble clic en `index.html` y se abrirá en tu navegador.
Para que funcionen las cuentas y los formularios, mejor usar la web publicada.

## Cómo se publica

En **Cloudflare Pages** (gratis): Workers & Pages → Create → Pages → "Connect to Git"
→ elige este repositorio, rama `main`. Framework preset: **None**, Build command: vacío,
Build output directory: `/`. Cada cambio que se fusiona en `main` se publica solo.

Los apuntados a la lista de espera están en Supabase → **Table Editor → lista_espera**.

## Cuentas y base de datos (Supabase)

Las cuentas y las fichas de mascotas se guardan en [Supabase](https://supabase.com).
Para preparar la base de datos, abre el proyecto en Supabase → **SQL Editor** →
**New query**, pega el contenido de cada archivo de la carpeta `supabase/` **en orden** (01, 02…) y pulsa **Run**.

En Supabase → **Authentication → URL Configuration** pon como **Site URL** la dirección
de la web (`https://alertapatas.es`) y añádela también en **Redirect URLs** con `/**` al final.
Así los enlaces de los emails (confirmar cuenta, nueva contraseña) llevan a la web.
