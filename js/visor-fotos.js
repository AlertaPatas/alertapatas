/*
  visor-fotos.js: ampliar una foto a pantalla completa.
    · ampliable(img, pie): al tocar la imagen (o con Intro) se abre en grande.
    · Dentro, un toque en la foto acerca o aleja. Se cierra con la ✕, tocando fuera o con Esc.
  Lo usan Mi cuenta y la página de la placa.
*/
let visorFotos = null;

function crearVisorFotos() {
  const v = document.createElement("dialog");
  v.className = "visor";
  v.setAttribute("aria-label", "Foto ampliada");
  const cerrar = document.createElement("button");
  cerrar.type = "button";
  cerrar.className = "visor__cerrar";
  cerrar.textContent = "✕";
  cerrar.setAttribute("aria-label", "Cerrar la foto");
  const zona = document.createElement("div");
  zona.className = "visor__zona";
  const img = document.createElement("img");
  const pie = document.createElement("p");
  pie.className = "visor__pie";
  zona.append(img);
  v.append(cerrar, zona, pie);
  document.body.append(v);
  cerrar.addEventListener("click", () => v.close());
  zona.addEventListener("click", (e) => {
    if (e.target !== img) return v.close();
    const cerca = zona.classList.toggle("visor__zona--cerca");
    if (!cerca) return;
    // Acercar hacia el punto que se ha tocado
    zona.scrollLeft = e.clientX / innerWidth * zona.scrollWidth - zona.clientWidth / 2;
    zona.scrollTop = e.clientY / innerHeight * zona.scrollHeight - zona.clientHeight / 2;
  });
  img.addEventListener("error", () => { if (v.open) { img.hidden = true; pie.hidden = false; pie.textContent = "No hemos podido abrir la foto. Recarga la página e inténtalo de nuevo."; } });
  return { v, zona, img, pie };
}

function abrirFoto(src, texto) {
  if (!src) return;
  visorFotos = visorFotos || crearVisorFotos();
  const { v, zona, img, pie } = visorFotos;
  if (typeof v.showModal !== "function") return window.open(src, "_blank", "noopener");   // navegadores muy antiguos
  zona.classList.remove("visor__zona--cerca");
  img.hidden = false;
  img.src = src;
  img.alt = texto || "";
  pie.textContent = texto || "";
  pie.hidden = !texto;
  v.showModal();
}

function ampliable(img, texto) {
  if (img.dataset.ampliable) return img;
  img.dataset.ampliable = "si";
  img.classList.add("ampliable");
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.setAttribute("aria-haspopup", "dialog");
  img.setAttribute("aria-label", "Ampliar foto" + (texto ? ": " + texto : ""));
  const abrir = (e) => { e.preventDefault(); e.stopPropagation(); abrirFoto(img.currentSrc || img.src, texto); };
  img.addEventListener("click", abrir);
  img.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") abrir(e); });
  return img;
}
