/**
 * El motor: consulta las fuentes de cada categoría en paralelo, normaliza,
 * filtra y ordena. Una fuente que falla no tumba la búsqueda: su error se
 * informa junto a los resultados de las demás.
 */

import { comunaOficial, regionOficial } from "./comunas.ts";
import { buscarDiarioConstitucional } from "./fuentes/diario_constitucional.ts";
import { buscarFondosGob, estadoFondo } from "./fuentes/fondos_gob.ts";
import { MercadoPublico } from "./fuentes/mercado_publico.ts";
import { buscarSercotec } from "./fuentes/sercotec.ts";
import { type Descargador, descargar } from "./http.ts";
import { coincidencias, hoyChile, normalizar } from "./texto.ts";
import type {
  Categoria,
  Filtro,
  Monto,
  Oportunidad,
  ResultadoFuente,
} from "./tipos.ts";

/** Valor aproximado de la UF y la UTM en pesos, para comparar montos. */
export interface Conversion {
  uf: number;
  utm: number;
}

function variable(nombre: string): string | undefined {
  try {
    return Deno.env.get(nombre);
  } catch {
    return undefined; // Sin permiso de leer el entorno.
  }
}

/** Por defecto UF ≈ $40.000 y UTM ≈ $70.000; ajústalos con VALOR_UF y VALOR_UTM. */
export function conversionPorDefecto(): Conversion {
  return {
    uf: Number(variable("VALOR_UF") ?? 40_000),
    utm: Number(variable("VALOR_UTM") ?? 70_000),
  };
}

export function enPesos(m: Monto, c: Conversion): number | undefined {
  switch (m.moneda) {
    case "CLP":
      return m.valor;
    case "UF":
      return m.valor * c.uf;
    case "UTM":
      return m.valor * c.utm;
    default:
      return undefined;
  }
}

function montoFiltroEnPesos(
  valor: number,
  filtro: Filtro,
  c: Conversion,
): number {
  return enPesos({ valor, moneda: filtro.moneda ?? "CLP" }, c) ?? valor;
}

/** ¿La oportunidad sigue vigente (se puede postular, ofertar o asistir)? */
export function vigente(o: Oportunidad, hoy = hoyChile()): boolean {
  if (o.categoria === "fondo") {
    if (estadoFondo(o) === "cerrado") return false;
    return !o.fecha || o.fecha >= hoy;
  }
  if (o.fecha) return o.fecha.slice(0, 10) >= hoy;
  // Remate sin fecha reconocida: se considera vigente si el aviso es reciente
  // (los avisos salen entre 15 días y un par de meses antes de la subasta).
  if (o.categoria === "remate" && o.fechaInicio) {
    return o.fechaInicio >= sumarDias(hoy, -45);
  }
  return true;
}

