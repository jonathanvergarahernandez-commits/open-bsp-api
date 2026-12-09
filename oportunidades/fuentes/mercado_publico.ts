/**
 * Licitaciones del Estado en Mercado Público (ChileCompra), por su API oficial.
 *
 * La API pide un "ticket" gratuito, que se solicita con ClaveÚnica en
 * https://api.mercadopublico.cl y llega por correo. Se pasa en la variable de
 * entorno MERCADOPUBLICO_TICKET.
 *
 * El listado de licitaciones activas trae solo código, nombre, estado y fecha
 * de cierre. Por eso primero se filtra por palabras clave en el nombre y luego
 * se pide el detalle (organismo, región, monto, descripción) de las que
 * coinciden. La API rechaza peticiones simultáneas con el mismo ticket, así que
 * los detalles se piden de a uno.
 */

import { type Descargador, descargar } from "../http.ts";
import { coincidencias, enUnaLinea, normalizar } from "../texto.ts";
import type { Filtro, Moneda, Oportunidad } from "../tipos.ts";

const BASE = "https://api.mercadopublico.cl/servicios/v1/publico";

export const ESTADOS: Record<number, string> = {
  5: "Publicada",
  6: "Cerrada",
  7: "Desierta",
  8: "Adjudicada",
  18: "Revocada",
  19: "Suspendida",
};

/** Tipos de licitación según monto (en UTM). */
export const TIPOS: Record<string, string> = {
  L1: "Licitación pública menor a 100 UTM",
  LE: "Licitación pública entre 100 y 1.000 UTM",
  LP: "Licitación pública entre 1.000 y 2.000 UTM",
  LQ: "Licitación pública entre 2.000 y 5.000 UTM",
  LR: "Licitación pública mayor a 5.000 UTM",
  E2: "Licitación privada menor a 100 UTM",
  CO: "Licitación privada entre 100 y 1.000 UTM",
  B2: "Licitación privada entre 1.000 y 2.000 UTM",
  H2: "Licitación privada entre 2.000 y 5.000 UTM",
  I2: "Licitación privada mayor a 5.000 UTM",
};

export interface ItemListado {
  CodigoExterno: string;
  Nombre: string;
  CodigoEstado: number;
  FechaCierre: string | null;
}

interface RespuestaApi<T> {
  Cantidad?: number;
  Listado?: T[];
  Codigo?: number;
  Mensaje?: string;
}

// deno-lint-ignore no-explicit-any
type Detalle = Record<string, any>;

export function urlFicha(codigo: string): string {
  return `https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion=${
    encodeURIComponent(codigo)
  }`;
}

function leerRespuesta<T>(texto: string): T[] {
  let datos: RespuestaApi<T>;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error("Mercado Público respondió algo que no es JSON");
  }
  if (!datos.Listado) {
    const msg = datos.Mensaje ?? "respuesta sin Listado";
    if (datos.Codigo === 203) {
      throw new Error(
        `Mercado Público: ${msg} Revisa MERCADOPUBLICO_TICKET (se pide gratis en https://api.mercadopublico.cl).`,
      );
    }
    throw new Error(`Mercado Público (código ${datos.Codigo}): ${msg}`);
  }
  return datos.Listado;
}

export class MercadoPublico {
  constructor(
    private ticket: string,
    private bajar: Descargador = descargar,
    private pausaMs = 400,
  ) {
    if (!ticket) {
      throw new Error(
        "Falta el ticket de Mercado Público: define MERCADOPUBLICO_TICKET (se pide gratis con ClaveÚnica en https://api.mercadopublico.cl).",
      );
    }
  }

  /** Licitaciones activas (estado Publicada), o las de una fecha (ddmmaaaa). */
  async listar(opciones: { fecha?: string; estado?: string } = {}) {
    const p = new URLSearchParams({ ticket: this.ticket });
    if (opciones.fecha) p.set("fecha", opciones.fecha);
    p.set("estado", opciones.estado ?? (opciones.fecha ? "todos" : "activas"));
    const texto = await this.bajar(`${BASE}/licitaciones.json?${p}`, {
      tiempoMs: 60_000,
    });
    return leerRespuesta<ItemListado>(texto);
  }

  async detalle(codigo: string): Promise<Detalle | undefined> {
    const p = new URLSearchParams({ codigo, ticket: this.ticket });
    const texto = await this.bajar(`${BASE}/licitaciones.json?${p}`);
    return leerRespuesta<Detalle>(texto)[0];
  }

