/* Resumen de solicitudes a proveedores, nunca prueba de recepción o ayuda. */
function lineasResumenEntregas(datos) {
  if (!datos || !Array.isArray(datos.fases) || !Array.isArray(datos.canales)) return null;
  const lineas = [];
  const n = (cantidad,uno,varios) => cantidad+" "+(cantidad===1?uno:varios);
  const fases = {inicio:"Aviso inicial",seguimiento:"Seguimiento",cierre:"Aviso de cierre"};
  const etiquetas = {email:"Email",push:"Notificaciones al móvil"};
  for (const [clave,titulo] of Object.entries(fases)) {
    const fase = datos.fases.find(f=>f.fase===clave);
    if (!fase) continue;
    const partes = [];
    if (fase.por_planificar) partes.push(n(fase.por_planificar,"aviso en preparación","avisos en preparación"));
    if (fase.sin_planificar) partes.push(n(fase.sin_planificar,"aviso caducado sin enviar","avisos caducados sin enviar"));
    if (fase.sin_entregas) partes.push(n(fase.sin_entregas,"aviso sin nadie a quien enviarlo","avisos sin nadie a quien enviarlos"));
    for (const canal of datos.canales.filter(c=>c.fase===clave && etiquetas[c.canal])) {
      const estados = [["aceptadas","enviado","enviados"],["pendientes","en camino","en camino"],["con_retraso","con retraso (seguimos intentándolo)","con retraso (seguimos intentándolo)"],
        ["detenidas","caducado sin enviar","caducados sin enviar"],["fallidas","fallido","fallidos"],["omitidas","no necesario","no necesarios"]];
      // «pendientes» incluye los que llevan retraso: se cuentan una sola vez
      const cuenta = {...canal,pendientes:(canal.pendientes||0)-(canal.con_retraso||0)};
      const detalle = estados.filter(([k])=>cuenta[k]>0).map(([k,uno,varios])=>n(cuenta[k],uno,varios));
      if (detalle.length) partes.push(etiquetas[canal.canal]+": "+detalle.join(", "));
    }
    lineas.push(titulo+" · "+(partes.length?partes.join(". "):"Nada que enviar"));
  }
  return lineas.length?lineas:["No hay información de envío registrada para este aviso."];
}
function insertarResumenEntregas(contenedor,id) {
  if (!contenedor || !id || contenedor.dataset.avisoResumen===id) return;
  contenedor.dataset.avisoResumen=id;
  const cuenta=usuarioId;
  const detalles=document.createElement("details");
  detalles.className="resumen-entregas";
  const titulo=document.createElement("summary");
  titulo.textContent="Estado de los envíos";
  const estado=document.createElement("p");
  estado.setAttribute("role","status");
  const lista=document.createElement("ul");
  const nota=document.createElement("p");
  nota.textContent="«Enviado» significa que el aviso ha salido, no que lo hayan leído. Lo que confirma la ayuda es la respuesta de tus contactos.";
  const boton=document.createElement("button");
  boton.type="button";
  boton.className="boton boton--secundario boton--pequeno";
  boton.textContent="Actualizar estado";
  async function consultar() {
    if (boton.disabled || usuarioId!==cuenta) return;
    boton.disabled=true;
    lista.replaceChildren();
    estado.textContent="Consultando envíos…";
    try {
      const r=await bd.rpc("resumen_entregas_aviso_v2",{p_aviso:id});
      if (usuarioId!==cuenta || contenedor.dataset.avisoResumen!==id || !detalles.isConnected) return;
      const lineas=!r.error && lineasResumenEntregas(r.data);
      if (!lineas) throw Error();
      for (const texto of lineas) {
        const li=document.createElement("li");li.textContent=texto;lista.append(li);
      }
      estado.textContent="Estado consultado: "+new Date().toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"});
    } catch {
      estado.textContent="No hemos podido comprobar los envíos. Vuelve a intentarlo.";
    } finally { boton.disabled=false; }
  }
  detalles.addEventListener("toggle",()=>{if(detalles.open) consultar();});
  boton.addEventListener("click",consultar);
  detalles.append(titulo,estado,lista,nota,boton);
  contenedor.replaceChildren(detalles);
}
