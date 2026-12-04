# V2.3 维护约定

## 范围与结构

前端运行时只有 React，沿用 TypeScript、Vite、原生 CSS、LocalStorage 和静态 PWA。V2.3 默认提供 Cloudflare 私密码加密同步，并保留可选 GitHub 私有仓库同步，没有动画库、应用账号或第三方统计。首页视觉由提示词规定的暖白、鼠尾草绿、轻字体和列表组成；同步入口及状态直接显示在设置页，不引入模板、统计、倒计时或底部导航。

| 文件 | 责任 |
| --- | --- |
| `core/time.ts` | 24 小时个人钟面、跨午夜区间、冲突、排序及日期输入 |
| `core/model.ts` | schema 3、完成状态、一次性庆祝、已知 V1 迁移、严格导入 |
| `core/storage.ts` | 迁移前备份、跨页协调、保护性覆盖和内存降级 |
| `core/feedback.ts` | 单一惰性 AudioContext、短和声、真实振动能力检测 |
| `components/Home.tsx` | 双时钟、当前计划与 memo 化的任务列表 |
| `components/Completion.tsx` | SVG 对勾、短粒子与非遮挡庆祝 |
| `components/ScheduleEditor.tsx` | 唯一时间表的编辑，稳定 ID 保留 |
| `hooks.ts` | 后台停止显示刷新、恢复校准、主题外的 PWA 生命周期 |
| `sync/github-protocol.ts` | 完整备份快照、时间/设备标识、祖先关系、多版本保留 |
| `sync/github.ts` | 固定 GitHub API、私有性验证、Contents SHA 条件更新、安全错误 |
| `sync/github-engine.ts` | 本地队列、覆盖快照、冲突选择、前台生命周期与退避 |
| `components/SyncPanel.tsx` | 默认私密码连接、邀请预览、状态及断开；原 GitHub 入口 |
| `components/GitHubSyncPanel.tsx` | 原 GitHub Token 配置、冲突选择及恢复 |
| `sync/{protocol,crypto,engine,config}.ts`、`sync-server/` | Cloudflare 端到端加密、逐项完成合并、离线队列和 D1 原子更新 |

## 数据和迁移

应用 V2.3.0，应用结构版本仍为 3，向后兼容增加 templates / wakeHistory（缺省为空）；GitHub 与 Cloudflare 同步协议各为 1。这些版本不是同一个概念。

| key | 内容 |
| --- | --- |
| `relative-clock.state.v2` | 当前 V2 状态：全部设置、时间表、休息、本次个人日、全部旧模板和最近 30 次起床记录 |
| `relative-clock.previous.v2` | 最近一次覆盖前快照，恢复时与当前互换 |
| `relative-clock.before-v2` | 第一次升级前的完整原文 |
| `relative-clock.state` | V1 原入口，只读取迁移，不删除、不写回 |
| `relative-clock.last-seen` | 设备调时检查点，无任务统计 |
| `relative-clock.sync.v1` | 私密码、共享逻辑文档与最后应用快照；不进入普通导出 |
| `relative-clock.sync-backup.v1` | 采用远端时间表前保留的本机备份 |
| `relative-clock.github.credentials.v1` | owner/repo/Token，仅本设备，不进入备份、日志或构建 |
| `relative-clock.github.state.v1` | 上次基线、待发版本、观测状态、冲突候选、上次成功时间 |
| `relative-clock.github.device.v1` | 固定本设备随机 ID，不含密钥 |
| `relative-clock.github.snapshots.v1` | 最近 30 份去重的完整恢复快照，不含 Token |

本次个人日保存 `id / wakeAt / startMinutes / completedTaskIds / celebrated`。完成状态依赖日 ID 和任务 ID，永远不依赖下标或时间段是否已经过去。新一天创建新 ID 并清空状态，钟面回绕不创建新 ID。起始时间设置只用于下一天。

只迁移已验证的 V1 durationMinutes 累计模型及 schema 1 的 independentTaskSnapshot。当前独立日的任务优先于默认模板。用 07:00 作为旧累计区间的参考点，不能对新格式绝对钟面值机械加七小时。V1 中不能容纳在一天内、与休息冲突或不明格式的数据，不猜测、不覆盖；提示保存原文后手动校正。全部原始模板与最近 30 次起床历史进入新状态、备份及同步，但不重新引入模板/统计界面。已迁移的 V2 若缺少字段，则从 untouched 的升级前原文中补回。

