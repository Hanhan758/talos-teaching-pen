// 中文名词 → Iconify 图标。优先 tabler（线条风统一）；值为英文词时走 Iconify 搜索。
// 首批覆盖大模型与软件工程课常用概念，以及常拿来打比方的日常事物。

export const ICON_MAP: Readonly<Record<string, string>> = {
  // 大模型与 AI
  大模型: "tabler:brain", 模型: "tabler:brain", 大脑: "tabler:brain", 神经网络: "tabler:affiliate",
  机器人: "tabler:robot", 智能体: "tabler:robot", 代理: "tabler:robot", 提示词: "tabler:message-chatbot",
  对话: "tabler:messages", 消息: "tabler:message", 向量: "tabler:vector", 向量库: "tabler:database-search",
  知识库: "tabler:books", 训练: "tabler:barbell", 参数: "tabler:adjustments", 令牌: "tabler:coin",
  魔法: "tabler:wand", 灵感: "tabler:bulb", 灯泡: "tabler:bulb", 记忆: "tabler:notebook",
  // 计算机与软件工程
  服务器: "tabler:server", 数据库: "tabler:database", 云: "tabler:cloud", 云端: "tabler:cloud",
  芯片: "tabler:cpu", 处理器: "tabler:cpu", 显卡: "tabler:device-desktop-analytics", 内存: "tabler:device-sd-card",
  硬盘: "tabler:device-floppy", 电脑: "tabler:device-laptop", 笔记本: "tabler:device-laptop", 台式机: "tabler:device-desktop",
  手机: "tabler:device-mobile", 网络: "tabler:network", 互联网: "tabler:world", 地球: "tabler:world",
  代码: "tabler:code", 程序: "tabler:file-code", 终端: "tabler:terminal-2", 命令行: "tabler:terminal-2",
  接口: "tabler:api", 文件: "tabler:file-text", 文档: "tabler:file-text", 文件夹: "tabler:folder",
  缓存: "tabler:bolt", 队列: "tabler:list-numbers", 日志: "tabler:file-analytics", 浏览器: "tabler:browser",
  用户: "tabler:user", 人: "tabler:user", 团队: "tabler:users", 老师: "tabler:school", 学生: "tabler:user",
  锁: "tabler:lock", 钥匙: "tabler:key", 盾牌: "tabler:shield", 安全: "tabler:shield-check", 漏洞: "tabler:bug", 虫子: "tabler:bug",
  搜索: "tabler:search", 放大镜: "tabler:search", 齿轮: "tabler:settings", 设置: "tabler:settings", 工具: "tabler:tool",
  图表: "tabler:chart-line", 柱状图: "tabler:chart-bar", 时钟: "tabler:clock", 时间: "tabler:clock",
  邮件: "tabler:mail", 火箭: "tabler:rocket", 部署: "tabler:rocket", 包裹: "tabler:package", 盒子: "tabler:box",
  拼图: "tabler:puzzle", 插件: "tabler:plug", 管道: "tabler:git-merge", 分支: "tabler:git-branch", 版本: "tabler:git-commit",
  // 日常比喻
  马: "horse", 猫: "tabler:cat", 狗: "tabler:dog", 鱼: "tabler:fish", 鸟: "bird", 大象: "elephant",
  房子: "tabler:home", 工厂: "tabler:building-factory", 汽车: "tabler:car", 卡车: "tabler:truck", 火车: "tabler:train",
  飞机: "tabler:plane", 船: "tabler:sailboat", 自行车: "tabler:bike", 树: "tabler:tree", 花: "tabler:flower",
  星星: "tabler:star", 太阳: "tabler:sun", 月亮: "tabler:moon", 书: "tabler:book", 书架: "tabler:books",
  图书馆: "tabler:building-community", 桥: "tabler:building-bridge", 门: "tabler:door", 地图: "tabler:map",
  沙漏: "tabler:hourglass", 漏斗: "tabler:filter", 天平: "tabler:scale", 心: "tabler:heart", 奖杯: "tabler:trophy",
  厨师: "tabler:chef-hat", 咖啡: "tabler:coffee", 披萨: "tabler:pizza", 苹果: "tabler:apple", 礼物: "tabler:gift",
  信封: "tabler:mail", 电话: "tabler:phone", 相机: "tabler:camera", 眼睛: "tabler:eye", 耳朵: "tabler:ear", 手: "tabler:hand-stop",
};

export function iconSpecFor(subject: string): string | undefined {
  return ICON_MAP[subject.trim()];
}
