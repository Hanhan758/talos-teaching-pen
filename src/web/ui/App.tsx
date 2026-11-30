import { convertToExcalidrawElements, Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types/types";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProvidersInfo } from "../../shared/api";
import { requestDrawSvg, requestIntent, requestProviders } from "../api-client";
import type { CreatorDeps } from "../canvas/creators";
import { runOps } from "../canvas/executor";
import { collectItems, summarize } from "../canvas/items";
import { createExcalidrawScene } from "../canvas/scene";
import { fetchIcon } from "../icons/iconify";
import { createExcalidrawPort, rememberLastPage } from "../pages/excalidraw-port";
import { createPageSession, type PageSession, type PageSessionState } from "../pages/page-session";
import { httpPagesApi } from "../pages/pages-api";
import type { SpeechState } from "../../shared/speech";
import { openMicStream } from "../speech/mic-stream";
import { embeddedInHarness, openParentMic } from "../speech/parent-mic";
import { socketUrl, startServerWakeListener, type SocketLike } from "../speech/server-speech";
import { startWakeListener, type WakeListener } from "../speech/web-speech";
import { createLibrarySync, httpLibraryTransport } from "../library/library-sync";
import { SettingsDialog } from "../settings/SettingsDialog";
import { createNote } from "../canvas/note";
import { useRecorder } from "../transcript/use-recorder";
import { Dock } from "./Dock";
import type { Heard } from "./VoiceDock";

const errorText = (e: unknown) => "⚠️ " + (e instanceof Error ? e.message : String(e));

const SPEECH_STATE_TEXT: Partial<Record<SpeechState, string>> = {
  connecting: "正在连接语音服务…",
  listening: "在听… 说「画板，画一匹马」",
};

export function App() {
  const depsRef = useRef<CreatorDeps | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const wakeRef = useRef<WakeListener | null>(null);
  const [status, setStatus] = useState("输入指令或打开语音开始画；不知道说什么可以点「示例」");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState<Heard | null>(null);
  const [providers, setProviders] = useState<ProvidersInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 素材库：打开时从后端读入（首次是自带的精选合集），增删后自动保存
  const [librarySync] = useState(() =>
    createLibrarySync(httpLibraryTransport, { onError: (e) => setStatus(errorText(e) + "（素材库）") }),
  );
  const [initialData] = useState(() =>
    librarySync.load().then((libraryItems) => ({
      appState: { viewBackgroundColor: "#ffffff", currentItemRoughness: 1 as const },
      libraryItems: libraryItems as never,
    })),
  );
  const sessionRef = useRef<PageSession | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createPageSession(httpPagesApi, createExcalidrawPort(() => apiRef.current), { remember: rememberLastPage });
  }
  const session = sessionRef.current;
  const [pageState, setPageState] = useState<PageSessionState>(session.state);

  useEffect(() => {
    requestProviders().then(setProviders);
    const unsubscribe = session.subscribe(setPageState);
    // 关页面前把没保存的改动存掉；还有没存上的内容时让浏览器提示一下
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!session.hasUnsaved()) return;
      void session.flush({ keepalive: true });
      e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", beforeUnload);
      wakeRef.current?.stop();
    };
  }, [session]);

  const execute = useCallback(async (utterance: string) => {
    const deps = depsRef.current;
    if (!deps) return setStatus("画布还没加载好");
    const t0 = performance.now();
    setBusy(true);
    setStatus(`理解中：${utterance}`);
    try {
      const intent = await requestIntent(utterance, summarize(collectItems(deps.scene.elements())));
      if (intent.error) throw new Error(intent.error);
      if (!intent.ops.length) return setStatus(`没听懂「${utterance}」，换个说法试试`);
      const understood = Math.round(performance.now() - t0);
      const report = await runOps(deps, intent.ops);
      const total = Math.round(performance.now() - t0);
      const parts = [...report.done, ...report.errors.map((e) => "⚠️ " + e)];
      setStatus(`${parts.join("；")}　｜ 理解 ${understood} ms，完成 ${total} ms`);
    } catch (e) {
      setStatus(errorText(e));
    } finally {
      setBusy(false);
    }
  }, []);

  // 指令和翻页共用一条队列：画到一半时不会切走页面
  const enqueueTask = useCallback((task: () => Promise<unknown>) => {
    queueRef.current = queueRef.current.then(task).then(() => undefined, (e) => setStatus(errorText(e)));
  }, []);
  const enqueue = useCallback((utterance: string) => enqueueTask(() => execute(utterance)), [enqueueTask, execute]);
  const pageTask = useCallback((label: string, task: () => Promise<unknown>) => {
    enqueueTask(async () => {
      await task();
      setStatus(label);
    });
  }, [enqueueTask]);

  const toggleMic = useCallback(() => {
    if (wakeRef.current) {
      wakeRef.current.stop();
      wakeRef.current = null;
      setListening(false);
      recorderRef.current?.store.setRecording(false);
      setStatus("语音已关闭");
      return;
    }
    setHeard(null);
    const onHeard = (text: string, final: boolean) => {
      setHeard({ text, final });
      recorderRef.current?.store.heard(text, final);
      setStatus((final ? "🎤 " : "🎤… ") + text);
    };
    if (providers?.speechMode === "server") {
      // 后端语音：识别服务出错或断开时自动收起麦克风按钮
      const listener = startServerWakeListener(socketUrl(window.location), {
        onCommand: enqueue,
        onHeard,
        onError: (msg) => setStatus(`语音识别出错：${msg}`),
        onState: (state) => {
          if (state === "closed") {
            if (wakeRef.current === listener) wakeRef.current = null;
            setListening(false);
            recorderRef.current?.store.setRecording(false);
            return;
          }
          const text = SPEECH_STATE_TEXT[state];
          if (text) setStatus(text);
        },
      }, {
        openSocket: (url) => new WebSocket(url) as unknown as SocketLike,
        // 嵌在 Harness 里时麦克风由宿主页面代录
        openMic: embeddedInHarness(window.location.search, window.parent !== window)
          ? (onChunk) => openParentMic(onChunk, window)
          : openMicStream,
      });
      wakeRef.current = listener;
      setListening(true);
      return;
    }
    const listener = startWakeListener({
      onCommand: enqueue,
      onHeard,
      onError: (msg) => setStatus(`语音识别出错：${msg}（浏览器自带识别在国内网络可能不可用，可直接打字）`),
    });
    if (!listener) return setStatus("这个浏览器没有自带语音识别，请用 Chrome，或直接打字");
    wakeRef.current = listener;
    setListening(true);
    setStatus(SPEECH_STATE_TEXT.listening!);
  }, [enqueue, providers]);

  // 第二个语音通道：整段记录对话，总结后直接放到画布上
  const [recorderDeps] = useState(() => ({
    isListening: () => wakeRef.current !== null,
    startMic: () => toggleMicRef.current(),
    setStatus,
    placeOnCanvas: (text: string, title: string) =>
      enqueueTaskRef.current(async () => {
        const deps = depsRef.current;
        if (!deps) return setStatus("画布还没加载好");
        const note = createNote(deps, text, title);
        setStatus(note.message);
        // 视图移到总结卡片上并放到能看清的大小
        const api = apiRef.current;
        if (api) {
          const ids = new Set(note.elementIds);
          api.scrollToContent(api.getSceneElements().filter((e) => ids.has(e.id)), { fitToContent: true, animate: true });
        }
      }),
  }));
  const recorder = useRecorder(recorderDeps);
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;
  const toggleMicRef = useRef(toggleMic);
  toggleMicRef.current = toggleMic;
  const enqueueTaskRef = useRef(enqueueTask);
  enqueueTaskRef.current = enqueueTask;

  return (
    <div className="app">
      <div className="canvas">
        <Excalidraw
          langCode="zh-CN"
          initialData={initialData}
          onLibraryChange={(items) => librarySync.onChange(items)}
          onChange={() => {
            const api = apiRef.current;
            if (api) session.notifyChange(api.getSceneElements());
          }}
          excalidrawAPI={(api) => {
            // 开发模式的 StrictMode 会把 Excalidraw 挂载两次，第一次的实例随即卸载；
            // 所以每次都记下最新实例，场景封装经 apiRef 间接调用，不能只认第一次拿到的 api。
            apiRef.current = api;
            if (depsRef.current) return;
            const live = {
              getSceneElements: () => apiRef.current!.getSceneElements(),
              getSceneElementsIncludingDeleted: () => apiRef.current!.getSceneElementsIncludingDeleted(),
              updateScene: (s: { elements: readonly never[] }) => apiRef.current!.updateScene(s),
              getAppState: () => apiRef.current!.getAppState(),
            };
            const scene = createExcalidrawScene(live, (s) => convertToExcalidrawElements(s as never));
            depsRef.current = { scene, fetchIcon: (spec) => fetchIcon(spec), drawSvg: requestDrawSvg, pages: session };
            enqueueTask(() => session.init());
            (window as unknown as { __teachingPen?: unknown }).__teachingPen = {
              run: (t: string) => execute(t),
              scene,
              fit: () => apiRef.current?.scrollToContent(undefined, { fitToContent: true }),
              session,
              // 调试用：模拟语音识别结果写入对话记录
              transcript: () => recorderRef.current?.store,
            };
          }}
        />
        <Dock
          pageState={pageState}
          providers={providers}
          status={status}
          heard={heard}
          recorder={recorder}
          busy={busy}
          listening={listening}
          onCommand={enqueue}
          onToggleMic={toggleMic}
          onOpenPage={(id) => pageTask(`翻到第 ${pageState.pages.findIndex((p) => p.id === id) + 1} 页`, () => session.open(id))}
          onNewPage={() => enqueueTask(async () => setStatus(await session.command({ action: "new" })))}
          onRetrySave={() => enqueueTask(() => session.flush())}
          onOpenSettings={() => setSettingsOpen(true)}
          onDeletePage={() => {
            const index = pageState.pages.findIndex((p) => p.id === pageState.currentId) + 1;
            if (!window.confirm(`删除第 ${index} 页？删除后不能恢复。`)) return;
            pageTask(`删除了第 ${index} 页`, () => session.removeCurrent());
          }}
        />
      </div>
      {settingsOpen && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            // 语音换了实现时先关麦，下次打开按新设置连接
            wakeRef.current?.stop();
            wakeRef.current = null;
            setListening(false);
            requestProviders().then(setProviders);
            setStatus("模型设置已保存并生效");
          }}
        />
      )}
    </div>
  );
}
