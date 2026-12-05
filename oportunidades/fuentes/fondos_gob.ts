/**
 * Fondos concursables del Estado publicados en fondos.gob.cl (portal único de
 * fondos de la Segegob: Corfo, Sercotec, Fosis, ministerios, gobiernos
 * regionales…). La búsqueda vacía devuelve todo el catálogo (~450 fichas),
 * cada una con estado, alcance, institución, beneficiarios, fechas y monto.
 */

import { type Descargador, descargar } from "../http.ts";
import {
  enUnaLinea,
  htmlATexto,
  parsearFecha,
  parsearMonto,
} from "../texto.ts";
import type { Oportunidad } from "../tipos.ts";

const BASE = "https://fondos.gob.cl";

/** Siglas cortas para las instituciones más consultadas. */
const SIGLAS: [RegExp, string][] = [
  [/CORFO/i, "corfo"],
  [/Sercotec|Cooperaci[oó]n T[eé]cnica/i, "sercotec"],
  [/FOSIS|Solidaridad e Inversi[oó]n Social/i, "fosis"],
  [/\bINDAP\b|Desarrollo Agropecuario/, "indap"],
  [/ProChile|Promoci[oó]n de Exportaciones/i, "prochile"],
  [/\bANID\b|Agencia Nacional de Investigaci/, "anid"],
  [/\bFIA\b|Innovaci[oó]n Agraria/, "fia"],
  [/Gobierno Regional/i, "gore"],
];

export function parsearFondos(html: string): Oportunidad[] {
  const out: Oportunidad[] = [];
  const tarjetas = html.split(/<div class="col-md-6 col-lg-3">/).slice(1);
  for (const t of tarjetas) {
    const href = t.match(/<a href="(\/ficha\/[^"]+)"/)?.[1];
    if (!href) continue;
    const estado = enUnaLinea(
      htmlATexto(
        t.match(/<span class="badge[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? "",
      ),
    );
    const alcance = enUnaLinea(
      htmlATexto(t.match(/bi-geo-alt[^>]*><\/i>([\s\S]*?)<\/span>/)?.[1] ?? ""),
    );
    const institucion = enUnaLinea(
      htmlATexto(t.match(/<small[^>]*>([\s\S]*?)<\/small>/)?.[1] ?? ""),
    );
    const titulo = enUnaLinea(
      htmlATexto(t.match(/<h6[^>]*>([\s\S]*?)<\/h6>/)?.[1] ?? ""),
    );
    const campo = (nombre: string) =>
      enUnaLinea(htmlATexto(
        t.match(
          new RegExp(`${nombre}:\\s*<\\/b><\\/span>\\s*<p>([\\s\\S]*?)<\\/p>`),
        )
          ?.[1] ?? "",
      ));
    const beneficiarios = campo("Beneficiarios/as");
    const fechas = campo("Fechas");
    const montos = campo("Montos");
    const inicio = parsearFecha(fechas.match(/Inicio:\s*([\d/]+)/)?.[1] ?? "");
    const fin = parsearFecha(fechas.match(/Fin:\s*([\d/]+)/)?.[1] ?? "");
    const sigla = SIGLAS.find(([re]) => re.test(institucion))?.[1] ??
      href.split("/")[2];

    out.push({
      id: href.replace(/^\/ficha\/|\/$/g, ""),
      categoria: "fondo",
      subtipo: sigla,
      titulo,
      descripcion: beneficiarios
        ? `Beneficiarios: ${beneficiarios}`
        : undefined,
      institucion,
      monto: parsearMonto(montos),
      region: alcance || undefined,
      fecha: fin,
      fechaInicio: inicio,
      estado,
      url: BASE + href,
      fuente: "fondos.gob.cl",
      detalles: { beneficiarios, alcance, montoTexto: montos },
    });
  }
  return out;
}

/** Normaliza el estado: abierto, cerrado o por abrir. */
export function estadoFondo(
  o: Oportunidad,
): "abierto" | "cerrado" | "por abrir" {
  const e = (o.estado ?? "").toLowerCase();
  if (e.includes("abierto") && !e.includes("por")) return "abierto";
  if (e.includes("cerrado")) return "cerrado";
  return "por abrir";
}

export async function buscarFondosGob(
  bajar: Descargador = descargar,
): Promise<Oportunidad[]> {
  const html = await bajar(`${BASE}/searchernew/`, {
    metodo: "POST",
    cuerpo: "",
    tipo: "application/x-www-form-urlencoded",
    tiempoMs: 60_000,
  });
  return parsearFondos(html);
}
