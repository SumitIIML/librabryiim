import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  BookOpen, ChevronLeft, DatabaseBackup, Download, FileSpreadsheet, KeyRound, LayoutDashboard,
  LibraryBig, ListTree, LockKeyhole, LogOut, Pencil, Plus, Search, Settings, Trash2, Upload, Users,
} from 'lucide-react'
import { ApiError, api, dateLabel, floorLabel, isLibraryFloor, libraryFloors, message, request, useRemote } from './api'
import type { Book, BookFields, Catalogue, Dashboard, Results, Session } from './api'
import { Brand, Empty, Pagination, Status } from './ui'

interface AuthContext {
  identity: Session | null
  ready: boolean
  failure: string
  setIdentity: (identity: Session | null) => void
  perform: (path: string, options?: RequestInit) => Promise<Response>
}
const Auth = createContext<AuthContext | null>(null)
const useAuth = () => useContext(Auth)!

export function AuthProvider({children}: {children: ReactNode}) {
  const [identity, setIdentity] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    let disposed = false
    api<Session>('/admin/session').then(session => {
      if (!disposed) setIdentity(session)
    }).catch(error => {
      if (!disposed && !(error instanceof ApiError && error.status === 401)) setFailure(message(error))
    }).finally(() => {
      if (!disposed) setReady(true)
    })
    return () => { disposed = true }
  }, [])
  async function perform(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers)
    if (identity) headers.set('X-CSRF-Token', identity.csrf)
    if (typeof options.body === 'string') headers.set('Content-Type', 'application/json')
    try {
      return await request('/admin' + path, {...options, headers})
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setIdentity(null)
      throw error
    }
  }
  return <Auth.Provider value={{identity, ready, failure, setIdentity, perform}}>{children}</Auth.Provider>
}

export function AdminLogin() {
  const auth = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const location = useLocation()
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      auth.setIdentity(await api<Session>('/admin/login', {
        method: 'POST', headers: {'Content-Type': 'application/json', 'X-Gyanodya-Request': '1'},
        body: JSON.stringify({username: values.get('username'), password: values.get('password')}),
      }))
    } catch (error) {
      setError(message(error))
    } finally { setBusy(false) }
  }
  const returnTo = typeof location.state?.returnTo === 'string' && location.state.returnTo.startsWith('/admin/')
    ? location.state.returnTo : '/admin'
  if (auth.identity) return <Navigate to={returnTo} replace/>
  return <main className="login-page">
    <section className="login-card">
      <Brand/>
      <Link to="/" className="back-link"><ChevronLeft size={17}/> Back to the catalogue</Link>
      <span className="category-icon"><LockKeyhole size={22}/></span>
      <h1>Admin sign-in</h1><p>Use your authorised library administrator credentials.</p>
      <form className="stack" onSubmit={signIn}>
        {(error || auth.failure) && <Status error>{error || auth.failure}</Status>}
        <label className="field">Username<input name="username" required maxLength={100} autoComplete="username"/></label>
        <label className="field">Password<input name="password" type="password" required maxLength={256} autoComplete="current-password"/></label>
        <button className="button primary" disabled={busy || !auth.ready}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </section>
  </main>
}

const adminNav = [
  ['Overview', '/admin', LayoutDashboard], ['Manage books', '/admin/books', LibraryBig],
  ['Add book', '/admin/books/new', Plus], ['Categories', '/admin/categories', ListTree],
  ['Import & export', '/admin/transfer', FileSpreadsheet], ['Settings', '/admin/settings', Settings],
] as const

