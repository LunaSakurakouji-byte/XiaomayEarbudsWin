import { StrictMode, useEffect, useRef, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, ArrowLeft02Icon } from "@hugeicons/core-free-icons";

import "./index.css";
import "./glass-local.css";
import { GlassButton, GlassSelect, GlassTabs } from "@/components/liquid-glass";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { GlassLens } from "@/components/liquid-glass/glass-lens";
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
  const [texts, setTexts] = useState<[string, string]>([t("anc.off"), t("eq.code")]);
  const [groupLabel, setGroupLabel] = useState(inputId);

  useEffect(() => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) return;
    let current = { checked: input.checked, disabled: input.disabled };

    const sync = () => {
      const zh = document.documentElement.lang === "zh-CN";
      setTexts([t("anc.off"), zh ? "开启" : "On"]);
      const name = input.closest(".effect-tile")?.querySelector(".effect-name")?.textContent;
      if (name) setGroupLabel(name);
      current = { checked: input.checked, disabled: input.disabled };
      setState(current);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(input, { attributes: true, attributeFilter: ["disabled"] });
    input.addEventListener("change", sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    const timer = window.setInterval(() => {
      if (input.checked !== current.checked || input.disabled !== current.disabled) sync();
    }, 600);
    return () => {
      observer.disconnect();
      input.removeEventListener("change", sync);
      window.clearInterval(timer);
    };
  }, [inputId]);

  return (
    <div className="glass-scope glass-effect-switch shrink-0" data-disabled={state.disabled || undefined}>
      <GlassTabs
        aria-label={groupLabel}
        size="md"
        value={state.checked ? "1" : "0"}
        options={[
          { value: "0", label: texts[0] },
          { value: "1", label: texts[1] },
        ]}
        onValueChange={(next) => {
          const input = document.getElementById(inputId) as HTMLInputElement | null;
          if (!input || input.disabled) return;
          const targetChecked = next === "1";
          setState((prev) => ({ ...prev, checked: targetChecked }));
          if (input.checked !== targetChecked) input.click();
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
