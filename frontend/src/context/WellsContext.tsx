import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { fetchFilterOptions } from '../lib/filterOptionsApi'
import { emptyWellFilters, type WellFilters } from '../types/filters'

export const DEFAULT_MAP_YEAR = 2025

const CHAT_PANEL_COLLAPSED_KEY = 'app_pyg_v2_chat_panel_collapsed'
const CHAT_PANEL_WIDTH_KEY = 'app_pyg_v2_chat_panel_width'
const DEFAULT_CHAT_PANEL_WIDTH = 400

function chatPanelWidthBounds(): { min: number; max: number } {
  if (typeof window === 'undefined') {
    return { min: 320, max: DEFAULT_CHAT_PANEL_WIDTH }
  }
  const min = 320
  let max = Math.floor(window.innerWidth * 0.4)
  if (max < min) max = min
  return { min, max }
}

function clampChatPanelWidth(w: number): number {
  const { min, max } = chatPanelWidthBounds()
  return Math.min(Math.max(Math.round(w), min), max)
}

function readChatPanelWidth(): number {
  if (typeof window === 'undefined') return DEFAULT_CHAT_PANEL_WIDTH
  try {
    const raw = window.localStorage.getItem(CHAT_PANEL_WIDTH_KEY)
    if (raw == null || raw === '') return clampChatPanelWidth(DEFAULT_CHAT_PANEL_WIDTH)
    const n = Number.parseInt(raw, 10)
    if (!Number.isFinite(n)) return clampChatPanelWidth(DEFAULT_CHAT_PANEL_WIDTH)
    return clampChatPanelWidth(n)
  } catch {
    return clampChatPanelWidth(DEFAULT_CHAT_PANEL_WIDTH)
  }
}

function writeChatPanelWidth(px: number): void {
  try {
    window.localStorage.setItem(CHAT_PANEL_WIDTH_KEY, String(px))
  } catch {
    /* private mode / quota */
  }
}

function readChatPanelCollapsed(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(CHAT_PANEL_COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

function writeChatPanelCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(CHAT_PANEL_COLLAPSED_KEY, collapsed ? 'true' : 'false')
  } catch {
    /* private mode / quota */
  }
}

function resolveOption(hint: string, options: string[]): string | null {
  const h = hint.trim().toLowerCase()
  if (!h || options.length === 0) return null
  const exact = options.find((e) => e.toLowerCase() === h)
  if (exact) return exact
  const contains = options.find(
    (e) =>
      e.toLowerCase().includes(h) ||
      h.includes(e.toLowerCase().slice(0, Math.min(6, e.length))),
  )
  return contains ?? null
}

export type SidebarScrollRequest = {
  section: 'empresa' | 'provincia'
  value: string
  nonce: number
}

export type WellsContextValue = {
  /** Inclusion filter: solo estas siglas en el mapa; null = sin filtro (todos). */
  chatWellSiglas: string[] | null
  setChatWellInclusion: (siglas: string[]) => void
  /** Solo quita el filtro por siglas del mapa (no toca la sidebar). */
  clearChatWellSiglas: () => void
  /** Limpia filtro por siglas, hints de sidebar aplicados por el chat y pendientes. */
  clearChatFilters: () => void
  applyChatSidebarHints: (
    empresa: string | null | undefined,
    provincia: string | null | undefined,
  ) => void
  /** Quita empresas/provincias marcadas por el último chat antes de aplicar una nueva respuesta. */
  revertChatSidebarContributions: () => void

  filterOptions: { empresas: string[]; provincias: string[] }
  filters: WellFilters
  setFilters: React.Dispatch<React.SetStateAction<WellFilters>>
  anio: number
  setAnio: (y: number) => void

  /** El sidebar hace scroll al ítem cuando cambia el nonce. */
  sidebarScrollRequest: SidebarScrollRequest | null
  acknowledgeSidebarScroll: () => void

  /** True si el asistente aplicó filtro por siglas o selección en sidebar. */
  chatAssistantFilterActive: boolean

  /** DuckDB / Parquet: carga de puntos para el mapa (overlay de UX). */
  mapSpatialLoading: boolean
  setMapSpatialLoading: (loading: boolean) => void

  /** Panel lateral de IA colapsado (mapa a pantalla completa). */
  chatPanelCollapsed: boolean
  setChatPanelCollapsed: (collapsed: boolean) => void

  /** Ancho del panel de chat (px), entre 320 y 40% del viewport. */
  chatPanelWidth: number
  setChatPanelWidth: (widthPx: number) => void
}

const WellsContext = createContext<WellsContextValue | null>(null)

