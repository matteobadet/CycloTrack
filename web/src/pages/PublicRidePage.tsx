import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { MapContainer, TileLayer, Polyline } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import axios from 'axios'
import { RidePoint, Ride } from '@/lib/types'
import { formatDuration, formatDate } from '@/lib/utils'
import { Bike, Mountain, Flame, Zap, Heart } from 'lucide-react'
import PlanAiAdvice from '@/components/PlanAiAdvice'

const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:5002'
const publicApi = axios.create({ baseURL: BASE })

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-gray-50 rounded-lg p-3 text-center">
      <p className="text-lg font-bold text-gray-900">{value}</p>
      <p className="text-xs text-gray-400 mt-1">{label}</p>
    </div>
  )
}

export default function PublicRidePage() {
  const { id } = useParams<{ id: string }>()

  const { data, isLoading, isError } = useQuery<{ ride: Ride; points: RidePoint[] }>({
    queryKey: ['public-ride', id],
    queryFn: () => publicApi.get(`/rides/${id}/public`).then(r => r.data),
  })

  if (isLoading) return (
    <div className="min-h-screen flex items-center justify-center text-gray-400">
      <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  if (isError || !data) return (
    <div className="min-h-screen flex flex-col items-center justify-center text-gray-500 gap-3">
      <Bike size={40} className="opacity-30" />
      <p>Cette sortie n'est pas accessible.</p>
    </div>
  )

  const { ride, points } = data
  const coords = points.map(p => [p.lat, p.lng] as [number, number])
  const center = coords.length ? coords[Math.floor(coords.length / 2)] : [46.2, 2.2] as [number, number]

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2 text-blue-600 font-bold text-lg">
          <Bike size={20} />
          CycloTrack
        </div>
        <Link to="/register" className="text-sm bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700">
          Créer mon compte gratuit
        </Link>
      </div>

      <div className="max-w-3xl mx-auto p-6">
        {/* Title */}
        <div className="mb-5">
          <p className="text-sm text-gray-400 mb-1">Sortie de {ride.userPseudo}</p>
          <h1 className="text-2xl font-bold text-gray-900">{formatDate(ride.startedAt)}</h1>
          <p className="text-gray-400 text-sm">{formatDuration(ride.durationSec)}</p>
        </div>

        {/* Map */}
        {coords.length > 1 && (
          <div className="rounded-xl overflow-hidden border mb-5 h-64">
            <MapContainer center={center} zoom={13} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Polyline positions={coords} color="#2563eb" weight={4} />
            </MapContainer>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3 mb-5">
          <Stat label="Distance" value={`${ride.distanceKm.toFixed(1)} km`} />
          <Stat label="Vitesse moy." value={`${ride.avgSpeedKmh.toFixed(1)} km/h`} />
          <Stat label="Vitesse max" value={`${ride.maxSpeedKmh.toFixed(1)} km/h`} />
          <Stat label="Dénivelé +" value={`${ride.elevationGainM.toFixed(0)} m`} />
          <Stat label="Dénivelé -" value={`${ride.elevationLossM.toFixed(0)} m`} />
          <Stat label="Calories" value={`${ride.caloriesBurned.toFixed(0)} kcal`} />
          {ride.avgWatts != null && <Stat label="Puissance moy." value={`${ride.avgWatts.toFixed(0)} W`} />}
          {ride.avgBpm != null && <Stat label="FC moy." value={`${ride.avgBpm} bpm`} />}
          {ride.avgCadenceRpm != null && <Stat label="Cadence moy." value={`${ride.avgCadenceRpm.toFixed(0)} rpm`} />}
        </div>

        {/* AI analysis */}
        {ride.aiAnalysis && (
          <div className="bg-white rounded-xl border p-5 mb-5">
            <h2 className="font-semibold mb-4 text-gray-900 flex items-center gap-2">
              🧠 Analyse coach IA
            </h2>
            <PlanAiAdvice advice={ride.aiAnalysis} />
          </div>
        )}

        {/* CTA */}
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-5 text-center">
          <div className="flex justify-center gap-4 mb-3 text-blue-600">
            <Mountain size={20} /><Flame size={20} /><Zap size={20} /><Heart size={20} />
          </div>
          <p className="font-semibold text-gray-900 mb-1">Suis tes propres sorties sur CycloTrack</p>
          <p className="text-sm text-gray-500 mb-4">GPS, puissance, FC, coaching IA personnalisé et bien plus.</p>
          <Link to="/register" className="inline-block bg-blue-600 text-white px-6 py-2.5 rounded-lg font-medium hover:bg-blue-700">
            Commencer gratuitement
          </Link>
        </div>
      </div>
    </div>
  )
}
