import { useState } from 'react'
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  BarChart3, BookOpen, BriefcaseBusiness, ChevronLeft, CircleHelp, Coins, Compass, Copy,
  FlaskConical, Layers3, LibraryBig, MapPin, Megaphone, Search, Shapes, Truck, X,
} from 'lucide-react'
import { floorLabel, isLibraryFloor, useRemote } from './api'
import type { Book, Catalogue, Results } from './api'
import { BookCard, Cover, Empty, Pagination, Status } from './ui'

const categoryIcons: Record<string, typeof BookOpen> = {
  Management: BriefcaseBusiness, Finance: Coins, Marketing: Megaphone,
  Economics: BarChart3, Operations: Truck, Research: FlaskConical,
}
const categoryOrder = ['Management', 'Finance', 'Marketing', 'Economics', 'Operations', 'Research']

function HeroSearch() {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(false)
  const results = useRemote<Results>(active && query.trim().length > 1
    ? '/books?limit=3&q=' + encodeURIComponent(query.trim()) : null, 0, 180)
  return <div className="hero-search-area" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setActive(false)
  }} onKeyDown={event => {
    if (event.key === 'Escape') setActive(false)
  }}>
    <form className="hero-search" role="search" onSubmit={event => {
      event.preventDefault()
      setActive(false)
      navigate(query.trim() ? '/search?q=' + encodeURIComponent(query.trim()) : '/browse')
    }}>
      <Search size={23} aria-hidden="true"/>
      <input aria-label="Search books" maxLength={250} placeholder="Title, author, ISBN, or keyword"
        value={query} onFocus={() => setActive(true)} onChange={event => { setQuery(event.target.value); setActive(true) }}/>
      <button className="button gold" type="submit">Search</button>
    </form>
    {active && query.trim().length > 1 && <div className="suggestions">
      <div className="suggest-label" role="status">{results.loading ? 'Searching…' : results.error ||
        (results.data?.total ? 'Matching books' : 'No matching books')}</div>
      {results.data?.items.map(book => <Link key={book.id} to={'/books/' + book.id}>
        <BookOpen size={16}/><span>{book.title}<small>{book.author}</small></span>
      </Link>)}
      {!!results.data?.total && <Link className="suggest-all" to={'/search?q=' + encodeURIComponent(query.trim())}>
        View all {results.data.total} results
      </Link>}
    </div>}
  </div>
}

export function Home() {
  const {data, error, loading} = useRemote<Catalogue>('/catalogue')
  const categories = data?.categories ?? []
  const ordered = [...categories].sort((a,b) => {
    const order = (name: string) => categoryOrder.includes(name) ? categoryOrder.indexOf(name) : categoryOrder.length
    return order(a.name) - order(b.name) || a.name.localeCompare(b.name)
  })
  return <>
    <section className="hero">
      <div className="hero-image" aria-hidden="true"/>
      <div className="shell hero-inner">
        <p className="eyebrow"><span/> INDIAN INSTITUTE OF MANAGEMENT LUCKNOW</p>
        <h1>Find your next<br/><em>great read.</em></h1>
        <p className="hero-description">Explore the Gyanodya collection and find the exact shelf location of any book in the library.</p>
        <HeroSearch/>
        <Link className="hero-browse" to="/browse"><LibraryBig size={16}/> Browse the full catalogue</Link>
      </div>
    </section>
    <section className="stats-band" aria-label="Catalogue at a glance">
      <div className="shell stats-inner">
        {[[BookOpen, data?.total, 'Books in catalogue'], [Shapes, data?.categories.length, 'Subject categories'],
          [Layers3, data?.floors.length, 'Library floors']].map(([Icon, count, label]) => {
            const Glyph = Icon as typeof BookOpen
            return <div className="stat" key={String(label)}>
              <span className="stat-icon"><Glyph size={22} strokeWidth={1.7}/></span>
              <div><strong>{typeof count === 'number' ? count.toLocaleString('en-IN') : '—'}</strong><span>{String(label)}</span></div>
            </div>
          })}
      </div>
    </section>
    <div className="shell catalogue-home">
      {!!data?.demo_total && <p className="demo-note"><CircleHelp size={15}/> Demonstration records are illustrative and do not represent IIM Lucknow holdings.</p>}
      {error && <Status error>{error} <button className="text-button" onClick={() => window.location.reload()}>Try again</button></Status>}
      <section aria-labelledby="categories-title">
        <div className="section-head">
          <div><h2 id="categories-title">Browse by category</h2><p>Explore the collection by subject.</p></div>
          <Link className="section-link" to="/browse">View all books</Link>
        </div>
        {loading && <Status>Loading categories…</Status>}
        {!loading && !error && ordered.length === 0 && <p>No categories have been added yet.</p>}
        <div className="categories-grid">
          {ordered.map((category, index) => {
            const Icon = categoryIcons[category.name] || BookOpen
            return <Link key={category.id} className="category-card" to={'/browse?category=' + category.id}>
              <span className={'category-icon tone-' + index % 6}><Icon size={22} strokeWidth={1.7}/></span>
              <strong>{category.name}</strong><small>{category.count} {category.count === 1 ? 'book' : 'books'}</small>
            </Link>
          })}
        </div>
      </section>
      <section className="recent-section" aria-labelledby="recent-title">
        <div className="section-head"><div><h2 id="recent-title">Recently added</h2><p>The latest additions to the catalogue.</p></div>
          <Link className="section-link" to="/browse?sort=recent">Browse catalogue</Link></div>
        {loading && <Status>Loading recent additions…</Status>}
        <div className="books-grid">{data?.recent.map(book => <BookCard key={book.id} book={book}/>)}</div>
        {data?.recent.length === 0 && <p>New books will appear here when they are added.</p>}
      </section>
      <section className="library-panel"><span className="category-icon"><Compass size={26}/></span>
        <div><h2>About Gyanodya</h2><p>Learn how to read a shelf location and use the library catalogue.</p></div>
        <Link className="button outline" to="/about">About the library</Link>
      </section>
    </div>
  </>
}

