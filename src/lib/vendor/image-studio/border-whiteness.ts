/* china-luo/ImageStudioRemasteredVersion @ d3622ac, productImageCheck.ts. MIT. See docs/third-party. */
export interface BorderWhitenessResult {
  whiteRatio: number
  avgLuminance: number
  isPureWhite: boolean
  status: 'pass' | 'near-white' | 'non-white'
}

export function analyzeBorderWhiteness(rgba: Uint8ClampedArray, width: number, height: number): BorderWhitenessResult {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return { whiteRatio: 0, avgLuminance: 0, isPureWhite: false, status: 'non-white' }
  }

  const band = Math.max(2, Math.min(24, Math.round(Math.min(width, height) * 0.03)))
  let total = 0
  let pureWhiteCount = 0
  let nearWhiteCount = 0
  let lumSum = 0

  for (let y = 0; y < height; y++) {
    const isTopOrBottom = y < band || y >= height - band
    for (let x = 0; x < width; x++) {
      if (!isTopOrBottom && x >= band && x < width - band) continue
      const idx = (y * width + x) * 4
      const r = rgba[idx]!
      const g = rgba[idx + 1]!
      const b = rgba[idx + 2]!
      const a = rgba[idx + 3]!
      total++
      if (a < 16) continue
      const lum = (r + g + b) / 3
      lumSum += lum
      if (r >= 248 && g >= 248 && b >= 248 && a >= 250) {
        pureWhiteCount++
      }
      if (Math.min(r, g, b) >= 226 && Math.max(r, g, b) - Math.min(r, g, b) <= 28 && a >= 240) {
        nearWhiteCount++
      }
    }
  }

  if (total === 0) {
    return { whiteRatio: 0, avgLuminance: 0, isPureWhite: false, status: 'non-white' }
  }

  const whiteRatio = pureWhiteCount / total
  const nearWhiteRatio = nearWhiteCount / total
  const avgLuminance = lumSum / total
  const isPureWhite = whiteRatio >= 0.92 && avgLuminance >= 250
  const status = isPureWhite
    ? 'pass'
    : nearWhiteRatio >= 0.7 || (avgLuminance >= 225 && whiteRatio >= 0.4)
      ? 'near-white'
      : 'non-white'

  return {
    whiteRatio,
    avgLuminance,
    isPureWhite,
    status,
  }
}

export interface PurifyWhiteBackgroundOptions {
  /** Minimum R/G/B value to treat a perimeter pixel as off-white background (default 226). */
  minChannel?: number
  /** Maximum channel spread (max(R,G,B) - min(R,G,B)) for near-neutral off-white background (default 28). */
  maxChroma?: number
}

export function purifyWhiteBackgroundPixels(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: PurifyWhiteBackgroundOptions = {},
): { rgba: Uint8ClampedArray; modifiedPixels: number } {
  const rgba = new Uint8ClampedArray(sourceRgba)
  const totalPixels = width * height
  if (width <= 0 || height <= 0 || rgba.length < totalPixels * 4) {
    return { rgba, modifiedPixels: 0 }
  }

  const minChannel = options.minChannel ?? 226
  const maxChroma = options.maxChroma ?? 28
  const visited = new Uint8Array(totalPixels)
  const queue = new Int32Array(totalPixels)
  let head = 0
  let tail = 0

  const isBackgroundCandidate = (pixelIndex: number) => {
    const offset = pixelIndex * 4
    const a = rgba[offset + 3]!
    if (a < 16) return true
    const r = rgba[offset]!
    const g = rgba[offset + 1]!
    const b = rgba[offset + 2]!
    const min = Math.min(r, g, b)
    const max = Math.max(r, g, b)
    return min >= minChannel && max - min <= maxChroma
  }

  const enqueueIfCandidate = (pixelIndex: number) => {
    if (visited[pixelIndex] || !isBackgroundCandidate(pixelIndex)) return
    visited[pixelIndex] = 1
    queue[tail++] = pixelIndex
  }

  for (let x = 0; x < width; x++) {
    enqueueIfCandidate(x)
    if (height > 1) enqueueIfCandidate((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfCandidate(y * width)
    if (width > 1) enqueueIfCandidate(y * width + (width - 1))
  }

  while (head < tail) {
    const index = queue[head++]!
    const x = index % width
    const y = (index - x) / width
    if (x > 0) enqueueIfCandidate(index - 1)
    if (x + 1 < width) enqueueIfCandidate(index + 1)
    if (y > 0) enqueueIfCandidate(index - width)
    if (y + 1 < height) enqueueIfCandidate(index + width)
  }

  let modifiedPixels = 0
  for (let i = 0; i < tail; i++) {
    const index = queue[i]!
    const offset = index * 4
    if (rgba[offset] !== 255 || rgba[offset + 1] !== 255 || rgba[offset + 2] !== 255 || rgba[offset + 3] !== 255) {
      rgba[offset] = 255
      rgba[offset + 1] = 255
      rgba[offset + 2] = 255
      rgba[offset + 3] = 255
      modifiedPixels++
    }
  }

  // Soft 1-pixel fringe feathering for anti-aliased bright edge pixels directly touching background.
  const fringeOffsets = [-1, 1, -width, width]
  for (let i = 0; i < tail; i++) {
    const index = queue[i]!
    const x = index % width
    const y = (index - x) / width
    for (const delta of fringeOffsets) {
      if (delta === -1 && x === 0) continue
      if (delta === 1 && x + 1 >= width) continue
      if (delta === -width && y === 0) continue
      if (delta === width && y + 1 >= height) continue
      const neighbor = index + delta
      if (visited[neighbor]) continue
      const offset = neighbor * 4
      const r = rgba[offset]!
      const g = rgba[offset + 1]!
      const b = rgba[offset + 2]!
      const min = Math.min(r, g, b)
      const max = Math.max(r, g, b)
      if (min >= 205 && max - min <= maxChroma + 8) {
        rgba[offset] = Math.round((r + 255) / 2)
        rgba[offset + 1] = Math.round((g + 255) / 2)
        rgba[offset + 2] = Math.round((b + 255) / 2)
        rgba[offset + 3] = 255
        modifiedPixels++
      }
    }
  }

  return { rgba, modifiedPixels }
}
