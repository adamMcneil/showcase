import { sized } from '../lib/cloudinary'
import './AllPhotos.css'

// Every photo from every project in one place, newest first, uncropped.
export default function AllPhotos({ entries, onOpen }) {
  const photos = entries.flatMap(entry => {
    const files = entry.files || [entry.first]
    return files.map((url, idx) => ({
      entry,
      idx,
      url,
      date: entry.dates?.[idx] ?? entry.added ?? '',
    }))
  })
  // Stable sort keeps project/photo order for photos without dates
  photos.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0))

  return (
    <div className="all-photos">
      {photos.map(p => (
        <button
          key={`${p.entry.dir}-${p.idx}`}
          className="all-photo"
          aria-label={`Open ${p.entry.dir} photo ${p.idx + 1}`}
          onClick={() => onOpen(p.entry, p.idx)}
        >
          <img
            src={sized(p.url, 600)}
            srcSet={[300, 600, 900].map(w => `${sized(p.url, w)} ${w}w`).join(', ')}
            sizes="(max-width: 600px) 50vw, 260px"
            alt={`${p.entry.dir} ${p.idx + 1}`}
            loading="lazy"
            decoding="async"
          />
          <span className="all-photo-label">{p.entry.dir}</span>
        </button>
      ))}
    </div>
  )
}
