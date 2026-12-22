/* Plan de cuidados privado. Maquetación paginada, incluso para textos largos. */
const PLAN_TINTA = [20, 33, 61], PLAN_ROJO = [227, 6, 19], PLAN_GRIS = [83, 91, 107], PLAN_LINEA = [222, 226, 234], PLAN_FONDO = [246, 247, 250];
const PLAN_MARGEN = 16, PLAN_ANCHO = 178, PLAN_FIN = 272;
function planLetra(doc, tam, negrita = false, c = PLAN_TINTA) {
  doc.setFont("helvetica", negrita ? "bold" : "normal"); doc.setFontSize(tam); doc.setTextColor(...c);
}
function planSitio(doc, y, alto) {
  if (y + alto <= PLAN_FIN) return y;
  doc.addPage(); return 20;
}
function planTituloSeccion(doc, texto, y) {
  planLetra(doc, 15, true);
  const lineas = doc.splitTextToSize(texto, PLAN_ANCHO);
  y = planSitio(doc, y, lineas.length * 6 + 17);
  doc.text(lineas, PLAN_MARGEN, y, { lineHeightFactor: 1.15 });
  y += lineas.length * 6 + 1;
  doc.setDrawColor(...PLAN_LINEA); doc.setLineWidth(0.5);
  doc.line(PLAN_MARGEN, y, 210 - PLAN_MARGEN, y);
  return y + 9;
}
// Etiqueta y valor separados: se preserva el texto incluso si ocupa varias páginas.
function planFila(doc, etiqueta, valor, x, y, ancho, contexto = "") {
  if (!valor) return y;
  planLetra(doc, 9.5, true, PLAN_GRIS);
  const labels = doc.splitTextToSize(String(etiqueta), ancho);
  planLetra(doc, 11);
  const lineas = doc.splitTextToSize(String(valor), ancho);
  let pos = 0;
  while (pos < lineas.length) {
    const anterior = y;
    y = planSitio(doc, y, labels.length * 5 + 17);
    planLetra(doc, 9.5, true, PLAN_GRIS);
    const encabezado = contexto && (pos || y !== anterior || y === 20)
      ? doc.splitTextToSize(contexto + " · " + etiqueta + (pos ? " (continuación)" : ""), ancho)
      : pos ? doc.splitTextToSize(etiqueta + " (continuación)", ancho) : labels;
    doc.text(encabezado, x, y, {lineHeightFactor:1.25});
    y += encabezado.length * 5 + 2;
    const caben = Math.max(1, Math.floor((PLAN_FIN - y) / 5));
    const bloque = lineas.slice(pos, pos + caben);
    planLetra(doc, 11);
    doc.text(bloque, x, y, {lineHeightFactor:1.28});
    y += bloque.length * 5 + 5;
    pos += bloque.length;
    if (pos < lineas.length) { doc.addPage(); y = 20; }
  }
  return y;
}
function planTexto(doc, texto, y, color=PLAN_GRIS) {
  planLetra(doc, 10.5, false, color);
  const lineas = doc.splitTextToSize(texto, PLAN_ANCHO);
  y = planSitio(doc, y, lineas.length * 5 + 5);
  doc.text(lineas, PLAN_MARGEN, y, { lineHeightFactor:1.3 });
  return y + lineas.length * 5 + 5;
}

