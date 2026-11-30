import { cleanTarget, createRuleIntentProvider, parseByRules, parsePageNumber } from "./rule-intent-provider";

describe("规则解析", () => {
  it.each([
    ["画一匹马", { op: "create", kind: "object", subject: "马" }],
    ["画板，画一台服务器", { op: "create", kind: "object", subject: "服务器" }],
    ["画板画板 帮我画一个数据库。", { op: "create", kind: "object", subject: "数据库" }],
    ["画一个圆", { op: "create", kind: "shape", subject: "ellipse" }],
    ["画个方框", { op: "create", kind: "shape", subject: "rectangle" }],
    ["来一个菱形", { op: "create", kind: "shape", subject: "diamond" }],
    ["写上：注意力机制", { op: "create", kind: "text", subject: "注意力机制" }],
  ])("%s", (utterance, expected) => {
    expect(parseByRules(utterance)).toEqual([expected]);
  });

  it("在某物旁边画东西", () => {
    expect(parseByRules("在服务器右边画一个数据库")).toEqual([
      { op: "create", kind: "object", subject: "数据库", near: { target: "服务器", placement: "right" } },
    ]);
    expect(parseByRules("在圆里面画一匹马")).toEqual([
      { op: "create", kind: "object", subject: "马", near: { target: "圆", placement: "inside" } },
    ]);
  });

  it("移动", () => {
    expect(parseByRules("把马放到圆里面")).toEqual([{ op: "move", target: "马", to: { relativeTo: "圆", placement: "inside" } }]);
    expect(parseByRules("把那匹马移到服务器的下面")).toEqual([{ op: "move", target: "马", to: { relativeTo: "服务器", placement: "below" } }]);
  });

  it("缩放", () => {
    expect(parseByRules("把马放大")).toEqual([{ op: "resize", target: "马", scale: 1.5 }]);
    expect(parseByRules("马放大两倍")).toEqual([{ op: "resize", target: "马", scale: 2 }]);
    expect(parseByRules("把圆缩小一点")).toEqual([{ op: "resize", target: "圆", scale: 0.67 }]);
    expect(parseByRules("圆缩小一半")).toEqual([{ op: "resize", target: "圆", scale: 0.5 }]);
    expect(parseByRules("马大一点")).toEqual([{ op: "resize", target: "马", scale: 1.5 }]);
    expect(parseByRules("把大象放大")).toEqual([{ op: "resize", target: "大象", scale: 1.5 }]);
  });

  it("删除与清空", () => {
    expect(parseByRules("删掉那个圆")).toEqual([{ op: "delete", target: "圆" }]);
    expect(parseByRules("清空画布")).toEqual([{ op: "clear" }]);
  });

  it("连线", () => {
    expect(parseByRules("从服务器连到数据库，写上查询")).toEqual([{ op: "connect", from: "服务器", to: "数据库", label: "查询" }]);
    expect(parseByRules("在马和草之间画一条箭头，写上吃")).toEqual([{ op: "connect", from: "马", to: "草", label: "吃" }]);
    expect(parseByRules("用户指向服务器")).toEqual([{ op: "connect", from: "用户", to: "服务器" }]);
  });

  it("标注", () => {
    expect(parseByRules("给马加标注：数据")).toEqual([{ op: "label", target: "马", text: "数据" }]);
    expect(parseByRules("在服务器旁边写上后端")).toEqual([{ op: "label", target: "服务器", text: "后端" }]);
  });

  it("流程图", () => {
    expect(parseByRules("流程图：用户提问，检索知识库，大模型生成，返回答案")).toEqual([
      { op: "flowchart", steps: ["用户提问", "检索知识库", "大模型生成", "返回答案"] },
    ]);
    expect(parseByRules("画一个流程图 先输入 然后处理 最后输出")).toEqual([{ op: "flowchart", steps: ["输入", "处理", "输出"] }]);
    expect(parseByRules("流程图：只有一步")).toEqual([]);
  });

  it("翻页口令", () => {
    for (const t of ["新建一页", "画板，新的一页", "新开一页", "来一张新画布", "新建页面"]) expect(parseByRules(t)).toEqual([{ op: "page", action: "new" }]);
    expect(parseByRules("下一页")).toEqual([{ op: "page", action: "next" }]);
    expect(parseByRules("翻页")).toEqual([{ op: "page", action: "next" }]);
    expect(parseByRules("回到上一页")).toEqual([{ op: "page", action: "prev" }]);
    expect(parseByRules("翻到第3页")).toEqual([{ op: "page", action: "goto", index: 3 }]);
    expect(parseByRules("回到第二页")).toEqual([{ op: "page", action: "goto", index: 2 }]);
    expect(parseByRules("第十二页")).toEqual([{ op: "page", action: "goto", index: 12 }]);
    expect(parseByRules("第几页")).toEqual([]);
  });

  it("中文页码", () => {
    expect([parsePageNumber("7"), parsePageNumber("一"), parsePageNumber("两"), parsePageNumber("十"), parsePageNumber("十五"), parsePageNumber("二十"), parsePageNumber("三十二")]).toEqual([7, 1, 2, 10, 15, 20, 32]);
    expect([parsePageNumber(""), parsePageNumber("几"), parsePageNumber("一二")]).toEqual([null, null, null]);
  });

  it("听不懂的话返回空", () => {
    expect(parseByRules("今天我们讲 Transformer")).toEqual([]);
    expect(parseByRules("画板")).toEqual([]);
    expect(parseByRules("   ")).toEqual([]);
  });

  it("指代清理", () => {
    expect(cleanTarget("那匹马")).toBe("马");
    expect(cleanTarget("这个圆的")).toBe("圆");
    expect(cleanTarget("刚才的服务器")).toBe("服务器");
  });

  it("作为 IntentProvider 使用", async () => {
    const provider = createRuleIntentProvider();
    expect(provider.id).toBe("rule");
    await expect(provider.parse({ utterance: "画一匹马", canvas: { items: [] } })).resolves.toEqual({
      ops: [{ op: "create", kind: "object", subject: "马" }],
      rejected: 0,
    });
  });
});
