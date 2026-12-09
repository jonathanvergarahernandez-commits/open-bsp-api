# Oportunidades Chile

Un motor de búsqueda para tres áreas:

1. **Remates judiciales**: casas, departamentos, terrenos y vehículos, con fecha
   y hora de la subasta, mínimo (UF o pesos), garantía, tribunal, rol, dirección
   y comuna.
2. **Licitaciones del Estado**: proyectos que compran los organismos públicos en
   Mercado Público (ChileCompra), filtrados por tu rubro, con organismo, región,
   monto estimado y fecha de cierre.
3. **Fondos y subsidios**: Sercotec (Capital Semilla Emprende, Capital Abeja
   Emprende, Crece…), Corfo, Fosis, ministerios y gobiernos regionales, con
   estado, monto máximo, beneficiarios y fechas de postulación.

Se usa de tres formas: desde la terminal, con un **perfil** que corre las tres
búsquedas de una vez y arma un reporte, o como **servidor MCP**, para pedirle
las búsquedas a Claude en lenguaje natural ("búscame remates de casas en Maipú
bajo 2.500 UF").

## Instalación

Necesitas [Deno](https://deno.com) 2.x. No hay nada más que instalar: las
dependencias se descargan solas la primera vez.

```bash
cd oportunidades
deno task buscar --ayuda
```

Para licitaciones necesitas un **ticket de la API de Mercado Público**. Es
gratis: entra a https://api.mercadopublico.cl, pídelo con tu ClaveÚnica y te
llega por correo. Luego:

```bash
export MERCADOPUBLICO_TICKET="tu-ticket"
```

## Uso desde la terminal

```bash
# Remates
deno task buscar remates
deno task buscar remates --comuna "La Florida" --max 3000 --moneda UF
deno task buscar remates --tipo vehiculo
deno task buscar remates --region Valparaíso --excluir "derechos sobre"

# Licitaciones (las palabras se buscan en el nombre; usa raíces cortas)
deno task buscar licitaciones --palabras "software,desarrollo web,informatic"
deno task buscar licitaciones --palabras "aseo,mantencion" --region Biobío --min 10000000

# Fondos y subsidios
deno task buscar fondos
deno task buscar fondos --palabras "emprend,capital,crece" --region "Los Lagos"
deno task buscar fondos --tipo corfo --todos     # incluye los cerrados

# Analizar un aviso de remate copiado de un diario
pbpaste | deno task buscar aviso
deno task buscar aviso --texto "Ante el 4° Juzgado Civil de Santiago…"
```

Opciones de salida: `--formato texto|json|md|csv` y `--salida archivo`. Con
`csv` se abre directo en Excel o Google Sheets.

## Perfil: las tres búsquedas de una vez

Copia `perfil.ejemplo.json`, ajústalo a tu rubro y córrelo:

```bash
cp perfil.ejemplo.json perfil.json
deno task buscar perfil perfil.json --formato md --salida reporte.md
```

Cada sección (`remates`, `licitaciones`, `fondos`) acepta los mismos filtros:
`palabras`, `excluir`, `region`, `comuna`, `montoMin`, `montoMax`, `moneda`
(`CLP`, `UF`, `UTM`), `desde`, `hasta`, `subtipo`, `limite`, `soloVigentes`. Pon
`"activo": false` para saltarte una sección.

## Uso con Claude (servidor MCP)

El servidor MCP le da a Claude cuatro herramientas: `buscar_remates`,
`buscar_licitaciones`, `buscar_fondos` y `analizar_aviso_remate`. Para
registrarlo en Claude Code:

```bash
claude mcp add oportunidades \
  -e MERCADOPUBLICO_TICKET=tu-ticket \
  -- deno run --allow-net --allow-env --allow-read /ruta/a/oportunidades/mcp.ts
```

En Claude Desktop, agrega lo mismo en la sección `mcpServers` de la
configuración. Después basta con pedir, por ejemplo: _"¿Qué licitaciones de
desarrollo de software cierran esta semana en la Región Metropolitana?"_.

## Fuentes

| Área         | Fuente                                                                                                           | Cómo se lee                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Licitaciones | [API de Mercado Público](https://api.mercadopublico.cl)                                                          | API oficial (JSON), con ticket    |
| Fondos       | [fondos.gob.cl](https://fondos.gob.cl)                                                                           | Portal único de fondos del Estado |
| Fondos       | [Sercotec, postulaciones abiertas](https://www.sercotec.cl/postulaciones-abiertas)                               | Widget de convocatorias           |
| Remates      | [Diario Constitucional, avisos de remates](https://www.diarioconstitucional.cl/avisos-legales/categoria/remates) | Avisos legales (art. 489 CPC)     |

Cada fuente tiene su archivo en `fuentes/`. Agregar una fuente nueva es escribir
una función que devuelva `Oportunidad[]` y sumarla en `motor.ts`.

## Limitaciones (importante)

- **Remates: la cobertura es parcial.** La agenda oficial de remates del Poder
  Judicial (`oficinajudicialvirtual.pjud.cl/remate.php`) bloquea las consultas
  automáticas con un firewall anti-bots y reCAPTCHA, así que no se lee. La
  mayoría de los avisos se publica en El Mercurio y diarios regionales, que no
  tienen una fuente abierta. Hoy el motor lee Diario Constitucional (pocos
  avisos a la vez) y analiza cualquier aviso que le pegues con el comando
  `aviso`. Ver "Próximos pasos".
- **Vehículos:** los remates judiciales de vehículos son pocos; la mayoría de
  los autos se rematan en martilleros privados (Macal, Vedisa, Karcal,
  Tattersall, entre otros) o en remates fiscales de DICREP, que aún no son
  fuentes del motor.
- **El análisis de avisos es por patrones.** Cada tribunal redacta distinto; si
  un dato no se reconoce queda vacío (nunca inventado). Revisa siempre el aviso
  y las bases del remate antes de ofertar. Un aviso que dice "derechos sobre"
  remata solo una parte del bien.
- **Licitaciones:** las palabras clave se buscan en el **nombre** de la
  licitación; el filtro por región y monto se aplica después de pedir el
  detalle, y por defecto se piden 25 fichas (`--detalles`). Si filtras solo por
  región, sube `--detalles`. La API no incluye Compra Ágil.
- **Fondos:** los de alcance "Regional" sin región indicada quedan fuera al
  filtrar por región; revísalos con `--todos` y sin región. Capital Semilla y
  Capital Abeja abren una vez al año (en 2026 fue entre fines de abril y
  mediados de mayo), así que fuera de esa ventana no aparecen como abiertos.
- **Comparación de montos:** para comparar UF con pesos se usa UF ≈ $40.000 y
  UTM ≈ $70.000. Ajusta con `VALOR_UF` y `VALOR_UTM`.

## Investigación: qué existe hoy

- **Licitaciones.** ChileCompra publica una
  [API oficial](https://www.chilecompra.cl/api/) con ticket gratuito, que es lo
  que usa este motor, y datos abiertos en formato OCDS. En el mercado hay
  plataformas pagadas de alertas y análisis como LicitaLAB (que también ofrece
  un conector MCP para Claude) y Licita360. En GitHub hay clientes sueltos de la
  API, como [gepd/MercadoPublico](https://github.com/gepd/MercadoPublico)
  (JavaScript).
- **Fondos.** El Estado centraliza los fondos concursables en
  [fondos.gob.cl](https://fondos.gob.cl). Sercotec y Corfo publican sus
  convocatorias en sus propios sitios. No encontramos una API pública ni un
  proyecto abierto que los reúna.
- **Remates.** No encontramos un proyecto abierto en GitHub que recopile remates
  judiciales chilenos. Los avisos salen en diarios (art. 489 del Código de
  Procedimiento Civil) y en la agenda del Poder Judicial; existen servicios
  comerciales que los compilan, con suscripción.

## Próximos pasos sugeridos

1. **Más fuentes de remates**: martilleros de vehículos e inmuebles (Macal,
   Vedisa, Karcal, Tattersall, Liquidadora Chile), remates de bancos y remates
   fiscales de DICREP.
2. **Agenda del Poder Judicial** corriendo desde tu propio computador, con un
   navegador real, donde el bloqueo anti-bots puede no aplicar (se puede probar
   con Playwright).
3. **Alertas automáticas**: correr el perfil cada mañana y enviar lo nuevo por
   WhatsApp o correo. Este mismo repositorio (OpenBSP) ya envía mensajes de
   WhatsApp, así que el reporte puede llegar directo al teléfono.
4. **Historial**: guardar resultados en una base de datos para no repetir
   avisos, ver precios de adjudicación pasados y medir qué rubros compra más el
   Estado.

## Desarrollo

```bash
deno task test        # pruebas con páginas guardadas (no usa internet)
deno lint && deno check .
```

Las páginas de prueba están en `test/fixtures/`. Los avisos de remate de prueba
son ficticios, con el mismo formato HTML que el sitio real.