export function CataloguePage({searchPage = false}: {searchPage?: boolean}) {
  const [params, setParams] = useSearchParams()
  const {data: catalogue, error: filtersError} = useRemote<Catalogue>('/catalogue')
  const q = params.get('q') ?? ''
  const category = params.get('category') ?? ''
  const requestedFloor = params.get('floor') ?? ''
  const floor = isLibraryFloor(requestedFloor) ? requestedFloor : ''
  const sort = params.get('sort') ?? 'recent'
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const [revision, refresh] = useState(0)
  const query = new URLSearchParams({q, floor, sort, page: String(page)})
  if (category) query.set('category', category)
  const {data, loading, error} = useRemote<Results>('/books?' + query, revision, 130)
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'page') next.delete('page')
    setParams(next, {replace: key === 'q'})
  }
  return <>
    <section className="page-banner"><div className="shell">
      <Link className="back-link" to="/"><ChevronLeft size={17}/> Home</Link>
      <h1>{searchPage || q ? 'Search results' : 'Browse books'}</h1>
      <p>Search titles, authors, ISBNs and subjects to find books and their shelf locations.</p>
    </div></section>
    <div className="shell page-space">
      <form className="filters" role="search" onSubmit={event => event.preventDefault()}>
        <label className="field search-field"><span>Search catalogue</span>
          <span className="input-icon"><Search size={19}/><input aria-label="Search catalogue" value={q} maxLength={250}
            placeholder="Title, author, ISBN, or keyword" onChange={event => change('q', event.target.value)}/>
            {q && <button className="icon-button" type="button" aria-label="Clear search" onClick={() => change('q', '')}><X size={17}/></button>}
          </span>
        </label>
        <label className="field"><span>Category</span><select aria-label="Category" value={category} onChange={event => change('category', event.target.value)}>
          <option value="">All categories</option>{catalogue?.categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>
        <label className="field"><span>Floor</span><select aria-label="Floor" value={floor} onChange={event => change('floor', event.target.value)}>
          <option value="">All floors</option>{catalogue?.floors.map(item => <option key={item} value={item}>{floorLabel(item)}</option>)}
        </select></label>
        <label className="field"><span>Sort by</span><select aria-label="Sort by" value={sort} onChange={event => change('sort', event.target.value)}>
          <option value="recent">Recently added</option><option value="title">Title A–Z</option><option value="author">Author A–Z</option>
          <option value="year">Publication year</option>
        </select></label>
      </form>
      {filtersError && <Status error>{filtersError}</Status>}
      {(q || category || requestedFloor || sort !== 'recent') && <button className="text-button clear-filters" onClick={() => setParams({})}>Clear all filters</button>}
      {loading && <Status>Searching the catalogue…</Status>}
      {error && <Status error>{error} <button className="text-button" onClick={() => refresh(revision + 1)}>Try again</button></Status>}
      {data && <>
        <p className="results-count" role="status">{data.total} {data.total === 1 ? 'book' : 'books'}{q && <> matching <strong>“{q}”</strong></>}</p>
        {data.total === 0 && <Empty title="No books found">Try another title, author or keyword, or clear the filters.</Empty>}
        {data.total > 0 && data.items.length === 0 && <Empty title="This page has no books">Choose an earlier results page.</Empty>}
        <div className="books-grid">{data.items.map(book => <BookCard key={book.id} book={book}/>)}</div>
        <Pagination data={data} update={number => {change('page', String(number)); window.scrollTo(0, 0)}}/>
      </>}
    </div>
  </>
}

