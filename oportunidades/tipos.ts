/** Tipos comunes del motor de oportunidades. */

export type Categoria = "remate" | "licitacion" | "fondo";

export type Moneda = "CLP" | "UF" | "UTM" | "USD" | "EUR";

export interface Monto {
  valor: number;
  moneda: Moneda;
  /** El texto original, por ejemplo "UF 1.437" o "Hasta $40.000.000". */
  texto?: string;
}

/** Una oportunidad normalizada, venga de la fuente que venga. */
export interface Oportunidad {
  /** Identificador estable dentro de la fuente (código, rol, slug). */
  id: string;
  categoria: Categoria;
  /** remate: inmueble | vehiculo | otro; licitacion: tipo (LE, LP…); fondo: institución corta. */
  subtipo?: string;
  titulo: string;
  descripcion?: string;
  /** Tribunal, organismo comprador o institución que entrega el fondo. */
  institucion?: string;
  /** Mínimo del remate, monto estimado de la licitación o tope del fondo. */
  monto?: Monto;
  region?: string;
  comuna?: string;
  direccion?: string;
  /** Fecha clave en ISO: día del remate, cierre de la licitación o fin de postulación. */
  fecha?: string;
  /** Inicio de postulación o publicación, en ISO. */
  fechaInicio?: string;
  /** Estado tal como lo informa la fuente (Publicada, ABIERTO, …). */
  estado?: string;
  url: string;
  fuente: string;
  /** Datos propios de la fuente que no caben en los campos comunes. */
  detalles?: Record<string, unknown>;
  /** Relevancia según el perfil o las palabras clave; mayor es mejor. */
  puntaje?: number;
  /** Palabras clave que coincidieron. */
  coincidencias?: string[];
}

/** Criterios de búsqueda; todos son opcionales. */
export interface Filtro {
  /** Basta con que aparezca una (sin importar tildes ni mayúsculas). */
  palabras?: string[];
  /** Descarta la oportunidad si aparece cualquiera. */
  excluir?: string[];
  region?: string;
  comuna?: string;
  /** Monto mínimo y máximo, en la moneda de `moneda` (por defecto CLP). */
  montoMin?: number;
  montoMax?: number;
  moneda?: Moneda;
  /** Rango de la fecha clave, en ISO (AAAA-MM-DD). */
  desde?: string;
  hasta?: string;
  /** Solo lo que todavía se puede postular u ofertar (por defecto true). */
  soloVigentes?: boolean;
  /** Filtra por subtipo, por ejemplo "inmueble" o "vehiculo". */
  subtipo?: string;
  /** Máximo de resultados. */
  limite?: number;
}

export interface ResultadoFuente {
  fuente: string;
  oportunidades: Oportunidad[];
  error?: string;
}
