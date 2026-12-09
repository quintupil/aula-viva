// Geometría del «triángulo seguro» del Tooltip (components/Tooltip.tsx). Funciones puras.

export type Placement = 'top' | 'bottom'

const TOLERANCE = 8 // px extra del triángulo seguro, para perdonar pulsos imprecisos

export interface Point {
  x: number
  y: number
}
export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const cross = (p: Point, a: Point, b: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)

/** true si p está dentro del triángulo abc (incluye los bordes). */
export const inTriangle = (p: Point, a: Point, b: Point, c: Point): boolean => {
  const d1 = cross(p, a, b)
  const d2 = cross(p, b, c)
  const d3 = cross(p, c, a)
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNeg && hasPos)
}

export const inBox = (p: Point, box: Box, pad = 0): boolean =>
  p.x >= box.left - pad && p.x <= box.right + pad && p.y >= box.top - pad && p.y <= box.bottom + pad

/**
 * Zona por la que el mouse puede viajar del elemento al tooltip sin que este se cierre:
 * el triángulo entre el punto donde salió del elemento y el borde cercano del tooltip, más el
 * propio tooltip. Fuera de esa zona, el usuario no va hacia el tooltip.
 */
export const inSafeArea = (p: Point, exit: Point, tip: Box, placement: Placement): boolean => {
  if (inBox(p, tip, TOLERANCE / 2)) return true
  const edgeY = placement === 'top' ? tip.bottom : tip.top
  // El vértice se retrasa unos px (alejándose del tooltip) para tolerar temblores en la salida.
  const apex = { x: exit.x, y: exit.y + (placement === 'top' ? TOLERANCE : -TOLERANCE) }
  return inTriangle(p, apex, { x: tip.left - TOLERANCE, y: edgeY }, { x: tip.right + TOLERANCE, y: edgeY })
}