export function BookDetails() {
  const {id} = useParams()
  const {data: book, loading, error, status} = useRemote<Book>('/books/' + id)
  const [feedback, setFeedback] = useState('')
  if (loading) return <div className="shell page-space"><Status>Loading book details…</Status></div>
  if (!book) return <div className="shell page-space"><Empty title={status === 404 ? 'Book not found' : 'Unable to load this book'}>
    {error} <Link to="/browse" className="text-button">Browse books</Link>
  </Empty></div>
  const location = [['Floor', floorLabel(book.floor)], ['Room', book.room], ['Rack', book.rack], ['Shelf', book.shelf]]
  const metadata = [['ISBN', book.isbn], ['Publisher', book.publisher], ['Publication year', book.year],
    ['Edition', book.edition], ['Category', book.category_name], ['Subject', book.subject],
    ['Accession number', book.accession], ['Call number', book.call_number], ['Keywords', book.keywords]]
    .filter(([, value]) => value)
  async function copyLocation() {
    try {
      await navigator.clipboard.writeText([book!.title, ...location.map(([key,value]) => key + ': ' + value),
        book!.call_number && 'Call number: ' + book!.call_number, book!.directions, book!.demo && 'Demonstration location']
        .filter(Boolean).join('\n'))
      setFeedback('Location copied.')
    } catch {
      setFeedback('Clipboard is unavailable. Select and copy the location below.')
    }
  }
  return <div className="shell page-space">
    <Link className="back-link" to="/browse"><ChevronLeft size={17}/> Browse books</Link>
    <article className="details-layout">
      <aside><Cover book={book}/></aside>
      <div>
        <div className="book-meta"><span>{book.category_name}</span>{book.demo && <span className="demo">Demonstration record</span>}</div>
        <h1>{book.title}</h1>
        {book.author && <p className="detail-author">{book.author}</p>}
        {book.demo && <p className="demo-note"><CircleHelp size={15}/> This record and its location are illustrative.</p>}
        <section className="location-panel">
          <div className="location-head"><h2><MapPin size={23}/> Find this book</h2>
            <button className="button outline" onClick={copyLocation}><Copy size={16}/> Copy location</button></div>
          {feedback && <p className="copy-feedback" role="status">{feedback}</p>}
          <dl className="location-grid">{location.map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
          {book.directions && <p>{book.directions}</p>}
        </section>
        {book.description && <section className="details-section"><h2>About this book</h2><p>{book.description}</p></section>}
        {metadata.length > 0 && <section className="details-section"><h2>Catalogue information</h2>
          <dl className="metadata">{metadata.map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        </section>}
      </div>
    </article>
  </div>
}

export function About() {
  return <>
    <section className="page-banner"><div className="shell">
      <Link className="back-link" to="/"><ChevronLeft size={17}/> Home</Link>
      <h1>About the library</h1><p>Gyanodya e-Library · Indian Institute of Management Lucknow</p>
    </div></section>
    <div className="shell page-space about-layout">
      <article><h2>Find a book on the shelf</h2>
        <p>Gyanodya e-Library helps students, faculty and visitors find books on the Ground Floor and 1st Floor. You can browse and search without an account.</p>
        <ol>
          <li>Search by title, author, ISBN, subject or keyword. Use the category and floor filters to narrow the results.</li>
          <li>Open a book record to see its floor, room, rack and shelf. Use the call number when one is provided.</li>
          <li>Copy the location to keep it handy as you move through the library.</li>
        </ol>
        <p>Records marked <strong>Demo</strong> contain illustrative titles and locations.</p>
        <NavLink className="button primary" to="/browse"><BookOpen size={17}/> Browse books</NavLink>
      </article>
      <figure>
        <img src="/library.webp?v=gyanodaya" alt="Reading area and circular library desk at IIM Lucknow"/>
        <figcaption>Gyanodaya Library, IIM Lucknow. <a href="https://commons.wikimedia.org/wiki/File:Gyanodaya.JPG">Photo by Mrc iiml, Wikimedia Commons</a>.</figcaption>
      </figure>
    </div>
  </>
}

