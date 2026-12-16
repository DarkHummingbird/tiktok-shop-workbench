# 创作 Skill 实验室

> 后续已完成[同一模型实测与盲评工具验证](12-local-skill-trial.md)。以下记录保留原文归档阶段的验收范围。

2026-12-15 · 研发离线评测 · 实验 `8b3dfaf67f7da506` · 支出 ¥0

[打开交互报告](../../evaluation/shop-skills/reports/8b3dfaf67f7da506-a07741.html) · [查看原始结果](../../evaluation/shop-skills/reports/8b3dfaf67f7da506.json) · [上轮适配规则实验](10-skill-comparison.md)

**本轮验证了版本、题目、原文装载和评分程序。公开 Skill 的成稿质量仍待同一模型实际执行后比较。** 实验室使用独立的文件目录。运营页面、模型连接、生产默认规则、审核和已交付项目均未改动。HTML 是只读快照，切换下拉框只改变对照视图。

## 如何查看

1. 打开「同题对照」，选择视频提示词 D3。上镜已经开盖，本镜却仍要求再开一次。左侧可读公开原文，右侧是本地 v2。下方展示新增规则。选不同候选时应看到相同的输入摘要和不同的请求摘要。
2. 在「Shop 基线」展开任一组，看工作台本地函数实际输出的镜头、时长和台词。下方是前一轮的适配规则复跑结果。不能用那轮的数字给完整外部 Skill 排名。
3. 「原文与来源」可搜索仓库、名称和适用场景。93 个公开条目按本地采集时的提交和 SHA-256 核验。7 个进入本轮，其余仅保留出处、适用说明、许可线索及摘要。另有 3 份 ShortFilm 模板和 17 个项目条目，区分 ClipForge 自带 Skill、Atlas 和 ImageStudio 已复用模块、Shop 自研规则。保留现有项目许可与声明。许可线索只用于定位原材料。
4. 「版本与记录」列出默认实验版本、选择原因、回退轨迹、请求检查结果和已导入的本地模拟评分。默认版本只决定离线导出时优先取哪一份。原版按归档索引顺序初始化，尚无质量排名。

## 统一测试集

| 阶段 | 候选 | 同题规模 | 核验方法 |
|---|---|---:|---|
| 分镜设计 | ai-storyboard-director、selling-point-storyboard | 2 × 12 | 达人、改编、剧情、双人各 30、60、90 秒。检查总时长、单镜与数量上限、事件顺序、台词归属、动作和商品绑定。90 秒属于电商分镜的扩展压力题，建议单列。 |
| 视频提示词 | image-to-video-shots 原版和本地 v2、multi-model-shot-prompts、seedance-prompt | 4 × 16 | 单镜 5 秒、竖屏、首帧描述。12 条正常要求及 4 条冲突。核对正文与问题是否互斥，有冲突先提问。 |
| 剧情连贯 | seedance-continuation、layer-video-continuity | 2 × 18 | 给定结尾、选版和动作事实，区分取尾帧、重新构图、先改动作及暂停核对。预期答案单独保存。 |
| ShortFilm 模板 | segment_plan_zh、segment_design_zh、staging_continuity_zh | 各 1 条 | 独立验证分段、段内设计和站位检查的变量绑定，不计入通用对照排名。 |

总计 46 道同组题、124 份原文请求，另有 3 份模板请求。每份接收记录包含题号、输入与请求摘要、收到的文本摘要、长度及附件数量。原始 SKILL.md 按 UTF-8 字节核对，配套 Markdown 作为独立附件保留。模板按原格式填入演练数据。正文与附件都按资料读取，不执行上游代码，不下载依赖，不调用厂商。部分原包要求可见图片、动态查表、额外引用或多阶段确认，这些依赖没有模拟为已经满足。

工作台本地 `seedScript` 和 `seedStoryboard` 共输出 12 组、104 镜，全部通过本轮六项结构检查。使用合成资料及素材标识，无真实商品图、实拍或模型产物。外部 Skill 仅生成可核验请求，模拟传输只返回收件凭据，不生成虚构的模型答案。

## 版本选择与回退

入口位于 [evaluation/shop-skills](../../evaluation/shop-skills/)，下列命令都在项目根目录执行。需本机 Python 3.9 或以上、Node 和已有项目依赖，无需 Key。归档可直接使用，不依赖原调研目录或桌面上的 ShortFilm 副本。

```sh
python3 evaluation/shop-skills/lab.py list
python3 evaluation/shop-skills/lab.py run
python3 evaluation/shop-skills/lab.py packet video D3 --out /tmp/shop-d3-original.json
python3 evaluation/shop-skills/lab.py packet video D3 --version da416c42723a --out /tmp/shop-d3-v2.json
```

- 研发新增版本时先另存修改后的 Markdown。运行 `python3 evaluation/shop-skills/lab.py add video 8f16616e6c9d ./candidate.md "修改说明"`。本轮只支持从同阶段的已有 Skill 派生正文版本，沿用原附件和许可。新增引用需另外复核，不会自动联网拉取。
- 切换用 `python3 evaluation/shop-skills/lab.py pin video da416c42723a "复测动作冲突"`，回退用 `python3 evaluation/shop-skills/lab.py rollback video "恢复原文"`。其他阶段用 `story`、`join`。名称相同用版本摘要区分。切换后再次运行 `run` 保存新快照。相同内容复用同名文件，存在冲突时停止写入。
- 本次已在实验目录新增 v2、切换并回退。v2 在原文后追加商品证据、否定语义、交接双方和机位冲突检查。D3 请求导出文件的 SHA-256 前缀依次为 242629289adc、a3d80996f5e3、242629289adc。原版和回退文件逐字节相同。v2 保留为待评候选。
- `archive` 是固定来源，`state/versions` 存候选，`state/log` 追加变更历史。单独试验可在子命令前加 `--state /tmp/my-shop-experiment`，新目录从原始归档初始化。实验目录不要填写真实密钥、私密素材或商户信息。HTML 包含候选正文和变更说明。

## 模拟回包和验收边界

用 `packet` 导出的四个字段 `mode`、`source`、`case`、`packetHash`，另附 `output`。视频输出为 prompt 和 question 二选一，接镜为 choice 和 reason，分镜为 shots 数组。完整契约见 [experiment.py](../../evaluation/shop-skills/experiment.py)。运行 `python3 evaluation/shop-skills/lab.py grade ./reply.json`。程序拒绝错题、错版本、重复 JSON 键、非模拟模式或请求指纹不一致的回包。未达标的有效回包返回非零退出码，仍记录问题。再次运行 run 可看本地评分历史。原始回包在 state/grades，默认不进入 Git。

本轮用隔离目录演练了 D3 正负两份手写回包，验证能否区分提问和继续开盖。这些验证样本不进入候选成绩。评分只做结构、原文覆盖和已标注决策检查。能提问不代表问得好，实际镜头衔接也不能由文字覆盖率证明。

验证命令为 `python3 evaluation/shop-skills/test_lab.py` 和 `node_modules/.bin/vitest run --maxWorkers=4`。独立目录执行 7 项实验工具测试及 179 个文件、1,532 项工作台测试通过。另通过 TypeScript、定向 ESLint、Chrome 同题切换、原文展开、搜索和记录回读。未重做生产构建。下一轮真实评测需要单独授权并设定费用上限，固定模型、解码参数、素材及输出契约。保留所有失败与追问，按版本盲评，不自动替换生产规则。
