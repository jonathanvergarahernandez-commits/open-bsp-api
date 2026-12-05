#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read --allow-write
/**
 * Buscador de oportunidades en Chile desde la terminal.
 *
 *   deno task buscar remates --comuna "La Florida" --max 3000 --moneda UF
 *   deno task buscar remates --tipo vehiculo
 *   deno task buscar licitaciones --palabras "software,desarrollo web" --region Metropolitana
 *   deno task buscar fondos --palabras "emprend,capital semilla" --region Valparaíso
 *   deno task buscar perfil perfil.json --formato md --salida reporte.md
 *   echo "texto del aviso…" | deno task buscar aviso
 */

import { parseArgs } from "@std/cli/parse-args";
import {
  buscar,
  buscarConPerfil,
  type Busqueda,
  type Perfil,
} from "./motor.ts";
import { analizarAviso } from "./remates.ts";
import { aCSV, aMarkdown, aTexto } from "./salida.ts";
import type { Categoria, Filtro, Moneda } from "./tipos.ts";

const AYUDA = `Uso: deno task buscar <comando> [opciones]

Comandos:
  remates        Remates judiciales de casas, departamentos, terrenos y vehículos
  licitaciones   Licitaciones abiertas en Mercado Público (requiere MERCADOPUBLICO_TICKET)
  fondos         Fondos concursables y subsidios abiertos (Sercotec, Corfo, Fosis…)
  perfil <json>  Corre las tres búsquedas con los filtros de un archivo de perfil
  aviso          Analiza el texto de un aviso de remate (por --texto o entrada estándar)

Filtros:
  --palabras "a,b"   Debe aparecer al menos una (sin importar tildes)
  --excluir "a,b"    Descarta si aparece alguna
  --region R         Ej.: Metropolitana, Valparaíso, Biobío
  --comuna C         Ej.: "La Florida"
  --min N --max N    Monto mínimo/máximo
  --moneda M         Moneda de --min/--max: CLP (por defecto), UF o UTM
  --desde F --hasta F  Rango de la fecha clave (AAAA-MM-DD)
  --tipo T           remates: inmueble | vehiculo; fondos: corfo | sercotec | fosis…
  --todos            Incluye lo cerrado o ya pasado
  --limite N         Máximo de resultados por categoría

Salida:
  --formato F        texto (por defecto) | json | md | csv
  --salida ARCHIVO   Escribe a un archivo en vez de la pantalla

Fuentes:
  --detalles N       Licitaciones: cuántas fichas pedir en detalle (25)
  --paginas N        Remates: páginas de avisos a leer (3)
`;

function lista(v: unknown): string[] | undefined {
  if (v === undefined || v === "") return undefined;
  return String(v).split(",").map((s) => s.trim()).filter(Boolean);
}

function numero(v: unknown): number | undefined {
  if (v === undefined || v === "") return undefined;
  const n = Number(String(v).replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) throw new Error(`No es un número: ${v}`);
  return n;
}

async function leerEntrada(): Promise<string> {
  const partes: Uint8Array[] = [];
  for await (const p of Deno.stdin.readable) partes.push(p);
  const total = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) {
    total.set(p, i);
    i += p.length;
  }
  return new TextDecoder().decode(total);
}

const CATEGORIAS: Record<string, Categoria> = {
  remates: "remate",
  remate: "remate",
  licitaciones: "licitacion",
  licitacion: "licitacion",
  fondos: "fondo",
  fondo: "fondo",
  subsidios: "fondo",
};

async function main() {
  const args = parseArgs(Deno.args, {
    string: [
      "palabras",
      "excluir",
      "region",
      "comuna",
      "min",
      "max",
      "moneda",
      "desde",
      "hasta",
      "tipo",
      "limite",
      "formato",
      "salida",
      "detalles",
      "paginas",
      "texto",
    ],
    boolean: ["todos", "ayuda", "help"],
    alias: { h: "help" },
  });
  const [comando, ...resto] = args._.map(String);
  if (!comando || args.ayuda || args.help) {
    console.log(AYUDA);
    return;
  }

  if (comando === "aviso") {
    const texto = args.texto ?? await leerEntrada();
    console.log(JSON.stringify(analizarAviso(texto), null, 2));
    return;
  }

  const filtro: Filtro = {
    palabras: lista(args.palabras),
    excluir: lista(args.excluir),
    region: args.region,
    comuna: args.comuna,
    montoMin: numero(args.min),
    montoMax: numero(args.max),
    moneda: args.moneda?.toUpperCase() as Moneda | undefined,
    desde: args.desde,
    hasta: args.hasta,
    subtipo: args.tipo,
    soloVigentes: !args.todos,
    limite: numero(args.limite),
  };
  const opciones = {
    maxDetallesLicitaciones: numero(args.detalles),
    paginasRemates: numero(args.paginas),
  };

  let busquedas: Busqueda[];
  let titulo = "Oportunidades";
  if (comando === "perfil") {
    const archivo = resto[0];
    if (!archivo) throw new Error("Indica el archivo: perfil <archivo.json>");
    const perfil: Perfil = JSON.parse(await Deno.readTextFile(archivo));
    titulo = perfil.nombre ? `Oportunidades — ${perfil.nombre}` : titulo;
    busquedas = await buscarConPerfil(perfil, opciones);
  } else if (CATEGORIAS[comando]) {
    busquedas = [await buscar(CATEGORIAS[comando], filtro, opciones)];
  } else {
    console.error(`Comando desconocido: ${comando}\n`);
    console.log(AYUDA);
    Deno.exit(2);
  }

  const formato = args.formato ?? "texto";
  const fecha = new Date().toLocaleDateString("es-CL", {
    timeZone: "America/Santiago",
  });
  const salida = formato === "json"
    ? JSON.stringify(busquedas, null, 2)
    : formato === "md"
    ? aMarkdown(busquedas, `${titulo} (${fecha})`)
    : formato === "csv"
    ? aCSV(busquedas)
    : aTexto(busquedas);

  if (args.salida) {
    await Deno.writeTextFile(args.salida, salida);
    const total = busquedas.reduce((n, b) => n + b.oportunidades.length, 0);
    console.log(`${total} oportunidades guardadas en ${args.salida}`);
  } else {
    console.log(salida);
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : e}`);
    Deno.exit(1);
  }
}
