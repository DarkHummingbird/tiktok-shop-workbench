# TikTok Shop AI 工作台

给个人卖家和小团队用的本地商品图与短视频工作台。把商品原图、能核实的卖点和拍摄限制存好，再为不同账号写脚本、排分镜、制作和审核视频。**同一件商品可以反复用，第二镜不满意也可以只换第二镜。**

[在线预览与样片](https://darkhummingbird.github.io/tiktok-shop-workbench/) · [安装启动](#安装启动) · [跟做第一条样片](#跟做第一条样片) · [接入模型](#接入模型) · [运营手册](docs/shop-workbench/05-operator-guide.md) · [版本记录](docs/shop-workbench/version-history.md)

![分镜与镜头编辑器。左侧选镜，中间预览商品，右侧修改时长、构图、画面素材和台词](docs/shop-workbench/assets/readme/board.png)

上图是用一张抽纸照片做的 **15 秒、3 镜**练习。可以下载[模拟样片 MP4](docs/shop-workbench/assets/readme/desk-demo.mp4) 和[配套字幕 SRT](docs/shop-workbench/assets/readme/desk-demo.srt)。在 GitHub 的文件页点 Download raw file 即可下载。仓库中的预览已压缩，本次本地导出的原片为 1080 × 1920。

> **第一次用，无需 API Key、白底图或 TikTok 登录。** 默认用本地规则和模板起稿，FFmpeg 合成可播放的样片。画面中的示意人物、节拍声和口型用于检查节奏，模拟模式不会生成真人表演或朗读台词。工作台不会自动发布到 TikTok。

## 适合拿它做什么

比如同一款杯子，一个账号拍开箱，另一个账号拍双人对话。两个账号可以共用原图和规格，各自保留口播语言、角色偏好、项目和预算。审核时能找到当时选用的镜头，之后改稿也不会覆盖那次送审的文件。

| 你要做的事 | 在工作台里怎么做 |
| --- | --- |
| 整理商品与素材 | 在「商品库」维护服装、食品、百货的商品档案和卖点依据。「素材库」收图片、实拍、外部视频和配音。「角色库」可给账号指定常用人物。 |
| 做一套商品图 | 从原图出发，按六个图位策划，或单做主图、场景参考图。比较版本、定稿、人工审核后存回素材库，再带入视频。 |
| 从一句话开始 | 创作助手追问缺少的信息，给出方向，确认后建稿。也可以直接选玩法。脚本支持多视角评审、保留原稿和回看意见。 |
| 只返工一个镜头 | 在分镜中改画面或台词，在时间线混排实拍、外部视频、模拟镜头和 WAV 配音。每镜可并排比较、替换、回退。 |
| 审片和复盘 | 人工通过后下载 MP4、SRT、VTT。需要修改时可退回指定镜头。自行发布后，在「运营分析」回填播放、点击和成交数据。 |

## 安装启动

使用电脑浏览器，在本机运行一个实例。本次在 macOS 上使用 Node.js 24 和 pnpm 10.33.0 验证了依赖安装与启动。首次安装需要联网下载依赖。

### 1. 准备环境

安装 Git、Node.js（建议 22.x（至少 22.12）或 24.x）和 FFmpeg。已装 Homebrew 的 Mac 可运行 `brew install git node@24 ffmpeg`。如果终端找不到刚安装的 Node，可先执行 `export PATH="$(brew --prefix node@24)/bin:$PATH"`。Windows 用户请确保 FFmpeg 的 `bin` 目录在 PATH 中。

在终端分别执行以下命令，确认都能显示版本号。

```sh
git --version
node -v
corepack --version
ffmpeg -version
ffprobe -version
```

如果只有 `corepack` 找不到，先运行 `npm install -g corepack`。以下命令通过 Corepack 使用仓库指定的 pnpm 版本。

### 2. 下载并运行

```sh
git clone https://github.com/DarkHummingbird/tiktok-shop-workbench.git
cd tiktok-shop-workbench
corepack pnpm install --frozen-lockfile
corepack pnpm dev --hostname 127.0.0.1 --port 3468
```

看到 `Ready` 后，保持终端打开，用浏览器访问 **[http://127.0.0.1:3468/shop](http://127.0.0.1:3468/shop)**。第一次打开应看到设置账号的引导。无需手工建数据库或创建 `.env`。

- **关闭**　先保存草稿并等本地合成完成，再回终端按 `Ctrl+C`。
- **下次打开**　在项目文件夹里打开终端，只运行最后一条启动命令，再访问同一地址。
- **已有项目要更新**　先在「备份与恢复」下载备份，关闭服务。在没有本地代码改动的项目目录执行 `git pull --ff-only`，再执行上面的安装和启动命令。

## 跟做第一条样片

### 第一步　建账号，上传一张图

1. 在「账号设置」新建本地账号，名称可填 `@demo_home`，品类选「百货」，口播语言填「中文」，默认时长保留 15 秒。保存后点「下一步：添加商品」。品类保存后固定，付费预算保持 0 即可。
2. 点「上传商品原图」，选择仓库里的 [01-tissue.png](docs/shop-workbench/first-run/01-tissue.png)。它在 `docs/shop-workbench/first-run/` 下，也可以换成自己的 PNG/JPEG 实拍图。每批最多 8 张，合计不超过 32 MB。
3. 商品名填「盒装抽纸」，编号可留空自动生成。对照图片点选「白色」「长方形」「顶部开口」「顶部露出纸巾」。看不出的层数、材质和吸水效果先留空。点「保存商品」，看到「已入库」后点「用这个商品做视频」。

![商品库。上传抽纸原图后，按照片点选能确认的商品特点，保存时原图自动关联商品](docs/shop-workbench/assets/readme/product.png)

### 第二步　选一种创作方式

第一次跟做直接点 **「开始达人商品体验」**。也可以点「与创作助手对话」，输入「给居家办公的人拍一条 15 秒的抽纸使用演示，只拍桌面和手」，按追问补齐资料。两种入口选一个即可。

![新建视频。商品原图已经带入，可以选择创作助手或四种玩法](docs/shop-workbench/assets/readme/start.png)

| 玩法 | 用这盒抽纸怎么拍 |
| --- | --- |
| 达人商品体验 | 吃完点心，手上有碎屑 → 从盒顶抽纸 → 引导查看商品规格。 |
| 参考广告改编 | 上传有权使用的 15 秒以内参考片，检测切点，按自己的商品改写。可用[练习参考片](docs/shop-workbench/first-run/02-reference-14s.mp4)，只借节奏，不沿用原片卖点。 |
| 剧情带货短片 | 视频会议马上开始，手上还沾着饼干碎。桌边的抽纸怎么帮到主角？ |
| 双人趣味广告 | “你把我的纸藏哪儿了？” “你手肘旁边那张，正朝你招手呢。” |

选择达人商品体验后，项目名填「桌边抽纸 · 午后小点心」。填完下面四项，点 **「建立脚本草稿」**。

| 出镜人设 | 受众痛点 | 要拍的使用动作 | 购买引导 |
| --- | --- | --- | --- |
| 小夏 | 吃完点心，手上有碎屑，想找纸巾 | 从桌边纸盒顶部抽出一张纸巾 | 点开商品页看看包装规格 |

### 第三步　评审脚本，制作并选用镜头

1. **脚本**　核对开场、演示、购买引导。点「评审当前脚本」，查看建议，选择采用或「确认保留原稿」。处理完评审后点「从脚本生成分镜」。
2. **分镜与镜头**　逐镜检查原图、时长和台词。想改画面，可展开「和创作助手修改镜头」，输入「第二镜更有高级感」，选择光线、构图或运镜方向，核对后确认。改完先保存分镜。
3. **制作新镜头**　点「补齐所有模拟预览」，等每镜都显示已出视频。可以展开分步设置查看角色定妆、首帧、逐镜视频、配音与口型。
4. **剪辑与送审**　点「选用已制作的 3 镜」，镜数以页面为准。等到每镜都有选版，点「连播预览」。核对画面、声音和字幕，处理「需核对」提示，再点「合成样片并送审」。

> **做完视频却只看到静图？** 「按分镜补齐未选镜头」会用原素材填空。要用刚做好的视频，请在时间线选用制作结果，或在具体镜头的版本列表里点「选用此版本」。

### 第四步　核对送审版本，下载文件

在「审核与交付」找到项目和送审批次，完整播放，逐项核对商品、卖点依据、素材使用权、披露要求和字幕。符合本次用途再填写备注并点「通过」。如有问题，选择退回位置、写明原因，修好后重新送审。

![审核与交付。左侧选择送审版本，中间播放样片，右侧下载 MP4 和两种字幕文件](docs/shop-workbench/assets/readme/delivery.png)

试做完成后，你应该能在「视频项目」重新打开草稿，在「审核与交付」下载对应版本的 MP4 和字幕。更多练习见[第一次试做图文手册](docs/shop-workbench/first-run/第一次试做.md)和[三品类测试图](docs/shop-workbench/first-run/三品类测试图)。

## 接入模型

**可选，可能产生费用。** 建议先跑完上面的免费流程，再试一次文字请求、一张图片或一个镜头。真实调用会将该步骤所需的文字或素材发送给所选平台。

| 想试什么 | Shop 已接入的渠道 |
| --- | --- |
| 创意、脚本、评审、文字返工 | Gemini、OpenAI、Claude、DeepSeek、阿里云百炼、火山方舟、MiniMax |
| 识图填表、商品图生成与编辑、首帧 | 阿里云百炼、火山方舟 |
| 逐镜视频 | 阿里云百炼、火山方舟、Sand AI |

1. **选模型**　在「API 与模型」展开平台，填写该平台的 Key。点左侧型号加入右侧已选清单，保存配置。一个平台的多个用途共用一个 Key。账号目录可见不等于已获调用权限，缺少适配或报价的型号暂不可选。
2. **限费用**　在「费用与预算」选对账号，按人民币设置累计预算和单次预估上限。累计预算为 0 时不能付费生成，单次预估上限为 0 时仍受累计预算约束。每次调用前核对平台、账号和估价，实付以厂商账单为准。
3. **按需打开真实媒体**　只试文字可跳过此步。识图、图片和视频还需要关闭当前服务，在项目根目录的 `.env.local` 中添加一行 `SHOP_LIVE_MEDIA=1`，再启动。页面仍需选择真实模式并确认费用。改回 `0` 并重启即可关闭真实媒体。
4. **先核对再保存**　例如新建商品时，上传原图后选择识图模型和费用账号，核对估价后点「确认识别并填入」识别首图。模型填写的是草稿，请对照商品修改再保存。视频请求中断时，到「任务中心」核对原任务，避免重复扣费。

**验证范围**　[四种玩法的浏览器验收](docs/shop-workbench/06-validation.md)使用本地模拟。厂商接口的模拟回包不能证明真实账号权限、出片质量或账单。角色定妆、节拍配音、示意口型和逐镜视觉质检仍用于演练。剪映工程可导出 JSON，尚未验证各版本剪映或 CapCut 的实际导入。最终审片和发布由人完成。

## 数据、备份与排错

- **数据放在哪里？** 默认在 `data/shop-workbench/`，包括 SQLite、上传文件和成片。可用 `APP_DATA_DIR` 指定数据根目录。Key 单独保存在该根目录下的 `shop-ai-connections/`。请勿公开数据目录或密钥，也不要把本地服务直接暴露到公网。
- **怎么换电脑？** 保存草稿，等任务结束，在「备份与恢复」下载 `.shopbackup`。新电脑安装启动后，选择备份文件、校验并创建副本，选定后重新启动。原工作台保留。备份不含 Key、浏览器未保存表单或旧版 ClipForge 数据。
- **看不到刚建的项目？** 先切回「全部账号」，到「视频项目」检查搜索条件和归档状态。启动时也要使用原来的数据根目录。
- **合成失败？** 在「备份与恢复 → 系统诊断」检查 FFmpeg、ffprobe 和磁盘。若命令不在 PATH 中，可在 `.env.local` 设置 `FFMPEG_PATH`、`FFPROBE_PATH` 为各自的可执行文件绝对路径，再重启。
- **提示找不到 SQLite 原生模块？** 在项目目录确认 `corepack pnpm -v` 为 `10.33.0`，执行 `corepack pnpm rebuild better-sqlite3`，再重启。

## 项目文档

| 读者 | 推荐阅读 |
| --- | --- |
| 运营与审核 | [操作手册](docs/shop-workbench/05-operator-guide.md) · [四种玩法与业务流程](docs/shop-workbench/02-business-workflows.md) · [运营复盘](docs/shop-workbench/operations-metrics.md) |
| 产品与设计 | [项目总览](docs/shop-workbench/00-overview.md) · [PRD](docs/shop-workbench/01-prd.md) · [模型与成本](docs/shop-workbench/model-evaluation.md) · [版本迭代](docs/shop-workbench/version-history.md) |
| 开发与测试 | [运行与验证](SHOP-WORKBENCH.md) · [Agent 与 Skill](docs/shop-workbench/03-agent-harness.md) · [提示词与数据契约](docs/shop-workbench/04-prompts-and-contracts.md) · [验收记录](docs/shop-workbench/06-validation.md) |

## 来源与许可

本项目基于 [ClipForge](https://github.com/xixihhhh/clipforge) 开发，沿用 [AGPL-3.0](LICENSE)，保留原作者版权和 [NOTICE](NOTICE)。[原版中文说明](README.zh-CN.md)与[原版英文说明](README.en.md)供查阅上游功能，当前 Shop 的安装和操作以本页为准。

- [Atlas Marketing Studio](https://github.com/AtlasCloudAI/atlas-marketing-studio) 提供部分分镜交互、提示词与任务恢复逻辑。[MIT 声明](docs/third-party/Atlas-Marketing-Studio-MIT.txt)
- [ImageStudio Remastered](https://github.com/china-luo/ImageStudioRemasteredVersion) 提供商品图策划、选片定稿和白底处理等模块。[MIT 声明](docs/third-party/ImageStudio-MIT.txt)
