export type FilterOptionsPayload = {
  empresas: string[]
  provincias: string[]
}

export async function fetchFilterOptions(anio: number): Promise<FilterOptionsPayload> {
  const res = await fetch(`/api/filter-options?anio=${encodeURIComponent(String(anio))}`)
  if (!res.ok) {
    const t = await res.text()
    throw new Error(t || `HTTP ${res.status}`)
  }
  return (await res.json()) as FilterOptionsPayload
}
