# 项目、资产与导出

## 本地工程

双击根目录的 `启动模拟器.cmd`。启动器优先使用 dist，修改模拟器源码后应先重新构建。已有服务或其他程序占用 4310 时，启动器会打开新分配的本地地址。

1. 选择「打开本地工程」，粘贴绝对路径。支持包含 project.json 的目录、project.json 本身、内含 game/project.json 的开发根目录、单个 Lua 文件、千星关卡目录或其中的 .gil 文件。
2. 默认只读，点「打开并运行」。F8 在工具面板和铺满窗口的试玩视图之间切换。常用工程可以固定在列表顶部。「移除」只清除路径记录，原文件保留。
3. 选「变更时提示」「自动重载」或「手动重载」。自动重载会重新启动当前场景，游戏内进度可能丢失。需要保留输入时先用提示模式，再点「重载并重放」。
4. 普通工程可在打开时选择「编辑原始 Lua」。只允许保存清单挂载的现有 Lua，保存会检查文件版本。清单保持只读。构建生成的脚本应保持只读。需要写入回放、保存项目配置或导出时用工作区副本。

### 选择正确的配置

- 对于分模块源码，先用原工程的构建工具生成脚本。模拟器直接读取清单挂载的 Lua，不自动执行工程脚本或安装依赖。
- 单个 Lua 默认使用基础模板。选择千星关卡时只定位 external_lua_file，不读取 .gil 内部数据。多脚本、真实模板编号或特定宿主需要展开「单脚本与千星关卡的模拟清单」，粘贴项目 JSON 或套用已注册工程的配置。套用后核对脚本名与路径，必要时调整。单脚本填写文件名，关卡从 external_lua_file/ 开始。
- 路径与可选模拟清单保存在工作区的 external/，按来源分配独立 ID，与同名工作区副本共存。临时运行只在当前服务中记住路径，关闭页面不会停止服务。每次重载都读取磁盘，目录链接和越界脚本会被拒绝。移动工程后移除旧记录再打开新位置。

### 命令行

在模拟器目录的 PowerShell 中运行下列任一命令，将示例路径替换为实际工程路径。

```powershell
.\启动模拟器.cmd --project "$(Join-Path $HOME 'Projects\MyGame')" --play
.\启动模拟器.cmd --project "$(Join-Path $HOME 'Projects\MyGame\main.lua')" --temporary
```

可省略 `--play` 以显示工具面板。`--temporary` 不写入最近工程记录。脚本集成也可直接使用 `node --import tsx server/main.ts --production --project "工程绝对路径"`，加 `--open` 自动打开浏览器，加 `--auto-port` 允许端口冲突时切换。隔离测试可用 MILIASTRA_WORKSPACE 指定独立工作区。

## 使用已有项目

1. 双击根目录的 `启动模拟器.cmd`，浏览器打开本地地址。
2. 左侧选择已登记或已导入的工程，切换到“运行预览”。空列表时先用“打开本地工程”。
3. 从宿主树打开 Lua，保存后切回预览，点击“重新加载”；想回到原场景使用“重载并重放”。
4. 调整规范预制体时用“预制体编辑”；提取现有画面时，在运行预览勾选“检查”，选择父节点并点“提取美术预制体”。

## 导入

- “导入项目”接受包含 project.json 的目录，或单个 .lua 文件的绝对路径。服务复制文件，不执行源目录的安装命令、构建脚本或 Lua。
- 单 Lua 导入会创建根宿主和五类基础模板。使用 Prefab_* 全局名即可预览；若脚本依赖其它文件或复合模板，需要配置清单并按整个项目导入。
- 无清单目录可在导入窗口的“自定义项目清单”填写 hosts/templates/canvas/mocks。
- ID 使用小写字母、数字、下划线或连字符；同 ID 不会覆盖现有项目。脚本路径使用项目内 `/` 分隔的相对路径。

## 文件归属

默认工作区是模拟器的同级目录 `MiliAstra-Workspace`。可用 `MILIASTRA_WORKSPACE` 指定其它位置。工作区和程序目录不能相互包含。下表路径相对于工作区。

| 路径 | 内容 |
|---|---|
| external/ | 按路径登记的外部工程信息，临时打开不登记 |
| projects/ | 主动导入的项目副本，副本中的 export/ 和 replays/ 分别存放导出脚本与回放 |
| maps/ | 显式保存或试玩时保存的 .level.json 地图 |
| library/ | .prefab.lua 共享预制体和 .instances.json 实例数据 |
| exports/ | 手工导出的完整项目目录及 SHA-256 清单 |
| cache/、logs/ | 缓存和日志目录 |

“导出项目”只复制指定的项目副本。迁移用户工作区时需保留共享库和地图，外部工程的源文件仍保存在原路径。旧版用户如需保留已有数据，请先备份，再手动迁移到独立工作区。

图元库“截图渐变校准”保存到当前 project.json 的 primitiveCalibration。默认纯白；降低底部不透明度可近似截图中的渐变。该设定只影响模拟器预览，不会改千星内置图片或改变170×170默认大小。

## Agent

网页内 `window.miliastra.command(name,args)` 与人工界面共用命令；编辑页先用 view.open 打开。命令列表由 `commands()` 实时返回，未就绪的命令会报错。

| 命令 | 参数 |
|---|---|
| project.list/open | 无参数 / `{id}` |
| project.external | `{source, temporary?, editable?, manifest?}` 打开并进入预览，使用返回的 project.id 操作外部工程 |
| project.forget | `{id}` 取消外部登记，不删除工程 |
| project.import | `{source,id,manifest?}` |
| project.export | `{id}`，返回导出目录和逐文件哈希 |
| project.read/write | `{id,path}` / `{id,path,content,revision}` |
| assets.calibrate | 在图元页传 `{bottomAlpha}`，0–1 |
| prefab.document/open/save/saveAs/export | 查询 / `{path}` / 无参数 / `{path}` / 无参数 |
| prefab.select/update/add/remove/order | `{ids}` / `{ids,patch}` / `{kind}` / 无参数 / `{direction:1或-1}` |
| prefab.undo/redo/align/expose/unexpose | 撤销重做 / `{axis}` / `{name,node,property}` / `{name}` |

命令返回 Promise；应等待命令及页面载入状态后再操作新视图。保存/载入中的修改会被拒绝；文件写入必须携带读取时的 revision，不能用过期内容覆盖外部编辑。

运行时命令、记录格式见 [runtime-debugging.md](runtime-debugging.md)；实例与插件见 [editor-plugins.md](editor-plugins.md)；差异见 [compatibility.md](compatibility.md)。
