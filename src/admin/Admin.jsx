import { useEffect, useRef, useState } from 'react'
import { sized } from '../lib/cloudinary'
import { loadManifest } from '../lib/manifest'
import { SignInExpired, signIn, signOut } from './googleAuth'
import Manage from './Manage'
import { fitForUpload, isPhoto, readTaken } from './photoFile'
import { publish, uploadPhoto } from './uploader'
import '../App.css'
import './Admin.css'

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID
const CONFIGURED = Boolean(CLIENT_ID && import.meta.env.VITE_UPLOADER_URL)
const SITE_URL = import.meta.env.BASE_URL
const AUTH_KEY = 'showcase-admin-auth'
const UPLOAD_CONCURRENCY = 2

function load(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key))
  } catch {
    return null
  }
}

function save(key, value) {
  if (value == null) sessionStorage.removeItem(key)
  else sessionStorage.setItem(key, JSON.stringify(value))
}

function storedAuth() {
  const auth = load(AUTH_KEY)
  return auth && auth.expiresAt - Date.now() > 5 * 60_000 ? auth : null
}

export function slugify(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// The tab is in the URL (#manage), so it can be bookmarked.
function modeFromHash() {
  return window.location.hash === '#manage' ? 'manage' : 'add'
}

let nextId = 0

export default function Admin() {
  const [mode, setMode] = useState(modeFromHash)
  const [auth, setAuth] = useState(storedAuth)
  const [error, setError] = useState(null)
  const [projects, setProjects] = useState(null)
  const [target, setTarget] = useState(null)
  const [photos, setPhotos] = useState(null) // [{ id, file, preview, status, url, error }]
  const [skipped, setSkipped] = useState(0)
  const [publishing, setPublishing] = useState(null) // null | 'working' | 'done'

  const step = !auth ? 'signin' : !target ? 'choose' : !photos ? 'pick' : publishing === 'done' ? 'done' : 'upload'

  function fail(e) {
    if (e instanceof SignInExpired) {
      save(AUTH_KEY, null)
      setAuth(null)
    }
    setError(e.message)
  }

  useEffect(() => {
    function onHashChange() {
      setError(null)
      setMode(modeFromHash())
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (!auth || projects) return
    loadManifest()
      .then(setProjects)
      .catch(() => setError('Could not load the project list'))
  }, [auth, projects])

  // Local previews hold the photo in memory until they're let go.
  useEffect(() => {
    if (!photos) return
    return () => photos.forEach(p => URL.revokeObjectURL(p.preview))
    // Only when a new set of photos is chosen, not on every status change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos?.[0]?.id])

  async function handleSignIn() {
    setError(null)
    try {
      const next = await signIn(CLIENT_ID)
      save(AUTH_KEY, next)
      setAuth(next)
    } catch (e) {
      setError(e.message)
    }
  }

  function handleSignOut() {
    signOut(auth.token)
    save(AUTH_KEY, null)
    setAuth(null)
    reset()
  }

  function reset() {
    setTarget(null)
    pickAgain()
  }

  function chooseProject(next) {
    setError(null)
    setTarget(next)
  }

  function pickAgain() {
    setPhotos(null)
    setSkipped(0)
    setPublishing(null)
    setError(null)
  }

  async function startUpload(files) {
    const picked = files.filter(isPhoto)
    setSkipped(files.length - picked.length)
    const next = picked.map(file => ({ id: ++nextId, file, preview: URL.createObjectURL(file), status: 'waiting' }))
    setPhotos(next)
    if (next.length === 0) return
    const failed = await uploadAll(next, next.map((_, i) => i))
    if (failed === 0) await finish()
  }

  async function uploadAll(list, indexes) {
    const queue = [...indexes]
    let failed = 0
    const update = (i, patch) => setPhotos(prev => prev.map((p, j) => (j === i ? { ...p, ...patch } : p)))

    async function lane() {
      while (queue.length) {
        const i = queue.shift()
        update(i, { status: 'uploading', error: null })
        try {
          const original = list[i].file
          const taken = await readTaken(original)
          const r = await uploadPhoto(auth.token, {
            assetFolder: target.assetFolder,
            productName: target.isNew ? target.name : undefined,
            file: await fitForUpload(original),
            taken,
          })
          update(i, { status: 'done', url: r.url })
        } catch (e) {
          failed++
          update(i, { status: 'failed', error: e.message })
          if (e instanceof SignInExpired) {
            queue.length = 0
            fail(e)
          }
        }
      }
    }

    await Promise.all(Array.from({ length: UPLOAD_CONCURRENCY }, lane))
    return failed
  }

  async function finish() {
    setError(null)
    setPublishing('working')
    try {
      await publish(auth.token)
      setPublishing('done')
    } catch (e) {
      setPublishing(null)
      fail(e)
    }
  }

  async function retryFailed() {
    setError(null)
    const indexes = photos.flatMap((p, i) => (p.status === 'failed' ? [i] : []))
    const failed = await uploadAll(photos, indexes)
    if (failed === 0) await finish()
  }

  return (
    <div className="container admin">
      <div className="header">
        <a className="brand" href={SITE_URL}>
          <img className="brand-logo" src={`${SITE_URL}logo.svg`} alt="" width="40" height="40" />
          <h1>{mode === 'manage' ? 'Hide or remove' : 'Add photos'}</h1>
        </a>
        {auth && (
          <button className="link-button" onClick={handleSignOut}>
            Sign out
          </button>
        )}
      </div>

      {CONFIGURED && auth && (
        <nav className="admin-tabs">
          <a href="#add" aria-current={mode === 'add' ? 'page' : undefined}>
            Add photos
          </a>
          <a href="#manage" aria-current={mode === 'manage' ? 'page' : undefined}>
            Hide or remove
          </a>
        </nav>
      )}

      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}

      {!CONFIGURED ? (
        <section className="panel">
          <h2>Not set up yet</h2>
          <p>Photo uploads need a Google sign-in client and the uploader Worker. See docs/adding-photos.md in the repo.</p>
        </section>
      ) : step === 'signin' ? (
        <section className="panel">
          <h2>Sign in</h2>
          <p>Sign in with the Google account that's allowed to change the site.</p>
          <button className="primary" onClick={handleSignIn}>
            Sign in with Google
          </button>
        </section>
      ) : mode === 'manage' ? (
        <Manage token={auth.token} onError={fail} clearError={() => setError(null)} />
      ) : step === 'choose' ? (
        <ProjectChooser projects={projects} onChoose={chooseProject} />
      ) : step === 'pick' ? (
        <PickStep target={target} onPick={startUpload} onCancel={reset} />
      ) : step === 'upload' ? (
        <UploadStep
          target={target}
          photos={photos}
          skipped={skipped}
          publishing={publishing}
          onRetry={retryFailed}
          onPublish={finish}
          onPickAgain={pickAgain}
          onCancel={reset}
        />
      ) : (
        <section className="panel">
          <h2>Done</h2>
          <p>
            Added {plural(photos.filter(p => p.status === 'done').length, 'photo')} to <strong>{target.name}</strong>
            {skipped > 0 && ` (skipped ${plural(skipped, 'file')} that weren't photos)`}. They're on the site now.
          </p>
          <PhotoGrid photos={photos} />
          <div className="actions">
            <button className="primary" onClick={reset}>
              Add more photos
            </button>
            <a className="secondary" href={SITE_URL}>
              View site
            </a>
          </div>
        </section>
      )}
    </div>
  )
}

function ProjectChooser({ projects, onChoose }) {
  const [query, setQuery] = useState('')

  if (!projects) {
    return <p className="muted">Loading projects…</p>
  }

  const q = query.trim()
  const root = projects.find(p => p.assetFolder)?.assetFolder.split('/')[0]
  const slug = slugify(q)
  const existing = q
    ? projects.find(p => p.assetFolder?.split('/')[1] === slug || p.dir.toLowerCase() === q.toLowerCase())
    : null
  const matches = projects.filter(p => p === existing || p.dir.toLowerCase().includes(q.toLowerCase()))
  const canCreate = Boolean(q && slug && root && !existing)

  return (
    <section>
      <p className="muted">Pick the project to add photos to, or type a new project's name.</p>
      {!root && (
        <p className="admin-error">
          The project list doesn't include Cloudinary folders yet. Run the “Update Image Manifest” workflow on GitHub
          once, then reload this page.
        </p>
      )}
      <input
        className="search admin-search"
        type="search"
        placeholder="Search or name a new project…"
        aria-label="Project name"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      <ul className="projects">
        {canCreate && (
          <li>
            <button className="project" onClick={() => onChoose({ name: q, assetFolder: `${root}/${slug}`, isNew: true })}>
              <span className="project-thumb project-new" aria-hidden="true">
                +
              </span>
              <span className="project-text">
                <strong>New project “{q}”</strong>
                <small>Cloudinary folder {`${root}/${slug}`}</small>
              </span>
            </button>
          </li>
        )}
        {matches.map(p => (
          <li key={p.assetFolder ?? p.dir}>
            <button
              className="project"
              disabled={!p.assetFolder}
              onClick={() => onChoose({ name: p.dir, assetFolder: p.assetFolder, isNew: false })}
            >
              <img className="project-thumb" src={sized(p.thumb ?? p.first, 160)} alt="" loading="lazy" />
              <span className="project-text">
                <strong>{p.dir}</strong>
                <small>{plural(p.files?.length ?? 1, 'photo')}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length === 0 && !canCreate && <p className="muted">No projects match.</p>}
    </section>
  )
}

function PickStep({ target, onPick, onCancel }) {
  const input = useRef(null)
  const [dragging, setDragging] = useState(false)

  function pick(fileList) {
    const files = [...(fileList ?? [])]
    if (files.length) onPick(files)
  }

  return (
    <section
      className={`panel drop-zone${dragging ? ' dragging' : ''}`}
      onDragOver={e => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => {
        e.preventDefault()
        setDragging(false)
        pick(e.dataTransfer.files)
      }}
    >
      <h2>
        Add photos to {target.name}
        {target.isNew && <span className="badge">new</span>}
      </h2>
      <p className="muted">Choose photos from this device{window.matchMedia?.('(pointer: fine)').matches ? ', or drop them here' : ''}.</p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={e => {
          pick(e.target.files)
          e.target.value = ''
        }}
      />
      <button className="primary" onClick={() => input.current.click()}>
        Choose photos
      </button>
      <button className="link-button" onClick={onCancel}>
        Choose a different project
      </button>
    </section>
  )
}

function UploadStep({ target, photos, skipped, publishing, onRetry, onPublish, onPickAgain, onCancel }) {
  const done = photos.filter(p => p.status === 'done').length
  const failed = photos.filter(p => p.status === 'failed').length
  const busy = photos.some(p => p.status === 'waiting' || p.status === 'uploading')

  if (photos.length === 0) {
    return (
      <section className="panel">
        <h2>No photos chosen</h2>
        <p>{skipped > 0 ? `None of the ${plural(skipped, 'file')} chosen were photos.` : 'Nothing was chosen.'}</p>
        <div className="actions">
          <button className="primary" onClick={onPickAgain}>
            Choose again
          </button>
          <button className="secondary" onClick={onCancel}>
            Choose a different project
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="panel">
      <h2>Adding photos to {target.name}</h2>
      <p className="muted">
        {publishing === 'working'
          ? 'Starting the site update…'
          : `Uploaded ${done} of ${photos.length}${failed ? `, ${failed} failed` : ''}${skipped ? ` (skipped ${plural(skipped, 'file')} that weren't photos)` : ''}.`}
      </p>
      <progress max={photos.length} value={done} />
      {!busy && failed > 0 && <p className="admin-error">{photos.find(p => p.status === 'failed').error}</p>}
      <PhotoGrid photos={photos} />
      {!busy && !publishing && (failed > 0 || done === photos.length) && (
        <div className="actions">
          {failed > 0 && (
            <button className="primary" onClick={onRetry}>
              Retry {plural(failed, 'failed photo')}
            </button>
          )}
          {done > 0 && (
            <button className={failed > 0 ? 'secondary' : 'primary'} onClick={onPublish}>
              {failed > 0 ? `Publish the ${done} uploaded` : 'Update the site'}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function PhotoGrid({ photos }) {
  return (
    <ul className="photo-grid">
      {photos.map(p => (
        <li key={p.id} className={`photo photo-${p.status}`} title={p.error ?? p.file.name}>
          {p.url ? (
            <img src={sized(p.url, 240)} alt="" />
          ) : p.status === 'failed' ? (
            <span>!</span>
          ) : (
            // Hidden if this browser can't show the format (HEIC in most).
            <img src={p.preview} alt="" onError={e => (e.currentTarget.style.visibility = 'hidden')} />
          )}
        </li>
      ))}
    </ul>
  )
}
