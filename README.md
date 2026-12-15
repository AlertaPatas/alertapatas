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
| `invitacion.html` | Donde la persona de confianza acepta la invitación. |
| `js/confianza.js` | Personas de confianza y "Mascotas que cuidas" en Mi cuenta. |
| `js/especies.js` | La lista de especies de la ficha de mascota. |
| `js/supabase.js` | La librería oficial de Supabase (no hace falta tocarla). |
| `supabase/01-fase1-cuentas-y-mascotas.sql` | Las tablas de la base de datos. Se pega en el SQL Editor de Supabase. |
| `supabase/02-ficha-ampliada-y-fotos.sql` | Sexo, especies, quién ve cada dato, otros datos y fotos. Se pega después del 01. |
| `supabase/03-personas-de-confianza.sql` | Personas de confianza e invitaciones. Se pega después del 02. |

## Cómo verla en tu ordenador

Haz doble clic en `index.html` y se abrirá en tu navegador.
El formulario solo funciona cuando la web esté publicada en Netlify.

## Cómo se publica

En Netlify: "Add new site" → "Import an existing project" → elige este repositorio.
No hace falta configurar nada más. Los apuntados a la lista de espera aparecen en
Netlify, en el apartado **Forms**.

## Cuentas y base de datos (Supabase)

Las cuentas y las fichas de mascotas se guardan en [Supabase](https://supabase.com).
Para preparar la base de datos, abre el proyecto en Supabase → **SQL Editor** →
**New query**, pega el contenido de cada archivo de la carpeta `supabase/` **en orden** (01, 02…) y pulsa **Run**.

En Supabase → **Authentication → URL Configuration** pon como **Site URL** la dirección
de la web (la de Netlify) y añádela también en **Redirect URLs** con `/**` al final.
Así los enlaces de los emails (confirmar cuenta, nueva contraseña) llevan a la web.
