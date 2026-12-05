/**
 * Convocatorias abiertas de Sercotec (Capital Semilla Emprende, Capital Abeja
 * Emprende, Crece, Mejora Negocios, Digitaliza tu Almacén…), desde el widget
 * de "Postulaciones abiertas" que usa sercotec.cl. Solo lista lo que está
 * abierto ahora, con fechas de inicio y cierre y la región.
 */

import { type Descargador, descargar } from "../http.ts";
import { enUnaLinea, htmlATexto, parsearFecha } from "../texto.ts";
import type { Oportunidad } from "../tipos.ts";

const BASE = "https://sctwebwidgets.sercotec.cl";

/** Programas de Sercotec y su página oficial (para el catálogo). */
export const PROGRAMAS_SERCOTEC = [
  {
    nombre: "Capital Semilla Emprende",
    para: "Personas sin inicio de actividades en primera categoría",
    url: "https://www.sercotec.cl/capital-semilla-emprende",
  },
  {
    nombre: "Capital Abeja Emprende",
    para: "Mujeres sin inicio de actividades en primera categoría",
    url: "https://www.sercotec.cl/capital-abeja-emprende",
  },
  {
    nombre: "Capital Pioneras",
    para: "Mujeres que emprenden en rubros masculinizados",
    url: "https://www.sercotec.cl/capital-pioneras",
  },
  {
    nombre: "Capital Semilla Modo Empleo",
    para: "Personas en segmentos afectados por el desempleo",
    url: "https://www.sercotec.cl/capital-semilla-modo-empleo",
  },
  {
    nombre: "Crece",
    para: "Micro y pequeñas empresas formalizadas",
    url: "https://www.sercotec.cl/crece",
  },
  {
    nombre: "Crece Sostenible",
    para: "Mipymes con prácticas productivas sostenibles",
    url: "https://www.sercotec.cl/crece-sostenible",
  },
  {
    nombre: "MejoraNegocios",
    para: "Mipymes que necesitan asesoría técnica",
    url: "https://www.sercotec.cl/mejora-negocios",
  },
  {
    nombre: "Digitaliza tu Almacén",
    para: "Almacenes y negocios de barrio",
    url: "https://www.sercotec.cl/digitaliza-tu-almacen",
  },
];

export function parsearConvocatorias(html: string): {
  oportunidades: Oportunidad[];
  siguiente?: string;
} {
  const oportunidades: Oportunidad[] = [];
  const bloques = html.split(/<div class="box-item-postulaciones/).slice(1);
  for (const b of bloques) {
    const link = b.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const url = link[1];
    const titulo = enUnaLinea(htmlATexto(link[2]));
    const chip = enUnaLinea(
      htmlATexto(
        b.match(/class="chips-main[^"]*">([\s\S]*?)<\/span>\s*<\/span>/)?.[1] ??
          "",
      ),
    ).replace(/^●\s*/, "");
    const inicioTxt = enUnaLinea(
      htmlATexto(
        b.match(/<strong>Inicio:<\/strong>([\s\S]*?)<\/p>/)?.[1] ?? "",
      ),
    );
    const cierreTxt = enUnaLinea(
      htmlATexto(
        b.match(/<strong>Cierre:<\/strong>([\s\S]*?)<\/p>/)?.[1] ?? "",
      ),
    );
    const region = enUnaLinea(htmlATexto(
      b.match(/location_on<\/span>\s*<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "",
    ));
    const slug = url.replace(/\/$/, "").split("/").pop() ?? titulo;
    oportunidades.push({
      id: `sercotec/${slug}`,
      categoria: "fondo",
      subtipo: "sercotec",
      titulo,
      institucion: "Servicio de Cooperación Técnica - Sercotec",
      region: region || undefined,
      fecha: parsearFecha(cierreTxt),
      fechaInicio: parsearFecha(inicioTxt),
      estado: chip ? `ABIERTO (${chip})` : "ABIERTO",
      url,
      fuente: "Sercotec",
      detalles: { inicio: inicioTxt, cierre: cierreTxt },
    });
  }
  const siguiente = html.match(
    /class="[^"]*js-cargar-mas[^"]*"[^>]*data-ajax-url="([^"]+)"/,
  )?.[1] ?? html.match(
    /data-ajax-url="([^"]+)"[^>]*class="[^"]*js-cargar-mas/,
  )?.[1];
  return { oportunidades, siguiente };
}

export async function buscarSercotec(
  bajar: Descargador = descargar,
  maxPaginas = 10,
): Promise<Oportunidad[]> {
  const out: Oportunidad[] = [];
  let url: string | undefined = `${BASE}/Convocatorias`;
  for (let i = 0; url && i < maxPaginas; i++) {
    const html = await bajar(url);
    const { oportunidades, siguiente } = parsearConvocatorias(html);
    out.push(...oportunidades);
    url = siguiente
      ? new URL(siguiente.replace(/&amp;/g, "&"), BASE).toString()
      : undefined;
  }
  return out;
}
