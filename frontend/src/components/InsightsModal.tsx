import * as Dialog from '@radix-ui/react-dialog'
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

import { fetchInsightsStats, type InsightsStats } from '../lib/insightsApi'

import './InsightsModal.css'

type InsightsModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function formatUsd(n: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(n)
}

function formatTokens(n: number): string {
  return new Intl.NumberFormat('es-AR').format(n)
}

/** ISO del backend → lectura local corta (tooltip conserva el ISO completo). */
function formatInsightsFecha(iso: string): string {
  const d = Date.parse(iso)
  if (Number.isNaN(d)) return iso
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d)
}

export function InsightsModal({ open, onOpenChange }: InsightsModalProps) {
  const [data, setData] = useState<InsightsStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchInsightsStats()
      .then((d) => {
        if (!cancelled) {
          setData(d)
          setLoading(false)
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'No se pudieron cargar las estadísticas.')
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [open])

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="insights-overlay" />
        <Dialog.Content className="insights-content" aria-describedby={undefined}>
          <div className="insights-header">
            <div>
              <Dialog.Title className="insights-title">Panel de monitoreo</Dialog.Title>
              <p className="insights-subtitle">Auditoría de consultas y uso de tokens (OpenAI)</p>
            </div>
            <Dialog.Close type="button" className="insights-close" aria-label="Cerrar">
              <X size={18} strokeWidth={2.25} />
            </Dialog.Close>
          </div>

          {loading ? (
            <p className="insights-status">Sincronizando con el servidor…</p>
          ) : error ? (
            <p className="insights-status insights-status--error">{error}</p>
          ) : data ? (
            <>
              <div className="insights-cards">
                <div className="insights-card">
                  <span className="insights-card__label">Total consultas</span>
                  <span className="insights-card__value">{formatTokens(data.total_consultas)}</span>
                </div>
                <div className="insights-card">
                  <span className="insights-card__label">Tokens consumidos</span>
                  <span className="insights-card__value">{formatTokens(data.total_tokens)}</span>
                </div>
                <div className="insights-card">
                  <span className="insights-card__label">Inversión acumulada (USD)</span>
                  <span className="insights-card__value insights-card__value--accent">
                    {formatUsd(data.gasto_total_usd)}
                  </span>
                </div>
              </div>

              <div className="insights-table-wrap">
                <h3 className="insights-table-heading">Últimas 5 preguntas</h3>
                <div className="insights-table-scroll">
                  <table className="insights-table">
                    <thead>
                      <tr>
                        <th>Fecha</th>
                        <th>Pregunta</th>
                        <th className="insights-table__num">Prompt</th>
                        <th className="insights-table__num">Completion</th>
                        <th className="insights-table__num">USD</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.ultimas_consultas.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="insights-table__empty">
                            Sin registros aún. Las consultas al asistente aparecerán aquí.
                          </td>
                        </tr>
                      ) : (
                        data.ultimas_consultas.map((row, i) => (
                          <tr key={`${row.fecha}-${i}`}>
                            <td className="insights-table__mono insights-table__fecha" title={row.fecha}>
                              {formatInsightsFecha(row.fecha)}
                            </td>
                            <td className="insights-table__q" title={row.pregunta}>
                              {row.pregunta}
                            </td>
                            <td className="insights-table__num insights-table__mono">
                              {row.tokens_prompt}
                            </td>
                            <td className="insights-table__num insights-table__mono">
                              {row.tokens_completion}
                            </td>
                            <td className="insights-table__num insights-table__mono">
                              {row.costo_estimado_usd.toFixed(4)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
