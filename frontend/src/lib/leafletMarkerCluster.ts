/**
 * leaflet.markercluster (UMD) espera `window.L`. Con Vite/ESM, Leaflet no expone L global;
 * sin esto el plugin revienta al importarse y deja la app en pantalla negra.
 */
import L from 'leaflet'

declare global {
  interface Window {
    L: typeof L
  }
}

if (typeof window !== 'undefined') {
  window.L = L
}

import 'leaflet.markercluster'
