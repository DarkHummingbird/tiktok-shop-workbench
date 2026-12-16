# 提示词、创作模板与数据契约

[项目总览](00-overview.md) · [Agent 与 Skill](03-agent-harness.md) · [模型与费用](model-evaluation.md) · [验收记录](06-validation.md)

## 从创作入口到时间线（2026-12-16）

### 页面恢复

[shop-navigation.ts](../../src/app/shop/shop-navigation.ts) 生成并校验创作入口。页面地址只保存恢复所需的标识。下列参数不代表模型调用授权。

| 页面 | 传递内容 | 恢复行为 |
| --- | --- | --- |
| `?view=start-video` | 可带 `workspace`、`sku` 和重复的 `image` 参数。`sku` 是商品档案 ID，并非运营填写的商品编号 | 已选图片按原次序读回，最多两个不同 ID。每张图必须属于该商品且角色为 `product` 或 `scene`。未预选商品时可直接选玩法 |
| `?view=assistant` | 同上，可带 `conversation` 表示已发送的会话 | 已有会话走 `resume`。工作区不匹配、原商品或图片失效时，带选图的入口提示重新选择。打开页面不会自动启动模型任务 |
| 商品资料修改 | `command=amend` 使用助手自己的素材选择规则 | 区分入口预选图与对话内的素材。对话可选最多六张图片，改编用的节奏视频另传 `pacingId` |

### 参考片、说话人及节奏

- [参考片播放器](../../src/app/shop/reference-player.tsx)与手动表单共用本地 `reference-cuts` 请求，传入已上传的节奏视频 ID，返回切点秒数数组。点击时间只定位播放器。切点、运营填写的区间和成片镜长是三种不同的数据。
- [模板排镜](../../src/lib/commerce/storyboard.ts)读取 `opening / middle / ending` 开头的时间范围。须从 0 起连续递增，终点不超过 15 秒。按区间比例分配目标片长，取整后补足差额。输入 0–3、3–9、9–12 秒，目标 15 秒时分到 4、7、4 秒。缺项或时间无效时沿用 3∶4∶3 权重。节奏片不能作为时间线画面，单镜超过 15 秒时拆分。
- `speakerNames` 用规则从角色描述中提取显示名。中文双人模板用 `spokenLine` 处理明确的发言前缀，画面动作保留原输入。角色和台词仍由运营核对。对不超过 24 秒的新剧情或双人模板，`beatSeconds` 根据较长对白、说话人数和可读时长，从其他段落调配余量，保持目标片长。不会自动改已建立的分镜。
- [字幕计时](../../src/lib/commerce/timeline.ts)忽略空白，汉字、假名和韩文字每个计 1/5 秒，其余字符每个计 1/14 秒，算入显示的角色名。新建制作版本时，`fitStudioCaptions` 只在裁切区间内延长自动字幕，最多到下一句或当前镜头结束。手填字幕、模拟配音与口型节奏、旧版本和已送审快照保持原值。[送审前检查](../../src/lib/commerce/preflight.ts)对阅读所需时间超过显示时长 0.5 秒以上的字幕仍会提醒。

## 统一文字请求

从网页向 `POST /api/shop` 发送 `action=agent-text`、`provider`、`id`、`revision` 和 `task`。玩法建议和开场使用对话 ID，其余使用项目 ID。账号、商品、计价、凭证及完整提示词由服务端读取。入参不能指定接入地址、金额或原始提示词。

- 首次返回 `quote {ticket,kind,model,provider,estimate}`，只算价。已存在的评审可直接回读。确认时原参数加 `approval=ticket` 与 `confirmed=true`。报价留在当前服务进程 5 分钟，最多 128 份。重启后重新询价。校验输入、工作区、凭证、模型和估价，单次使用。账号单次和累计预算均在发送前检查。
- `intent` 只返回四种玩法之一和理由，运营决定是否切换。`concept` 要求资料完整，返回两个不同的开场，写回会话并递增版本。最终确认才建项目。改资料后回到规则方案。
- `repair` 通过规则校验后返回复查报价，服务器临时保留改稿。确认第二次只发送复查。任意环节未通过均不改稿。最终采用仍走 `story-repair`。正常结果放在 `result` 中。
- 超时不自动补发。相同请求如有结果未知的预留，先核对原账。收到回复不等于已知账单，实际金额由运营核实。无单价时停止。


