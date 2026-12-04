# 私密同步服务（V2.3）

GitHub Pages 继续提供原网页；本目录的 Cloudflare Worker 只提供 `/sync`。每个部署只有一个共享空间。只有持有私密码派生认证令牌的客户端可读写，服务端无法从该令牌推导加密密钥。

正式接口：`https://relative-clock-sync.mark-relative-clock-40d11.workers.dev/sync`。该地址公开，所有读写仍须私密码派生的认证令牌。邀请文件与实际部署配置不进入公开仓库。

## 首次部署

保持 Cloudflare Workers Free 计划。使用官方 Wrangler，OAuth 仅申请 `account:read user:read workers_scripts:write d1:write`（工具另需 `offline_access` 续期），不申请计费写入。也可由维护者自行创建受限 API Token；不要把令牌写入公开文件。

1. 在仓库之外的私密目录生成同步码：`node scripts/create-sync-code.mjs /absolute/private/path/invitation.json`。命令只输出公开配置需要的认证哈希，私密码写入权限为 0600 的指定文件。
2. 复制 `wrangler.example.jsonc` 为忽略的 `wrangler.jsonc`，填入账户 ID 和生成的 `AUTH_HASH`。
3. `wrangler d1 create relative-clock-sync`，将数据库 ID 填入配置。
4. `wrangler d1 migrations apply relative-clock-sync --remote`，只运行建表迁移，不在请求路径运行 DDL。
5. `wrangler deploy`，将实际 HTTPS `/sync` 地址填入 `src/sync/config.ts`（公开地址）或构建环境 `VITE_SYNC_URL`。
6. 构建并部署 GitHub Pages，使用三份隔离浏览器存储验证连接、离线补传、并发勾选、开始新一天与重开应用。

生产 `ALLOWED_ORIGINS` 仅保留网页真实来源。开发时可添加本机预览来源，测试结束后移除。不要允许任意来源，也不要发布邀请文件、同步码、OAuth 凭据或个人备份。Worker 关闭可观测内容日志，数据库每行只存修订号、密文及更新时间。

## 冲突与离线

客户端将逻辑计数器和随机设备 ID 组成的版本附在共享日、整份时间表、下次起始时间和逐项勾选上。读取云端、合并、应用到本机，再带期望修订号提交。D1 使用条件更新，冲突返回 409；客户端重新读取后重试。与网络请求同时发生的本机操作不会被标记成已发送。

任务编辑和远端应用共用本机 Web Lock。空轮询不会改变应用修订号，避免让正在编辑的时间表无故过期。跨设备改动实际影响数据时，旧编辑器必须重新打开。旧个人日的勾选不进入新个人日。时间表作为整体合并，确保本机验证过的时段合法；采用远端时间表之前先写本机冲突备份。

LocalStorage 队列包含最后应用的本机快照，若应用数据写入成功但队列写入中断，下次同步从差异补回。接收同步时本机持久化失败会停止覆盖。普通导出不包含连接凭据，连接本身需单独保管同步码。

## 码丢失或泄露

如果所有设备和私密备份都丢失同步码，服务器无法解密已有数据。先从仍可访问的设备导出普通数据备份，再生成新码并部署新认证哈希；为新码使用新的空 D1 数据库，然后在主设备导入备份并初始化，其余设备输入新码重新连接。更换认证哈希会立即阻止旧认证令牌访问当前服务；旧共享密文应按所有者意愿另行保留或删除。

不要在未备份的情况下直接用新码覆盖唯一的旧数据库。日常断开设备只移除该设备连接，不能撤销已分享给别人的码。

## 免费额度

费用和额度以 [Workers 官方说明](https://developers.cloudflare.com/workers/platform/pricing/) 与 [D1 官方说明](https://developers.cloudflare.com/d1/platform/pricing/) 为准。默认前台 5 秒轮询，隐藏后停止；闲置不写数据库，失败最多延长到 60 秒重试。免费额度用尽时会暂时不能同步，本机任务仍可使用。此项目不自动升级付费计划。
