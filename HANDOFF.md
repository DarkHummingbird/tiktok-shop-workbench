# TikTok Shop 工作台接手说明

交接日期为 2026-12-10，最近续作验收为 2026-12-11。**请在这个现有仓库续作。当前 Shop 扩展主要保存在本地工作树，仓库 HEAD 仍是 ClipForge 的 `dd3b019`。** 已查看工作树，Shop 页面、接口、规则和文档包含未提交文件。仅重新克隆上游或切换到该提交，会缺少目前的 Shop 实现。

```text
/Users/ddl/Documents/Codex/2026-12-09/referenced-chatgpt-conversation-this-is-an/outputs/tiktok-shop-workbench
```

## 当前产品

| 功能 | 现状 |
| --- | --- |
| 账号、商品和素材 | 按实际名称管理多个账号。服装、食品和百货是品类。商品以 SKU 暂存事实、卖点依据和参考素材。支持按标题、账号、SKU 和状态检索项目或成片，支持归档及取消归档。 |
| 商品图 | 可识别并人工确认商品信息，按 ImageStudio 六图位策划及批量生成候选，浏览大图、选版、编辑另存、审核入库。在发起视频项目前预览并确认商品图与可选场景图，返回修改保留选择。 |
| 创作、分镜和交付 | 达人商品体验、参考广告改编、剧情带货短片、双人趣味广告均有独立表单。规则式创作助手可追问、给两套创意、多轮修改指定镜头，并保留 Skill 记录。脚本有五视角评审。Atlas 卡片用于逐镜制作，模拟、实拍、外部视频和旁白可进统一时间线，支持逐镜选版、比较和回退。人工审核后可下载 MP4 和 SRT。 |
| API 连接 | Gemini、OpenAI、Claude、DeepSeek、千问、豆包、MiniMax 有预置连接和文字模型；Sand AI 提供 MAGI-2 视频连接，不参与文字评审。脚本评审可选择已连接模型，逐次确认后调用。厂商目录与本地预置候选分别标注。 |
| 百炼、方舟、Sand AI 媒体 | 同平台复用一份 Key，只有配置后才显示对应厂商型号，本地模拟始终可选。分别按图像识别、生图、编辑、首帧、图生视频选择型号。新生成视频目录使用万 3.0、HappyWan 标准版/Prime、Seedance 2.5 和 MAGI-2，不再提供万 2.6 或旧 Flash。万 3.0 与 HappyWan 支持 480p/720p/1080p，Seedance 2.5 另有 4K，MAGI-2 为 1080p。HappyWan 需要百炼业务空间 ID。视频提交后在本地记录规格、报价和任务号，刷新后查询原任务。若首帧、时长、清晰度或其他模型输入已变化，旧任务不会覆盖当前镜头。Chrome 验收使用模拟厂商回包和本地媒体。 |
| 人民币估算 | 脚本评审、识图、生图、编辑、首帧、逐镜视频、Atlas 快速试做都在操作前显示估算。文字按 Token 区间，图片按实际请求数及输入和输出张数，视频按模型生成规格。模拟显示零费用并可展示公开价参考。视频任务保留提交时的估算。 |
| 备份与恢复 | 可下载 Shop 数据库及素材和成片。导入校验后生成独立副本，选择副本并重启才会切换；可选回原数据。API Key 另存，不随 Shop 备份导出。 |
| 续做与 UI/UX | 新建表单和已有项目均有本机恢复副本，按数据副本、项目和 revision 隔离；已建项目停止输入后按队列自动保存，迟到响应不覆盖新输入。项目、步骤、镜头可写入 URL 并支持前进后退。首页可直达原视频任务，页面可见时每 8 秒自动查询。快速试做已并入项目内，镜头费用可汇总，项目与成片每页 100 条可加载更多，筛选时读取全集；改编批量保留参考片，退回后重审保留旧快照。页头、多账号提示、送审 revision、费用确认和 390px 小屏均已优化。实施与验收见 `docs/shop-workbench/07-ux-optimization.md`、`06-validation.md`。 |

## 本机启动与数据保护

