# 客户端兼容范围

状态针对本模拟器的通用回归范围，不表示原神引擎或全部客户端 API 已复刻。核对依据是[官方客户端 API](https://act.mihoyo.com/ys/ugc/tutorial/detail/mhtakr07vej4)、[图片控件教程](https://act.mihoyo.com/ys/ugc/tutorial/detail/mh2oih9jou22)，以及仓库内的可复现测试。

| 状态 | 能力 | 范围与差异 |
|---|---|---|
| implemented | Lua 5.3.6 | 真正 PUC Lua WASM，64位整数；各脚本独立环境；不是将玩法翻译成 JS。Node.js 不向游戏脚本开放。 |
| implemented | 生命周期与句柄 | OnInit → OnStart → OnEnable；再激活不重跑 OnStart；EnableUpdate 默认关闭；OnInit 查不到脚本句柄；Invoke 不返回被调用函数的值。 |
| implemented | 控件创建/池化/销毁 | 按清单复制模板子树，模板根默认未激活；SetActive 保留脚本状态；销毁停止后续更新；创建/销毁阶段拒绝递归 Destroy，生命周期内排序返回 false 和告警。 |
| implemented | 控件类型 | container/image/text/cursor/button/effect/reference；专用字段与监听器区分类型；只读字段拒写；reference 通过显式 children 解包。 |
| implemented | 布局 | 父子锚点、轴心、尺寸、位移、缩放、Z旋转、兄弟排序、重挂、可见性；命中使用相同变换。根局部位置采用0原点，画布锚点偏移由渲染器处理。 |
| implemented | 图形与遮罩 | 六图元，变色/透明度、父级 alpha、父图形裁剪、反向遮罩、横/纵进度填充；遮罩外不命中；有真实像素断言。 |
| approximate | 字体与纹理 | 使用本机 Microsoft YaHei/sans-serif，支持字号、对齐、换行、背景、固定2px描边及自动缩小；字体度量、抗锯齿与描边宽度不保证等同原神。六图元为透明SVG轮廓重建；另有114张截图提取的单色功能图片100101–100214，分组默认21.33×21.33、32×32和42.67×42.67。PNG透明度近似还原，作为遮罩时仍按矩形近似，见[素材库说明](assets.md)。 |
| approximate | ImageType.Stretch | 没有源贴图九宫格边距，按 Basic 拉伸，并记 approximate 日志。 |
| implemented | 光标/键盘/触控 | Down/Up/Click/Drag/EndDrag/Enter/Exit、触控 touchId；43个官方 craft 物理键及角色键；容器 showCursor、键盘和光标穿透阻挡。根宿主在模拟项目中默认 showCursor=true，可用 properties 覆盖。 |
| implemented / 外部未验证 | 标准手柄按键 | 使用浏览器 standard Gamepad 映射和 LB 组合，平衡 Down/Up；注入标准设备状态的浏览器测试通过。未使用实体手柄验证；摇杆自动导航与导航 API 尚未实现。 |
| implemented | 补间子集 | Tween、Play、SetOnComplete、Kill(false/true)，Linear/InQuad/OutQuad/OutBack；使用模拟时钟，销毁目标不调用完成回调。 |
| mock | 音频 | PlayAudio2D/StopAudio/IsAudioAlive，无实际声音。默认一次1秒；mocks 中 audio.duration.ID 设置秒数，audio.loop.ID=true 设置循环。 |
| mock | 动效 | PlayAnimation/StopAnimation 显示紫色线框占位并记日志，默认1秒；animation.duration.模拟模板句柄 可覆盖持续时间。没有源动效的运动曲线或粒子。 |
| mock | 服务器 | ServerSignal 的 Int/Float/Bool/String 参数及发送帧可查询；GetGlobalCustomVariableValue 从 project.json 的 mocks 读值。没有执行服务端节点图或联网权威逻辑。 |
| implemented | 调试与保护 | 原脚本文件/行号、unknown API/模板/资源诊断、pcall 内失败仍记录；每次命令指令预算；8秒 Worker 超时；换项目/重新加载可终止失控 Worker。 |
| unsupported | 其它引擎 API | 径向填充、边缘羽化、TweenSequence、复杂滚动/列表/富文本/导航、未声明 Enum 或游戏接口等明确诊断，不静默模拟成功。 |

## 预制体边界

- `.prefab.lua` 的 `local Prefab` 是美术数据权威源，使用稳定节点 ID；编辑器仅局部替换该表，保留表外代码与备注。
- 支持 image/text/container、层级、变换、颜色、文字、可见性和参数。导出构建器按兄弟顺序创建，不在 OnStart 内调整层级。
- 原脚本可运行，但任意循环/公式没有唯一的可逆编辑结果。提取会标记当前帧的烘焙快照；事件、玩法逻辑不进入资产。
- 当前规范美术描述不含遮罩/填充/描边/文字背景。提取含这些效果的子树会明确拒绝，避免悄悄丢失视觉属性；原脚本运行预览仍支持上述已实现效果。
- 实例覆盖只保存差异；“应用覆盖”修改共享美术 Lua，“还原覆盖”返回当前共享值。共享 Lua 与实例 JSON 分别作版本冲突检查，两个文件不是事务。
- 真机 Lua 导出要求对应项目已填写真实模板 ID；缺少绑定直接拒绝。长地图内存预览的 910001–910004 是本地占位，不能当作用户项目的真实 ID。

## 模板名字与项目配置

- 标准名：Prefab_Image、Prefab_TextField、Prefab_Container、Prefab_CursorArea、Prefab_Button。
- 清单的 aliases 支持旧 PREFAB_* 及 UI_IDS.rect 等表字段。只在内存中将首个顶层数字配置声明转换为模拟句柄，原数字源码保持不变。
- 内层局部变量/函数参数遮蔽不改；后续顶层重声明/赋值不改并诊断；复杂表达式保留并诊断。项目清单拒绝重复模板名、别名、真实 ID 以及标准名类型错配。
- 需要复合模板时填写 children 和 properties；只有一个模板数字无法反推出真机内部树。
- hosts 可配置 kind、properties、children、script、active；properties 仅允许 schema 中已支持的属性。多个同名脚本路径需由宿主查找，调试用 runtime.invoke 的 basename 入口不适合区分同名文件。

## 实测边界

两个游戏的客户端玩法、两模式/11玩法交互与132关规则分别有证据。它们不能证明所有第三方项目自动兼容，也不能证明原神逐像素显示、服务端响应、移动端性能或实体手柄行为。原神电脑操作和完整资源采集已按用户要求排除。