`script` 和 `board` 还接收 options（skill 为 sales 或 cinema，seconds 为整数）。脚本输出 B1…Bn，每段含 action 与按角色分配的 A1、A2、B1 等短句。进入原有 Beat 结构前清理模型填入的音效说明。排镜只允许 S01…Sn 映射到画面文字。后端分配镜头 ID、素材和片长。已确认台词按句末标点分配，逐段按角色拼回检查见[回放测试](../../evaluation/shop-skills/workbench-verification.test.ts)。

`confirm-director` 提交 id、revision、ticket、confirmed=true。服务端内存保存候选，15 分钟有效，最多 64 份，重启失效。确认时在事务内检查项目、商品、账号语言与偏好、素材和评审决定，不接收客户端替换文本。项目新增可选 director 字段记录方式与片长。已选版本的接镜实况优先，其次为上镜预期结尾，再用文字状态。接续变化纳入制作签名，旧版无 director 字段的草稿沿用原行为。详见[接续规则](../../src/lib/commerce/director-plan.ts)。

## 剧情核对与可撤回改稿（2026-12-15）

[商品规则](../../src/lib/commerce/product-rules.ts)从当前商品事实及限制派生，不依赖账号名称。可选的「禁拍动作」行按中文或英文逗号、顿号分隔。[文字核对](../../src/lib/commerce/story-audit.ts)按脚本段、分镜顺序分别检查，允许一次画面改稿后全稿复核。新增冲突、没有减少问题或原词出现多次的歧义改稿不采用。

GET /api/shop?storyRepair=项目编号 返回最近一次返工或 null。POST /api/shop 的 story-repair 操作要求 id、revision、confirmed=true、undo 和 preview。preview 包含 skuId、facts、guardrails、edits，修改位置用 place 与从零起的 index 表示。服务端重新计算差异，校验草稿、商品事实、限制和待确认评审，在事务中保存新版本、story_repairs 差异与 story.repair 记录。undo 只接受最近一次未撤回且版本一致的改稿。自定义首帧备注保留，原先同步于画面指令的备注一同更新和撤回。

## 分镜编辑与生成前检查（2026-12-15）

- `applyDirections` 用本次打开的镜头编号匹配。每镜 1 至 600 字，缺键、多键、空值、非字符串或重复镜号整批拒收。返回仅替换 direction 的镜头副本。批改只同步与旧画面指令完全相同的首帧备注。单独修改时长、台词仍走原有操作。
- `Observation` 保留 result、state，可加 person、object、scene 各 100 字。按选版记录，关联时复制到 handoff。上镜编号、选版、动作进度和任一状态字段变化均需重核。未填写时兼容旧记录。
- `checkBrief` 使用当前商品限制、画面、首帧、运镜、预期结尾与已关联状态。冲突时阻止新生成，模拟返工另检查返工文字。任务轮询只重新核对原提交签名，不因新规则把已提交结果作废。没有改变存稿 revision、预算预留、送审快照或导出权限。
- [同题复测](13-directed-replay.md)使用同一套画面合并、生成检查和接镜建议函数。离线模型只在评测目录调用。

## 逐镜视觉报告与模拟返工（2026-12-15）

`POST /api/shop` 的三项操作都要求 `mode=fixture`、项目 `id`、草稿 `revision` 与按镜头顺序排列的 `expectedVersions`。生成和选用另需 `confirmed=true`、`reportId` 和 `shotId`。

| 操作 | 输入与结果 |
| --- | --- |
| `vision-inspect` | 可选 `targetShot` 指定模拟问题镜头，默认分散至前三镜。返回 `shop-vision-mock-v1` 报告。 |
| `vision-repair` | `instruction` 为 1–600 字，`effect` 可选 detail、move、bridge。按原镜视频提示词追加「本镜返工要求」并存入 `visionRepair`。相同项目、镜头、报告和返工参数复用已有文件。返回候选与时间线，保持原选版。 |
| `vision-adopt` | `versionId` 必须来自本次报告和本镜原版。返回更新的时间线，前端按新版本列表再次发起检查。 |

报告按镜记录时间段、镜头要求、选版 ID、对照图、采样值和 `product/action/story` 三项意见。首镜接镜项为 skip，证据不足为 unknown，演练问题为 issue，无提示为 clear，选用对应候选后为 recheck，均不代表人工批准。接镜返工后若前镜又被替换，会再次提示核对。像素差异由 100 减去本地帧相似度得到，镜内取首中、中尾两组较大差异，接镜取前尾与本镜开头。数值不参与语义判断。

`vision_reviews` 保存在项目数据库，`GET /api/shop?visionHistory=<项目ID>` 返回最近 12 份。后端按项目、修订、账号、商品档案和有序镜头及版本计算指纹。新时间线任务只附带匹配的最新报告，重复提交相同任务不改旧快照。无匹配报告时保留原人工送审流程。实现见 `vision-review.ts`、`vision-report.ts`、`vision-repair.ts` 和 `production-store.ts`。

