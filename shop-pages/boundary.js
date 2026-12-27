// No credentials, file imports or browser persistence on this shared public origin.
function memoryStorage() {
  const values = new Map()
  return {
    get length() { return values.size },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}
export const localStorage = memoryStorage()
export const sessionStorage = memoryStorage()
export const offline = '在线预览使用示例数据。请在本地工作台使用此功能。'
let timer
export function notify() {
  const node = document.getElementById('notice')
  node.textContent = offline
  node.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => { node.hidden = true }, 3000)
}

export const files = new Map([
  ['tissue', '01-tissue.png'], ['coffee', 'input-coffee.jpg'], ['blender', 'input-blender.jpg'],
  ['hoodie', 'hoodie.png'], ['reference', '02-reference-14s.mp4'],
])
export function mediaURL(url) {
  if (!url?.startsWith('/api/shop?')) return url
  const q = new URL(url, location.origin).searchParams
  if (q.has('asset')) return files.get(q.get('asset'))
  const sample = (q.get('video') || q.get('subtitles')) === 'short' ? '03-ugc-preview' : 'desk-demo'
  if (q.has('video')) return sample + '.mp4'
  if (q.has('subtitles')) return q.has('download') && !q.has('format') ? sample + '.srt' : sample + '.vtt'
  const clip = q.get('timelineVersion') ?? q.get('shot') ?? q.get('studio')
  if (/^(shot|short)-[123]$/.test(clip)) {
    if (q.get('step') === 'frame' || q.get('edge') === 'first') return clip + '-first.jpg'
    if (q.get('edge') === 'last') return clip + '-last.jpg'
    return clip + '.mp4'
  }
}
