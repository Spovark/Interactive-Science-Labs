// Numbers in scientific notation, for quantities that span many orders of magnitude.

// The power of ten of a value: 3.84e8 gives 8.
export function powerOfTen(value: number) {
  return value === 0 ? 0 : Math.floor(Math.log10(Math.abs(value)) + 1e-9)
}

// Splits a positive value into a mantissa from 1 up to 10, rounded to `digits` decimals, and a power of ten.
export function splitScientific(value: number, digits = 2) {
  let exponent = powerOfTen(value)
  let mantissa = Number((value / 10 ** exponent).toFixed(digits))
  if (Math.abs(mantissa) >= 10) {
    mantissa /= 10
    exponent += 1
  }
  return { mantissa, exponent }
}

// KaTeX source such as 3.84\times10^{8}, with a unit when one is given.
export function scientificTex(value: number, unit?: string, digits = 2) {
  const tail = unit ? `\\ \\text{${unit}}` : ''
  if (value === 0) return `0${tail}`
  const { mantissa, exponent } = splitScientific(value, digits)
  return `${mantissa.toFixed(digits)}\\times10^{${exponent}}${tail}`
}

// A round value of the form 1, 2 or 5 times a power of ten, no larger than `value`.
export function roundDown125(value: number) {
  const exponent = powerOfTen(value)
  const lead = [5, 2, 1].find((step) => step * 10 ** exponent <= value) ?? 1
  return { lead, exponent, value: lead * 10 ** exponent }
}