## 输入素材与送审前检查（2026-12-15）

- 模型首帧仅在勾选合入角色、且所有定妆角色均绑定人物图时引用整张定妆图。否则模型指令、引用、费用同时移除图 2。本地模拟制作仍可用示意人物。视频模型只接收首帧。
- `preview-generation` 返回的 `inspection` 含 `images`、`notes`、可选 `product` 和 `checklist`。实拍参考缩略图和提交共用 `withFrameReference` 的起点和裁切。读取不到直接输入时预览失败，商品对照缺图仅提醒。对照图、缩略图与核对文案不传给模型。提交摘要加入本机输入文件大小及修改、状态变更时间，不改变已提交任务用于恢复的签名。
- `POST /api/shop` 的 `inspect-cut` 需要项目 `id`、`revision` 和按时间线排列的全部 `expectedVersions`。前后两次核对项目版本和选版顺序。结果逐镜返回 `shotId, versionId, notes, readable, difference?`。检查只读，结果只在当前页显示，离开或切换选版后重新检查。
- 检查当前选版的首尾帧，按 48 × 48 像素采样。亮度低于 12 或高于 245 的样本超过 98%，或明暗跨度小于 8 时提醒。仅在有效续拍关联上比较上镜尾帧与本镜首帧，平均 RGB 绝对差归一化后达到 18% 提醒。它不能辨认商品、标签、人物身份或动作完成度。
- 字幕按每秒约 5 个中日韩文字、14 个其他非空白字符估时，比显示时长多 0.5 秒以上时提醒。已知外加配音比版本长 0.1 秒以上时提示可能截断。阈值为本地试用规则，未做运营数据校准。没有自动审批、扣费或返工。

## 逐镜制作与接镜（2026-12-15）

- `seedStoryboard` 根据玩法权重分配整数秒，再拆分较长的脚本段。每镜用 `beat` 关联脚本段，新增反应镜头显式设置空对白。首次排片目标可选 30、60、90 秒，手工调整后按实际镜头求和。
- `shotPrompts` 的模板版本为 `shop-shot-1`。图片用商品或场景等选定参考，按需增加角色图。视频只收一张首帧。动作和运镜同时保留，Seedance 2.5 分开列素材职责、事件脚本、摄影和一致性要求。秒数和清晰度走请求参数。商品名、事实与限制来自当前档案，系统不会自行核实运营输入。
- `POST /api/shop` 的 `preview-generation` 接受 `id, revision, shotId, step, modelChoice` 和可选 `videoSpec`。step 为 frame 或 motion。返回实际指令、直接引用、未直接发送的素材、规格、请求秒数、人民币估价、预算及摘要。模型首帧和视频提交分别携带 `previewDigest`。服务端重算后校验，输入或估价变化需重看，原任务号重试沿用原记录。新视频任务的 `submitted` 保存模板版本、正文、首帧标识、请求秒数与摘要。旧任务仍按旧签名核对。
- `Shot.plannedEnd` 可选。人工观察按 `observations[versionId] = {state, result}` 保存。result 为 matched、missing 或 early。下一镜可保存 `handoff = {shotId, versionId, state, result, mode, useTail?}`。只有 continue 允许 useTail。cut 重新构图。换版、重排、改观察后核对相邻关系，失效关联会阻止相关生成和送审。复制变体不带原选版关联。
- `GET /api/shop?draft=…&timelineVersion=…&edge=first|last` 从指定项目已渲染的剪辑版本读取缩略图。勾选续拍取尾帧后，制作时由 FFmpeg 截取该版全尺寸尾帧，不发图片请求。画面判断由运营完成。模拟回包只验证请求和剪辑流程。

## 旧稿、构图与字幕契约（2026-12-15）

- 本机 GET /api/shop 的 `legacyScripts=1` 只列旧项目脚本版本摘要，`legacyScript=<id>` 返回 `{text, skipped}`。文件为当前数据根目录的 sqlite.db，按需只读，不经过旧库初始化与崩溃恢复。文字进入预览，明确确认后通过已有草稿保存与 revision 检查，不搬运旧项目状态。
- 运镜预设经 `cameraPresetPrompt` 写入 `StudioShot.motion.notes`，沿用原 600 字上限。选预设本身不提交生成请求。模拟运动单独读取 `motion.move`。
- `Shot.crop` 与 `TimelineVersion.crop` 可选，形如 `{x: 0.8, y: 0.5}`。取值为裁切余量中的比例 0–1，仅 crop 模式保留。居中沿用无字段的旧签名。修改取景会更新本镜版本校验及同源裁切首帧的输入签名。单独创建版本的裁切只作用于该版。
- 上传视频、配音后立即返回 duration（秒）和 audio。截取超界由服务端拒绝。送审稿按 `timelineCut.captions`、已封存的 `studioCut.captions`、送审分镜依次取字幕。播放器与 `?subtitles=<job>&download=1&format=vtt` 共用同一轨道，下载默认 SRT，未通过审核返回 409。