export function AdminLayout() {
  const {identity, ready, failure, perform, setIdentity} = useAuth()
  const location = useLocation()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!ready || failure && !identity) return <main className="shell page-space"><Status error={!!failure}>{failure ||
    'Checking your administrator session…'} {failure && <button className="text-button" onClick={() => window.location.reload()}>Try again</button>}</Status></main>
  if (!identity) return <Navigate to="/admin/login" state={{returnTo: location.pathname}} replace/>
  async function logout() {
    setError('')
    setBusy(true)
    try {
      await perform('/logout', {method: 'POST'})
      setIdentity(null)
    } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  return <div className="admin-layout">
    <aside className="admin-sidebar">
      <Brand/>
      <nav aria-label="Administration">
        {adminNav.map(([text, path, Icon]) => <NavLink key={path} end={path !== '/admin/books'} to={path}
          className={({isActive}) => isActive && !(path === '/admin/books' && location.pathname.endsWith('/new')) ? 'active' : ''}>
          <Icon size={18}/>{text}</NavLink>)}
      </nav>
      <div className="admin-sidebar-bottom">
        <Link to="/"><BookOpen size={17}/> Public catalogue</Link>
        <button disabled={busy} onClick={logout}><LogOut size={17}/> {busy ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </aside>
    <main className="admin-main" id="main">
      <div className="admin-top"><span>Library administration</span><span><Users size={16}/> {identity.username}</span></div>
      {error && <Status error>{error}</Status>}
      <Outlet/>
    </main>
  </div>
}

function AdminHeading({title, children, action}: {title: string; children?: ReactNode; action?: ReactNode}) {
  return <div className="admin-heading"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</div>
}

function AddLink() {
  return <Link to="/admin/books/new" className="button primary"><Plus size={18}/> Add book</Link>
}

export function AdminDashboard() {
  const {data, loading, error} = useRemote<Dashboard>('/admin/dashboard')
  return <>
    <AdminHeading title="Catalogue overview" action={<AddLink/>}>Monitor the collection and recent changes.</AdminHeading>
    {loading && <Status>Loading overview…</Status>}{error && <Status error>{error}</Status>}
    {data && <>
      <div className="dashboard-stats">
        {[[BookOpen, 'Total books', data.books], [Users, 'Total authors', data.authors], [ListTree, 'Total categories', data.categories]]
          .map(([Icon, label, count]) => {
            const Glyph = Icon as typeof BookOpen
            return <div className="admin-panel dash-stat" key={String(label)}><span className="category-icon"><Glyph size={22}/></span>
              <div><span>{String(label)}</span><strong>{String(count)}</strong></div></div>
          })}
      </div>
      <section className="admin-panel floor-summary"><h2>Books by floor</h2>
        {data.unverified_floors > 0 && <p>{data.unverified_floors} {data.unverified_floors === 1 ? 'record needs' : 'records need'} a confirmed floor.</p>}
        <div>{data.floors.map(floor => <div key={floor.floor}><span>{floorLabel(floor.floor)}</span>
          <meter min={0} max={Math.max(1, ...data.floors.map(item => item.count))} value={floor.count}
            aria-label={floorLabel(floor.floor)}/><strong>{floor.count}</strong></div>)}</div>
      </section>
      <div className="admin-columns">{([['Recently added', data.recent, 'created'], ['Recently updated', data.updated, 'updated']] as const)
        .map(([title, books, field]) => <section className="admin-panel" key={title}><h2>{title}</h2>
          {books.length ? <ul className="record-list">{books.map(book => <li key={book.id}>
            <Link to={'/admin/books/' + book.id + '/edit'}>{book.title}</Link><small>{dateLabel(book[field])}</small>
          </li>)}</ul> : <p>No records to show yet.</p>}
        </section>)}</div>
    </>}
  </>
}

function Confirm({title, children, label, onClose, run}: {
  title: string; children: ReactNode; label: string; onClose: () => void; run: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const sheet = dialog.current
    sheet?.showModal()
    return () => sheet?.close()
  }, [])
  return <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-title" onCancel={event => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <h2 id="confirm-title">{title}</h2>
    <p>{children}</p>
    {error && <Status error>{error}</Status>}
    <div className="action-row">
      <button className="button outline" autoFocus disabled={busy} onClick={onClose}>Cancel</button>
      <button className="button danger" disabled={busy} onClick={async () => {
        setBusy(true)
        setError('')
        try { await run(); onClose() } catch (error) { setError(message(error)) } finally { setBusy(false) }
      }}>{busy ? 'Working…' : label}</button>
    </div>
  </dialog>
}

