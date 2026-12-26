"use client";

/** Card 204: Options › Clock, Options › Widgets (and desktop widgets). One look for every widget. */
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OptionsSwitchRow } from "@/components/ui/options-switch-row";
import { Switch } from "@/components/ui/switch";
import { useAtrium } from "@/lib/state/store";
import { nativeWindows } from "@/lib/core/platform";
import { useFloatsAllowed } from "@/lib/core/use-platform";
import { LOOK_DEFAULTS, SYSTEM_POLL_OPTIONS, widgetLook, widgetOpts, type ClockStyle, type DeskNew, type DeskSnap, type NewsWidgetMode, type ShadowStyle, type SystemPollMs, type SystemWidgetMode } from "@/lib/state/widget-prefs";
import { UNLOCK_SHORTCUT, unlockAllNow, unlockShortcutOk } from "@/lib/desktop/desk-unlock";
import { useEffect, useState } from "react";
import { cn } from "@/lib/core/utils";

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-muted p-0.5">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          className={cn(
            "min-h-11 rounded-[calc(var(--radius-xl)-2px)] px-3.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === o.v ? "bg-background text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => onChange(o.v)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
      </span>
      {children}
    </div>
  );
}

export function ClockOptionsCard() {
  const prefs = useAtrium((s) => s.dashPrefs);
  const hour24 = useAtrium((s) => s.clockPrefs.hour24);
  const showTopBar = useAtrium((s) => s.clockPrefs.showTopBar !== false);
  const updateClock = useAtrium((s) => s.updateClock);
  const setLook = useAtrium((s) => s.setWidgetLook);
  const setOpt = useAtrium((s) => s.setWidgetOpt);
  const look = widgetLook(prefs);
  const clockOpts = widgetOpts(prefs, "clock");
  return (
    <Card id="opt-clock" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>Clock</CardTitle>
      </CardHeader>
      <CardContent className="divide-y divide-border">
        <Row title="Clock style" hint="Used by the Clock widget and its desk float.">
          <Segmented<ClockStyle> label="Clock style" value={look.clockStyle} options={[{ v: "digital", label: "Digital" }, { v: "analog", label: "Analog" }]} onChange={(clockStyle) => setLook({ clockStyle })} />
        </Row>
        <OptionsSwitchRow title="24-hour clock" hint="Use 24-hour time in the top bar, Clock widget, and Clock tab.">
          <Switch aria-label="24-hour clock" checked={hour24} onCheckedChange={(v) => updateClock((p) => ({ ...p, hour24: v }))} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Show clock in top bar" hint="Show the live time and city in the header bar. Turn off if you prefer the Clock card.">
          <Switch aria-label="Show clock in top bar" checked={showTopBar} onCheckedChange={(v) => updateClock((p) => ({ ...p, showTopBar: v }))} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Clock only" hint="Minimal centerpiece clock with no extra date or status labels.">
          <Switch aria-label="Clock only" checked={clockOpts.clockOnly} onCheckedChange={(v) => setOpt("clock", "clockOnly", v)} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Seconds" hint="Show seconds on the clock.">
          <Switch aria-label="Seconds" checked={clockOpts.seconds} onCheckedChange={(v) => setOpt("clock", "seconds", v)} />
        </OptionsSwitchRow>
      </CardContent>
    </Card>
  );
}

/** Card 212 (Form 209): quiet defaults for new desktop widgets + Unlock all. Desktop app only. */
function NewDesktopWidgets() {
  const prefs = useAtrium((s) => s.dashPrefs);
  const setLook = useAtrium((s) => s.setWidgetLook);
  const d = widgetLook(prefs).deskNew;
  const [shortcut, setShortcut] = useState<boolean | null>(null);
  useEffect(() => {
    void unlockShortcutOk().then(setShortcut);
  }, []);
  const sw = (key: keyof DeskNew, label: string) => (
    <label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <Switch aria-label={`New desktop widgets: ${label}`} checked={d[key]} onCheckedChange={(v) => setLook({ deskNew: { ...d, [key]: v } })} />
    </label>
  );
  return (
    <div className="pt-3" role="group" aria-label="New desktop widgets">
      <p className="pb-1 text-xs text-muted-foreground">New desktop widgets</p>
      {sw("lock", "Lock position")}
      {sw("behind", "Stay behind windows")}
      {sw("frame", "Frame")}
      <div className="flex min-h-11 items-center justify-between gap-4">
        <span className="text-[13px] text-muted-foreground">
          Unlock all · {shortcut === false ? "shortcut unavailable" : <kbd className="font-mono text-xs">{UNLOCK_SHORTCUT}</kbd>}
        </span>
        <button
          type="button"
          className="inline-flex min-h-11 items-center px-2 text-sm text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => void unlockAllNow(() => useAtrium.getState().unlockAllWindows())}
        >
          Unlock all
        </button>
      </div>
    </div>
  );
}

