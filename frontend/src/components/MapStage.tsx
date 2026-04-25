import { useWellsContext } from '../context/WellsContext'
import { MapSpatialLoadingOverlay } from './MapSpatialLoadingOverlay'
import { WellsMap } from './WellsMap'
import './MapStage.css'

export function MapStage() {
  const {
    chatWellSiglas,
    clearChatFilters,
    filters,
    chatAssistantFilterActive,
    mapSpatialLoading,
  } = useWellsContext()
  const siglas = chatWellSiglas ?? []
  const siglaFilterActive = siglas.length > 0

  const nEmp = filters.empresa.length
  const nProv = filters.provincia.length
  const filterBits: string[] = []
  if (nEmp) filterBits.push(`${nEmp} empresa${nEmp === 1 ? '' : 's'}`)
  if (nProv) filterBits.push(`${nProv} provincia${nProv === 1 ? '' : 's'}`)
  const filterCaption = filterBits.length ? filterBits.join(' · ') : 'sin filtros de sidebar'

  return (
    <main className="map-stage" aria-label="Vista de mapa">
      {chatAssistantFilterActive ? (
        <div className="map-chat-filter-bar">
          <span className="map-chat-filter-label">
            {siglaFilterActive
              ? `Mapa: inclusión por chat · ${siglas.length} sigla${
                  siglas.length === 1 ? '' : 's'
                }`
              : 'Filtros de sidebar sugeridos por el chat'}
          </span>
          <button
            type="button"
            className="map-chat-filter-clear"
            onClick={clearChatFilters}
          >
            Limpiar filtros de Chat
          </button>
        </div>
      ) : null}
      <div className="map-leaflet-shell">
        <WellsMap />
        {mapSpatialLoading ? <MapSpatialLoadingOverlay /> : null}
      </div>
      <p className="map-caption">
        {siglaFilterActive
          ? `Mostrando solo: ${siglas.slice(0, 5).join(', ')}${
              siglas.length > 5 ? '…' : ''
            } · ${filterCaption}`
          : `Mapa · V2 · todos los pozos · ${filterCaption}`}
      </p>
    </main>
  )
}
