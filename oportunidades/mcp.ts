#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read
/**
 * Servidor MCP (stdio) del buscador de oportunidades: le da a Claude (Claude
 * Code, Claude Desktop o cualquier cliente MCP) herramientas para buscar
 * remates judiciales, licitaciones del Estado y fondos concursables.
 *
 * Registro en Claude Code:
 *   claude mcp add oportunidades -- deno run --allow-net --allow-env --allow-read /ruta/a/oportunidades/mcp.ts
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { buscar } from "./motor.ts";
import { analizarAviso } from "./remates.ts";
import { aTexto } from "./salida.ts";
import type { Categoria, Filtro, Moneda } from "./tipos.ts";

const FILTROS_COMUNES = {
  palabras: {
    type: "array",
    items: { type: "string" },
    description:
      'Palabras clave; basta con que aparezca una. Sin tildes ni mayúsculas importan. Usa raíces cortas ("informatic" cubre informática e informático).',
  },
  excluir: {
    type: "array",
    items: { type: "string" },
    description: "Descarta resultados que contengan alguna de estas palabras.",
  },
  region: {
    type: "string",
    description: 'Región de Chile, por ejemplo "Metropolitana" o "Biobío".',
  },
  comuna: { type: "string", description: 'Comuna, por ejemplo "Maipú".' },
  monto_min: { type: "number", description: "Monto mínimo." },
  monto_max: { type: "number", description: "Monto máximo." },
  moneda: {
    type: "string",
    enum: ["CLP", "UF", "UTM"],
    description: "Moneda de monto_min y monto_max (por defecto CLP).",
  },
  desde: { type: "string", description: "Fecha clave desde (AAAA-MM-DD)." },
  hasta: { type: "string", description: "Fecha clave hasta (AAAA-MM-DD)." },
  incluir_cerrados: {
    type: "boolean",
    description: "Incluye lo ya cerrado o pasado (por defecto no).",
  },
  limite: {
    type: "number",
    description: "Máximo de resultados (por defecto 20).",
  },
  formato: {
    type: "string",
    enum: ["texto", "json"],
    description:
      "texto (resumen legible, por defecto) o json (datos completos).",
  },
} as const;

const HERRAMIENTAS = [
  {
    name: "buscar_remates",
    description:
      "Busca remates judiciales próximos en Chile (casas, departamentos, terrenos, vehículos) a partir de los avisos legales publicados. Devuelve fecha y hora de la subasta, mínimo (UF o pesos), garantía, tribunal, rol, dirección, comuna y link al aviso.",
    inputSchema: {
      type: "object",
      properties: {
        ...FILTROS_COMUNES,
        tipo: {
          type: "string",
          enum: ["inmueble", "vehiculo"],
          description: "Solo inmuebles o solo vehículos.",
        },
        paginas: {
          type: "number",
          description: "Páginas de avisos a revisar (por defecto 3).",
        },
      },
    },
  },
  {
    name: "buscar_licitaciones",
    description:
      "Busca licitaciones abiertas del Estado en Mercado Público (ChileCompra): nombre, organismo comprador, región, comuna, monto estimado, fecha de cierre y link a la ficha. Las palabras clave se buscan en el nombre de la licitación. Requiere la variable MERCADOPUBLICO_TICKET.",
    inputSchema: {
      type: "object",
      properties: {
        ...FILTROS_COMUNES,
        detalles: {
          type: "number",
          description:
            "Cuántas licitaciones pedir en detalle a la API (por defecto 25; cada una es una llamada).",
        },
      },
    },
  },
  {
    name: "buscar_fondos",
    description:
      "Busca fondos concursables y subsidios del Estado abiertos o por abrir (Sercotec: Capital Semilla, Capital Abeja, Crece…; Corfo; Fosis; ministerios; gobiernos regionales), con institución, monto máximo, beneficiarios y fechas de postulación.",
    inputSchema: {
      type: "object",
      properties: {
        ...FILTROS_COMUNES,
        institucion: {
          type: "string",
          description:
            "corfo, sercotec, fosis, indap, prochile, anid, fia o gore.",
        },
      },
    },
  },
  {
    name: "analizar_aviso_remate",
    description:
      "Analiza el texto de un aviso (extracto) de remate judicial y devuelve tribunal, rol, fecha, hora, mínimo, garantía, tipo de bien, dirección, comuna y región.",
    inputSchema: {
      type: "object",
      properties: { texto: { type: "string" } },
      required: ["texto"],
    },
  },
];

// deno-lint-ignore no-explicit-any
type Args = Record<string, any>;

function aFiltro(a: Args, subtipo?: string): Filtro {
  return {
    palabras: a.palabras,
    excluir: a.excluir,
    region: a.region,
    comuna: a.comuna,
    montoMin: a.monto_min,
    montoMax: a.monto_max,
    moneda: a.moneda as Moneda | undefined,
    desde: a.desde,
    hasta: a.hasta,
    soloVigentes: !a.incluir_cerrados,
    subtipo,
    limite: a.limite ?? 20,
  };
}

const CATEGORIA: Record<string, Categoria> = {
  buscar_remates: "remate",
  buscar_licitaciones: "licitacion",
  buscar_fondos: "fondo",
};

const mcp = new Server(
  { name: "oportunidades", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

mcp.setRequestHandler(ListToolsRequestSchema, () => ({ tools: HERRAMIENTAS }));

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  const nombre = req.params.name;
  const a: Args = req.params.arguments ?? {};
  try {
    if (nombre === "analizar_aviso_remate") {
      return {
        content: [{
          type: "text",
          text: JSON.stringify(analizarAviso(String(a.texto ?? "")), null, 2),
        }],
      };
    }
    const categoria = CATEGORIA[nombre];
    if (!categoria) throw new Error(`Herramienta desconocida: ${nombre}`);
    const subtipo = categoria === "remate"
      ? a.tipo
      : categoria === "fondo"
      ? a.institucion
      : undefined;
    const resultado = await buscar(categoria, aFiltro(a, subtipo), {
      paginasRemates: a.paginas,
      maxDetallesLicitaciones: a.detalles,
    });
    const text = a.formato === "json"
      ? JSON.stringify(resultado, null, 2)
      : aTexto([resultado]);
    return { content: [{ type: "text", text }] };
  } catch (e) {
    return {
      isError: true,
      content: [{
        type: "text",
        text: e instanceof Error ? e.message : String(e),
      }],
    };
  }
});

await mcp.connect(new StdioServerTransport());
