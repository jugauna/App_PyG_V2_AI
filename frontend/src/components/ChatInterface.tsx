import { useCallback, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useWellsContext } from '../context/WellsContext'
import './ChatInterface.css'

/** Respuesta del endpoint de consulta SQL (FastAPI). */
export type ChatQueryResponse = {
  resultado: Record<string, unknown>[] | null
  sql_generado: string | null
  mensaje_ia: string
  well_siglas: string[]
  empresa_sidebar?: string | null
  provincia_sidebar?: string | null
}

type Role = 'user' | 'assistant'

type ChatMessage = {
  id: string
  role: Role
  text: string
  resultado?: Record<string, unknown>[] | null
  sqlGenerado?: string | null
}

const API_URL = '/api/chat/query'

async function readHttpErrorMessage(res: Response): Promise<string> {
  const text = await res.text()
  if (text) {
    try {
      const body = JSON.parse(text) as { detail?: unknown }
      const d = body.detail
      if (typeof d === 'string') return d
      if (Array.isArray(d)) {
        return d
          .map((x) => (typeof x === 'object' && x && 'msg' in x ? String((x as { msg: string }).msg) : String(x)))
          .join('; ')
      }
    } catch {
      return text.length > 400 ? `${text.slice(0, 400)}…` : text
    }
  }
  return res.statusText || `Error HTTP ${res.status}`
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function ResultTable({ rows }: { rows: Record<string, unknown>[] }) {
  if (rows.length === 0) {
    return <p className="chat-data-empty">Sin filas.</p>
  }
  const keys = Object.keys(rows[0] ?? {})
  const useCards = rows.length > 12 || keys.length > 6

  if (useCards) {
    return (
      <ul className="chat-card-list">
        {rows.slice(0, 24).map((row, i) => (
          <li key={i} className="chat-card">
            {keys.map((k) => (
              <div key={k} className="chat-card-row">
                <span className="chat-card-key">{k}</span>
                <span className="chat-card-val">{formatCell(row[k])}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="chat-table-wrap">
      <table className="chat-table">
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri}>
              {keys.map((k) => (
                <td key={k}>{formatCell(row[k])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ChatInterface() {
  const {
    anio,
    setChatWellInclusion,
    clearChatWellSiglas,
    applyChatSidebarHints,
    revertChatSidebarContributions,
    setChatPanelCollapsed,
  } = useWellsContext()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  const pushMessage = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [
      ...prev,
      { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2)}` },
    ])
  }, [])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const q = input.trim()
    if (!q || loading) return

    pushMessage({ role: 'user', text: q })
    setInput('')
    setLoading(true)

    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pregunta: q, anio }),
      })
      if (!res.ok) {
        throw new Error(await readHttpErrorMessage(res))
      }
      const data = (await res.json()) as ChatQueryResponse
      revertChatSidebarContributions()
      const siglas = Array.isArray(data.well_siglas) ? data.well_siglas : []
      if (siglas.length > 0) {
        setChatWellInclusion(siglas)
      } else {
        clearChatWellSiglas()
      }
      applyChatSidebarHints(data.empresa_sidebar, data.provincia_sidebar)
      pushMessage({
        role: 'assistant',
        text: data.mensaje_ia,
        resultado: data.resultado,
        sqlGenerado: data.sql_generado,
      })
    } catch (err) {
      pushMessage({
        role: 'assistant',
        text:
          err instanceof Error
            ? `Error al consultar: ${err.message}`
            : 'Error al consultar el servidor.',
      })
    } finally {
      setLoading(false)
      requestAnimationFrame(() => {
        listRef.current?.scrollTo({
          top: listRef.current.scrollHeight,
          behavior: 'smooth',
        })
      })
    }
  }

  return (
    <aside className="chat-panel" aria-label="Asistente de consultas">
      <header className="chat-panel-header">
        <div className="chat-panel-header-main">
          <h2 className="chat-panel-title">Asistente IA</h2>
          <p className="chat-panel-sub">Consultas en lenguaje natural</p>
        </div>
        <button
          type="button"
          className="chat-panel-collapse"
          onClick={() => setChatPanelCollapsed(true)}
          aria-label="Colapsar chat y ampliar mapa"
          title="Colapsar chat"
        >
          <span aria-hidden>⏵</span>
        </button>
      </header>

      <div
        ref={listRef}
        className="chat-thread"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length === 0 ? (
          <p className="chat-thread-placeholder">
            Escribí una pregunta abajo sobre producción, empresas o yacimientos.
          </p>
        ) : null}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`chat-row chat-row--${m.role}`}
          >
            <div className={`chat-bubble chat-bubble--${m.role}`}>
              <p className="chat-bubble-text">{m.text}</p>
              {m.role === 'assistant' && m.sqlGenerado ? (
                <details className="chat-sql">
                  <summary>SQL generado</summary>
                  <pre>{m.sqlGenerado}</pre>
                </details>
              ) : null}
              {m.role === 'assistant' &&
                Array.isArray(m.resultado) &&
                m.resultado.length > 0 && (
                  <ResultTable rows={m.resultado} />
                )}
            </div>
          </div>
        ))}
      </div>

      <footer className="chat-composer">
        <form className="chat-composer-form" onSubmit={onSubmit}>
          <label className="visually-hidden" htmlFor="chat-input">
            Pregunta sobre pozos
          </label>
          <input
            id="chat-input"
            className="chat-input"
            placeholder="Mensaje…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoComplete="off"
            disabled={loading}
          />
          <button type="submit" className="chat-send" disabled={loading} aria-label="Enviar">
            {loading ? '…' : '➤'}
          </button>
        </form>
      </footer>
    </aside>
  )
}