## 送审、恢复与费用契约（2026-12-14）

- `job.id` 定位唯一送审任务，`job.snapshot.production.revision` 对应编辑基线。列表和单条读取返回的 `submission` 根据该项目完整任务插入顺序计算，早于筛选和分页。归档不重排，不向旧快照回写。重用同一冻结任务沿用原序号。下载只接受已通过的任务。来源由送审镜头的 `source` 和 `purpose` 判定，历史不明来源保守标注。
- `queue-media-video` 先查请求编号和同项目同镜头未决任务。跨 revision 只有签名、平台、型号、模式和规格一致才复用。变更后须先处理原任务。结果未知时，`attach-media-video` 要求项目 `id`、`taskId`、已核实的 `remoteId` 和 `confirmed: true`，不提交新生成。取回时重新比较输入签名，旧结果标记为 `obsolete`，仍保留用量。
- `make-product-images` 与 `recognize-product-image` 在真实模式要求同品类 `accountId`。首帧、逐镜视频、脚本评审取服务端项目账号。单次预算预留和账号累计检查在 SQLite 即时事务中完成。历史批次的 `jobs` 和 `shop_spend` 分表存储，累计占用以美分相加，保留原人民币估算，模拟回包占用为零。
- 旧批次兼容规则（2026-12-15）。`batch` 只接受 `mode: "mock"` 和 `confirmedTotal: 0`。`step` 只渲染本地任务，不接受历史任务重提或查询。旧 `attach` 操作已撤下。历史 `mode: "atlas"` 仅供读取与处理原账单，`cancel` 仅适用 `queued`，`settle` 仅适用非排队且尚未核账的记录，须提交 `id`、整数美元美分 `actual` 和 `confirmed: true`。保留原任务号及送审快照。
- `account-budget` 从表单接收整数人民币分 `capFen/jobCapFen` 和编辑前的 `previousCapFen/previousJobCapFen`。服务端在事务中检查原值，保存到账号档案，并维护旧账本兼容值。旧账号按原额度换算，设置人民币额度后拒绝旧页面用美分覆盖。累计为零暂停付费，单次为零只受累计预算限制。
- `GET /api/shop?ledger=1` 返回工作台数据和模型请求明细 `lines`。记录包含 `id/accountId/skuId/projectId/kind/provider/model/mode/estimateCny/actualCny/cents/state/created`。状态有 `fixture`、`pending`、`calculated`、`settled`、`cancelled`。厂商用量换算单独标示，人工核账提交 `settle-spend`、费用记录 `id`、整数人民币分 `fen` 和 `confirmed: true`。视频在提交或执行中禁止提前核账。重复核账拒绝。导出 `?costs=1&account=…` 兼容原 Atlas 美分字段，模型记录按人民币字段识别。
- `?assetUse=1` 按已保存草稿的 `refs` 去重计数。它只表示草稿引用，不能用来推断历史交付文件是否仍需要该素材。

## 当前生成方式

| 路径 | 当前用什么生成 | 产物 |
| --- | --- | --- |
| 创作助手 | 关键词路由、固定追问题、两套开场模板和 `seedScript`。 | 默认规则免费。可另行确认调用文字模型推荐玩法或给出两个开场，确认创意后建稿。 |
| 视频项目 | 免费模板使用 `seedScript` 按玩法和账号语言起稿，`seedStoryboard` 按段落生成初始镜头。可选模型写稿、评审、排镜及返工。逐镜指令供人编辑，模拟媒体由本地渲染器执行。 | 脚本、分镜、模拟预览、字幕和成片。 |
| 快速生成与任务快照 | `compilePrompt` 把账号、商品、方向、品类约束和有序素材绑定拼成文本。 | 提示词与绑定列表。批量试做仅接受本地模拟。 |

## 批量试做的编译顺序和约束

提示词依次写入目标画幅 9:16、时长、市场、口播语言和语气；再附账号定位、人设、画面风格与内容策略；加入玩法规则及按变体轮换的开场方向；最后加入商品、受众、已核实事实、卖点依据、品类规则和素材表。变体开场分别取「先做一个实物使用动作」「先拍特写再拉开演示」「先呈现问题再切到可观察的演示」。

