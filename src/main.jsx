import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import AdminDashboard from './components/AdminDashboard'
import './styles.css'
const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'
createRoot(document.getElementById('root')).render(
  <React.StrictMode>{isAdminRoute ? <AdminDashboard /> : <App />}</React.StrictMode>,
)
