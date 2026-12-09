import { assertEquals, assertRejects } from "@std/assert";
import { estadoFondo, parsearFondos } from "../fuentes/fondos_gob.ts";
import {
  aOportunidad,
  MercadoPublico,
  urlFicha,
} from "../fuentes/mercado_publico.ts";
import { buscarSercotec, parsearConvocatorias } from "../fuentes/sercotec.ts";
import type { Descargador } from "../http.ts";

const fixture = (n: string) =>
  Deno.readTextFileSync(new URL(`./fixtures/${n}`, import.meta.url));

Deno.test("fondos.gob.cl: lee las tarjetas", () => {
  const fondos = parsearFondos(fixture("fondos_gob.html"));
  assertEquals(fondos.length, 13);
  const abiertos = fondos.filter((f) => estadoFondo(f) === "abierto");
  assertEquals(abiertos.length, 8);
  const pinguino = fondos.find((f) => f.id === "mma/fpa_pinguino2027")!;
  assertEquals(pinguino.institucion, "Ministerio del Medio Ambiente");
  assertEquals(pinguino.monto?.valor, 110_000_000);
  assertEquals(pinguino.fecha, "2026-12-15");
  assertEquals(pinguino.region, "Nacional");
  assertEquals(
    pinguino.url,
    "https://fondos.gob.cl/ficha/mma/fpa_pinguino2027/",
  );
  const cnr = fondos.find((f) => f.id === "cnr/pequena-agricultura-mujeres")!;
  assertEquals(cnr.monto, { valor: 1000, moneda: "UF", texto: "1.000UF" });
  const sercotec = fondos.filter((f) => f.subtipo === "sercotec");
  assertEquals(sercotec.length, 2);
  assertEquals(estadoFondo(sercotec[0]), "cerrado");
});

Deno.test("Sercotec: lee las convocatorias abiertas", () => {
  const { oportunidades, siguiente } = parsearConvocatorias(
    fixture("sercotec_convocatorias.html"),
  );
  assertEquals(siguiente, undefined);
  assertEquals(oportunidades.length, 1);
  const [c] = oportunidades;
  assertEquals(c.titulo, "CRECE SOSTENIBLE “RESTAURANTES DE ÑUBLE”, FNDR 2026");
  assertEquals(c.fechaInicio, "2026-11-17");
  assertEquals(c.fecha, "2026-12-14");
  assertEquals(c.region, "Región de Ñuble");
  assertEquals(c.estado, "ABIERTO (Cierra en 9 días)");
});

Deno.test("Sercotec: sigue el botón 'cargar más'", async () => {
  const primera = fixture("sercotec_convocatorias.html").replace(
    '<div class="margin-fixed" id="listaConvocatorias">',
    '<div class="margin-fixed" id="listaConvocatorias"><a class="js-cargar-mas" data-ajax-url="/Convocatorias/Mas?pagina=2&amp;idregion=0">Cargar más</a>',
  );
  const pedidas: string[] = [];
  const ops = await buscarSercotec((url) => {
    pedidas.push(url);
    return Promise.resolve(
      url.includes("pagina=2")
        ? fixture("sercotec_convocatorias.html")
        : primera,
    );
  });
  assertEquals(pedidas, [
    "https://sctwebwidgets.sercotec.cl/Convocatorias",
    "https://sctwebwidgets.sercotec.cl/Convocatorias/Mas?pagina=2&idregion=0",
  ]);
  assertEquals(ops.length, 2);
});

Deno.test("Mercado Público: detalle a oportunidad", () => {
  const det = JSON.parse(fixture("mp_detalle.json")).Listado[0];
  const o = aOportunidad(
    {
      CodigoExterno: det.CodigoExterno,
      Nombre: det.Nombre,
      CodigoEstado: 5,
      FechaCierre: "2026-12-14T15:00:00",
    },
    det,
    ["maestranza"],
  );
  assertEquals(o.id, "1001-25-LE26");
  assertEquals(o.monto, { valor: 30_000_000, moneda: "CLP" });
  assertEquals(o.region, "Región de la Araucanía");
  assertEquals(o.comuna, "Temuco");
  assertEquals(o.fecha, "2026-12-14T15:00:00");
  assertEquals(o.estado, "Publicada");
  assertEquals(o.subtipo, "LE");
  assertEquals(o.url, urlFicha("1001-25-LE26"));
});

Deno.test("Mercado Público: filtra por nombre y pide detalle de a uno", async () => {
  const listado = fixture("mp_listado.json");
  const detalle = fixture("mp_detalle.json");
  const pedidas: string[] = [];
  const bajar: Descargador = (url) => {
    pedidas.push(url);
    return Promise.resolve(url.includes("codigo=") ? detalle : listado);
  };
  const mp = new MercadoPublico("TICKET-DE-PRUEBA", bajar, 0);
  const ops = await mp.buscar({ palabras: ["maestranza", "neumatico"] });
  // Primero la que cierra antes.
  assertEquals(ops.map((o) => o.id), ["1001-29-LE26", "1001-25-LE26"]);
  assertEquals(pedidas.length, 3); // listado + 2 detalles
  assertEquals(pedidas[0].includes("estado=activas"), true);
});

Deno.test("Mercado Público: ticket inválido da un error claro", async () => {
  const mp = new MercadoPublico(
    "MALO",
    () => Promise.resolve('{"Codigo":203,"Mensaje":"Ticket no válido."}'),
  );
  await assertRejects(() => mp.listar(), Error, "MERCADOPUBLICO_TICKET");
});
