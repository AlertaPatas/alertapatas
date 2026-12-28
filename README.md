# AlertaPatas

Web de AlertaPatas (https://alertapatas.es): el plan de emergencia para tu mascota.
Si te pasa algo, avisa a tus contactos de confianza y les dice qué necesita.

## Qué hay en esta carpeta

| Dónde | Qué es |
| --- | --- |
| `index.html`, `preguntas.html`, `ayuda.html`, `privacidad.html` | Páginas públicas. `gracias.html` sale al apuntarse a la lista del kit. |
| `perdida.html` | Pedir ayuda por una mascota perdida, sin crear cuenta antes. |
| `entrar.html`, `nueva-contrasena.html` | Entrar, crear cuenta y elegir otra contraseña. |
| `mi-cuenta.html` | La zona privada: Plan, Kit, Alertas y Ajustes. |
| `placa.html`, `tarjeta.html`, `cartel.html` | Lo que se abre al escanear un QR (`/p/`, `/t/` y `/c/`, ver `_redirects`). |
| `alerta.html`, `invitacion.html`, `propietario.html`, `activar.html` | Responder a una alerta, aceptar ser contacto de confianza, compartir una mascota y activar un producto del kit. |
| `admin.html` | Panel de administración. |
| `estilos.css` | El diseño. Los colores están al principio, en `:root`. |
| `js/` | Lo que hace cada página. `js/idioma.js` traduce los textos al inglés. |
| `supabase/*.sql` | Cambios de la base de datos, numerados por orden. |
| `supabase/functions/` | Funciones de Supabase: emails y notificaciones, Comunidad, estado de los correos, baja de la cuenta y Google Wallet. |
| `supabase/emails/` | Emails de la cuenta. Se pegan en Supabase, en Authentication › Emails. |
| `.github/pruebas/`, `.github/pruebas-sql/` | Pruebas automáticas. |

## Cómo se publica

Cloudflare Pages publica solo lo que se fusiona en `main`. No hay paso de construcción.
Cada subida a GitHub gasta una de las 500 construcciones al mes.

Si un cambio trae SQL nuevo, se pega en Supabase › SQL Editor antes de publicar la web, salvo que el
propio archivo diga otra cosa. Las funciones se despliegan aparte.

## Pruebas

    node .github/pruebas/prueba-textos-retirados.mjs
