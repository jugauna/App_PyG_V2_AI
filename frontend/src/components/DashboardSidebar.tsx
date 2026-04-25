import { useEffect, useRef } from 'react'
import { useWellsContext } from '../context/WellsContext'
import './DashboardSidebar.css'

const YEARS = [2025, 2026] as const

function toggleInList(list: string[], value: string, checked: boolean): string[] {
  if (checked) {
    return list.includes(value) ? list : [...list, value]
  }
  return list.filter((x) => x !== value)
}

export function DashboardSidebar() {
  const {
    anio,
    setAnio,
    filters,
    setFilters,
    filterOptions,
    sidebarScrollRequest,
    acknowledgeSidebarScroll,
  } = useWellsContext()

  const empresaSectionRef = useRef<HTMLDivElement>(null)
  const provinciaSectionRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!sidebarScrollRequest) return
    const { section, value } = sidebarScrollRequest
    const root =
      section === 'empresa' ? empresaSectionRef.current : provinciaSectionRef.current
    if (!root) {
      acknowledgeSidebarScroll()
      return
    }
    const nodes = root.querySelectorAll<HTMLElement>('[data-sidebar-item]')
    let target: HTMLElement | null = null
    for (const node of nodes) {
      if (
        node.dataset.sidebarItem === section &&
        node.dataset.value === value
      ) {
        target = node
        break
      }
    }
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      target.classList.remove('dashboard-sidebar-row--hint-flash')
      void target.offsetWidth
      target.classList.add('dashboard-sidebar-row--hint-flash')
      const onEnd = () => {
        target?.classList.remove('dashboard-sidebar-row--hint-flash')
      }
      target.addEventListener('animationend', onEnd, { once: true })
    }
    const t = window.setTimeout(() => acknowledgeSidebarScroll(), 450)
    return () => window.clearTimeout(t)
  }, [sidebarScrollRequest, acknowledgeSidebarScroll])

  return (
    <aside className="dashboard-sidebar" aria-label="Filtros del mapa">
      <div className="dashboard-sidebar-head">
        <h2 className="dashboard-sidebar-title">Dashboard</h2>
        <label className="dashboard-year-label">
          <span className="dashboard-year-caption">Año de datos</span>
          <select
            className="dashboard-year-select"
            value={anio}
            onChange={(e) => setAnio(Number(e.target.value))}
            aria-label="Selector de año del mapa"
          >
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="dashboard-sidebar-section" ref={empresaSectionRef}>
        <h3 className="dashboard-sidebar-heading">Empresa</h3>
        <ul className="dashboard-sidebar-list" role="list">
          {filterOptions.empresas.map((name) => {
            const id = `sb-emp-${encodeURIComponent(name)}`
            const checked = filters.empresa.includes(name)
            return (
              <li key={name} role="listitem">
                <label
                  className="dashboard-sidebar-row"
                  data-sidebar-item="empresa"
                  data-value={name}
                  htmlFor={id}
                >
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        empresa: toggleInList(f.empresa, name, e.target.checked),
                      }))
                    }
                  />
                  <span className="dashboard-sidebar-label-text">{name}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="dashboard-sidebar-section" ref={provinciaSectionRef}>
        <h3 className="dashboard-sidebar-heading">Provincia</h3>
        <ul className="dashboard-sidebar-list" role="list">
          {filterOptions.provincias.map((name) => {
            const id = `sb-prov-${encodeURIComponent(name)}`
            const checked = filters.provincia.includes(name)
            return (
              <li key={name} role="listitem">
                <label
                  className="dashboard-sidebar-row"
                  data-sidebar-item="provincia"
                  data-value={name}
                  htmlFor={id}
                >
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        provincia: toggleInList(f.provincia, name, e.target.checked),
                      }))
                    }
                  />
                  <span className="dashboard-sidebar-label-text">{name}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </div>
    </aside>
  )
}
