import React from 'react'
import { createRoot } from 'react-dom/client'
import ProductPage from './components/ProductPage'
import { productSlug } from './lib/productPage'
import App from './App'
import AdminDashboard from './components/AdminDashboard'
import './styles.css'
const slug = productSlug(window.location.pathname)
const isProduct = window.location.pathname.startsWith('/p/')
const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'
createRoot(document.getElementById('root')).render(
  <React.StrictMode>{isAdminRoute ? <AdminDashboard /> : isProduct ? <ProductPage slug={slug}/> : <App />}</React.StrictMode>,
)