| 品类 | 当前编译约束摘要 |
| --- | --- |
| 服装 | 展示版型、缝线和面料细节，保留颜色、剪裁、标识及尺码信息，避免无依据的合身保证。 |
| 食品 | 保持包装和份量准确，只采用提供的配料和过敏原资料，避免治疗、减重或杜撰营养数据。 |
| 百货 | 按真实尺度展示安装与使用，避免臆造性能、认证和耐用性。 |

所有品类保留商品身份和已提供事实。卖点与依据同时存在时才写入编译器的允许卖点，否则使用「仅作演示」。不根据卖家备注杜撰评价、折扣、稀缺性或背书。现有四套脚本模板仍须人工核对，因为本地规则无法判断事实是否真实、台词是否构成不当宣传。

商品档案通过 `multipart/form-data` 的 `action=dossier` 同时提交字段与多项 `photos`。原图逐张检查，最多 8 张，合计 32 MB。全部通过后，在同一事务中写入档案和绑定该商品的 `product` 记录，失败清理暂存文件。无图片仍使用原 JSON 提交。共享人物图可带 `persona`，也可用 `presenter-profile` 更新。仅接受无商品归属的 `presenter` 图片。账号保存时复制经确认的人设，后续修改角色不会覆盖账号。

**素材规则**：`product` 是当前 SKU 商品原图且至少一张。按输入顺序把图片赋为 `@image1`、`@image2` 等。改编须恰好绑定一条 `pacing`，编号 `@video1`，其余玩法不绑定 `pacing`。`footage` / `external` 和 `voiceover` 属于本地镜头或音轨，快照中用可读编号描述。同一 SKU 或共享素材才可作为项目参考。

### 编译输出片段示例

以下是根据现有规则构造的进出样例，省略无关行。示例商品名是演示数据。

```text
Create an original 9:16 TikTok Shop draft, 8 seconds, for US. Spoken copy: English. Voice: friendly.
Workflow: Handheld creator demo. Open on a concrete need, show real use and close with a soft Shop CTA. Present as a demonstration without invented customer testimony. Open with a concrete product-in-use action.
Product: 收纳盒 (SKU BOX-001). Audience: general shoppers.
Verified product details: PP 材质，尺寸见包装. Allowed claims: demonstrate only. Evidence notes: none supplied.
@image1: 商品原图 (收纳盒正面).
```

## 四个工作流的结构字段

每个输入为去掉首尾空格的文本，建草稿时每字段必填且最多 300 字。下表的顺序同时决定缺字段时先问哪一项。

| `format` | `inputs`（按顺序） | 输出 `script` 顺序 |
| --- | --- | --- |
| `ugc` | `presenter` 人设、`problem` 痛点、`demo` 演示动作、`cta` 引导 | 开场钩子 / 实物示范 / 购买引导 |
| `remake` | `opening` 参考开场、`middle` 参考中段、`ending` 参考收尾、`rewrite` 原创替换 | 开场结构 / 演示节奏 / 收尾转化 |
| `drama` | `lead` 主角目标、`opponent` 阻碍、`setting` 场景、`resolution` 商品解法 | 冲突开场 / 冲突升级 / 商品解法 / 剧情收束 |
| `skit` | `actorA` 角色 A、`actorB` 角色 B、`setup` 铺垫、`punchline` 反转 | 双人铺垫 / 笑点反转 / 商品揭晓 |

每段是 `{action,lineA,lineB}`。画面必填且上限 600，A 台词上限 1400，B 台词上限 600。默认按账号语言使用现有中文或英文模板。剧本段落数须与玩法一致。分镜起稿按段落分配 1–15 秒，商品图作为必需参考，可优先加入绑定的人物或场景图。

## 核心对象与交接关系

