/* Vista pública del cartel: consultar no registra ningún aviso. */
const CAMPOS_CARTEL_PUBLICO = Object.freeze({
  alergias:"Alergias", medicacion:"Medicación", dieta:"Comida", cuidados:"Cuidados",
  veterinario_nombre:"Su veterinario", veterinario_telefono:"Teléfono del veterinario"
});
function proyectarCuidadosCartel(fichas) {
  return fichas.map(m=>({
    nombre:m.nombre,especie:m.especie,
    // Igual que ver_cartel: sin heredar valores por defecto ni revelar campos vacíos.
    datos:Object.keys(CAMPOS_CARTEL_PUBLICO).filter(c=>m.visibilidad?.[c]==="todos"&&m[c]!=null&&String(m[c])!=="")
      .map(c=>({campo:c,valor:String(m[c])}))
  }));
}
function pintarCuidadosCartelPublicos(contenedor,fichas) {
  contenedor.replaceChildren();
  if (!fichas.length) {
    const p=document.createElement("p");p.textContent="No hay mascotas elegidas para este cartel.";contenedor.append(p);return;
  }
  for(const m of fichas) {
    const articulo=document.createElement("section");articulo.className="vista-cartel-mascota";
    const titulo=document.createElement("h3");titulo.textContent=emojiDeEspecie(m.especie)+" "+m.nombre;articulo.append(titulo);
    const datos=(Array.isArray(m.datos)?m.datos:[]).filter(d=>Object.hasOwn(CAMPOS_CARTEL_PUBLICO,d.campo)&&typeof d.valor==="string");
    if (!datos.length) {
      const p=document.createElement("p");p.className="grupo__nota";p.textContent="Sin datos de cuidados públicos.";articulo.append(p);
    } else {
      const dl=document.createElement("dl");dl.className="datos";
      for (const d of datos) {
        const dt=document.createElement("dt"),dd=document.createElement("dd");
        dt.textContent=CAMPOS_CARTEL_PUBLICO[d.campo];dd.textContent=d.valor;dl.append(dt,dd);
      }
      articulo.append(dl);
    }
    contenedor.append(articulo);
  }
}
async function consultarProyeccionCartel() {
  const cuenta=usuarioId;
  const compartidas=await idsCompartidas();
  const filtro="propietario_id.eq."+cuenta+(compartidas.length?",id.in.("+compartidas.join(",")+")":"");
  const {data,error}=await bd.from("mascotas").select("id,nombre,especie,visibilidad,"+Object.keys(CAMPOS_CARTEL_PUBLICO).join(",")).or(filtro).order("creado_en");
  if (error||!Array.isArray(data)||cuenta!==usuarioId||cuentaBloqueada) throw error||Error();
  return proyectarCuidadosCartel(data.filter(enAlgunCartel));   // js/mi-cuenta.js: el permiso vale para todas las casas
}
async function confirmarCuidadosCartel() {
  const cuenta=usuarioId, dialogo=document.getElementById("ventana-cuidados-cartel");
  const previo=await consultarProyeccionCartel();
  if (pestanaActual!=="kit"||cuentaBloqueada||cuenta!==usuarioId) return false;
  pintarCuidadosCartelPublicos(document.getElementById("cuidados-cartel-confirmar-lista"),previo);
  dialogo.returnValue="";
  const acepta=await new Promise(resolve=>{
    dialogo.addEventListener("close",()=>resolve(dialogo.returnValue==="activar"),{once:true});
    dialogo.showModal();
  });
  document.getElementById("cuidados-cartel-confirmar-lista").replaceChildren();
  if (!acepta||cuenta!==usuarioId||cuentaBloqueada) return false;
  // Si cambiaron permisos o datos mientras se mostraba el diálogo, no activar
  // a partir de una revisión obsoleta. Ninguna visibilidad se modifica aquí.
  const actual=await consultarProyeccionCartel();
  if (JSON.stringify(previo)!==JSON.stringify(actual)) {
    mostrarAviso(aviso,"Los cuidados públicos han cambiado. Revisa la información antes de activarlos.","error");
    return false;
  }
  return !cuentaBloqueada&&cuenta===usuarioId;
}
let revisionVistaCartel=0, altoVistaCartel=0;   // altoVistaCartel: lo que medía al llegar la respuesta
function pintarEnlacesCuidadosCartel() {
  const editor=document.getElementById("vista-cartel-editar");
  editor.replaceChildren();
  editor.hidden=!planDatos.mascotas||!mascotas.length;
  if (editor.hidden) return;
  const nota=document.createElement("p");nota.className="grupo__nota";
  nota.textContent="Puedes cambiar quién ve cada cuidado desde la ficha de cada mascota. Los datos públicos también se pueden ver desde su placa.";
  editor.append(nota);
  for(const m of mascotas.filter(enElCartel)) {
    const b=document.createElement("button");b.type="button";b.className="boton boton--secundario boton--pequeno";
    b.textContent="Editar cuidados de "+m.nombre;
    b.addEventListener("click",()=>abrirFicha(m,"cuidados"));
    editor.append(b);
  }
}
async function actualizarVistaCartel() {
  const vista=document.getElementById("vista-cartel");
  if (!vista.open || cuentaBloqueada) return;
  const turno=++revisionVistaCartel, cuenta=usuarioId, codigo=casaActual.codigo;
  const estado=document.getElementById("vista-cartel-estado"),lista=document.getElementById("vista-cartel-lista");
  lista.replaceChildren(); pintarEnlacesCuidadosCartel();
  if (!planDatos.perfil||!estadoCartelConfirmado||guardandoCartel) {estado.textContent="No podemos confirmar la configuración del cartel todavía.";return;}
  if (cartelQr==="ninguno") {estado.textContent="El cartel no tiene un QR activo.";return;}
  if (!codigo) {estado.textContent="No hemos podido comprobar el QR del cartel.";return;}
  estado.textContent="Comprobando lo que muestra el QR…";
  try {
    const {data,error}=await bd.rpc("ver_cartel",{p_codigo:codigo});
    altoVistaCartel=vista.offsetHeight;
    if (turno!==revisionVistaCartel||cuenta!==usuarioId||codigo!==casaActual.codigo||cuentaBloqueada||!vista.open) return;
    if (error||!data||!["avisar","cuidados"].includes(data.mostrar)||!Array.isArray(data.mascotas)) throw error||Error();
    if (data.mostrar==="avisar") {
      estado.textContent="El QR sirve para avisar, pero no muestra cuidados.";
    } else {
      estado.textContent="Esto es lo que devuelve actualmente el QR del cartel:";
      pintarCuidadosCartelPublicos(lista,data.mascotas);
    }
    if (data.mostrar!==cartelQr) {
      estado.textContent+=" La configuración ha cambiado. Recarga antes de imprimir.";
      estadoCartelConfirmado=false;
      botonCartelPdf.disabled=true;
    }
  } catch {
    if (turno===revisionVistaCartel) estado.textContent="No hemos podido comprobar la vista pública. Vuelve a intentarlo.";
  }
}
// Al abrirla y al llegar la respuesta, crece desde la altura que tenía (js/app.js)
document.getElementById("vista-cartel").addEventListener("toggle",async (e)=>{
  const vista=e.currentTarget, antes=vista.offsetHeight, listo=actualizarVistaCartel();
  altoVistaCartel=0;
  ajustarPlegable(vista,antes);
  await listo;
  if (altoVistaCartel) ajustarPlegable(vista,altoVistaCartel);
});
document.getElementById("vista-cartel-actualizar").addEventListener("click",actualizarVistaCartel);
