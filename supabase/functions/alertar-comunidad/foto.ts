// foto.ts: qué enseña la foto de un email de la Comunidad cada vez que se abre.
// Mientras dura esa búsqueda, la foto de perfil. Después, un dibujo: el email ya enviado no se puede cambiar, su foto sí.
type Foto = { ruta: string; perfil?: boolean; visibilidad?: string };
export type MascotaFoto = { modo_perdida: boolean; perdida_desde: string | null; difusion_bloqueada_en: string | null; fotos: Foto[] | null };

export const EN_CASA = "/img/email/ya-en-casa.png", TERMINADA = "/img/email/busqueda-terminada.png";

// Las fichas guardan «perfil: true/false» en cada foto; en las antiguas (sin esa marca) es la primera.
export function fotoDePerfil(fotos: Foto[] | null): string | null {
  const lista = fotos ?? [];
  const foto = lista.some((f) => f && "perfil" in f) ? lista.find((f) => f.perfil) : lista[0];
  return foto && ["todos", "busqueda"].includes(foto.visibilidad ?? "") ? foto.ruta : null;
}

// La dirección de la foto lleva el momento en que empezó la búsqueda: otra pérdida posterior no reactiva un email viejo.
export function direccionFoto(base: string, codigo: string, m: Pick<MascotaFoto, "perdida_desde" | "fotos">): string | null {
  if (!m.perdida_desde || !fotoDePerfil(m.fotos)) return null;
  return `${base}/functions/v1/alertar-comunidad?foto=${codigo}&b=${Date.parse(m.perdida_desde)}`;
}

export function queEnsenar(m: MascotaFoto | null, busqueda: number, volvio: boolean): { ruta: string } | { dibujo: string } {
  const ruta = m && m.modo_perdida && !m.difusion_bloqueada_en && m.perdida_desde && Date.parse(m.perdida_desde) === busqueda ? fotoDePerfil(m.fotos) : null;
  return ruta ? { ruta } : { dibujo: volvio ? EN_CASA : TERMINADA };
}
