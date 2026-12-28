"use client";

import { OverflowMenu } from "@/components/ui/overflow-menu";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmRow, ConfirmTrigger } from "@/components/ui/confirm-row";
import { unfollowWithUndo } from "@/components/feed/unfollow-undo";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { OptionsSwitchRow } from "@/components/ui/options-switch-row";
import { uid } from "@/lib/core/format";
import { onExternalAnchorClick } from "@/lib/core/http";
import { storyAge, storyDesk, tagStory } from "@/lib/feed/headline";
import {
  DIGEST_FREQS,
  digestLabel,
  hostOf,
  toggleHide,
  toggleMute,
  togglePin,
  withHub,
  withInterest,
  withoutHub,
  patchHub,
  type DigestFreq,
  type DigestLine,
  type FeedPrefs,
  type FeedSummary,
  type HubItem,
  storyKey,
} from "@/lib/feed/feed";
import type { NewsItem } from "@/lib/core/types";
import {
  downloadHubItemMarkdown,
  downloadHubMarkdown,
  downloadHubPdf,
} from "@/lib/feed/hub-export";
import { Chip, FIELD_SELECT } from "../ui/chip";

type Update = (fn: (p: FeedPrefs) => FeedPrefs) => void;

const EYEBROW = "text-xs uppercase tracking-[0.08em] text-muted-foreground";
const CARD = "rounded-xl bg-card text-card-foreground shadow-[var(--shadow-border)]";

export function StoryTag({ tag }: { tag: string }) {
  return <span className={EYEBROW}>{tag}</span>;
}

export function SourceLine({ n, className }: { n: NewsItem; className?: string }) {
  const age = storyAge(n.date);
  const desk = storyDesk(n);
  return (
    <p className={className ?? "mt-2 text-xs text-muted-foreground"}>
      {n.src}
      {desk ? ` · ${desk}` : ""}
      {age ? ` · ${age}` : ""}
    </p>
  );
}

