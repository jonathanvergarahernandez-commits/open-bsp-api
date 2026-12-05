/**
 * Lee el texto de un aviso (extracto) de remate judicial chileno y saca sus
 * datos: tribunal, rol, fecha y hora de la subasta, mínimo, garantía, qué se
 * remata (inmueble o vehículo), dirección y comuna.
 *
 * Los avisos los redacta cada tribunal, sin formato fijo, así que el análisis
 * es por patrones y puede fallar en un campo; lo que no se reconoce queda
 * vacío, nunca inventado. Funciona con avisos de cualquier fuente: diarios,
 * Diario Constitucional, o un texto pegado a mano.
 */

import {
  enUnaLinea,
  type FechaEnTexto,
  fechasEnTexto,
  normalizar,
  parsearMonto,
} from "./texto.ts";
import type { Monto } from "./tipos.ts";
import {
  comunaEnTexto,
  comunaOficial,
  regionDeComuna,
  regionOficial,
} from "./comunas.ts";

export type TipoBien = "inmueble" | "vehiculo" | "otro";

export interface AvisoRemate {
  tribunal?: string;
  rol?: string;
  /** Día de la subasta, AAAA-MM-DD. */
  fecha?: string;
  /** Hora de la subasta, HH:MM. */
  hora?: string;
  minimo?: Monto;
  /** Garantía como porcentaje del mínimo. */
  garantiaPct?: number;
  tipo: TipoBien;
  /** Detalle del bien: casa, departamento, parcela, automóvil, camioneta… */
  bien?: string;
  /** Se rematan derechos (una parte) y no el bien completo. */
  soloDerechos: boolean;
  direccion?: string;
  comuna?: string;
  region?: string;
  /** Por videoconferencia (Zoom u otra). */
  online: boolean;
  /** Para vehículos: placa patente única si aparece. */
  patente?: string;
}

const PALABRAS_VEHICULO =
  /\b(veh[ií]culos?|autom[oó]vil(?:es)?|camionetas?|cami[oó]n(?:es)?|station wagon|motocicletas?|furg[oó]n|jeep|minib[uú]s|tractocami[oó]n|semirremolque|placa patente|p\.?\s?p\.?\s?u\.?|registro de veh[ií]culos motorizados)\b/i;

const PALABRAS_INMUEBLE =
  /\b(inmuebles?|propiedad(?:es)?|departamentos?|casas?|parcelas?|sitios?|lotes?|terrenos?|local(?:es)? comercial(?:es)?|bodegas?|estacionamientos?|conservador de bienes ra[ií]ces|registro de propiedad|fojas)\b/i;

const BIENES: [RegExp, string][] = [
  [/\bdepartamento\b/i, "departamento"],
  [/\b(casa|vivienda)\b/i, "casa"],
  [/\bparcela\b/i, "parcela"],
  [/\blocal comercial\b/i, "local comercial"],
  [/\bbodega\b/i, "bodega"],
  [/\bestacionamiento\b/i, "estacionamiento"],
  [/\b(terreno|sitio eriazo|predio agr[ií]cola)\b/i, "terreno"],
  [/\btractocami[oó]n\b/i, "tractocamión"],
  [/\bcamioneta\b/i, "camioneta"],
  [/\bcami[oó]n\b/i, "camión"],
  [/\bstation wagon\b/i, "station wagon"],
  [/\bmotocicleta\b/i, "motocicleta"],
  [/\bfurg[oó]n\b/i, "furgón"],
  [/\bautom[oó]vil\b/i, "automóvil"],
];

/** Clasifica el bien: si menciona vehículo y no inmueble, es vehículo. */
export function clasificarBien(texto: string): TipoBien {
  const v = PALABRAS_VEHICULO.test(texto);
  const i = PALABRAS_INMUEBLE.test(texto);
  if (v && !i) return "vehiculo";
  if (i && !v) return "inmueble";
  if (v && i) {
    // Ambos: decide lo que aparece primero tras el verbo rematar.
    const desde = texto.search(/remat|subast/i);
    const resto = desde >= 0 ? texto.slice(desde) : texto;
    const pv = resto.search(PALABRAS_VEHICULO);
    const pi = resto.search(PALABRAS_INMUEBLE);
    if (pv >= 0 && (pi < 0 || pv < pi)) return "vehiculo";
    return "inmueble";
  }
  return "otro";
}

