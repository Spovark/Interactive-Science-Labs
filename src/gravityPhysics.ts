// Two bodies moving under their mutual gravity, seen from their centre of mass.
//
// The motion is worked out in units fixed by the start: lengths in r₀ (the separation at the start), speeds in
// √(G(m₁+m₂)/r₀) (the relative speed of a circular orbit at that separation) and energies in Gm₁m₂/r₀. In these
// units the relative motion depends only on how the bodies are launched, not on their masses; the masses only decide
// how the motion and the kinetic energy are shared between the two bodies. `orbitScales` gives the SI value of each
// unit, which is what the page shows.

export type OrbitKind = 'circle' | 'ellipse' | 'parabola' | 'hyperbola'

export type OrbitInput = {
  // k in v₀ = √(k·G(m₁+m₂)/r₀): 1 is the circular speed and 2 the escape speed.
  speedFactor: number
  // Angle in radians between the relative velocity and the line from body 1 to body 2; π/2 is perpendicular.
  angle: number
}

// The position and velocity of body 2 relative to body 1.
export type OrbitFrame = {
  x: number
  y: number
  vx: number
  vy: number
  distance: number
  speed: number
  // Kinetic energy of both bodies together, and the potential energy.
  kinetic: number
  potential: number
}

export type OrbitSample = OrbitFrame & { time: number }

export type OrbitRun = {
  kind: OrbitKind
  // The motion repeats, which every ellipse does.
  periodic: boolean
  // Length of the timeline, in units of T₀, the period of a circular orbit at the starting separation.
  duration: number
  // Period in T₀; null for open orbits.
  period: number | null
  eccentricity: number
  energy: number
  // Smallest and largest separation; the largest is Infinity for open orbits.
  nearest: number
  farthest: number
  // Evenly spaced along the orbit rather than in time, so they are close together where the bodies move fast.
  samples: OrbitSample[]
  // The whole conic of the relative motion, as far out as PATH_REACH.
  path: [number, number][]
  frameAt: (time: number) => OrbitFrame
}

// What the controls allow: k of the starting speed, and the starting angle in degrees.
export const SPEED_FACTOR_RANGE = { min: 0.3, max: 4, step: 0.01 }
export const ANGLE_RANGE = { min: 45, max: 135, step: 1 }

// Separation, in r₀, at which an open orbit stops being followed.
export const VIEW_REACH = 6
const PATH_REACH = 40
const SAMPLE_COUNT = 720
const PATH_SAMPLES = 360
const PARABOLA_TOLERANCE = 1e-9
const CIRCLE_TOLERANCE = 1e-6
const SERIES_LIMIT = 1e-3
const SCAN_STEP = 0.1
const MAX_ITERATIONS = 80
const TAU = 2 * Math.PI

// The Stumpff functions C(z) and S(z), which let one formula cover ellipses, parabolas and hyperbolas.
function stumpff(z: number): [number, number] {
  if (z > SERIES_LIMIT) {
    const root = Math.sqrt(z)
    return [(1 - Math.cos(root)) / z, (root - Math.sin(root)) / (root * z)]
  }
  if (z < -SERIES_LIMIT) {
    const root = Math.sqrt(-z)
    return [(Math.cosh(root) - 1) / -z, (Math.sinh(root) - root) / (root * -z)]
  }
  return [1 / 2 - z / 24 + z ** 2 / 720 - z ** 3 / 40320, 1 / 6 - z / 120 + z ** 2 / 5040 - z ** 3 / 362880]
}

