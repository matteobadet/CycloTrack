import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/axios'
import { useAuthStore } from '@/stores/authStore'
import { Loader2, MapPin, Plus, CheckCircle2, Trash2, Calendar, Clock, Copy, Brain, Bike, Mountain, ArrowRight } from 'lucide-react'

interface PlannedRide {
  id: string
  title: string
  plannedAt: string | null
  distanceKm: number
  elevationGainM: number
  elevationLossM: number
  estimatedDurationMin: number
  isCompleted: boolean
  createdAt: string
}

interface AiSuggestion {
  distanceKm: number
  elevationGainM: number
  durationEstMin: number
  type: string
  intensity: 'beginner' | 'medium' | 'hard' | 'pro'
  title: string
  reasoning: string
  waypoints?: [number, number][]
}


function DaysUntil({ date }: { date: string }) {
  const diff = Math.ceil((new Date(date).getTime() - Date.now()) / 86400000)
  if (diff < 0) return <span className="text-xs text-gray-400 dark:text-slate-500">Passé</span>
  if (diff === 0) return <span className="text-xs font-semibold text-orange-500">Aujourd'hui !</span>
  if (diff === 1) return <span className="text-xs font-semibold text-orange-400">Demain</span>
  if (diff <= 7) return <span className="text-xs font-medium text-blue-500 dark:text-blue-400">Dans {diff} jours</span>
  return <span className="text-xs text-gray-400 dark:text-slate-500">Dans {diff} jours</span>
}

const INTENSITY_LABEL: Record<string, string> = {
  beginner: '🟢 Débutant',
  medium: '🔵 Médium',
  hard: '🟠 Difficile',
  pro: '🔴 Pro',
}

const DURATION_OPTIONS = [
  { value: 60,  label: '1h' },
  { value: 90,  label: '1h30' },
  { value: 120, label: '2h' },
  { value: 180, label: '3h' },
  { value: 240, label: '4h' },
  { value: 300, label: '5h+' },
]

const DIFFICULTY_OPTIONS = [
  { value: 'beginner', label: '🟢 Débutant' },
  { value: 'medium',   label: '🔵 Médium' },
  { value: 'hard',     label: '🟠 Difficile' },
  { value: 'pro',      label: '🔴 Pro' },
]

