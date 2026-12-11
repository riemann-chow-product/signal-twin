#!/bin/bash
# SignalTwin self-hosted runner 一键安装器（Finder 双击运行）
# 作用：在本机下载 GitHub Actions runner、注册到 signal-twin 仓库并安装为开机自启服务。
# 注册 token 是一次性的、约 1 小时过期：先去
#   https://github.com/riemann-chow-product/signal-twin/settings/actions/runners
# 点 "New self-hosted runner"，再回来粘贴 token。
set -euo pipefail

REPO_URL="https://github.com/riemann-chow-product/signal-twin"
RUNNERS_PAGE="https://github.com/riemann-chow-product/signal-twin/settings/actions/runners"
DEST="$HOME/actions-runner"

cd "$(dirname "$0")"

echo "==> SignalTwin self-hosted runner 安装器"
echo "    仓库:   $REPO_URL"
echo "    安装到: $DEST"
echo ""

if [ -d "$DEST" ]; then
  echo "!! $DEST 已存在。如需重装，请先在终端执行："
  echo "   sudo $DEST/svc.sh uninstall && sudo rm -rf $DEST"
  exit 1
fi

if [ ! -x /usr/local/bin/git ] && ! command -v git >/dev/null 2>&1; then
  echo "!! 缺少 git，macOS 会弹窗引导安装 Command Line Tools，装完再运行本脚本。"
  exit 1
fi

echo "第 1/4 步：获取一次性注册 token"
echo "   打开（需要已登录 GitHub）："
echo "   $RUNNERS_PAGE"
echo "   点 New self-hosted runner -> macOS，页面的 config.sh 命令里"
echo "   --token 后面那串字母数字就是 token。"
read -r -p "粘贴 token: " TOKEN
if [ -z "${TOKEN}" ]; then
  echo "没有输入 token，已退出。"
  exit 1
fi

echo ""
echo "第 2/4 步：下载 runner（macOS $(uname -m)）..."
ARCH=$(uname -m)
case "$ARCH" in
  arm64) PKG="osx-arm64" ;;
  *) PKG="osx-x64" ;;
esac
VER=$(/usr/bin/python3 -c 'import json,urllib.request;print(json.load(urllib.request.urlopen("https://api.github.com/repos/actions/runner/releases/latest"))["tag_name"][1:])')
TARBALL="/tmp/actions-runner-${PKG}-${VER}.tar.gz"
curl -fL "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-${PKG}-${VER}.tar.gz" -o "$TARBALL"
mkdir -p "$DEST"
tar xzf "$TARBALL" -C "$DEST"
rm -f "$TARBALL"

echo ""
echo "第 3/4 步：注册 runner（labels: self-hosted, wechat）..."
cd "$DEST"
./config.sh --unattended --url "$REPO_URL" --token "$TOKEN" --labels self-hosted,wechat

echo ""
echo "第 4/4 步：安装为开机自启服务..."
# runner 以普通用户注册，服务装到 ~/Library/LaunchAgents，不能加 sudo（会报 Must not run with sudo）。
./svc.sh install
./svc.sh start

echo ""
echo "==> 完成！runner 已在后台运行并开机自启。"
echo "    在线状态：$RUNNERS_PAGE"
echo "    现在可以去 SignalTwin 任务页「直接运行」勾上微信发一条试试。"
echo "    停止/卸载：cd $DEST && ./svc.sh stop（或 uninstall）"
