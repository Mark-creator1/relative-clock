# 相对时钟 · Relative Clock V2.2

从 07:00 开始，按自己的时间生活。

部署目标：[mark-creator1.github.io/relative-clock](https://mark-creator1.github.io/relative-clock/)。本次按 V2 提示词重建：首页、设置、时间表编辑，加一个新一天确认框。没有底部导航、模板编辑、倒计时、历史统计、评分或应用账号；旧模板与最近 30 次起床记录完整参与备份和同步。

![首页桌面布局，使用示例起床记录截图](docs/preview-desktop.png)

## 本地运行

使用 Node.js 24 LTS，或 Node 22.12+ 的 22 系列、Node 26+：

```bash
npm ci
npm run dev
```

打开终端输出的地址。此工作目录已安装依赖，可直接 `npm run dev`。首次运行没有开屏或引导遮罩：创建一个 07:00 起始的个人日并立即保存；如果已经醒来一段时间，可从高级选项补录实际起床时间。

```bash
npm run build
npm run preview
```

生产文件在 `dist/`。开发模式不注册 Service Worker，离线验收使用生产预览。不要双击 HTML 文件打开应用。

## 日常使用

- 开始新的一天：点首页底部按钮，再点“开始”。个人时间重置为设置中的起始时刻，任务勾选与当天庆祝状态清空，自定义安排不变。
- 当前计划由个人时钟决定。勾选不会加速时钟，也不会跳到下一项；过去或未来的任务都可单独勾选，再点可撤销。
- 每项完成会即时更新数量和分段进度，伴随轻按回弹、对勾绘制、少量粒子及短和声音效。撤销不播放成功音效。
- 全部任务完成后显示“今日圆满收工！”。完整庆祝在同一个个人日内只触发一次；刷新和撤销后重勾不会重复播放完整庆祝。
- 设置中的个人起始时间只影响下一次新一天，任务的钟面时间独立保留。
- “设置 → 编辑时间表”可修改名称、开始/结束、排序和休息时段。结束早于开始表示跨午夜；不允许零时长、相互重叠或与计划休息重叠。
- 调整相邻任务顺序会保留各自时长及中间空隙，重新安排两项的起止时间。修改名称、时间或位置不会丢失稳定任务 ID 对应的勾选；新增未完成，删除会清理对应状态。
- 每项任务可以选择“不设时间”，首页只保留名称与勾选，仍计入完成进度；它不参与当前计划定位。编辑页可点“全部不设时间”，变成纯任务清单，休息时段也会隐藏。重新开启时间会带回上次时段。
- 无安排时显示自由时间或计划休息，不显示无意义的完成按钮。休息不参与完成数量。

默认八项任务为：07–08 早餐，08–11 粤语，11–13 健身午餐，13–14 阅读休息，14–17 粤语，17–19 晚餐休息，19–20 粤语打字听力，20–23 自由娱乐；23–次日07 计划休息。

## 时钟与保存

计算公式：`个人分钟 = (本次起始分钟 + floor(max(0, 当前Unix毫秒 - 起床Unix毫秒) / 60000)) mod 1440`。

定时器只刷新显示，回到前台立即校准。经过 24 小时后钟面自然回绕，个人日 ID 和完成状态不变。改变时区或遇到夏令时不改变 Unix 经过时长；手动改系统时钟仍可能影响结果，应用不会偷偷重置起床记录，也不承诺识别关闭期间所有调时。

数据先写入本机 LocalStorage；连接同步后，JSON 备份中的全部内容（含外观、音效与触觉设置、全部旧模板和最近 30 次起床记录）通过 HTTPS 同步到私有 GitHub 仓库。多个同源标签页通过 storage 事件刷新，支持 Web Locks 的浏览器串行写入。完成反馈先即时显示，持久化异常会明确提示导出。极旧浏览器没有 Web Locks 时，建议只使用一个编辑窗口。

## iPhone 与 Mac 自动同步（免费）

采用 **GitHub 私有仓库 + fine-grained PAT**，复用 Mark-creator1 的 GitHub 账号。无需 Cloudflare、服务器、付费账号、信用卡或构建密钥；[GitHub Free 支持私有仓库](https://docs.github.com/en/get-started/learning-about-github/githubs-plans)。未选择 secret gist，因为持有链接者仍能访问，不符合非公开存储要求。

1. 用 Mark-creator1 在 GitHub 创建 **Private** 仓库 `relative-clock-data`，勾选添加 README。保持私有，不启用 Pages 或 Actions，不选付费服务。
2. 到 GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens，为 Mac 和 iPhone 各创建一个 Token：Resource owner = Mark-creator1，Only select repositories = relative-clock-data，Repository permissions → Contents = Read and write。其余不授权；Metadata 的只读权限由 GitHub 自动提供。选择到期日，到期后需要换新 Token。
3. **Mac 已安装的相对时钟内**打开“设置 → 跨设备同步”，填写用户名、私有仓库名和 Mac Token。点“检查私有仓库”，再点“用本机数据开始同步”。等到“同步成功”。选择数据较完整的一台作为第一台即可。
4. **iPhone 已安装的相对时钟内**填写相同仓库及 iPhone Token，点“检查私有仓库 → 保留本机快照并连接远端”。原 iPhone 内容先保存在可恢复快照中。若要同时保留本机作为候选，可选“保留本机版本并连接”，通过冲突界面决定继续使用哪份。
5. 两台都保持应用在前台，Mac 勾选一项，等约 30–60 秒，确认 iPhone 更新；再单独在 iPhone 撤销，确认 Mac 更新。关闭 iPhone 网络后修改，重新联网并回到应用，确认补同步。日常不再需要传 JSON。

前台约每 30 秒检查，修改后约 2 秒尝试上传，同一设备的上传至少间隔 30 秒。打开、联网及回到前台都会触发检查。失败不阻塞本机使用，按错误类型退避重试。应用被关闭、锁屏或退到后台时不保证执行，下次打开自动补同步。远端修改不会播放完成音效或庆祝。

同时修改会保留带时间戳和设备标识的多个完整版本，**暂停自动覆盖**并提示选择。选定前可下载比较，选择时再次备份，其余版本可从“恢复快照”或私有仓库文件 History 找回。快照保留最近 30 份；快照写入失败时禁止覆盖。不会用“时间较新”作为悄悄删除另一份的依据。

设置中显示状态、上次成功时间和错误原因，可“断开并清除 Token”。Token 只存各设备 LocalStorage，不进入 JSON 备份、公开源码、构建产物或日志；仅通过 HTTPS Authorization 发给 api.github.com。同步 JSON 在私有仓库中不是端到端加密，GitHub 与获授权的仓库成员可以读取。不要公开仓库、添加不可信协作者或提交个人备份到公开源码仓库。

完整的权限截图文字指引、恢复方法、同步原理、限制与故障处理见 [docs/SYNC.md](docs/SYNC.md)。工作区原有 Cloudflare 草稿保留供维护参考；正式应用不使用它，也不需要部署它。

## 音效、触觉与减少动态效果

音效由本地 Web Audio API 合成，不下载网络音频。AudioContext 只在用户完成动作时创建或恢复，不在打开、刷新或后台恢复时自动播放；播放被浏览器拒绝不会阻断任务完成。设置可以关闭声音。

触觉只调用真实可用的 Vibration API。iPhone Safari / PWA 通常不能提供此网页能力；接口不存在时开关禁用并说明。即使接口存在，设备硬件仍可能不产生实际振动，不能等同原生 Taptic Engine。[Web Audio 用户手势要求](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices)

系统开启“减少动态效果”时，对勾与状态仍立即更新，粒子、光环及回弹关闭。

## 备份和旧版迁移

“设置 → 高级选项”包含实际起床时间补录、导出/导入、覆盖前备份恢复及版本信息。补录不会清空勾选。

导入先检查 JSON、版本、合法时间、冲突、稳定 ID 和完成引用，再要求确认。覆盖前自动备份；写备份失败时停止覆盖。已连接同步时，导入或恢复备份也会更新共享空间。导出文件不包含 Token 或同步连接信息。

V1 的累计时长数据会按其语义转换，例如相对 01:00–04:00 变成 08:00–11:00。保留当前独立安排优先于旧模板，保留任务 ID、名称、起床时间和外观。迁移前保留完整原文，全部旧模板和最近 30 次起床记录同时进入新备份与同步；升级前原文仍可从“下载升级前的原始数据”取回。

V2 使用独立存储入口，防止仍开着的 V1 标签页覆盖新版数据。迁移重复执行不会重复偏移；不会对新格式的明确自定义钟面时间机械加七小时。无法可靠识别的格式或超出一天的旧安排停止迁移，保留原记录，提供下载与手动校正。

本仓库实际 V1 没有 07:09 默认起点，V2 默认明确为 07:00。已明确保存为自定义的时间不会被当作默认错误强行改动。

浏览器清除网站数据、自动回收存储或卸载应用可能丢记录，请将备份保存到应用外部。个人 JSON 不应加入公开源码仓库。

## PWA 安装与免费部署

iPhone：Safari 打开正式 HTTPS 网页，选择“分享 → 添加到主屏幕”，如有“作为网页 App 打开”保持开启。Mac：兼容版本 Safari 选择“文件 → 添加到程序坞”。首次联网打开后，在高级选项确认“离线缓存已就绪”，再尝试断网重开。Safari、安装应用、其他浏览器可能使用独立存储，需要在各自存储中输入一次 Token，请在已安装的应用内完成连接。[Apple iPhone 安装说明](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/ios)、[Mac 网页 App 说明](https://support.apple.com/zh-cn/104996)

现有 GitHub Actions 配置会测试、构建、执行 Chromium 验收后发布。仓库 `relative-clock` 自动使用 `/relative-clock/`，不需长期运行 Mac 或自建服务器。使用自定义根域名时将仓库变量 `BASE_PATH` 设为 `/`。

```bash
BASE_PATH=/relative-clock/ npm run build
BASE_PATH=/relative-clock/ npm run preview -- --base /relative-clock/
```

GitHub Pages 仓库设置中 Source 选择 GitHub Actions；不要把下载的个人备份推送到仓库。构建产物不含用户记录，字体、图标及静态资源均在本地包中。发布配置保留原网址。[Vite 子路径部署](https://vite.dev/guide/static-deploy)

## 测试与维护

```bash
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
# 一次执行以上检查与构建
npm run check
```

测试结果及未验证真机项目见 [测试清单](docs/TESTING.md)，存储、迁移和动画维护约定见 [维护说明](docs/MAINTENANCE.md)。截图使用合成的 21:00 起床记录，实际应用显示设备真实计算结果。没有提供原型图片，视觉按此次文本规范执行，未宣称与未提供图片逐像素比对。