function sumarDias(isoDia: string, dias: number): string {
  const d = new Date(`${isoDia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Aplica un filtro y calcula el puntaje de relevancia. */
export function filtrar(
  ops: Oportunidad[],
  filtro: Filtro = {},
  conversion: Conversion = conversionPorDefecto(),
  hoy = hoyChile(),
): Oportunidad[] {
  const palabras = filtro.palabras ?? [];
  const excluir = filtro.excluir ?? [];
  const region = filtro.region
    ? regionOficial(filtro.region) ?? filtro.region
    : undefined;
  const comuna = filtro.comuna
    ? comunaOficial(filtro.comuna)?.nombre ?? filtro.comuna
    : undefined;
  const soloVigentes = filtro.soloVigentes ?? true;

  const out: Oportunidad[] = [];
  for (const o of ops) {
    const texto = [o.titulo, o.descripcion, o.institucion, o.direccion]
      .concat((o.detalles?.rubros as string[] | undefined) ?? [])
      .filter(Boolean).join(" ");

    if (soloVigentes && !vigente(o, hoy)) continue;
    if (excluir.length && coincidencias(texto, excluir).length) continue;
    const hits = palabras.length ? coincidencias(texto, palabras) : [];
    if (palabras.length && hits.length === 0) continue;
    if (
      filtro.subtipo &&
      normalizar(o.subtipo ?? "") !== normalizar(filtro.subtipo)
    ) {
      continue;
    }
    if (comuna && normalizar(o.comuna ?? "") !== normalizar(comuna)) continue;
    if (region && !coincideRegion(o, region)) continue;

    const fecha = o.fecha?.slice(0, 10);
    if (filtro.desde && fecha && fecha < filtro.desde) continue;
    if (filtro.hasta && fecha && fecha > filtro.hasta) continue;

    if (filtro.montoMin !== undefined || filtro.montoMax !== undefined) {
      const pesos = o.monto ? enPesos(o.monto, conversion) : undefined;
      if (pesos === undefined) continue; // Sin monto no se puede comparar.
      if (
        filtro.montoMin !== undefined &&
        pesos < montoFiltroEnPesos(filtro.montoMin, filtro, conversion)
      ) continue;
      if (
        filtro.montoMax !== undefined &&
        pesos > montoFiltroEnPesos(filtro.montoMax, filtro, conversion)
      ) continue;
    }

    const enTitulo = palabras.length ? coincidencias(o.titulo, palabras) : [];
    out.push({
      ...o,
      coincidencias: [...new Set([...(o.coincidencias ?? []), ...hits])],
      puntaje: hits.length + 2 * enTitulo.length,
    });
  }

  out.sort((a, b) =>
    (b.puntaje ?? 0) - (a.puntaje ?? 0) ||
    (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999")
  );
  return filtro.limite ? out.slice(0, filtro.limite) : out;
}

function coincideRegion(o: Oportunidad, region: string): boolean {
  if (!o.region) return false;
  // Los fondos nacionales (o internacionales) sirven en cualquier región. Los
  // de alcance "Regional" sin región indicada no se pueden ubicar: quedan fuera.
  if (o.categoria === "fondo" && /^(inter)?nacional$/i.test(o.region.trim())) {
    return true;
  }
  const a = normalizar(regionOficial(o.region) ?? o.region);
  const b = normalizar(region);
  return a === b || a.includes(b) || b.includes(a);
}

export interface OpcionesMotor {
  bajar?: Descargador;
  /** Ticket de la API de Mercado Público (por defecto MERCADOPUBLICO_TICKET). */
  ticketMercadoPublico?: string;
  /** Cuántas fichas de licitación pedir en detalle. */
  maxDetallesLicitaciones?: number;
  /** Páginas de avisos de remate a leer. */
  paginasRemates?: number;
  conversion?: Conversion;
}

/** Descarga lo crudo de una categoría, sin filtrar. */
export async function consultar(
  categoria: Categoria,
  filtro: Filtro,
  opciones: OpcionesMotor = {},
): Promise<ResultadoFuente[]> {
  const bajar = opciones.bajar ?? descargar;
  const tareas: [string, () => Promise<Oportunidad[]>][] = [];

  if (categoria === "remate") {
    tareas.push([
      "Diario Constitucional",
      () => buscarDiarioConstitucional(bajar, opciones.paginasRemates ?? 3),
    ]);
  }
  if (categoria === "licitacion") {
    tareas.push(["Mercado Público", () => {
      const ticket = opciones.ticketMercadoPublico ??
        variable("MERCADOPUBLICO_TICKET") ?? "";
      return new MercadoPublico(ticket, bajar).buscar(filtro, {
        maxDetalles: opciones.maxDetallesLicitaciones,
      });
    }]);
  }
  if (categoria === "fondo") {
    tareas.push(["fondos.gob.cl", () => buscarFondosGob(bajar)]);
    tareas.push(["Sercotec", () => buscarSercotec(bajar)]);
  }

  const resultados = await Promise.allSettled(tareas.map(([, f]) => f()));
  return resultados.map((r, i) => ({
    fuente: tareas[i][0],
    oportunidades: r.status === "fulfilled" ? r.value : [],
    error: r.status === "rejected"
      ? (r.reason instanceof Error ? r.reason.message : String(r.reason))
      : undefined,
  }));
}

export interface Busqueda {
  categoria: Categoria;
  oportunidades: Oportunidad[];
  errores: { fuente: string; error: string }[];
  /** Cuántas se leyeron de las fuentes, antes de filtrar. */
  revisadas: number;
}

/** Consulta las fuentes de una categoría y filtra. */
export async function buscar(
  categoria: Categoria,
  filtro: Filtro = {},
  opciones: OpcionesMotor = {},
): Promise<Busqueda> {
  const porFuente = await consultar(categoria, filtro, opciones);
  const todas = porFuente.flatMap((r) => r.oportunidades);
  return {
    categoria,
    oportunidades: filtrar(todas, filtro, opciones.conversion),
    errores: porFuente.filter((r) => r.error).map((r) => ({
      fuente: r.fuente,
      error: r.error!,
    })),
    revisadas: todas.length,
  };
}

/** Un perfil guarda los filtros de cada categoría (ver perfil.ejemplo.json). */
export interface Perfil {
  nombre?: string;
  remates?: Filtro & { activo?: boolean };
  licitaciones?: Filtro & { activo?: boolean };
  fondos?: Filtro & { activo?: boolean };
}

/** Corre todas las categorías activas de un perfil. */
export async function buscarConPerfil(
  perfil: Perfil,
  opciones: OpcionesMotor = {},
): Promise<Busqueda[]> {
  const pares: [Categoria, (Filtro & { activo?: boolean }) | undefined][] = [
    ["remate", perfil.remates],
    ["licitacion", perfil.licitaciones],
    ["fondo", perfil.fondos],
  ];
  return await Promise.all(
    pares
      .filter(([, f]) => f && f.activo !== false)
      .map(([c, f]) => buscar(c, f, opciones)),
  );
}
