import React, { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { productSlug } from './lib/productPage'
import './styles.css'

const Home = lazy(() => import('./Home.jsx'))
const Admin = lazy(() => import('./admin/AdminDashboard.jsx'))
const Product = lazy(() => import('./storefronts/catalog/ProductPage.jsx'))
const Riding = lazy(() => import('./storefronts/nofogroad/App.jsx'))

function StoreRouter({ path }) {
  if (path.replace(/\/+$/, '') === '/admin') return <Admin/>
  if (path === '/') return <Home/>
  if (path.replace(/\/+$/, '') === '/anti-fog-mask') return <Riding/>
  return <Product slug={productSlug(path)}/>
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={<p role="status">Loading…</p>}>
      <StoreRouter path={window.location.pathname}/>
    </Suspense>
  </React.StrictMode>,
)
