// Getting a photo from the device ready to upload.

// Cloudinary's free plan takes images up to 10 MB.
const MAX_UPLOAD_BYTES = 10_000_000
const MAX_SIDE = 4000

export function isPhoto(file) {
  return (file.type ?? '').startsWith('image/')
}

// When the photo was taken, from its camera (EXIF) data: "2026-04-11T01:53:08"
// in the camera's local time, or null. Only JPEGs are read; for other formats
// the site looks the date up in Cloudinary later.
export async function readTaken(file) {
  try {
    const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer())
    return exifDate(view)
  } catch {
    return null
  }
}

function exifDate(view) {
  if (view.getUint16(0) !== 0xffd8) return null // not a JPEG
  let offset = 2
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset)
    const length = view.getUint16(offset + 2)
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null // image data, no EXIF before it
    // APP1 starting "Exif\0\0"
    if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966 && view.getUint16(offset + 8) === 0) {
      return tiffDate(view, offset + 10)
    }
    offset += 2 + length
  }
  return null
}

function tiffDate(view, tiff) {
  const little = view.getUint16(tiff) === 0x4949
  const u16 = at => view.getUint16(at, little)
  const u32 = at => view.getUint32(at, little)

  // Tag → value offset within one IFD (image file directory).
  function entries(ifd) {
    const found = {}
    const count = u16(ifd)
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12
      found[u16(entry)] = entry + 8
    }
    return found
  }
  function ascii(valueAt) {
    const start = tiff + u32(valueAt)
    let s = ''
    for (let i = 0; i < 19; i++) s += String.fromCharCode(view.getUint8(start + i))
    return s
  }

  function date(raw) {
    const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(raw)
    return m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}` : null
  }

  const ifd0 = entries(tiff + u32(tiff + 4))
  // DateTimeOriginal (in the Exif IFD) is when it was taken; DateTime (IFD0)
  // can be when it was last edited, so it's only the fallback.
  let original = null
  try {
    const exifAt = ifd0[0x8769] ? u32(ifd0[0x8769]) : 0
    const exifIfd = exifAt ? entries(tiff + exifAt) : {}
    if (exifIfd[0x9003]) original = date(ascii(exifIfd[0x9003]))
  } catch {
    // A broken Exif IFD; try IFD0's date.
  }
  return original ?? (ifd0[0x0132] ? date(ascii(ifd0[0x0132])) : null)
}

// The photo as it should be uploaded: unchanged when it fits Cloudinary's
// limit, otherwise scaled down to a JPEG that does (read its date first, as
// scaling drops the camera data).
export async function fitForUpload(file) {
  if (file.size <= MAX_UPLOAD_BYTES) return file
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(`${file.name} is over 10 MB and this browser can't shrink it. Export a smaller copy and try that.`)
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()

  for (const quality of [0.9, 0.8, 0.7]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= MAX_UPLOAD_BYTES) {
      return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' })
    }
  }
  throw new Error(`${file.name} is too large to upload, even scaled down.`)
}
