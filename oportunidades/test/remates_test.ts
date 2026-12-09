import { assertEquals } from "@std/assert";
import { analizarAviso, clasificarBien } from "../remates.ts";
import {
  avisoAOportunidad,
  buscarDiarioConstitucional,
  deduplicar,
  parsearListado,
} from "../fuentes/diario_constitucional.ts";

const fixture = (n: string) =>
  Deno.readTextFileSync(new URL(`./fixtures/${n}`, import.meta.url));

Deno.test("aviso de inmueble en UF con tribunal y rol", () => {
  const a = analizarAviso(
    "REMATE. Ante el 4° Juzgado Civil de Santiago, ubicado en Huérfanos N°1409, piso 2, Santiago, causa Rol C-1234-2025, se rematará el día 22 de diciembre de 2026 a las 11:30 horas, mediante videoconferencia por la plataforma Zoom, el departamento N°402 del edificio ubicado en Avenida Ficticia N°1500, comuna de La Florida, Región Metropolitana, inscrito a fojas 1.111 número 2.222 del Registro de Propiedad del año 2015. Mínimo para las posturas: 2.150 UF. Garantía equivalente al 10% del mínimo.",
  );
  assertEquals(a.tribunal, "4° Juzgado Civil de Santiago");
  assertEquals(a.rol, "C-1234-2025");
  assertEquals(a.fecha, "2026-12-22");
  assertEquals(a.hora, "11:30");
  assertEquals(a.minimo?.valor, 2150);
  assertEquals(a.minimo?.moneda, "UF");
  assertEquals(a.garantiaPct, 10);
  assertEquals(a.tipo, "inmueble");
  assertEquals(a.bien, "departamento");
  assertEquals(a.comuna, "La Florida");
  assertEquals(a.region, "Región Metropolitana");
  assertEquals(a.direccion, "Avenida Ficticia N°1500");
  assertEquals(a.online, true);
  assertEquals(a.soloDerechos, false);
});

Deno.test("aviso con mínimo en pesos y comuna sin 'comuna de'", () => {
  const a = analizarAviso(
    "En juicio de partición, por orden del partidor don Juan Ejemplo, se rematará inmueble rol 7038-2, Peñalolén, ubicado en Pasaje Inventado 6271, Población Ejemplo, el 30 de octubre de 2026, 15:00 horas. Mínimo postura UF1.176, interesados consignar 10% mínimo.",
    "Remate de inmueble en Peñalolén en juicio de partición",
  );
  assertEquals(a.comuna, "Peñalolén");
  assertEquals(a.region, "Región Metropolitana");
  assertEquals(a.fecha, "2026-10-30");
  assertEquals(a.hora, "15:00");
  assertEquals(a.minimo, { valor: 1176, moneda: "UF", texto: "UF1.176" });
  // "rol 7038-2" es el rol de avalúo del inmueble, no el de la causa.
  assertEquals(a.rol, undefined);
  assertEquals(a.tribunal, "partidor don Juan Ejemplo");
});

Deno.test("la comuna del tribunal no se confunde con la del bien", () => {
  const a = analizarAviso(
    "Ante el 01° Juzgado Civil de San Miguel, ubicado en Ureta Cox N°855, de la comuna de San Miguel, en causa Rol V-230-2025, se ordenó rematar el día 26 de noviembre de 2026 a las 13:30 horas el inmueble ubicado en Pasaje Quebrada N°0691, comuna de La Granja, Región Metropolitana. El mínimo para las posturas ascenderá a la suma de $105.000.000.- Caución equivalente al 11% del mínimo.",
  );
  assertEquals(a.comuna, "La Granja");
  assertEquals(a.rol, "V-230-2025");
  assertEquals(a.minimo?.valor, 105_000_000);
  assertEquals(a.minimo?.moneda, "CLP");
  assertEquals(a.garantiaPct, 11);
});

Deno.test("rol con separador de miles y derechos", () => {
  const a = analizarAviso(
    "9º juzgado civil de Santiago, causa Rol C-16.370-2024, se rematará el 15 de diciembre de 2026 a las 12:00 horas derechos en el inmueble ubicado en calle Ejemplo 5935, comuna de Quinta Normal. Mínimo para las posturas $10.467.650.",
  );
  assertEquals(a.rol, "C-16370-2024");
  assertEquals(a.soloDerechos, true);
  assertEquals(a.comuna, "Quinta Normal");
});

Deno.test("clasifica vehículos", () => {
  assertEquals(
    clasificarBien(
      "rematará el vehículo camioneta año 2019, placa patente única ABCD.12-3",
    ),
    "vehiculo",
  );
  assertEquals(clasificarBien("rematará la casa ubicada en…"), "inmueble");
  assertEquals(clasificarBien("rematará maquinaria industrial"), "otro");
  const a = analizarAviso(
    "Juzgado de Letras de Quillota, causa Rol C-987-2024, rematará el 18 de diciembre de 2026, a las 10:00 hrs., el vehículo camioneta año 2019, placa patente única ABCD.12-3, inscrito en el Registro de Vehículos Motorizados. Mínimo de la subasta $6.500.000.",
  );
  assertEquals(a.tipo, "vehiculo");
  assertEquals(a.bien, "camioneta");
  assertEquals(a.patente, "ABCD.12-3");
  assertEquals(a.tribunal, "Juzgado de Letras de Quillota");
});

Deno.test("listado de Diario Constitucional: parsea y deduplica", () => {
  const avisos = parsearListado(fixture("dc_remates.html"));
  assertEquals(avisos.length, 5);
  assertEquals(avisos[0].publicado, "2026-12-03");
  assertEquals(
    avisos[0].url,
    "https://www.diarioconstitucional.cl/avisos-legales/aviso/4-juzgado-civil-de-santiago-rematara-departamento-en-la-florida",
  );
  const ops = deduplicar(avisos.map(avisoAOportunidad));
  assertEquals(ops.length, 4); // El de La Florida estaba dos veces.
  const florida = ops.find((o) => o.comuna === "La Florida")!;
  assertEquals(florida.fechaInicio, "2026-12-03"); // Se queda con el más nuevo.
  assertEquals(florida.estado, "departamento");
  const maipu = ops.find((o) => o.comuna === "Maipú")!;
  assertEquals(maipu.estado, "Derechos sobre casa");
  assertEquals(
    ops.find((o) => o.subtipo === "vehiculo")?.monto?.valor,
    6_500_000,
  );
});

Deno.test("buscarDiarioConstitucional pagina hasta que no hay avisos", async () => {
  const pedidas: string[] = [];
  const ops = await buscarDiarioConstitucional((url) => {
    pedidas.push(url);
    return Promise.resolve(
      url.endsWith("/remates") ? fixture("dc_remates.html") : "<html></html>",
    );
  }, 5);
  assertEquals(pedidas.length, 2);
  assertEquals(ops.length, 4);
});
