/*
  especies.js: la lista de especies que sale en la ficha de mascota.
  Para añadir una nueva, escríbela en el grupo que toque (en minúsculas).
  Cada línea: [valor que se guarda, texto que se ve, emoji]
*/
const ESPECIES = {
  "Perros y gatos": [
    ["perro", "Perro", "🐶"],
    ["gato", "Gato", "🐱"],
  ],
  "Pequeños mamíferos": [
    ["conejo", "Conejo", "🐰"],
    ["huron", "Hurón", "🦦"],
    ["cobaya", "Cobaya", "🐹"],
    ["hamster", "Hámster", "🐹"],
    ["chinchilla", "Chinchilla", "🐭"],
    ["degu", "Degú", "🐭"],
    ["jerbo", "Jerbo", "🐭"],
    ["rata", "Rata", "🐀"],
    ["raton", "Ratón", "🐁"],
    ["erizo", "Erizo", "🦔"],
    ["petauro", "Petauro del azúcar", "🐿️"],
  ],
  "Aves": [
    ["periquito", "Periquito", "🦜"],
    ["agapornis", "Agapornis", "🦜"],
    ["ninfa", "Ninfa / carolina", "🦜"],
    ["loro", "Loro", "🦜"],
    ["cacatua", "Cacatúa", "🦜"],
    ["canario", "Canario", "🐤"],
    ["diamante", "Diamante mandarín", "🐦"],
    ["paloma", "Paloma", "🕊️"],
    ["gallina", "Gallina", "🐔"],
    ["pato", "Pato", "🦆"],
    ["otra-ave", "Otra ave", "🐦"],
  ],
  "Reptiles y anfibios": [
    ["tortuga-terrestre", "Tortuga de tierra", "🐢"],
    ["tortuga-acuatica", "Tortuga de agua", "🐢"],
    ["gecko", "Gecko", "🦎"],
    ["dragon-barbudo", "Dragón barbudo", "🦎"],
    ["iguana", "Iguana", "🦎"],
    ["camaleon", "Camaleón", "🦎"],
    ["serpiente", "Serpiente", "🐍"],
    ["ajolote", "Ajolote", "🦎"],
    ["rana", "Rana", "🐸"],
    ["otro-reptil", "Otro reptil o anfibio", "🦎"],
  ],
  "Peces y otros acuáticos": [
    ["pez", "Pez", "🐟"],
    ["gamba-cangrejo", "Gamba o cangrejo", "🦀"],
  ],
  "Animales de granja y caballos": [
    ["caballo", "Caballo", "🐴"],
    ["poni", "Poni", "🐴"],
    ["burro", "Burro", "🫏"],
    ["cabra", "Cabra", "🐐"],
    ["oveja", "Oveja", "🐑"],
    ["cerdo", "Cerdo / minipig", "🐷"],
    ["vaca", "Vaca", "🐮"],
  ],
  "Otros": [
    ["arana-insecto", "Araña o insecto", "🕷️"],
    ["otro", "Otro", "🐾"],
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
  ["mascota", "La mascota", "🐾"],
  ["medicina", "Medicina", "💊"],
  ["comida", "Comida", "🍖"],
  ["accesorio", "Accesorio", "🦮"],
  ["otro", "Otra cosa", "📎"],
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
