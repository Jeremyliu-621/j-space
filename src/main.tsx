import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import '98.css'
import './styles/fonts.css'
import './styles/global.css'
import arenaBakeUrl from './components/arena-3d/landing/arena.bin?url'

// Start both arena downloads now, in parallel, instead of one after the other
// once React reaches the component.
import('./components/arena-3d/landing/ArenaStage').catch(() => {}) // IntroStation reports it
const bakePreload = document.createElement('link')
bakePreload.rel = 'preload'
bakePreload.as = 'fetch'
bakePreload.crossOrigin = 'anonymous'
bakePreload.href = arenaBakeUrl
document.head.appendChild(bakePreload)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