export function ManageBooks() {
  const {perform} = useAuth()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [floor, setFloor] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<Book | null>(null)
  const [feedback, setFeedback] = useState('')
  const {data: catalogue} = useRemote<Catalogue>('/catalogue', revision)
  const queryParams = new URLSearchParams({q: query, floor, page: String(page), limit: '15'})
  if (category) queryParams.set('category', category)
  const {data, loading, error} = useRemote<Results>('/books?' + queryParams, revision, 160)
  return <>
    <AdminHeading title="Manage books" action={<AddLink/>}>Search, edit and update shelf locations.</AdminHeading>
    <div className="admin-panel">
      <div className="filters admin-filters">
        <label className="field"><span>Search books</span><span className="input-icon"><Search size={18}/>
          <input placeholder="Title, author, or accession number" value={query} maxLength={250}
            onChange={event => { setQuery(event.target.value); setPage(1) }}/></span></label>
        <label className="field">Category<select aria-label="Category" value={category} onChange={event => {setCategory(event.target.value);setPage(1)}}>
          <option value="">All categories</option>{catalogue?.categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>
        <label className="field">Floor<select aria-label="Floor" value={floor} onChange={event => {setFloor(event.target.value);setPage(1)}}>
          <option value="">All floors</option>{catalogue?.floors.map(item => <option value={item} key={item}>{floorLabel(item)}</option>)}
        </select></label>
      </div>
      {feedback && <Status>{feedback}</Status>}
      {loading && <Status>Loading records…</Status>}{error && <Status error>{error}</Status>}
      {data && (data.total ? <>
        <p className="results-count">{data.total} {data.total === 1 ? 'record' : 'records'}</p>
        <div className="table-scroll"><table>
          <thead><tr><th>Book</th><th>Accession</th><th>Category</th><th>Location</th><th>Actions</th></tr></thead>
          <tbody>{data.items.map(book => <tr key={book.id}>
            <td><strong>{book.title}</strong><small>{book.author || 'Author unspecified'} {book.demo && <span className="demo">Demo</span>}</small></td>
            <td>{book.accession || '—'}</td><td>{book.category_name || '—'}</td>
            <td>{floorLabel(book.floor)}<small>Room {book.room} · {book.rack} / {book.shelf}</small></td>
            <td><div className="table-actions">
              <Link className="icon-button" aria-label={'Edit ' + book.title} to={'/admin/books/' + book.id + '/edit'}><Pencil size={17}/></Link>
              <button className="icon-button remove" aria-label={'Delete ' + book.title} onClick={() => {setSelected(book);setFeedback('')}}><Trash2 size={17}/></button>
            </div></td>
          </tr>)}</tbody>
        </table></div>
        <Pagination data={data} update={setPage}/>
      </> : <Empty title="No books found">Change the filters or add a book to the catalogue.</Empty>)}
    </div>
    {selected && <Confirm title="Delete this book?" label="Delete book" onClose={() => setSelected(null)} run={async () => {
      await perform('/books/' + selected.id, {method: 'DELETE'})
      if (data?.items.length === 1 && page > 1) setPage(page - 1)
      setRevision(value => value + 1)
      setFeedback('Book deleted from the catalogue.')
    }}>“{selected.title}” and its cover will be removed from the catalogue.</Confirm>}
  </>
}

const bookInputs = [
  ['title', 'Book title', 250], ['author', 'Author', 180], ['isbn', 'ISBN', 32],
  ['publisher', 'Publisher', 180], ['year', 'Publication year', 4], ['edition', 'Edition', 180],
  ['subject', 'Subject', 180], ['accession', 'Accession number', 180], ['call_number', 'Call number', 180],
  ['keywords', 'Keywords', 500],
] as const
const locationInputs = [['room', 'Room'], ['rack', 'Rack'], ['shelf', 'Shelf']] as const

export function BookEditor() {
  const {id} = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const {perform} = useAuth()
  const {data: catalogue, error: categoryError} = useRemote<Catalogue>('/catalogue')
  const {data: book, loading, error} = useRemote<Book>(id ? '/books/' + id : null)
  const [coverUpdate, setCoverUpdate] = useState<Book | null>(null)
  const [feedback, setFeedback] = useState(location.state?.created ? 'Book added to the catalogue.' : '')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const fields = Object.fromEntries(data)
    const body = {...fields, year: fields.year ? Number(fields.year) : null, category: fields.category ? Number(fields.category) : null}
    setBusy(true)
    setFailure('')
    setFeedback('')
    try {
      const response = await perform(id ? '/books/' + id : '/books', {
        method: id ? 'PUT' : 'POST', body: JSON.stringify(body satisfies Partial<BookFields>),
      })
      const updated: Book = await response.json()
      if (id) setFeedback('Changes saved to the catalogue.')
      else navigate('/admin/books/' + updated.id + '/edit', {replace: true, state: {created: true}})
    } catch (error) { setFailure(message(error)) } finally { setBusy(false) }
  }
  return <>
    <Link to="/admin/books" className="back-link"><ChevronLeft size={17}/> Manage books</Link>
    <AdminHeading title={id ? 'Edit book' : 'Add a book'}
      action={book && <Link to={'/books/' + book.id} className="button outline">View public record</Link>}>
      Enter the catalogue details and exact shelf location.
    </AdminHeading>
    {categoryError && <Status error>{categoryError}</Status>}
    {error && <Status error>{error}</Status>}{loading && <Status>Loading book…</Status>}
    {(!id || book) && <>
      {feedback && <Status>{feedback}</Status>}
      {failure && <Status error>{failure}</Status>}
      <form key={'fields-' + (id ?? 'new')} className="admin-panel stack" onSubmit={save}>
        <fieldset><legend>Book information</legend><div className="form-grid">
          {bookInputs.map(([key, label, max]) => <label className="field" key={key}>
            {label}{key === 'title' ? ' (required)' : ''}
            <input name={key} type={key === 'year' ? 'number' : 'text'} defaultValue={book?.[key] ?? ''}
              maxLength={max} min={key === 'year' ? 1 : undefined} max={key === 'year' ? 9999 : undefined} required={key === 'title'}/>
          </label>)}
          <label className="field">Category<select aria-label="Category" name="category" key={String(catalogue?.categories.length ?? 'loading')}
            defaultValue={book?.category ?? ''}><option value="">Uncategorised</option>
            {catalogue?.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div></fieldset>
        <fieldset><legend>Physical location</legend><div className="form-grid four">
          <label className="field">Floor (required)
            <select name="floor" required aria-label="Floor (required)"
              defaultValue={book && isLibraryFloor(book.floor) ? book.floor : ''}>
              <option value="" disabled>Select floor</option>
              {libraryFloors.map(floor => <option value={floor} key={floor}>{floorLabel(floor)}</option>)}
            </select>
          </label>
          {locationInputs.map(([key, label]) => <label className="field" key={key}>{label} (required)
            <input name={key} required maxLength={100} defaultValue={book?.[key] ?? ''}/></label>)}
        </div></fieldset>
        <label className="field">Description<textarea name="description" rows={4} maxLength={6000} defaultValue={book?.description}/></label>
        <label className="field">Additional location instructions<textarea name="directions" rows={3} maxLength={2000} defaultValue={book?.directions}/></label>
        <div className="action-row"><Link className="button outline" to="/admin/books">Back to books</Link>
          <button className="button primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add book'}</button></div>
      </form>
      {book && <CoverEditor key={'cover-' + book.id} book={coverUpdate?.id === book.id ? coverUpdate : book} onChange={setCoverUpdate}/>}
    </>}
  </>
}

function CoverEditor({book, onChange}: {book: Book; onChange: (book: Book) => void}) {
  const {perform} = useAuth()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [feedback, setFeedback] = useState('')
  async function change(method: string, body?: FormData) {
    setBusy(true)
    setFailure('')
    setFeedback('')
    try {
      const response = await perform('/books/' + book.id + '/cover', {method, body})
      onChange(await response.json())
      setFeedback(method === 'PUT' ? 'Cover uploaded.' : 'Cover removed.')
    }
    catch (error) { setFailure(message(error)) } finally { setBusy(false) }
  }
  return <section className="admin-panel stack separate-panel">
    <h2>Book cover</h2>
    {book.cover_url && <img className="cover-preview" src={book.cover_url} alt={'Cover of ' + book.title}/>}
    {failure && <Status error>{failure}</Status>}
    {feedback && <Status>{feedback}</Status>}
    <form className="stack" onSubmit={event => {
      event.preventDefault()
      void change('PUT', new FormData(event.currentTarget))
    }}>
      <label className="field">JPG, PNG or WebP up to 4 MB<input name="file" type="file" accept="image/jpeg,image/png,image/webp" required/></label>
      <div className="action-row">
        {book.cover_url && <button className="button outline" type="button" disabled={busy} onClick={() => change('DELETE')}>Remove cover</button>}
        <button className="button primary" disabled={busy}><Upload size={17}/>{busy ? 'Working…' : 'Upload cover'}</button>
      </div>
    </form>
  </section>
}


export function Categories() {
  const {perform} = useAuth()
  const [revision, refresh] = useState(0)
  const {data, error, loading} = useRemote<Catalogue>('/catalogue', revision)
  const [editing, setEditing] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<{id: number; name: string} | null>(null)
  const [failure, setFailure] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setFailure('')
    setFeedback('')
    try {
      await perform(editing ? '/categories/' + editing : '/categories', {
        method: editing ? 'PUT' : 'POST', body: JSON.stringify({name}),
      })
      setFeedback(editing ? 'Category renamed.' : 'Category added.')
      refresh(value => value + 1)
      setEditing(null)
      setName('')
    } catch (error) { setFailure(message(error)) } finally { setBusy(false) }
  }
  return <>
    <AdminHeading title="Manage categories">Organise books by subject and discipline.</AdminHeading>
    <section className="admin-panel stack">
      <h2>{editing ? 'Rename category' : 'Add a category'}</h2>
      {(failure || error) && <Status error>{failure || error}</Status>}{feedback && <Status>{feedback}</Status>}
      <form className="category-form" onSubmit={save}>
        <label className="field">Category name<input required maxLength={100} value={name} onChange={event => setName(event.target.value)}/></label>
        {editing && <button type="button" className="button outline" onClick={() => {setEditing(null);setName('')}}>Cancel</button>}
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save name' : 'Add category'}</button>
      </form>
    </section>
    <section className="admin-panel separate-panel"><h2>Catalogue categories</h2>
      {loading && <Status>Loading categories…</Status>}
      {data?.categories.length === 0 && <p>There are no categories yet.</p>}
      {!!data?.categories.length && <div className="table-scroll"><table>
        <thead><tr><th>Name</th><th>Books</th><th>Actions</th></tr></thead>
        <tbody>{data.categories.map(item => <tr key={item.id}>
          <td><strong>{item.name}</strong></td><td>{item.count}</td>
          <td><div className="table-actions">
            <button className="icon-button" aria-label={'Rename ' + item.name} onClick={() => {setEditing(item.id);setName(item.name);setFailure('')}}><Pencil size={17}/></button>
            <button className="icon-button remove" aria-label={'Delete ' + item.name} onClick={() => setSelected(item)}><Trash2 size={17}/></button>
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    {selected && <Confirm title="Delete this category?" label="Delete category" onClose={() => setSelected(null)} run={async () => {
      await perform('/categories/' + selected.id, {method: 'DELETE'})
      if (editing === selected.id) {setEditing(null);setName('')}
      setFeedback('Category deleted. Its books are now uncategorised.')
      refresh(value => value + 1)
    }}>Books in “{selected.name}” will become uncategorised.</Confirm>}
  </>
}

export function Transfer() {
  const {perform} = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [restore, setRestore] = useState<FormData | null>(null)
  const restoreForm = useRef<HTMLFormElement>(null)
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const response = await perform('/import', {method: 'POST', body: new FormData(form)})
      const {imported} = await response.json()
      form.reset()
      setFeedback(imported + (imported === 1 ? ' book imported.' : ' books imported.'))
    } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  return <>
    <AdminHeading title="Import & export">Transfer catalogue records and manage backups.</AdminHeading>
    {error && <Status error>{error}</Status>}{feedback && <Status>{feedback}</Status>}
    <div className="admin-columns">
      <section className="admin-panel stack">
        <h2><Upload size={20}/> Import books</h2>
        <p>Use the template headers. Duplicate accession numbers or invalid rows stop the entire import.</p>
        <div className="action-row start">
          <a className="button outline" href="/api/admin/template/csv"><Download size={16}/> CSV template</a>
          <a className="button outline" href="/api/admin/template/xlsx"><Download size={16}/> Excel template</a>
        </div>
        <form className="stack" onSubmit={upload}>
          <label className="field">CSV or XLSX up to 5 MB<input name="file" type="file" accept=".csv,.xlsx" required/></label>
          <button className="button primary self-start" disabled={busy}>{busy ? 'Importing…' : 'Import books'}</button>
        </form>
      </section>
      <section className="admin-panel stack">
        <h2><FileSpreadsheet size={20}/> Export catalogue</h2>
        <p>Download all records and shelf locations as CSV or Excel. Use a backup to include covers.</p>
        <div className="action-row start">
          <a className="button outline" href="/api/admin/export/csv"><Download size={16}/> Export CSV</a>
          <a className="button outline" href="/api/admin/export/xlsx"><Download size={16}/> Export Excel</a>
        </div>
      </section>
    </div>
    <section className="admin-panel stack separate-panel">
      <h2><DatabaseBackup size={21}/> Catalogue backup</h2>
      <p>Back up books, categories and cover images. Restoring replaces the current catalogue.</p>
      <a className="button outline self-start" href="/api/admin/backup"><Download size={16}/> Download backup</a>
      <form ref={restoreForm} className="stack" onSubmit={event => {event.preventDefault();setRestore(new FormData(event.currentTarget))}}>
        <label className="field">Gyanodya JSON backup up to 64 MB<input name="file" type="file" accept=".json,application/json" required/></label>
        <button className="button outline self-start">Restore backup</button>
      </form>
    </section>
    {restore && <Confirm title="Replace the current catalogue?" label="Restore catalogue" onClose={() => setRestore(null)} run={async () => {
      const response = await perform('/restore', {method: 'POST', body: restore})
      const {restored} = await response.json()
      setError('')
      setFeedback('Catalogue restored. ' + restored + (restored === 1 ? ' book restored.' : ' books restored.'))
      restoreForm.current?.reset()
    }}>The books, categories and covers in this backup will replace the current catalogue.</Confirm>}
  </>
}

export function AdminSettings() {
  const {perform, setIdentity} = useAuth()
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setFeedback('')
    setError('')
    if (fields.get('new') !== fields.get('confirmation')) {
      setError('The new passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const response = await perform('/password', {method: 'POST',
        body: JSON.stringify({current_password: fields.get('current'), new_password: fields.get('new')})})
      setIdentity(await response.json())
      form.reset()
      setFeedback('Password changed. Other administrator sessions have been signed out.')
    } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  return <>
    <AdminHeading title="Admin settings">Manage your administrator password.</AdminHeading>
    <section className="admin-panel stack settings-panel">
      <h2><KeyRound size={20}/> Change password</h2>
      {error && <Status error>{error}</Status>}{feedback && <Status>{feedback}</Status>}
      <form className="stack" onSubmit={save}>
        <label className="field">Current password<input type="password" name="current" required maxLength={256} autoComplete="current-password"/></label>
        <label className="field">New password (at least 12 characters)<input type="password" name="new" required minLength={12} maxLength={256} autoComplete="new-password"/></label>
        <label className="field">Confirm new password<input type="password" name="confirmation" required minLength={12} maxLength={256} autoComplete="new-password"/></label>
        <button className="button primary self-start" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
      </form>
    </section>
  </>
}

