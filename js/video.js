// Portada: el vídeo «Cuando tú no puedes» se abre en grande al pulsar. No se descarga nada antes.
// Si algo falla, el enlace abre el archivo directamente.
(() => {
  const enlace = document.getElementById("ver-video"), ventana = document.getElementById("ventana-video");
  if (!enlace || typeof ventana?.showModal !== "function") return;
  const video = ventana.querySelector("video");
  const enMovil = () => matchMedia("(max-width: 759px), (max-height: 500px)").matches;

  enlace.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (!video.src) video.src = enlace.href;
    video.currentTime = 0;
    ventana.showModal();
    video.play().catch(() => {});   // si el navegador no lo arranca, quedan los controles
    // En el móvil, a pantalla completa y apaisado. El iPhone ya lo hace solo.
    if (enMovil() && video.requestFullscreen) {
      video.requestFullscreen().then(() => screen.orientation?.lock?.("landscape")).catch(() => {});
    }
  });

  ventana.querySelector("button").addEventListener("click", () => ventana.close());
  ventana.addEventListener("click", (e) => { if (e.target === ventana) ventana.close(); });
  ventana.addEventListener("close", () => video.pause());
  // Al terminar, un segundo con la última imagen y se vuelve sola a la portada, en el mismo sitio
  video.addEventListener("ended", () => setTimeout(() => {
    if (!video.ended || !ventana.open) return;   // lo ha vuelto a poner o ya lo ha cerrado
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen();   // iPhone
    ventana.close();
  }, 1000));
  // Al salir de la pantalla completa en el móvil, se vuelve a la portada
  const alSalir = () => { if (enMovil() && !document.fullscreenElement && ventana.open) ventana.close(); };
  video.addEventListener("fullscreenchange", alSalir);
  video.addEventListener("webkitendfullscreen", alSalir);
})();
