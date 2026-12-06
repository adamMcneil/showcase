import { SignInExpired } from './googleAuth'

const UPLOADER_URL = (import.meta.env.VITE_UPLOADER_URL ?? '').replace(/\/$/, '')

async function call(token, path, body) {
  const form = body instanceof FormData
  const res = await fetch(UPLOADER_URL + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
    body: form ? body : JSON.stringify(body ?? {}),
  })
  if (res.status === 401) throw new SignInExpired()
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `Uploader returned ${res.status}`)
  return data
}

// taken: when the photo was taken, if known. productName: a new project's name.
export function uploadPhoto(token, { assetFolder, productName, file, taken }) {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('assetFolder', assetFolder)
  if (productName) form.append('productName', productName)
  if (taken) form.append('taken', taken)
  return call(token, '/upload', form)
}

// Every project and photo in Cloudinary, hidden ones included.
export function listProjects(token) {
  return call(token, '/list')
}

// Target: { assetFolder, project: true } or { assetFolder, publicIds: [...] }.
export function setHidden(token, target, hidden) {
  return call(token, '/hide', { ...target, hidden })
}

export function deletePhotos(token, target) {
  return call(token, '/delete', target)
}

export function publish(token) {
  return call(token, '/publish')
}
