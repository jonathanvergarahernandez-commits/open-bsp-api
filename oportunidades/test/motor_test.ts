import { assertEquals } from "@std/assert";
import { buscar, filtrar, vigente } from "../motor.ts";
import { comunaEnTexto, regionDeComuna, regionOficial } from "../comunas.ts";
import { fechasEnTexto, parsearMonto } from "../texto.ts";
import type { Oportunidad } from "../tipos.ts";

const fixture = (n: string) =>
  Deno.readTextFileSync(new URL(`./fixtures/${n}`, import.meta.url));

const HOY = "2026-12-05";
const conversion = { uf: 40_000, utm: 70_000 };

const base: Oportunidad[] = [
  {
    id: "a",
    categoria: "remate",
    subtipo: "inmueble",
    titulo: "Departamento en La Florida",
    comuna: "La Florida",
    region: "Región Metropolitana",
    monto: { valor: 2150, moneda: "UF" },
    fecha: "2026-12-22",
    url: "u",
    fuente: "x",
  },
  {
    id: "b",
    categoria: "remate",
    subtipo: "vehiculo",
    titulo: "Camioneta",
    comuna: "Quillota",
    region: "Región de Valparaíso",
    monto: { valor: 6_500_000, moneda: "CLP" },
    fecha: "2026-12-18",
    url: "u",
    fuente: "x",
  },
  {
    id: "c",
    categoria: "remate",
    subtipo: "inmueble",
    titulo: "Parcela pasada",
    fecha: "2026-10-28",
    url: "u",
    fuente: "x",
  },
];

Deno.test("filtra por vigencia, comuna, región, tipo y monto", () => {
  assertEquals(filtrar(base, {}, conversion, HOY).map((o) => o.id), [
    "b",
    "a",
  ]);
  assertEquals(
    filtrar(base, { soloVigentes: false }, conversion, HOY).length,
    3,
  );
  assertEquals(
    filtrar(base, { comuna: "la florida" }, conversion, HOY).map((o) => o.id),
    ["a"],
  );
  assertEquals(
    filtrar(base, { region: "valparaiso" }, conversion, HOY).map((o) => o.id),
    ["b"],
  );
  assertEquals(
    filtrar(base, { subtipo: "vehiculo" }, conversion, HOY).map((o) => o.id),
    ["b"],
  );
  // 2.150 UF ≈ $86.000.000: queda fuera con un máximo de 2.000 UF.
  assertEquals(
    filtrar(base, { montoMax: 2000, moneda: "UF" }, conversion, HOY).map((o) =>
      o.id
    ),
    ["b"],
  );
  assertEquals(
    filtrar(base, { montoMin: 50_000_000 }, conversion, HOY).map((o) => o.id),
    ["a"],
  );
});

Deno.test("palabras clave: ordena por relevancia y excluye", () => {
  const r = filtrar(
    base,
    { palabras: ["camioneta", "florida"], excluir: ["parcela"] },
    conversion,
    HOY,
  );
  assertEquals(r.map((o) => o.coincidencias), [["camioneta"], ["florida"]]);
});

Deno.test("remate sin fecha: vigente solo si el aviso es reciente", () => {
  const o: Oportunidad = { ...base[2], fecha: undefined };
  assertEquals(vigente({ ...o, fechaInicio: "2026-11-30" }, HOY), true);
  assertEquals(vigente({ ...o, fechaInicio: "2026-08-01" }, HOY), false);
});

Deno.test("fondos: los nacionales sirven en cualquier región", async () => {
  const r = await buscar("fondo", { region: "Biobío" }, {
    bajar: (url) =>
      Promise.resolve(
        url.includes("fondos.gob.cl")
          ? fixture("fondos_gob.html")
          : fixture("sercotec_convocatorias.html"),
      ),
  });
  assertEquals(r.errores, []);
  assertEquals(
    r.oportunidades.every((o) => /^(Inter)?[Nn]acional$/.test(o.region!)),
    true,
  );
  assertEquals(r.oportunidades.length, 7);
});

Deno.test("una fuente caída no tumba la búsqueda", async () => {
  const r = await buscar("fondo", {}, {
    bajar: (url) =>
      url.includes("sercotec")
        ? Promise.reject(new Error("sin conexión"))
        : Promise.resolve(fixture("fondos_gob.html")),
  });
  assertEquals(r.errores, [{ fuente: "Sercotec", error: "sin conexión" }]);
  assertEquals(r.revisadas, 13);
});

Deno.test("comunas y regiones", () => {
  assertEquals(regionDeComuna("nunoa"), "Región Metropolitana");
  assertEquals(regionDeComuna("San Pedro de la Paz"), "Región del Biobío");
  assertEquals(
    comunaEnTexto("casa en san pedro de la paz")?.nombre,
    "San Pedro de la Paz",
  );
  assertEquals(comunaEnTexto("depto en La Florida")?.nombre, "La Florida");
  assertEquals(regionOficial("RM"), "Región Metropolitana");
  assertEquals(regionOficial("Región de Valparaíso"), "Región de Valparaíso");
  assertEquals(
    regionOficial("Región de la Araucanía "),
    "Región de La Araucanía",
  );
});

Deno.test("montos y fechas chilenas", () => {
  assertEquals(parsearMonto("Hasta $40.000.000")?.valor, 40_000_000);
  assertEquals(parsearMonto("1.655 UF")?.valor, 1655);
  assertEquals(parsearMonto("UF 1.663,28")?.valor, 1663.28);
  assertEquals(parsearMonto("3.000 UTM")?.moneda, "UTM");
  assertEquals(parsearMonto("No aplica"), undefined);
  assertEquals(
    fechasEnTexto("02 de Mayo del 2024 y 17-11-2026").map((f) => f.iso),
    ["2024-05-02", "2026-11-17"],
  );
});