export function FeedWidgetOptionsCard() {
  const prefs = useAtrium((s) => s.dashPrefs);
  const setOpt = useAtrium((s) => s.setWidgetOpt);
  const newsOpts = widgetOpts(prefs, "news");
  return (
    <Card id="opt-feed-widget" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>Feed widget</CardTitle>
      </CardHeader>
      <CardContent className="divide-y divide-border">
        <Row title="Default view" hint="Choose what the Feed widget opens to on Dashboard and floats.">
          <Segmented<NewsWidgetMode>
            label="Feed widget default view"
            value={newsOpts.mode}
            options={[
              { v: "latest", label: "Latest" },
              { v: "topics", label: "Topics" },
              { v: "saved", label: "Saved" },
              { v: "digest", label: "Digest" },
            ]}
            onChange={(mode) => setOpt("news", "mode", mode)}
          />
        </Row>
        <OptionsSwitchRow title="Show categories" hint="Show topic/category eyebrow tags above headlines.">
          <Switch aria-label="Feed widget: Show categories" checked={newsOpts.categories} onCheckedChange={(v) => setOpt("news", "categories", v)} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Compact headlines" hint="Tighter single-line rows in the Feed widget.">
          <Switch aria-label="Feed widget: Compact headlines" checked={newsOpts.compact} onCheckedChange={(v) => setOpt("news", "compact", v)} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Quick save & hide" hint="Show hover buttons to pin, bookmark, or hide stories directly in the widget.">
          <Switch aria-label="Feed widget: Quick save and hide" checked={newsOpts.showActions} onCheckedChange={(v) => setOpt("news", "showActions", v)} />
        </OptionsSwitchRow>
      </CardContent>
    </Card>
  );
}

export function SystemWidgetOptionsCard() {
  const prefs = useAtrium((s) => s.dashPrefs);
  const setOpt = useAtrium((s) => s.setWidgetOpt);
  const sysOpts = widgetOpts(prefs, "system");
  return (
    <Card id="opt-system-widget" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>System widget</CardTitle>
      </CardHeader>
      <CardContent className="divide-y divide-border">
        <Row title="Default view" hint="Choose how CPU, GPU, memory, and storage render in the System widget.">
          <Segmented<SystemWidgetMode>
            label="System widget default view"
            value={sysOpts.mode}
            options={[
              { v: "overview", label: "Overview" },
              { v: "gauges", label: "Rings" },
              { v: "compact", label: "Compact" },
            ]}
            onChange={(mode) => setOpt("system", "mode", mode)}
          />
        </Row>
        <Row title="Refresh interval" hint="Shared live polling cadence across Dashboard, System tab, and floats.">
          <Segmented<`${SystemPollMs}`>
            label="System refresh interval"
            value={String(sysOpts.pollMs) as `${SystemPollMs}`}
            options={SYSTEM_POLL_OPTIONS.map((o) => ({ v: String(o.ms) as `${SystemPollMs}`, label: o.label }))}
            onChange={(v) => setOpt("system", "pollMs", Number(v) as SystemPollMs)}
          />
        </Row>
        <OptionsSwitchRow title="Live sparklines" hint="Show rolling load graphs inside the Overview mode.">
          <Switch aria-label="System widget: Live sparklines" checked={sysOpts.showSparks} onCheckedChange={(v) => setOpt("system", "showSparks", v)} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Show GPU" hint="Include GPU utilization, VRAM, and temperature when available.">
          <Switch aria-label="System widget: Show GPU" checked={sysOpts.showGpu} onCheckedChange={(v) => setOpt("system", "showGpu", v)} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Show disk" hint="Include primary drive or Android internal storage.">
          <Switch aria-label="System widget: Show disk" checked={sysOpts.showDisk} onCheckedChange={(v) => setOpt("system", "showDisk", v)} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Network & battery" hint="Show footer network throughput, cores, and battery.">
          <Switch aria-label="System widget: Network and battery" checked={sysOpts.showUptime} onCheckedChange={(v) => setOpt("system", "showUptime", v)} />
        </OptionsSwitchRow>
      </CardContent>
    </Card>
  );
}

