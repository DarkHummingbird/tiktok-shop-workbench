// The example workspace lives for one page load. Never forward a request.
import { compilePrompt } from '@/lib/commerce/compiler'
import { seedScript, seedStoryboard } from '@/lib/commerce/storyboard'
import { projectDashboard, projectPage } from '@/lib/commerce/project-progress'
import { aiProviders } from '@/lib/commerce/ai-catalog'
import { mockProductImagePlan } from '@/lib/commerce/product-image-plan'
import { timelineCaptionTrack } from '@/lib/commerce/timeline'
import { files, notify, offline } from './boundary'

const accounts = [
  ['daily', '@demo_home', 'general', '桌面好物'],
  ['cafe', '@demo_coffee', 'food', '在家做咖啡'],
  ['wear', '@demo_style', 'clothing', '日常穿搭'],
].map(([id, name, category, positioning]) => ({
  id, name, category, market: 'US', language: '中文', voice: '轻松自然', cap: 0, committed: 0,
  profile: { positioning, presenter: '小夏', style: '自然光实拍', strategy: '用近景演示商品细节', seconds: 15 },
}))
const dossiers = [
  ['tissue', 'BOX-12', '盒装抽纸', 'general', '居家办公人群', '白色，长方形，顶部开口，顶部露出纸巾', '纸巾从盒顶抽取'],
  ['coffee', 'CB-03', '冷萃咖啡浓缩液', 'food', '喜欢自制饮品的上班族', '深色瓶身，瓶装咖啡浓缩液', '可加冰块与牛奶调配'],
  ['hoodie', 'HD-01', '雾霾蓝连帽卫衣', 'clothing', '喜欢休闲穿搭的人群', '蓝色，长袖，连帽套头款，带抽绳和前袋', '前袋和抽绳细节'],
  ['blender', 'CUP-02', '便携榨汁杯', 'general', '办公室人群', '杯身透明，蓝色底座', '透过杯身看见食材'],
].map(([id, sku, name, category, audience, facts, claims]) => ({
  id, sku, name, category, audience, facts, claims, evidence: '示例商品资料和原图', guardrails: '不添加未核实的参数和承诺',
}))
const assets = dossiers.map(({ id, name }) => {
  const extension = files.get(id).split('.').pop()
  return { id, skuId: id, role: 'product', name: name + ' · 正面', extension, mime: extension === 'png' ? 'image/png' : 'image/jpeg' }
})
assets.push({ id: 'reference', skuId: null, name: '桌面展示 · 节奏参考', role: 'pacing', mime: 'video/mp4', extension: 'mp4', duration: 14 })
const connections = Object.entries(aiProviders).map(([provider, meta]) => ({ provider, model: meta.defaultModel, configured: false }))
const drafts = new Map()
const jobs = []
const archived = new Set()
const history = {}
const workspace = { accounts, dossiers, assets, jobs, workspaceKey: 'pages', liveMediaEnabled: false, reviewContext: {} }
const details = id => dossiers.find(item => item.id === id)
function project(id, title, skuId, format, inputs, seconds = 15) {
  const dossier = details(skuId)
  const accountId = accounts.find(a => a.category === dossier.category).id
  const refs = format === 'remake' ? [skuId, 'reference'] : [skuId]
  const script = seedScript(format, inputs, dossier)
  const draft = { id, title, accountId, skuId, format, inputs, refs, revision: 1, script, shots: [] }
  draft.shots = seedStoryboard(draft, assets.filter(a => refs.includes(a.id)), seconds)
    .map((shot, index) => ({ ...shot, id: id + '-' + (index + 1) }))
  const result = { draft, previews: [], studio: { shots: {} }, timeline: {} }
  drafts.set(id, result)
  return result
}
project('latte', '一杯冰拿铁 · 冷萃调配演示', 'coffee', 'ugc', {
  presenter: '小夏', problem: '赶着出门也想喝冰拿铁', demo: '把牛奶倒进冰杯，再缓缓加入冷萃浓缩液', cta: '点击商品页查看调配说明',
})
project('outfit', '出门前五分钟 · 一件卫衣的搭配', 'hoodie', 'drama', {
  lead: '小禾，五分钟内搭好衣服出门', opponent: '室友，在门口催她出发', setting: '早晨的玄关，门边挂着蓝色卫衣', resolution: '套上卫衣，整理帽绳，把钥匙放进前袋',
}).draft.shots = []
project('desk', '办公室早餐 · 这是谁的水杯', 'blender', 'skit', {
  actorA: '小林', actorB: '阿哲', setup: '小林把同事的榨汁杯当成水杯', punchline: '阿哲指着透明杯里的水果说，你的水里也长草莓吗？',
})
project('remake', '客厅抽纸 · 桌面近景改编', 'tissue', 'remake', {
  opening: '0-4 秒，侧面近景', middle: '4-9 秒，切到手部细节', ending: '9-14 秒，商品居中定格', rewrite: '从书桌上的水杯切到抽取纸巾的动作',
}, 14)

