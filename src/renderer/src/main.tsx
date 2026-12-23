import '@fontsource-variable/instrument-sans/wght.css'
import '@fontsource-variable/instrument-sans/wght-italic.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@fontsource-variable/source-serif-4/wght.css'
import '@fontsource-variable/source-serif-4/wght-italic.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/figtree/wght.css'
import '@fontsource-variable/figtree/wght-italic.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/app.css'
import './styles/prose.css'
import './styles/plain.css'
import './styles/themes/claude.css'
import './styles/themes/medium.css'
import './styles/themes/openai.css'

const settings = await window.drift.getSettings()
document.documentElement.dataset.platform = window.drift.platform
createRoot(document.getElementById('root')!).render(<App initial={settings} />)
