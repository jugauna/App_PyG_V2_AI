import { useState } from 'react'

import { ChatInterface } from './components/ChatInterface'
import { ChatResizer } from './components/ChatResizer'
import { DashboardSidebar } from './components/DashboardSidebar'
import { InsightsModal } from './components/InsightsModal'
import { MapStage } from './components/MapStage'
import { Navbar, type NavbarActive } from './components/Navbar'
import { WellsProvider, useWellsContext } from './context/WellsContext'
import './App.css'

function AppShell() {
  const { chatPanelCollapsed, setChatPanelCollapsed, chatPanelWidth } = useWellsContext()

  return (
    <>
      <div className="app-control-center">
        <div className="app-col app-col--sidebar">
          <DashboardSidebar />
        </div>
        <div className="app-col app-col--map">
          <MapStage />
        </div>
        {!chatPanelCollapsed ? <ChatResizer /> : null}
        <div
          className={
            chatPanelCollapsed
              ? 'app-col app-col--chat app-col--chat--collapsed'
              : 'app-col app-col--chat'
          }
          style={
            chatPanelCollapsed
              ? undefined
              : {
                  flex: `0 0 ${chatPanelWidth}px`,
                  width: `${chatPanelWidth}px`,
                  minWidth: '320px',
                  maxWidth: '40vw',
                }
          }
          aria-hidden={chatPanelCollapsed}
        >
          {/* Siempre montado: si se desmonta al colapsar, se pierde el historial del chat (estado local). */}
          <ChatInterface />
        </div>
      </div>
      {chatPanelCollapsed ? (
        <button
          type="button"
          className="chat-reopen-fab"
          onClick={() => setChatPanelCollapsed(false)}
          aria-label="Mostrar panel de chat IA"
        >
          <span className="chat-reopen-fab-icon" aria-hidden>
            ◀
          </span>
          <span className="chat-reopen-fab-label">IA</span>
        </button>
      ) : null}
    </>
  )
}

function AppLayout() {
  const [insightsOpen, setInsightsOpen] = useState(false)
  const [navActive, setNavActive] = useState<NavbarActive>('inicio')

  return (
    <div className="app-root">
      <Navbar
        active={navActive}
        onInicio={() => {
          setInsightsOpen(false)
          setNavActive('inicio')
        }}
        onInsights={() => {
          setInsightsOpen(true)
          setNavActive('insights')
        }}
      />
      <div className="app-body">
        <AppShell />
      </div>
      <InsightsModal
        open={insightsOpen}
        onOpenChange={(open) => {
          setInsightsOpen(open)
          if (!open) setNavActive('inicio')
        }}
      />
    </div>
  )
}

function App() {
  return (
    <WellsProvider>
      <AppLayout />
    </WellsProvider>
  )
}

export default App