function partOfDay(time: string) {
  const h = Number(time.slice(0, 2));
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

/** B · digest hero — first block of the main column. */
export function DigestHero({
  lines,
  prefs,
  loading,
  onSettings,
}: {
  lines: DigestLine<NewsItem>[];
  prefs: FeedPrefs;
  loading: boolean;
  onSettings: () => void;
}) {
  const steer = prefs.interests.length
    ? "Lines drawn from interests you defined."
    : "Top lines from the sources you turned on. Add an interest to steer the digest.";
  const nowPart = partOfDay(`${String(new Date().getHours()).padStart(2, "0")}:00`);
  return (
    <section aria-labelledby="feed-digest" className={`${CARD} px-4 py-3.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <p className={EYEBROW}>Daily digest</p>
          <h3 id="feed-digest" className="font-display text-lg font-medium tracking-tight md:text-xl">
            {prefs.digestOn ? `Your ${nowPart} brief` : "Digest is off"}
          </h3>
        </div>
        <button
          type="button"
          onClick={onSettings}
          className="hit-area min-h-8 shrink-0 rounded-full bg-muted px-3 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Digest settings, ${digestLabel(prefs)}`}
        >
          {digestLabel(prefs)}
        </button>
      </div>
      {prefs.digestOn ? (
        <>
          <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">{steer}</p>
          {lines.length ? (
            <ol className="mt-2.5 grid gap-3 divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
              {lines.map((l, i) => (
                <li key={storyKey(l.story, i)} className="pt-2 first:pt-0 md:pt-0 md:pl-3 md:first:pl-0">
                  <a href={l.story.link} target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick} className="block">
                    <span className="line-clamp-2 text-sm font-medium leading-snug">
                      {i + 1}. {l.story.title}
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {l.label} · {l.story.src}
                      {storyAge(l.story.date) ? ` · ${storyAge(l.story.date)}` : ""}
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">{loading ? "Gathering lines…" : "Empty until sources are on."}</p>
          )}
        </>
      ) : (
        <Button className="mt-2.5" variant="outline" onClick={onSettings}>
          Digest settings
        </Button>
      )}
    </section>
  );
}

/** B · summary block — counted from what is in view. */
export function SummaryBlock({
  summary,
  interest,
  sourcesOn,
  stock,
}: {
  summary: FeedSummary;
  interest: string;
  sourcesOn: number;
  /** Ticker label when the interest resolved to a stock — stories are scoped to it. */
  stock?: string;
}) {
  return (
    <section
      aria-labelledby="feed-summary"
      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl bg-muted px-4 py-2.5"
    >
      <div className="min-w-0 flex-1 text-sm leading-snug">
        <span id="feed-summary" className={`${EYEBROW} mr-2`}>
          Summary{interest !== "All" ? ` · ${interest}` : ""}
          {stock ? ` · only stories about ${stock}` : ""}
        </span>
        <span>{summary.line}</span>
      </div>
      <p className="shrink-0 text-xs text-muted-foreground">
        Updated from {sourcesOn} {sourcesOn === 1 ? "source" : "sources"} you enabled
        {summary.newest && storyAge(summary.newest) ? ` · newest ${storyAge(summary.newest)}` : ""}
      </p>
    </section>
  );
}

function HubCard({
  item,
  update,
  compact,
}: {
  item: HubItem;
  update: Update;
  compact?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState(item.note ?? "");
  const root = useRef<HTMLElement | null>(null);
  useEffect(() => setNote(item.note ?? ""), [item.note, item.id]);
  useEffect(() => {
    if (!confirm) return;
    const ac = new AbortController();
    window.addEventListener(
      "pointerdown",
      (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("[data-overflow-menu]")) return;
        if (!root.current?.contains(target)) {
          setConfirm(false);
        }
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, [confirm]);

  function remove() {
    update((p) => withoutHub(p, item.id));
    toast(`Removed ${item.title}`);
    setConfirm(false);
    setMenu(false);
  }

  return (
    <article ref={root} className={`${CARD} relative p-3 ${compact ? "w-52 shrink-0" : ""}`}>
      <div className="flex items-start gap-2">
        <a href={item.url} target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick} className="min-w-0 grow">
          <p className="line-clamp-2 text-sm font-medium leading-snug">{item.title}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {item.src || hostOf(item.url)}
            {item.topic ? ` · ${item.topic}` : ""}
          </p>
        </a>
        <OverflowMenu
          label={`More for ${item.title}`}
          open={menu}
          onOpenChange={(v) => {
            setConfirm(false);
            setMenu(v);
          }}
          items={[
            {
              label: "Export",
              onSelect: () => {
                downloadHubItemMarkdown(item);
                toast("Exported .md");
              },
            },
            { label: "Remove", destructive: true, onSelect: () => setConfirm(true) },
          ]}
        />
      </div>
      {confirm ? (
        <ConfirmRow
          className="mt-2"
          subject={item.title}
          verb="Remove"
          detail="It leaves Saved. The story isn't deleted anywhere."
          onCancel={() => setConfirm(false)}
          onConfirm={remove}
        />
      ) : (
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => {
            const next = note.trim();
            if ((item.note ?? "") === next) return;
            update((p) => patchHub(p, item.id, { note: next }));
          }}
          placeholder="Optional note…"
          className="mt-2 min-h-[4.5rem] resize-y"
          aria-label={`Note for ${item.title}`}
        />
      )}
    </article>
  );
}

/** B · resource hub. `rail` = desktop 320px column; `strip` = phone horizontal scroller. */
export function Hub({ prefs, items, update, onAdd, layout, title = "Saved", hideTitle = false }: { prefs: FeedPrefs; items?: HubItem[]; update: Update; onAdd: () => void; layout: "rail" | "strip"; title?: string; hideTitle?: boolean }) {
  /** Feed › Saved passes the topic-filtered list; Export follows what is shown. */
  const hub = items ?? prefs.hub;

  const head = (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      {!hideTitle ? <h3 className={EYEBROW}>{title}</h3> : null}
      <div className="grow" />
      {hub.length ? (
        <OverflowMenu
          label="Export saved"
          icon="Export"
          triggerClassName="px-3 text-sm shadow-[var(--shadow-border)] hover:bg-muted"
          menuClassName="w-44"
          items={[
            { label: "Export .md", onSelect: () => (downloadHubMarkdown(hub), toast("Exported saved .md")) },
            { label: "Export PDF", onSelect: () => (downloadHubPdf(hub), toast("Exported saved PDF")) },
          ]}
        />
      ) : null}
      <Button variant="ghost" size="sm" className="min-h-11" aria-label="Add a link to Saved" onClick={onAdd}>
        + Add link
      </Button>
    </div>
  );

  if (!hub.length) {
    return (
      <section aria-label={title}>
        {head}
        <div className={`${CARD} p-4 text-sm text-muted-foreground`}>
          Nothing saved yet.
        </div>
      </section>
    );
  }
  return (
    <section aria-label={title}>
      {head}
      {layout === "rail" ? (
        <div className="space-y-3">
          {hub.map((h) => (
            <HubCard key={h.id} item={h} update={update} />
          ))}
        </div>
      ) : (
        <div className="scroll-auto -mx-3 flex gap-3 overflow-x-auto px-3 pb-1">
          {hub.map((h) => (
            <HubCard key={h.id} item={h} compact update={update} />
          ))}
        </div>
      )}
    </section>
  );
}

export function HubAddDialog({ open, setOpen, update }: { open: boolean; setOpen: (v: boolean) => void; update: Update }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const ok = /^https?:\/\/\S+\.\S+/i.test(url.trim());
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save a link</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok) return;
            update((p) => withHub(p, { id: uid(), url: url.trim(), title, at: new Date().toISOString() }));
            toast("Saved");
            setUrl("");
            setTitle("");
            setOpen(false);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="hub-url">Link, video, or doc URL</Label>
            <Input id="hub-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className="h-11" autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hub-title">Title (optional)</Label>
            <Input id="hub-title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-11" autoComplete="off" />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={!ok}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Card 195: a click on the Undo toast must not dismiss the dialog it belongs to. */
function keepForToast(e: { target: EventTarget | null; preventDefault: () => void }) {
  if (e.target instanceof Element && e.target.closest("[data-sonner-toaster]")) e.preventDefault();
}

export function InterestDialog({
  open,
  setOpen,
  prefs,
  update,
  suggestions,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  prefs: FeedPrefs;
  update: Update;
  suggestions: string[];
}) {
  const [draft, setDraft] = useState("");
  const yours = useRef<HTMLUListElement | null>(null);
  const add = (label: string) => {
    update((p) => withInterest(p, label));
    setDraft("");
  };
  function close(next: boolean) {
    setOpen(next);
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent onPointerDownOutside={keepForToast} onInteractOutside={keepForToast}>
        <DialogHeader>
          <DialogTitle>Interests</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Your own sub-tabs. A word or phrase matches titles, sources, and tags — separate alternatives with commas.
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add(draft);
            }}
          >
            <Input id="curate-follow-input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Interest name" className="h-11" aria-label="Interest name" autoComplete="off" />
            <Button type="submit" className="h-11" disabled={!draft.trim()}>
              Add
            </Button>
          </form>
          {suggestions.length ? (
            <div>
              <p className={`${EYEBROW} mb-2`}>From your stories</p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <Chip key={s} active={false} onClick={() => add(s)}>
                    + {s}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}
          <div>
            <p className={`${EYEBROW} mb-2`}>Yours</p>
            {prefs.interests.length ? (
              <ul ref={yours} className="space-y-2">
                {prefs.interests.map((i, n) => (
                  <li key={i} className="flex min-h-11 items-center justify-between gap-2 rounded-md border border-border px-2">
                    <span className="truncate text-sm">{i}</span>
                    {/* Form 194 G6: unfollow at once with Undo (nothing is destroyed), same as Options. */}
                    <ConfirmTrigger id={i} label={`Unfollow ${i}`} onClick={() => unfollowWithUndo({ update, label: i, index: n, list: yours.current, fallback: () => document.getElementById("curate-follow-input") })} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">None yet — All shows every story.</p>
            )}
          </div>
          <div className="border-t border-border pt-3">
            <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
              <span>Daily digest hero</span>
              <Switch checked={prefs.digestOn} onCheckedChange={(v) => update((p) => ({ ...p, digestOn: v }))} />
            </label>
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="outline" className="h-11" onClick={() => close(false)}>
              Done
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DigestDialog({ open, setOpen, prefs, update }: { open: boolean; setOpen: (v: boolean) => void; prefs: FeedPrefs; update: Update }) {
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Digest</DialogTitle>
        </DialogHeader>
        <DigestFields prefs={prefs} update={update} />
      </DialogContent>
    </Dialog>
  );
}

/** Shared by the Feed Digest hook and the Options › Feed card. FM OptionsSwitchRow look. */
export function DigestFields({ prefs, update }: { prefs: FeedPrefs; update: Update }) {
  return (
    <div className="space-y-1">
      <OptionsSwitchRow
        title="Daily digest hero"
        hint="Show a short daily brief above your stories."
      >
        <Switch
          checked={prefs.digestOn}
          onCheckedChange={(v) => update((p) => ({ ...p, digestOn: v }))}
          aria-label="Daily digest hero"
        />
      </OptionsSwitchRow>
      {prefs.digestOn ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="digest-time">Digest time</Label>
            <Input
              id="digest-time"
              type="time"
              value={prefs.digestTime}
              onChange={(e) => update((p) => ({ ...p, digestTime: e.target.value }))}
              className="h-11"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="digest-freq">Frequency</Label>
            <select
              id="digest-freq"
              className={FIELD_SELECT}
              value={prefs.digestFreq}
              onChange={(e) => update((p) => ({ ...p, digestFreq: e.target.value as DigestFreq }))}
              aria-label="Frequency"
            >
              {DIGEST_FREQS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CurateDialog({
  open,
  setOpen,
  prefs,
  update,
  stories,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  prefs: FeedPrefs;
  update: Update;
  stories: NewsItem[];
}) {
  const sources = useMemo(
    () => (open ? [...new Set(stories.map((s) => s.src).filter(Boolean))].sort((a, b) => a.localeCompare(b)) : []),
    [open, stories],
  );
  const pinned = useMemo(() => (open ? new Set(prefs.pinned) : new Set<string>()), [open, prefs.pinned]);
  const inHub = useMemo(() => (open ? new Set(prefs.hub.map((h) => h.url)) : new Set<string>()), [open, prefs.hub]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Curate</DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          <div>
            <p className={`${EYEBROW} mb-2`}>Stories in view</p>
            {stories.length ? (
              <ul className="divide-y divide-border">
                {stories.slice(0, 12).map((s, i) => (
                  <li key={storyKey(s, i)} className="py-2">
                    <p className="line-clamp-2 text-sm leading-snug">{s.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {tagStory(s)} · {s.src}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Button variant="ghost" size="sm" className="min-h-11" aria-pressed={pinned.has(s.link)} onClick={() => update((p) => togglePin(p, s.link))}>
                        {pinned.has(s.link) ? "Unpin" : "Pin"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-11"
                        onClick={() => {
                          update((p) => toggleHide(p, s.link));
                          toast("Hidden");
                        }}
                      >
                        Hide
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-11"
                        disabled={inHub.has(s.link)}
                        onClick={() => {
                          update((p) => withHub(p, { id: uid(), url: s.link, title: s.title, src: s.src, at: new Date().toISOString(), match: s }));
                          toast("Saved");
                        }}
                      >
                        {inHub.has(s.link) ? "Saved" : "Save"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No stories in view.</p>
            )}
          </div>
          <div>
            <p className={`${EYEBROW} mb-2`}>Mute a source</p>
            <div className="flex flex-wrap gap-2">
              {[...new Set([...sources, ...prefs.muted])].map((src) => {
                const muted = prefs.muted.some((m) => m.toLowerCase() === src.toLowerCase());
                return (
                  <Chip key={src} active={muted} onClick={() => update((p) => toggleMute(p, src))}>
                    {muted ? `Muted · ${src}` : src}
                  </Chip>
                );
              })}
              {!sources.length && !prefs.muted.length ? <p className="text-sm text-muted-foreground">No sources in view.</p> : null}
            </div>
          </div>
          {prefs.hidden.length || prefs.pinned.length ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {prefs.pinned.length} pinned · {prefs.hidden.length} hidden
              </span>
              <Button variant="outline" size="sm" className="min-h-11" onClick={() => update((p) => ({ ...p, hidden: [], pinned: [] }))}>
                Reset pins and hidden
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
