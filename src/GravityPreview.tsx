// Both bodies move on ellipses of the same shape around their centre of mass, which is a focus of each.
const CENTRE_X = 250
const CENTRE_Y = 95
const ECCENTRICITY = 0.6
const PLANET_AXIS = 100
const STAR_AXIS = 20
const PLANET_ANGLE = 230
const GHOST_ANGLES = [140, 170, 200]
const ARROW_LENGTH = 40

// A point of the ellipse with semi-major axis `axis`, with the angle measured around the ellipse's centre. The
// planet's ellipse reaches to the left of the centre of mass and the star's, mirrored, to the right.
function pointAt(axis: number, degrees: number, side: 1 | -1) {
  const angle = (degrees * Math.PI) / 180
  const minor = axis * Math.sqrt(1 - ECCENTRICITY ** 2)
  return {
    x: CENTRE_X + side * (axis * ECCENTRICITY + axis * Math.cos(angle)),
    y: CENTRE_Y - side * minor * Math.sin(angle),
  }
}

function ellipse(axis: number, side: 1 | -1) {
  return {
    cx: CENTRE_X + side * axis * ECCENTRICITY,
    cy: CENTRE_Y,
    rx: axis,
    ry: axis * Math.sqrt(1 - ECCENTRICITY ** 2),
  }
}

const planet = pointAt(PLANET_AXIS, PLANET_ANGLE, -1)
const star = pointAt(STAR_AXIS, PLANET_ANGLE, 1)
// Direction of the planet's motion, along the tangent of its ellipse.
const slope = {
  x: PLANET_AXIS * Math.sin((PLANET_ANGLE * Math.PI) / 180),
  y: PLANET_AXIS * Math.sqrt(1 - ECCENTRICITY ** 2) * Math.cos((PLANET_ANGLE * Math.PI) / 180),
}
const slopeLength = Math.hypot(slope.x, slope.y)
const direction = { x: slope.x / slopeLength, y: slope.y / slopeLength }
const arrowTip = { x: planet.x + ARROW_LENGTH * direction.x, y: planet.y + ARROW_LENGTH * direction.y }
const headLeft = { x: arrowTip.x - 10 * direction.x - 7 * direction.y, y: arrowTip.y - 10 * direction.y + 7 * direction.x }
const headRight = { x: arrowTip.x - 10 * direction.x + 7 * direction.y, y: arrowTip.y - 10 * direction.y - 7 * direction.x }

export function GravityArt() {
  return (
    <svg viewBox="0 0 380 190" role="presentation">
      <path className="wave-grid" d="M0 38H380M0 95H380M0 152H380M38 0V190M114 0V190M190 0V190M266 0V190M342 0V190" />
      <ellipse className="gravity-art-orbit" {...ellipse(PLANET_AXIS, -1)} />
      <ellipse className="gravity-art-orbit" {...ellipse(STAR_AXIS, 1)} />
      <line className="gravity-art-link" x1={star.x} y1={star.y} x2={planet.x} y2={planet.y} />
      {GHOST_ANGLES.map((degrees, index) => {
        const ghost = pointAt(PLANET_AXIS, degrees, -1)
        return <circle key={degrees} className="gravity-art-ghost" cx={ghost.x} cy={ghost.y} r={6} opacity={0.3 + index * 0.2} />
      })}
      <circle className="gravity-art-star" cx={star.x} cy={star.y} r={13} />
      <circle className="gravity-art-planet" cx={planet.x} cy={planet.y} r={7} />
      <path className="gravity-art-centre" d={`M${CENTRE_X - 4} ${CENTRE_Y - 4}l8 8m0 -8l-8 8`} />
      <path className="gravity-art-arrow" d={`M${planet.x} ${planet.y}L${arrowTip.x} ${arrowTip.y}M${headLeft.x} ${headLeft.y}L${arrowTip.x} ${arrowTip.y}L${headRight.x} ${headRight.y}`} />
    </svg>
  )
}

export function GravityIcon() {
  return (
    <svg className="lab-card-wave" viewBox="0 0 40 40" role="presentation">
      <ellipse cx="20" cy="20" rx="15" ry="9.5" transform="rotate(-20 20 20)" />
      <circle cx="26" cy="17.8" r="3.6" fill="currentColor" />
      <circle cx="7.6" cy="27.4" r="2.2" fill="currentColor" />
    </svg>
  )
}
