#!/bin/zsh
set -euo pipefail
widget_root="${0:A:h}"
python3 "$widget_root/Scripts/install-local.py" --platform both
printf '\n安装流程结束。按回车关闭。\n'
read -r
