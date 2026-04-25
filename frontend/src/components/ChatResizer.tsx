import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react'

import { useWellsContext } from '../context/WellsContext'

import './ChatResizer.css'

export function ChatResizer() {
  const { chatPanelWidth, setChatPanelWidth } = useWellsContext()
  const dragging = useRef(false)
  const startX = useRef(0)
  const startW = useRef(0)

  const onMouseDown = useCallback(
    (e: ReactMouseEvent) => {
      e.preventDefault()
      dragging.current = true
      startX.current = e.clientX
      startW.current = chatPanelWidth
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    },
    [chatPanelWidth],
  )

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return
      const delta = e.clientX - startX.current
      const next = startW.current - delta
      setChatPanelWidth(next)
    }
    const onUp = () => {
      if (!dragging.current) return
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [setChatPanelWidth])

  return (
    <div
      className="chat-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionar panel de chat"
      aria-valuemin={320}
      aria-valuetext={`${chatPanelWidth} píxeles de ancho`}
      aria-valuenow={chatPanelWidth}
      onMouseDown={onMouseDown}
    />
  )
}
