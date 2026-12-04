# 相对时钟原生小组件

适用于 iOS 18+、macOS 15+，包含 iPhone 主屏幕和 Mac 桌面两套 WidgetKit 扩展，以及一个很小的连接程序。iOS 26.2 可以使用。原网站的布局、操作、任务和同步服务均未改动。

小组件只显示 `HH:mm`，使用系统字体、轻字重、等宽数字，居中排版，自动跟随系统深浅色。仅提供小尺寸正方形；不显示标题、日期、秒数、任务、按钮或图标。组件列表中的名称是系统选择器的说明，不会出现在组件内部。首次未连接时显示 `--:--`。

![浅色预览](Previews/widget-light.png)
![深色预览](Previews/widget-dark.png)

上面是用实际 SwiftUI 组件视图生成的静态预览，示例时间为 09:36；组件圆角由 WidgetKit 提供。系统“着色”、透明外观或桌面自动变暗等全局选项仍可能改变最终颜色；想获得示例中的黑白效果，请在系统组件外观中选择正常/全彩。

## 先了解两个苹果限制

**走时与接收新起床记录，是两件事。** 已经读取的起床时间保存在本机安全存储中。分钟变化由系统动态文本显示，不需要网页开着，也不需要每分钟联网。关闭网页、关闭连接程序或暂时断网，仍可按上次起床记录走时。

但是，在独立 Safari、PWA 或另一台设备上点击“开始新的一天”，不会直接唤醒所有原生小组件。组件请求约每 30 分钟读取一次云端；实际执行可能提前、推迟或被系统合并，这不是固定 30 分钟保证。打开连接程序会主动读取；在连接程序内点“在此打开原网页”后开始新一天，还会通知本机小组件重载。其他设备仍受各自系统调度限制，不能承诺同时跳到 07:00。

**24 小时回绕也有系统边界。** 原生动态时长文本准确保留起床时刻的秒和毫秒相位；预先生成未来 8 天的相对午夜时间线，使 23:59 回绕到 00:00。苹果允许时间线条目稍晚显示；若午夜切换被延迟，可能短暂出现 `24:00` 或继续旧周期。超出 8 天且系统始终没有给扩展执行机会，也不能保证正确回绕。实现没有通过裁掉秒数、偏移时区或静态截图来掩盖这些限制。严格要求“任意状态下每分钟正确、跨设备新一天零延迟、永远只显示 00–23”时，第三方 WidgetKit 无法作出这种保证。

