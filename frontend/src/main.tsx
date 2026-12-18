import ReactDOM from 'react-dom/client'
// Stylesheet cascade: base -> legacy style.css (removed in Wave 2B) -> tokens
// (override with WCAG AA verified tokens) -> primitives -> feature stylesheets.
import './styles/base.css'
import './style.css'
import './styles/tokens.css'
import './styles/primitives.css'
import './styles/panel.css'
import './styles/result.css'
import './styles/settings.css'
import './styles/windows.css'
import App from './App'
import { isMac } from './services/api'

if (!isMac) {
  document.documentElement.classList.add('not-mac')
}

// Show keyboard focus rings only while keyboard navigation is active so mouse
// clicks in WebKit do not leave persistent outlines on pressed buttons.
const onKeyboard = () => document.documentElement.classList.add('kbd-nav')
const onPointer = () => document.documentElement.classList.remove('kbd-nav')
window.addEventListener('keydown', onKeyboard, true)
window.addEventListener('pointerdown', onPointer, true)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<App />)