| 对象 | 必须理解的字段 | 谁使用 |
| --- | --- | --- |
| 账号 `Account` | `id,name,category,market,language,voice,cap`，可选 `profile`（定位、人设、风格、策略、默认时长、共享人物参考、单条上限）。金额在服务端以美分记。 | 商品匹配、起稿语言、编译和预算。 |
| 商品 `Dossier` | `id,sku,name,category,facts`，以及 `audience,claims,evidence,guardrails`。 | 创作对话、脚本、提示词和审片。 |
| 素材 `Asset` | `id,name,role,skuId,extension,mime`，可选 `duration,audio,tag`。共享素材的 `skuId` 是 `null`。 | 绑定检查、分镜、制作和剪辑。 |
| 草稿 `Production` | `id,revision,accountId,skuId,format,refs,title,inputs,script,shots`；可含 `creative,studio`。 | 连接会话、分镜、制作和送审。草稿最多 24 镜，每镜 1–15 秒。 |
| 镜头 `Shot` | `id,beat,seconds,framing,assetId,refs,direction`，可含 `voiceId,sourceStart,keepAudio,dialogue`。 | `beat` 为段落下标，主素材必须在本镜引用里，实拍起点加时长不得超原片。 |
| 镜头版本 `TimelineVersion` 与时间线 | 保存镜头 ID、来源、时长、素材/产物、音频和字幕配置。每镜可有多个版本及一个当前选用 ID，字幕随已选时长累计偏移。 | 合成、选用历史、送审快照。 |
| 任务 `Job` 与快照 | `id,batchId,accountId,mode,status,quoted,actual,remoteId,snapshot,note,error`。快照含草稿及适用的制作或剪辑版本、账号商品和素材绑定。 | 审片、成本、恢复和下载。 |

## 素材选版、列表与备份契约

| 交接 | 当前契约 |
| --- | --- |
| 商品图 → 视频 | 页面使用 `VideoImageSeed { skuId, refs }`。确认商品图后可附一个场景图，引用使用已入库素材 ID。玩法页往返不创建草稿。表单以这些引用初始化，创作助手开始时仅在 SKU 一致时传入 `refs`。 |
| 模拟镜头 → 时间线 | 「选用此版到剪辑」调用 `create-timeline-version`，传 `source:"studio"` 和 `select:true`。服务端校验草稿版本、所选阶段的有效产物及截取区间。送审通过 `assemble-production` 的 `timeline:true` 冻结当前选用镜头和字幕。 |
| 项目、审核及归档 | `GET /api/shop?projectProgress=1` 返回项目账号、SKU、制作或审核状态、归档标记和下一步。首页以 `dashboard=1` 和账号范围读取摘要。视频项目以 `meta=1&limit=100` 提交筛选和排序，服务端分页，追加页用 `offset`。`set-archive` 接收 `kind:"project"或"job"`、记录 ID 和布尔型 `archived`，归档记录独立保存在 `shop_archives`。 |
| Shop 备份与恢复 | `GET /api/shop?backup=1` 下载备份，`POST /api/shop` 使用 `application/x-shop-backup` 上传文件体。逐文件校验和数据库检查通过后写入独立副本。`backupStatus` 查询当前、下次启动和可选副本。`select-restore` 通过 `id` 选择下次启动使用的副本，空值切回原工作台。 |

## 创作偏好、会话与费用接口

- `GET /api/shop?creativeHistory=1&account=…` 按账号返回会话摘要，空账号表示全部。摘要含 id、accountId、skuId、brief（首句前 120 字）、format、projectId、updated、step。旧会话可缺少后两项。读取时以 resume 返回的下一步为准。
- `GET /api/shop?preferences=账号ID` 返回该账号的设置。`POST creative-preference` 传 `operation:save|remove`、accountId、skuId、version、opening、direction、enabled。skuId 为空串表示账号默认。新建传空版本，后续使用最新返回的版本。opening 取 0、1 或 null，direction 最长 100 字，enabled 取 0 或 1。服务端核对账号、品类和版本后事务写入。删除只移除长期偏好，历史脚本和旧备份仍保留各自内容。
- `creation-agent` 支持 `command:"preferences", skip:true|false` 携带 id 和 revision。响应中 memory 是匹配的设置，applied 是此次使用的内容和来源。proof 同时覆盖生效偏好，确认时仍需选定 concept。
- `GET /api/shop?projectCosts=项目ID` 按 shop_spend.projectId 返回 rows、settled、calculated、reservedCents。前两项金额是人民币元，待核账占用为美元分，显示时按项目汇率换算。无项目归属的记录不分摊。

## API 接力及示例

本地请求使用 `/api/shop`，写入通过 JSON `action` 分发。素材上传使用表单。ID 是应用生成的标识，请求中的示例 ID 只用于展示字段。

```json
{"action":"creation-agent","command":"start","id":"session_demo","revision":0,"accountId":"general","skuId":"sku_demo","text":"拍个开箱体验；出镜人设：店员"}
```

结果含 `session, step, text, bindings, mode, choices, images, proof`，参考改编可含 `pacingId`。后续操作携带会话 ID 和返回的最新 `session.revision`。

