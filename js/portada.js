/*
  portada.js: la demo «Así funciona» de la página de inicio.

  · Al tocar una pestaña (Te pasa algo, Se pierde, Emergencia en casa)
    se enseña su móvil y sus pasos.
  · Si la persona no toca nada, las pestañas van pasando solas cada 3,5 s,
    pero solo mientras la demo se ve en la pantalla.
  · Si la persona toca una pestaña, el pase automático se para.
  · Si el móvil u ordenador pide «reducir movimiento», no pasan solas.
*/
(function () {
  const pestanas = [...document.querySelectorAll(".demo__pestana")];
  if (!pestanas.length) return;
  const demo = document.getElementById("demo");
  const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
  let actual = 0;
  let reloj = null;
  let tocada = false;      // la persona ya ha elegido una pestaña
  let visible = false;     // la demo está en la pantalla

  function mostrar(n, conFoco) {
    actual = n;
    pestanas.forEach((p, i) => {
      const elegida = i === n;
      p.setAttribute("aria-selected", String(elegida));
      p.tabIndex = elegida ? 0 : -1;
      document.getElementById(p.getAttribute("aria-controls")).hidden = !elegida;
    });
    if (conFoco) pestanas[n].focus();
  }

  function parar() { clearInterval(reloj); reloj = null; }
  function arrancar() {
    parar();
    if (tocada || !visible || menosMovimiento.matches) return;
    reloj = setInterval(() => mostrar((actual + 1) % pestanas.length), 3500);
  }

  pestanas.forEach((p, i) => {
    p.addEventListener("click", () => { tocada = true; parar(); mostrar(i); });
    // Flechas del teclado para moverse entre pestañas
    p.addEventListener("keydown", (e) => {
      const paso = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!paso) return;
      e.preventDefault();
      tocada = true; parar();
      mostrar((i + paso + pestanas.length) % pestanas.length, true);
    });
  });

  // «Ver cómo funciona» en cada tarjeta de «¿Y si un día…?»: baja a la demo con su pestaña abierta
  document.querySelectorAll("[data-demo]").forEach((enlace) => {
    enlace.addEventListener("click", () => {
      tocada = true; parar();
      mostrar(pestanas.findIndex((p) => p.id === enlace.dataset.demo));
    });
  });

  // Solo pasan solas mientras se ven (así la persona empieza siempre por «Te pasa algo a ti»)
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entradas) => {
      visible = entradas[0].isIntersecting;
      arrancar();
    }, { threshold: 0.35 }).observe(demo);
  }
  menosMovimiento.addEventListener("change", arrancar);
})();
