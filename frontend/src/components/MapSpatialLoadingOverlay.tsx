import './MapSpatialLoadingOverlay.css'

export function MapSpatialLoadingOverlay() {
  return (
    <div
      className="map-spatial-loading"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="map-spatial-loading-skeleton" aria-hidden />
      <div className="map-spatial-loading-panel">
        <div className="map-spatial-loading-spinner" aria-hidden />
        <p className="map-spatial-loading-text">Cargando pozos desde DuckDB…</p>
      </div>
      <span className="visually-hidden">Cargando datos del mapa</span>
    </div>
  )
}
