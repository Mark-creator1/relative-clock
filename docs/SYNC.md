# 原 GitHub 同步方式（V2.3 可选）

## 选择与费用

使用现有 Mark-creator1 账号的独立私有仓库 `relative-clock-data`，由每台设备的 fine-grained PAT 通过 GitHub REST Contents API 读写 `relative-clock-sync.json`。GitHub Free 包含私有仓库；普通 API 请求受限流约束，不启用计费资源。数据仓库不用 Pages、Actions、Codespaces、Packages、LFS 或付费服务。公开应用仓库 `relative-clock` 继续用原来的 GitHub Pages。

默认推荐已部署的 Cloudflare 私密码同步，普通使用者无需按照本文配置 Token。原 GitHub 方式保留在“跨设备同步 → 其他连接方式 → GitHub 同步（原方式）”，适合自行管理私有仓库的维护者；两种方式在当前设备互斥。未选 secret gist：它是链接保密而非真正的私有仓库。

官方依据：[GitHub Free](https://docs.github.com/en/get-started/learning-about-github/githubs-plans)、[fine-grained PAT](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)、[Contents API 与 SHA 条件更新](https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28)、[浏览器 CORS 支持](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests)、[API 限流](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)。

## 一次设置

### GitHub 只做一次

1. 登录 Mark-creator1，打开 <https://github.com/new>。
2. 仓库名填 `relative-clock-data`，可见性选 **Private**，勾选 **Add a README file**，创建仓库。这样默认分支存在。不要改现有公开应用仓库的可见性。
3. 数据仓库不启用 GitHub Pages 或 Actions，不添加付费服务，不添加不可信协作者。不能使用 `relative-clock` 公开仓库来保存同步数据；应用会拒绝。

### Mac Token

1. 打开 <https://github.com/settings/personal-access-tokens/new>（Settings → Developer settings → Personal access tokens → Fine-grained tokens）。
2. Token name 填便于自己识别的名字，如 Relative Clock Mac；Resource owner 选择 **Mark-creator1**。
3. Expiration 选择自己方便续期的期限，例如 90 天。过期时本机操作不受影响，稍后替换 Token 即可。
4. Repository access 选 **Only select repositories**，只勾选 **relative-clock-data**。
5. Repository permissions 中把 **Contents** 设为 **Read and write**。Metadata 的 Read-only 为 GitHub 必需权限，无需增加其他权限。不要授权公开应用仓库、全部仓库、Actions 或管理权限。
6. Generate token。只在 Mac 已安装的相对时钟中粘贴；不要发到聊天、写进仓库、环境变量、命令行、截图或日志。若暂时保存，请使用自己可信的密码管理器。

### Mac 应用

1. 联网打开已安装的相对时钟。有“新版本已就绪”时先点“更新”，无需卸载或清空网站数据。
2. 打开“设置 → 跨设备同步”。这里可以直接看到状态和上次成功同步时间。
3. 用户名填 Mark-creator1，私有仓库名称填 relative-clock-data，Fine-grained PAT 粘贴 Mac Token。
4. 点“检查私有仓库”。确认空仓库后点“用本机数据开始同步”。等到“同步成功”。以后无需再输入 Token。
5. 如果数据较完整的是 iPhone，可以把 iPhone 作为第一台，过程相同。

### iPhone Token 与应用

1. 按同样权限再创建一个 **Relative Clock iPhone** Token。两个 Token 只允许同一数据仓库；分开创建便于单独撤销。使用同一 Token 也可工作，但丢失一台设备时不能独立撤销。
2. 在 **iPhone 已安装的 PWA 内**打开“设置 → 跨设备同步”，输入相同用户名、仓库名和 iPhone Token。Safari 标签页与主屏幕 PWA 可能不是同一存储，请在日常使用的应用内配置。
3. 点“检查私有仓库”，再点“保留本机快照并连接远端”。原有 iPhone 数据先保存为快照，随后使用已同步内容。
4. 如果 iPhone 上也有要保留的独立修改，选下面的“保留本机版本并连接”，双方版本会进入冲突处理，下载比较后选择。不会拼接两个不同个人日的勾选。
5. 等待同步成功，关闭同步窗口即可。不要重新安装应用。

## 验证

1. 两台设备联网并将应用留在前台，只在 Mac 勾选一项，约 30–60 秒内 iPhone 应更新。
2. 只在 iPhone 撤销同一项，Mac 应更新。外观、音效、触觉开关和下次起始时间也会同步。
3. 一台开始新一天，另一台应显示相同起床时间、个人日、空勾选和起床历史。远端更新不播放完成音效。
4. iPhone 断网后可继续勾选、补录起床和编辑，重新打开也保留数据。恢复联网并回到前台后检查状态；如果期间 Mac 也修改了，应用应提示冲突。
5. 在 GitHub 私有数据仓库能看到同步文件的更新历史。退出 GitHub 或用无痕窗口访问该仓库应不可读。不要把同步文件复制到公开仓库。

## 同步内容与本地优先

同步对象与 `exportData()` 的 `data` 完全一致：所有设置、当前时间表与休息、个人日 ID 与起床时间、勾选和庆祝标记、全部旧模板、最近 30 次起床历史。旧 V2 没有模板/历史字段时按空数组读取；存在升级前原文时，自动补回这两项，保留原文和覆盖前备份。新一天把上一日的起床记录加入历史并截为 30 条。不重新引入模板编辑或历史统计界面。

本机修改先由原 DataStore 持久化，网络请求不进入本机写入事务。同步队列另外保存；若队列因空间不足没有写成，下次检查通过主状态与最后观测快照的差异恢复。主状态无法持久化时不向远端发布内存数据，也不应用远端覆盖。

前台约 30 秒轮询；修改约 2 秒后尝试同步，同设备写入至少间隔 30 秒，避免持续提交。打开、focus、pageshow、visibilitychange 和 online 会触发检查。后台暂停主动轮询，不承诺 iOS 关闭/锁屏期间执行。普通网络错误从 30 秒退避到最多 5 分钟；联网/前台事件可触发提前重试，但不绕过 GitHub 指定的限流期限。请求 15 秒超时，包含响应体下载；失败不清理数据或卡住本机操作。

## 并发、冲突与恢复

每个版本携带随机版本 ID、固定本设备 ID、修改时间戳、最多 128 个祖先版本 ID 和完整备份状态。时间戳加设备 ID 决定稳定的显示顺序；本机时钟偏差不能成为自动覆盖另一支的理由。

- 只有一条因果后继链时自动传递最新版；重复接收和空轮询不增加本机 revision 或远端提交。
- 两端基于旧版本分别修改时，两份完整状态成为多个 `heads`，先保存本机快照，再用文件 SHA 做条件更新，保留双方到私有仓库。CAS 失败重新读取，最多连续尝试三次，再保留队列退避。
- 冲突期间本机内容保持原样。任何设置或勾选的并发修改都采用完整版本保留，宁可多提示冲突。不会自动取时间较新版本，也不会把不同日或不同计划拼成一份。
- 在“设置 → 跨设备同步”下载各冲突版本比较，选择“使用版本 N → 确认使用所选版本”。再次归档所有候选和当前状态，并创建以所有候选为祖先的新版本。处理中途出现未知的新修改会再次提示冲突。
- “恢复快照”提供最近 30 份去重的完整状态，可下载 JSON 或确认恢复。已有相同快照再次用于保护覆盖或冲突时，会移到最近位置，避免被更旧的快照挤出。恢复前再次备份当前状态；已连接时恢复动作会作为新修改同步。更老状态可以从私有仓库文件 History 查找；Git 的旧提交也会保留包含双方内容的冲突文件。
- 接收覆盖还沿用原“高级选项 → 恢复上次覆盖前的数据”。覆盖前主备份或快照写入失败，立即停止覆盖。
- 祖先追踪超过 128 代后无法证明先后关系时，保守提示冲突。最多同时 8 个候选，完整文件上限 900KB（低于 GitHub inline 内容限制）；超限保留原数据并停止上传，不裁掉模板、任务或冲突版本。先下载候选再逐步解决；仍超限可用本机备份恢复，并改连新的私有仓库，旧仓库继续保留历史。

## 隐私与 Token 生命周期

只访问固定 `https://api.github.com/repos/...`。每次读取前及每次上传前重新检查 `private=true`、`visibility=private`。拒绝公开、不可用或无法确认隐私的仓库。只用默认分支及固定文件名，不接受自定义 API 地址。HTTP 重定向被拒绝，凭据不会跟随跳转。

Token 单独保存在本设备 LocalStorage，仅以 Authorization header 发给 GitHub。它不进入 AppData、JSON 导出、恢复快照、远端文件、构建配置、Service Worker 缓存或日志。响应体和原始网络异常不会作为错误原样显示，避免反射凭据。Service Worker 只缓存同源静态资源，不拦截 GitHub API。没有添加统计 SDK 或内容日志。

本方案是 HTTPS 传输 + GitHub 私有访问控制，**不是端到端加密**。GitHub、账号本身和有私有仓库访问权限的人能读同步 JSON。仓库改为公开后应用会停止同步，但已经公开的 Git 历史不能靠应用撤回。请一直保持 Private。本地 Token 与本地数据一样受浏览器及同源脚本保护；该 Pages 域名的其他项目也可能同源，只部署可信代码。

“断开并清除 Token”只清本设备的凭据和同步队列，终止正在进行的同步，保留主状态、原升级备份和恢复快照。其他设备继续工作。要彻底使 Token 无效，到 GitHub Fine-grained tokens 中删除对应 Token。浏览器不具备可靠的物理安全擦除能力。

Token 到期、撤销或疑似泄露时：先断开本设备，到 GitHub 删除旧 Token，创建相同最小权限的新 Token，再连接同一私有仓库。重新连接选远端或保留本机候选，均先存快照。不要把 Token 配到 GitHub Actions Secrets、VITE_*、.env 或命令行；这项功能完全不需要构建期密钥。

## 故障处理

| 现象 | 处理 |
| --- | --- |
| 离线、网络失败、超时 | 本机继续使用；联网并回到前台，查看状态和上次成功时间。GitHub API 暂不可达时稍后重试。 |
| Token 无效/过期（401） | 断开清除旧 Token，GitHub 创建新 Token 后连接同仓库。不要清空网站数据。 |
| 拒绝访问（403） | 检查 Only select repositories 和 Contents Read and write；也可能是二级限流，等待后再试。 |
| 仓库不存在/不可访问（404） | 检查 owner/repo 拼写及 Token 是否选中该仓库；私有仓库未授权时 GitHub 也返回 404。 |
| 只允许私有仓库 | 停止上传；新建独立 Private 数据仓库，确认无个人记录已误公开后重连。公开应用仓库保持原用途。 |
| 频率限制（429/限流 403） | 按 Retry-After 或 reset 时间等待，应用自动延后；多次点立即同步不能绕过限流，不产生付费。 |
| 发现同时修改 | 下载候选，确认要继续用的版本。其他候选保留快照和 Git 历史。 |
| 本地快照/备份写入失败 | 不覆盖；先导出当前备份到应用外，检查存储空间和浏览器权限，再重试。 |
| 文件被删除、损坏、不支持版本 | 不重新初始化或覆盖已有状态；到私有仓库 History 恢复有效文件，或导出本机后断开再连新私有仓库。 |
| 超过 900KB 或 8 个候选 | 不删数据；先导出并解决冲突。大模板库可本地使用和 JSON 备份；同步上限不会绕过以免截断数据。 |
| 刷新后没有连接 | 确认在已配置的同一个 PWA/浏览器中打开；清空网站数据后需重新输入 Token。 |
| 另一台一直不变 | 两台都打开前台，检查都连同一 owner/repo、没有冲突，等待 30–60 秒；点立即同步并看错误原因。 |
| 看不到新同步入口 | 原 PWA 联网后等待更新提示并点更新；无需卸载、清空存储或重新导入。 |

## 发布与验证范围

公开应用的 main push 继续触发现有 Pages 工作流：npm ci → npm test → 带 `/relative-clock/` 的 build → 浏览器回归 → 上传 dist → Pages 部署。无需配置任何同步 Secret 或服务地址。

自动测试全部使用合成状态、模拟 GitHub API 和隔离浏览器存储，不访问或修改用户的日常数据，不创建真实 PAT 或同步仓库。真实 iPhone/Mac 的首次 Token 配置由本人完成，具体设备存储和锁屏行为需真机确认。测试结果见 [TESTING.md](TESTING.md)。
