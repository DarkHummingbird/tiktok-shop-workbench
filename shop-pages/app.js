import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { ShopWorkbench } from '@/app/shop/workbench'
import { notify } from './boundary'
import '@/app/globals.css'
import './styles.css'

document.addEventListener('drop', event => {
  if (event.dataTransfer?.files.length) {
    event.preventDefault()
    event.stopPropagation()
    notify()
  }
}, true)
createRoot(document.getElementById('root')).render(createElement(ShopWorkbench))
