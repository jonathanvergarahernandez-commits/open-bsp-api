/** Utilidades de texto para páginas y avisos chilenos. */

import type { Moneda, Monto } from "./tipos.ts";

const ENTIDADES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  ntilde: "ñ",
  Ntilde: "Ñ",
  uuml: "ü",
  deg: "°",
  ordm: "º",
  ordf: "ª",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
};

/** Decodifica entidades HTML (&#243;, &#xF3;, &oacute;…). */
export function decodificarEntidades(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X"
        ? parseInt(e.slice(2), 16)
        : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTIDADES[e] ?? m;
  });
}

/** Quita etiquetas HTML, decodifica entidades y colapsa espacios. */
export function htmlATexto(html: string): string {
  const sinBloques = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n");
  return decodificarEntidades(sinBloques.replace(/<[^>]+>/g, " "))
    .replace(/[ \t ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Una sola línea, sin saltos. */
export function enUnaLinea(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Minúsculas y sin tildes, para comparar. */
export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Las palabras de `palabras` que aparecen en `texto`. */
export function coincidencias(texto: string, palabras: string[]): string[] {
  const t = normalizar(texto);
  return palabras.filter((p) => {
    const n = normalizar(p);
    return n.length > 0 && t.includes(n);
  });
}

/** "1.437" → 1437; "10.467.650" → 10467650; "1.655,5" → 1655.5. */
export function parsearNumeroCL(s: string): number | undefined {
  const limpio = s.trim().replace(/[.\s]/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(limpio)) return undefined;
  return Number(limpio);
}

/**
 * Lee un monto escrito a la chilena: "UF 1.437", "1.655 UF",
 * "$10.467.650", "Hasta $40.000.000", "3.000 UTM".
 */
export function parsearMonto(texto: string): Monto | undefined {
  const t = texto.replace(/ /g, " ");
  const patrones: [RegExp, Moneda][] = [
    [
      /(?:U\.?\s?F\.?)\s*:?\s*(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:,\d+)?)/i,
      "UF",
    ],
    [
      /(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:,\d+)?)\s*(?:U\.?F\.?\b|unidades de fomento)/i,
      "UF",
    ],
    [/(?:UTM)\s*(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+)/i, "UTM"],
    [/(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+)\s*UTM\b/i, "UTM"],
    [/(?:US\$|USD)\s*(\d{1,3}(?:[.,]\d{3})*|\d+)/i, "USD"],
    [/\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+)/, "CLP"],
  ];
  for (const [re, moneda] of patrones) {
    const m = t.match(re);
    if (!m) continue;
    const valor = parsearNumeroCL(m[1]);
    if (valor !== undefined && valor > 0) {
      return { valor, moneda, texto: m[0].trim() };
    }
  }
  return undefined;
}

const MESES: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

function iso(a: number, m: number, d: number): string | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31 || a < 1990 || a > 2100) {
    return undefined;
  }
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Una fecha encontrada dentro de un texto, con su posición. */
export interface FechaEnTexto {
  iso: string;
  indice: number;
  texto: string;
}

/**
 * Todas las fechas de un texto: "18 de diciembre de 2026", "02 de Mayo del
 * 2024", "17-11-2026", "13/06/2024".
 */
export function fechasEnTexto(texto: string): FechaEnTexto[] {
  const out: FechaEnTexto[] = [];
  const largo =
    /(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:de(?:l)?\s+)?(?:a[ñn]o\s+)?(\d{4})/gi;
  for (const m of texto.matchAll(largo)) {
    const f = iso(Number(m[3]), MESES[m[2].toLowerCase()], Number(m[1]));
    if (f) out.push({ iso: f, indice: m.index!, texto: m[0] });
  }
  const corto = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/g;
  for (const m of texto.matchAll(corto)) {
    const f = iso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (f) out.push({ iso: f, indice: m.index!, texto: m[0] });
  }
  return out.sort((a, b) => a.indice - b.indice);
}

/** La primera fecha de un texto, en ISO. */
export function parsearFecha(texto: string): string | undefined {
  return fechasEnTexto(texto)[0]?.iso;
}

/** Hoy en Chile, AAAA-MM-DD. */
export function hoyChile(ahora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/** Formatea un monto para mostrarlo: "UF 1.437", "$30.000.000". */
export function formatearMonto(m?: Monto): string {
  if (!m) return "";
  const n = m.valor.toLocaleString("es-CL", { maximumFractionDigits: 2 });
  if (m.moneda === "CLP") return `$${n}`;
  return `${m.moneda} ${n}`;
}
