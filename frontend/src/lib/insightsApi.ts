export type InsightLogRow = {
  fecha: string
  pregunta: string
  tokens_prompt: number
  tokens_completion: number
  costo_estimado_usd: number
}

export type InsightsStats = {
  total_consultas: number
  total_tokens: number
  gasto_total_usd: number
  ultimas_consultas: InsightLogRow[]
}

/**
 * Origen del backend sin barra final (ej. http://127.0.0.1:8000).
 * Vacío = rutas relativas `/api/...` (proxy de Vite en dev/preview).
 * Definí `VITE_API_ORIGIN` en `.env` si servís el frontend sin proxy.
 */
const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN as string | undefined)?.replace(/\/$/, '') ?? ''

const INSIGHTS_STATS_PATH = '/api/insights/stats'

export function getInsightsStatsUrl(): string {
  if (API_ORIGIN) return `${API_ORIGIN}${INSIGHTS_STATS_PATH}`
  return INSIGHTS_STATS_PATH
}

export async function fetchInsightsStats(): Promise<InsightsStats> {
  const url = getInsightsStatsUrl()
  const res = await fetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Insights ${res.status}`)
  }
  return res.json() as Promise<InsightsStats>
}