export function solveOrbit({ speedFactor, angle }: OrbitInput): OrbitRun {
  const startVx = Math.sqrt(speedFactor) * Math.cos(angle)
  const startVy = Math.sqrt(speedFactor) * Math.sin(angle)
  // Body 2 starts at (1, 0) relative to body 1, so the radial part of the velocity is its x component.
  const radialStart = startVx
  // 1/a: positive for an ellipse, 0 for a parabola, negative for a hyperbola.
  const alpha = Math.abs(speedFactor - 2) < PARABOLA_TOLERANCE ? 0 : 2 - speedFactor
  const energy = -alpha / 2
  const parameter = startVy ** 2
  const eccentricity = Math.sqrt(Math.max(0, 1 - alpha * parameter))
  const nearest = parameter / (1 + eccentricity)
  const farthest = alpha > 0 ? parameter / (1 - eccentricity) : Infinity
  const kind: OrbitKind = alpha === 0 ? 'parabola' : alpha < 0 ? 'hyperbola' : eccentricity < CIRCLE_TOLERANCE ? 'circle' : 'ellipse'
  const periodic = alpha > 0
  // In units where a circular orbit at the starting separation takes 2π.
  const periodTime = alpha > 0 ? TAU / alpha ** 1.5 : null

  // The state after the universal anomaly has advanced by `chi` from the start; it grows steadily along the orbit.
  const stateAt = (chi: number): OrbitSample => {
    const z = alpha * chi ** 2
    const [c, s] = stumpff(z)
    const time = radialStart * chi ** 2 * c + (1 - alpha) * chi ** 3 * s + chi
    const distance = radialStart * chi * (1 - z * s) + (1 - alpha) * chi ** 2 * c + 1
    const f = 1 - chi ** 2 * c
    const g = time - chi ** 3 * s
    const fRate = (chi * (z * s - 1)) / distance
    const gRate = 1 - (chi ** 2 * c) / distance
    const vx = fRate + gRate * startVx
    const vy = gRate * startVy
    const speed = Math.hypot(vx, vy)
    return { time, x: f + g * startVx, y: g * startVy, vx, vy, distance, speed, kinetic: speed ** 2 / 2, potential: -1 / distance }
  }

  // Where the timeline ends: after one period, or where the bodies are VIEW_REACH apart and still moving apart.
  let chiEnd: number
  if (periodic) {
    chiEnd = TAU / Math.sqrt(alpha)
  } else {
    let low = 0
    let high = SCAN_STEP
    while (stateAt(high).distance < VIEW_REACH) {
      low = high
      high += SCAN_STEP
    }
    for (let index = 0; index < 50; index += 1) {
      const middle = (low + high) / 2
      if (stateAt(middle).distance < VIEW_REACH) low = middle
      else high = middle
    }
    chiEnd = high
  }
  const endTime = periodic && periodTime !== null ? periodTime : stateAt(chiEnd).time

  // Solves Kepler's equation for the universal anomaly. Time grows with it at the rate of the separation, which is
  // never below `nearest`, so Newton's method is kept inside a bracket that always holds the answer.
  const chiAt = (time: number) => {
    let low = 0
    let high = Math.min(chiEnd, time / nearest)
    let chi = Math.min(high, time)
    for (let index = 0; index < MAX_ITERATIONS; index += 1) {
      const state = stateAt(chi)
      const error = state.time - time
      if (Math.abs(error) < 1e-12 * (1 + time)) break
      if (error > 0) high = chi
      else low = chi
      const next = chi - error / state.distance
      chi = next > low && next < high ? next : (low + high) / 2
    }
    return chi
  }

  const frameAt = (time: number): OrbitFrame => {
    const elapsed = time * TAU
    const within = periodic ? ((elapsed % endTime) + endTime) % endTime : Math.min(Math.max(elapsed, 0), endTime)
    return stateAt(chiAt(within))
  }

  const samples = Array.from({ length: SAMPLE_COUNT + 1 }, (_, index) => {
    const state = stateAt((chiEnd * index) / SAMPLE_COUNT)
    return { ...state, time: state.time / TAU }
  })

  // The conic about its focus, r = p / (1 + e cos ν), turned so that ν = 0 points at the nearest point.
  const turn = eccentricity < CIRCLE_TOLERANCE ? 0 : Math.atan2(-startVx * startVy, parameter - 1)
  const edge = eccentricity < CIRCLE_TOLERANCE ? -1 : Math.min(1, Math.max(-1, (parameter / PATH_REACH - 1) / eccentricity))
  const sweep = Math.acos(edge)
  const path = Array.from({ length: PATH_SAMPLES + 1 }, (_, index): [number, number] => {
    const anomaly = -sweep + (2 * sweep * index) / PATH_SAMPLES
    const radius = parameter / (1 + eccentricity * Math.cos(anomaly))
    return [radius * Math.cos(anomaly + turn), radius * Math.sin(anomaly + turn)]
  })

  return {
    kind,
    periodic,
    duration: endTime / TAU,
    period: periodTime === null ? null : periodTime / TAU,
    eccentricity,
    energy,
    nearest,
    farthest,
    samples,
    path,
    frameAt,
  }
}

export const GRAVITATIONAL_CONSTANT = 6.674e-11

// The SI value of each unit of the motion, for masses in kg and a starting separation in m: metres, m/s, seconds
// (T₀, the period of a circular orbit at the starting separation) and joules.
export function orbitScales(massOne: number, massTwo: number, separation: number) {
  const speed = Math.sqrt((GRAVITATIONAL_CONSTANT * (massOne + massTwo)) / separation)
  return {
    length: separation,
    speed,
    time: (TAU * separation) / speed,
    energy: (GRAVITATIONAL_CONSTANT * massOne * massTwo) / separation,
  }
}

export type OrbitScales = ReturnType<typeof orbitScales>

// The power of ten of the largest size the potential energy reaches in a motion, in joules; every energy of that
// motion is shown in this power of ten.
export function energyPower(run: OrbitRun, scales: OrbitScales) {
  return Math.floor(Math.log10(scales.energy / run.nearest) + 1e-9)
}

// How the two bodies share the relative motion: body 2 moves `two` of it one way and body 1 `one` of it the other
// way. Their kinetic energies are shared the same way.
export function massShares(massOne: number, massTwo: number) {
  const total = massOne + massTwo
  return { one: massTwo / total, two: massOne / total }
}