async function pdfPlanDeEmergencia({ mascotas, personas, nombre, codigoTarjeta, enlacesFotos }) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  const uno = mascotas.length === 1;
  // El nombre de la mascota no se inserta en una cabecera de tamaño fijo.
  doc.setFillColor(...PLAN_TINTA); doc.rect(0, 0, 210, 38, "F");
  dibujarLogo(doc, PLAN_MARGEN, 8, 41, COLOR.blanco);
  planLetra(doc, 23, true, COLOR.blanco);
  doc.text("Plan de emergencia", PLAN_MARGEN, 25);
  planLetra(doc, 10, true, COLOR.blanco);
  doc.text(AP_CONFIG.modoPruebas ? "PRUEBA V2 · NO USAR EN EMERGENCIAS REALES" : "Documento privado · Para mis contactos de confianza", PLAN_MARGEN, 33);
  let y = 50;
  if (nombre) y = planFila(doc,"Responsable del plan",nombre,PLAN_MARGEN,y,PLAN_ANCHO);
  y = planTexto(doc,"Actualizado el " + new Date().toLocaleDateString("es-ES",{day:"numeric",month:"long",year:"numeric"}) + " · " + mascotas.length + (uno ? " mascota" : " mascotas"),y);
  y = planTituloSeccion(doc,"Contactos de confianza",y);
  if (!personas.length) y = planTexto(doc,"Aún no hay contactos de confianza. Añádelos desde Mi cuenta.",y);
  for (const [i,p] of personas.entries()) {
    const asignadas = mascotas.filter(m => mascotasDe(p).includes(m.id));
    const estado = p.estado === "aceptada" ? "Confirmado" : p.estado === "pendiente" ? "Invitación pendiente" : "No confirmado";
    const etiqueta = (i+1) + ". " + p.nombre;
    const datos = [estado,p.relacion,[p.telefono,p.email].filter(Boolean).join(" · "),
      asignadas.length ? "Asignadas: " + asignadas.map(m=>m.nombre).join(", ") : "Sin mascotas asignadas"].filter(Boolean).join("\n");
    y = planFila(doc,etiqueta,datos,PLAN_MARGEN,y,PLAN_ANCHO);
  }
  for (const m of mascotas) {
    y = planSitio(doc,y,68);
    y = planTituloSeccion(doc,m.nombre+" · "+nombreDeEspecie(m.especie),y);
    const perfil = fotoDePerfil(m.fotos);
    const url = perfil && enlacesFotos?.[perfil.ruta];
    let foto = null;
    if (url) try { foto = await fotoCuadrada(url,500); } catch {}
    if (foto) {
      y = planSitio(doc,y,43);
      doc.addImage(foto,"JPEG",PLAN_MARGEN,y,34,34);
      y += 42;
    }
    const cuidan = personas.filter(p=>mascotasDe(p).includes(m.id));
    const confirmados = cuidan.filter(p=>p.estado==="aceptada");
    y = planFila(doc,"Contactos de confianza confirmados",confirmados.length ? confirmados.map(p=>p.nombre).join(", ") : "Ninguno confirmado.",PLAN_MARGEN,y,PLAN_ANCHO);
    const pendientes = cuidan.filter(p=>p.estado!=="aceptada");
    if (pendientes.length) y = planFila(doc,"Pendientes de confirmación",pendientes.map(p=>p.nombre).join(", "),PLAN_MARGEN,y,PLAN_ANCHO);
    for (const [titulo,valor] of [["Comida",m.dieta],["Medicación",m.medicacion],["Alergias",m.alergias],["Cuidados",m.cuidados],["Veterinario",[m.veterinario_nombre,m.veterinario_telefono].filter(Boolean).join(" · ")],["Microchip",m.microchip],["Raza",m.raza],["Señas",m.senas],...(m.campos_extra||[]).map(d=>[d.nombre,d.valor])]) {
      y = planFila(doc,titulo,valor,PLAN_MARGEN,y,PLAN_ANCHO,m.nombre);
    }
    if (!(m.dieta || m.medicacion || m.alergias || m.cuidados || m.veterinario_nombre)) y = planTexto(doc,"Falta completar su ficha en Mi cuenta.",y);
    y += 5;
  }
  if (codigoTarjeta) {
    y = planSitio(doc,y,46);
    doc.setFillColor(...PLAN_FONDO); doc.setDrawColor(...PLAN_LINEA); doc.setLineWidth(.3);
    doc.roundedRect(PLAN_MARGEN,y,PLAN_ANCHO,42,3,3,"FD");
    dibujarQR(doc,AP_CONFIG.web+"/t/"+codigoTarjeta,PLAN_MARGEN+4,y+5,32,PLAN_TINTA);
    planLetra(doc,11,true);
    doc.text("Tarjeta de emergencia del propietario",PLAN_MARGEN+42,y+10);
    planLetra(doc,10);
    doc.text(doc.splitTextToSize(AP_CONFIG.modoPruebas?"QR de prueba. No se envían notificaciones externas.":"Escanea el QR con la cámara para registrar un aviso.",PLAN_ANCHO-48),PLAN_MARGEN+42,y+18,{lineHeightFactor:1.3});
    planLetra(doc,12,true,PLAN_ROJO);
    doc.text("¿Es urgente? Llama al 112",PLAN_MARGEN+42,y+35);
  }
  const paginas = doc.getNumberOfPages();
  for(let i=1;i<=paginas;i++){
    doc.setPage(i); doc.setDrawColor(...PLAN_LINEA); doc.line(PLAN_MARGEN,280,210-PLAN_MARGEN,280);
    planLetra(doc,8.5,true,PLAN_GRIS);
    doc.text(AP_CONFIG.modoPruebas?"PRUEBA V2 · Documento privado":"Documento privado · Comparte solo con tus contactos de confianza",PLAN_MARGEN,287);
    doc.text(i+"/"+paginas,210-PLAN_MARGEN,287,{align:"right"});
  }
  const archivo=uno?"plan-de-emergencia-"+mascotas[0].nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi,"-"):"plan-de-emergencia";
  doc.save(archivo+".pdf");
}