export function WellsProvider({ children }: { children: ReactNode }) {
  const [chatWellSiglas, setChatWellSiglas] = useState<string[] | null>(null)
  const [filterOptions, setFilterOptions] = useState({
    empresas: [] as string[],
    provincias: [] as string[],
  })
  const [filters, setFilters] = useState<WellFilters>(emptyWellFilters)
  const filtersRef = useRef<WellFilters>(emptyWellFilters)
  const [anio, setAnio] = useState(DEFAULT_MAP_YEAR)

  const [pendingEmpresaHint, setPendingEmpresaHint] = useState<string | null>(null)
  const [pendingProvinciaHint, setPendingProvinciaHint] = useState<string | null>(null)
  const [chatAppliedEmpresa, setChatAppliedEmpresa] = useState<string[]>([])
  const [chatAppliedProvincia, setChatAppliedProvincia] = useState<string[]>([])

  const chatAppliedEmpresaRef = useRef<string[]>([])
  const chatAppliedProvinciaRef = useRef<string[]>([])

  const [sidebarScrollRequest, setSidebarScrollRequest] =
    useState<SidebarScrollRequest | null>(null)
  const [mapSpatialLoading, setMapSpatialLoadingState] = useState(false)

  const setMapSpatialLoading = useCallback((loading: boolean) => {
    setMapSpatialLoadingState(loading)
  }, [])

  const [chatPanelCollapsed, setChatPanelCollapsedState] = useState(() =>
    readChatPanelCollapsed(),
  )

  const setChatPanelCollapsed = useCallback((collapsed: boolean) => {
    setChatPanelCollapsedState(collapsed)
    writeChatPanelCollapsed(collapsed)
  }, [])

  const [chatPanelWidth, setChatPanelWidthState] = useState(() => readChatPanelWidth())

  const setChatPanelWidth = useCallback((widthPx: number) => {
    const next = clampChatPanelWidth(widthPx)
    setChatPanelWidthState(next)
    writeChatPanelWidth(next)
  }, [])

  useEffect(() => {
    const onResize = () => {
      setChatPanelWidthState((prev) => {
        const next = clampChatPanelWidth(prev)
        if (next !== prev) writeChatPanelWidth(next)
        return next
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /** Otras pestañas: localStorage no dispara eventos en la misma ventana; sí entre pestañas. */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage) return
      if (e.key === CHAT_PANEL_WIDTH_KEY && e.newValue != null && e.newValue !== '') {
        const n = Number.parseInt(e.newValue, 10)
        if (Number.isFinite(n)) {
          setChatPanelWidthState(clampChatPanelWidth(n))
        }
      }
      if (e.key === CHAT_PANEL_COLLAPSED_KEY && e.newValue != null) {
        setChatPanelCollapsedState(e.newValue === 'true')
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    chatAppliedEmpresaRef.current = chatAppliedEmpresa
  }, [chatAppliedEmpresa])

  useEffect(() => {
    chatAppliedProvinciaRef.current = chatAppliedProvincia
  }, [chatAppliedProvincia])

  useEffect(() => {
    filtersRef.current = filters
  }, [filters])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const opts = await fetchFilterOptions(anio)
        if (cancelled) return
        setFilterOptions({
          empresas: opts.empresas ?? [],
          provincias: opts.provincias ?? [],
        })
      } catch {
        if (!cancelled) {
          setFilterOptions({ empresas: [], provincias: [] })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [anio])

  const requestScroll = useCallback((section: 'empresa' | 'provincia', value: string) => {
    setSidebarScrollRequest({
      section,
      value,
      nonce: Date.now(),
    })
  }, [])

  const acknowledgeSidebarScroll = useCallback(() => {
    setSidebarScrollRequest(null)
  }, [])

  useEffect(() => {
    if (!pendingEmpresaHint || filterOptions.empresas.length === 0) return
    const hit = resolveOption(pendingEmpresaHint, filterOptions.empresas)
    if (hit) {
      const alreadySelected = filtersRef.current.empresa.includes(hit)
      setFilters((f) =>
        f.empresa.includes(hit)
          ? f
          : { ...f, empresa: [...f.empresa, hit] },
      )
      if (!alreadySelected) {
        setChatAppliedEmpresa((prev) => {
          if (prev.includes(hit)) return prev
          const next = [...prev, hit]
          chatAppliedEmpresaRef.current = next
          return next
        })
      }
      requestScroll('empresa', hit)
    }
    setPendingEmpresaHint(null)
  }, [pendingEmpresaHint, filterOptions.empresas, requestScroll])

  useEffect(() => {
    if (!pendingProvinciaHint || filterOptions.provincias.length === 0) return
    const hit = resolveOption(pendingProvinciaHint, filterOptions.provincias)
    if (hit) {
      const alreadySelected = filtersRef.current.provincia.includes(hit)
      setFilters((f) =>
        f.provincia.includes(hit)
          ? f
          : { ...f, provincia: [...f.provincia, hit] },
      )
      if (!alreadySelected) {
        setChatAppliedProvincia((prev) => {
          if (prev.includes(hit)) return prev
          const next = [...prev, hit]
          chatAppliedProvinciaRef.current = next
          return next
        })
      }
      requestScroll('provincia', hit)
    }
    setPendingProvinciaHint(null)
  }, [pendingProvinciaHint, filterOptions.provincias, requestScroll])

  const setChatWellInclusion = useCallback((siglas: string[]) => {
    const uniq = [
      ...new Set(siglas.map((s) => String(s).trim()).filter(Boolean)),
    ]
    setChatWellSiglas(uniq.length > 0 ? uniq : null)
  }, [])

  const clearChatWellSiglas = useCallback(() => {
    setChatWellSiglas(null)
  }, [])

  const revertChatSidebarContributions = useCallback(() => {
    const e = chatAppliedEmpresaRef.current
    const p = chatAppliedProvinciaRef.current
    if (e.length === 0 && p.length === 0) return
    setFilters((f) => ({
      ...f,
      empresa: e.length ? f.empresa.filter((x) => !e.includes(x)) : f.empresa,
      provincia: p.length ? f.provincia.filter((x) => !p.includes(x)) : f.provincia,
    }))
    chatAppliedEmpresaRef.current = []
    chatAppliedProvinciaRef.current = []
    setChatAppliedEmpresa([])
    setChatAppliedProvincia([])
  }, [])

  const applyChatSidebarHints = useCallback(
    (empresa: string | null | undefined, provincia: string | null | undefined) => {
      if (empresa?.trim()) setPendingEmpresaHint(empresa.trim())
      else setPendingEmpresaHint(null)
      if (provincia?.trim()) setPendingProvinciaHint(provincia.trim())
      else setPendingProvinciaHint(null)
    },
    [],
  )

  const clearChatFilters = useCallback(() => {
    setChatWellSiglas(null)
    setPendingEmpresaHint(null)
    setPendingProvinciaHint(null)
    const e = chatAppliedEmpresaRef.current
    const p = chatAppliedProvinciaRef.current
    if (e.length || p.length) {
      setFilters((f) => ({
        ...f,
        empresa: e.length ? f.empresa.filter((x) => !e.includes(x)) : f.empresa,
        provincia: p.length ? f.provincia.filter((x) => !p.includes(x)) : f.provincia,
      }))
    }
    chatAppliedEmpresaRef.current = []
    chatAppliedProvinciaRef.current = []
    setChatAppliedEmpresa([])
    setChatAppliedProvincia([])
    setSidebarScrollRequest(null)
  }, [])

  const prevAnioRef = useRef<number | null>(null)
  useEffect(() => {
    if (prevAnioRef.current === null) {
      prevAnioRef.current = anio
      return
    }
    if (prevAnioRef.current === anio) return
    prevAnioRef.current = anio
    setFilters(emptyWellFilters)
    setChatWellSiglas(null)
    setPendingEmpresaHint(null)
    setPendingProvinciaHint(null)
    chatAppliedEmpresaRef.current = []
    chatAppliedProvinciaRef.current = []
    setChatAppliedEmpresa([])
    setChatAppliedProvincia([])
    setSidebarScrollRequest(null)
  }, [anio])

  const chatAssistantFilterActive =
    Boolean(chatWellSiglas?.length) ||
    chatAppliedEmpresa.length > 0 ||
    chatAppliedProvincia.length > 0

  const value = useMemo(
    () => ({
      chatWellSiglas,
      setChatWellInclusion,
      clearChatWellSiglas,
      clearChatFilters,
      applyChatSidebarHints,
      revertChatSidebarContributions,
      filterOptions,
      filters,
      setFilters,
      anio,
      setAnio,
      sidebarScrollRequest,
      acknowledgeSidebarScroll,
      chatAssistantFilterActive,
      mapSpatialLoading,
      setMapSpatialLoading,
      chatPanelCollapsed,
      setChatPanelCollapsed,
      chatPanelWidth,
      setChatPanelWidth,
    }),
    [
      chatWellSiglas,
      setChatWellInclusion,
      clearChatWellSiglas,
      clearChatFilters,
      applyChatSidebarHints,
      revertChatSidebarContributions,
      filterOptions,
      filters,
      anio,
      sidebarScrollRequest,
      acknowledgeSidebarScroll,
      chatAssistantFilterActive,
      mapSpatialLoading,
      setMapSpatialLoading,
      chatPanelCollapsed,
      setChatPanelCollapsed,
      chatPanelWidth,
      setChatPanelWidth,
    ],
  )

  return (
    <WellsContext.Provider value={value}>{children}</WellsContext.Provider>
  )
}

export function useWellsContext(): WellsContextValue {
  const ctx = useContext(WellsContext)
  if (!ctx) {
    throw new Error('useWellsContext debe usarse dentro de WellsProvider')
  }
  return ctx
}
