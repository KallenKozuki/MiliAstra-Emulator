# 运行预览与 Agent 调试

以启动终端显示的本地地址为准。可预览外部 Lua、导入副本或内存中的地图脚本。外部工程默认只读，只有显式启用编辑才可保存指定 Lua。

## 暂停与重放

- 暂停会立即停止安排新帧，并等待已入队指令完成。单帧、倍速、鼠标及 Agent 输入共用 RuntimeTimeline。
- 录制包含实际执行帧、时间步长、输入、Invoke 和种子/画布比例。自定义 dt 会保留。输入目标保存为名称层级及同名序号。
- “重载并重放”读取最新脚本，从同一种子重新执行到录制结束帧。源码改变导致目标路径不存在时明确报错，不静默跳过。
- 外部工程可选提示、自动重载或手动重载。正在运行的任意 Lua 状态不会直接注入新函数。
- 切换到源码/资产/编辑器视图会暂停并保留当前预览，返回后可继续。换项目会创建新运行时。
- 选择控件后可跳到创建它的源码行；运行树可以搜索名称/编号，查看层级、父节点、锚点、缩放和命中状态。

## 命令

`window.miliastra.command(name, args)` 返回 Promise；`commands()` 查询当前可用命令。编辑面板须先通过 `view.open` 打开。可等待页面加载状态，再发送对应面板命令。

| 命令 | 参数与返回 |
|---|---|
| `view.open` | `{id:'preview'|'source'|'assets'|'prefab'|'instances'|'editor:longmap'}` |
| `assets.list` | 返回跨项目图片清单，含原始ID、分类、默认大小和本地URL；见[素材库说明](assets.md) |
| `assets.get` | `{id}`；返回单项资源元数据，未知ID报错 |
| `runtime.pause/play` | 暂停屏障 / 恢复自动帧 |
| `runtime.step` | `{count,dt}`；count 0–600，默认 dt=1/60；返回快照 |
| `runtime.snapshot` | 等待已入队操作，返回包含树/日志/信号的快照 |
| `runtime.query` | `{name?,kind?,active?}`；筛选节点 |
| `runtime.input` | `{type,target?,x?,y?,...}`；坐标以画布左下为原点 |
| `runtime.locate/screenPoint` | `{id}` / `{x,y}`；返回浏览器鼠标坐标 |
| `runtime.hit` | `{x,y,inspect?}`，传浏览器坐标；返回经层级、遮罩和阻挡筛选的命中控件 |
| `runtime.select/extract` | `{id}` / `{ids}`；选择节点 / 烘焙静态美术子树 |
| `runtime.logs` | 返回日志、信号及兼容诊断分类 |
| `runtime.performance` | `{reset?:boolean}`；有界8192条计时，返回模拟Hz、分段耗时P95/P99、输入耗时和帧间隔；不代表GPU呈现帧率，不进入录制 |
| `runtime.capture` | 返回当前画布 PNG data URL |
| `runtime.recording` | 返回 version=1 录制；可 JSON 序列化 |
| `runtime.replay` | `{recording,targetFrame?}`；重建并重放，默认录制结束帧 |
| `runtime.reloadReplay` | 从新源码重建并重放当前记录 |
| `runtime.reload` | `{seed?,aspect?}`；重新开始，清空当前录制 |
| `runtime.saveRecording/replayFile` | `{path?}`，默认 `replays/last.replay.json`；文件位于项目副本 |
| `runtime.invoke` | `{path,method,args?}`；调试调用，会被录制；不能用它代替实际玩法验收 |

## 验证边界

- 通用回归检查输入、暂停、录制、重放和源码变更后的重载。落盘回放需使用项目副本。
- 实际耗时取决于历史长度和控件数量。视觉、声音、动效和服务端行为的限制见[兼容表](compatibility.md)。