- `command:"route"` 提交 `format`。每个玩法分别保留已提交的回答。
- 缺字段时返回 `label,key`。`command:"answer"` 的 `text` 可直接回答当前问题，或用分号、换行分隔多项「字段名：值」。命中标签时只更新识别出的字段。
- `command:"amend"` 整体替换本玩法的 `inputs`，省略或留空的必填项会再次追问。`refs` 为 1 至 6 个不同的图片 ID，必须含当前 SKU 的商品图。场景和人物可用本商品或共享素材。改编另传本商品或共享的节奏视频 `pacingId`。
- 方案阶段返回 `concepts`。接口确认需要 `command:"confirm"`、`concept:0` 或 `1` 和原样回传的 `proof`。服务端重新计算账号创作参数、商品档案、玩法、回答及所用素材 ID 的摘要。发生变化时需重新读取会话并核对。余额变化不影响方案。成功后从 `session.projectId` 打开项目。

```json
{"action":"shot-conversation","command":"send","id":"session_demo","revision":3,"shotId":"shot_two","version":0,"text":"第二镜更有高级感"}
```

逐镜结果含 `thread`，其中 `revision` 对应草稿、`version` 对应当前对话，`messages` 保存双方发言。已提出方案时有 `proposal.changes`，每项包含 `label,before,after`。后续请求使用服务端返回的最新版本。追问可带 `thread.choices`，点击后按普通 `send` 提交选项文字。用 `command:"discard"` 撤回候选并保留原镜头，用 `command:"confirm"` 确认已保存候选，返回 `draftResult`（`draft,previews,studio,timeline`）。草稿被改动或对话版本过期时，需重新打开或读取；界面不覆盖新状态。

其他关键请求包括 `save-production`、`render-shot`、`render-studio`、`create-timeline-version`、`select-timeline-version`、`assemble-production` 和 `review`。草稿保存与修改采用修订号校验，视频导出检查任务状态为已通过。查 Skill 运行记录用 `GET /api/shop?skillRuns=<会话或项目ID>`。

### 模拟制作与时间线接口

`render-studio` 接收 `id,revision,step`，逐镜阶段还接收 `shotId`。阶段值为 `cast / frame / motion / voice / sync`。角色名称、色板和参考图存在 `studio.cast`。逐镜设置存在 `studio.shots[shotId]`，含 `frame`（参考、备注、合入定妆、构图）、`motion`（推近、拉远、固定及备注）、`voice`（两轨台词、音色、速度）和 `sync`（偏移、幅度和位置）。进度以阶段产物令牌返回。同一配置的有效产物可复用，改动可能使依赖该阶段的令牌失效。

时间线渲染请求示例：

```json
{"action":"create-timeline-version","id":"session_demo","revision":4,"shotId":"shot_two","versionId":"version_demo","source":"asset","assetId":"product_demo","sourceStart":0,"seconds":3,"framing":"fit","keepAudio":false,"title":"商品收尾","caption":"到商品页查看尺寸"}
```

该接口输入 `source` 为 `asset` 或 `studio`。选择 `studio` 时，`studioStep:"motion"` 读取本镜逐镜视频，其余情况默认读取 `sync` 口型预览。传入 `studioToken` 时必须与当前有效产物相符。保存的 `TimelineVersion.source` 会进一步归类为 `image,footage,external,studio`。同一版本返回 `id,shotId,title,assetId,sourceName,sourceStart,seconds,framing,keepAudio,voiceId,voiceName,captions,created`。各字幕条目是 `{startSec,endSec,text}`，在版本内使用相对时间，合成时按镜头时长累加。视频截取区间必须落在源片实际时长内。版本长度是 1–15 秒的整数。

`timeline[shotId]` 含 `versions,selected,canRollback`，选择版本时通过 `select-timeline-version` 传 `id,revision,shotId,versionId`，回退改传 `rollback:true`。用 `assemble-production` 并传 `timeline:true` 走统一时间线。审片用 `review` 写入 `id,status,note,checks,expectedUpdated`，expectedUpdated 取当前任务 updated。版本过期须刷新再核对。退回可另带送审时的 shotId，保存到 review_targets 并清除原勾选。reviewHistory 可返回 shotId 与送审时的 ordinal。审核状态允许 `approved/rejected`，创作项目通过需包含 `product,claims,rights,disclosure,delivery` 全部项。

### 失败与边界

| 输入或状态 | 处理 |
| --- | --- |
| 素材与项目不匹配 | 服务端拒绝引用。检查是否同 SKU 或共享角色、场景、参考素材。SKU 原图必须归属当前商品。 |
| 草稿或会话修订落后 | 返回可读错误。重新读取当前状态，核对后再提交。 |
| 待确认的改稿建议不存在或已过期 | 不写入镜头。重新生成候选并检查差异。 |
| 上传类型不匹配、媒体探测失败 | 返回格式或文件错误；按 32 MB 和相应媒体时长限制准备文件。 |
| 成片还未审核通过 | 预览与单独下载有不同权限检查，受保护的成片下载返回冲突状态。 |

