import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { BookOpen, ChevronLeft, ChevronRight, LibraryBig, LockKeyhole, MapPin, SearchX } from 'lucide-react'
import type { Book, Results } from './api'
import { floorLabel } from './api'

export function Brand() {
  return <Link className="brand" to="/" aria-label="Gyanodya e-Library home">
    <span className="brand-mark" aria-hidden="true"><BookOpen size={23} strokeWidth={1.6}/></span>
    <span><strong>Gyanodya e-Library</strong><small>INDIAN INSTITUTE OF MANAGEMENT LUCKNOW</small></span>
  </Link>
}

export function Header() {
  return <header className="site-header">
    <div className="shell header-inner">
      <Brand/>
      <nav aria-label="Main navigation">
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/browse">Browse Books</NavLink>
        <NavLink to="/about">About the Library</NavLink>
      </nav>
      <Link className="button outline login-button" to="/admin/login"><LockKeyhole size={15}/> Admin Login</Link>
    </div>
  </header>
}

export function Footer() {
  return <footer className="site-footer"><div className="shell footer-inner">
    <Brand/>
    <Link to="/admin/login">Administrator access</Link>
  </div></footer>
}

export function Status({children, error = false}: {children: ReactNode; error?: boolean}) {
  return <div className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</div>
}

export function Empty({title, children}: {title: string; children: ReactNode}) {
  return <div className="empty"><SearchX size={32}/><h2>{title}</h2><p>{children}</p></div>
}

export function Cover({book}: {book: Book}) {
  const tones: Record<string, string> = {
    Management: 'forest', Finance: 'navy', Economics: 'clay', Marketing: 'umber',
    Operations: 'plum', Research: 'teal',
  }
  return <div className={'cover-stage ' + (tones[book.category_name || ''] ?? 'forest')}>
    {book.cover_url ? <img className="actual-cover" src={book.cover_url} alt="" loading="lazy"/> :
      <div className="cover-art" aria-hidden="true"><div className="cover-rule"/>
        <span>{book.category_name || 'Gyanodya'}</span><strong>{book.title}</strong>
        <LibraryBig className="cover-symbol" size={31} strokeWidth={1}/><div className="cover-rule bottom-rule"/>
      </div>}
  </div>
}

export function BookCard({book}: {book: Book}) {
  return <Link to={'/books/' + book.id} className="book-card">
    <Cover book={book}/>
    <div className="book-summary">
      <div className="book-meta"><span>{book.category_name || 'Uncategorised'}</span>{book.demo && <span className="demo">Demo</span>}</div>
      <h3>{book.title}</h3>
      {book.author && <p>{book.author}</p>}
      <div className="card-location"><MapPin size={15}/><span>{floorLabel(book.floor)} · <span className="rack-key">Rack {book.rack}</span></span></div>
    </div>
  </Link>
}

export function Pagination({data, update}: {data: Results; update: (page: number) => void}) {
  const pages = Math.ceil(data.total / data.limit)
  if (pages <= 1) return null
  return <nav className="pagination" aria-label="Results pages">
    <button className="button outline" disabled={data.page <= 1} onClick={() => update(data.page - 1)}><ChevronLeft size={18}/> Previous</button>
    <span>Page {data.page} of {pages}</span>
    <button className="button outline" disabled={data.page >= pages} onClick={() => update(data.page + 1)}>Next <ChevronRight size={18}/></button>
  </nav>
}