// Match the two public sample files and their caption timings.
function sample(id, title, status, durations, ends, middle) {
  const duration = durations.reduce((sum, n) => sum + n)
  const state = project(id, title, 'tissue', 'ugc', {
    presenter: '小夏', problem: '桌面洒了水', demo: '从盒顶抽取纸巾', cta: '点开商品页看看包装规格',
  }, duration)
  const { draft } = state
  const lines = ['这里有个实际用法，我演示给你看。', middle, draft.inputs.cta]
  const clips = draft.shots.map((shot, i) => {
    draft.script[i].lineA = lines[i]
    shot.seconds = durations[i]
    const clip = {
      id: shot.id, shotId: shot.id, source: 'studio', purpose: 'simulation', title: '模拟制作版',
      assetId: null, sourceName: title, sourceStart: 0, seconds: shot.seconds, framing: 'blur',
      keepAudio: true, voiceId: null, voiceName: null, created: new Date().toISOString(),
      captions: [{ startSec: 0.12, endSec: ends[i], text: '小夏 · ' + lines[i] }],
    }
    state.studio.shots[shot.id] = { frame: { token: shot.id }, motion: { token: shot.id } }
    state.timeline[shot.id] = { selected: clip.id, versions: [clip], canRollback: false }
    state.previews.push(shot.id)
    return clip
  })
  const account = accounts[0], dossier = details('tissue')
  const snapshot = { ...compilePrompt(account, dossier, 'ugc', [assets[0]], duration, 1),
    account, dossier, format: 'ugc', duration, variant: 1, production: structuredClone(draft),
    timelineCut: { clips, captions: timelineCaptionTrack(clips) } }
  const note = status === 'approved' ? '已核对样片的商品、画面和字幕。' : ''
  jobs.push({ id, batchId: id, accountId: account.id, snapshot, status, note, submission: 1, mode: 'mock',
    quoted: 0, actual: 0, remoteId: null, error: '', created: new Date().toISOString(), updated: Date.now() })
  history[id] = note ? [{ revision: 1, status, note, created: Date.now() }] : []
}
sample('shot', '居家办公 · 桌面抽纸演示', 'approved', [4, 7, 4], [3.8, 4.26, 2.791], details('tissue').facts)

sample('short', '早餐桌上 · 抽纸开箱', 'review', [3, 5, 3], [3, 1.991, 2.791], '纸巾从盒顶抽取')
jobs.reverse()

