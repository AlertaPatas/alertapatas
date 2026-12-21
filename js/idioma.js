/*
  idioma.js: el botón de la banderita para cambiar entre español e inglés
  y el botón/para cambiar entre modo claro y oscuro.

  · El español es el idioma por defecto. La web está escrita en español.
  · Si la persona elige inglés, lo recordamos en su navegador (localStorage)
    y este archivo cambia cada texto de la página por su traducción.
  · Las traducciones están abajo, en TEXTOS (frases fijas) y FRASES (frases
    que llevan un nombre o un número dentro, como "Ficha de Toby").

  ¿Has añadido un texto nuevo a la web? Añade aquí su traducción, igual que
  las demás: "Texto en español": "Text in English",
  Si no está, simplemente se queda en español.

  Lo que NO se traduce (a propósito): la política de privacidad (es un texto
  legal), los PDF para imprimir y los mensajes que mandas a otras personas
  por WhatsApp o email.
*/
(function () {
  const GUARDADO = "alertapatas-idioma";
  const idioma = localStorage.getItem(GUARDADO) === "en" ? "en" : "es";

  // ---------- 1. El botón de la banderita (en todas las páginas) ----------
  const BANDERA_ES = '<svg aria-hidden="true" width="22" height="15" viewBox="0 0 750 500"><rect width="750" height="500" fill="#c60b1e"/><rect y="125" width="750" height="250" fill="#ffc400"/></svg>';
  const BANDERA_EN = '<svg aria-hidden="true" width="22" height="15" viewBox="0 0 60 30"><clipPath id="bandera-uk"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z"/></clipPath><path d="M0,0 v30 h60 v-30 z" fill="#012169"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 L60,30 M60,0 L0,30" clip-path="url(#bandera-uk)" stroke="#C8102E" stroke-width="4"/><path d="M30,0 v30 M0,15 h60" stroke="#fff" stroke-width="10"/><path d="M30,0 v30 M0,15 h60" stroke="#C8102E" stroke-width="6"/></svg>';

  function ponerBoton() {
    const cabecera = document.querySelector(".cabecera__dentro");
    if (!cabecera || document.getElementById("boton-idioma")) return;
    // Los botones de la derecha van todos juntos en una caja
    let caja = cabecera.querySelector(".cabecera__botones");
    if (!caja) {
      caja = document.createElement("div");
      caja.className = "cabecera__botones";
      [...cabecera.children].forEach((hijo) => { if (!hijo.classList.contains("logo")) caja.append(hijo); });
      cabecera.append(caja);
    }
    const boton = document.createElement("button");
    boton.type = "button";
    boton.id = "boton-idioma";
    boton.className = "boton-idioma";
    // Muestra el idioma que se ve ahora; al pulsarlo, cambia al otro
    boton.innerHTML = idioma === "en" ? BANDERA_EN + "<span>EN</span>" : BANDERA_ES + "<span>ES</span>";
    boton.setAttribute("aria-label", idioma === "en" ? "Language: English. Cambiar a español" : "Idioma: español. Switch to English");
    boton.setAttribute("lang", idioma === "en" ? "en" : "es");
    boton.dataset.sinTraducir = "";
    boton.addEventListener("click", () => {
      localStorage.setItem(GUARDADO, idioma === "en" ? "es" : "en");
      location.reload();
    });
    caja.prepend(boton);
    ponerBotonTema(caja);
  }

  // ---------- 1b. El botón/para cambiar entre modo claro y oscuro ----------
  // Si nunca se ha pulsado, la web sigue al móvil u ordenador (automático).
  // Al pulsarlo, guardamos la elección en el navegador ("alertapatas-tema").
  const SOL = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
  const LUNA = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const sistemaOscuro = window.matchMedia("(prefers-color-scheme: dark)");
  const temaActual = () => document.documentElement.dataset.tema || (sistemaOscuro.matches ? "oscuro" : "claro");

  function pintarBotonTema(boton) {
    const oscuro = temaActual() === "oscuro";
    // Enseña el icono del modo al que vas a cambiar
    boton.innerHTML = oscuro ? SOL : LUNA;
    const texto = idioma === "en"
      ? (oscuro ? "Switch to light mode" : "Switch to dark mode")
      : (oscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
    boton.setAttribute("aria-label", texto);
    boton.title = texto;
    // Color de la barra del navegador en el móvil
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.content = document.documentElement.dataset.tema
        ? (oscuro ? "#0f1628" : "#fbf7f0")
        : (m.media.includes("dark") ? "#0f1628" : "#fbf7f0");
    });
  }

  function ponerBotonTema(caja) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.id = "boton-tema";
    boton.className = "boton-tema";
    boton.dataset.sinTraducir = "";
    boton.addEventListener("click", () => {
      const nuevo = temaActual() === "oscuro" ? "claro" : "oscuro";
      document.documentElement.dataset.tema = nuevo;
      try { localStorage.setItem("alertapatas-tema", nuevo); } catch (e) {}
      pintarBotonTema(boton);
    });
    // Si no ha elegido nada y cambia el modo del móvil, el icono se actualiza
    sistemaOscuro.addEventListener("change", () => pintarBotonTema(boton));
    pintarBotonTema(boton);
    caja.prepend(boton);
  }

  // ---------- 1c. La rueda dentada (solo para cuentas de administración) ----------
  // Va a la izquierda del botón/y lleva al panel de administración.
  // En las páginas que hablan con la base de datos se comprueba de verdad
  // (función es_admin); en las demás se usa lo último que se comprobó.
  // Aunque alguien lo hiciera aparecer, el panel no da datos a quien no es admin.
  const RUEDA = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  const GUARDADO_ADMIN = "alertapatas-admin";

  function ponerRueda(mostrar) {
    const existente = document.getElementById("boton-admin");
    if (!mostrar) { if (existente) existente.remove(); return; }
    if (existente || location.pathname.replace(/\.html$/, "") === "/admin") return;
    const tema = document.getElementById("boton-tema");
    if (!tema) return;
    const enlace = document.createElement("a");
    enlace.id = "boton-admin";
    enlace.className = "boton-tema";
    enlace.href = "/admin";
    enlace.innerHTML = RUEDA;
    enlace.title = idioma === "en" ? "Admin panel" : "Panel de administración";
    enlace.setAttribute("aria-label", enlace.title);
    enlace.dataset.sinTraducir = "";
    tema.before(enlace);
  }

  function comprobarAdmin() {
    try { if (localStorage.getItem(GUARDADO_ADMIN) === "si") ponerRueda(true); } catch (e) {}
    if (typeof bd === "undefined") return;   // esta página no habla con la base de datos
    bd.auth.getSession().then(({ data }) => {
      if (!data || !data.session) return false;
      return bd.rpc("es_admin").then(({ data: esAdmin, error }) => !error && esAdmin === true);
    }).then((esAdmin) => {
      try { localStorage.setItem(GUARDADO_ADMIN, esAdmin ? "si" : "no"); } catch (e) {}
      ponerRueda(esAdmin);
    }).catch(() => {});
  }

  ponerBoton();
  comprobarAdmin();

  if (idioma !== "en") return;   // En español no hay nada más que hacer
  document.documentElement.lang = "en";

  // ---------- 2. Frases fijas ----------
  const TEXTOS = {
    "No hemos podido apuntarte. Revisa los datos y vuelve a probar.": "We couldn't sign you up. Check your details and try again.",
    "No hay conexión. Comprueba tu internet y vuelve a probar.": "No connection. Check your internet and try again.",
    // Títulos de las pestañas del navegador
    "AlertaPatas · Tu mascota, protegida pase lo que pase": "AlertaPatas · Your pet, protected whatever happens",
    // Ficha de la mascota: poco a la vista y «Añadir más detalles»
    "Lo básico": "The basics",
    "Su foto": "Their photo",
    "Sale en su ficha, en el cartel de búsqueda y en las alertas. Toca la foto para cambiarla.": "It appears on their profile, on the missing poster and in alerts. Tap the photo to change it.",
    "Lo que necesita si te pasa algo": "What they need if something happens to you",
    "Es lo que verán tus contactos de confianza. Con esto, cualquiera puede cuidarla unos días.": "This is what your trusted contacts will see. With it, anyone can look after them for a few days.",
    "🍖 Comida": "🍖 Food",
    "Sus contactos de confianza": "Their trusted contacts",
    "Verán su ficha completa y les avisaremos si te pasa algo.": "They'll see the full profile and we'll alert them if something happens to you.",
    "Aún no tienes contactos de confianza. Puedes añadirlos en «Quién cuida de tus mascotas».": "You don't have any trusted contacts yet. You can add them in “Who looks after your pets”.",
    "Añadir más detalles": "Add more details",
    "(raza, señas, fecha de nacimiento…)": "(breed, markings, date of birth…)",
    "Para reconocerla": "To recognise them",
    "Cosas útiles para quien la cuide: sus medicinas, su pienso, su arnés… Di qué es cada una.": "Useful things for whoever looks after them: their medicines, their food, their harness… Say what each one is.",
    "Apartados de tu cuenta": "Account sections",
    // Tarjeta de emergencia en el móvil (js/movil.js)
    "Tu tarjeta de emergencia en el móvil": "Your emergency card on your phone",
    "Tu tarjeta de emergencia en el móvil": "Your emergency card on your phone",
    "Casi siempre llevas el móvil encima. Pon este fondo en la pantalla de bloqueo: quien te ayude lo verá sin desbloquearlo. No lleva tu nombre ni ningún dato tuyo.": "You almost always carry your phone. Set this as your lock screen wallpaper: whoever helps you will see it without unlocking it. It doesn't show your name or any of your details.",
    "Guardar fondo de pantalla": "Save wallpaper",
    "En iPhone:": "On iPhone:",
    "En Android:": "On Android:",
    "pulsa «Guardar imagen». Después, en Fotos, ábrela, toca Compartir y «Usar como fondo de pantalla».": "tap “Save Image”. Then open it in Photos, tap Share and “Use as Wallpaper”.",
    "ábrela en la galería, toca ⋮ y «Usar como fondo de pantalla» › «Pantalla de bloqueo». El nombre cambia según la marca.": "open it in your gallery, tap ⋮ and “Set as wallpaper” › “Lock screen”. The wording depends on the brand.",
    "Y en la ficha médica de tu móvil": "And in your phone's Medical ID",
    "Los sanitarios pueden verla con el móvil bloqueado. Copia este texto y pégalo en ella:": "Paramedics can see it while your phone is locked. Copy this text and paste it there:",
    "Copiar texto": "Copy text",
    "✓ Copiado": "✓ Copied",
    "Mantén pulsado el texto para copiarlo": "Press and hold the text to copy it",
    "app Salud › tu foto (arriba a la derecha) › Ficha médica › Editar. Pégalo en «Notas médicas» y activa que se vea con el iPhone bloqueado.": "Health app › your photo (top right) › Medical ID › Edit. Paste it into “Medical Notes” and turn on “Show When Locked”.",
    "Ajustes › Seguridad y emergencias › Información médica. El nombre cambia según la marca.": "Settings › Safety & emergency › Medical information. The wording depends on the brand.",
    "¿Prefieres llevarla en papel?": "Prefer to carry it on paper?",
    "Descarga la tarjeta y el llavero en PDF": "Download the card and keyring as a PDF",
    "Cerrar": "Close",
    "Lleva tu tarjeta de emergencia en el móvil o en papel": "Carry your emergency card on your phone or on paper",
    "Poner mi tarjeta de emergencia en el móvil": "Put my emergency card on my phone",
    // PDF del plan de emergencia (js/pdf-plan.js)
    "Descargar el plan en PDF": "Download the plan as a PDF",
    "Plan de emergencia completo (PDF)": "Full emergency plan (PDF)",
    "Añade primero a tu mascota.": "Add your pet first.",
    "Fondo de pantalla con el QR de tu tarjeta de emergencia": "Wallpaper with your emergency card QR code",
    // Aviso en cadena y página de respuesta (SQL 19, js/alerta.js)
    "Comida": "Food",
    "Para cada contacto eliges qué mascotas cuida. Verá su ficha completa (también lo marcado como Confianza). Si te pasa algo, avisamos primero al número 1. Si no responde en": "For each contact you choose which pets they look after. They'll see the full profile (including what's marked Trusted). If something happens to you, we alert number 1 first. If they don't reply within",
    "minutos, al siguiente.": "minutes, we alert the next one.",
    "Si te pasa algo": "If something happens to you",
    "Si un contacto no responde, avisar al siguiente a los": "If a contact doesn't reply, alert the next one after",
    "5 minutos": "5 minutes", "10 minutos": "10 minutes", "15 minutos": "15 minutes", "30 minutos": "30 minutes", "1 hora": "1 hour",
    "Avisamos a tus contactos de uno en uno, en el orden de «Quién cuida de tus mascotas». En cuanto uno dice «Me encargo yo», dejamos de avisar. Si nadie responde, avisamos a todos a la vez.": "We alert your contacts one at a time, in the order of “Who looks after your pets”. As soon as one says “I'll handle it”, we stop. If nobody replies, we alert everyone at once.",
    "Alerta urgente · AlertaPatas": "Urgent alert · AlertaPatas",
    "No encontramos esta alerta": "We can't find this alert",
    "Puede que el enlace esté incompleto o que la alerta tenga más de 3 días.": "The link may be incomplete or the alert may be more than 3 days old.",
    "Alerta urgente": "Urgent alert",
    "Todo en orden": "All good",
    "Me encargo yo": "I'll handle it",
    "No puedo": "I can't",
    "Si dices «No puedo», avisaremos enseguida a otra persona.": "If you say “I can't”, we'll alert someone else straight away.",
    "Si alguien está en peligro, llama al 112.": "If someone is in danger, call 112.",
    "Lo que necesitan": "What they need",
    "Lo que necesitan sus mascotas": "What their pets need",
    "Ten su ficha siempre a mano": "Keep their profile at hand",
    "Este enlace deja de funcionar en 3 días. Con una cuenta gratis verás la ficha de sus mascotas siempre y recibirás las alertas en el móvil.": "This link stops working in 3 days. With a free account you'll always see their pets' profiles and get alerts on your phone.",
    "Crear mi cuenta gratis": "Create my free account",
    "¿Puedes encargarte de sus mascotas?": "Can you look after their pets?",
    "Qué ha pasado": "What happened",
    "Dónde está": "Where they are",
    "Teléfono de quien avisa": "Phone of the person alerting",
    "Ubicación": "Location",
    "Ver en el mapa": "See on the map",
    "Cuándo": "When",
    "Medicación": "Medication",
    "Alergias": "Allergies",
    "Cuidados": "Care",
    "Veterinario": "Vet",
    "Su ficha aún no tiene cuidados apuntados.": "Their profile doesn't have any care notes yet.",
    "Ya no hace falta que hagas nada. ¡Gracias por estar ahí!": "You don't need to do anything else. Thanks for being there!",
    "Has dicho que no puedes. Ya estamos avisando a otra persona.": "You said you can't. We're already alerting someone else.",
    "Esta alerta no existe o el enlace está incompleto.": "This alert doesn't exist or the link is incomplete.",
    "Esta alerta tiene más de 3 días y ya no se puede responder.": "This alert is more than 3 days old and can no longer be answered.",
    "Esta alerta ya está resuelta. ¡Gracias!": "This alert has already been resolved. Thank you!",
    "Ya habías respondido a esta alerta.": "You had already replied to this alert.",
    "Alerta activa": "Active alert",
    "Se ha usado tu tarjeta de emergencia": "Your emergency card has been used",
    "Estoy bien": "I'm OK",
    "Avisaremos a quien haya recibido la alerta de que ya no hace falta que haga nada.": "We'll let everyone who got the alert know they don't need to do anything.",
    "No tienes contactos de confianza que hayan aceptado: la alerta solo te ha llegado a ti.": "You don't have any trusted contacts who have accepted: only you received the alert.",
    "Nos alegra que estés bien. Hemos avisado a quien recibió la alerta.": "We're glad you're OK. We've let everyone who got the alert know.",
    // Aceptar invitación sin cuenta (SQL 20)
    "Tu email, para avisarte si pasa algo": "Your email, so we can alert you if something happens",
    "Aceptar": "Accept",
    "No hace falta crear cuenta. Solo te escribiremos si alguien usa su tarjeta de emergencia.": "No account needed. We'll only email you if someone uses their emergency card.",
    "¿Prefieres tener cuenta? Verás la ficha de sus mascotas siempre y recibirás las alertas en el móvil.": "Prefer an account? You'll always see their pets' profiles and get alerts on your phone.",
    "Crear cuenta y aceptar": "Create account and accept",
    "Cuando quieras, crea tu cuenta gratis con este mismo email: verás la ficha de sus mascotas siempre y recibirás las alertas en el móvil.": "Whenever you like, create a free account with this same email: you'll always see their pets' profiles and get alerts on your phone.",
    "Ya has aceptado esta invitación": "You've already accepted this invitation",
    "Únela a tu cuenta para ver siempre la ficha de sus mascotas.": "Link it to your account to always see their pets' profiles.",
    "Unir a mi cuenta": "Link to my account",
    "¡Hecho! Gracias": "Done! Thank you",
    "Revisa el email: parece que le falta algo.": "Check the email: something seems to be missing.",
    // Varios propietarios por mascota (SQL 21)
    "Compartir con tu familia": "Share with your family",
    "Si la compartes con alguien (tu pareja, tu familia…), invita a esa persona: podrá ver y cambiar su ficha igual que tú, y elegir sus propios contactos de confianza.": "If you share them with someone (your partner, your family…), invite them: they'll be able to see and edit the profile just like you, and choose their own trusted contacts.",
    "Invitar a alguien más": "Invite someone else",
    "Quitarla de mi cuenta": "Remove from my account",
    "Tú": "You",
    "Sin nombre": "No name",
    "Copiado": "Copied",
    "Invitación para compartir · AlertaPatas": "Invitation to share · AlertaPatas",
    "Invitación no encontrada": "Invitation not found",
    "Esta invitación ya se ha usado": "This invitation has already been used",
    "Tendréis el mismo acceso: podréis cambiar su ficha y sus fotos, recibir sus alertas y elegir cada cual sus contactos de confianza.": "You'll have the same access: you can both edit their profile and photos, get their alerts and each choose your own trusted contacts.",
    "Crear mi cuenta y aceptar": "Create my account and accept",
    "Ya tengo cuenta": "I already have an account",
    "¡Hecho! Te llevamos a tu cuenta…": "Done! Taking you to your account…",
    "Esta mascota ya está en tu cuenta.": "This pet is already in your account.",
    "Solo está en tu cuenta. Si quieres quitarla, usa «Borrar esta mascota».": "You're their only owner. To remove them, use “Delete this pet”.",
    "Entra en tu cuenta para aceptar.": "Sign in to accept.",
    // Productos físicos (activar) y placa para puerta con QR
    "Continuar con Google": "Continue with Google",
    "Al continuar con Google, aceptas la": "By continuing with Google, you accept the",
    "o con tu email": "or with your email",
    "Invita a alguien": "Invite someone",
    "Comparte AlertaPatas con quien tenga mascotas.": "Share AlertaPatas with anyone who has pets.",
    "Compartir mi enlace": "Share my link",
    "¿Te está sirviendo AlertaPatas?": "Is AlertaPatas helping you?",
    "Tu opinión ayuda a que otras familias se animen a preparar su plan. Son dos minutos.": "Your review helps other families decide to prepare their plan. It takes two minutes.",
    "Escribir una reseña": "Write a review",
    "Enlace copiado. Pégalo en un mensaje para quien quieras.": "Link copied. Paste it in a message to anyone you like.",
    "Otra cosa": "Something else",
    "Esta placa para puerta no tiene el aviso activo": "This door plaque's alert is not active",
    "Puede que el código esté mal o que la familia lo haya desactivado.": "The code may be wrong, or the family may have turned it off.",
    "En esta casa viven mascotas": "Pets live in this home",
    "Gracias por ayudar. Si pasa algo en esta casa, puedes avisar a su familia y a las personas que cuidan de sus mascotas.": "Thank you for helping. If something is happening in this home, you can alert the family and the people who look after their pets.",
    "1. ¿Hay fuego, humo o alguien en peligro? Primero llama al 112.": "1. Is there fire, smoke or someone in danger? Call 112 first.",
    "2. Avisa a su familia": "2. Alert the family",
    "¿Qué pasa?": "What is happening?",
    "Hay humo o fuego": "There is smoke or fire",
    "Hay agua o una fuga": "There is water or a leak",
    "Las mascotas parecen estar en apuros": "The pets seem to be in trouble",
    "Ej.: Los bomberos ya están aquí. Se oye ladrar dentro.": "E.g.: The fire brigade is here. A dog is barking inside.",
    "Cómo cuidarlas": "How to look after them",
    "Lo que su familia ha querido que sepas.": "What the family wants you to know.",
    "Sin datos de cuidados públicos.": "No public care details.",
    "Aviso enviado. Su familia y las personas que cuidan de sus mascotas ya lo saben. ¡Gracias por ayudar!": "Alert sent. The family and the people who look after their pets now know. Thank you for helping!",
    "Entrar para activarla": "Sign in to activate it",
    "¿Quién va a llevar esta placa?": "Who will wear this tag?",
    "Aún no tienes mascotas en tu cuenta.": "You don't have any pets in your account yet.",
    "Añade la primera": "Add the first one",
    "y vuelve a escanear la placa.": "and scan the tag again.",
    "Activarla": "Activate it",
    "Ir a mi cuenta": "Go to my account",
    "Código no encontrado": "Code not found",
    "Revisa que has escaneado el QR del producto o escribe a hola@alertapatas.es.": "Check that you scanned the product's QR code, or write to hola@alertapatas.es.",
    "Ya está activada": "Already activated",
    "Este producto ya funciona. Si es tuyo, lo verás en tu cuenta.": "This product already works. If it's yours, you'll see it in your account.",
    "Activa tu placa para mascota": "Activate your pet tag",
    "Activa tu tarjeta de emergencia": "Activate your emergency card",
    "Activa tu placa para puerta": "Activate your door plaque",
    "Quien encuentre a tu mascota podrá avisarte al escanearla.": "Whoever finds your pet can alert you by scanning it.",
    "Si te pasa algo, quien la escanee podrá avisar a tus contactos de confianza.": "If something happens to you, whoever scans it can alert your trusted contacts.",
    "Si pasa algo en casa, quien la escanee podrá avisar a tu familia y a tus contactos de confianza.": "If something happens at home, whoever scans it can alert your family and your trusted contacts.",
    "¡Lista!": "All set!",
    "Ya funciona. Pruébala: escanéala con el móvil.": "It works now. Try it: scan it with your phone.",
    "Esta placa aún no está activada": "This tag isn't activated yet",
    "Esta tarjeta de emergencia aún no está activada": "This emergency card isn't activated yet",
    "Esta placa para puerta aún no está activada": "This door plaque isn't activated yet",
    "Si es tuya, actívala en un minuto: entra en tu cuenta y listo.": "If it's yours, activate it in a minute: sign in and you're done.",
    "¿Quieres que lleve un código QR?": "Do you want it to have a QR code?",
    "Solo el aviso de que aquí viven mascotas.": "Just the notice that pets live here.",
    "Sí, para que puedan avisarme": "Yes, so people can alert me",
    "Quien lo escanee solo ve el botón «Avisar a su familia».": "Whoever scans it only sees the «Alert the family» button.",
    "Sí, y que vean cómo cuidarlas": "Yes, and show how to look after them",
    "Además, ve los cuidados que has marcado como visibles para todos.": "They also see the care details you marked as visible to everyone.",
    "Entre las dos opciones con QR puedes cambiar cuando quieras sin volver a imprimir. Nunca se enseña tu dirección ni tu nombre.": "You can switch between the two QR options at any time without reprinting. Your address and name are never shown.",
    "Este producto ya está activado. Si es tuyo, lo verás en tu cuenta.": "This product is already activated. If it's yours, you'll see it in your account.",
    "Elige qué mascota va a llevar esta placa.": "Choose which pet will wear this tag.",
    "Alguien ha escaneado la placa de tu puerta: puede pasar algo en casa": "Someone has scanned your door plaque: something may be happening at home",
    "Alguien ha usado tu tarjeta de emergencia: tus contactos de confianza ya han recibido la alerta": "Someone has used your emergency card: your trusted contacts have been alerted",
    // Giro a «plan de emergencia» (portada y preguntas frecuentes)
    "¿Cómo se llama tu mascota?": "What's your pet's name?",
    "Empezamos por lo básico. Su foto, sus cuidados y lo demás, después.": "Let's start with the basics. Their photo, care and the rest come later.",
    "¿Qué es?": "What kind of pet?",
    "Siguiente": "Next",
    "¿Quién cuidaría de tu mascota si te pasa algo?": "Who would look after your pet if something happens to you?",
    "Le avisaremos al momento y verá lo que necesita. Puedes añadir más personas después.": "We'll let them know straight away and they'll see what your pet needs. You can add more people later.",
    "Su nombre": "Their name",
    "Su móvil": "Their mobile",
    "O su email": "Or their email",
    "Le llegará un enlace para aceptar. Hasta que no acepte, no verá nada.": "They'll get a link to accept. Until they accept, they won't see anything.",
    "Lleva encima tu tarjeta de emergencia": "Carry your emergency card with you",
    "Si te pasa algo, quien te atienda la escanea y avisamos a tus contactos de confianza. Imprímela, recórtala y guárdala en la cartera. El PDF trae también dos llaveros.": "If something happens to you, whoever helps you scans it and we alert your trusted contacts. Print it, cut it out and keep it in your wallet. The PDF also includes two keyrings.",
    "Terminar": "Finish",
    "‹ Atrás": "‹ Back",
    "Pon su móvil o su email, para poder mandarle la invitación.": "Add their mobile or email so you can send them the invitation.",
    "¡Bien hecho! Tu plan ya está en marcha. Aquí ves lo que falta.": "Well done! Your plan is under way. Here's what's left.",
    "Ver todos los pasos": "See all steps",
    "Quién cuida de tus mascotas": "Who looks after your pets",
    "Ajustes": "Settings",
    "Tu plan": "Your plan",
    "Tu tarjeta de emergencia y placas": "Your emergency card and tags",
    "Descárgalas en PDF e imprímelas en casa. Lleva la tarjeta en la cartera y el llavero con tus llaves.": "Download them as PDFs and print them at home. Keep the card in your wallet and the keyring with your keys.",
    "Tu plan está listo": "Your plan is ready",
    "Empieza tu plan de emergencia": "Start your emergency plan",
    "Tu plan está casi listo": "Your plan is almost ready",
    "Tu plan va avanzando": "Your plan is coming along",
    "Si cambia algo (un contacto, su medicación…), actualízalo aquí.": "If anything changes (a contact, their medication…), update it here.",
    "Añade a tu mascota": "Add your pet",
    "Añadir a tu mascota": "Add your pet",
    "Completa su ficha: foto, cuidados y veterinario": "Complete their profile: photo, care and vet",
    "Completar su ficha": "Complete their profile",
    "Elige quién cuidaría de tus mascotas": "Choose who would look after your pets",
    "Elegir quién las cuida": "Choose who looks after them",
    "Descarga tu tarjeta de emergencia y llévala encima": "Download your emergency card and carry it with you",
    "Descargar mi tarjeta de emergencia": "Download my emergency card",
    "Guarda AlertaPatas en tus contactos, para que los avisos no acaben en spam": "Save AlertaPatas in your contacts so alerts don't end up in spam",
    "Guardar AlertaPatas en mis contactos": "Save AlertaPatas in my contacts",
    "Copiar alertas@alertapatas.es": "Copy alertas@alertapatas.es",
    "Copiado. Añade alertas@alertapatas.es a los contactos de tu correo.": "Copied. Add alertas@alertapatas.es to your email contacts.",
    "Así funciona": "How it works",
    "Elige una situación:": "Choose a situation:",
    "Prepara gratis su plan de emergencia en 5 minutos: quién la cuidaría y qué necesita. Tu tarjeta de emergencia avisa a quien tú elijas.": "Set up their emergency plan for free in 5 minutes: who would look after them and what they need. Your emergency card alerts the people you choose.",
    "Lua está sola en casa. Toca para ver qué necesita.": "Lua is home alone. Tap to see what Lua needs.",
    "Han escaneado su tarjeta de emergencia. Lua está sola en casa.": "Someone scanned their emergency card. Lua is home alone.",
    "Empieza hoy: en 5 minutos lo tienes listo": "Start today: it's ready in 5 minutes",
    "Lo que más nos preguntan": "What people ask us most",
    "Avísame": "Let me know",
    "Plan de emergencia para tu mascota, listo en 5 minutos": "Your pet's emergency plan, ready in 5 minutes",
    "Plan de emergencia · Gratis": "Emergency plan · Free",
    "Si te pasa algo,": "If something happens to you,",
    "tu mascota no se queda sola": "your pet won't be left alone",
    "Crea gratis su plan de emergencia en 5 minutos: quién la cuida, qué necesita y cómo se enteran. Tu tarjeta de emergencia hace el resto.": "Create their emergency plan for free in 5 minutes: who looks after them, what they need and how they find out. Your emergency card does the rest.",
    "Crear su plan gratis": "Create their plan for free",
    "Gratis · Sin datos de pago · Sin apps · Tus datos en Europa": "Free · No payment details · No apps · Your data stays in Europe",
    "Lua está en casa sin nadie. Toca para ver qué necesita.": "Lua is home alone. Tap to see what Lua needs.",
    "Listo en 5 minutos": "Ready in 5 minutes",
    "Tú decides quién ve qué": "You decide who sees what",
    "Tu plan cubre las tres situaciones.": "Your plan covers all three situations.",
    "Quien te atiende escanea tu tarjeta o tu llavero de emergencia y tus contactos de confianza se enteran al momento. Saben qué come, qué medicinas toma y quién es su veterinario.": "Whoever helps you scans your emergency card or keyring and your trusted contacts find out straight away. They know what your pet eats, which medicines they take and who their vet is.",
    "Ven lo que Lua necesita: comida, medicinas y su veterinario. Y tú, tranquilidad.": "They see what Lua needs: food, medicines and their vet. And you get peace of mind.",
    "Si te pasa algo a ti, alguien de confianza cuida de tu mascota.": "If something happens to you, someone you trust looks after your pet.",
    "Tu plan, en 3 pasos": "Your plan, in 3 steps",
    "Cuéntanos qué necesita": "Tell us what they need",
    "Su ficha de cuidados: comida, medicinas y veterinario. Tú decides quién ve cada dato.": "Their care profile: food, medicines and vet. You decide who sees each detail.",
    "Elige quién la cuida": "Choose who looks after them",
    "Invita a tus contactos de confianza por WhatsApp o email. Sin apps.": "Invite your trusted contacts by WhatsApp or email. No apps.",
    "Lleva tu tarjeta de emergencia": "Carry your emergency card",
    "Imprímela gratis con su llavero, la placa para su collar y la de tu puerta. Si algo pasa, avisamos al momento.": "Print it for free with its keyring, the tag for their collar and the one for your door. If something happens, we alert people straight away.",
    "Ya se lo he dicho a mi familia. ¿Para qué más?": "I've already told my family. Why do I need more?",
    "¡Genial! El plan hace que se enteren al momento aunque tú no puedas avisar, y que tengan a mano su comida, sus medicinas y su veterinario.": "Great! The plan makes sure they find out straight away even if you can't tell them, and that they have their food, medicines and vet at hand.",
    "¡Genial! El plan hace que se enteren al momento aunque tú no puedas avisar, y que tengan a mano su comida, sus medicinas y su veterinario. Así nadie tiene que adivinar nada.": "Great! The plan makes sure they find out straight away even if you can't tell them, and that they have their food, medicines and vet at hand. That way nobody has to guess.",
    "Crear tu plan es gratis y sin datos de pago: ficha de cuidados completa, un contacto de confianza y los diseños para imprimir. Lo básico seguirá siendo gratis.": "Creating your plan is free, with no payment details: full care profile, one trusted contact and the printable designs. The basics will always be free.",
    "¿Quién ve mis datos?": "Who sees my details?",
    "Quien escanea tu tarjeta de emergencia solo ve un botón para avisar a tus contactos, nunca tu dirección. La ficha completa solo la ven tus contactos de confianza. Todo se guarda en Europa y lo borras cuando quieras.": "Whoever scans your emergency card only sees a button to alert your contacts, never your address. Only your trusted contacts see the full profile. Everything is stored in Europe and you can delete it whenever you like.",
    "No. Ni tú, ni tus contactos, ni quien te ayude. Funciona en el navegador de cualquier móvil.": "No. Not you, not your contacts, not whoever helps you. It works in any phone's browser.",
    "Hoy, 5 minutos. Mañana, tranquilidad.": "5 minutes today. Peace of mind tomorrow.",
    "Antes de empezar": "Before you start",
    "El plan de emergencia para tu mascota. Si te pasa algo, tu tarjeta o tu llavero de emergencia avisan a tus contactos de confianza y les enseñan lo que necesita. Además, una placa para su collar por si se pierde y otra para tu puerta por si hay una emergencia en casa. Todo desde tu cuenta, sin apps.": "The emergency plan for your pet. If something happens to you, your emergency card or keyring alerts your trusted contacts and shows them what your pet needs. Plus a tag for their collar in case they get lost and one for your door in case there's an emergency at home. All from your account, no apps.",
    "Crear tu plan es gratis y sin datos de pago: ficha de cuidados completa, contactos de confianza y los diseños para imprimir. Lo básico seguirá siendo gratis. Muy pronto llegará la Colección AlertaPatas, con placas y tarjetas resistentes y listas para usar: apúntate a la lista y te avisamos.": "Creating your plan is free, with no payment details: full care profile, trusted contacts and the printable designs. The basics will always be free. The AlertaPatas Collection is coming soon, with sturdy ready-to-use tags and cards: join the list and we'll let you know.",
    "Si te pasa algo a ti · Tarjeta de emergencia y contactos de confianza": "If something happens to you · Emergency card and trusted contacts",
    "¿Y si nadie ve mi tarjeta de emergencia?": "What if nobody sees my emergency card?",
    "Por eso hay tarjeta para la cartera y llavero para las llaves: dos cosas que siempre llevas encima. Las dos dicen claramente que hay mascotas en casa que dependen de ti.": "That's why there's a card for your wallet and a keyring for your keys: two things you always carry. Both clearly say there are pets at home who depend on you.",
    "¿Y si alguien la escanea de broma?": "What if someone scans it as a joke?",
    "Tú también recibes la alerta al momento, así que puedes decir a tus contactos que estás bien. Además, quien avisa tiene que contar qué ha pasado.": "You get the alert straight away too, so you can tell your contacts you're fine. And whoever sends it has to say what happened.",
    "Ya tengo una placa con QR u otra app. ¿Me sirve AlertaPatas?": "I already have a QR tag or another app. Is AlertaPatas useful to me?",
    "Sí, se complementan. Las placas y apps de mascotas piensan en que se pierda. AlertaPatas piensa sobre todo en qué pasa si te pasa algo a ti.": "Yes, they work together. Pet tags and apps are about your pet getting lost. AlertaPatas is mainly about what happens if something happens to you.",
    "Si se pierde · Placa para mascota y modo búsqueda": "If they get lost · Pet tag and search mode",
    "Si hay una emergencia en casa · Placa para puerta": "If there's an emergency at home · Door sign",
    "Entrar · AlertaPatas": "Log in · AlertaPatas",
    "Mi cuenta · AlertaPatas": "My account · AlertaPatas",
    "Nueva contraseña · AlertaPatas": "New password · AlertaPatas",
    "Invitación · AlertaPatas": "Invitation · AlertaPatas",
    "¡Gracias! · AlertaPatas": "Thank you! · AlertaPatas",
    "AlertaPatas · Placa": "AlertaPatas · Tag",
    "AlertaPatas · Tarjeta de emergencia": "AlertaPatas · Emergency card",

    // Preguntas frecuentes (preguntas.html)
    "Preguntas frecuentes": "Frequently asked questions",
    "Pulsa una pregunta para ver la respuesta.": "Tap a question to see the answer.",
    "¿Tienes dudas?": "Got questions?",
    "Mira las preguntas frecuentes": "Check our FAQ",
    "¿No encuentras tu respuesta? Escríbenos a": "Can't find your answer? Write to us at",
    "Resolvemos tus dudas sobre AlertaPatas: la placa para mascota, el modo búsqueda, la placa para puerta, la tarjeta de emergencia y los contactos de confianza.": "Answers to your questions about AlertaPatas: the pet tag, search mode, the door plaque, the emergency card and trusted contacts.",
    "Lo básico": "The basics",
    "Vuelve por patas · Placa para mascota y modo búsqueda": "Paws Back Home · Pet tag and search mode",
    "Salir por patas · Placa para puerta": "Paws to Safety · Door plaque",
    "Patas en buenas manos · Tarjeta de emergencia y contactos de confianza": "In Good Paws · Emergency card and trusted contacts",
    "Alertas y privacidad": "Alerts and privacy",
    "Colección AlertaPatas": "AlertaPatas Collection",
    "Placas y tarjetas listas para usar": "Tags, plaques and cards ready to use",
    "Toda la colección": "The whole collection",
    "Añade primero tus mascotas para poder crear la placa para puerta.": "Add your pets first so you can create the door plaque.",
    "¿Qué es la Comunidad AlertaPatas?": "What is the AlertaPatas Community?",
    "Personas que echan una mano para encontrar mascotas perdidas cerca de donde viven o pasean. Cuando una mascota entra en modo búsqueda, avisamos a los miembros que estén cerca del sitio donde se vio por última vez. Hoy por ti, mañana por mí.": "People who lend a hand to find lost pets near where they live or walk. When a pet goes into search mode, we alert the members near the place where it was last seen. Today for you, tomorrow for me.",
    "¿Necesito tener mascota para unirme?": "Do I need a pet to join?",
    "No. Solo necesitas una cuenta gratis. Y para pedir ayuda a la Comunidad tampoco hace falta ser miembro, aunque te animamos a unirte.": "No. You just need a free account. And you don't need to be a member to ask the Community for help, although we encourage you to join.",
    "¿Cómo me llegan las alertas de la Comunidad?": "How do Community alerts reach me?",
    "Por email, como notificación en el móvil o las dos cosas, como prefieras. Marcas hasta 5 zonas (casa, parque, trabajo…) con un radio de 1 a 20 km cada una y eliges cuántas alertas quieres como máximo al día. Cuando la mascota vuelve a casa, también te lo contamos. En iPhone, para recibir notificaciones hay que añadir AlertaPatas a la pantalla de inicio.": "By email, as a phone notification or both, as you prefer. You mark up to 5 areas (home, park, work…) with a radius of 1 to 20 km each and choose the maximum number of alerts per day. When the pet is back home, we let you know too. On iPhone, you need to add AlertaPatas to your home screen to get notifications.",
    "¿Alguien verá dónde vivo?": "Will anyone see where I live?",
    "No. Tus zonas solo las ves tú. Y cuando una mascota se pierde, enseñamos solo una zona aproximada, un círculo de unos 500 m, nunca el punto exacto.": "No. Only you can see your areas. And when a pet is lost, we only show an approximate area, a circle of about 500 m, never the exact spot.",
    "¿Qué es AlertaPatas?": "What is AlertaPatas?",
    "Una web para que tu mascota tenga ayuda siempre: una placa para puerta por si hay una emergencia en casa, una placa para mascota con QR para el collar y una tarjeta o llavero de emergencia por si a ti te pasa algo. Todo se gestiona desde tu cuenta.": "A website so your pet always has help: a door plaque in case of an emergency at home, a pet tag with a QR code for the collar and an emergency card or keyring in case something happens to you. You manage it all from your account.",
    "¿Cuánto cuesta?": "How much does it cost?",
    "Crear tu cuenta, registrar a tus mascotas y descargar los diseños para imprimir es gratis. Muy pronto llegará la Colección AlertaPatas, con placas y tarjetas resistentes y listas para usar: apúntate a la lista y te avisamos.": "Creating your account, adding your pets and downloading the designs to print is free. The AlertaPatas Collection is coming very soon, with durable tags, plaques and cards ready to use: join the list and we'll let you know.",
    "¿Tengo que instalar algo?": "Do I need to install anything?",
    "No, funciona en el navegador. Si quieres, puedes añadirla a la pantalla de inicio del móvil como una app. Quien escanea la placa tampoco necesita instalar nada.": "No, it works in your browser. If you like, you can add it to your phone's home screen like an app. Whoever scans the tag doesn't need to install anything either.",
    "¿Puedo registrar a varias mascotas?": "Can I add more than one pet?",
    "Sí, todas las que quieras: perros, gatos, conejos, aves, reptiles y muchas más.": "Yes, as many as you like: dogs, cats, rabbits, birds, reptiles and many more.",
    "¿Cómo funciona la placa para mascota?": "How does the pet tag work?",
    "Cada mascota tiene su propio QR. Quien la encuentra lo escanea con la cámara del móvil, ve su nombre y lo que tú elijas enseñar, y con un botón te avisa, con su ubicación si da permiso.": "Each pet has its own QR code. Whoever finds your pet scans it with their phone camera, sees its name and whatever you choose to show, and alerts you with one button, including their location if they allow it.",
    "¿Qué es el modo búsqueda?": "What is search mode?",
    "Un interruptor en la ficha de tu mascota. Al activarlo, marcas en el mapa dónde se vio por última vez y avisamos a la Comunidad AlertaPatas de la zona. Además, la placa enseña tu mensaje, te avisamos cada vez que alguien la escanea, tus contactos de confianza se enteran al momento y puedes imprimir un cartel de búsqueda. Cuando vuelva a casa, lo quitas.": "A switch on your pet's profile. When you turn it on, you mark on the map where your pet was last seen and we alert the AlertaPatas Community in that area. The tag also shows your message, we alert you every time someone scans it, your trusted contacts find out straight away and you can print a search poster. When your pet is back home, you turn it off.",
    "¿Se verá mi teléfono al escanear la placa?": "Will my phone number show when the tag is scanned?",
    "Tú decides: solo en modo búsqueda (así viene por defecto), siempre o nunca.": "You decide: only in search mode (the default), always or never.",
    "¿Y el NFC?": "What about NFC?",
    "Los diseños gratis para imprimir llevan código QR, que se lee con la cámara de cualquier móvil. Algunos productos de la Colección AlertaPatas podrán llevar también un chip NFC: bastará con acercar el móvil.": "The free printable designs have a QR code, which any phone camera can read. Some products in the AlertaPatas Collection will also have an NFC chip: you'll just need to hold your phone close.",
    "Si cambio de teléfono, ¿tengo que reimprimir la placa?": "If I change my phone number, do I need to reprint the tag?",
    "No. La placa solo lleva un código. Cambias tus datos en tu cuenta y la placa enseña lo nuevo al momento.": "No. The tag only holds a code. Update your details in your account and the tag shows the new ones straight away.",
    "¿Qué pone la placa para puerta?": "What does the door plaque say?",
    "Que dentro hay mascotas y cuántas de cada tipo, para que bomberos y vecindario lo sepan en una emergencia. También lleva el 112 y un QR a nuestra web. Sin nombres ni datos personales, para que tu casa siga segura.": "That there are pets inside and how many of each kind, so firefighters and neighbours know in an emergency. It also shows 112 and a QR code to our website. No names or personal details, so your home stays safe.",
    "¿Para qué sirve la tarjeta de emergencia?": "What is the emergency card for?",
    "La llevas en la cartera o el llavero. Si sufres un accidente, quien te atienda la escanea: primero le recordamos llamar al 112 y después puede avisar a tus contactos de confianza.": "You carry it in your wallet or on your keyring. If you have an accident, whoever helps you scans it: first we remind them to call 112, and then they can alert your trusted contacts.",
    "¿Quiénes son los contactos de confianza?": "Who are trusted contacts?",
    "Familia, amistades o vecindario que cuidarían de tus mascotas. Les mandas una invitación por WhatsApp, email o enlace. Al aceptarla verán las fichas, las alertas y si alguna mascota está en modo búsqueda.": "Family, friends or neighbours who would look after your pets. You send them an invitation by WhatsApp, email or link. Once they accept, they'll see the profiles, the alerts and whether any pet is in search mode.",
    "¿Quién ve cada dato?": "Who sees each detail?",
    "Al lado de cada dato eliges: todo el mundo o solo tus contactos de confianza (por ejemplo, la medicación). El nombre y la especie siempre se ven.": "Next to each detail you choose: everyone, or only your trusted contacts (medication, for example). The name and species are always shown.",
    "¿Cómo me llegan las alertas?": "How do I get alerts?",
    "Te llegan por email, como notificación en el móvil si la activas en «Mi cuenta» → Alertas, y aparecen al momento en «Mi cuenta», con sonido. Si tu mascota está en modo búsqueda, o si alguien avisa desde tu tarjeta, también reciben la alerta tus contactos de confianza. En iPhone, para recibir notificaciones hay que añadir AlertaPatas a la pantalla de inicio.": "They arrive by email, as a phone notification if you turn it on in “My account” → Alerts, and show up straight away in “My account”, with a sound. If your pet is in search mode, or if someone sends an alert from your card, your trusted contacts get the alert too. On iPhone, you need to add AlertaPatas to your home screen to get notifications.",
    "¿Mis datos están seguros?": "Is my data safe?",
    "Se guardan en servidores de la Unión Europea (Frankfurt) y solo se usan para proteger a tus mascotas. Puedes borrar tu cuenta, con todo lo que tiene, cuando quieras desde «Mi cuenta».": "It's stored on servers in the European Union (Frankfurt) and only used to protect your pets. You can delete your account, with everything in it, whenever you like from “My account”.",

    // Página de inicio
    "Entrar": "Log in",
    "Mi cuenta": "My account",
    "Apúntate": "Sign up",
    "Crear cuenta": "Sign up",
    "Crea tu cuenta gratis": "Create your free account",
    "Muy pronto en España": "Coming soon to Spain",
    "Ya disponible · Empieza gratis": "Available now · Start for free",
    "En casa, en la calle o si a ti te pasa algo: tu mascota siempre tendrá a alguien que la ayude.": "At home, out and about, or if something happens to you: your pet will always have someone to help.",
    "Proteger a mi mascota gratis": "Protect my pet for free",
    "Prepárate para lo que pueda pasar": "Be ready for whatever happens",
    "Si hay una emergencia en casa": "If there is an emergency at home",
    "Salir por patas": "Paws to Safety",
    "Vuelve por patas": "Paws Back Home",
    "Patas en buenas manos": "In Good Paws",
    // Textos a demanda (ⓘ y «Leer más»)
    "Una placa para tu puerta que avisa a bomberos y vecinos de que dentro hay mascotas.": "A plaque for your door that tells firefighters and neighbours there are pets inside.",
    "Dice cuántas, sin nombres ni datos que pongan en riesgo tu casa. Descárgala gratis e imprímela en un minuto.": "It says how many, with no names or details that put your home at risk. Download it for free and print it in a minute.",
    "Una placa para mascota con QR y NFC. Si alguien la escanea, te llega una alerta con el sitio exacto en el mapa.": "A pet tag with QR and NFC. If someone scans it, you get an alert with the exact spot on the map.",
    "Quien encuentre a tu mascota solo necesita su móvil, sin instalar nada. Activa el": "Whoever finds your pet only needs their phone, with nothing to install. Turn on",
    "Una tarjeta de emergencia para tu cartera, o un llavero, que avisa a tus contactos de confianza si sufres un accidente.": "An emergency card for your wallet, or a keyring, that alerts your trusted contacts if you have an accident.",
    "Quien te atienda la escanea y tus contactos verán al momento lo que tu mascota necesita: comida, medicinas y veterinario.": "Whoever helps you scans it and your contacts will instantly see what your pet needs: food, medicines and vet.",
    "Únete gratis y te avisamos si se pierde una mascota cerca de tus zonas.": "Join for free and we'll let you know if a pet goes missing near your areas.",
    "Si te encantan los animales y sueles pasear por el parque, la playa o el monte, puedes echar un ojo cuando alguien busca a su mascota. Nunca verás la dirección de nadie, solo una zona aproximada.": "If you love animals and often walk in the park, on the beach or in the hills, you can keep an eye out when someone is looking for their pet. You'll never see anyone's address, only an approximate area.",
    "Leer más": "Read more",
    "Más información": "More information",
    "Instálala como una app: tendrás su icono en tu pantalla de inicio y la abrirás con un toque, como cualquier otra app.": "Install it like an app: you'll have its icon on your home screen and open it with one tap, like any other app.",
    "¿Cómo se instala en el iPhone?": "How do I install it on iPhone?",
    "¿Cómo se instala?": "How do I install it?",
    "Abre AlertaPatas desde su icono": "Open AlertaPatas from its icon",
    "Una placa para tu puerta que avisa a bomberos y vecinos de que dentro hay mascotas, y cuántas. Sin nombres ni datos que pongan en riesgo tu casa. Descárgala gratis e imprímela en un minuto.": "A plaque for your door that tells firefighters and neighbours there are pets inside, and how many. No names or details that put your home at risk. Download it for free and print it in a minute.",
    "Si se despista en la calle": "If they wander off",
    "Una placa para mascota con QR y NFC. Quien encuentre a tu mascota la escanea con el móvil, sin instalar nada, y te llega una alerta con el sitio exacto en el mapa. Activa el": "A pet tag with QR and NFC. Whoever finds your pet scans it with their phone, with nothing to install, and you get an alert with the exact spot on the map. Turn on",
    "y tu teléfono y tu mensaje aparecen al momento, y tus contactos de confianza se suman a la búsqueda.": "and your phone number and message appear straight away, and your trusted contacts join the search.",
    "Si a ti te pasa algo": "If something happens to you",
    "Una tarjeta de emergencia para tu cartera, o un llavero. Si sufres un accidente, quien te atienda la escanea y avisa a tus contactos de confianza. Verán al momento lo que tu mascota necesita: comida, medicinas y veterinario.": "An emergency card for your wallet, or a keyring. If you have an accident, whoever helps you scans it and alerts your trusted contacts. They will instantly see what your pet needs: food, medicines and vet.",
    "Y si algo pasa...": "And if something happens...",
    "Tu mascota nunca estará sola.": "Your pet will never be alone.",
    "Registra a tus mascotas, elige a tus contactos de confianza y descarga tus placas y tu tarjeta de emergencia para imprimir. Gratis.": "Register your pets, choose your trusted contacts and download your tags, door plaque and emergency card to print. For free.",
    "¿Ya tienes cuenta?": "Already have an account?",
    "Entra aquí": "Log in here",
    "¿Quieres la placa o la tarjeta ya hechas?": "Want the tag or the card ready-made?",
    "Muy pronto podrás pedir la Colección AlertaPatas: placas y tarjetas resistentes, con su QR, listas para usar. Apúntate y serás de las primeras personas en saberlo, con ventajas por apuntarte pronto.": "Very soon you'll be able to order the AlertaPatas Collection: durable tags, plaques and cards with their QR code, ready to use. Sign up and you'll be among the first to know, with perks for signing up early.",
    "¿Qué te interesa?": "What are you interested in?",
    "Placa para mascota · Vuelve por patas": "Pet tag · Paws Back Home",
    "Tarjeta o llavero de emergencia · Patas en buenas manos": "Emergency card or keyring · In Good Paws",
    "Placa para puerta · Salir por patas": "Door plaque · Paws to Safety",
    "Todo": "Everything",
    "Avisadme": "Let me know",
    "Tu mascota, protegida": "Your pet, protected",
    // Portada nueva (17-dic): situaciones, demo, kit y cierre
    "Gratis · Sin tarjeta · Sin apps · Tus datos, a salvo": "Free · No credit card · No apps · Your data, kept safe",
    "Quien la encuentre escanea su placa con el móvil y te llega una alerta con el lugar en el mapa. Y la Comunidad AlertaPatas de tu zona ayuda a buscar.": "Whoever finds your pet scans their tag with a phone and you get an alert with the spot on the map. And the AlertaPatas Community in your area helps search.",
    "Toca cada situación:": "Tap each situation:",
    "Se pierde tu mascota": "Your pet gets lost",
    "Te pasa algo a ti": "Something happens to you",
    "Miembros de la Comunidad avisados": "Community members alerted",
    "Ver a Lua y la zona": "See Lua and the area",
    "Avisamos al momento a los miembros de la Comunidad AlertaPatas que están cerca.": "We instantly alert AlertaPatas Community members nearby.",
    "Quien la ve o la encuentra te avisa con un toque y su ubicación, y lo ves al momento en el mapa.": "Whoever sees or finds them alerts you with one tap and their location, and you see it on the map instantly.",
    "Habláis por teléfono o WhatsApp y Lua vuelve a casa.": "You talk by phone or WhatsApp and Lua comes back home.",
    "Saben cuántas mascotas podría haber dentro. Sin nombres ni datos tuyos.": "They know how many pets could be inside. No names or personal details.",
    "Crea la ficha de tu mascota": "Create your pet's profile",
    "A ti, a tus contactos de confianza y, si se pierde, a la Comunidad AlertaPatas de tu zona.": "You, your trusted contacts and, if your pet gets lost, the AlertaPatas Community in your area.",
    "Si se pierde una mascota, avisamos a los miembros que están cerca para que estén atentos. Solo a quien se ha unido, y solo en las zonas que elige.": "If a pet goes missing, we alert nearby members so they can keep an eye out. Only people who have joined, and only in the areas they choose.",
    "¿Cómo funciona la Comunidad?": "How does the Community work?",
    "Eliges tus zonas": "You choose your areas",
    "(casa, parque, trabajo…) y hasta qué distancia quieres enterarte.": "(home, park, work…) and how far away you want to hear about.",
    "Si se pierde una mascota en tu zona,": "If a pet goes missing in your area,",
    "te avisamos por email o en el móvil, como prefieras y con un máximo al día.": "we alert you by email or on your phone, as you prefer, with a daily maximum.",
    "Si la ves, avisas a su familia": "If you see them, you alert their family",
    "con un toque. Nunca verás direcciones, solo una zona aproximada.": "with one tap. You'll never see addresses, only an approximate area.",
    "Mapa con tres zonas elegidas por un miembro: casa, parque y trabajo, cada una con su radio. Una mascota perdida dentro de la zona del parque activa la alerta.": "Map with three areas chosen by a member: home, park and work, each with its radius. A lost pet inside the park area triggers the alert.",
    "EN CASO DE EMERGENCIA": "IN CASE OF EMERGENCY",
    "AQUÍ VIVEN": "PETS INSIDE",
    "PERROS": "DOGS",
    "GATOS": "CATS",
    "OTROS": "OTHERS",
    "Protege a tus mascotas": "Protect your pets",
    "Una placa para su collar, otra para tu puerta y una tarjeta para tu cartera. Si algo pasa, avisan a quien puede ayudar.": "A tag for their collar, a plaque for your door and a card for your wallet. If something happens, they alert whoever can help.",
    "Sin apps.": "No apps.",
    "Gratis · Sin tarjeta · Sin apps · Tus datos no se venden": "Free · No credit card · No apps · Your data is never sold",
    "ALERTAPATAS · ahora": "ALERTAPATAS · now",
    "Han escaneado la placa de Lua": "Lua's tag has been scanned",
    "A 350 m de casa. Toca para ver el mapa.": "350 m from home. Tap to see the map.",
    "Funciona con cualquier móvil": "Works with any phone",
    "Tú decides qué se ve": "You decide what's shown",
    "Listo en 2 minutos": "Ready in 2 minutes",
    "¿Y si un día…?": "What if one day…?",
    "Alguien que ayuda en cada situación.": "Someone to help in every situation.",
    "…se pierde?": "…they get lost?",
    "Placa para mascota": "Pet tag",
    "Placa para puerta": "Door plaque",
    "Quien la encuentre escanea su placa con el móvil y te llega una alerta con el sitio en el mapa. Y la Comunidad de tu zona ayuda a buscar.": "Whoever finds your pet scans their tag with a phone and you get an alert with the spot on the map. And the Community in your area helps search.",
    "Sin instalar apps": "No apps to install",
    "Mapa al momento": "Instant map",
    "«Vuelve por patas»": "“Paws Back Home”",
    "Ver cómo funciona →": "See how it works →",
    "Solo en AlertaPatas": "Only at AlertaPatas",
    "…te pasa algo a ti?": "…something happens to you?",
    "Tarjeta y llavero de emergencia": "Emergency card and keyring",
    "Si sufres un accidente, tu tarjeta y llavero ayudan a avisar a tus contactos de confianza para que cuiden de tus mascotas como si fueras tú.": "If you have an accident, your card and keyring help alert your trusted contacts so they look after your pets just as you would.",
    "Comida y medicinas": "Food and medicines",
    "Su veterinario": "Their vet",
    "«Tu mascota en buenas manos»": "“Your pet in good hands”",
    "…hay una emergencia en casa?": "…there's an emergency at home?",
    "Bomberos y vecinos sabrán cuántas mascotas podría haber dentro, para poder salvarlas aunque tú no estés.": "Firefighters and neighbours will know how many pets could be inside, so they can save them even if you're not there.",
    "Sin nombres ni datos": "No names or details",
    "Imprímela gratis": "Print it for free",
    "Situaciones": "Situations",
    "Míralo funcionar": "See it in action",
    "Toca lo que te preocupa:": "Tap what worries you:",
    "Se pierde": "They get lost",
    "Te pasa algo": "Something happens to you",
    "Emergencia en casa": "Emergency at home",
    "Miembros avisados": "Members alerted",
    "Se busca a Lua cerca de ti": "Lua is missing near you",
    "Mediana, color canela. Vista por última vez a 600 m.": "Medium-sized, tan colour. Last seen 600 m away.",
    "Ver la zona · La he visto": "See the area · I've seen them",
    "Activas el modo búsqueda con un toque y marcas dónde se vio por última vez.": "You turn on search mode with one tap and mark where they were last seen.",
    "Avisamos al momento a los miembros de la Comunidad que están cerca.": "We instantly alert Community members nearby.",
    "Quien la ve o la encuentra escanea su placa, sin apps, y te llega la alerta en el mapa.": "Whoever sees or finds them scans their tag, with no apps, and you get the alert on the map.",
    "Le llamas o le escribes por WhatsApp y Lua vuelve a casa.": "You call or WhatsApp them and Lua comes back home.",
    "Muchos ojos buscando a la vez. Hoy por ti, mañana por mí.": "Many eyes searching at once. Today for you, tomorrow for me.",
    "Alex necesita tu ayuda con Lua": "Alex needs your help with Lua",
    "Han escaneado su tarjeta de emergencia. Lua está en casa sin nadie.": "Their emergency card has been scanned. Lua is home alone.",
    "Ver la ficha de Lua": "See Lua's profile",
    "Quien te atiende ve tu tarjeta en la cartera o el llavero y la escanea.": "Whoever helps you sees your card in your wallet or on your keyring and scans it.",
    "Tus contactos de confianza reciben el aviso al momento.": "Your trusted contacts get the alert instantly.",
    "Ven lo que Lua necesita: comida, medicinas y su veterinario.": "They see what Lua needs: food, medicines and their vet.",
    "Solo en AlertaPatas: alguien cuida de tu mascota cuando te pasa algo a ti.": "Only at AlertaPatas: someone looks after your pet when something happens to you.",
    "En esta casa viven 2 mascotas": "2 pets live in this home",
    "1 perro y 1 gato. Ayúdanos a salir por patas.": "1 dog and 1 cat. Help us get out safely.",
    "Hay un incendio o una fuga y no estás en casa.": "There's a fire or a leak and you're not home.",
    "Bomberos y vecinos ven la placa de tu puerta.": "Firefighters and neighbours see the plaque on your door.",
    "Saben cuántas mascotas buscar dentro. Sin nombres ni datos tuyos.": "They know how many pets to look for inside. No names or personal details.",
    "Descárgala gratis e imprímela en un minuto.": "Download it for free and print it in a minute.",
    "Así de fácil": "It's that easy",
    "Crea su ficha": "Create their profile",
    "Nombre, foto, cuidados y a quién avisar. Tú decides qué se ve.": "Name, photo, care needs and who to alert. You decide what's shown.",
    "Imprime tu kit": "Print your kit",
    "Su placa, tu tarjeta y llavero y la placa para tu puerta. Gratis.": "Their tag, your card and keyring, and the plaque for your door. For free.",
    "Si algo pasa, te avisamos al momento": "If something happens, we alert you instantly",
    "A ti, a tus contactos de confianza y, si se pierde, a la Comunidad de tu zona.": "You, your trusted contacts and, if your pet gets lost, the Community in your area.",
    "Lo que todo el mundo pregunta": "What everyone asks",
    "Ya tiene microchip. ¿Para qué más?": "They already have a microchip. Why more?",
    "El microchip solo lo puede leer un veterinario con un lector especial. La placa la lee cualquier móvil, al momento. Se complementan.": "A microchip can only be read by a vet with a special reader. The tag can be read by any phone, instantly. They work together.",
    "Crear tu cuenta, registrar a tus mascotas y descargar los diseños para imprimir es gratis, sin tarjeta.": "Creating your account, registering your pets and downloading the printable designs is free, with no credit card.",
    "¿Hay que instalar una app?": "Do I need to install an app?",
    "No. Ni tú ni quien encuentre a tu mascota. Funciona en el navegador del móvil.": "No. Neither you nor whoever finds your pet. It works in the phone's browser.",
    "Ver todas las preguntas →": "See all questions →",
    "Tu kit AlertaPatas": "Your AlertaPatas kit",
    "Para su collar": "For their collar",
    "Para tu cartera": "For your wallet",
    "Para tu puerta": "For your door",
    "Hoy:": "Today:",
    "imprímelo gratis en casa.": "print it for free at home.",
    "Muy pronto:": "Very soon:",
    "te lo enviamos a casa, listo para usar.": "we'll send it to your home, ready to use.",
    "Avísame cuando salga": "Let me know when it's out",
    "Empieza hoy, es gratis": "Start today, it's free",
    "pase lo que pase": "whatever happens",
    "Tres formas sencillas de que esté a salvo: en casa, si se pierde y si a ti te pasa algo.": "Three simple ways to keep them safe: at home, if they get lost, and if something happens to you.",
    "Quiero probarlo antes que nadie": "I want to try it first",
    "Tres protecciones, una tranquilidad": "Three kinds of protection, one peace of mind",
    "Que reciba ayuda si hay una emergencia en casa": "Help for my pet if there is an emergency at home",
    "Un cartel para la puerta que avisa a bomberos y vecinos de cuántas mascotas hay dentro, sin datos que comprometan tu seguridad.": "A door sign that tells firefighters and neighbours how many pets are inside, with no details that put your safety at risk.",
    "«Ayúdanos a salir por patas»": "“Help us get out safely”",
    "Que me avisen si alguien encuentra a mi mascota": "Let me know if someone finds my pet",
    "Una placa con QR y NFC. Quien la encuentre la escanea con el móvil y te llega un aviso al momento. Si se pierde, activas el": "A pet tag with QR and NFC. Whoever finds your pet scans it with their phone and you get an alert straight away. If your pet goes missing, you turn on",
    "modo búsqueda": "search mode",
    "Que cuiden de mi mascota si me pasa algo": "Have my pet looked after if something happens to me",
    "Una tarjeta o llavero que llevas contigo. Si sufres un accidente, avisa a tus contactos de confianza con todo lo que tu mascota necesita.": "A card or key ring you carry with you. If you have an accident, it alerts your trusted contacts with everything your pet needs.",
    "Cómo funciona": "How it works",
    "Registra a tu mascota": "Register your pet",
    "Su nombre, sus cuidados y a quién avisar. Solo tú decides qué se muestra.": "Their name, their care and who to contact. Only you decide what is shown.",
    "Elige tu protección": "Choose your protection",
    "Placa para mascota, placa para puerta, tarjeta de emergencia o las tres. Puedes empezar con diseños imprimibles gratis.": "Pet tag, door plaque, emergency card or all three. You can start with free printable designs.",
    "Vive con tranquilidad": "Enjoy peace of mind",
    "Si algo pasa, las personas adecuadas se enteran a tiempo.": "If something happens, the right people find out in time.",
    "Apúntate a la lista de espera": "Join the waiting list",
    "Te avisaremos en cuanto AlertaPatas esté listo y tendrás ventajas por apuntarte pronto.": "We will let you know as soon as AlertaPatas is ready, and you will get perks for signing up early.",
    "Tu nombre": "Your name",
    "Tu email": "Your email",
    "¿Qué mascotas tienes?": "What pets do you have?",
    "Perro": "Dog",
    "Gato": "Cat",
    "Otro": "Other",
    "¿Qué servicio te interesa más?": "Which service interests you most?",
    "Cartel de puerta para emergencias": "Door sign for emergencies",
    "Placa QR/NFC si se pierde": "QR/NFC tag in case they get lost",
    "Tarjeta por si me pasa algo": "Card in case something happens to me",
    "Los tres": "All three",
    "He leído y acepto la": "I have read and accept the",
    "política de privacidad": "privacy policy",
    "No rellenes esto:": "Do not fill this in:",
    "Privacidad": "Privacy",
    "© 2026 AlertaPatas": "© 2026 AlertaPatas",

    // Gracias
    "¡Ya estás en la lista!": "You're on the list!",
    "Gracias por confiar en AlertaPatas. Te escribiremos en cuanto la Colección AlertaPatas esté lista.": "Thank you for trusting AlertaPatas. We'll write to you as soon as the AlertaPatas Collection is ready.",
    "Mientras tanto, síguenos en": "In the meantime, follow us on",
    "Volver al inicio": "Back to home",

    // Entrar y contraseñas
    "Crea tu cuenta": "Create your account",
    "Ya tengo cuenta": "I already have an account",
    "¡Hola de nuevo!": "Welcome back!",
    "Email": "Email",
    "Tu contraseña": "Your password",
    "Elige una contraseña": "Choose a password",
    "(mínimo 8 caracteres)": "(at least 8 characters)",
    "Crear mi cuenta": "Create my account",
    "He olvidado mi contraseña": "I've forgotten my password",
    "Recupera tu contraseña": "Reset your password",
    "Escribe tu email y te enviaremos un enlace para elegir una nueva.": "Type your email and we will send you a link to choose a new one.",
    "Enviarme el enlace": "Send me the link",
    "Volver": "Back",
    "Elige tu nueva contraseña": "Choose your new password",
    "Nueva contraseña": "New password",
    "Guardar contraseña": "Save password",
    "Volver a entrar": "Log in again",
    "Si ese email tiene cuenta, te llegará un enlace en unos minutos.": "If that email has an account, you will get a link in a few minutes.",
    "¡Casi está!": "Almost there!",
    "Copia la dirección y añádela a los contactos de tu correo (Gmail, Outlook…).": "Copy the address and add it to your email contacts (Gmail, Outlook…).",
    "Copiar alertas@alertapatas.es": "Copy alertas@alertapatas.es",
    "Copiado. Ahora añádelo a los contactos de tu correo.": "Copied. Now add it to your email contacts.",
    "Añade alertas@alertapatas.es a los contactos de tu correo.": "Add alertas@alertapatas.es to your email contacts.",
    "Al pulsar el botón se abre una ficha de contacto con nuestras dos direcciones: alertas@alertapatas.es (de ahí salen las alertas) y hola@alertapatas.es (para escribirnos). Guárdala y tu correo no mandará nuestras alertas a spam.": "The button opens a contact card with our two addresses: alertas@alertapatas.es (where alerts come from) and hola@alertapatas.es (to write to us). Save it and your email won't send our alerts to spam.",
    "Añade alertas@alertapatas.es a los contactos de tu correo para que nuestras alertas no acaben en spam.": "Add alertas@alertapatas.es to your email contacts so our alerts don't end up in spam.",
    "Pulsa «Copiar» y, en tu correo (Gmail, Outlook…), abre Contactos, crea uno nuevo y pega la dirección. Así tu correo no mandará nuestras alertas a spam.": "Press “Copy” and, in your email (Gmail, Outlook…), open Contacts, create a new one and paste the address. That way your email won't send our alerts to spam.",
    "Guarda AlertaPatas en tus contactos y tu correo nunca mandará a spam una alerta de AlertaPatas. Y si alguna vez encuentras un email nuestro en spam, márcalo como «No es spam».": "Save AlertaPatas to your contacts and your email will never send an AlertaPatas alert to spam. And if you ever find one of our emails in spam, mark it as “Not spam”.",
    "Pulsa «Copiar» y, en tu correo (Gmail, Outlook…), abre Contactos, crea uno nuevo y pega la dirección. Así tu correo nunca mandará a spam una alerta de AlertaPatas. Y si alguna vez encuentras un email nuestro en spam, márcalo como «No es spam».": "Press “Copy” and, in your email (Gmail, Outlook…), open Contacts, create a new one and paste the address. That way your email will never send an AlertaPatas alert to spam. And if you ever find one of our emails in spam, mark it as “Not spam”.",
    "Guarda AlertaPatas en tus contactos para que nuestras alertas no acaben en spam.": "Save AlertaPatas to your contacts so our alerts don't end up in spam.",
    "Si tu correo nos tiene en tus contactos, confía en nosotros y nunca mandará a spam una alerta de AlertaPatas. Se guardan alertas@alertapatas.es (de ahí salen las alertas) y hola@alertapatas.es (para escribirnos).": "If we're in your contacts, your email trusts us and will never send an AlertaPatas alert to spam. It saves alertas@alertapatas.es (where alerts come from) and hola@alertapatas.es (to write to us).",
    "Guardar en mis contactos": "Save to my contacts",
    "Ya lo he hecho": "I've done it",
    "Emails de alerta": "Alert emails",
    "Guarda AlertaPatas en tus contactos y tu correo nunca mandará a spam una alerta de AlertaPatas. Si el botón no te funciona (por ejemplo, si miras el correo en el ordenador), añade a mano alertas@alertapatas.es a los contactos de tu correo. Y si alguna vez encuentras un email nuestro en spam, márcalo como «No es spam».": "Save AlertaPatas to your contacts and your email will never send an AlertaPatas alert to spam. If the button doesn't work for you (for example, if you read your email on a computer), add alertas@alertapatas.es to your email contacts by hand. And if you ever find one of our emails in spam, mark it as “Not spam”.",
    "Guardar AlertaPatas en mis contactos": "Save AlertaPatas to my contacts",
    "Te hemos enviado un email: pulsa «Activar mi cuenta» y listo. Si no lo ves en unos minutos, mira en spam o en «Promociones».": "We've sent you an email: tap “Activar mi cuenta” (Activate my account) and you're done. If you can't see it in a few minutes, check your spam or “Promotions” folder.",
    "Si lo encuentras en spam, márcalo como «No es spam» y añade alertas@alertapatas.es a tus contactos. Así las alertas de AlertaPatas te llegarán siempre a la bandeja de entrada.": "If you find it in spam, mark it as “Not spam” and add alertas@alertapatas.es to your contacts. That way AlertaPatas alerts will always reach your inbox.",
    "¿Ya tenías cuenta con este email? Entonces no te llegará nada: entra o recupera tu contraseña.": "Already had an account with this email? Then nothing will arrive: log in or reset your password.",
    "¡Casi está! Te hemos enviado un email: pulsa «Activar mi cuenta» y listo. Si no lo ves, mira en spam.": "Almost there! We've sent you an email: tap “Activar mi cuenta” (Activate my account) and you're done. If you can't see it, check your spam folder.",
    "No me ha llegado el email de activación": "I didn't get the activation email",
    "Activa tu cuenta": "Activate your account",
    "Escribe el email con el que creaste la cuenta y te enviaremos otro botón para activarla. Si no lo ves en unos minutos, mira en spam o en «Promociones».": "Type the email you signed up with and we'll send you a new button to activate your account. If you can't see it in a few minutes, check your spam or Promotions folder.",
    "Enviarme otro email": "Send me another email",
    "El enlace ha caducado. Vuelve a pedir uno desde «He olvidado mi contraseña».": "The link has expired. Ask for a new one from “I've forgotten my password”.",
    "Hecho. Si ese email tiene una cuenta sin activar, te llegará otro email en unos minutos.": "Done. If that email has an account that isn't active yet, you'll get another email in a few minutes.",
    "Ese botón del email ya no funciona: caduca al cabo de 1 hora y solo se puede usar una vez. Si ya activaste tu cuenta, entra sin más. Si no, pide otro email aquí abajo («No me ha llegado el email de activación» o «He olvidado mi contraseña»).": "That email button no longer works: it expires after 1 hour and can only be used once. If you already activated your account, just log in. If not, ask for another email below (“I didn't get the activation email” or “I've forgotten my password”).",
    "¡Tu cuenta está activada! Empieza añadiendo a tu mascota.": "Your account is active! Start by adding your pet.",

    // Errores
    "El email y la contraseña no coinciden. Revísalos y vuelve a probar.": "The email and password don't match. Check them and try again.",
    "Aún no has activado tu cuenta. Busca el email de AlertaPatas (mira también en spam) o pide otro abajo.": "Your account isn't active yet. Look for the AlertaPatas email (check spam too) or ask for another one below.",
    "Ya existe una cuenta con ese email. Prueba a entrar.": "There is already an account with that email. Try logging in.",
    "La contraseña debe tener al menos 8 caracteres.": "The password must have at least 8 characters.",
    "Has hecho varios intentos seguidos. Espera unos minutos y vuelve a probar.": "You've made several attempts in a row. Wait a few minutes and try again.",
    "Esta invitación no existe o ya se ha usado.": "This invitation does not exist or has already been used.",
    "No puedes aceptar tu propia invitación. Mándasela a la otra persona.": "You can't accept your own invitation. Send it to the other person.",
    "Ya eres contacto de confianza de quien te ha invitado.": "You are already a trusted contact for whoever invited you.",
    "Ya se han enviado muchas alertas en la última hora. Si es urgente, llama al 112.": "Many alerts have been sent in the last hour. If it is urgent, call 112.",
    "Este código no existe o ya no está activo.": "This code does not exist or is no longer active.",
    "No hay conexión. Revisa tu internet y vuelve a probar.": "No connection. Check your internet and try again.",
    "Tu sesión se ha cerrado. Vuelve a entrar y prueba otra vez (lo que ya tenías guardado sigue ahí).": "Your session has ended. Please sign in again and retry (everything you had saved is still there).",
    "Tu sesión se ha cerrado por seguridad. Te llevamos a entrar de nuevo…": "Your session has ended for security. Taking you to sign in again…",

    // Mi cuenta
    "Cerrar sesión": "Log out",
    "Hola,": "Hi,",
    "Tus mascotas": "Your pets",
    // Barra de apartados de abajo
    "Mascotas": "Pets",
    "Alertas": "Alerts",
    "Contactos": "Contacts",
    "Comunidad": "Community",
    "Ver ›": "View ›",
    "Tienes 1 alerta nueva": "You have 1 new alert",
    "No tienes alertas. Cuando alguien encuentre o escanee la placa de tu mascota, te lo contaremos aquí": "You have no alerts. When someone finds or scans your pet's tag, we'll tell you here",
    "+ Añadir mascota": "+ Add pet",
    "Todavía no has añadido ninguna mascota. ¡Empieza por la primera!": "You haven't added any pets yet. Start with the first one!",
    "Editar": "Edit",
    "Placa": "Tag",
    "Compartir": "Share",
    "Cartel": "Poster",
    "Activar modo búsqueda": "Turn on search mode",
    "Modo búsqueda activado": "Search mode is on",
    "Ya está en casa": "Back home safe",
    "¿Ha vuelto a casa?": "Is your pet back home?",
    "Nos ayuda a saber cuántas mascotas vuelven gracias a AlertaPatas. Solo guardamos el número, nunca de quién es.":
      "It helps us know how many pets get home thanks to AlertaPatas. We only keep the number, never whose pet it was.",
    "¡Sí, ya está en casa!": "Yes, back home!",
    "Quitar el modo búsqueda por otro motivo": "Turn off search mode for another reason",
    "Descargar un cartel de búsqueda para imprimir y repartir (PDF)": "Download a search poster to print and hand out (PDF)",
    "Modo búsqueda": "Search mode",
    "En búsqueda: ayuda a encontrar a": "Search in progress: help find",
    "En casa": "At home",
    "Pulsa para activar el modo búsqueda": "Tap to turn on search mode",
    "Pulsa cuando vuelva a casa": "Tap when they are back home",
    "¡Ya está en casa!": "Back home safe!",
    "Se ha perdido": "Missing",
    "Placa para puerta (PDF)": "Door plaque (PDF)",
    "Tu tarjeta y llavero (PDF)": "Your card and keyring (PDF)",
    "Nuevo avistamiento": "New sighting",
    "Activa el modo búsqueda: avisamos a quien escanee su placa, a tus contactos de confianza y a la comunidad": "Turns on search mode: we alert anyone who scans their tag, your trusted contacts and the community",
    "Comparte su página en WhatsApp o redes para que más gente ayude a buscar": "Share their page on WhatsApp or social media so more people look for them",
    "Descargar el diseño de su placa con QR (PDF)": "Download the design of their QR tag (PDF)",
    "Las placas de cada mascota están en su tarjeta, en el botón \"Placa\".": "Each pet's tags are on its card, under the \"Tag\" button.",
    "Alertas": "Alerts",
    "¿Te avisamos con una notificación, aunque AlertaPatas esté cerrada?": "Shall we send you a notification, even when AlertaPatas is closed?",
    "¿Quieres las alertas como notificación en este iPhone?": "Want alerts as notifications on this iPhone?",
    "Ahora no": "Not now",
    "Notificaciones": "Notifications",
    "Recibir notificaciones en este dispositivo": "Get notifications on this device",
    "Te avisamos aunque AlertaPatas esté cerrada: alertas de tus mascotas, de las que te confían y de la Comunidad (si lo eliges allí). Se activan en cada móvil u ordenador por separado.":
      "We alert you even when AlertaPatas is closed: alerts about your pets, the pets entrusted to you and the Community (if you choose it there). They're turned on separately on each phone or computer.",
    "Listo: ya no te enviaremos notificaciones a este dispositivo. Las alertas te siguen llegando por email.":
      "Done: we won't send notifications to this device any more. Alerts still reach you by email.",
    "No se han podido quitar las notificaciones. Inténtalo otra vez.": "Notifications couldn't be turned off. Please try again.",
    "Activar notificaciones": "Turn on notifications",
    "Borrar todas": "Delete all",
    "Para imprimir": "To print",
    "Salir por patas · placa para puerta (PDF)": "Paws to Safety · door plaque (PDF)",
    "Patas en buenas manos · tarjeta de emergencia (PDF)": "In Good Paws · emergency card (PDF)",
    "Tus datos": "Your details",
    "Nombre": "Name",
    "Teléfono": "Phone",
    "Guardar mis datos": "Save my details",
    "Guardando…": "Saving…",
    "Tus datos se han guardado": "Your details have been saved",
    "Lleva AlertaPatas en tu móvil": "Take AlertaPatas on your phone",
    "Instálala como una app: tendrás el icono en tu pantalla de inicio y, muy pronto, te avisaremos al momento si alguien encuentra a tu mascota.": "Install it like an app: you'll have the icon on your home screen and, very soon, we'll alert you straight away if someone finds your pet.",
    "Instalar la app": "Install the app",
    "En iPhone: abre esta página en": "On iPhone: open this page in",
    "Safari": "Safari",
    ", pulsa el botón": ", tap the button",
    "(el cuadrado con la flecha hacia arriba) y elige": "(the square with the arrow pointing up) and choose",
    "\"Añadir a pantalla de inicio\"": "\"Add to Home Screen\"",
    "Abre el menú de tu navegador (⋮) y elige": "Open your browser menu (⋮) and choose",
    "\"Instalar aplicación\"": "\"Install app\"",
    "¡Listo! Ya tienes AlertaPatas en tu pantalla de inicio": "Done! AlertaPatas is now on your home screen",
    "Borrar mi cuenta": "Delete my account",
    "Se borrarán tu cuenta, tus datos y las fichas de todas tus mascotas. No se puede deshacer.": "Your account, your details and all your pets' profiles will be deleted. This cannot be undone.",
    "Quiero borrar mi cuenta": "I want to delete my account",
    "Tu cuenta se ha borrado. ¡Gracias por haber usado AlertaPatas!": "Your account has been deleted. Thank you for using AlertaPatas!",
    "Esto borra tu cuenta, todas tus mascotas y sus fotos para siempre. Escribe BORRAR para confirmar:": "This deletes your account, all your pets and their photos forever.\nType BORRAR to confirm:",

    // Ficha de mascota
    "Nueva mascota": "New pet",
    "Especie": "Species",
    "Raza o variedad": "Breed or variety",
    "Raza": "Breed",
    "Sexo": "Sex",
    "Macho": "Male",
    "Hembra": "Female",
    "No lo sé": "I don't know",
    "No se sabe": "Unknown",
    "Sin indicar": "Not specified",
    "Fecha de nacimiento (aproximada)": "Date of birth (approximate)",
    "Fecha de nacimiento": "Date of birth",
    "Color y señas para reconocer a tu mascota": "Colour and markings to recognise your pet",
    "Color y señas": "Colour and markings",
    "Alergias": "Allergies",
    "Alergias": "Allergies",
    "Medicación": "Medication",
    "Dieta": "Diet",
    "Cuidados": "Care",
    "Veterinario": "Vet",
    "Mi veterinario": "My vet",
    "Veterinario (nombre o clínica)": "Vet (name or clinic)",
    "Teléfono del veterinario": "Vet's phone",
    "Todo es opcional. Cuanta más información, antes se reencontrarán.": "Everything is optional. The more information, the sooner you'll be reunited.",
    "para elegir quién puede ver cada dato. No pongas nunca tu dirección en un dato visible para cualquiera.": "to choose who can see each detail. Never put your address in a detail that everyone can see.",
    "Público": "Public",
    "Confianza": "Trusted",
    "Lo verá cualquiera que escanee la placa. Pulsa para que solo lo vean tus contactos de confianza.": "Anyone who scans the tag will see it. Tap so that only your trusted contacts can see it.",
    "Solo lo verán tus contactos de confianza. Pulsa para que lo vea cualquiera.": "Only your trusted contacts will see it. Tap so that anyone can see it.",
    "Otros datos": "Other details",
    "Añade lo que quieras: nº de chip, seguro, comportamiento con otros animales…": "Add anything you like: microchip number, insurance, behaviour with other animals…",
    "+ Añadir otro dato": "+ Add another detail",
    "Nombre del dato (ej.: Nº de chip)": "Detail name (e.g. Microchip no.)",
    "Escribe aquí la información": "Write the information here",
    "Quitar este dato": "Remove this detail",
    "Fotos": "Photos",
    "+ Añadir foto": "+ Add photo",
    "Foto principal": "Main photo",
    "Foto de perfil": "Profile photo",
    "Imágenes adicionales": "Additional images",
    "Foto de perfil": "Profile photo",
    "+ Añadir foto de perfil": "+ Add profile photo",
    "+ Añadir imagen adicional": "+ Add additional image",
    "Hacer foto de perfil": "Make profile photo",
    "Cambiar foto": "Change photo",
    "Toca para cambiar esta foto por otra": "Tap to replace this photo with another",
    "Cambiar esta foto por otra": "Replace this photo with another",
    "Foto cambiada. Pulsa «Guardar ficha» para guardarla.": "Photo changed. Press “Save profile” to keep it.",
    "La foto de perfil la ve todo el mundo: sirve para reconocer a tu mascota.": "Everyone can see the profile photo: it helps people recognise your pet.",
    "Se borrará del todo cuando pulses «Guardar ficha». Tu mascota se quedará sin foto de perfil.": "It will be deleted for good when you press “Save profile”. Your pet will have no profile photo.",
    "La foto de perfil sale en su ficha, en el cartel de búsqueda y en las alertas. En las imágenes adicionales puedes enseñar cosas útiles (sus medicinas, su pienso, su arnés…) y decir qué son. Toca cualquier foto para cambiarla por otra.": "The profile photo appears on their profile, the search poster and the alerts. In the additional images you can show useful things (their medicines, food, harness…) and say what they are. Tap any photo to replace it.",
    "Foto principal": "Main photo",
    "Sale en la placa, el cartel de búsqueda y las alertas. La ve todo el mundo.": "Appears on the tag, the missing poster and the alerts. Everyone can see it.",
    "La foto principal la ve todo el mundo: sirve para reconocer a tu mascota.": "Everyone can see the main photo: it helps people recognise your pet.",
    "¿Qué muestra?": "What does it show?",
    "Nombre o detalle": "Name or detail",
    "🐾 La mascota": "🐾 The pet",
    "💊 Medicina": "💊 Medicine",
    "🍖 Comida": "🍖 Food",
    "🦮 Accesorio": "🦮 Accessory",
    "📎 Otra cosa": "📎 Something else",
    "Ej.: de perfil, su mancha en la pata…": "E.g. side view, the spot on their paw…",
    "Ej.: Apoquel 16 mg, 1 al día con comida": "E.g. Apoquel 16 mg, once a day with food",
    "Ej.: pienso Royal Canin Mini Adult": "E.g. Royal Canin Mini Adult dry food",
    "Ej.: su arnés rojo, su juguete favorito": "E.g. their red harness, their favourite toy",
    "Ej.: su cartilla, su transportín": "E.g. their health booklet, their carrier",
    "Ya tiene el máximo de fotos. Quita alguna para añadir otra.": "This pet already has the maximum number of photos. Remove one to add another.",
    "¿Qué es? (ej.: su pienso)": "What is it? (e.g. their food)",
    "Borrar foto": "Delete photo",
    "¿Borrar esta foto?": "Delete this photo?",
    "Sí, borrar foto": "Yes, delete photo",
    "Se borrará del todo cuando pulses «Guardar ficha».": "It will be deleted for good when you press “Save profile”.",
    "No quiero añadir foto aún": "I don't want to add a photo yet",
    "No hemos podido leer esa foto. Prueba con otra (JPG o PNG).": "We couldn't read that photo. Try another one (JPG or PNG).",
    "Modo búsqueda": "Search mode",
    ": actívalo si no encuentras a tu mascota.": ": turn it on if you can't find your pet.",
    "Mensaje para quien encuentre a tu mascota": "Message for whoever finds your pet",
    "(solo se ve en modo búsqueda)": "(only shown in search mode)",
    "¿Cuándo enseña la placa tu teléfono?": "When does the tag show your phone number?",
    "Solo en modo búsqueda": "Only in search mode",
    "Siempre": "Always",
    "Nunca (solo el botón de aviso)": "Never (only the alert button)",
    "Es el teléfono de \"Tus datos\". Si no hay ninguno, solo saldrá el botón de aviso.": "It's the phone number in \"Your details\". If there isn't one, only the alert button will show.",
    "Su placa con QR": "Their QR tag",
    "Lo que se ve al escanear su placa": "What people see when they scan their tag",
    "Es lo que verá quien escanee su placa: la foto de perfil, su nombre y los datos e imágenes marcados": "This is what anyone who scans their tag will see: the profile photo, their name and the details and images marked",
    "Cambia en cuanto tocas algo de la ficha. En modo búsqueda se añaden el aviso, tu mensaje y la zona aproximada.": "It updates as soon as you change something in the profile. In search mode, the notice, your message and the approximate area are added.",
    "¿Cuándo se ve tu teléfono?": "When is your phone number shown?",
    "Por defecto": "Default",
    "Modo búsqueda": "Search mode",
    "¡Ayúdame a volver a casa!": "Help me get back home!",
    "Mi familia me está buscando.": "My family is looking for me.",
    "(Aquí saldrá el mensaje que escribas al pulsar «Se ha perdido»)": "(The message you write when you press “Lost” will appear here)",
    "Se perdió por esta zona (mapa con la zona aproximada)": "Got lost around this area (map with the approximate area)",
    "Llamar a mi familia": "Call my family",
    "Lo que debes saber de mí": "What you should know about me",
    "No hay datos ni imágenes marcados Público: solo se verán su nombre y el botón de aviso.": "No details or images are marked Public: only their name and the alert button will be shown.",
    "Cambiar mensaje": "Change message",
    "Todavía no has escrito ningún mensaje": "You haven't written a message yet",
    "Sale en su ficha al escanear la placa y en el cartel de búsqueda.": "It appears on their profile when the tag is scanned and on the search poster.",
    "Guardar mensaje": "Save message",
    "Mensaje guardado": "Message saved",
    "Mensaje para quien encuentre a": "Message for whoever finds",
    "(opcional)": "(optional)",
    "Activaremos la búsqueda sin zona, así que la Comunidad no recibirá aviso. Si puedes, marca aunque sea un sitio aproximado: es lo que más ayuda a encontrar a": "We'll turn on search without an area, so the Community won't be alerted. If you can, mark at least an approximate spot: it's what helps most to find",
    "Alertas de esta mascota": "Alerts for this pet",
    "Guardar ficha": "Save profile",
    "Cancelar": "Cancel",
    // Aviso de cambios sin guardar (js/app.js)
    "Tienes cambios sin guardar": "You have unsaved changes",
    "Si sales sin guardar, se perderán.": "If you leave without saving, they'll be lost.",
    "Seguir editando": "Keep editing",
    "Guardar y continuar": "Save and continue",
    "Salir sin guardar": "Leave without saving",
    "Tienes cambios sin guardar. Si sales ahora, se perderán. ¿Salir sin guardar?": "You have unsaved changes. If you leave now, they'll be lost.\n\nLeave without saving?",
    "Borrar esta mascota": "Delete this pet",
    "Ficha borrada.": "Profile deleted.",

    // Contactos de confianza
    "Tus contactos de confianza": "Your trusted contacts",
    "Para cada contacto eliges qué mascotas cuida. Verá su ficha completa (también lo marcado como Confianza) y será a quien avisemos si te pasa algo.": "For each contact you choose which pets they look after. They will see those pets' full profiles (including what is marked Trusted) and they are who we will alert if something happens to you.",
    "Cuida de:": "Looks after:",
    "Guardar": "Save",
    "Todavía no has añadido a nadie.": "You haven't added anyone yet.",
    "+ Añadir contacto": "+ Add contact",
    "Nuevo contacto de confianza": "New trusted contact",
    "Relación": "Relationship",
    "(para mandarle la invitación por WhatsApp)": "(to send them the invitation by WhatsApp)",
    "Le crearemos un enlace de invitación para que se lo mandes. Hasta que no lo acepte, no verá nada. Asegúrate de que está de acuerdo en que guardes sus datos.": "We will create an invitation link for you to send them. Until they accept it, they won't see anything. Make sure they agree to you saving their details.",
    "Guardar y crear invitación": "Save and create invitation",
    "Aceptada": "Accepted",
    "⏳ Pendiente": "⏳ Pending",
    "Quitar": "Remove",
    "Enviar por WhatsApp": "Send by WhatsApp",
    "Enviar por email": "Send by email",
    "Copiar enlace": "Copy link",
    "¡Copiado!": "Copied!",
    "Copia este enlace:": "Copy this link:",
    "Mascotas que te confían": "Pets entrusted to you",
    "Te han elegido como contacto de confianza. Puedes ver toda su información.": "You've been chosen as a trusted contact. You can see all their information.",
    "Ver ficha": "View profile",
    "Compartir": "Share",
    "Compartir para ayudar en la búsqueda": "Share to help with the search",
    "WhatsApp": "WhatsApp",

    // Avisos
    "NUEVO": "NEW",
    "Marcar como leído": "Mark as read",
    "Borrar esta alerta": "Delete this alert",
    "Quitar de mi lista": "Remove from my list",
    "Ver en el mapa": "See on the map",
    "Ocultar el mapa": "Hide the map",
    "Cómo llegar ↗": "Directions ↗",
    "o con Google Maps": "or with Google Maps",
    "o con Mapas de Apple": "or with Apple Maps",
    "Aquí": "Here",
    "No se ha podido cargar el mapa.": "The map couldn't be loaded.",
    "Entra para ver los detalles": "Log in to see the details",
    "Tienes una alerta nueva": "You have a new alert",
    "¡Hecho! Te llegarán las alertas a este dispositivo, aunque AlertaPatas esté cerrada.": "Done! Alerts will reach this device, even when AlertaPatas is closed.",
    "Alertas borradas.": "Alerts deleted.",
    "Alguien ha usado tu tarjeta: tus contactos de confianza ya han recibido la alerta": "Someone has used your card: your trusted contacts have been alerted",
    "desde hace un momento": "since a moment ago",

    // Invitación
    "Cargando invitación…": "Loading invitation…",
    "Aceptar invitación": "Accept invitation",
    "Crear mi cuenta y aceptar": "Create my account and accept",

    // Placa y tarjeta (lo que ve quien escanea)
    "Cargando…": "Loading…",
    "¡Ayúdame a volver a casa!": "Help me get back home!",
    "Mi familia me está buscando": "My family is looking for me",
    "Hola, soy": "Hi, I'm",
    "Cómo reconocerme": "How to recognise me",
    "Lo que debes saber de mí": "What you should know about me",
    "Llamar a mi familia": "Call my family",
    "He encontrado a": "I've found",
    "Gracias por ayudar": "Thank you for helping",
    "Mensaje": "Message",
    "Ej.: Está conmigo en la puerta del supermercado, está bien.": "E.g. They're with me outside the supermarket, they're fine.",
    "Tu teléfono, para que te puedan llamar": "Your phone number, so they can call you",
    "Tu teléfono, para que te puedan llamar (opcional)": "Your phone number, so they can call you (optional)",
    "Compartir mi ubicación": "Share my location",
    "para que sepan dónde está. Tu móvil te pedirá permiso.": "so they know where they are. Your phone will ask for permission.",
    ". Tu móvil te pedirá permiso.": ". Your phone will ask for permission.",
    "Buscando tu ubicación…": "Finding your location…",
    "Enviar alerta": "Send alert",
    "Avisar a su familia": "Let their family know",
    "Alerta enviada. ¡Gracias por ayudar! Sus contactos de confianza se ocuparán de sus mascotas.": "Alert sent. Thank you for helping! Their trusted contacts will look after their pets.",
    "Enviando…": "Sending…",
    "Usaremos estos datos solo para pasárselos a su familia.": "We'll only use these details to pass them on to their family.",
    "Usaremos estos datos solo para pasárselos a sus contactos de confianza.": "We'll only use these details to pass them on to their trusted contacts.",
    "Esta placa no está activa": "This tag is not active",
    "Puede que el código esté mal o que la placa se haya cambiado por otra.": "The code may be wrong, or the tag may have been replaced with another one.",
    "Esta tarjeta no está activa": "This card is not active",
    "Puede que el código esté mal o que la tarjeta se haya cambiado por otra.": "The code may be wrong, or the card may have been replaced with another one.",
    "Si es una emergencia, llama al 112.": "If it's an emergency, call 112.",
    "Avisa a su familia": "Alert their family",
    "La persona que lleva esta tarjeta tiene mascotas en casa que dependen de ella. Si le ha pasado algo, puedes avisar a las personas que ha elegido para cuidarlas.": "The person carrying this card has pets at home that depend on them. If something has happened to them, you can alert the people they have chosen to look after their pets.",
    "1. ¿Es una emergencia médica? Primero llama al 112.": "1. Is it a medical emergency? Call 112 first.",
    "Llamar al 112": "Call 112",
    "2. Avisa a sus contactos de confianza": "2. Alert their trusted contacts",
    "Esta persona aún no ha elegido contactos de confianza: la alerta le llegará a ella.": "This person hasn't chosen any trusted contacts yet: the alert will go to them.",
    "¿Qué ha pasado?": "What has happened?",
    "Ha tenido un accidente": "They've had an accident",
    "Se ha encontrado mal o ha perdido el conocimiento": "They've felt unwell or lost consciousness",
    "Ha ingresado en un hospital": "They've been admitted to hospital",
    "📎 Otra cosa": "📎 Something else",
    "¿Dónde está ahora? (opcional)": "Where are they now? (optional)",
    "Más detalles (opcional)": "More details (optional)",
    "Ej.: Hospital La Paz, urgencias": "E.g. La Paz Hospital, A&E",
    "Ej.: Ha salido en ambulancia hace 10 minutos.": "E.g. They left in an ambulance 10 minutes ago.",

    // Ejemplos dentro de las casillas
    "Ej.: Se perdió en el parque del Retiro. Se asusta con facilidad: por favor, no corras detrás. ¡Gracias!": "E.g. Got lost in Retiro Park. Easily scared: please don't chase. Thank you!",
    "Ej.: alergia al pollo": "E.g. chicken allergy",
    "Ej.: familia, vecindario, amistad": "E.g. family, neighbour, friend",
    "Ej.: marrón con una mancha blanca en el pecho": "E.g. brown with a white patch on the chest",
    "Nombre, dosis y horario": "Name, dose and schedule",
    "Paseos, manías, miedos…": "Walks, quirks, fears…",
    "Qué come, cuánto y cuándo": "What they eat, how much and when",
    "Placa QR · Cartel · Tarjeta": "QR tag · Sign · Card",

    // Especies
    "Perros y gatos": "Dogs and cats",
    "Pequeños mamíferos": "Small mammals",
    "Conejo": "Rabbit", "Hurón": "Ferret", "Cobaya": "Guinea pig", "Hámster": "Hamster",
    "Chinchilla": "Chinchilla", "Degú": "Degu", "Jerbo": "Gerbil", "Rata": "Rat", "Ratón": "Mouse",
    "Erizo": "Hedgehog", "Petauro del azúcar": "Sugar glider",
    "Aves": "Birds",
    "Periquito": "Budgie", "Agapornis": "Lovebird", "Ninfa / carolina": "Cockatiel", "Loro": "Parrot",
    "Cacatúa": "Cockatoo", "Canario": "Canary", "Diamante mandarín": "Zebra finch", "Paloma": "Pigeon",
    "Gallina": "Hen", "Pato": "Duck", "Otra ave": "Other bird",
    "Reptiles y anfibios": "Reptiles and amphibians",
    "Tortuga de tierra": "Tortoise", "Tortuga de agua": "Turtle", "Gecko": "Gecko",
    "Dragón barbudo": "Bearded dragon", "Iguana": "Iguana", "Camaleón": "Chameleon",
    "Serpiente": "Snake", "Ajolote": "Axolotl", "Rana": "Frog", "Otro reptil o anfibio": "Other reptile or amphibian",
    "Peces y otros acuáticos": "Fish and other aquatic pets",
    "Pez": "Fish", "Gamba o cangrejo": "Shrimp or crab",
    "Animales de granja y caballos": "Farm animals and horses",
    "Caballo": "Horse", "Poni": "Pony", "Burro": "Donkey", "Cabra": "Goat", "Oveja": "Sheep",
    "Cerdo / minipig": "Pig / mini pig", "Vaca": "Cow",
    "Otros": "Others",
    "Araña o insecto": "Spider or insect",

    // Comunidad AlertaPatas (js/comunidad.js)
    "Comunidad AlertaPatas": "AlertaPatas Community",
    "Comunidad AlertaPatas": "AlertaPatas Community",
    "Hoy por ti, mañana por mí": "Today for you, tomorrow for me",
    "Si se pierde una mascota cerca de tus zonas, te avisamos para que puedas echar un ojo. No hace falta tener mascota para ser miembro. Nunca enseñamos la dirección exacta de nadie: solo una zona aproximada.":
      "If a pet goes missing near your areas, we'll let you know so you can keep an eye out. You don't need a pet to be a member. We never show anyone's exact address: only an approximate area.",
    "Quiero ser miembro y ayudar a encontrar mascotas perdidas": "I want to be a member and help find lost pets",
    "Eres miembro de la Comunidad AlertaPatas. ¡Gracias por echar una pata!": "You're a member of the AlertaPatas Community. Thanks for lending a paw!",
    "Tus zonas": "Your areas",
    "Por ejemplo: casa, el parque donde paseas o el monte del finde (hasta 5). Toca una zona de la lista y después toca el mapa o arrastra su punto. Con el barrio basta, no hace falta tu portal.":
      "For example: home, the park where you walk or the hills at the weekend (up to 5). Tap an area in the list, then tap the map or drag its pin. Your neighbourhood is enough, no need for your front door.",
    "+ Añadir zona": "+ Add area",
    "Poner la zona elegida donde estoy": "Put the selected area where I am",
    "Nombre (ej.: Casa, Parque)": "Name (e.g. Home, Park)",
    "Quitar esta zona": "Remove this area",
    "Casa": "Home", "Parque": "Park", "Trabajo": "Work", "Monte": "Hills", "Otra zona": "Other area", "Mi zona": "My area",
    "¿Cómo quieres enterarte?": "How would you like to hear about it?",
    "Por email": "By email",
    "Con una notificación en este móvil": "With a notification on this phone",
    "¿Quieres las alertas también en este iPhone?": "Want alerts on this iPhone too?",
    "En Safari, pulsa Compartir": "In Safari, tap Share",
    "Elige «Añadir a pantalla de inicio»": "Choose “Add to Home Screen”",
    "Abre AlertaPatas desde su icono y activa aquí las notificaciones": "Open AlertaPatas from its icon and turn on notifications here",
    "Instalar AlertaPatas": "Install AlertaPatas",
    "Como mucho, ¿cuántas alertas al día?": "At most, how many alerts a day?",
    "Puedes darte de baja cuando quieras.": "You can leave whenever you like.",
    "Activar modo búsqueda de": "Turn on search mode for",
    "Nuevo avistamiento de": "New sighting of",
    "Quien escanee su placa verá que está en búsqueda, y tus contactos de confianza también.":
      "Anyone who scans their tag will see you're looking for them, and so will your trusted contacts.",
    "¿Dónde viste a": "Where did you see",
    "por última vez?": "for the last time?",
    "Toca el mapa o arrastra el punto hasta ese sitio.": "Tap the map or drag the pin to that spot.",
    "Estoy ahí ahora": "I'm there now",
    "Avisar a la Comunidad AlertaPatas de la zona": "Alert the AlertaPatas Community in the area",
    "Los miembros solo verán una zona aproximada, nunca el sitio exacto.": "Members will only see an approximate area, never the exact spot.",
    "No sé por dónde se ha perdido": "I don't know where they got lost",
    "Unirme también a la Comunidad AlertaPatas": "Also join the AlertaPatas Community",
    "Hoy por ti, mañana por mí: te avisaremos si se pierde una mascota cerca de esta zona.":
      "Today for you, tomorrow for me: we'll let you know if a pet goes missing near this area.",
    "Guardar el nuevo sitio": "Save the new spot",
    "Cambiar dónde se vio": "Change where they were seen",
    "Buscar por aquí": "Search around here",
    "Se perdió por esta zona": "Went missing around here",
    "(aproximada)": "(approximate)",
    "Añade al menos una zona.": "Add at least one area.",
    "(opcional)": "(optional)",
    "Mañanas": "Mornings", "Tardes": "Afternoons", "Noches": "Evenings", "Fines de semana": "Weekends",
    "No se ha podido leer esa foto. Prueba con otra.": "That photo couldn't be read. Try another one.",
    "¿No tienes mascota? También puedes ayudar": "Don't have a pet? You can still help",
    "Entre todos, vuelven antes a casa": "Together, they get home sooner",
    "Si se pierde una mascota, avisamos a los miembros que están cerca para que echen un ojo.": "If a pet goes missing, we alert nearby members so they can keep an eye out.",
    "Con o sin mascota, únete gratis": "With or without a pet, join for free",
    "Tú eliges tus zonas (casa, parque, trabajo…) y si te avisamos por email o en el móvil. Y si un día buscas a la tuya, la Comunidad te ayuda. Nunca verás la dirección de nadie, solo una zona aproximada.": "You choose your areas (home, park, work…) and whether we alert you by email or on your phone. And if one day you're looking for yours, the Community helps you. You'll never see anyone's address, only an approximate area.",
    "Unirme a la Comunidad": "Join the Community",
    "Únete a la Comunidad AlertaPatas": "Join the AlertaPatas Community",
    "Hoy por ti, mañana por mí: si se pierde una mascota cerca de ti, te avisamos para que eches un ojo. Es gratis.":
      "Today for you, tomorrow for me: if a pet goes missing near you, we'll let you know so you can keep an eye out. It's free.",
    "No deseo unirme aún": "I don't want to join yet",
    "¿Dejar la Comunidad AlertaPatas?": "Leave the AlertaPatas Community?",
    "Si lo dejas:": "If you leave:",
    "Ya no te avisaremos cuando se pierda una mascota cerca de tus zonas.": "We'll no longer alert you when a pet goes missing near your areas.",
    "Tus zonas se quedan guardadas por si vuelves, salvo que marques la casilla de abajo.": "Your areas stay saved in case you come back, unless you tick the box below.",
    "Borrar también mis zonas": "Also delete my areas",
    "Has dejado la Comunidad AlertaPatas y hemos borrado tus zonas. ¡Gracias por tu ayuda! Puedes volver cuando quieras.": "You've left the AlertaPatas Community and we've deleted your areas. Thanks for your help! You can come back whenever you like.",
    "Seguirás pudiendo pedir ayuda a la Comunidad si se pierde la tuya.": "You can still ask the Community for help if yours goes missing.",
    "Cuantos más miembros hay cerca, antes vuelven a casa. Puedes volver cuando quieras.": "The more members nearby, the sooner they get home. You can come back whenever you like.",
    "Seguir en la Comunidad": "Stay in the Community",
    "Sí, dejar la Comunidad": "Yes, leave the Community",
    "De acuerdo. Si un día quieres unirte, ve al apartado Comunidad de la barra de abajo y enciende «Quiero ser miembro».":
      "OK. If you ever want to join, go to the Community tab in the bottom bar and turn on “I want to be a member”.",
    "Si te encantan los animales y sueles pasear por el parque, la playa o el monte, únete gratis a la Comunidad AlertaPatas. Si se pierde una mascota cerca de tus zonas, te avisamos para que puedas echar un ojo. Nunca verás la dirección de nadie, solo una zona aproximada.":
      "If you love animals and often walk in the park, on the beach or in the hills, join the AlertaPatas Community for free. If a pet goes missing near your areas, we'll let you know so you can keep an eye out. You'll never see anyone's address, only an approximate area.",
    "Quiero ayudar": "I want to help",
    "Puedes tener como mucho 5 zonas.": "You can have up to 5 areas.",
    "No hemos podido saber dónde estás. Mueve el punto en el mapa hasta tu barrio.": "We couldn't find your location. Move the pin on the map to your neighbourhood.",
    "No hemos podido saber dónde estás. Mueve el punto en el mapa.": "We couldn't find your location. Move the pin on the map.",
    "Cambios guardados": "Changes saved",
    "Elige al menos una forma de recibir las alertas: email o móvil.": "Choose at least one way to get alerts: email or phone.",
    "¡Gracias! Ya eres miembro de la Comunidad AlertaPatas. Te avisaremos si se pierde una mascota cerca de tus zonas.":
      "Thank you! You're now a member of the AlertaPatas Community. We'll let you know if a pet goes missing near your areas.",
    "Has dejado la Comunidad AlertaPatas. ¡Gracias por tu ayuda! Puedes volver cuando quieras.":
      "You've left the AlertaPatas Community. Thanks for your help! You can come back whenever you like.",
    "En iPhone, primero instala AlertaPatas en tu pantalla de inicio y ábrela desde ahí. Mientras, te avisamos por email.":
      "On iPhone, first add AlertaPatas to your home screen and open it from there. Meanwhile, we'll alert you by email.",
    "Este navegador no permite notificaciones. Te avisaremos por email.": "This browser doesn't support notifications. We'll alert you by email.",
    "Sin permiso para notificaciones no podemos avisarte en el móvil. Puedes activarlo en los ajustes del navegador.":
      "Without notification permission we can't alert you on your phone. You can turn it on in your browser settings.",
    "No se han podido activar las notificaciones en este móvil. Te avisaremos por email.":
      "Notifications couldn't be turned on for this phone. We'll alert you by email.",
  };

  // ---------- 3. Frases con un nombre o un número dentro ----------
  const MESES = { enero: "January", febrero: "February", marzo: "March", abril: "April", mayo: "May", junio: "June",
    julio: "July", agosto: "August", septiembre: "September", octubre: "October", noviembre: "November", diciembre: "December" };
  const DIAS = { lunes: "Monday", martes: "Tuesday", "miércoles": "Wednesday", jueves: "Thursday", viernes: "Friday", "sábado": "Saturday", domingo: "Sunday" };
  const quien = (x) => ({ "tu mascota": "your pet", "su familia": "their family", "alguien": "someone", "Alguien": "Someone" }[x] || x);

  const FRASES = [
    // Invitar a alguien (js/invitar.js)
    [/^Cuando la persona que invites tenga su plan listo, las dos ganáis (\d+) mes(es)? gratis de suscripción\.$/, (m, n) => "When the person you invite has their plan ready, you both get " + n + (n === "1" ? " month" : " months") + " of free subscription."],
    [/^(\d+) personas? ha(n)? llegado con tu enlace(?:\. Llevas (\d+) mes(?:es)? ganados?)?\.$/, (m, n, x, y, g) => n + (n === "1" ? " person has" : " people have") + " joined with your link" + (g ? ". You have earned " + g + (g === "1" ? " month" : " months") : "") + "."],
    [/^¡Tu plan está listo! Por venir con una invitación, ganáis (\d+) mes(es)? gratis de suscripción tú y quien te invitó\.$/, (m, n) => "Your plan is ready! Because you were invited, you and the person who invited you each get " + n + (n === "1" ? " month" : " months") + " of free subscription."],
    [/^Copia este enlace: (.+)$/, (m, e) => "Copy this link: " + e],
    // Productos físicos y placa para puerta (activar.html, js/avisos.js, js/mi-cuenta.js)
    [/^Puede pasar algo en casa de (.+)$/, (m, n) => "Something may be happening at " + n + "'s home"],
    [/^La placa ya es de (.+)\. Pruébala: escanéala con el móvil\.$/, (m, n) => "The tag now belongs to " + n + ". Try it: scan it with your phone."],
    [/^Guardado\. Descarga la placa para puerta otra vez e imprímela: ahora sale sin QR\.$/, () => "Saved. Download the door plaque again and print it: it now has no QR code."],
    [/^Guardado\. Descarga la placa para puerta otra vez e imprímela: ahora lleva QR\.$/, () => "Saved. Download the door plaque again and print it: it now has a QR code."],
    // Aviso en cadena (js/alerta.js, js/confianza.js)
    [/^(.+) necesita tu ayuda$/, (m, n) => n + " needs your help"],
    [/^Alguien ha avisado de que te ha pasado algo, (.+)\.$/, (m, n) => "Someone reported that something happened to you, " + n.replace(/^hace (\d+) min$/, "$1 min ago").replace(/^hace (\d+) horas?$/, "$1 h ago").replace("ahora mismo", "just now") + "."],
    [/^(.+): no puede$/, (m, n) => n + ": can't"],
    [/^(.+): avisado otra vez, sin respuesta$/, (m, n) => n + ": alerted again, no reply"],
    [/^(.+): avisado, sin respuesta todavía$/, (m, n) => n + ": alerted, no reply yet"],
    [/^Si pasa algo, te avisaremos a (.+)\.$/, (m, n) => "If something happens, we'll alert you at " + n + "."],
    [/^Si alguien usa la tarjeta de emergencia de (.+), te avisaremos por email\.$/, (m, n) => "If someone uses " + n + "'s emergency card, we'll email you."],
    [/^(.+) te ha elegido como contacto de confianza para (.+)\. Si aceptas, te avisaremos si a (.+) le pasa algo y verás todo lo que necesitan sus mascotas: comida, medicación, cuidados…$/,
      (m, a, b, c) => a + " has chosen you as a trusted contact to " + b.replace(/^cuidar de /, "look after ").replace(/^sus mascotas$/, "look after their pets").replace(" y ", " and ") + ". If you accept, we'll alert you if something happens to " + c + " and you'll see everything their pets need: food, medication, care…"],
    [/^(.+) te invita a compartir a (.+)$/, (m, a, b) => a + " invites you to share " + b],
    [/^Si eras tú, ya tienes a (.+) en tu cuenta\.$/, (m, n) => "If it was you, " + n + " is already in your account."],
    [/^(.+) ya no está en tu cuenta\. Sigue en la de las demás personas\.$/, (m, n) => n + " is no longer in your account. They stay in the other people's accounts."],
    [/^Gracias, (.+)$/, (m, n) => "Thank you, " + n],
    [/^Te encargas de sus mascotas\. Hemos avisado a (.+) y a sus otros contactos\. Abajo tienes todo lo que necesitan\.$/,
      (m, n) => "You're looking after their pets. We've let " + n + " and their other contacts know. Below is everything they need."],
    [/^(.+) está bien$/, (m, n) => n + " is OK"],
    [/^(.+) se encarga$/, (m, n) => n + " is handling it"],
    [/^Lo que necesita (.+)$/, (m, n) => "What " + n + " needs"],
    [/^Alguien ha usado la tarjeta de emergencia de (.+) para avisar de que le ha pasado algo\. Te eligió para cuidar de sus mascotas\.$/,
      (m, n) => "Someone used " + n + "'s emergency card to report that something has happened to them. They chose you to look after their pets."],
    [/^Avisar antes a (.+)$/, (m, n) => "Alert " + n + " earlier"],
    [/^Avisar después a (.+)$/, (m, n) => "Alert " + n + " later"],
    [/^Guardado\. Si un contacto no responde en (.+), avisaremos al siguiente\.$/,
      (m, n) => "Saved. If a contact doesn't reply within " + n.replace("minutos", "minutes").replace("hora", "hour") + ", we'll alert the next one."],
    [/^hace (\d+) min$/, (m, n) => n + " min ago"],
    [/^hace (\d+) horas?$/, (m, n) => n + (n === "1" ? " hour" : " hours") + " ago"],
    [/^Paso (\d) de 3$/, (m, n) => "Step " + n + " of 3"],
    [/^¿Quién cuidaría de (.+) si te pasa algo\?$/, (m, n) => "Who would look after " + n + " if something happens to you?"],
    [/^Manda la invitación a (.+)$/, (m, n) => "Send the invitation to " + n],
    [/^Invitar a (.+) por WhatsApp$/, (m, n) => "Invite " + n + " by WhatsApp"],
    [/^Invitar a (.+) por email$/, (m, n) => "Invite " + n + " by email"],
    [/^Faltan? (\d+) pasos? de (\d+)\.$/, (m, a, b) => (a === "1" ? "1 step" : a + " steps") + " left out of " + b + "."],
    [/^(✓ )?Completa la ficha de (.+): foto, cuidados y veterinario$/, (m, v, n) => (v || "") + "Complete " + n + "'s profile: photo, care and vet"],
    [/^Completar la ficha de (.+)$/, (m, n) => "Complete " + n + "'s profile"],
    [/^(.+) tiene que aceptar tu invitación$/, (m, n) => n + " needs to accept your invitation"],
    [/^Recordar a (.+) que acepte$/, (m, n) => "Remind " + n + " to accept"],
    [/^✓ (.+)$/, (m, t) => "✓ " + traducir(t)],
    [/^\((\d+)\) (.+)$/, (m, n, resto) => "(" + n + ") " + traducir(resto)],
    [/^¡Hola (.+)!$/, (m, n) => "Hi " + n + "!"],
    [/^¿(.+) ha vuelto a casa\?$/, (m, n) => "Is " + n + " back home?"],
    [/^Modo búsqueda desactivado para (.+)\. Ojalá esté muy pronto en casa\.$/, (m, n) => "Search mode turned off for " + n + ". We hope they're home very soon."],
    [/^(|) (Alguien ha encontrado a|Han escaneado la placa de) (.+?)(?: \(de (.+)\))?$/, (m, e, tipo, n, de) =>
      e + (tipo.startsWith("Alguien") ? " Someone has found " : " Someone has scanned the tag of ") + quien(n) + (de ? " (" + de + "'s pet)" : "")],
    [/^(.+) necesita tu ayuda con sus mascotas$/, (m, n) => "" + quien(n) + " needs your help with their pets"],
    [/^Llamar al (.+)$/, (m, n) => "Call " + n],
    [/^Llamar a (.+)$/, (m, n) => "Call " + quien(n)],
    [/^Alerta nueva: (.+)$/, (m, t) => "New alert: " + traducir(t).replace(/^\S+\s/, "")],
    [/^Tienes (\d+) alertas nuevas$/, (m, n) => "You have " + n + " new alerts"],
    [/^Tienes (\d+) alertas nuevas$/, (m, n) => "You have " + n + " new alerts"],
    [/^¿Borrar esta alerta\? No se puede deshacer\.$/, () => "Delete this alert? This cannot be undone."],
    [/^¿Borrar estas (\d+) alertas\? No se puede deshacer\.$/, (m, n) => "Delete these " + n + " alerts? This cannot be undone."],
    [/^Vaya, algo no ha ido bien: (.*)$/, (m, t) => "Oops, something didn't go right: " + t],
    [/^desde el (\d+) de (\p{L}+)$/u, (m, d, mes) => "since " + (MESES[mes] || mes) + " " + d],
    [/^desde hace (\d+) minutos?$/, (m, n) => "for " + n + (n === "1" ? " minute" : " minutes")],
    [/^desde hace (\d+) h(?: y (\d+) min)?$/, (m, h, min) => "for " + h + " h" + (min ? " " + min + " min" : "")],
    [/^(\p{L}+), (\d+) de (\p{L}+), (\d+:\d+)$/u, (m, dia, d, mes, hora) => (DIAS[dia] || dia) + ", " + (MESES[mes] || mes) + " " + d + ", " + hora],
    [/^(\p{L}+) de (\d{4})$/u, (m, mes, a) => MESES[mes] ? MESES[mes] + " " + a : m],
    [/^(.+) ya está en tu lista\. Ahora mándale la invitación con uno de los botones\.$/, (m, n) => n + " is now on your list. Now send them the invitation with one of the buttons."],
    [/^(.+) ya no es contacto de confianza\.$/, (m, n) => n + " is no longer a trusted contact."],
    [/^¿Quitar a (.+) de tus contactos de confianza\? Dejará de ver tus mascotas\.$/, (m, n) => "Remove " + n + " from your trusted contacts? They will no longer see your pets."],
    [/^Mascota de (.+?)( · Tel\. .+)?$/, (m, n, tel) => (n === "su familia" ? "Their family" : n) + "'s pet" + (tel || "")],
    [/^De (.+)$/, (m, n) => n === "su familia" ? "From their family" : "Owner: " + n],
    [/^Foto de (.+)$/, (m, n) => "Photo of " + n],
    [/^Foto (\d+)$/, (m, n) => "Photo " + n],
    [/^\(hasta (\d+), opcional\)$/, (m, n) => "(up to " + n + ", optional)"],
    [/^(🐾|💊|🍖|🦮|📎) (La mascota|Medicina|Comida|Accesorio|Otra cosa) · (.+)$/,
      (m, e, t, d) => e + " " + ({ "La mascota": "The pet", Medicina: "Medicine", Comida: "Food", Accesorio: "Accessory", "Otra cosa": "Something else" })[t] + " · " + d],
    [/^Ficha de (.+) guardada$/, (m, n) => n + "'s profile saved"],
    [/^Ficha de (.+)$/, (m, n) => n + "'s profile"],
    [/^Modo búsqueda activado para (.+)\. ¡Mucho ánimo, seguro que vuelve pronto!$/, (m, n) => "Search mode turned on for " + n + ". Hang in there, they'll surely be back soon!"],
    [/^Modo búsqueda activado para (.+)\. ¡Mucho ánimo, seguro que vuelve pronto! Ya tienes su cartel para imprimir en el botón Cartel\.$/, (m, n) => "Search mode turned on for " + n + ". Hang in there, they'll surely be back soon! Their poster is ready to print under the Poster button."],
    [/^Modo búsqueda activado para (.+)\. ¡Mucho ánimo, seguro que vuelve pronto! Estamos avisando a la Comunidad AlertaPatas de la zona\. Ya tienes su cartel para imprimir en el botón Cartel\.$/, (m, n) => "Search mode turned on for " + n + ". Hang in there, they'll surely be back soon! We're alerting the AlertaPatas Community in the area. Their poster is ready to print under the Poster button."],
    [/^Avísame a menos de (\d+) km$/, (m, n) => "Alert me within " + n + " km"],
    [/^Hecho\. Buscamos a (.+) por la nueva zona( y avisamos a los miembros de la comunidad que estén cerca)?\.$/, (m, n, y) => "Done. We're now searching for " + n + " in the new area" + (y ? " and alerting nearby community members" : "") + "."],
    [/^¿Buscar a (.+) por aquí\?\n\nAvisaremos a los miembros de la comunidad que estén cerca de este sitio\.$/, (m, n) => "Search for " + n + " around here?\n\nWe'll alert community members near this spot."],
    [/^Estamos buscando a (.+)$/, (m, n) => "We're looking for " + n],
    [/^Hola, soy (.+)$/, (m, n) => "Hi, I'm " + n],
    [/^He encontrado a (.+)$/, (m, n) => "I've found " + n],
    [/^Mensaje para quien encuentre a (.+)$/, (m, n) => "Message for whoever finds " + n],
    [/^Ahora: «(.+)»$/s, (m, t) => "Now: “" + t + "”"],
    [/^(.+) aún no tiene foto de perfil$/, (m, n) => "" + n + " doesn't have a profile photo yet"],
    [/^Añadir foto de (.+)$/, (m, n) => "Add a photo of " + n],
    [/^Te aconsejamos añadirla: si (.+) se pierde, su foto ayuda muchísimo a reconocer a .+\. Sale en su ficha, en el cartel de búsqueda y en las alertas\.$/,
      (m, n) => "We recommend adding one: if " + n + " gets lost, a photo helps people recognise them. It appears on their profile, the search poster and the alerts."],
    [/^Placa de (.+) \(PDF\)$/, (m, n) => "" + n + "'s tag (PDF)"],
    [/^Tarjeta y llavero de (.+) \(PDF\)$/, (m, n) => "" + n + "'s card and keyring (PDF)"],
    [/^¡Qué alegría! (.+) ya está en casa\.$/, (m, n) => "Wonderful! " + n + " is back home."],
    [/^¿Activar el modo búsqueda de (.+)\?$/, (m, n) => "Turn on search mode for " + n + "?"],
    [/^¿Activar el modo búsqueda de (.+)\?\n\nQuien escanee su placa verá el aviso de búsqueda, y tus contactos de confianza también\.$/, (m, n) => "Turn on search mode for " + n + "?\n\nAnyone who scans their tag will see you're looking for them, and so will your trusted contacts."],
    [/^¿Seguro que quieres borrar la ficha de (.+)\?$/, (m, n) => "Are you sure you want to delete " + n + "'s profile?"],
    [/^No se ha podido subir una foto: (.*)$/, (m, t) => "A photo couldn't be uploaded: " + traducir(t)],
    [/^¡Gracias de corazón! Su familia ya tiene tu mensaje( con tu ubicación)?\. Si puedes, quédate con (.+) hasta que te contacten\.$/,
      (m, ubi, n) => "Thank you so much! Their family has your alert" + (ubi ? " with your location" : "") + ". If you can, stay with " + n + " until they contact you."],
    [/^(.+) · AlertaPatas$/, (m, n) => traducir(n) + " · AlertaPatas"],
  ];

  // Devuelve la traducción de un texto, o el mismo texto si no la tenemos
  function traducir(original) {
    const limpio = original.replace(/\s+/g, " ").trim();
    if (!limpio) return original;
    let nuevo = TEXTOS[limpio];
    if (nuevo === undefined) {
      for (const [patron, cambio] of FRASES) {
        if (patron.test(limpio)) { nuevo = limpio.replace(patron, cambio); break; }
      }
    }
    if (nuevo === undefined || nuevo === limpio) return original;
    // Respeta los espacios que había delante y detrás
    const delante = original.match(/^\s*/)[0], detras = original.match(/\s*$/)[0];
    return delante + nuevo + detras;
  }

  // ---------- 4. Cambiar los textos de la página ----------
  const ATRIBUTOS = ["placeholder", "title", "aria-label", "alt", "label"];
  function traducirNodo(raiz) {
    if (raiz.nodeType === Node.TEXT_NODE) {
      const padre = raiz.parentNode;
      if (padre && /^(SCRIPT|STYLE)$/.test(padre.nodeName)) return;
      if (padre && padre.closest && padre.closest("[data-sin-traducir]")) return;
      const t = traducir(raiz.nodeValue);
      if (t !== raiz.nodeValue) raiz.nodeValue = t;
      return;
    }
    if (raiz.nodeType !== Node.ELEMENT_NODE || raiz.hasAttribute("data-sin-traducir")) return;
    if (/^(SCRIPT|STYLE)$/.test(raiz.nodeName)) return;
    for (const a of ATRIBUTOS) {
      const v = raiz.getAttribute(a);
      if (v) { const t = traducir(v); if (t !== v) raiz.setAttribute(a, t); }
    }
    if (raiz.nodeName === "INPUT" && /^(button|submit)$/.test(raiz.type) && raiz.value) raiz.value = traducir(raiz.value);
    raiz.childNodes.forEach(traducirNodo);
  }

  traducirNodo(document.head);
  traducirNodo(document.body);

  // Lo que el resto de la web escriba más tarde (avisos, fichas, mensajes…) también se traduce
  new MutationObserver((cambios) => {
    for (const c of cambios) {
      if (c.type === "characterData") traducirNodo(c.target);
      else if (c.type === "attributes") traducirNodo(c.target);
      else c.addedNodes.forEach(traducirNodo);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });

  // Las ventanitas de "¿Seguro…?" también
  const confirmar = window.confirm.bind(window), avisar = window.alert.bind(window), preguntar = window.prompt.bind(window);
  window.confirm = (m) => confirmar(traducir(String(m)));
  window.alert = (m) => avisar(traducir(String(m)));
  window.prompt = (m, v) => preguntar(traducir(String(m)), v);
})();
