/**
 * Avisos de remates judiciales publicados en Diario Constitucional
 * (diarioconstitucional.cl/avisos-legales/categoria/remates), un diario
 * electrónico donde tribunales y abogados publican los extractos que exige el
 * artículo 489 del Código de Procedimiento Civil. La página de listado trae el
 * texto completo de cada aviso; un mismo remate se publica varias veces, así
 * que se deduplica por tribunal, rol y fecha.
 */

import { type Descargador, descargar } from "../http.ts";
import { analizarAviso } from "../remates.ts";
import { enUnaLinea, htmlATexto, normalizar, parsearFecha } from "../texto.ts";
import type { Oportunidad } from "../tipos.ts";

const BASE = "https://www.diarioconstitucional.cl";
const LISTADO = `${BASE}/avisos-legales/categoria/remates`;

export interface AvisoPublicado {
  titulo: string;
  url: string;
  publicado?: string;
  texto: string;
}

export function parsearListado(html: string): AvisoPublicado[] {
  const out: AvisoPublicado[] = [];
  for (const a of html.matchAll(/<article\b[\s\S]*?<\/article>/g)) {
    const art = a[0];
    const link = art.match(
      /<h3[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/,
    );
    if (!link) continue;
    const fechaPub = art.match(
      /<span class="[^"]*text-diario-muted[^"]*">([^<]+)<\/span>/,
    )
      ?.[1];
    const cuerpo = art.match(/<div class="prose-diario[^"]*">([\s\S]*?)<\/div>/)
      ?.[1] ?? "";
    out.push({
      titulo: enUnaLinea(htmlATexto(link[2])),
      url: new URL(link[1], BASE).toString(),
      publicado: fechaPub ? parsearFecha(fechaPub) : undefined,
      texto: htmlATexto(cuerpo).replace(/Vea aviso en pdf/gi, "").trim(),
    });
  }
  return out;
}

export function avisoAOportunidad(a: AvisoPublicado): Oportunidad {
  const d = analizarAviso(a.texto || a.titulo, a.titulo);
  const queSeRemata = d.soloDerechos
    ? `Derechos sobre ${d.bien ?? d.tipo}`
    : d.bien ?? (d.tipo === "otro" ? "Bien" : d.tipo);
  return {
    // El mismo remate se publica varias veces, a veces con el texto algo
    // distinto: fecha + mínimo lo identifican; si falta, rol o título.
    id: d.fecha && d.minimo
      ? `${d.fecha}|${d.minimo.moneda}${d.minimo.valor}`
      : d.rol && d.fecha
      ? `${d.rol}|${d.fecha}`
      : normalizar(`${a.titulo}|${d.fecha ?? ""}`),
    categoria: "remate",
    subtipo: d.tipo,
    titulo: a.titulo,
    descripcion: enUnaLinea(a.texto).slice(0, 600),
    institucion: d.tribunal,
    monto: d.minimo,
    region: d.region,
    comuna: d.comuna,
    direccion: d.direccion,
    fecha: d.fecha,
    fechaInicio: a.publicado,
    estado: queSeRemata,
    url: a.url,
    fuente: "Diario Constitucional",
    detalles: {
      rol: d.rol,
      hora: d.hora,
      garantiaPct: d.garantiaPct,
      online: d.online,
      soloDerechos: d.soloDerechos,
      patente: d.patente,
    },
  };
}

/** Quita duplicados (el mismo remate publicado en varias fechas). */
export function deduplicar(ops: Oportunidad[]): Oportunidad[] {
  const vistos = new Map<string, Oportunidad>();
  for (const o of ops) {
    const previo = vistos.get(o.id);
    // Se queda con la publicación más reciente.
    if (!previo || (o.fechaInicio ?? "") > (previo.fechaInicio ?? "")) {
      vistos.set(o.id, o);
    }
  }
  return [...vistos.values()];
}

export async function buscarDiarioConstitucional(
  bajar: Descargador = descargar,
  paginas = 3,
): Promise<Oportunidad[]> {
  const ops: Oportunidad[] = [];
  for (let p = 1; p <= paginas; p++) {
    const url = p === 1 ? LISTADO : `${LISTADO}/pagina/${p}`;
    const html = await bajar(url);
    const avisos = parsearListado(html);
    if (avisos.length === 0) break;
    ops.push(...avisos.map(avisoAOportunidad));
  }
  return deduplicar(ops);
}
