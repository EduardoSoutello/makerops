import React from 'react'
import ReactDOM from 'react-dom/client'
import './styles/lab-tentak.css'
import './index.css'
import App from './App'
import { initTentakTelemetry } from './services/tentakTelemetry'

initTentakTelemetry()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
