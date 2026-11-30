/* @talos/teaching-pen — Harness 里的面板：侧栏一个画笔图标，主区嵌入本机的教学画笔页面。
   画板页面由插件 Host 启动的后端提供（127.0.0.1:5336），用独立页面嵌入，避免和宿主的 React 版本冲突。 */
window.__ModuleLoader__.load({
  id: "@talos/teaching-pen",
  factory(require) {
    "use strict";
    const React = require("react");
    const h = React.createElement;
    const URL_BASE = "http://127.0.0.1:5336/";

    function PenIcon(props) {
      const size = props.size || 18;
      return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true },
        h("path", { d: "M4 18c2.5-4 5-5.5 7.5-4.6s1.6 3.8 5 2.3" }),
        h("path", { d: "M14.5 4.5l5 5-6.8 6.8-5.7.9.9-5.7z" }));
    }

    // Harness 只允许它自己的主页面用麦克风（且只要声音），嵌入的画板页面会被拒绝。
    // 所以由这里录音，把原始采样经 postMessage 交给画板页面；画板再送去后端识别。
    const PEN_ORIGIN = new URL(URL_BASE).origin;
    function micBridge(frame) {
      let media = null, ctx = null, node = null, source = null;
      const send = (msg, transfer) => frame.contentWindow && frame.contentWindow.postMessage(msg, PEN_ORIGIN, transfer || []);
      const stop = () => {
        if (node) { node.onaudioprocess = null; try { node.disconnect(); } catch (_e) {} }
        if (source) { try { source.disconnect(); } catch (_e) {} }
        if (media) media.getTracks().forEach((t) => t.stop());
        if (ctx) void ctx.close();
        media = ctx = node = source = null;
      };
      const start = async () => {
        stop();
        try {
          media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
          ctx = new AudioContext();
          if (ctx.state !== "running") await ctx.resume();
          source = ctx.createMediaStreamSource(media);
          node = ctx.createScriptProcessor(4096, 1, 1);
          const rate = ctx.sampleRate;
          node.onaudioprocess = (e) => {
            const samples = new Float32Array(e.inputBuffer.getChannelData(0));
            send({ type: "tp-mic-audio", sampleRate: rate, samples }, [samples.buffer]);
          };
          const mute = ctx.createGain();
          mute.gain.value = 0;
          source.connect(node);
          node.connect(mute).connect(ctx.destination);
          send({ type: "tp-mic-started" });
        } catch (e) {
          stop();
          send({ type: "tp-mic-error", message: (e && e.message) || String(e) });
        }
      };
      const onMessage = (ev) => {
        if (ev.origin !== PEN_ORIGIN || ev.source !== frame.contentWindow) return;
        const type = ev.data && ev.data.type;
        if (type === "tp-mic-start") void start();
        else if (type === "tp-mic-stop") stop();
      };
      window.addEventListener("message", onMessage);
      return () => { window.removeEventListener("message", onMessage); stop(); };
    }

    function PenPage() {
      const frameRef = React.useRef(null);
      const [state, setState] = React.useState("checking");
      const [nonce, setNonce] = React.useState(0);
      React.useEffect(() => {
        let alive = true;
        let timer = 0;
        let tries = 0;
        const probe = () => {
          // 后端随 Harness 一起启动，刚打开时可能还没就绪：探测几次再显示页面
          fetch(URL_BASE + "api/providers", { mode: "no-cors", cache: "no-store" })
            .then(() => alive && setState("ready"))
            .catch(() => {
              if (!alive) return;
              if (++tries >= 10) return setState("down");
              timer = window.setTimeout(probe, 500);
            });
        };
        setState("checking");
        probe();
        return () => { alive = false; window.clearTimeout(timer); };
      }, [nonce]);

      React.useEffect(() => {
        if (state !== "ready" || !frameRef.current) return undefined;
        return micBridge(frameRef.current);
      }, [state, nonce]);

      // 宿主中栏是 static 定位：先套一层 relative 外壳，否则 inset:0 会以整个窗口为参照、盖住侧栏
      const shell = (child) => h("div", { style: { position: "relative", flex: "1 1 auto", width: "100%", height: "100%", minHeight: 0, overflow: "hidden" } }, child);
      const box = { position: "absolute", inset: 0, display: "flex", flexDirection: "column", background: "#fff" };
      if (state === "ready") {
        return shell(h("div", { style: box },
          h("iframe", {
            key: nonce,
            ref: frameRef,
            src: URL_BASE + "?host=dsh",
            title: "教学画笔",
            allow: "microphone; clipboard-read; clipboard-write",
            style: { flex: 1, width: "100%", border: 0 },
          })));
      }
      const msg = state === "checking" ? "正在连接教学画笔…" : "教学画笔后端没有启动（127.0.0.1:5336）。请重启 DeepSeek Harness，或查看 Host 日志里 [teaching-pen] 开头的报错。";
      return shell(h("div", { style: { ...box, alignItems: "center", justifyContent: "center", gap: 12, color: "#555", fontSize: 14, padding: 24, textAlign: "center" } },
        h(PenIcon, { size: 32 }),
        h("div", null, msg),
        state === "down" && h("button", { onClick: () => setNonce((n) => n + 1), style: { padding: "6px 14px", borderRadius: 8, border: "1px solid #ccc", background: "#fafafa", cursor: "pointer" } }, "重试")));
    }

    return {
      inject: ["slots", "locale"],
      apply(ctx) {
        const label = () => {
          const active = String(ctx.locale.getLocale().active || "zh").toLowerCase();
          return active.indexOf("zh") === 0 ? "教学画笔" : "Teaching Pen";
        };
        ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: "teaching-pen" }, PenPage));
        ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
          name: "sidebar.panellist", id: "teaching-pen", order: 6, label,
        }, PenIcon));
      },
    };
  },
});
