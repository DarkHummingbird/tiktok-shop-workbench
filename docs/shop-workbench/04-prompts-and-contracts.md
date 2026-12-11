# 提示词、创作模板与数据契约

## 当前生成方式

| 路径 | 当前用什么生成 | 产物 |
| --- | --- | --- |
| 创作助手 | 关键词路由、固定追问题、两套开场模板和 `seedScript`。 | 方向建议、用户确认后的脚本草稿。没有大模型系统提示词调用。 |
| 视频项目 | `seedScript` 按玩法和账号语言起稿，`seedStoryboard` 按段落生成初始镜头。逐镜指令供人编辑，模拟媒体由本地渲染器执行。 | 脚本、分镜、模拟预览、字幕和成片。 |
| 快速生成与任务快照 | `compilePrompt` 把账号、商品、方向、品类约束和有序素材绑定拼成文本。 | 提示词与绑定列表。可选 Atlas 路径已有适配，真实请求未验收。 |

## 编译顺序和约束

提示词依次写入目标画幅 9:16、时长、市场、口播语言和语气；再附账号定位、人设、画面风格与内容策略；加入玩法规则及按变体轮换的开场方向；最后加入商品、受众、已核实事实、卖点依据、品类规则和素材表。变体开场分别取「先做一个实物使用动作」「先拍特写再拉开演示」「先呈现问题再切到可观察的演示」。

| 品类 | 当前编译约束摘要 |
| --- | --- |
| 服装 | 展示版型、缝线和面料细节，保留颜色、剪裁、标识及尺码信息，避免无依据的合身保证。 |
| 食品 | 保持包装和份量准确，只采用提供的配料和过敏原资料，避免治疗、减重或杜撰营养数据。 |
| 百货 | 按真实尺度展示安装与使用，避免臆造性能、认证和耐用性。 |

所有品类保留商品身份和已提供事实。卖点与依据同时存在时才写入编译器的允许卖点，否则使用「仅作演示」。不根据卖家备注杜撰评价、折扣、稀缺性或背书。现有四套脚本模板仍须人工核对，因为本地规则无法判断事实是否真实、台词是否构成不当宣传。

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
| 草稿 `Production` | `id,revision,accountId,skuId,format,refs,title,inputs,script,shots`；可含 `creative,studio`。 | 连接会话、分镜、制作和送审。草稿最多 8 镜。 |
| 镜头 `Shot` | `id,beat,seconds,framing,assetId,refs,direction`，可含 `voiceId,sourceStart,keepAudio,dialogue`。 | `beat` 为段落下标，主素材必须在本镜引用里，实拍起点加时长不得超原片。 |
| 镜头版本 `TimelineVersion` 与时间线 | 保存镜头 ID、来源、时长、素材/产物、音频和字幕配置。每镜可有多个版本及一个当前选用 ID，字幕随已选时长累计偏移。 | 合成、选用历史、送审快照。 |
| 任务 `Job` 与快照 | `id,batchId,accountId,mode,status,quoted,actual,remoteId,snapshot,note,error`。快照含草稿及适用的制作或剪辑版本、账号商品和素材绑定。 | 审片、成本、恢复和下载。 |

## 素材选版、列表与备份契约

| 交接 | 当前契约 |
| --- | --- |
| 商品图 → 视频 | 页面使用 `VideoImageSeed { skuId, refs }`。确认商品图后可附一个场景图，引用使用已入库素材 ID。玩法页往返不创建草稿。表单以这些引用初始化，创作助手开始时仅在 SKU 一致时传入 `refs`。 |
| 模拟镜头 → 时间线 | 「选用此版到剪辑」调用 `create-timeline-version`，传 `source:"studio"` 和 `select:true`。服务端校验草稿版本、本镜有效口型产物及截取区间。送审通过 `assemble-production` 的 `timeline:true` 冻结当前选用镜头和字幕。 |
| 项目、审核及归档 | `GET /api/shop?projectProgress=1` 返回项目账号、SKU、制作或审核状态、归档标记和下一步。页面执行筛选。`set-archive` 接收 `kind:"project"或"job"`、记录 ID 和布尔型 `archived`，归档记录独立保存在 `shop_archives`。 |
| Shop 备份与恢复 | `GET /api/shop?backup=1` 下载备份，`POST /api/shop` 使用 `application/x-shop-backup` 上传文件体。逐文件校验和数据库检查通过后写入独立副本。`backupStatus` 查询当前、下次启动和可选副本。`select-restore` 通过 `id` 选择下次启动使用的副本，空值切回原工作台。 |

## API 接力及示例

本地请求使用 `/api/shop`，写入通过 JSON `action` 分发。素材上传使用表单。ID 是应用生成的标识，请求中的示例 ID 只用于展示字段。

```json
{"action":"creation-agent","command":"start","id":"session_demo","revision":0,"accountId":"general","skuId":"sku_demo","text":"拍个开箱体验；出镜人设：店员"}
```

结果含 `session, step, text, bindings, mode`。若下一步缺字段，还包含 `label,key`；创意阶段含 `concepts`。接下来以返回的 `session.revision` 提交 `answer`，通过 `text` 传当前字段答案。确认方案使用 `command:"confirm"` 与 `concept:0` 或 `1`，成功后从 `session.projectId` 打开项目。选玩法使用 `command:"route"` 与 `format`。

```json
{"action":"shot-conversation","command":"send","id":"session_demo","revision":3,"shotId":"shot_two","version":0,"text":"第二镜更有高级感"}
```

