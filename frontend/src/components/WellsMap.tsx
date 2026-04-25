import L, { type PathOptions } from 'leaflet'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet'

import { useWellsContext } from '../context/WellsContext'
import { fetchMapPoints, type MapPoint } from '../lib/mapPointsApi'
import { emptyWellFilters } from '../types/filters'
import './WellsMap.css'

const NEUQUINA_CENTER: [number, number] = [-38.45, -68.52]
const DEFAULT_ZOOM = 7
/** Zoom fijo al enfocar pozo(s) desde el chat (respuesta reciente). */
const CHAT_FOCUS_ZOOM = 15

/** Referencia estable para Leaflet: evita recrear pathOptions en cada render. */
const WELL_MARKER_PATH = {
  color: '#2563eb',
  weight: 1,
  fillColor: '#3b82f6',
  fillOpacity: 0.72,
} as const

/** Marcadores del chat: fuera del cluster, más visibles encima del mapa. */
const CHAT_WELL_MARKER_PATH = {
  color: '#c2410c',
  weight: 2,
  fillColor: '#f97316',
  fillOpacity: 0.9,
} as const

const WellMarkersLayer = memo(
  function WellMarkersLayer({
    points,
    pathOptions = WELL_MARKER_PATH,
    radius = 6,
  }: {
    points: MapPoint[]
    pathOptions?: PathOptions
    radius?: number
  }) {
    return (
      <>
        {points.map((p, i) => (
          <CircleMarker
            key={`${p.sigla}-${i}-${p.latitud}-${p.longitud}`}
            center={[p.latitud, p.longitud]}
            radius={radius}
            pathOptions={pathOptions}
          >
            <Tooltip direction="top" opacity={0.92}>
              {p.sigla}
            </Tooltip>
          </CircleMarker>
        ))}
      </>
    )
  },
  (prev, next) =>
    prev.points === next.points &&
    prev.pathOptions === next.pathOptions &&
    prev.radius === next.radius,
)

function ClusteredWellMarkers({ points }: { points: MapPoint[] }) {
  const map = useMap()
  const groupRef = useRef<L.MarkerClusterGroup | null>(null)

  useEffect(() => {
    const mcg = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      chunkedLoading: true,
      chunkInterval: 150,
      maxClusterRadius: 52,
      removeOutsideVisibleBounds: true,
    })
    groupRef.current = mcg
    map.addLayer(mcg)
    return () => {
      map.removeLayer(mcg)
      groupRef.current = null
    }
  }, [map])

  useEffect(() => {
    const mcg = groupRef.current
    if (!mcg) return
    mcg.clearLayers()
    for (const p of points) {
      const cm = L.circleMarker([p.latitud, p.longitud], {
        radius: 6,
        color: WELL_MARKER_PATH.color,
        weight: WELL_MARKER_PATH.weight,
        fillColor: WELL_MARKER_PATH.fillColor,
        fillOpacity: WELL_MARKER_PATH.fillOpacity,
      })
      cm.bindTooltip(p.sigla, { direction: 'top', opacity: 0.92 })
      mcg.addLayer(cm)
    }
  }, [points])

  return null
}

function MapResizeFix() {
  const map = useMap()
  const { chatPanelCollapsed, chatPanelWidth } = useWellsContext()
  useEffect(() => {
    const el = map.getContainer()
    const invalidate = () => {
      map.invalidateSize({ animate: false })
    }
    const id = window.setTimeout(invalidate, 80)
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            window.requestAnimationFrame(invalidate)
          })
        : null
    ro?.observe(el)
    return () => {
      window.clearTimeout(id)
      ro?.disconnect()
    }
  }, [map])

  useEffect(() => {
    let alive = true
    const inv = () => {
      if (alive) map.invalidateSize({ animate: false })
    }
    requestAnimationFrame(() => {
      inv()
      requestAnimationFrame(inv)
    })
    const t = window.setTimeout(inv, 280)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [map, chatPanelCollapsed, chatPanelWidth])

  return null
}

/** Comparación chat ↔ mapa: misma lógica que la directiva (mayúsculas + trim de bordes). */
function eqSiglaChat(a: string | null | undefined, b: string | null | undefined): boolean {
  return String(a).toUpperCase().trim() === String(b).toUpperCase().trim()
}

function normalizeSigla(s: string | null | undefined): string {
  return String(s ?? '')
    .toUpperCase()
    .trim()
}