function progress({ draft }) {
  const { id, title, accountId, skuId, format, shots } = draft
  const job = jobs.find(j => j.id === id && j.snapshot.production.revision === draft.revision)
  if (id === 'shot' && job?.status === 'approved') {
    return { id, title, accountId, skuId, format, archived: archived.has(id), thumbnailId: skuId,
      status: 'approved', stage: 'timeline', label: '样片已通过 · 3 镜 · 15 秒', action: '查看剪辑' }
  }
  const status = job?.status ?? 'draft'
  const stage = job ? 'review' : shots.length ? 'shots' : 'script'
  const label = job ? '样片 · 送审 1 · ' + ({ approved: '已通过', review: '待审核', rejected: '已退回' })[status]
    : shots.length ? '分镜草稿 · ' + shots.length + ' 镜' : '脚本草稿'
  const action = job ? (status === 'approved' ? '下载样片' : '去审片') : shots.length ? '继续分镜' : '继续脚本'
  return { id, title, accountId, skuId, format, archived: archived.has(id), thumbnailId: skuId, status, stage, label, action, jobId: job?.id }
}
function read(q) {
  if (q.has('projectProgress')) {
    const rows = [...drafts.values()].map(progress)
    const account = q.get('account')
    const inScope = item => !account || item.accountId === account
    return q.has('dashboard') ? projectDashboard(rows.filter(inScope), jobs.filter(inScope)) : projectPage(rows, q, accounts)
  }
  if (q.has('drafts')) return [...drafts.values()].map(item => item.draft)
  if (q.has('draft')) return drafts.get(q.get('draft'))
  if (q.has('budgets')) return accounts
  if (q.has('productImagePlan')) return mockProductImagePlan(details(q.get('productImagePlan')))
  if (q.has('productImageFinals')) return {}
  if (q.has('assetUse')) return Object.fromEntries(assets.map(a => [a.id, [...drafts.values()].filter(d => d.draft.refs.includes(a.id)).length]))
  if (q.has('ledger')) return { data: workspace, lines: [] }
  if (q.has('projectCosts')) return { rows: [], calculated: 0, settled: 0, reservedCents: 0 }
  if (q.has('aiConnections')) return connections
  if (q.has('mediaSettings')) return { liveEnabled: false, connections }
  if (q.has('operations')) return { metrics: [], research: [], approved: jobs.filter(j => j.status === 'approved').map(j =>
    ({ id: j.id, accountId: j.accountId, skuId: j.snapshot.dossier.id, sku: j.snapshot.dossier.sku, title: j.snapshot.production.title, format: j.snapshot.format })) }
  if (q.has('backupStatus')) return { active: '', pending: '', copies: [] }
  if (q.has('storyRepair')) return null
  if (q.has('reviewHistory')) return history[q.get('reviewHistory')] ?? []
  if (q.has('deliveryCheck')) return undefined
  if (q.has('jobLimit') || q.has('jobAll')) return { ...workspace, serverTime: Date.now(), jobTotal: jobs.length }
  return []
}
function edit(body) {
  const { action, id } = body
  if (action === 'save-production') {
    const draft = body.draft
    draft.revision = (drafts.get(draft.id)?.draft.revision ?? 0) + 1
    const state = { draft, previews: [], studio: { shots: {} }, timeline: {} }
    drafts.set(draft.id, state)
    return state
  }
  if (action === 'set-archive' && body.kind === 'project') {
    if (body.archived) archived.add(id)
    else archived.delete(id)
    return { id }
  }
  if (action === 'review' && Object.hasOwn(history, id)) {
    const job = jobs.find(item => item.id === id)
    const { status, note, checks } = body
    Object.assign(job, { status, note, reviewChecks: checks, updated: Date.now() })
    history[id].unshift({ revision: 1, status, note, created: job.updated })
    return { id }
  }
}
export async function previewFetch(url, options = {}) {
  const { pathname, searchParams } = new URL(url, location.origin)
  if (pathname === '/api/shop') {
    const result = options.method === 'POST'
      ? typeof options.body === 'string' && edit(JSON.parse(options.body))
      : read(searchParams)
    if (result !== undefined && result !== false) return Response.json(result)
  }
  notify()
  throw new Error(offline)
}
