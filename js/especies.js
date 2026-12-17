/*
  especies.js: la lista de especies que sale en la ficha de mascota.
  Para añadir una nueva, escríbela en el grupo que toque (en minúsculas).
  Cada línea: [valor que se guarda, texto que se ve, emoji, plural (para el cartel de la puerta)]
*/
const ESPECIES = {
  "Perros y gatos": [
    ["perro", "Perro", "🐶", "perros"],
    ["gato", "Gato", "🐱", "gatos"],
  ],
  "Pequeños mamíferos": [
    ["conejo", "Conejo", "🐰", "conejos"],
    ["huron", "Hurón", "🦦", "hurones"],
    ["cobaya", "Cobaya", "🐹", "cobayas"],
    ["hamster", "Hámster", "🐹", "hámsteres"],
    ["chinchilla", "Chinchilla", "🐭", "chinchillas"],
    ["degu", "Degú", "🐭", "degús"],
    ["jerbo", "Jerbo", "🐭", "jerbos"],
    ["rata", "Rata", "🐀", "ratas"],
    ["raton", "Ratón", "🐁", "ratones"],
    ["erizo", "Erizo", "🦔", "erizos"],
    ["petauro", "Petauro del azúcar", "🐿️", "petauros del azúcar"],
  ],
  "Aves": [
    ["periquito", "Periquito", "🦜", "periquitos"],
    ["agapornis", "Agapornis", "🦜", "agapornis"],
    ["ninfa", "Ninfa / carolina", "🦜", "ninfas / carolinas"],
    ["loro", "Loro", "🦜", "loros"],
    ["cacatua", "Cacatúa", "🦜", "cacatúas"],
    ["canario", "Canario", "🐤", "canarios"],
    ["diamante", "Diamante mandarín", "🐦", "diamantes mandarín"],
    ["paloma", "Paloma", "🕊️", "palomas"],
    ["gallina", "Gallina", "🐔", "gallinas"],
    ["pato", "Pato", "🦆", "patos"],
    ["otra-ave", "Otra ave", "🐦", "otras aves"],
  ],
  "Reptiles y anfibios": [
    ["tortuga-terrestre", "Tortuga de tierra", "🐢", "tortugas de tierra"],
    ["tortuga-acuatica", "Tortuga de agua", "🐢", "tortugas de agua"],
    ["gecko", "Gecko", "🦎", "geckos"],
    ["dragon-barbudo", "Dragón barbudo", "🦎", "dragones barbudos"],
    ["iguana", "Iguana", "🦎", "iguanas"],
    ["camaleon", "Camaleón", "🦎", "camaleones"],
    ["serpiente", "Serpiente", "🐍", "serpientes"],
    ["ajolote", "Ajolote", "🦎", "ajolotes"],
    ["rana", "Rana", "🐸", "ranas"],
    ["otro-reptil", "Otro reptil o anfibio", "🦎", "otros reptiles o anfibios"],
  ],
  "Peces y otros acuáticos": [
    ["pez", "Pez", "🐟", "peces"],
    ["gamba-cangrejo", "Gamba o cangrejo", "🦀", "gambas o cangrejos"],
  ],
  "Animales de granja y caballos": [
    ["caballo", "Caballo", "🐴", "caballos"],
    ["poni", "Poni", "🐴", "ponis"],
    ["burro", "Burro", "🫏", "burros"],
    ["cabra", "Cabra", "🐐", "cabras"],
    ["oveja", "Oveja", "🐑", "ovejas"],
    ["cerdo", "Cerdo / minipig", "🐷", "cerdos / minipigs"],
    ["vaca", "Vaca", "🐮", "vacas"],
  ],
  "Otros": [
    ["arana-insecto", "Araña o insecto", "🕷️", "arañas o insectos"],
    ["otro", "Otro", "🐾", "otros animales"],
  ],
};

// Devuelve el emoji de una especie (o una huella si no la encuentra)
function emojiDeEspecie(valor) {
  for (const grupo of Object.values(ESPECIES)) {
    const e = grupo.find((x) => x[0] === valor);
    if (e) return e[2];
  }
  return "🐾";
}
// Devuelve el nombre bonito de una especie ("tortuga-terrestre" → "Tortuga de tierra")
function nombreDeEspecie(valor) {
  for (const grupo of Object.values(ESPECIES)) {
    const e = grupo.find((x) => x[0] === valor);
    if (e) return e[1];
  }
  return valor;
}

// Nombre de la especie en singular o plural según la cantidad ("1 perro", "2 perros")
function especieConCantidad(valor, cantidad) {
  for (const grupo of Object.values(ESPECIES)) {
    const e = grupo.find((x) => x[0] === valor);
    if (e) return cantidad + " " + (cantidad === 1 ? e[1] : e[3]).toLowerCase();
  }
  return cantidad + " " + valor;
}

// ---------- La foto de perfil ----------
// Las fichas guardan en cada foto «perfil: true/false». En las antiguas (ninguna foto lo dice)
// la de perfil es la primera. Devuelve la foto de perfil o null si no tiene.
function fotoDePerfil(fotos) {
  fotos = fotos || [];
  if (fotos.some((f) => f && "perfil" in f)) return fotos.find((f) => f.perfil) || null;
  return fotos[0] || null;
}

// ---------- Qué muestra cada imagen adicional (la foto de perfil es siempre la mascota) ----------
// Cada línea: [valor que se guarda, texto que se ve, emoji, ejemplo para el detalle]
const TIPOS_FOTO = [
  ["mascota", "La mascota", "🐾", "Ej.: de perfil, su mancha en la pata…"],
  ["medicina", "Medicina", "💊", "Ej.: Apoquel 16 mg, 1 al día con comida"],
  ["comida", "Comida", "🍖", "Ej.: pienso Royal Canin Mini Adult"],
  ["accesorio", "Accesorio", "🦮", "Ej.: su arnés rojo, su juguete favorito"],
  ["otro", "Otra cosa", "📎", "Ej.: su cartilla, su transportín"],
];

// Tipo de una foto guardada (las antiguas no lo tenían: si tenían texto, «Otra cosa»)
function tipoDeFoto(foto) {
  if (TIPOS_FOTO.some(([v]) => v === foto.tipo)) return foto.tipo;
  return foto.descripcion ? "otro" : "mascota";
}

// Texto del pie de una imagen adicional: «💊 Medicina · Apoquel 16 mg»
function pieDeFoto(foto) {
  const [, texto, emoji] = TIPOS_FOTO.find(([v]) => v === tipoDeFoto(foto));
  return emoji + " " + texto + (foto.descripcion ? " · " + foto.descripcion : "");
}