依据：[苹果动态时间文本](https://developer.apple.com/documentation/swiftui/timedatasource)、[小组件刷新预算](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date)、[时间线条目可能晚于指定时刻出现](https://developer.apple.com/documentation/widgetkit/timeline/init(entries:policy:))。

也评估了新版 WidgetKit 推送。它需要 APNs 权限、设备推送令牌管理和通知服务器；苹果同样按预算择机投递，不提供实时保证。结合免费 Personal Team、沿用既有后端和低维护要求，本版使用原生动态文本加时间线读取，未引入推送系统。[苹果 WidgetKit 推送说明](https://developer.apple.com/documentation/widgetkit/updating-widgets-with-widgetkit-push-notifications)。

## 安装到自己的 iPhone 和 Mac

首次开发安装需要一台 Mac 和 Xcode。Xcode 从 Mac App Store 免费安装；不需要为了本项目购买 Apple Developer 会员。没有企业证书、第三方签名网站或新的云服务账号。

### 已由这次开发安装的设备

本机 Mac 程序在 `~/Applications/RelativeClock.app`，显示名称为“相对时钟小组件”。iPhone 版本可用数据线由本机 Xcode 签名安装。是否已完成连接与桌面添加，请以交付说明和设备实际界面为准；编译成功不等于已添加组件。

### 第一次从源代码安装

1. 在 Mac 打开 `RelativeClock.xcodeproj`。
2. 打开 Xcode → Settings → Accounts，登录自己的 Apple 账号。看到 Personal Team 就可以。
3. 左侧点蓝色 RelativeClock 工程。四个 Targets 都使用同一 Team，并保持 Automatically manage signing 开启。若 Bundle Identifier 被其他账号占用，把 `Config/Signing.xcconfig` 中的 `BUNDLE_PREFIX` 改成自己的唯一前缀，例如 `com.yourname.relativeclock`；四个目标和共享钥匙串组会一起使用这个前缀。
4. Mac：顶部 Scheme 选 `RelativeClockMac`，运行设备选 My Mac，点左上角运行三角形。出现“相对时钟连接”窗口即安装运行成功。
5. iPhone：用数据线连接并解锁，首次连接点“信任此电脑”。顶部 Scheme 选 `RelativeClockiOS`，运行设备选自己的 iPhone，再点运行。
6. 若手机要求开发者模式：设置 → 隐私与安全性 → 开发者模式，按系统提示重启和确认。若出现“不受信任的开发者”：设置 → 通用 → VPN 与设备管理 → 开发者 App，选择自己的账号并信任。密码、重启确认和首次信任必须由设备主人完成。

本项目使用 **Keychain Sharing** 共享连接信息，不使用需要额外配置的 App Groups 或 iCloud 容器。不要给某一个 Target 单独换团队或单独改共享钥匙串权限。

### 连接同一份时钟，只做一次

1. 在原网页的“设置 → 跨设备同步”复制当前私密邀请链接或同步码。
2. 在 iPhone 和 Mac 的“相对时钟小组件”连接程序里各粘贴一次，点“连接”。看到“已连接到原网页的共享时钟”即可。
3. 女朋友的设备使用同一个码，就会读取同一份起床记录。她的手机也需要安装这个原生程序；网页邀请链接本身不能安装原生组件。

只读同步不会创建新一天，不会修改任何任务或勾选状态。同步码存储在各设备的钥匙串中，不会随源代码分发。连接失败不会清除上次有效的连接或时钟。

### 把组件放到屏幕上

**iPhone：** 回到主屏幕 → 长按空白处 → 编辑 → 添加小组件 → 搜索“相对时钟” → 选择小尺寸 → 添加小组件 → 完成。若搜不到，先打开一次连接程序，再重新进入组件列表。

**Mac：** 右键桌面空白处 → 编辑小组件 → 搜索“相对时钟” → 把小尺寸拖到桌面 → 完成。也可点右上角日期打开通知中心，再点“编辑小组件”。使用本机 Mac 版，不必依赖“使用 iPhone 小组件”。

如果希望网页开始新一天后，本机尽快更新：打开连接程序 → 在此打开原网页 → 首次按网页提示确认同一个共享空间 → 使用原来的“开始新的一天”。这个网页外观和原网站一致。内嵌网页与 Safari 的浏览器存储相互独立，所以首次需要各连接一次。

## 免费账号的使用与续签

免费 Personal Team 的开发安装通常 **7 天到期**，并受 App ID、设备和设备上可同时安装的开发 App 数量限制；它不是永久免维护发布方式。使用本次免费签名的 Mac 版本也需要留意其签名配置文件到期时间。不要通过卸载其他应用来绕过系统数量限制。

到期前连接手机，在同一 Mac、同一 Apple 账号、同一 Bundle Identifier 下重新运行 Xcode 的两个 Scheme，即可续签安装。保持钥匙串和应用数据通常可保留连接，不要先删除 App。凭据若被系统清除，再粘贴一次原同步码即可。

为减少重复操作，提供 `Scripts/install-local.py`：在 `Config/Signing.local.xcconfig` 写入 `DEVELOPMENT_TEAM = 你的团队ID` 后，可运行下面一条命令重新构建并安装已连接 iPhone 和 Mac；首次信任和组件摆放仍由系统界面完成。构建日志与签名包放在系统临时目录，避免把个人资料放进仓库。

```bash
python3 native/Scripts/install-local.py --platform both
```

也可双击 `续签安装.command`。它使用当前 Mac 已登录的 Xcode 账号，不会注册付费会员。若未设置团队，按脚本提示先完成 Xcode 签名。仅安装一端时使用 `--platform mac` 或 `--platform iphone`。可选 `--invitation-file` 接受本机私密 JSON 文件（含 `code` 或 `invitation`），通过调试启动环境自动配置；文件、同步码和启动环境都不编入 App，Release 构建不支持这个调试入口。

若以后需要长期自行更新、给多台设备方便安装，可考虑自己的 Apple Developer 会员及适合的分发方式；这不属于本次免费安装的前提。TestFlight 测试包也有到期时间，不能当永久版本。[苹果免费开发账号说明](https://developer.apple.com/help/account/basics/about-your-developer-account/)。

## 日常使用与排查

| 现象 | 操作与原因 |
| --- | --- |
| 显示 `--:--` | 先打开连接程序，输入与原网页相同的码并连接；设备重启后也需先解锁一次，钥匙串才可读取。 |
| 数字在走，但没有跟随另一台设备的新一天 | 打开连接程序，点“同步最新起床记录”；后台何时联网由苹果决定。先确认原网页已成功上传。 |
| 网页设置为纯任务、不设任务时间 | 不影响个人时钟与组件；任务时段不参与组件计算。 |
| 新一天没有从 07:00 开始 | 原网页可能改过个人起始时间；组件忠实使用当日 `startMinutes`，默认才是 07:00。 |
| 断网 | 按已保存的记录继续走时；无法接收远端的新一天。恢复网络后由系统刷新或打开连接程序读取。 |
| Mac 与手机颜色不同 | 检查两台系统的深浅色、着色/透明组件外观和桌面变暗设置。组件不另设主题。 |
| 约一周后无法启动或组件失效 | 免费签名到期，连接同一 Mac 重新运行安装。不会通过网页自动续签。 |
| 无法给女朋友直接发 App 安装 | 原生 iPhone 包必须由有效签名覆盖她的设备。用她自己的 Apple 账号/Xcode 安装，或按苹果正式分发规则处理。不要共享 Apple 账号密码。 |
| 手动调整系统时间后变化 | 本项目与网页都使用系统绝对时间；请保持系统自动设置日期与时间。时区和夏令时不改变经过的秒数。 |

## 开发与验证

SwiftUI + WidgetKit；最低 iOS 18 / macOS 15；无第三方 Swift 依赖。打开现成 Xcode 工程即可。`Scripts/generate-project.py` 可确定性重新生成工程，不需要 XcodeGen。`Scripts/check.sh` 执行核心测试、Mac 和 iOS Simulator SDK 编译。

```bash
native/Scripts/check.sh
```

`Shared` 实现与 Web 一致的 HKDF-SHA256、AES-GCM、版本排序、起床记录校验和双通道缓存。只使用原来的 Cloudflare HTTPS GET 接口，没有新增后端、定时 Worker、iCloud、推送或费用。保存到时间线的只有周期基准日期；同步码在钥匙串，任务不会落入原生缓存。

`Widget` 使用系统内置 `TimeDataSource<Date>.durationOffset` 和 `Duration.TimeFormatStyle.hourMinute`，没有自定义系统无法解码的格式化器。刷新时间线只为接收新起床记录和准备周期边界，不用逐分钟唤醒扩展。

`App` 负责一次性连接和主动同步。内嵌 WKWebView 仅在内存中监听原站同源 LocalStorage，核对同步码、起床记录及版本后，把最小起床快照写入本机；不修改服务器和原网页文件。新旧版本通过 Lamport 顺序比较；应用和扩展各写自己的钥匙串缓存通道，延迟的后台请求不能覆盖较新的本机网页记录。

12 项自动测试覆盖 WebCrypto 互操作、HH:mm、毫秒相位、24 小时回绕、自定义起始时间、未来起床时间、离线缓存、版本冲突、断开时取消请求及存储失败。SDK 编译不能替代真机小组件的系统渲染测试；具体实机验收结果另见本次交付记录。
