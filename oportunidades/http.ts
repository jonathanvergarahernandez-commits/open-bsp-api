/** Descargas HTTP con un agente identificable, tiempo límite y reintentos. */

export const AGENTE = "Mozilla/5.0 (compatible; OportunidadesCL/0.1)";

export interface OpcionesDescarga {
  metodo?: "GET" | "POST";
  cuerpo?: string;
  tipo?: string;
  tiempoMs?: number;
  reintentos?: number;
}

/** Una función que descarga texto; los tests la reemplazan por fixtures. */
export type Descargador = (
  url: string,
  opciones?: OpcionesDescarga,
) => Promise<string>;

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const descargar: Descargador = async (url, opciones = {}) => {
  const { metodo = "GET", cuerpo, tipo, tiempoMs = 30_000, reintentos = 2 } =
    opciones;
  let ultimoError: unknown;
  for (let intento = 0; intento <= reintentos; intento++) {
    try {
      const res = await fetch(url, {
        method: metodo,
        body: cuerpo,
        headers: {
          "User-Agent": AGENTE,
          "Accept-Language": "es-CL,es;q=0.9",
          ...(tipo ? { "Content-Type": tipo } : {}),
        },
        signal: AbortSignal.timeout(tiempoMs),
      });
      const texto = await res.text();
      // 4xx no mejora reintentando (salvo 429, demasiadas solicitudes).
      if (!res.ok && (res.status >= 500 || res.status === 429)) {
        throw new Error(`HTTP ${res.status} en ${url}`);
      }
      if (!res.ok) {
        throw new ErrorDefinitivo(`HTTP ${res.status} en ${url}`);
      }
      return texto;
    } catch (e) {
      if (e instanceof ErrorDefinitivo) throw e;
      ultimoError = e;
      if (intento < reintentos) await esperar(1000 * 2 ** intento);
    }
  }
  throw ultimoError instanceof Error
    ? ultimoError
    : new Error(String(ultimoError));
};

class ErrorDefinitivo extends Error {}