function buscarTribunal(t: string): string | undefined {
  const patrones = [
    /\b(\d{1,2}\s*[°ºª]?\s*(?:Juzgado|Tribunal)\s+(?:de\s+)?(?:Letras|Civil|del Trabajo|de Polic[ií]a Local|de Familia|de Cobranza)?[^,.;:]{0,60}?)(?=,|\.|;|:|\s+ubicad|\s+con domicilio|\s+en causa|\s+causa|\s+rol|\s+se\s|\s+remat|\s+subast|\s+ordena|\s+[–—-]\s)/i,
    /\b((?:Juzgado|Tribunal)\s+(?:de\s+)?(?:Letras|Civil|del Trabajo|de Polic[ií]a Local|de Familia|de Cobranza)[^,.;:]{0,60}?)(?=,|\.|;|:|\s+ubicad|\s+con domicilio|\s+en causa|\s+causa|\s+rol|\s+se\s|\s+remat|\s+subast|\s+ordena|\s+[–—-]\s)/i,
    /\b((?:Juez(?:a)?\s+)?[Pp]artidor(?:a)?\b[^,.;]{0,50})/,
    /\b([AÁ]rbitro[^,.;]{0,50})/i,
  ];
  for (const re of patrones) {
    const m = t.match(re);
    if (m) return enUnaLinea(m[1]).replace(/\s*[°º]\s*/, "° ");
  }
  return undefined;
}

function buscarRol(t: string): string | undefined {
  const conPrefijo = t.match(
    /\b([CVEAFIODP]\s?-\s?(?:\d{1,3}(?:\.\d{3})+|\d{1,6})\s?-\s?(?:19|20)\d{2})\b/,
  );
  if (conPrefijo) {
    return conPrefijo[1].replace(/[\s.]/g, "").toUpperCase();
  }
  const tras = t.match(
    /\brol\s*(?:n[°º.]?\s*|n[uú]mero\s*)?:?\s*([\d.]+-[\dkK]+-(?:19|20)\d{2})/i,
  );
  return tras?.[1];
}

/** Elige la fecha de la subasta entre todas las del texto. */
function buscarFechaRemate(t: string): FechaEnTexto | undefined {
  const fechas = fechasEnTexto(t);
  if (fechas.length === 0) return undefined;
  // La primera fecha que sigue (de cerca) a "remat…", "subasta" o "fecha".
  const claves = [...t.matchAll(/remat|subast|fecha de la|el d[ií]a/gi)].map(
    (m) => m.index!,
  );
  for (const f of fechas) {
    if (claves.some((k) => f.indice > k && f.indice - k < 120)) return f;
  }
  // Si no, la más tardía (las de inscripción y de resolución son anteriores).
  return [...fechas].sort((a, b) => b.iso.localeCompare(a.iso))[0];
}

