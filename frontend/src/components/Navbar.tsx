import { Activity, BarChart3 } from 'lucide-react'

import { useWellsContext } from '../context/WellsContext'

import './Navbar.css'

export type NavbarActive = 'inicio' | 'insights'

type NavbarProps = {
  active: NavbarActive
  onInicio: () => void
  onInsights: () => void
}

export function Navbar({ active, onInicio, onInsights }: NavbarProps) {
  const { anio } = useWellsContext()

  return (
    <header className="app-navbar" role="banner">
      <div className="app-navbar__left">
        <Activity className="app-navbar__brand-icon" strokeWidth={2.25} aria-hidden />
        <span className="app-navbar__title">PyG Intelligence v2.0</span>
      </div>
      <nav className="app-navbar__nav" aria-label="Navegación principal">
        <button
          type="button"
          className={`app-navbar__link${active === 'inicio' ? ' app-navbar__link--active' : ''}`}
          onClick={onInicio}
        >
          Inicio
        </button>
        <button
          type="button"
          className={`app-navbar__link app-navbar__link--with-icon${
            active === 'insights' ? ' app-navbar__link--active' : ''
          }`}
          onClick={onInsights}
        >
          <BarChart3 className="app-navbar__link-icon" size={17} strokeWidth={2} aria-hidden />
          Insights
        </button>
      </nav>
      <div className="app-navbar__right">
        <span className="app-navbar__year-badge" title="Año de datos activo en la aplicación">
          Año activo: <strong>{anio}</strong>
        </span>
      </div>
    </header>
  )
}
