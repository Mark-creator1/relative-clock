#!/usr/bin/env python3
"""Build and install with the owner's existing Xcode account; never enrolls or buys."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]

def run(args, log, env=None):
    with log.open('w') as output:
        result = subprocess.run(args, stdout=output, stderr=subprocess.STDOUT, env=env)
    if result.returncode:
        raise SystemExit(f'未完成，请查看本机日志：{log}\n若为 iPhone 首次信任，请按 README 的手机设置步骤完成后重试。')

def main():
    parser = argparse.ArgumentParser(description='相对时钟本机签名、安装与续签')
    parser.add_argument('--platform', choices=['mac', 'iphone', 'both'], default='both')
    parser.add_argument('--team', help='已有 Xcode 团队 ID；不购买或注册会员')
    parser.add_argument('--invitation-file', type=Path, help='可选私密 JSON，仅用于本次调试启动配对')
    args = parser.parse_args()
    config = ROOT / 'Config/Signing.local.xcconfig'
    local = config.read_text() if config.exists() else ''
    team = args.team or (re.search(r'^\s*DEVELOPMENT_TEAM\s*=\s*([A-Z0-9]{10})\s*$', local, re.M).group(1) if re.search(r'^\s*DEVELOPMENT_TEAM\s*=\s*([A-Z0-9]{10})\s*$', local, re.M) else '')
    if not re.fullmatch(r'[A-Z0-9]{10}', team):
        raise SystemExit('请先在 Xcode 登录自己的 Apple 账号并选择团队。团队 ID 可填入 Config/Signing.local.xcconfig：\nDEVELOPMENT_TEAM = 你的10位团队ID\n再双击本安装程序。详见 README。')
    setup = None
    if args.invitation_file:
        invitation = json.loads(args.invitation_file.read_text())
        setup = invitation.get('code') or invitation.get('invitation')
        if not isinstance(setup, str) or not setup:
            raise SystemExit('私密 JSON 需要 code 或 invitation 字段。')
    scratch = Path(tempfile.mkdtemp(prefix='relative-clock-install-'))
    # tempfile creates a mode-0700 directory: local provisioning details and
    # any devicectl launch diagnostics never enter the public repository.
    print(f'构建日志保存在本机：{scratch}', flush=True)
    device = None
    if args.platform in ('iphone', 'both'):
        inventory = scratch / 'devices.json'
        run(['xcrun', 'devicectl', 'list', 'devices', '--json-output', str(inventory)], scratch / 'devices.log')
        connected = [d for d in json.loads(inventory.read_text()).get('result', {}).get('devices', []) if d.get('connectionProperties', {}).get('tunnelState') == 'connected' and d.get('hardwareProperties', {}).get('deviceType') == 'iPhone']
        if len(connected) == 1:
            device = connected[0]['identifier']
        elif len(connected) > 1:
            raise SystemExit('连接了多台设备。请只保留要安装的 iPhone，再运行。')
        elif args.platform == 'iphone':
            raise SystemExit('未发现已连接的 iPhone。请连接数据线、解锁，并信任这台 Mac。')
        else:
            print('未连接 iPhone，本次只安装 Mac；下次连接手机后再运行即可。', flush=True)
    for platform in (['mac'] if args.platform == 'mac' else ['iphone'] if args.platform == 'iphone' else ['mac', 'iphone']):
        if platform == 'iphone' and not device:
            continue
        mac = platform == 'mac'
        scheme = 'RelativeClockMac' if mac else 'RelativeClockiOS'
        derived = scratch / platform
        destination = 'platform=macOS,arch=arm64' if mac and os.uname().machine == 'arm64' else 'platform=macOS,arch=x86_64' if mac else 'id=' + device
        print(f'正在构建 {"Mac" if mac else "iPhone"}…', flush=True)
        run(['xcodebuild', '-project', str(ROOT / 'RelativeClock.xcodeproj'), '-scheme', scheme, '-configuration', 'Debug', '-destination', destination, '-derivedDataPath', str(derived), 'DEVELOPMENT_TEAM=' + team, 'CODE_SIGN_IDENTITY=Apple Development', '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration', 'build'], scratch / (platform + '-build.log'))
        app = derived / 'Build/Products' / ('Debug' if mac else 'Debug-iphoneos') / 'RelativeClock.app'
        run(['codesign', '--verify', '--deep', '--strict', str(app)], scratch / (platform + '-verify.log'))
        info = plistlib.loads((app / ('Contents/Info.plist' if mac else 'Info.plist')).read_bytes())
        bundle = info['CFBundleIdentifier']
        child = os.environ.copy()
        if mac:
            target = Path.home() / 'Applications/RelativeClock.app'
            target.parent.mkdir(exist_ok=True)
            if target.exists():
                old = plistlib.loads((target / 'Contents/Info.plist').read_bytes())
                if old.get('CFBundleIdentifier') != bundle:
                    raise SystemExit('目标位置已有其他程序，未覆盖：' + str(target))
            run(['ditto', str(app), str(target)], scratch / 'mac-install.log')
            if setup:
                child['RELATIVE_CLOCK_SETUP_CODE'] = setup
                # A fresh process is required for a launch environment. Do not
                # terminate a running app automatically during renewal.
                print('Mac 自动配对仅在程序尚未运行时生效；已有连接会保留。', flush=True)
                running = subprocess.run(['pgrep', '-x', 'RelativeClock'], stdout=subprocess.DEVNULL).returncode == 0
                if running:
                    print('连接程序已运行，未重复启动；若需要更换同步码，请退出程序后再使用私密文件安装。', flush=True)
                else:
                    subprocess.Popen([str(target / 'Contents/MacOS/RelativeClock')], env=child, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                run(['open', str(target)], scratch / 'mac-open.log')
        else:
            run(['xcrun', 'devicectl', 'device', 'install', 'app', '--device', device, str(app), '--timeout', '60'], scratch / 'iphone-install.log')
            if setup:
                child['DEVICECTL_CHILD_RELATIVE_CLOCK_SETUP_CODE'] = setup
            run(['xcrun', 'devicectl', 'device', 'process', 'launch', '--device', device, bundle, '--timeout', '20'], scratch / 'iphone-launch.log', env=child)
        print(f'{"Mac" if mac else "iPhone"} 已安装。首次添加桌面/主屏幕组件请按 README 操作。', flush=True)
    print('完成。免费签名仍有苹果规定的有效期，不能靠网页自动续签。')

if __name__ == '__main__':
    main()
