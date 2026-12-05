> [!IMPORTANT]
> **本仓库已迁入合集仓库**：请访问 [talos-dsh-plugins/packages/teaching-pen](https://github.com/Hanhan758/talos-dsh-plugins/tree/main/packages/teaching-pen) 获取最新代码与更新。原仓库保留为只读归档以防历史链接失效。

# TALOS 教学画笔

DeepSeek Harness 的语音白板插件。上课时说「画板，画一台服务器」，再说「画板，在服务器右边画一个数据库」。画出的元素可以拖动、标注和连线，也可以直接在输入框里打字。

插件基于 Excalidraw，支持多页自动保存，内置 109 个教学素材。「记录」模式可转写讲课内容，配置大模型后，点「总结到画布」即可把要点放到白板上。

## 从源码安装到 DeepSeek Harness

准备 Node.js 22 或更高版本、npm 和已安装的 DeepSeek Harness。请在计划长期保留的目录中克隆仓库，DSH 会从该目录加载插件。

```sh
git clone https://github.com/Hanhan758/talos-teaching-pen.git
cd talos-teaching-pen
npm ci
npm run build:plugin
```

首次安装 DSH 后，先打开一次桌面应用以初始化桌面配置。保存工作并完全退出 DSH，再执行对应平台的注册命令。

在 macOS 的仓库根目录执行以下命令。

```sh
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add "link:$PWD/dsh-plugin"
```

在 Windows 的仓库根目录打开 PowerShell。若 DSH 命令行已加入 PATH，可执行以下命令。

```powershell
$plugin = (Resolve-Path .\dsh-plugin).Path.Replace('\', '/')
dsh.cmd plugin --profile desktop add "link:$plugin"
```

重新打开 DSH，点击左侧栏的画笔图标。授权麦克风后即可使用支持的语音识别服务。

## 先试文字，再配置语音

首次启动时，在输入框键入「画一个圆」即可测试画布，无需 API Key。默认语音识别取决于浏览器或宿主的支持情况。点击右下角操作区的齿轮，打开「模型设置」，可以单独选择语音识别、指令理解和矢量画图服务。可参考 [配置示例](config/examples/)。

画布与素材库存放在本机 `data/`。选择在线识别时，音频会发给所选服务；启用在线模型后，指令、相关画布摘要或要总结的转写文本会随相应操作发送。API Key 由使用者自行配置。macOS 支持钥匙串，Windows 可使用本机 `.env`。

## 生成 Windows 安装包

先在仓库根目录安装依赖，再执行以下命令。

```sh
npm run pack:share -- --target win --out ./packages
```

将生成的 ZIP 全部解压到准备长期保留的文件夹，先打开过一次 DSH 并从托盘完全退出，再双击「安装.bat」并按提示设置百炼 API Key。安装完成后重新打开 DSH。详细步骤见 [Windows 使用说明](share/windows/使用说明.txt)。

## 网页开发与测试

```sh
npm run dev
```

打开 <http://127.0.0.1:5334/>。网页开发服务使用 5334 和 5335 端口，DSH 插件使用 5336 端口。

```sh
npm test
npm run typecheck
```

预置素材的作者、来源和许可见 [素材清单](library/README.md) 与 [素材 MIT 许可](library/LICENSE)。
