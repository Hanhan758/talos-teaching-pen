#!/bin/bash
# TALOS 教学画笔 · 一键安装到 DeepSeek Harness
# 做三件事：把阿里云百炼 API Key 存进本机钥匙串、把插件装进 Harness、重启 Harness。
set -u
cd "$(dirname "$0")" || exit 1
DIR="$(pwd)"
DSH="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"
SERVICE="talos-teaching-pen"
ACCOUNT="dashscope"

echo ""
echo "==== TALOS 教学画笔 · 安装 ===="
echo ""

if [ ! -x "$DSH" ]; then
  echo "✗ 没找到 DeepSeek Harness。请先把 DeepSeek Harness 安装到「应用程序」文件夹，再双击本文件。"
  read -r -p "按回车关闭…" _
  exit 1
fi

case "$DIR" in
  */Downloads/*|*/下载/*|/private/var/*|/var/folders/*|*/.Trash/*)
    echo "⚠️  这个文件夹现在在「下载」或临时位置：$DIR"
    echo "   插件安装后会一直从这个文件夹运行，移动或删除它插件就会失效。"
    echo "   建议先把整个文件夹拖到「文稿」里，再从那里双击「安装.command」。"
    read -r -p "仍然装在这里吗？[y/N] " ans
    case "$ans" in y|Y) ;; *) echo "已取消。"; read -r -p "按回车关闭…" _; exit 0 ;; esac
    ;;
esac

# 1) API Key → 钥匙串（不写进任何文件）
if security find-generic-password -s "$SERVICE" -a "$ACCOUNT" >/dev/null 2>&1; then
  echo "钥匙串里已经有百炼 API Key。直接回车沿用；要换新的就粘贴新 Key。"
else
  echo "请粘贴你的阿里云百炼 API Key（以 sk- 开头；粘贴时屏幕不显示，粘贴完按回车）。"
  echo "还没有的话：打开 https://bailian.console.aliyun.com → 右上角头像 → API-KEY → 创建。"
  echo "暂时没有可以直接回车跳过，之后在画板「设置 → 模型设置」里再填。"
fi
read -r -s -p "API Key: " KEY
echo ""
KEY="$(printf '%s' "$KEY" | tr -d '[:space:]')"
if [ -n "$KEY" ]; then
  if printf 'add-generic-password -U -s %s -a %s -w %s\n' "$SERVICE" "$ACCOUNT" "$KEY" | security -i >/dev/null 2>&1; then
    echo "✓ API Key 已存进钥匙串（服务名 $SERVICE）"
  else
    echo "✗ 存钥匙串失败，之后可以在画板「设置 → 模型设置」里再填。"
  fi
fi
unset KEY

# 2) 装进 Harness（重复安装时先卸掉旧的）
echo ""
echo "正在把插件装进 DeepSeek Harness…"
"$DSH" plugin --profile desktop remove @talos/teaching-pen >/dev/null 2>&1 || true
if "$DSH" plugin --profile desktop add "link:$DIR/dsh-plugin"; then
  echo "✓ 插件已安装"
else
  echo "✗ 安装失败，请把上面的报错截图发给分享给你的人。"
  read -r -p "按回车关闭…" _
  exit 1
fi

# 3) 重启 Harness 让插件生效
echo ""
read -r -p "现在重启 DeepSeek Harness 让插件生效吗？[Y/n] " ans
case "$ans" in
  n|N) echo "好的，记得之后完全退出（⌘Q）再打开 DeepSeek Harness。" ;;
  *)
    osascript -e 'quit app "DeepSeek Harness"' >/dev/null 2>&1
    sleep 3
    open -a "DeepSeek Harness"
    echo "✓ 已重启"
    ;;
esac
echo ""
echo "完成！在 Harness 左侧栏点画笔图标打开「教学画笔」。用法见「使用说明.txt」。"
read -r -p "按回车关闭…" _
