#!/bin/bash
# Double-click this file in Finder to publish one WeChat draft locally.
cd "$(dirname "$0")"
echo "SignalTwin 本地发布微信公众号..."
scripts/run-local.sh
echo
echo "跑完了。成功的话去公众号后台「草稿箱」查看；按回车关闭窗口。"
read
