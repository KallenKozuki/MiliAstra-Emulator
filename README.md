# 千星工坊 / Miliastra Emulator

本地网页＋Node服务，支持直接运行本地千星 Lua 工程，也可保留独立副本。工程结构见[项目记录](.planning/PROJECT.md)。

## 启动

- Windows 双击 `启动模拟器.cmd` 自动打开浏览器，默认端口 4310，被占用时自动改用空闲端口。
- 或在此目录运行 `npm run dev`。关闭终端或按 Ctrl+C 停止。
- 首次安装依赖：`npm install`。依赖安装完成后，日常运行无需公网。
- 生产构建：`npm run build`，再 `npm start`。

首次启动项目列表为空。用「打开本地工程」按路径运行，默认只读。只有「导入项目」会创建副本。用户数据保存在模拟器旁边的 `MiliAstra-Workspace`，可通过 `MILIASTRA_WORKSPACE` 指定其他独立目录。详见[本地工程与命令行](docs/projects.md#本地工程)。

## 当前可用

- 整项目或单Lua复制导入、宿主树、源码编辑、外部变化提示、保存冲突检测、带哈希清单的项目导出。
- 六基础SVG图元100001–100006，默认170×170；可按项目保存截图渐变校准。
- 「功能图片-单色」100101–100214共114张透明PNG，按批次保存21.33×21.33、32×32、42.67×42.67默认尺寸；支持分类、ID/名称搜索及原Lua引用，见[素材库说明](docs/assets.md)。
- Lua5.3.6 WASM Worker执行原脚本、Pixi画布、暂停/单帧/倍速/种子/画布比例、命中区和运行日志。
- 预制体层级、多选/拖动吸附/缩放旋转手柄、属性编辑、撤销重做、Lua保存/重开和真实模板ID导出。
- 实例场景支持独立覆盖/暴露参数、应用到共享Lua/还原、撤销重做、保存重开与组合导出。
- 长地图支持从空白地图开始，编辑轨道、事件、节奏和检查点。保存地图后可在内存试玩 Lua，无需建立项目副本。
- [运行预览、录制重放与Agent调试](docs/runtime-debugging.md)。
- [项目导入/导出与共享资产](docs/projects.md)。
- [Editor扩展与实例/地图使用说明](docs/editor-plugins.md)。
- [API兼容表与已知差异](docs/compatibility.md)。
- [通用验收方法](docs/acceptance.md)。
- [运行与点击性能优化记录](docs/performance.md)。

## 开发验证

- `npm test` 检查存储边界、Lua、模板转换、布局、回放和编辑器。
- `npm run build` 后执行 `npm run test:browser`。本机 Chrome 先验证空库，再用临时控件、预制体和地图验证交互。`npm run test:production` 为同一入口。
- `npm run test:performance` 只测量合成控件的初始化和步进快照。
- 浏览器回归在默认工作区的 cache 下创建独立测试目录，结束时自动清理。

## 模拟边界

- 未采集完整图片库，缺失图片显示紫色交叉占位并记录资源ID；音频/动效/服务端信号使用明确标记的模拟。
- 六图元是本地轮廓重建；默认纯白透明，可用项目校准滑杆模拟截图底部渐变。
- 父图形裁剪、反向遮罩、横纵填充已有测试；径向填充/羽化明确报未支持。字体与贴图边缘未做原神逐像素校准。
- 使用rainsi-lua的PUC Lua5.3.6预编译WASM，具有64位整数；支持较宽的位掩码。
- 本地测试不等于原神实机、服务器逻辑或性能验收。

## Agent入口

网页内 `window.miliastra.commands()` 列出当前可用命令；`window.miliastra.command(name,args)` 返回Promise。
已有项目、预制体、实例、地图与运行时命令。完整导入→输入→编辑→保存→重开→截图链路由浏览器回归覆盖。runtime.invoke是调试入口，玩法验收不能用它伪造成功状态。

项目清单版本为1；scripts由hosts的相对路径指定。规范模板名与realIds相互独立，运行时只替换内存副本的配置声明。

依赖版本固定在 package-lock.json；许可和声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。未提交、推送或发布。
