/** Presentación de resultados: texto para la terminal, Markdown y CSV. */

import type { Busqueda } from "./motor.ts";
import { formatearMonto } from "./texto.ts";
import type { Categoria, Oportunidad } from "./tipos.ts";

export const NOMBRES: Record<Categoria, string> = {
  remate: "Remates judiciales",
  licitacion: "Licitaciones del Estado",
  fondo: "Fondos y subsidios",
};

const ETIQUETA_FECHA: Record<Categoria, string> = {
  remate: "Remate",
  licitacion: "Cierra",
  fondo: "Cierra",
};

function fechaCorta(iso?: string): string {
  if (!iso) return "";
  const [a, m, d] = iso.slice(0, 10).split("-");
  const hora = iso.length > 10 ? ` ${iso.slice(11, 16)}` : "";
  return `${d}-${m}-${a}${hora}`;
}

function lugar(o: Oportunidad): string {
  return [o.direccion, o.comuna, o.region].filter(Boolean).join(", ");
}

function lineasDe(o: Oportunidad): string[] {
  const c = o.categoria;
  const hora = o.detalles?.hora ? ` ${o.detalles.hora}` : "";
  const lineas = [
    `• ${o.titulo}`,
    [
      o.fecha ? `${ETIQUETA_FECHA[c]}: ${fechaCorta(o.fecha)}${hora}` : "",
      o.monto
        ? `${c === "remate" ? "Mínimo" : c === "fondo" ? "Hasta" : "Monto"}: ${
          formatearMonto(o.monto)
        }`
        : "",
      o.estado ?? "",
    ].filter(Boolean).join(" · "),
  ];
  if (o.institucion) lineas.push(o.institucion);
  if (lugar(o)) lineas.push(lugar(o));
  if (o.coincidencias?.length) {
    lineas.push(`Coincide con: ${o.coincidencias.join(", ")}`);
  }
  lineas.push(o.url);
  return lineas;
}

export function aTexto(busquedas: Busqueda[]): string {
  const out: string[] = [];
  for (const b of busquedas) {
    out.push(
      `\n== ${
        NOMBRES[b.categoria]
      }: ${b.oportunidades.length} resultados (de ${b.revisadas} revisados) ==`,
    );
    for (const e of b.errores) out.push(`! ${e.fuente}: ${e.error}`);
    for (const o of b.oportunidades) {
      const [primera, ...resto] = lineasDe(o);
      out.push(primera, ...resto.map((l) => `  ${l}`), "");
    }
  }
  return out.join("\n");
}

function celda(s: unknown): string {
  return String(s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

export function aMarkdown(busquedas: Busqueda[], titulo?: string): string {
  const out: string[] = [];
  if (titulo) out.push(`# ${titulo}`, "");
  for (const b of busquedas) {
    out.push(`## ${NOMBRES[b.categoria]} (${b.oportunidades.length})`, "");
    for (const e of b.errores) out.push(`> ⚠️ ${e.fuente}: ${e.error}`, "");
    if (b.oportunidades.length === 0) {
      out.push("Sin resultados con estos filtros.", "");
      continue;
    }
    out.push(
      `| ${ETIQUETA_FECHA[b.categoria]} | Qué | Monto | Dónde | Quién | Link |`,
      "|---|---|---|---|---|---|",
    );
    for (const o of b.oportunidades) {
      out.push(
        `| ${celda(fechaCorta(o.fecha))} | ${celda(o.titulo)} | ${
          celda(formatearMonto(o.monto))
        } | ${celda(lugar(o))} | ${celda(o.institucion)} | [ver](${o.url}) |`,
      );
    }
    out.push("");
  }
  return out.join("\n");
}

export function aCSV(busquedas: Busqueda[]): string {
  const cols = [
    "categoria",
    "subtipo",
    "fecha",
    "titulo",
    "monto",
    "moneda",
    "region",
    "comuna",
    "direccion",
    "institucion",
    "estado",
    "fuente",
    "url",
  ] as const;
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const filas = busquedas.flatMap((b) => b.oportunidades).map((o) =>
    cols.map((c) => {
      if (c === "monto") return esc(o.monto?.valor);
      if (c === "moneda") return esc(o.monto?.moneda);
      return esc(o[c]);
    }).join(",")
  );
  return [cols.join(","), ...filas].join("\n") + "\n";
}
