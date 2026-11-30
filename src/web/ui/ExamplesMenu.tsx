import { ListIcon } from "./icons";
import { usePopover } from "./use-popover";

const GROUPS: ReadonlyArray<{ title: string; items: readonly string[] }> = [
  { title: "画东西", items: ["画一匹马", "画一台服务器", "画一个圆", "写上：注意力机制"] },
  { title: "摆放与删除", items: ["在服务器右边画一个数据库", "把马放到圆里面", "把马放大", "删掉那个圆", "清空"] },
  { title: "连线与标注", items: ["从服务器连到数据库，写上查询", "给数据库加标注：存向量"] },
  { title: "流程图", items: ["流程图：用户提问，检索知识库，大模型生成，返回答案"] },
  { title: "翻页", items: ["新建一页", "上一页", "下一页", "翻到第一页"] },
];

export function ExamplesMenu({ onPick }: { onPick(command: string): void }) {
  const { open, toggle, close, ref } = usePopover<HTMLDivElement>();
  return (
    <div className="pop-anchor" ref={ref}>
      <button className="tp-btn ghost" aria-expanded={open} aria-haspopup="menu" onClick={toggle} title="常用指令">
        <ListIcon /><span className="label-wide">示例</span>
      </button>
      {open && (
        <div className="tp-popover examples" role="menu" aria-label="常用指令">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <div className="tp-chips">
                {g.items.map((item) => (
                  <button key={item} role="menuitem" className="tp-chip" onClick={() => { close(); onPick(item); }}>
                    {item}
                  </button>
                ))}
              </div>
            </section>
          ))}
          <p className="hint">语音时先说唤醒词「画板」，例如「画板，画一匹马」。</p>
        </div>
      )}
    </div>
  );
}
