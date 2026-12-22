import '@fontsource-variable/golos-text'
import '@fontsource-variable/jetbrains-mono'
import { createRoot } from 'react-dom/client'
import type { Bridge } from '../../shared/types'
import { App } from './App'
import './styles.css'

declare global {
  interface Window {
    prorab: Bridge
  }
}

createRoot(document.getElementById('root')!).render(<App />)
