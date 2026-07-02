import { encodePolyline, haversineM } from './routing'
import type { RidePoint } from './types'

function xmlEsc(s: string) {
  return s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!))
}

export function exportRideToGpx(name: string, points: RidePoint[]): string {
  const trkpts = points.map(p => {
    let s = `\n      <trkpt lat="${p.lat}" lon="${p.lng}">`
    if (p.altitudeM != null) s += `<ele>${p.altitudeM.toFixed(1)}</ele>`
    s += `<time>${new Date(p.timestamp).toISOString()}</time>`
    if (p.bpm != null || p.cadenceRpm != null) {
      s += `<extensions><gpxtpx:TrackPointExtension xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">`
      if (p.bpm != null) s += `<gpxtpx:hr>${p.bpm}</gpxtpx:hr>`
      if (p.cadenceRpm != null) s += `<gpxtpx:cad>${Math.round(p.cadenceRpm)}</gpxtpx:cad>`
      s += `</gpxtpx:TrackPointExtension></extensions>`
    }
    s += `</trkpt>`
    return s
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CycloTrack" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>${xmlEsc(name)}</name>\n    <trkseg>${trkpts}\n    </trkseg>\n  </trk>\n</gpx>`
}

export function exportPlanToGpx(title: string, coords: [number, number][], elevProfile: { dist: number; alt: number }[]): string {
  const totalDist = elevProfile.length > 0 ? elevProfile[elevProfile.length - 1].dist : 0
  const trkpts = coords.map((c, i) => {
    const distKm = coords.length > 1 ? (i / (coords.length - 1)) * totalDist : 0
    let alt: number | null = null
    if (elevProfile.length > 0) {
      const after = elevProfile.find(p => p.dist >= distKm)
      const before = [...elevProfile].reverse().find(p => p.dist <= distKm)
      if (after && before) alt = after.dist === before.dist ? after.alt : before.alt + (after.alt - before.alt) * ((distKm - before.dist) / (after.dist - before.dist))
      else alt = after?.alt ?? before?.alt ?? null
    }
    let s = `\n      <trkpt lat="${c[0]}" lon="${c[1]}">`
    if (alt != null) s += `<ele>${alt.toFixed(1)}</ele>`
    return s + `</trkpt>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CycloTrack" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>${xmlEsc(title)}</name>\n    <trkseg>${trkpts}\n    </trkseg>\n  </trk>\n</gpx>`
}

export function downloadGpx(content: string, filename: string) {
  const blob = new Blob([content], { type: 'application/gpx+xml' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

export interface GpxRouteData {
  coords: [number, number][]
  elevations: number[]
  elevProfile: { dist: number; alt: number }[]
  distanceKm: number
  elevationGainM: number
  elevationLossM: number
  encodedPolyline: string
  durationEstMin: number
  keyPoints: { distKm: number; altM: number }[]
}

export function parseGpx(text: string): GpxRouteData {
  const parser = new DOMParser()
  const doc = parser.parseFromString(text, 'text/xml')

  const trkpts = [...doc.querySelectorAll('trkpt')]
  if (trkpts.length < 2) throw new Error('Le fichier GPX ne contient pas de tracé (trkpt).')

  const coords: [number, number][] = trkpts.map(pt => [
    parseFloat(pt.getAttribute('lat')!),
    parseFloat(pt.getAttribute('lon')!),
  ])
  const elevations: number[] = trkpts.map(pt => {
    const ele = pt.querySelector('ele')
    return ele ? parseFloat(ele.textContent!) : 0
  })

  // Compute distance, gain, loss
  let distanceKm = 0
  let elevationGainM = 0
  let elevationLossM = 0
  const cumDist: number[] = [0]

  for (let i = 1; i < coords.length; i++) {
    const d = haversineM(coords[i - 1], coords[i]) / 1000
    distanceKm += d
    cumDist.push(distanceKm)
    const delta = elevations[i] - elevations[i - 1]
    if (delta > 0.5) elevationGainM += delta
    else if (delta < -0.5) elevationLossM += Math.abs(delta)
  }

  // Elevation profile (sampled)
  const step = Math.max(1, Math.floor(coords.length / 120))
  const elevProfile: { dist: number; alt: number }[] = []
  for (let i = 0; i < coords.length; i++) {
    if (i % step === 0) elevProfile.push({ dist: parseFloat(cumDist[i].toFixed(2)), alt: Math.round(elevations[i]) })
  }

  const keyStep = Math.max(1, Math.floor(elevProfile.length / 15))
  const keyPoints = elevProfile.filter((_, i) => i % keyStep === 0).map(p => ({ distKm: p.dist, altM: p.alt }))

  const durationEstMin = Math.round(distanceKm / 18 * 60)
  const encodedPolyline = encodePolyline(coords)

  return { coords, elevations, elevProfile, distanceKm, elevationGainM, elevationLossM, encodedPolyline, durationEstMin, keyPoints }
}
