import { useState, useEffect, useCallback } from 'react'
import Gallery from './components/Gallery'
import AllPhotos from './components/AllPhotos'
import Modal from './components/Modal'
import { loadManifest } from './lib/manifest'
import './App.css'

export default function App() {
  const [entries, setEntries] = useState(null) // null = loading
  const [error, setError] = useState(null)
  const [modal, setModal] = useState(null) // { entry, idx }
  const [query, setQuery] = useState('')
  const [view, setView] = useState(() => window.location.hash === '#photos' ? 'photos' : 'projects')

  const changeView = useCallback((next) => {
    setView(next)
    const url = window.location.pathname + window.location.search + (next === 'photos' ? '#photos' : '')
    window.history.replaceState(window.history.state, '', url)
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    loadManifest()
      .then(setEntries)
      .catch(e => setError(e.message))
  }, [])

  // Back button (especially on mobile) closes the viewer instead of leaving the site
  useEffect(() => {
    const onPop = () => setModal(null)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const openModal = useCallback((entry, idx = 0) => {
    setModal({ entry, idx })
    window.history.pushState({ modal: true }, '')
  }, [])

  const closeModal = useCallback(() => {
    if (window.history.state?.modal) window.history.back()
    else setModal(null)
  }, [])

  const navigate = useCallback((dir) => {
    setModal(prev => {
      if (!prev) return null
      const files = prev.entry.files || [prev.entry.first]
      const idx = (prev.idx + dir + files.length) % files.length
      return { ...prev, idx }
    })
  }, [])

  const setIdx = useCallback((idx) => {
    setModal(prev => prev ? { ...prev, idx } : null)
  }, [])

  if (error) return <div className="container"><p>Error loading images</p></div>

  const filtered = entries?.filter(e =>
    e.dir.toLowerCase().includes(query.trim().toLowerCase())
  )

  return (
    <div className="container">
      <div className="header">
        <div className="brand">
          <img className="brand-logo" src="logo.svg" alt="" width="40" height="40" />
          <h1>Stuff I made out of Wood</h1>
        </div>
        <input
          className="search"
          type="search"
          placeholder="Search projects…"
          aria-label="Search projects"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <div className="view-toggle" role="tablist" aria-label="View">
          <button
            role="tab"
            aria-selected={view === 'projects'}
            className={view === 'projects' ? 'active' : ''}
            onClick={() => changeView('projects')}
          >
            Projects
          </button>
          <button
            role="tab"
            aria-selected={view === 'photos'}
            className={view === 'photos' ? 'active' : ''}
            onClick={() => changeView('photos')}
          >
            All photos
          </button>
        </div>
      </div>
      {entries === null ? (
        <div className="grid" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="skeleton-card" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="no-results">No projects match “{query.trim()}”</p>
      ) : view === 'photos' ? (
        <AllPhotos entries={filtered} onOpen={openModal} />
      ) : (
        <Gallery entries={filtered} onOpen={openModal} />
      )}
      {modal && (
        <Modal
          entry={modal.entry}
          idx={modal.idx}
          onClose={closeModal}
          onNavigate={navigate}
          onSetIdx={setIdx}
        />
      )}
    </div>
  )
}