export function WidgetsOptionsCard() {
  const prefs = useAtrium((s) => s.dashPrefs);
  const setLook = useAtrium((s) => s.setWidgetLook);
  // Floating opacity & snapping work on both desktop web floats and native desktop floats; OS window flags are native-only.
  const canFloat = useFloatsAllowed();
  const floats = nativeWindows();
  const look = widgetLook(prefs);
  return (
    <Card id="opt-widgets" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>Widgets</CardTitle>
      </CardHeader>
      <CardContent className="divide-y divide-border">
        <OptionsSwitchRow title="Compact widgets" hint="Tighter widget padding, compact typography, and shorter dashboard rows.">
          <Switch aria-label="Compact widgets" checked={look.compact} onCheckedChange={(compact) => setLook({ compact })} />
        </OptionsSwitchRow>
        <OptionsSwitchRow title="Widget shadow" hint="Soft elevation behind Dashboard cards and floating widgets.">
          <Switch
            aria-label="Widget shadow"
            checked={look.deskShadowOn}
            onCheckedChange={(deskShadowOn) =>
              setLook({
                deskShadowOn,
                ...(deskShadowOn && look.deskShadow === 0 ? { deskShadow: LOOK_DEFAULTS.deskShadow } : {}),
              })
            }
          />
        </OptionsSwitchRow>
        {look.deskShadowOn ? (
          <>
            <Row title="Shadow intensity" hint={`${look.deskShadow}% · default ${LOOK_DEFAULTS.deskShadow}%`}>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                aria-label="Shadow intensity"
                className="h-11 w-48 accent-foreground"
                value={look.deskShadow}
                onChange={(e) => setLook({ deskShadow: Number(e.target.value) })}
              />
            </Row>
            <Row title="Shadow style" hint="Soft: diffuse depth. Crisp: tighter edge contour.">
              <Segmented<ShadowStyle>
                label="Shadow style"
                value={look.deskShadowStyle}
                options={[
                  { v: "soft", label: "Soft" },
                  { v: "crisp", label: "Crisp" },
                ]}
                onChange={(deskShadowStyle) => setLook({ deskShadowStyle })}
              />
            </Row>
          </>
        ) : null}
        {canFloat ? (
          <>
            <Row title="Floating widget opacity" hint={`${look.deskOpacity}% · default ${LOOK_DEFAULTS.deskOpacity}%`}>
              <input
                type="range"
                min={40}
                max={100}
                step={2}
                aria-label="Desktop widget opacity"
                className="h-11 w-48 accent-foreground"
                value={look.deskOpacity}
                onChange={(e) => setLook({ deskOpacity: Number(e.target.value) })}
              />
            </Row>
            <Row title="Snap floating widgets" hint="Edges: subtle snap to screen & sibling widgets (hold Alt to bypass). Grid: 24px steps.">
              <Segmented<DeskSnap>
                label="Snap floating widgets"
                value={look.deskSnap}
                options={[
                  { v: "off", label: "Off" },
                  { v: "edges", label: "Edges" },
                  { v: "grid", label: "Grid" },
                ]}
                onChange={(deskSnap) => setLook({ deskSnap })}
              />
            </Row>
          </>
        ) : null}
        {floats ? (
          <>
            <OptionsSwitchRow title="Dim unfocused widgets" hint="Subtly fade desktop widgets when not focused, restoring on hover.">
              <Switch aria-label="Dim unfocused widgets" checked={look.deskDim} onCheckedChange={(deskDim) => setLook({ deskDim })} />
            </OptionsSwitchRow>
            <NewDesktopWidgets />
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