## 脚本评审接口

`run-script-review` 接收项目 `id` 与已保存 `revision`。Shop 将每个段落的 A/B 台词分别编号，A 的评审输入还带画面动作，并用 ClipForge 的 `buildJudgePrompt` 和 `parseJudgeResponse` 保存可读准则、评审报告和候选。模拟实例额外把台词重写限制在原长度的 ±20% 并核对数字集合。画面和结构里的规则问题可以作为人工提示。

`decide-script-review` 接收 `id,reviewId,revision,selected`，其中 `selected` 是改稿条目 ID 数组，空数组表示确认保留原稿。任一条目不属于本版或脚本已更新时，拒绝改写。写入脚本和采纳状态在同一事务完成。记录保存在 `script_reviews`，用 `GET /api/shop?scriptReviews=<项目ID>` 回查最近 50 个评审版本。已覆盖到的镜头独立台词或已渲染素材不会被脚本评审自动替换。

## 玩法建议与创意开场的模型返回

[generateAgentIdea](../../src/lib/commerce/creation-agent.ts) 通过 [agent-text](../../src/lib/commerce/agent-text.ts) 调用选定的文字服务。以下为厂商返回结构示例，和网页收到的报价、确认及结果封装分开。默认规则模式无需请求厂商。

| 任务 | 返回示例 | 服务端处理 |
| --- | --- | --- |
| `intent` | `{"format":"drama","reason":"有明确的主角目标和阻碍"}` | 玩法必须是 ugc、remake、drama、skit 之一。理由不能为空，最多保留 240 个字符。运营主动采用后才切换玩法 |
| `concept` | `{"directions":["先拍小夏看表，再转到杯子","先拍冰杯，再交代午休将结束"]}` | 仅在资料已齐、待选开场时允许。必须正好两条不同的非空字符串，每条最多 180 个字符。校验通过后记录模型、候选和上下文并递增会话版本，仍需确认开场才建项目 |

服务端用原需求、商品名、核实事实和禁用限制组装请求，开场任务另带玩法、已填资料和语言。返回时再次核对会话版本和资料凭据 `proof`。生成期间资料发生变化或返回格式错误时，不以新答案覆盖原方案。模型不直接执行镜头修改、审核或发布。

## 厂商 API 配置及评审

- `GET /api/shop?aiConnections=1` 返回厂商是否已配置、选用的模型 ID、可选的百炼业务空间 ID。API Key 仅用于服务端鉴权。
- `save-ai-connection` 保存 `provider,key,model`，百炼可传 `workspace`。空 Key 保留原凭证，空模型使用厂商预设。用 `remove-ai-connection` 移除厂商配置。
- `list-ai-models` 返回 `{source,models}`。 `account` 是厂商接口返回的目录，`presets` 是工作台预置候选。目录列出模型 ID，不代表所有型号都已授权，文字评审还要求模型支持文本生成。
- `agent-text` 的 `review` 任务复用本版已有报告。API 返回必须包含节奏、口语、创意、结构、画面五个维度的意见数组，缺项不保存。报告保留厂商、型号，运营确认后应用。默认免费评审仍走 `run-script-review`。


### 图像与视频接口

`modelChoice` 为 `{provider,model,mode}`，供应商为 `qwen`、`doubao` 或 `sand`，模式为 `fixture` 或 `live`。`sand` 仅提供 `magi-2` 视频，不参与文字评审。路由按图片识别、生图、编辑或首帧、图生视频分别验证型号。图片审核版本和制作产物保留模型来源。浏览器不读取 API Key。

`queue-media-video` 另接收 `videoSpec: {seconds,resolution}`，服务端按模型能力校验。万 3.0 与 HappyWan 的标准版、Prime 均支持 480p、720p、1080p；Seedance 2.5 支持 480p、720p、1080p、4K；MAGI-2 仅支持 1080p。HappyWan 真实调用必须有百炼业务空间 ID。当前工作台每镜保留 1–15 秒，厂商最短生成时长分别为百炼 2 秒、方舟和 Sand AI 4 秒。任务保存项目、镜头、草稿版本、生成规格、报价、输入签名、请求编号和厂商任务号；签名包含规格，旧输入任务不会覆盖当前镜头。`GET /api/shop?mediaVideoTasks=<项目ID>` 可重读状态；`check-media-video` 按原厂商任务号查询并回写。网络错误保留记录供后续查询。