导入最大 8MB，任务最多 200 项。每项需要唯一 ID、1–80 字名称及 timed 标记；旧版缺省标记按 true 读取。timed=false 不参与时段判断或冲突，但仍参与完成进度。保留上次起止分钟以供再次启用，显示时完全隐藏。休息的 enabled=false 同样隐藏并退出冲突判断。已启用时间的任务起止不能相同。无时间任务按保存顺序排列，可与定时任务混合；半开区间允许端点相接，跨午夜区间分成两段检查，任务之间及与休息均不得重叠。未知 schema 停止导入。所有字段校验后投影已知属性，名称按 React 文本渲染。

## 完成反馈

用户动作内立即显示乐观勾选并创建/恢复音频，保持 Safari 用户手势许可。串行持久化按“设为完成/未完成”处理，不用异步读取后盲目 toggle；同任务连续操作用 token 管理，旧响应不能撤销新点击。

主按钮按下约 .95 缩放，松开到 1.045 后回正；对勾 235ms，圆环 580ms，普通粒子 590ms。仅完成时触发，撤销没有成功音效。合成普通和声约 260ms，结尾和声约 625ms；节点结束后断开，闲置暂停，同一 AudioContext 重用。页面隐藏暂停，恢复页面不自动播放。

最后一项完成的持久化事务同时写入 `celebrated=true`，再发本次用户动作的庆祝信号。不能通过监听“所有任务已完成”的被动 effect 播放，否则刷新会重复。完整庆祝约 1.65 秒，结束保留静态对勾与文案。撤销再完成只有普通任务反馈，不重复完整庆祝。

`prefers-reduced-motion` 时不渲染粒子并关闭回弹。音效与触觉有独立设置；振动仅在 API 存在时调用，不承诺 iOS 原生触觉。自动化验证调用与状态，不能替代真实设备手感或听感验收。

## 保存、并发与异常

所有普通编辑读最新状态，支持 Web Locks 时互斥写入；旧编辑器通过 revision 阻止覆盖其他页面更改。当前任务的时间判断与完成集合独立。列表经过 memo 化，时钟每秒刷新不会让整个列表反复重绘；后台停止刷新，恢复直接从 Unix 时间戳计算。

本机修改先持久化，再通过提交事件进入同步队列，远端应用使用 `origin:sync`，避免同步回声。队列保存失败可从主状态与 observed 的差异恢复。空轮询不增加 revision。同步网络使用独立 Web Lock，与本地编辑锁分离，超时或离线不占用本地编辑事务；原生 fetch 保持 globalThis 绑定。

每个完整快照含版本 ID、设备 ID、时间和最多 128 个祖先。仅有因果后继时自动采用新版；并发或无法证明因果时保留多头并暂停覆盖，时间及设备只用于稳定排序。读前和每次写前检查仓库 private/visibility；以 Contents SHA 更新，冲突最多三次重新读取。覆盖前本地快照和原 BACKUP_KEY 均须写入成功；Git 历史保留远端覆盖前内容。断开清除 Token 和队列，正在飞行的旧请求不能重新应用数据或重建连接。

前台 30 秒轮询、本机修改 2 秒触发、同设备至少 30 秒写间隔；后台停止主动轮询。请求体及响应体均受 15 秒 deadline 保护；普通错误退避 30 秒到 5 分钟，服务器 Retry-After/reset 不可通过手动重试绕过。文件最多 900KB、并发候选最多 8 个，超限不截断数据。新配置只存在本地，不使用 VITE_* 或 Actions secrets。完整设置、隐私、故障处理见 [SYNC.md](SYNC.md)。

普通保存失败保留当前内存并提示外部备份；开始新一天、覆盖导入和编辑保存等保护性操作必须先成功备份。无法识别的旧数据仍保留原入口，进入恢复模式，只有显式导入或手动校正才能替换。

没有 Web Locks 的旧浏览器仅提供页面内写入队列及 revision 检查，极端同时跨页修改不保证互斥。V1 与 V2 存储入口分离，旧版标签页无法写坏 V2；旧页面在迁移之后的新操作不会自动合并进新版，建议更新并关闭旧页面。

## 缓存与发布

构建后按所有实际静态文件计算内容版本，全量预缓存成功才安装新 Worker。新版本等待，页面显示简洁更新入口；编辑或确认框打开时不能更新，避免丢失草稿。只清理同作用域旧静态缓存，绝不清除 LocalStorage。字体、图标、声音无需外网 API。

GitHub 工作流设置 BASE_PATH 后同时传给构建与端到端测试，防止 Pages 子路径本地成功而部署 404。发布完整 dist，不只覆盖 index.html。SW 稳定路径为当前 base 下的 sw.js，注册使用 updateViaCache:none。

更新图标：`python3 scripts/generate-icons.py`。重建截图：预览服务启动后 `PREVIEW_URL=http://127.0.0.1:4173/ node scripts/capture-preview.mjs`。脚本只使用隔离浏览器内的合成样本，不接触真实用户存储。
