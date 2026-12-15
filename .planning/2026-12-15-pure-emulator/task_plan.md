# Task Plan: 通用模拟器纯净化

## Goal
仅改 D 盘模拟器与平级用户工作区，空库可用、示例不落盘、通用测试隔离。

## Next Step
本批完成，无待执行操作。

## Referenced Custom Skills


| Skill | SKILL.md source | Use in this task | Invocation source | Resume scope | Status |
|---|---|---|---|---|---|
| planning-with-files | ~/.codex/skills/planning-with-files/SKILL.md | 计划记录 | user | continuing | active |
| miliastra-emulator | ~/.codex/skills/miliastra-emulator/SKILL.md | 加载验证 | agent | continuing | active |

## Current Phase
Phase 5

## Phases

### Phase 1: Requirements & Discovery
- [x] Understand user intent
- [x] Identify constraints
- [x] Document in findings.md
- **Status:** complete

### Phase 2: Planning & Structure
- [x] Define approach
- [x] Create project structure
- **Status:** complete

### Phase 3: Implementation
- [x] Execute the plan
- [x] Write to files before executing
- **Status:** complete

### Phase 4: Testing & Verification
- [x] Verify requirements met
- [x] Document test results
- **Status:** complete

### Phase 5: Delivery
- [x] Review outputs
- [x] Deliver to user
- **Status:** complete

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| 工作区与程序分离 | 防止直接打开或测试在程序目录留下项目 |
| 合成控件与临时地图 | 可从空目录独立执行回归 |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| 类型检查定位到旧地图状态栏的两个变量 | 改为当前文件名 |
| 浏览器首次 21/24 | 地图工具就绪和校准保存到切换的时序问题，修正后复测 |
| 旧服务占用目录，组合重启指令被阻止 | 逐项回收并核实旧服务身份，使用 npm start 完成重启 |
