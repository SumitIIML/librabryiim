import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-600.css'
import '@fontsource/dm-sans/latin-700.css'
import '@fontsource/playfair-display/latin-500.css'
import '@fontsource/playfair-display/latin-600.css'
import '@fontsource/playfair-display/latin-500-italic.css'
import { AdminDashboard, AdminLayout, AdminLogin, AdminSettings, AuthProvider, BookEditor, Categories, ManageBooks, Transfer } from './admin'
import { About, BookDetails, CataloguePage, Home } from './public'
import { Empty, Footer, Header } from './ui'
import './styles.css'

function PageNavigation() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
    const label = pathname.startsWith('/admin') ? 'Administration' : ({
      '/browse': 'Browse Books', '/about': 'About the Library', '/search': 'Search Results',
    } as Record<string, string>)[pathname] || (pathname.startsWith('/books/') ? 'Book Details' : '')
    document.title = [label, 'Gyanodya e-Library', 'IIM Lucknow'].filter(Boolean).join(' | ')
  }, [pathname])
  return null
}

function PublicLayout() {
  return <>
    <a className="skip-link" href="#main">Skip to main content</a>
    <Header/>
    <main id="main" className="public-main"><Outlet/></main>
    <Footer/>
  </>
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <PageNavigation/>
    <Routes>
      <Route element={<PublicLayout/>}>
        <Route path="/" element={<Home/>}/>
        <Route path="/browse" element={<CataloguePage/>}/>
        <Route path="/search" element={<CataloguePage searchPage/>}/>
        <Route path="/books/:id" element={<BookDetails/>}/>
        <Route path="/about" element={<About/>}/>
        <Route path="*" element={<div className="shell page-space"><Empty title="Page not found">Use the main navigation to return to the catalogue.</Empty></div>}/>
      </Route>
      <Route path="/admin" element={<AuthProvider><Outlet/></AuthProvider>}>
        <Route path="login" element={<AdminLogin/>}/>
        <Route element={<AdminLayout/>}>
          <Route index element={<AdminDashboard/>}/>
          <Route path="books" element={<ManageBooks/>}/>
          <Route path="books/new" element={<BookEditor key="new"/>}/>
          <Route path="books/:id/edit" element={<BookEditor/>}/>
          <Route path="categories" element={<Categories/>}/>
          <Route path="transfer" element={<Transfer/>}/>
          <Route path="settings" element={<AdminSettings/>}/>
        </Route>
      </Route>
    </Routes>
  </BrowserRouter>,
)