function buscarHora(t: string, desde = 0): string | undefined {
  const re = /\b(\d{1,2})[:.](\d{2})\s*(?:hrs?\.?|horas|h\b)/gi;
  re.lastIndex = Math.max(0, desde);
  const m = re.exec(t) ??
    t.match(/\b(\d{1,2})[:.](\d{2})\s*(?:hrs?\.?|horas|h\b)/i);
  if (!m) return undefined;
  const h = Number(m[1]);
  if (h > 23) return undefined;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

function buscarMinimo(t: string): Monto | undefined {
  for (
    const m of t.matchAll(/m[ií]nimo|postura m[ií]nima|base de la subasta/gi)
  ) {
    const monto = parsearMonto(t.slice(m.index!, m.index! + 160));
    if (monto) return monto;
  }
  return undefined;
}

function buscarGarantia(t: string): number | undefined {
  for (const m of t.matchAll(/garant[ií]a|cauci[oó]n|vale vista/gi)) {
    const ventana = t.slice(Math.max(0, m.index! - 80), m.index! + 160);
    const pct = ventana.match(/(\d{1,2}(?:,\d+)?)\s*%/);
    if (pct) return Number(pct[1].replace(",", "."));
  }
  return undefined;
}

const FIN_LUGAR =
  /(?=,|;|\.\s|\s+regi[oó]n|\s+inscrit|\s+que\s|\s+de propiedad|\s+rol\b|\s+y\s+que|\s+cuyo|\s+deslinda)/i;

/**
 * Dirección y comuna del bien: el primer "ubicado en …" que no describe al
 * tribunal, y la "comuna de …" que le sigue.
 */
function buscarUbicacion(t: string): { direccion?: string; comuna?: string } {
  const re = /ubicad[oa]s?\s+en\s+/gi;
  let elegido: number | undefined;
  for (const m of t.matchAll(re)) {
    const antes = normalizar(t.slice(Math.max(0, m.index! - 70), m.index!));
    if (/juzgado|tribunal|secretaria|oficina/.test(antes)) continue;
    elegido = m.index! + m[0].length;
    break;
  }
  const comunaDe = (desde: number) => {
    const m = t.slice(desde, desde + 400).match(
      /comuna\s+(?:de\s+)?([A-ZÁÉÍÓÚÑa-záéíóúñü' ]{3,40}?)(?=,|;|\.|\s+regi[oó]n|\s+inscrit|\s+provincia|\s+que\s|\s+y\s|\s+de propiedad|\s+rol\b)/i,
    );
    return m ? enUnaLinea(m[1]) : undefined;
  };
  if (elegido !== undefined) {
    const resto = t.slice(elegido, elegido + 250);
    const corte = resto.search(/,?\s+comuna\b/i);
    const direccion = enUnaLinea(
      corte > 0 ? resto.slice(0, corte) : resto.split(FIN_LUGAR)[0],
    ).replace(/[,;.]$/, "");
    return {
      direccion: direccion.length > 3 ? direccion.slice(0, 160) : undefined,
      comuna: comunaDe(elegido) ??
        comunaEnTexto(t.slice(Math.max(0, elegido - 120), elegido + 250))
          ?.nombre,
    };
  }
  // Sin "ubicado en": la última "comuna de" (la primera suele ser del tribunal).
  const todas = [...t.matchAll(/comuna\s+de\s+/gi)];
  const ultima = todas.at(-1);
  return { comuna: ultima ? comunaDe(ultima.index!) : undefined };
}

function buscarRegion(t: string): string | undefined {
  const m = t.match(
    /regi[oó]n\s+(metropolitana|de(?:l)?\s+[A-ZÁÉÍÓÚÑa-záéíóúñ' ]{3,30}?)(?=,|;|\.|\s+inscrit|\s+que\s|\s+de propiedad)/i,
  );
  if (!m) return undefined;
  const r = enUnaLinea(m[1]);
  return regionOficial(r) ??
    (/^metropolitana$/i.test(r) ? "Región Metropolitana" : `Región ${r}`);
}

/**
 * Analiza un aviso. `titulo` es opcional: si la fuente le pone uno (como
 * "Remate de inmueble en Peñalolén"), ayuda a ubicar la comuna.
 */
export function analizarAviso(texto: string, titulo?: string): AvisoRemate {
  const t = enUnaLinea(texto);
  const tipo = clasificarBien(t);
  const fecha = buscarFechaRemate(t);
  const ubicacion = buscarUbicacion(t);
  // Nombre oficial si es una comuna conocida; si no, la del título.
  const comuna = ubicacion.comuna
    ? comunaOficial(ubicacion.comuna)?.nombre ?? ubicacion.comuna
    : titulo
    ? comunaEnTexto(titulo)?.nombre
    : undefined;
  const region = buscarRegion(t) ??
    (comuna ? regionDeComuna(comuna) : undefined);
  // El título suele decir qué es ("Remate de casa en…") cuando el texto no.
  const conTitulo = titulo ? `${titulo}. ${t}` : t;
  const bien = BIENES.find(([re]) => {
    const m = conTitulo.match(re);
    return m &&
      (tipo === "otro" ||
        (tipo === "vehiculo") === PALABRAS_VEHICULO.test(m[0]));
  })?.[1];
  const patente = t.match(
    /(?:placa patente(?: única)?|p\.?\s?p\.?\s?u\.?)\s*(?:n[°º.]?\s*)?:?\s*([A-Z]{2,4}[\s.-]?\d{2,4}(?:-[\dK])?)/i,
  )?.[1]?.toUpperCase();
  return {
    tribunal: buscarTribunal(t) ??
      (titulo ? buscarTribunal(titulo) : undefined),
    rol: buscarRol(t) ?? (titulo ? buscarRol(titulo) : undefined),
    fecha: fecha?.iso,
    hora: buscarHora(t, fecha?.indice),
    minimo: buscarMinimo(t),
    garantiaPct: buscarGarantia(t),
    tipo,
    bien,
    soloDerechos:
      /\bderechos\s+(?:sobre|en|de)\s+(?:el|la|los)?\s*(?:inmueble|propiedad|veh)/i
        .test(t) || /\bacciones y derechos\b/i.test(t),
    direccion: ubicacion.direccion,
    comuna,
    region,
    online: /videoconferencia|zoom|teams|plataforma digital|v[ií]a remota/i
      .test(t),
    patente: tipo === "vehiculo" ? patente : undefined,
  };
}
