import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@monika/design-tokens/tokens.css'
import './styles.css'
import { App } from './App'
import { AuthProvider } from './auth'
import { tauriPlatform } from './platform'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider platform={tauriPlatform}>
      <App />
    </AuthProvider>
  </StrictMode>,
)
