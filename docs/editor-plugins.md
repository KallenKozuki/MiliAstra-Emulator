# Editor 扩展接口与长地图编辑

本地开发使用现有 Node 环境；不需要 Unity、原生编译器或额外游戏引擎。

## 注册自己的编辑器

1. 在 `src/editor/` 增加模型模块，实现 `EditorPlugin<T>`（定义在 `plugin.ts`）。提供 Zod schema、初始文档、资源依赖校验、序列化、反序列化、Lua 导出和工具菜单声明。
2. 调用 `editors.register(plugin)`。同名插件会报错；模型层可以独立在 Node 测试中运行。
3. 实现接收 `EditorViewProps` 的 React 编辑面板。通过 `api/readFile/writeFile` 访问工作区；通过 `DocumentHistory<T>` 维护撤销重做；通过 `registerCommand` 暴露和界面相同的操作。
4. 在 `src/editor/builtins.ts` 导入并调用 `registerEditorView(plugin.id, Component)`。导航自动读取注册项，不修改 Lua 兼容内核、项目运行器或 App 中的菜单清单。
5. 自定义工具、属性面板放在插件组件内部。资源接口是 `EditorResources.prefabs`（路径到规范美术描述）；不执行资源附带的任意 Lua 代码来读取属性。

这是编译时 TypeScript 插件接口。当前不支持从网页上传任意 JS 执行的动态插件。

## 长地图编辑与试玩

- 打开“长地图编辑”。没有文件时显示空白地图，可新建、另存或从列表打开已保存的地图。首次放置对象前先在预制体编辑器保存美术资源。
- 使用选择/拖动、平移、放置预制体、检查点工具。滚轮缩放；位置滑条浏览长地图；工具栏选择资源和对象用途。
- 对象可修改距离、轨道、比例和用途。用途包括装饰、收集物、障碍、检查点。
- 节奏片段支持速度/名称表单和拆分，显示距离与累计时间；高级 JSON 可配置片段边界。片段必须连续、无重叠且覆盖完整地图。
- 事件轨道支持消息、分数事件的增删和距离编辑；轨道可以增加及调整高度。
- 保存写入工作区 maps/ 下的 .level.json。导出 Lua 时，已导入的项目写到副本 export/，外部工程和未选择项目时通过浏览器下载。
- “运行导出 Lua”保存地图后在内存试玩，不创建项目或额外的 Lua 文件。可点击换轨、恢复检查点、重新开始。Lua 中处理收集、障碍、分段变速、消息/得分事件及终点。
- 检查点保存位置、轨道、分数、已收集对象和已触发事件。碰撞次数是跨恢复累计统计，不回滚。`MapSnapshot` 供结构化调试查询。
- 内存试玩和未选工程时的 910001–910004 是本地测试绑定，导入千星之前需要换成实际项目模板 ID。不能将本地通过等同于原神实测。

## 共享资源与实例

共享美术以 `.prefab.lua` 为权威。实例场景的 `.instances.json` 只存 `prefabPath`、实例位置、节点覆盖及暴露参数，不复制整份共享美术。

“应用覆盖到资源”修改内存中的共享美术并清空当前实例覆盖；保存后写回共享 Lua。其他实例自己的覆盖仍保留。“还原实例覆盖”只清空当前实例覆盖。“撤销实例操作”同时恢复共享美术和实例差异。

实例保存按顺序保存共享 Lua 和实例文件，每个文件均有版本冲突检查；这不是跨文件事务。如果第二步失败，状态会说明共享 Lua 已写入，实例仍显示未保存，需要解决冲突后重试。不要声称两文件原子保存。

## Agent 命令

入口是 `window.miliastra.command(name, args)`，返回 Promise。`window.miliastra.commands()` 可查询当前已挂载面板注册的命令。

| 模块 | 命令 |
|---|---|
| 插件 | `editor.plugins` |
| 实例 | `instances.document/open/save/update/parameter/apply/revert/undo/redo/export/capture` |
| 地图 | `map.document/new/open/save/update/replace/place/validate/export/play/undo/redo/capture` |

`map.new` 创建空文档，`map.open` 和 `map.save` 可传 `{path}` 指定 .level.json 文件。

`instances.update` 接收 `{id, ids, patch}`；`instances.parameter` 接收 `{id, name, value}`；`map.update` 接收 `{id, patch}`；`map.place` 接收 `{x, track, kind, prefab}`。

实例和地图面板需要先打开，命令才可用。切换面板会卸载该面板，切换前应保存。未保存离页会提示放弃或取消；Agent切换项目遇到未保存编辑会返回错误。明确调用面板重载命令可以放弃当前内存修改。

## 已有证据与边界

- `tests/instances.test.ts`：隔离覆盖、应用/还原、参数校验。
- `tests/longmap.test.ts`：独立插件注册、JSON 往返、节奏时间/非法数据、同一导出 Lua 的收集/障碍/检查点恢复/换轨/完成/重开。
- `tests/browser/instances.spec.ts`：真实界面编辑、撤销、保存重开、应用写回 Lua、导出。
- `tests/browser/longmap.spec.ts`：真实画布放置/平移/缩放、速度表单、保存重开、内存试玩并用鼠标换轨。

当前长地图模块用于验证编辑器与 Lua 数据通路；不包含完整角色物理、3D 场景、服务器逻辑或完整商业游戏。

## 可视化美术与导出

- 运行视图选择控件后“提取美术预制体”，保存的是当前帧的静态美术描述。控件事件和玩法逻辑被剥离，原公式不反推；来源标记 baked=true。
- 预制体层级支持增删、重排/重挂。Shift 多选并拖动；四角手柄缩放主选节点，圆形手柄旋转。Shift 锁等比或15°旋转。多选对齐按世界边界计算，转换回各节点父坐标。
- “暴露参数”可声明文字/字号/图片/颜色/可见性，按控件类型限制。实例面板使用这些声明编辑参数，参数名必须唯一。
- 读写文件期间锁定编辑，避免保存响应清掉后来修改。另存为实际创建新 Lua 文件，已存在文件不会被无条件覆盖。
- 新命令：`prefab.saveAs({path})`、`prefab.align({axis})`、`prefab.expose({name,node,property})`、`prefab.unexpose({name})`、`prefab.geometry({id})`。
- 导出到目标工程时，需在其清单中绑定所有使用的真实模板编号。缺少绑定会拒绝导出。预制体编辑和跨工程共享资源不依赖真实编号。
