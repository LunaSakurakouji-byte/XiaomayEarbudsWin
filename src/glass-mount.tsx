import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, RefreshCwIcon } from "@hugeicons/core-free-icons";

import "./index.css";
import "./glass-local.css";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";

type AncMode = "0" | "1" | "2";

function HeaderGlassMount() {
  const [state, setState] = useState({ disabled: false, label: "Add a device" });

  useEffect(() => {
    const source = document.getElementById("scan-btn") as HTMLButtonElement | null;
    if (!source) return;

    const sync = () => {
      setState({
        disabled: source.disabled,
        label: source.title || source.getAttribute("aria-label") || "Add a device",
      });
    };
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(source, {
      attributes: true,
      attributeFilter: ["disabled", "title", "aria-label"],
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, []);

  return (
    <div className="glass-scope">
      <GlassButton
        size="md"
        material="tinted"
        className="w-10 bg-sky-500 text-white !px-0"
        icon={<HugeiconsIcon icon={Add01Icon} />}
        aria-label={state.label}
        title={state.label}
        disabled={state.disabled}
        onClick={() => document.getElementById("scan-btn")?.click()}
      />
    </div>
  );
}

function AncTabsGlassMount() {
  const [value, setValue] = useState<AncMode>("0");
  const [labels, setLabels] = useState<[string, string, string]>(["关闭", "降噪", "通透"]);
  const [groupLabel, setGroupLabel] = useState("降噪控制");

  useEffect(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".anc-btn[data-mode]"));
    if (buttons.length === 0) return;

    const sync = () => {
      const active = buttons.find((btn) => btn.classList.contains("active"));
      if (active && active.dataset.mode) setValue(active.dataset.mode as AncMode);
      const nextLabels = buttons.slice(0, 3).map((btn) => btn.querySelector(".anc-label")?.textContent ?? "") as [string, string, string];
      setLabels((prev) => (prev[0] === nextLabels[0] && prev[1] === nextLabels[1] && prev[2] === nextLabels[2] ? prev : nextLabels));
      const title = document.querySelector(".anc-card .card-title")?.textContent;
      if (title) setGroupLabel((prev) => (prev === title ? prev : title));
    };
    sync();

    const observer = new MutationObserver(sync);
    for (const btn of buttons) {
      observer.observe(btn, {
        attributes: true,
        attributeFilter: ["class"],
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"],
    });
    const cardTitle = document.querySelector(".anc-card .card-title");
    if (cardTitle) {
      observer.observe(cardTitle, { childList: true, characterData: true, subtree: true });
    }
    return () => observer.disconnect();
  }, []);

  return (
    <div className="glass-scope glass-anc-wrap">
      <GlassTabs
        aria-label={groupLabel}
        size="lg"
        value={value}
        onValueChange={(next) => {
          const target = document.querySelector<HTMLButtonElement>(`.anc-btn[data-mode="${next}"]`);
          target?.click();
        }}
        options={[
          { value: "0", label: labels[0] },
          { value: "1", label: labels[1] },
          { value: "2", label: labels[2] },
        ]}
      />
    </div>
  );
}

function DemoCardGlassMount() {
  const [lastAction, setLastAction] = useState("");

  return (
    <div className="glass-scope">
      <GlassCard surface="frosted" tintColor="#ffffff80" className="glass-demo-card w-full p-5" role="group" aria-label="Liquid Glass 定制说明">
        <div className="glass-demo-copy">
          <p className="glass-demo-title">Liquid Glass 局部接入（React + WebGL2）</p>
          <p className="glass-demo-line">
            <strong>改文字：</strong>直接改 <code>GlassButton</code> / <code>GlassTabs</code> 的 <code>children</code>、<code>options.label</code> 或卡片内容；<code>GlassCard</code> 仅包裹内容。
          </p>
          <p className="glass-demo-line">
            <strong>改颜色：</strong>用 <code>material=&quot;tinted&quot;</code> + <code>className=&quot;bg-sky-500 text-white&quot;</code>，或 <code>tintColor</code> / <code>--glass-tint</code> 调整清透玻璃色调。
          </p>
          <p className="glass-demo-line">
            <strong>改回调：</strong>按钮用 <code>onClick</code>，选项卡用 <code>value</code> + <code>onValueChange</code>；当前均桥接到原 DOM 元素 <code>.click()</code>，不改动 <code>main.ts</code> 业务逻辑。
          </p>
          <div className="glass-demo-actions">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-indigo-500 text-white"
              icon={<HugeiconsIcon icon={RefreshCwIcon} />}
              iconPosition="start"
              onClick={() => {
                document.getElementById("check-update-row")?.click();
                setLastAction("已触发原「检查更新」按钮 click()");
              }}
            >
              玻璃按钮示例（检查更新）
            </GlassButton>
            {lastAction && <span className="glass-demo-feedback">{lastAction}</span>}
          </div>
        </div>
      </GlassCard>
    </div>
  );
}

function mountPoint(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-glass-mount="${name}"]`);
}

const headerPoint = mountPoint("header-actions");
if (headerPoint) {
  createRoot(headerPoint).render(
    <StrictMode>
      <HeaderGlassMount />
    </StrictMode>,
  );
}

const ancPoint = mountPoint("anc-tabs");
if (ancPoint) {
  createRoot(ancPoint).render(
    <StrictMode>
      <AncTabsGlassMount />
    </StrictMode>,
  );
}

const demoCardPoint = mountPoint("demo-card");
if (demoCardPoint) {
  createRoot(demoCardPoint).render(
    <StrictMode>
      <DemoCardGlassMount />
    </StrictMode>,
  );
}
