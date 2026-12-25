import { StrictMode, useEffect, useRef, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowLeft02Icon,
  Cancel01Icon,
  Download01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";

import "./index.css";
import "./glass-local.css";
import { GlassButton, GlassSelect, GlassTabs } from "@/components/liquid-glass";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { GlassLens } from "@/components/liquid-glass/glass-lens";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { t } from "./i18n";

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
  const valueRef = useRef<AncMode>("0");
  const pendingRef = useRef<{ target: AncMode; until: number } | null>(null);
  const [labels, setLabels] = useState<[string, string, string]>(["关闭", "降噪", "通透"]);
  const [groupLabel, setGroupLabel] = useState("降噪控制");
  const syncRef = useRef<() => void>(() => {});

  const updateValue = (next: AncMode) => {
    if (valueRef.current !== next) {
      valueRef.current = next;
      setValue(next);
    }
  };

  useEffect(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".anc-btn[data-mode]"));
    if (buttons.length === 0) return;

    const sync = () => {
      const active = buttons.find((btn) => btn.classList.contains("active"));
      const domMode = active?.dataset.mode as AncMode | undefined;
      const pending = pendingRef.current;
      if (pending) {
        if (Date.now() > pending.until) {
          pendingRef.current = null;
        }
        updateValue(pending.target);
      } else if (domMode && domMode !== valueRef.current) {
        updateValue(domMode);
      }
      const nextLabels = buttons.slice(0, 3).map((btn) => btn.querySelector(".anc-label")?.textContent ?? "") as [string, string, string];
      setLabels((prev) => (prev[0] === nextLabels[0] && prev[1] === nextLabels[1] && prev[2] === nextLabels[2] ? prev : nextLabels));
      const title = document.querySelector(".anc-card .card-title")?.textContent;
      if (title) setGroupLabel((prev) => (prev === title ? prev : title));
    };
    sync();
    const timer = window.setInterval(() => {
      if (pendingRef.current) sync();
    }, 250);
    syncRef.current = sync;

    const unlisten = listen<{
      event: string;
      state?: { anc_mode: number | null };
    }>("buds-event", (ev) => {
      const pending = pendingRef.current;
      if (!pending || ev.payload.event !== "state_updated") return;
      if (ev.payload.state?.anc_mode === Number(pending.target)) {
        pendingRef.current = null;
        syncRef.current();
      }
    });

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
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      void unlisten.then((fn) => fn());
    };
  }, []);

  return (
    <div className="glass-scope glass-anc-wrap">
      <GlassTabs
        aria-label={groupLabel}
        size="lg"
        value={value}
        onValueChange={(next) => {
          pendingRef.current = { target: next as AncMode, until: Date.now() + 6000 };
          updateValue(next as AncMode);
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

function AncStrengthPanel() {
  const [mode, setMode] = useState<string>("0");
  const [shownMode, setShownMode] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [contentVisible, setContentVisible] = useState(false);
  const [labels, setLabels] = useState({ anc: "降噪强度", transparency: "通透强度" });
  const innerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncMode = () => {
      const active = document.querySelector<HTMLElement>(".anc-btn[data-mode].active");
      const next = active?.dataset.mode ?? "0";
      setMode((prev) => (prev === next ? prev : next));
      const ancLabel = document.querySelector('[data-i18n="effects.strengthAnc"]')?.textContent;
      const trLabel = document.querySelector('[data-i18n="effects.strengthTransparency"]')?.textContent;
      setLabels({
        anc: ancLabel || (document.documentElement.lang === "zh-CN" ? "降噪强度" : "Noise cancelling"),
        transparency: trLabel || (document.documentElement.lang === "zh-CN" ? "通透强度" : "Transparency"),
      });
    };
    syncMode();
    const observer = new MutationObserver(syncMode);
    document.querySelectorAll(".anc-btn[data-mode]").forEach((btn) => {
      observer.observe(btn, { attributes: true, attributeFilter: ["class"] });
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (mode === "1" || mode === "2") {
      if (shownMode === null) {
        setShownMode(mode);
        return;
      }
      if (shownMode !== mode) {
        setContentVisible(false);
        timerRef.current = window.setTimeout(() => {
          setShownMode(mode);
          timerRef.current = window.setTimeout(() => {
            setContentVisible(true);
            timerRef.current = null;
          }, 40);
        }, 170);
      } else {
        setExpanded(true);
        setContentVisible(true);
      }
      return;
    }

    if (shownMode !== null) {
      setContentVisible(false);
      setExpanded(false);
      timerRef.current = window.setTimeout(() => {
        setShownMode(null);
        timerRef.current = null;
      }, 340);
    }
  }, [mode, shownMode]);

  useEffect(() => {
    if (shownMode !== null && contentHeight > 0 && !expanded) {
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setExpanded(true);
          setContentVisible(true);
        });
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [contentHeight, expanded, shownMode]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => setContentHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return (
    <div
      className={`anc-strength-shell ${expanded ? "is-expanded" : ""}`}
      style={{
        height: expanded ? contentHeight : 0,
        opacity: expanded ? 1 : 0,
      }}
    >
      <div ref={innerRef} className={`glass-scope anc-strength-panel w-full ${contentVisible ? "is-visible" : ""}`}>
        {shownMode !== null && (
          <StrengthSliderControl
            inputId={shownMode === "1" ? "strength-anc" : "strength-transparency"}
            label={shownMode === "1" ? labels.anc : labels.transparency}
            field={shownMode === "1" ? "effect_strength_anc" : "effect_strength_transparency"}
          />
        )}
      </div>
    </div>
  );
}

function StrengthSliderControl({
  inputId,
  label,
  field,
}: {
  inputId: string;
  label: string;
  field: "effect_strength_anc" | "effect_strength_transparency";
}) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const sync = (next: number) => {
      const snapped = Math.min(3, Math.max(0, Math.round(next)));
      setValue((prev) => (prev === snapped ? prev : snapped));
      if (input && Number(input.value) !== snapped) input.value = String(snapped);
    };
    const syncFromDom = () => {
      const el = document.getElementById(inputId) as HTMLInputElement | null;
      if (el && document.getElementById("strength-card") && getComputedStyle(document.getElementById("strength-card")!).display !== "none") {
        sync(Number(el.value));
      }
    };
    syncFromDom();
    const unlisten = listen<{
      event: string;
      state?: { effect_strength_anc: number | null; effect_strength_transparency: number | null };
    }>("buds-event", (ev) => {
      if (ev.payload.event !== "state_updated") return;
      const next = ev.payload.state?.[field];
      if (next !== null && next !== undefined) sync(next);
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [field, inputId]);

  const setStrength = (next: number) => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const snapped = Math.min(3, Math.max(0, Math.round(next)));
    setValue(snapped);
    if (input) {
      input.value = String(snapped);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };

  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-neutral-700">
        <span>{label}</span>
        <span className="text-sky-600">{value} / 3</span>
      </div>
      <RangeSlider
        value={value}
        min={0}
        max={3}
        step={1}
        size="md"
        label=""
        showValue={false}
        restFrost={1}
        onChange={setStrength}
      />
      <div className="mt-0.5 flex items-center justify-between px-1 text-[11px] font-medium text-neutral-400">
        {[0, 1, 2, 3].map((tick) => (
          <span key={tick} className={value === tick ? "font-bold text-sky-600" : ""}>
            {tick}
          </span>
        ))}
      </div>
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

const ancStrengthPoint = mountPoint("anc-strength");
if (ancStrengthPoint) {
  createRoot(ancStrengthPoint).render(
    <StrictMode>
      <AncStrengthPanel />
    </StrictMode>,
  );
}

function BackGlassButton({ targetPage }: { targetPage: string }) {
  const [label, setLabel] = useState("返回");

  useEffect(() => {
    const source = document.querySelector<HTMLButtonElement>(`#view-${targetPage} .back-btn`);
    if (!source) return;
    const sync = () => setLabel(source.title || source.getAttribute("data-i18n-title") || "Back");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(source, { attributes: true, attributeFilter: ["title"] });
    return () => observer.disconnect();
  }, [targetPage]);

  return (
    <div className="glass-scope">
      <GlassButton
        size="md"
        material="clear"
        className="w-10 !px-0"
        icon={<HugeiconsIcon icon={ArrowLeft02Icon} />}
        aria-label={label}
        title={label}
        onClick={() => document.querySelector<HTMLButtonElement>(`#view-${targetPage} .back-btn`)?.click()}
      />
    </div>
  );
}

function EqPresetsGlassMount() {
  const [chips, setChips] = useState<{ preset: string; label: string; active: boolean }[]>([]);
  const [groupLabel, setGroupLabel] = useState("Presets");

  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLButtonElement>(".eq-presets-page .chip"));
    const cardTitle = document.querySelector(".eq-presets-page")?.parentElement?.querySelector(".card-title");
    const sync = () => {
      setChips(
        nodes.map((node) => ({
          preset: node.dataset.preset ?? "",
          label: node.textContent ?? "",
          active: node.classList.contains("active"),
        })),
      );
      if (cardTitle?.textContent) setGroupLabel(cardTitle.textContent);
    };
    sync();
    const observer = new MutationObserver(sync);
    for (const node of nodes) {
      observer.observe(node, { attributes: true, attributeFilter: ["class"], childList: true, characterData: true, subtree: true });
    }
    if (cardTitle) observer.observe(cardTitle, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const activeValue = chips.find((chip) => chip.active)?.preset ?? null;

  return (
    <div className="glass-scope w-full">
      <div
        role="radiogroup"
        aria-label={groupLabel}
        data-glass-host=""
        className="relative isolate grid w-full grid-cols-3 gap-1.5 rounded-[24px] bg-white/60 p-1.5 dark:bg-neutral-800/60"
      >
        <GlassLayer surface="frosted" swell={false} />
        <GlassLens value={activeValue} surface="frosted" />
        {chips.map((chip) => {
          const selected = chip.active;
          return (
            <button
              key={chip.preset}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`relative z-10 flex h-9 cursor-pointer items-center justify-center rounded-full px-1 text-xs font-semibold whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] ${
                selected ? "text-neutral-900 dark:text-white" : "text-neutral-500 dark:text-neutral-400"
              }`}
              onClick={() => {
                document.querySelector<HTMLButtonElement>(`.eq-presets-page .chip[data-preset="${chip.preset}"]`)?.click();
              }}
            >
              {selected && (
                <span
                  aria-hidden
                  data-glass-highlight=""
                  className="absolute inset-0 rounded-full bg-white dark:bg-neutral-700 [[data-glass-moving]_&]:opacity-0"
                />
              )}
              <span className="relative z-20">{chip.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function GestureSelectGlassMount({ selector }: { selector: string }) {
  const [snapshot, setSnapshot] = useState<{
    value: string;
    label: string;
    disabled: boolean;
    options: { value: string; label: string; disabled?: boolean }[];
  }>({ value: "", label: "", disabled: false, options: [] });

  useEffect(() => {
    const source = document.querySelector<HTMLSelectElement>(selector);
    if (!source) return;
    let currentValue = "";

    const sync = () => {
      const options = Array.from(source.options).map((opt) => ({
        value: opt.value,
        label: opt.textContent ?? opt.value,
        disabled: opt.disabled || opt.dataset.deviceOnly === "1",
      }));
      setSnapshot((prev) => {
        const next = {
          value: source.value,
          label: options.find((o) => o.value === source.value)?.label ?? source.value,
          disabled: source.disabled,
          options,
        };
        const same =
          prev.value === next.value &&
          prev.label === next.label &&
          prev.disabled === next.disabled &&
          prev.options.length === next.options.length &&
          prev.options.every((o, i) => o.value === next.options[i]?.value && o.label === next.options[i]?.label && o.disabled === next.options[i]?.disabled);
        return same ? prev : next;
      });
      currentValue = source.value;
    };
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(source, { childList: true, attributes: true, attributeFilter: ["disabled"], characterData: true, subtree: true });
    const valueTimer = window.setInterval(() => {
      if (source.value !== currentValue) sync();
    }, 600);
    return () => {
      observer.disconnect();
      window.clearInterval(valueTimer);
    };
  }, [selector]);

  const sideLabel = selector.includes("left") ? "L" : "R";

  // Keep label lightweight without translating nodes.
  void snapshot.label;

  return (
    <div className="glass-scope w-full">
      <GlassSelect
        label={<span className="sr-only">{sideLabel}</span>}
        className="!w-full [&>label]:sr-only"
        value={snapshot.value}
        options={snapshot.options}
        placeholder="…"
        disabled={snapshot.disabled}
        onValueChange={(next) => {
          const source = document.querySelector<HTMLSelectElement>(selector);
          if (!source || next === null) return;
          source.value = next;
          source.dispatchEvent(new Event("change", { bubbles: true }));
        }}
      />
    </div>
  );
}

function EffectToggleGlassMount({ inputId }: { inputId: string }) {
  const [state, setState] = useState({ checked: false, disabled: false });

  useEffect(() => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) return;

    const sync = () => {
      setState((prev) => (prev.checked === input.checked && prev.disabled === input.disabled ? prev : { checked: input.checked, disabled: input.disabled }));
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(input, { attributes: true, attributeFilter: ["disabled"] });
    input.addEventListener("change", sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    const timer = window.setInterval(sync, 800);
    return () => {
      observer.disconnect();
      input.removeEventListener("change", sync);
      window.clearInterval(timer);
    };
  }, [inputId]);

  return (
    <div className="glass-scope glass-effect-switch shrink-0">
      <Switch
        label=""
        size="sm"
        checked={state.checked}
        disabled={state.disabled}
        onChange={() => {
          const input = document.getElementById(inputId) as HTMLInputElement | null;
          if (input && !input.disabled) input.click();
        }}
      />
    </div>
  );
}

type SubMountItem = { selector: string; element: ReactElement };
const subPageMounts: Record<string, SubMountItem[]> = {
  eq: [
    { selector: '[data-glass-mount="back-eq"]', element: <BackGlassButton targetPage="eq" /> },
    { selector: '[data-glass-mount="eq-presets"]', element: <EqPresetsGlassMount /> },
  ],
  gestures: [
    { selector: '[data-glass-mount="back-gestures"]', element: <BackGlassButton targetPage="gestures" /> },
    ...([4, 1, 2, 3] as const).flatMap((interaction) => [
      { selector: `[data-glass-mount="gesture-left-${interaction}"]`, element: <GestureSelectGlassMount selector={`.gesture-tile[data-interaction="${interaction}"] .gesture-select[data-side="left"]`} /> },
      { selector: `[data-glass-mount="gesture-right-${interaction}"]`, element: <GestureSelectGlassMount selector={`.gesture-tile[data-interaction="${interaction}"] .gesture-select[data-side="right"]`} /> },
    ]),
  ],
  effects: [
    { selector: '[data-glass-mount="back-effects"]', element: <BackGlassButton targetPage="effects" /> },
    ...["tg-double-connection", "tg-adaptive-sound", "tg-auto-answer", "tg-adaptive-anc", "tg-customized-anc"].map((id) => ({
      selector: `[data-glass-mount="effect-${id}"]`,
      element: <EffectToggleGlassMount inputId={id} />,
    })),
  ],
};

const mountedSubPages = new Map<string, ReturnType<typeof createRoot>[]>();
const pendingUnmounts = new Set<ReturnType<typeof createRoot>>();

function syncSubPageMounts() {
  for (const [page, items] of Object.entries(subPageMounts)) {
    const view = document.getElementById(`view-${page}`);
    const visible = view !== null && !view.classList.contains("hidden");
    const roots = mountedSubPages.get(page);

    if (visible && !roots) {
      const created: ReturnType<typeof createRoot>[] = [];
      for (const item of items) {
        const point = document.querySelector<HTMLElement>(item.selector);
        if (!point) continue;
        const root = createRoot(point);
        root.render(<StrictMode>{item.element}</StrictMode>);
        created.push(root);
      }
      mountedSubPages.set(page, created);
    } else if (!visible && roots) {
      mountedSubPages.delete(page);
      for (const root of roots) {
        if (pendingUnmounts.has(root)) continue;
        pendingUnmounts.add(root);
        window.setTimeout(() => {
          pendingUnmounts.delete(root);
          root.unmount();
        }, 0);
      }
    }
  }
}

const subPageObserver = new MutationObserver(syncSubPageMounts);
for (const id of ["view-eq", "view-gestures", "view-effects"]) {
  const view = document.getElementById(id);
  if (view) subPageObserver.observe(view, { attributes: true, attributeFilter: ["class"] });
}
syncSubPageMounts();

function GlassButtonProxy({
  target,
  label,
  icon,
  className = "",
  size = "md",
  material = "clear",
}: {
  target: HTMLButtonElement;
  label: string;
  icon?: ReactElement;
  className?: string;
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
}) {
  return (
    <div className="glass-scope w-full">
      <GlassButton
        size={size}
        material={material}
        className={className}
        icon={icon}
        iconPosition={icon ? "start" : undefined}
        aria-label={label}
        title={target.title}
        disabled={target.disabled}
        onClick={() => target.click()}
      >
        {label}
      </GlassButton>
    </div>
  );
}

function SimpleButtonGlassMount({ selector, icon, tinted = false }: { selector: string; icon?: ReactElement; tinted?: boolean }) {
  const [snapshot, setSnapshot] = useState({ label: "", disabled: false });

  useEffect(() => {
    const target = document.querySelector<HTMLButtonElement>(selector);
    if (!target) return;
    const sync = () => {
      setSnapshot((prev) => {
        const label = target.textContent?.trim() || target.title || "";
        return prev.label === label && prev.disabled === target.disabled ? prev : { label, disabled: target.disabled };
      });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(target, {
      attributes: true,
      attributeFilter: ["disabled", "title"],
      childList: true,
      characterData: true,
      subtree: true,
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return () => observer.disconnect();
  }, [selector]);

  return <SimpleButtonInner selector={selector} snapshot={snapshot} icon={icon} tinted={tinted} />;
}

function SimpleButtonInner({
  selector,
  snapshot,
  icon,
  tinted,
}: {
  selector: string;
  snapshot: { label: string; disabled: boolean };
  icon?: ReactElement;
  tinted: boolean;
}) {
  const target = document.querySelector<HTMLButtonElement>(selector);
  if (!target) return null;
  return (
    <GlassButtonProxy
      target={target}
      label={snapshot.label}
      icon={icon}
      size="md"
      material={tinted ? "tinted" : "clear"}
      className={tinted ? "bg-sky-500 text-white" : "w-full justify-start bg-white/50 text-neutral-900"}
    />
  );
}

function IconButtonGlassMount({ selector, icon }: { selector: string; icon: ReactElement }) {
  const [label, setLabel] = useState("");
  useEffect(() => {
    const target = document.querySelector<HTMLButtonElement>(selector);
    if (!target) return;
    const sync = () => setLabel(target.title || target.getAttribute("aria-label") || "");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(target, { attributes: true, attributeFilter: ["title", "aria-label"] });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return () => observer.disconnect();
  }, [selector]);
  const target = document.querySelector<HTMLButtonElement>(selector);
  if (!target) return null;
  return (
    <div className="glass-scope">
      <GlassButton
        size="md"
        material="clear"
        className="w-10 !px-0"
        icon={icon}
        aria-label={label}
        title={label}
        onClick={() => target.click()}
      />
    </div>
  );
}

function LanguageSelectGlassMount() {
  const selector = "#language-select";
  const [snapshot, setSnapshot] = useState({ value: "system", options: [] as { value: string; label: string }[] });

  useEffect(() => {
    const source = document.querySelector<HTMLSelectElement>(selector);
    if (!source) return;
    const sync = () => {
      const options = Array.from(source.options).map((opt) => ({ value: opt.value, label: opt.textContent ?? opt.value }));
      setSnapshot((prev) => {
        const same =
          prev.value === source.value &&
          prev.options.length === options.length &&
          prev.options.every((o, i) => o.value === options[i]?.value && o.label === options[i]?.label);
        return same ? prev : { value: source.value, options };
      });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(source, { childList: true, characterData: true, subtree: true });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    const timer = window.setInterval(sync, 600);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="glass-scope w-full">
      <GlassSelect
        label={<span className="sr-only">{t("setting.language")}</span>}
        className="!w-full [&>label]:sr-only"
        value={snapshot.value}
        options={snapshot.options}
        onValueChange={(next) => {
          const source = document.querySelector<HTMLSelectElement>(selector);
          if (!source || next === null) return;
          source.value = next;
          source.dispatchEvent(new Event("change", { bubbles: true }));
        }}
      />
    </div>
  );
}

const EQ_BAND_HZ = [62, 125, 250, 500, 1000, 2000, 4000, 8000, 12000, 16000];

function EqBandsGlassMount() {
  return (
    <div className="flex w-full flex-col gap-1">
      {EQ_BAND_HZ.map((hz, index) => {
        const freqLabel = hz >= 1000 ? `${hz / 1000}kHz` : `${hz}Hz`;
        return (
          <div key={hz} className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[11px] font-semibold text-neutral-500">{freqLabel}</span>
            <EqBandSlider index={index} />
          </div>
        );
      })}
    </div>
  );
}

function EqBandSlider({ index }: { index: number }) {
  const selector = `input[data-band="${index}"]`;
  const [snapshot, setSnapshot] = useState({ value: 0, disabled: false });

  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>(selector);
    if (!input) return;
    const sync = () => {
      setSnapshot((prev) => {
        const value = Number(input.value || 0);
        return prev.value === value && prev.disabled === input.disabled ? prev : { value, disabled: input.disabled };
      });
    };
    sync();
    input.addEventListener("input", sync);
    const observer = new MutationObserver(sync);
    observer.observe(input, { attributes: true, attributeFilter: ["disabled", "value"] });
    const timer = window.setInterval(sync, 1000);
    return () => {
      input.removeEventListener("input", sync);
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [index, selector]);

  return (
    <div className="glass-scope eq-slider-glass w-full">
      <RangeSlider
        value={snapshot.value}
        min={-6}
        max={6}
        step={1}
        size="sm"
        label=""
        showValue={true}
        restFrost={0}
        onChange={(next) => {
          const input = document.querySelector<HTMLInputElement>(selector);
          if (!input || input.disabled) return;
          input.value = String(next);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }}
      />
    </div>
  );
}

function mountStaticControl(selector: string, element: ReactElement) {
  const point = document.querySelector<HTMLElement>(selector);
  if (!point) return;
  createRoot(point).render(<StrictMode>{element}</StrictMode>);
}

mountStaticControl('[data-glass-mount="settings-btn"]', <IconButtonGlassMount selector="#settings-btn" icon={<HugeiconsIcon icon={Settings01Icon} />} />);
mountStaticControl('[data-glass-mount="picker-close"]', <IconButtonGlassMount selector="#picker-close" icon={<HugeiconsIcon icon={Cancel01Icon} />} />);
mountStaticControl('[data-glass-mount="settings-close"]', <IconButtonGlassMount selector="#settings-close" icon={<HugeiconsIcon icon={Cancel01Icon} />} />);
mountStaticControl('[data-glass-mount="update-dismiss"]', <IconButtonGlassMount selector="#update-dismiss" icon={<HugeiconsIcon icon={Cancel01Icon} />} />);
mountStaticControl('[data-glass-mount="update-download"]', <SimpleButtonGlassMount selector="#update-download" icon={<HugeiconsIcon icon={Download01Icon} />} tinted />);
mountStaticControl('[data-glass-mount="empty-scan-btn"]', <SimpleButtonGlassMount selector="#empty-scan-btn" icon={<HugeiconsIcon icon={Add01Icon} />} tinted />);
mountStaticControl('[data-glass-mount="language-select"]', <LanguageSelectGlassMount />);

const eqBandsPoint = mountPoint("eq-bands");
if (eqBandsPoint) {
  createRoot(eqBandsPoint).render(
    <StrictMode>
      <EqBandsGlassMount />
    </StrictMode>,
  );
}

const deviceList = document.getElementById("device-list");
const deviceConnectRoots = new Map<HTMLButtonElement, Root>();
function syncDeviceConnectButtons() {
  if (!deviceList) return;
  const buttons = new Set(Array.from(deviceList.querySelectorAll<HTMLButtonElement>(".connect-btn")));
  for (const [btn, root] of deviceConnectRoots) {
    if (!buttons.has(btn)) {
      deviceConnectRoots.delete(btn);
      window.setTimeout(() => root.unmount(), 0);
    }
  }
  for (const btn of buttons) {
    if (btn.classList.contains("glass-proxy-source")) continue;
    btn.classList.add("glass-proxy-source");
    const mount = document.createElement("div");
    mount.className = "device-connect-glass";
    btn.insertAdjacentElement("afterend", mount);
    const root = createRoot(mount);
    const label = btn.textContent?.trim() || "Connect";
    root.render(
      <StrictMode>
        <ConnectProxy target={btn} fallbackLabel={label} />
      </StrictMode>,
    );
    deviceConnectRoots.set(btn, root);
  }
}

function ConnectProxy({ target, fallbackLabel }: { target: HTMLButtonElement; fallbackLabel: string }) {
  const [snapshot, setSnapshot] = useState({ label: target.textContent?.trim() || fallbackLabel, disabled: target.disabled });
  useEffect(() => {
    const sync = () => {
      setSnapshot((prev) => {
        const label = target.textContent?.trim() || fallbackLabel;
        return prev.label === label && prev.disabled === target.disabled ? prev : { label, disabled: target.disabled };
      });
    };
    const observer = new MutationObserver(sync);
    observer.observe(target, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => observer.disconnect();
  }, [target, fallbackLabel]);
  return (
    <div className="glass-scope shrink-0">
      <GlassButton
        size="sm"
        material="tinted"
        className="bg-sky-500 text-white"
        disabled={snapshot.disabled}
        onClick={() => target.click()}
      >
        {snapshot.label}
      </GlassButton>
    </div>
  );
}

if (deviceList) {
  new MutationObserver(syncDeviceConnectButtons).observe(deviceList, { childList: true, subtree: true });
}
