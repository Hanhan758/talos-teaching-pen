import { useState } from "react";
import { PenIcon } from "./icons";

export function CommandInput(props: { busy: boolean; listening: boolean; onCommand(text: string): void }) {
  const [text, setText] = useState("");
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    props.onCommand(t);
    setText("");
  };
  return (
    <div className={"command" + (props.busy ? " busy" : "")}>
      <input
        className="command-input"
        value={text}
        aria-label="画板指令"
        placeholder={props.listening ? "也可以直接打字，回车执行" : "输入指令，回车执行，例如：画一匹马"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
        }}
      />
      <button className="tp-btn primary" onClick={submit} disabled={!text.trim()}>
        <PenIcon /><span className="label-wide">画</span>
      </button>
    </div>
  );
}
