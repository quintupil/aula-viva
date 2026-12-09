/**
 * Respuesta de los patrones `*.health` de cada microservicio. El gateway la
 * consulta desde GET /api/ready: si el servicio no responde a tiempo o su base
 * de datos falla, el chequeo queda "down".
 */
export interface ServiceHealth {
  service: string;
  database: 'up';
}
