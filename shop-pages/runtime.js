// Intercept the Shop client's DOM bindings only in the static preview.
import { jsx as single, jsxs as multiple } from 'react/jsx-runtime'
import { mediaURL, notify } from './boundary'
export { Fragment } from 'react/jsx-runtime'

const adapt = render => (type, props, key) => {
  if (typeof type === 'string') {
    if (props.poster) props = { ...props, poster: mediaURL(props.poster) }
    if (props.src) props = { ...props, src: mediaURL(props.src) }
    if (type === 'input' && ['file', 'password'].includes(props.type)) {
      props = { ...props, disabled: true, title: '仅限本地工作台', placeholder: '在线预览不接收密钥' }
    }
    if (type === 'a' && props.href?.startsWith('/') && !props.href.startsWith(import.meta.env.BASE_URL)) {
      const href = props.href.startsWith('/api/shop?') && mediaURL(props.href)
      props = href ? { ...props, href, download: props.href.includes('download=1') ? href : undefined }
        : { ...props, 'data-demo': '', 'aria-disabled': true, href: undefined, onClick: notify }
    }
  }
  return render(type, props, key)
}
export const jsx = adapt(single)
export const jsxs = adapt(multiple)