function AiSuggestionCard({ onCreatePlan }: { onCreatePlan: (s: AiSuggestion) => void }) {
  const user = useAuthStore(s => s.user)
  const hasLocation = !!(user?.homeLat && user?.homeLng)
  const [durationMin, setDurationMin] = useState<number>(120)
  const [difficulty, setDifficulty] = useState<string>('medium')

  const { data, isLoading, refetch } = useQuery<AiSuggestion>({
    queryKey: ['plan-suggest', user?.homeLat, user?.homeLng, durationMin, difficulty],
    queryFn: () => {
      const p = new URLSearchParams()
      if (hasLocation) { p.set('lat', String(user!.homeLat)); p.set('lng', String(user!.homeLng)) }
      p.set('durationMin', String(durationMin))
      p.set('difficulty', difficulty)
      return api.get(`/plan/suggest?${p}`).then(r => r.data)
    },
    staleTime: 1000 * 60 * 5,
  })

  if (!hasLocation) return (
    <div className="bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-5 mb-6 flex items-start gap-3">
      <Brain size={16} className="text-gray-400 dark:text-slate-500 mt-0.5 shrink-0" />
      <div>
        <p className="text-sm font-medium text-gray-700 dark:text-slate-300">Suggestion IA sans localisation</p>
        <p className="text-xs text-gray-400 dark:text-slate-500 mt-0.5">
          Configure ta <Link to="/profile" className="text-blue-500 hover:underline">zone de départ dans ton profil</Link> pour recevoir une suggestion adaptée à ton terrain local.
        </p>
      </div>
    </div>
  )

  if (isLoading) return (
    <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-700 rounded-xl p-5 mb-6 flex items-center gap-3">
      <Loader2 size={16} className="animate-spin text-purple-500" />
      <p className="text-sm text-purple-700 dark:text-purple-300">Le coach IA analyse tes sorties récentes...</p>
    </div>
  )

  if (!data) return null

  return (
    <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-700 rounded-xl p-5 mb-6">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <Brain size={16} className="text-purple-600 dark:text-purple-400" />
        <span className="text-sm font-semibold text-purple-800 dark:text-purple-300">Suggestion du coach IA</span>
        <div className="ml-auto flex items-center gap-2 flex-wrap justify-end">
          <div className="flex rounded-lg overflow-hidden border border-purple-200 dark:border-purple-700 text-xs">
            {DURATION_OPTIONS.map(opt => (
              <button
                key={opt.value}
                onClick={() => setDurationMin(opt.value)}
                className={`px-2.5 py-1 transition-colors ${durationMin === opt.value ? 'bg-purple-600 text-white' : 'text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/30'}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex rounded-lg overflow-hidden border border-purple-200 dark:border-purple-700 text-xs">
            {DIFFICULTY_OPTIONS.map(opt => (
              <button
                key={opt.value}
                onClick={() => setDifficulty(opt.value)}
                className={`px-2.5 py-1 transition-colors ${difficulty === opt.value ? 'bg-purple-600 text-white' : 'text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/30'}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button onClick={() => refetch()} className="text-xs text-purple-500 hover:underline">Actualiser</button>
        </div>
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <p className="font-semibold text-gray-900 dark:text-white mb-0.5">{data.title}</p>
          <div className="flex gap-3 text-sm text-gray-500 dark:text-slate-400 mb-2">
            <span className="flex items-center gap-1"><Bike size={13} />{data.distanceKm?.toFixed(0)} km</span>
            <span className="flex items-center gap-1"><Mountain size={13} />+{data.elevationGainM?.toFixed(0)} m</span>
            {data.intensity && <span>{INTENSITY_LABEL[data.intensity] ?? data.intensity}</span>}
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 italic">{data.reasoning}</p>
        </div>
        <button
          onClick={() => onCreatePlan(data)}
          className="flex items-center gap-1.5 bg-purple-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-purple-700 whitespace-nowrap shrink-0"
        >
          <ArrowRight size={13} /> Planifier
        </button>
      </div>
    </div>
  )
}

export default function PlansListPage() {
  const navigate = useNavigate()
  const [plans, setPlans] = useState<PlannedRide[]>([])
  const [loading, setLoading] = useState(true)
  const [completing, setCompleting] = useState<string | null>(null)
  const [duplicating, setDuplicating] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    try {
      const res = await api.get('/plan')
      setPlans(res.data)
    } finally {
      setLoading(false)
    }
  }

  async function deletePlan(id: string) {
    await api.delete(`/plan/${id}`)
    setPlans(p => p.filter(x => x.id !== id))
  }

  async function markCompleted(id: string) {
    setCompleting(id)
    try {
      await api.patch(`/plan/${id}/complete`)
      setPlans(p => p.map(x => x.id === id ? { ...x, isCompleted: true } : x))
    } finally {
      setCompleting(null)
    }
  }

  async function duplicatePlan(id: string) {
    setDuplicating(id)
    try {
      const res = await api.post(`/plan/${id}/duplicate`)
      navigate(`/plans/${res.data.id}`)
    } finally {
      setDuplicating(null)
    }
  }

  function handleCreateFromSuggestion(s: AiSuggestion) {
    navigate('/plan', { state: { suggestion: s } })
  }

  useEffect(() => { load() }, [])

  if (loading) return <div className="p-8 flex items-center gap-2 text-gray-400"><Loader2 size={16} className="animate-spin" /> Chargement...</div>

  const upcoming = plans.filter(p => !p.isCompleted)
  const done = plans.filter(p => p.isCompleted)

  return (
    <div className="p-6 md:p-8 max-w-3xl">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Mes planifications</h1>
          <p className="text-sm text-gray-400 dark:text-slate-500 mt-1">Sorties planifiées — retrouvez-les sur mobile pour le suivi.</p>
        </div>
        <button
          onClick={() => navigate('/plan')}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
        >
          <Plus size={15} />
          Nouvelle sortie
        </button>
      </div>

      {/* AI suggestion */}
      <AiSuggestionCard onCreatePlan={handleCreateFromSuggestion} />

      {plans.length === 0 ? (
        <div className="text-center py-16 text-gray-400 dark:text-slate-500">
          <MapPin size={40} className="mx-auto mb-3 opacity-30" />
          <p>Aucune sortie planifiée</p>
          <button onClick={() => navigate('/plan')} className="mt-4 text-blue-600 dark:text-blue-400 text-sm">Planifier ma première sortie →</button>
        </div>
      ) : (
        <div className="space-y-6">
          {upcoming.length > 0 && (
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500 mb-3">À venir ({upcoming.length})</h2>
              <div className="space-y-3">
                {upcoming.map(p => (
                  <div
                    key={p.id}
                    onClick={() => navigate(`/plans/${p.id}`)}
                    className="bg-white dark:bg-slate-800 border dark:border-slate-700 rounded-xl p-5 cursor-pointer hover:shadow-md transition-shadow"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-gray-900 dark:text-white">{p.title}</h3>
                          {p.plannedAt && <DaysUntil date={p.plannedAt} />}
                        </div>
                        {p.plannedAt && (
                          <div className="flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 mt-1">
                            <Calendar size={11} />
                            {new Date(p.plannedAt).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                        <div className="flex gap-4 mt-2 text-sm text-gray-500 dark:text-slate-400">
                          <span>{p.distanceKm.toFixed(1)} km</span>
                          <span>↑ {p.elevationGainM.toFixed(0)} m</span>
                          <span>↓ {p.elevationLossM.toFixed(0)} m</span>
                          <span>{Math.floor(p.estimatedDurationMin / 60)}h{String(p.estimatedDurationMin % 60).padStart(2, '0')}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                        <button
                          onClick={() => markCompleted(p.id)}
                          disabled={completing === p.id}
                          title="Marquer comme effectuée"
                          className="p-2 text-gray-300 dark:text-slate-600 hover:text-green-500 dark:hover:text-green-400 transition-colors disabled:opacity-50"
                        >
                          {completing === p.id ? <Loader2 size={15} className="animate-spin" /> : <Clock size={15} />}
                        </button>
                        <button
                          onClick={() => deletePlan(p.id)}
                          className="p-2 text-gray-300 dark:text-slate-600 hover:text-red-500 dark:hover:text-red-400 transition-colors"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {done.length > 0 && (
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500 mb-3">Effectuées ({done.length})</h2>
              <div className="space-y-2">
                {done.map(p => (
                  <div
                    key={p.id}
                    onClick={() => navigate(`/plans/${p.id}`)}
                    className="bg-white dark:bg-slate-800 border dark:border-slate-700 rounded-xl p-4 cursor-pointer hover:shadow-md transition-shadow opacity-70 hover:opacity-100"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 size={15} className="text-green-500 shrink-0" />
                        <span className="font-medium text-gray-900 dark:text-white truncate">{p.title}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                        <div className="flex gap-3 text-sm text-gray-400 dark:text-slate-500 mr-2">
                          <span>{p.distanceKm.toFixed(1)} km</span>
                          <span>↑ {p.elevationGainM.toFixed(0)} m</span>
                        </div>
                        <button
                          onClick={() => duplicatePlan(p.id)}
                          disabled={duplicating === p.id}
                          title="Dupliquer cette planification"
                          className="p-2 text-gray-300 dark:text-slate-600 hover:text-blue-500 dark:hover:text-blue-400 transition-colors disabled:opacity-50"
                        >
                          {duplicating === p.id ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                        </button>
                        <button
                          onClick={() => deletePlan(p.id)}
                          className="p-2 text-gray-300 dark:text-slate-600 hover:text-red-500 transition-colors"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