先读 [AGENTS.md](AGENTS.md) 和 [启动说明](SHOP-WORKBENCH.md#本地启动)，检查工作树，以及是否已有服务使用日常数据目录。安装指令和 Node.js、pnpm、FFmpeg 版本要求以启动说明为准。日常入口为 `http://127.0.0.1:3468/shop`，最近续作已启动并核验 HTTP 200；后续接手仍须先检查当前端口，不能假定服务一直运行。

用于续作验证的示例。端口和绝对数据目录可换成空闲的隔离位置：

```sh
unset SHOP_LIVE_MEDIA SHOP_ENABLE_ATLAS SHOP_ATLAS_API_KEY
APP_DATA_DIR="$PWD/../../work/shop-handoff-local-check" corepack pnpm dev --hostname 127.0.0.1 --port 3498
```

- 未指定 `APP_DATA_DIR` 时，Shop 数据在仓库的 `data/shop-workbench/`。指定后在该数据根目录的 `shop-workbench/`。恢复副本和启动选择也在同一数据根目录。日常实例和测试实例不要共用一套数据。
- API Key 文件在数据根目录的 `shop-ai-connections/`。截图、日志、交接和版本控制中避免包含凭证。
- 使用隔离数据继续模拟。除非用户明确同意本次真实调用及可能费用，保持真实媒体和 Atlas 付费开关关闭，也不要主动发起真实文字评审。保持 TikTok 发布在本地流程之外。

## 从哪里继续读代码

| 内容 | 入口 |
| --- | --- |
| 运营导航、商品图、分镜编辑与剪辑 | [Shop 页面目录](src/app/shop)、[Shop API 路由](src/app/api/shop/route.ts) |
| 创作助手和评审 | [创作 Agent](src/lib/commerce/creation-agent.ts)、[脚本评审存储](src/lib/commerce/script-review-store.ts)、[Agent 与 Skill 文档](docs/shop-workbench/03-agent-harness.md) |
| 账号凭证、厂商模型与媒体任务 | [API 凭证](src/lib/commerce/ai-connections.ts)、[媒体型号](src/lib/commerce/media-catalog.ts)、[厂商适配](src/lib/commerce/media-provider.ts)、[视频任务存储](src/lib/commerce/media-video-store.ts) |
| 人民币估算 | [计费表与计算](src/lib/commerce/cost-estimate.ts)、[页面费用显示](src/app/shop/cost-preview.tsx)。核对日期为 2026-12-10，USD/CNY 使用 2026-12-09 的参考价 6.7081，当前没有实时汇率服务。 |
| SKU、成片和恢复数据 | [SQLite 存储](src/lib/commerce/store.ts)、[备份与恢复](src/lib/commerce/backup.ts) |
| 上游来源 | ClipForge `dd3b019` 为 AGPL。复用 Atlas Marketing Studio `18ec178` 的分镜卡片及部分任务逻辑，复用 ImageStudio `d3622ac` 的图位、选版和预览组件。保留 [NOTICE](NOTICE) 和 [第三方许可](docs/third-party)。上游检出在仓库外的 `../../work/atlas/` 和 `../../work/image/`。 |

完整资料入口见 [核心文档](SHOP-WORKBENCH.md#核心文档)。页面操作优先查 [运营手册](docs/shop-workbench/05-operator-guide.md)。

## 已验收与尚未验证

- 最近完整回归记录为 **168 个测试文件、1,467 项通过**，生产构建通过。此前 Chrome 按首次上手路径走完四种玩法，从商品图到审核并实际下载 MP4/SRT。实际运营人员独立试用仍待安排。
- 最近 Chrome 使用隔离实例与模拟回包验证了新建表单和脚本恢复、自动保存竞态、URL 前进后退、原任务自动查询且只提交一次、项目内批量试做、项目费用汇总、100+ 项目与成片加载更多，以及当前选版、送审 revision、通过后继续改稿和 390px 无横向裁切。临时实例和验收数据已清理，结果见 `docs/shop-workbench/06-validation.md`。图片和视频型号已验证只在对应 API Key 配置后显示，移除配置会清空选择。直接打开镜头制作 URL 会初始化配置，各工作区均通过 390px 无横向裁切验收。
- 最近媒体与报价验收覆盖万 3.0、HappyWan、Seedance 2.5、MAGI-2 的规格和模拟请求、图片像素档报价，以及 720p/1080p/4K 变化。未调用真实付费接口。
- 备份恢复此前在 Chrome 实测过重启切换和重新下载成片，恢复前后文件字节一致。
- 真实供应商 Key 的账户权限、额度与计费、图片和视频质量、配音与口型质量仍待实际联调。当前配音和口型仍有模拟占位。剪映或 CapCut 工程导入没有通过结论，TikTok 直连未实现。这些是验收边界，续作范围以新聊天中的用户要求为准。

| 证据 | 在当前开发工作区的位置 |
| --- | --- |
| 测试与构建日志 | [测试日志](../../work/shop-cost-tests.log)、[构建日志](../../work/shop-cost-build.log) |
| 最新费用验收的成片与字幕 | [MP4](../../work/shop-cost-media-video.mp4)、[SRT](../../work/shop-cost-media-video.srt) |
| 最新浏览器复验脚本 | [文字费用](../../work/check-shop-cost-text.cjs)、[媒体费用](../../work/check-shop-cost-media.cjs)、[模拟供应商回包](../../work/shop-ai-test-fetch.cjs) |
| 四种玩法验收 | [验收记录](docs/shop-workbench/06-validation.md)、[复验脚本](../../work/check-shop-latest-four.cjs)、[样片目录](../../work/shop-latest-four-evidence/) |

`../../work/` 在 Git 仓库外。浏览器脚本依赖本机 Chrome、Playwright、FFmpeg 和对应的测试文件，有些脚本使用固定测试端口；换环境时先核对路径、端口和隔离数据。单独复制或克隆仓库不会带上这些证据。

## 可直接粘贴到新会话

> 继续做我现有的 TikTok Shop 多账号带货视频工作台。项目目录是 `/Users/ddl/Documents/Codex/2026-12-09/referenced-chatgpt-conversation-this-is-an/outputs/tiktok-shop-workbench`。先读该目录的 `HANDOFF.md`、`AGENTS.md` 和相关核心文档，再核对 `git status` 与当前服务。Shop 扩展有本地未提交改动，请直接在这份项目上继续，保留现有数据库、素材、成片和恢复副本。验证时使用独立数据目录和模拟回包，未经我明确同意不调用付费 API、不发布到 TikTok。接下来按我在新会话提出的具体任务做。
