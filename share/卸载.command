#!/bin/bash
# TALOS 教学画笔 · 卸载：从 DeepSeek Harness 移除插件，可选删除钥匙串里的 API Key。
set -u
DSH="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"
echo ""
echo "==== TALOS 教学画笔 · 卸载 ===="
if [ -x "$DSH" ]; then
  "$DSH" plugin --profile desktop remove @talos/teaching-pen && echo "✓ 已从 Harness 移除插件"
else
  echo "没找到 DeepSeek Harness，跳过移除插件。"
fi
read -r -p "同时删除钥匙串里保存的百炼 API Key 吗？[y/N] " ans
case "$ans" in
  y|Y) security delete-generic-password -s talos-teaching-pen -a dashscope >/dev/null 2>&1 && echo "✓ 已删除 API Key" || echo "钥匙串里没有找到。" ;;
esac
echo "重启 DeepSeek Harness 后生效。画过的画布在本文件夹的 data/ 里，不需要可以连文件夹一起删掉。"
read -r -p "按回车关闭…" _
