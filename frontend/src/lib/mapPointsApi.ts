import type { WellFilters } from '../types/filters'

export type MapPoint = {
  sigla: string
  latitud: number
  longitud: number
}

export type FetchMapPointsOptions = {
  /** True: API sin límite (sync chat). False: LIMIT 5000 ordenado por prod_pet. */
  forChat?: boolean
}

export async function fetchMapPoints(
  anio: number,
  filters: WellFilters,
  options?: FetchMapPointsOptions,
): Promise<MapPoint[]> {
  const params = new URLSearchParams()
  params.set('anio', String(anio))
  if (options?.forChat) params.set('for_chat', 'true')
  for (const e of filters.empresa) {
    const s = e.trim()
    if (s) params.append('empresa', s)
  }
  for (const p of filters.provincia) {
    const s = p.trim()
    if (s) params.append('provincia', s)
  }
  const res = await fetch(`/api/map/points?${params.toString()}`)
  if (!res.ok) {
    const t = await res.text()
    throw new Error(t || `HTTP ${res.status}`)
  }
  return (await res.json()) as MapPoint[]
}