const MapChatViewSync = memo(function MapChatViewSync({
  chatSiglas,
  points,
}: {
  chatSiglas: string[] | null
  points: MapPoint[]
}) {
  const map = useMap()
  const lastZoomSig = useRef<string>('')

  useEffect(() => {
    if (!chatSiglas?.length || points.length === 0) {
      lastZoomSig.current = ''
      return
    }
    const sigKey = [...chatSiglas].map(normalizeSigla).filter(Boolean).sort().join('|')
    const geoKey = points
      .map((p) => `${normalizeSigla(p.sigla)}\0${p.latitud}\0${p.longitud}`)
      .sort()
      .join('|')
    const composite = `${sigKey}::${geoKey}`
    if (composite === lastZoomSig.current) return
    lastZoomSig.current = composite

    const ll = points.map((p) => L.latLng(p.latitud, p.longitud))
    let b = L.latLngBounds(ll)
    if (!b.isValid()) return
    const ne = b.getNorthEast()
    const sw = b.getSouthWest()
    if (Math.abs(ne.lat - sw.lat) < 1e-9 && Math.abs(ne.lng - sw.lng) < 1e-9) {
      const c = b.getCenter()
      const δ = 0.03
      b = L.latLngBounds([c.lat - δ, c.lng - δ], [c.lat + δ, c.lng + δ])
    }
    map.fitBounds(b, { padding: [50, 50], maxZoom: CHAT_FOCUS_ZOOM, animate: false })
  }, [chatSiglas, points, map])

  return null
})

/**
 * Si en el futuro el mapa carga puntos por bbox visible, registrar moveend con
 * debounce (~300 ms) para no saturar /api/map/points al panear.
 */
export const MAP_VIEWPORT_FETCH_DEBOUNCE_MS = 300

export const WellsMap = memo(function WellsMap() {
  const { anio, filters, chatWellSiglas, setMapSpatialLoading } = useWellsContext()
  const [points, setPoints] = useState<MapPoint[]>([])
  const fetchGenRef = useRef(0)

  const filtersKey = useMemo(
    () =>
      `${filters.empresa.join('\u0001')}|\u0002|${filters.provincia.join('\u0001')}`,
    [filters.empresa, filters.provincia],
  )

  const chatFocused = Boolean(
    chatWellSiglas?.some((s) => String(s).trim() !== ''),
  )

  useEffect(() => {
    const gen = ++fetchGenRef.current
    let cancelled = false
    setMapSpatialLoading(true)
    /**
     * Prioridad chat: si la IA devolvió siglas, el mapa pide todos los puntos del año
     * (sin Empresa/Provincia) para que esos pozos se vean aunque la sidebar diga otra cosa.
     */
    const filtersForMap = chatFocused ? emptyWellFilters : filters
    ;(async () => {
      try {
        const data = await fetchMapPoints(anio, filtersForMap, { forChat: chatFocused })
        if (cancelled || gen !== fetchGenRef.current) return
        setPoints(data)
      } catch {
        if (cancelled || gen !== fetchGenRef.current) return
        setPoints([])
      } finally {
        if (!cancelled && gen === fetchGenRef.current) {
          setMapSpatialLoading(false)
        }
      }
    })()
    return () => {
      cancelled = true
      if (gen === fetchGenRef.current) {
        setMapSpatialLoading(false)
      }
    }
  }, [anio, filtersKey, filters, chatFocused, setMapSpatialLoading])

  const displayPoints = useMemo(() => {
    if (!chatWellSiglas?.length) return points
    const sigs = chatWellSiglas.filter((s) => String(s).trim() !== '')
    if (!sigs.length) return points
    return points.filter((p) => sigs.some((s) => eqSiglaChat(s, p.sigla)))
  }, [points, chatWellSiglas])

  return (
    <MapContainer
      center={NEUQUINA_CENTER}
      zoom={DEFAULT_ZOOM}
      className="wells-map-container"
      scrollWheelZoom
      preferCanvas
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapResizeFix />
      <MapChatViewSync chatSiglas={chatWellSiglas} points={displayPoints} />
      {chatFocused ? (
        <WellMarkersLayer
          points={displayPoints}
          pathOptions={CHAT_WELL_MARKER_PATH}
          radius={8}
        />
      ) : (
        <ClusteredWellMarkers points={displayPoints} />
      )}
    </MapContainer>
  )
})