逐镜结果含 `thread`，其中 `revision` 对应草稿、`version` 对应当前对话，`messages` 保存双方发言。已提出方案时有 `proposal.changes`，每项包含 `label,before,after`。后续请求使用服务端返回的最新版本。用 `command:"confirm"` 确认已保存候选，返回 `draftResult`（`draft,previews,studio,timeline`）。草稿被改动或对话版本过期时，需重新打开或读取；界面不覆盖新状态。

其他关键请求包括 `save-production`、`render-shot`、`render-studio`、`create-timeline-version`、`select-timeline-version`、`assemble-production` 和 `review`。草稿保存与修改采用修订号校验，视频导出检查任务状态为已通过。查 Skill 运行记录用 `GET /api/shop?skillRuns=<会话或项目ID>`。

### 模拟制作与时间线接口

`render-studio` 接收 `id,revision,step`，逐镜阶段还接收 `shotId`。阶段值为 `cast / frame / motion / voice / sync`。角色名称、色板和参考图存在 `studio.cast`。逐镜设置存在 `studio.shots[shotId]`，含 `frame`（参考、备注、合入定妆、构图）、`motion`（推近、拉远、固定及备注）、`voice`（两轨台词、音色、速度）和 `sync`（偏移、幅度和位置）。进度以阶段产物令牌返回。同一配置的有效产物可复用，改动可能使依赖该阶段的令牌失效。

时间线渲染请求示例：

```json
{"action":"create-timeline-version","id":"session_demo","revision":4,"shotId":"shot_two","versionId":"version_demo","source":"asset","assetId":"product_demo","sourceStart":0,"seconds":3,"framing":"fit","keepAudio":false,"title":"商品收尾","caption":"到商品页查看尺寸"}
```

该接口输入 `source` 为 `asset` 或 `studio`。选择 `studio` 需已生成该镜口型产物。保存的 `TimelineVersion.source` 会进一步归类为 `image,footage,external,studio`。同一版本返回 `id,shotId,title,assetId,sourceName,sourceStart,seconds,framing,keepAudio,voiceId,voiceName,captions,created`。各字幕条目是 `{startSec,endSec,text}`，在版本内使用相对时间，合成时按镜头时长累加。视频截取区间必须落在源片实际时长内。版本长度是 1–15 秒的整数。

`timeline[shotId]` 含 `versions,selected,canRollback`，选择版本时通过 `select-timeline-version` 传 `id,revision,shotId,versionId`，回退改传 `rollback:true`。用 `assemble-production` 并传 `timeline:true` 走统一时间线。审片用 `review` 写入 `id,status,note,checks`，允许 `approved/rejected`，创作项目通过需包含 `product,claims,rights,disclosure,delivery` 全部项。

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

## 后续真实模型所需契约

若接入模型，应把商品与参考资料当作输入数据，模型只输出受约束的玩法建议、缺项、创意候选或明确的镜头字段修改。服务端仍核对 SKU/素材归属、输出字段、修订版本与人工确认。当前仓库没有这个模型返回 Schema 或线上系统提示词。现行代码契约以 [路由](../../src/app/api/shop/route.ts)、[编译器](../../src/lib/commerce/compiler.ts)、[脚本模板](../../src/lib/commerce/storyboard.ts)、[生产校验](../../src/lib/commerce/production-store.ts) 和 [时间线类型](../../src/lib/commerce/timeline.ts) 为准。

## 厂商 API 配置及评审

- `GET /api/shop?aiConnections=1` 返回厂商是否已配置、选用的模型 ID、可选的百炼业务空间 ID。API Key 仅用于服务端鉴权。
- `save-ai-connection` 保存 `provider,key,model`，百炼可传 `workspace`。空 Key 保留原凭证，空模型使用厂商预设。用 `remove-ai-connection` 移除厂商配置。
- `list-ai-models` 返回 `{source,models}`。 `account` 是厂商接口返回的目录，`presets` 是工作台预置候选。目录列出模型 ID，不代表所有型号都已授权，文字评审还要求模型支持文本生成。
- `run-api-script-review` 需要 `id,revision,provider,confirmed:true`。同一个脚本版本沿用已存评审，进行中的 API 评审按项目和版本合并。模型输出沿用脚本评审校验，模型报告保存厂商和所用型号。审核意见或改稿仍由运营确认，失败时页面返回错误，保留本地模拟入口。


### 图像与视频接口

`modelChoice` 为 `{provider,model,mode}`，供应商为 `qwen`、`doubao` 或 `sand`，模式为 `fixture` 或 `live`。`sand` 仅提供 `magi-2` 视频，不参与文字评审。路由按图片识别、生图、编辑或首帧、图生视频分别验证型号。图片审核版本和制作产物保留模型来源。浏览器不读取 API Key。

`queue-media-video` 另接收 `videoSpec: {seconds,resolution}`，服务端按模型能力校验。万 3.0 与 HappyWan 的标准版、Prime 均支持 480p、720p、1080p；Seedance 2.5 支持 480p、720p、1080p、4K；MAGI-2 仅支持 1080p。HappyWan 真实调用必须有百炼业务空间 ID。当前工作台每镜保留 1–15 秒，厂商最短生成时长分别为百炼 2 秒、方舟和 Sand AI 4 秒。任务保存项目、镜头、草稿版本、生成规格、报价、输入签名、请求编号和厂商任务号；签名包含规格，旧输入任务不会覆盖当前镜头。`GET /api/shop?mediaVideoTasks=<项目ID>` 可重读状态；`check-media-video` 按原厂商任务号查询并回写。网络错误保留记录供后续查询。