  /**
   * Busca licitaciones activas. `maxDetalles` limita cuántas fichas se piden
   * (cada una es una llamada a la API).
   */
  async buscar(
    filtro: Filtro = {},
    opciones: { maxDetalles?: number } = {},
  ): Promise<Oportunidad[]> {
    const maxDetalles = opciones.maxDetalles ?? 25;
    const palabras = filtro.palabras ?? [];
    const excluir = filtro.excluir ?? [];
    const listado = await this.listar();

    const candidatos = listado
      .map((it) => ({
        it,
        hits: palabras.length ? coincidencias(it.Nombre, palabras) : [],
      }))
      .filter(({ it, hits }) =>
        (palabras.length === 0 || hits.length > 0) &&
        coincidencias(it.Nombre, excluir).length === 0
      )
      .filter(({ it }) => dentroDeFechas(it.FechaCierre, filtro))
      .sort((a, b) =>
        b.hits.length - a.hits.length ||
        (a.it.FechaCierre ?? "").localeCompare(b.it.FechaCierre ?? "")
      );

    const out: Oportunidad[] = [];
    for (const { it, hits } of candidatos.slice(0, maxDetalles)) {
      let det: Detalle | undefined;
      try {
        det = await this.detalle(it.CodigoExterno);
      } catch {
        det = undefined; // Se muestra igual, con lo que trae el listado.
      }
      out.push(aOportunidad(it, det, hits));
      if (this.pausaMs) await new Promise((r) => setTimeout(r, this.pausaMs));
    }
    return out;
  }
}

function nombreComprador(c: Detalle): string | undefined {
  const org = c.NombreOrganismo ? enUnaLinea(c.NombreOrganismo) : "";
  const unidad = c.NombreUnidad ? enUnaLinea(c.NombreUnidad) : "";
  if (!org) return unidad || undefined;
  const repetida = !unidad ||
    normalizar(org).includes(normalizar(unidad)) ||
    normalizar(unidad).includes(normalizar(org));
  return repetida ? org : `${org} — ${unidad}`;
}

function dentroDeFechas(fecha: string | null, filtro: Filtro): boolean {
  if (!fecha) return true;
  const dia = fecha.slice(0, 10);
  if (filtro.desde && dia < filtro.desde) return false;
  if (filtro.hasta && dia > filtro.hasta) return false;
  return true;
}

export function aOportunidad(
  it: ItemListado,
  det?: Detalle,
  hits: string[] = [],
): Oportunidad {
  const comprador = det?.Comprador ?? {};
  const fechas = det?.Fechas ?? {};
  const monto = typeof det?.MontoEstimado === "number" && det.MontoEstimado > 0
    ? {
      valor: det.MontoEstimado,
      moneda: (det.Moneda ?? "CLP") as Moneda,
    }
    : undefined;
  const items = (det?.Items?.Listado ?? []) as Detalle[];
  return {
    id: it.CodigoExterno,
    categoria: "licitacion",
    subtipo: det?.Tipo ?? it.CodigoExterno.split("-").pop()?.slice(0, 2),
    titulo: enUnaLinea(it.Nombre),
    descripcion: det?.Descripcion ? enUnaLinea(det.Descripcion) : undefined,
    institucion: nombreComprador(comprador),
    monto,
    region: comprador.RegionUnidad?.trim() || undefined,
    comuna: comprador.ComunaUnidad?.trim() || undefined,
    fecha: fechas.FechaCierre ?? it.FechaCierre ?? undefined,
    fechaInicio: fechas.FechaPublicacion ?? undefined,
    estado: det?.Estado ?? ESTADOS[it.CodigoEstado] ??
      String(it.CodigoEstado),
    url: urlFicha(it.CodigoExterno),
    fuente: "Mercado Público",
    coincidencias: hits,
    detalles: det
      ? {
        tipo: TIPOS[det.Tipo] ?? det.Tipo,
        visibleMonto: det.VisibilidadMonto === 1,
        duracionContrato: det.TiempoDuracionContrato,
        fechaAdjudicacion: fechas.FechaEstimadaAdjudicacion ??
          fechas.FechaAdjudicacion,
        fechaVisitaTerreno: fechas.FechaVisitaTerreno,
        subcontratacion: det.SubContratacion === "1",
        reclamosDelOrganismo: det.CantidadReclamos,
        rubros: [...new Set(items.map((i) => i.Categoria).filter(Boolean))],
        productos: items.map((i) => i.NombreProducto).filter(Boolean),
      }
      : undefined,
  };
}
