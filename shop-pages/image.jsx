import { createElement } from 'react'
import { mediaURL } from './boundary'

// next/image cannot optimize static assets without a Next.js server.
export default function Image({ src, alt, width, height, className, style, onError, loading, title }) {
  return createElement('img', { src: mediaURL(src), alt, width, height, className, style, onError, loading, title })
}
