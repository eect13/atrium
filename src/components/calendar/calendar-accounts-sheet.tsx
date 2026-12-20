"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Eye, EyeOff, FileUp, FolderSearch, Lock, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@/components/ui/button";
import { ConfirmRow } from "@/components/ui/confirm-row";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { GoogleSignInButton } from "@/components/calendar/google-button";
import { CAT_PALETTE, catFgToken, catToken } from "@/lib/calendar/event-cats";
import { fmtTime } from "@/lib/core/format";
import { onExternalAnchorClick } from "@/lib/core/http";
import { fetchIcsUrl } from "@/lib/feed/feeds";
import { parseICSAsync } from "@/lib/calendar/parse-ics-async";
import { useAtrium } from "@/lib/state/store";
import { calendarColourOf, isWritableRole } from "@/lib/calendar/source";
import { autoDetectGoogleOAuthJson } from "@/lib/calendar/google-oauth-json";
import { LEGACY_ICS, maskIcsUrl, type IcsSourceMeta } from "@/lib/calendar/ics-source";
import {
  addIcsSource,
  cancelConnect,
  refreshStatus,
  connectGoogle,
  discardPending,
  disconnectGoogle,
  hasGoogleClientConfig,
  icsSourcesWithLegacy,
  parseGoogleOAuthJson,
  refreshIcsSource,
  removeIcsSource,
  setCalendarColour,
  setGoogleOAuthConfig,
  syncNow,
  toggleGoogleCalendar,
  updateIcsSource,
  useCalAccounts,
  type Banner,
} from "@/lib/calendar/accounts";
import type { GCalDesk } from "@/lib/core/types";
import { cn } from "@/lib/core/utils";
import { features } from "@/lib/core/features";
import { importCalendarFile } from "@/lib/calendar/ics-import";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cn("inline-block size-4 animate-spin rounded-full border-2 border-[var(--color-input)] border-t-foreground", className)} />;
}

// labelledBy: name the section from an existing visible heading instead of rendering its own h3 (Card 237 N1).
function Section({ title, hint, labelledBy, children }: { title: string; hint?: string; labelledBy?: string; children: ReactNode }) {
  return (
    <section className="border-t border-border py-4 first:border-t-0 first:pt-0" aria-labelledby={labelledBy}>
      {labelledBy ? null : <h3 className="text-sm font-semibold">{title}</h3>}
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/**
 * Card 164 §6 + Card 168 B3. Disconnected/expired keep Google events visible, read-only, "as of"
 * the last sync; queued changes are kept until the user reconnects or discards them (confirmed).
 */
export function SyncBanner({ kind, at, pending = 0, onRetry, onSignIn, onAllow }: { kind: Exclude<Banner, null>; at: string; pending?: number; onRetry: () => void; onSignIn: () => void; onAllow: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const waiting = pending ? ` ${pending} change${pending === 1 ? " is" : "s are"} waiting and will sync after you reconnect.` : "";
  const copy: Record<Exclude<Banner, null>, [string, string]> = {
    failed: ["Couldn't sync with Google", "Your changes are saved here and will sync when it works."],
    expired: ["Google sign-in expired", `Calendars show as of ${at} and can't be edited. Sign in again to keep syncing.${waiting}`],
    disconnected: ["Google disconnected", `Calendars show as of ${at} and can't be edited.${waiting}`],
    offline: ["You're offline", `Showing calendars as of ${at}. Edits sync when you're back online.`],
    partial: ["Atrium can see your calendars but not change them", "Two-way sync needs permission to edit. Google asks once."],
  };
  const [title, body] = copy[kind];
  const alert = kind === "failed" || kind === "expired" || kind === "disconnected";
  const paused = kind === "expired" || kind === "disconnected";
  return (
    <div role={alert ? "alert" : "status"} className={cn("mb-3 rounded-2xl bg-muted p-3", alert && "shadow-[inset_3px_0_0_var(--color-destructive)]")}>
      <p className={cn("text-sm font-semibold", alert && "text-destructive")}>{title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{body}</p>
      {kind === "failed" ? (
        <Button variant="outline" className="mt-2 h-11" onClick={onRetry}>
          Retry
        </Button>
      ) : paused ? (
        confirming ? (
          <ConfirmRow
            className="mt-2"
            subject={`${pending} queued change${pending === 1 ? "" : "s"}`}
            verb="Discard"
            detail="They won't reach Google. Events go back to how Google has them after you reconnect."
            triggerId="discard-pending"
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              setConfirming(false);
              discardPending();
              toast("Changes discarded");
            }}
          />
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            <GoogleSignInButton label={kind === "disconnected" ? "Reconnect with Google" : "Sign in with Google"} onClick={onSignIn} />
            {pending ? (
              <Button variant="outline" className="h-11" data-confirm-trigger="discard-pending" onClick={() => setConfirming(true)}>
                Discard changes
              </Button>
            ) : null}
          </div>
        )
      ) : kind === "partial" ? (
        <Button className="mt-2 h-11" onClick={onAllow}>
          Allow editing
        </Button>
      ) : null}
    </div>
  );
}

/** Local-only Google Desktop OAuth Client ID setup (zero Vercel/Postgres server required). */
function GoogleOAuthSetup({ forceOpen = false, onReady }: { forceOpen?: boolean; onReady?: () => void }) {
  const clientId = useCalAccounts((s) => s.googleClientId);
  const clientSecret = useCalAccounts((s) => s.googleClientSecret);
  const hasBuiltIn = useCalAccounts((s) => Boolean(s.status && "hasBuiltInClient" in s.status && (s.status as { hasBuiltInClient?: boolean }).hasBuiltInClient));
  const configured = hasGoogleClientConfig();
  const [open, setOpen] = useState(!configured || forceOpen);
  const [draftId, setDraftId] = useState(clientId);
  const [draftSecret, setDraftSecret] = useState(clientSecret);
  const [dragging, setDragging] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const jsonFile = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  useEffect(() => {
    setDraftId(clientId);
    setDraftSecret(clientSecret);
  }, [clientId, clientSecret]);

  async function importJson(file: File) {
    try {
      const { clientId: id, clientSecret: secret } = parseGoogleOAuthJson(await file.text());
      setGoogleOAuthConfig(id, secret);
      setDraftId(id);
      setDraftSecret(secret);
      setOpen(false);
      toast("Google OAuth client imported — ready to sign in");
      onReady?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read Google OAuth JSON");
    }
  }

  async function runAutoDetect() {
    setDetecting(true);
    try {
      const hit = await autoDetectGoogleOAuthJson();
      if (!hit.found) {
        toast("No client_secret*.json or google-oauth.json found in Atrium, ~/.atrium, or Downloads.");
        return;
      }
      await refreshStatus();
      setOpen(false);
      toast(`Auto-imported ${hit.fileName ?? "Google OAuth JSON"} — ready to sign in`);
      onReady?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not scan for Google OAuth JSON");
    } finally {
      setDetecting(false);
    }
  }

  return (
    <div
      className={cn(
        "mt-3 rounded-xl border bg-muted/50 p-3 transition-colors",
        dragging ? "border-foreground bg-muted" : "border-border/80",
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void importJson(f);
      }}
    >
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-xs font-medium text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          {configured
            ? hasBuiltIn && !clientId
              ? "Auto-detected Google OAuth client ready"
              : "Google OAuth app configured"
            : "Quick setup · Auto-import or drop Google OAuth JSON"}
        </span>
        <span className="shrink-0 text-muted-foreground">{open ? "Hide" : "Configure"}</span>
      </button>
      {open ? (
        <div className="mt-2 space-y-3">
          <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
            <li>
              Open{" "}
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onExternalAnchorClick}
                className="inline-flex items-center gap-0.5 text-foreground underline underline-offset-2"
              >
                Google Cloud Credentials
                <ExternalLink className="size-3" aria-hidden />
              </a>{" "}
              (with Google Calendar API enabled — free, no billing).
            </li>
            <li>
              Create an <strong>OAuth client ID</strong> of type <strong>Desktop app</strong> and download its JSON file.
            </li>
            <li>
              Click <strong>Auto-detect JSON</strong> (scans Downloads &amp; Atrium folder), or drag &amp; drop the JSON file here.
            </li>
          </ol>

          <input
            ref={jsonFile}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void importJson(f);
            }}
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button type="button" variant="outline" className="h-11 w-full justify-center gap-2" disabled={detecting} onClick={() => void runAutoDetect()}>
              <FolderSearch className="size-4" aria-hidden />
              {detecting ? "Scanning…" : "Auto-detect JSON"}
            </Button>
            <Button type="button" variant="outline" className="h-11 w-full justify-center gap-2" onClick={() => jsonFile.current?.click()}>
              <FileUp className="size-4" aria-hidden />
              Import JSON…
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Only want read-only Google Calendar with <strong>zero API setup</strong>? Paste your Google Calendar’s private iCal address under <strong>Other calendars</strong> below.
          </p>

          <form
            className="space-y-2 border-t border-border/70 pt-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              const id = draftId.trim();
              if (id && !/\.apps\.googleusercontent\.com$/i.test(id)) {
                toast("Client ID should end in .apps.googleusercontent.com");
                return;
              }
              setGoogleOAuthConfig(id, draftSecret);
              toast(id ? "Google OAuth settings saved" : "Google OAuth settings cleared");
              if (id) {
                setOpen(false);
                onReady?.();
              }
            }}
          >
            <Input
              value={draftId}
              onChange={(e) => setDraftId(e.target.value)}
              placeholder="xxxx.apps.googleusercontent.com"
              aria-label="Google OAuth Client ID"
              className="h-11 font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />
            <Input
              type="password"
              value={draftSecret}
              onChange={(e) => setDraftSecret(e.target.value)}
              placeholder="Client secret (required by Google Desktop OAuth clients)"
              aria-label="Google OAuth Client Secret"
              className="h-11 font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="outline" className="h-11">
                Save OAuth settings
              </Button>
              {clientId ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 text-muted-foreground"
                  onClick={() => {
                    setGoogleOAuthConfig("", "");
                    setDraftId("");
                    setDraftSecret("");
                    toast("Saved OAuth settings cleared");
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function GoogleSecurityNote() {
  return (
    <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-muted/60 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
      <span>
        Direct OAuth 2.0 PKCE over <code className="font-mono">127.0.0.1</code> — zero cloud relay. Refresh tokens are sealed in Windows DPAPI / Android Keystore and never enter browser storage.
      </span>
    </p>
  );
}

/** Card 168 ICS copy: a saved secret address is masked unless the user asks. */
function SecretAddress({ url }: { url: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="mt-1 flex min-h-11 items-center gap-1 rounded-md bg-muted pl-2">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={shown ? url : undefined}>
        {shown ? url : maskIcsUrl(url)}
      </code>
      <Button type="button" variant="ghost" className="h-11 px-3 text-xs" aria-pressed={shown} onClick={() => setShown((v) => !v)}>
        {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        {shown ? "Hide" : "Show"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="h-11 px-3 text-xs"
        onClick={() =>
          void navigator.clipboard?.writeText(url).then(
            () => toast("Address copied"),
            () => toast("Couldn't copy"),
          )
        }
      >
        <Copy className="size-4" aria-hidden />
        Copy
      </Button>
    </div>
  );
}

function ColourPicker({ name, value, onChange }: { name: string; value: string; onChange: (key: string) => void }) {
  return (
    <div role="radiogroup" aria-label={`Colour for ${name}`} className="flex flex-wrap">
      {CAT_PALETTE.map((p) => (
        <button
          key={p.key}
          type="button"
          role="radio"
          aria-checked={value === p.key}
          aria-label={p.name}
          className={cn("inline-flex size-11 items-center justify-center rounded-full", FOCUS)}
          onClick={() => onChange(p.key)}
        >
          <span
            aria-hidden
            className={cn("inline-flex size-6 items-center justify-center rounded-full", value === p.key ? "shadow-[0_0_0_2px_var(--color-card),0_0_0_4px_var(--color-foreground)]" : "ring-1 ring-[var(--color-input)]")}
            style={{ background: catToken(p.key) }}
          >
            {value === p.key ? <Check className="size-3.5" style={{ color: catFgToken(p.key) }} /> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

/** One 56px row shared by Google calendars and ICS sources. */
export function CalendarSourceRow({ name, colour, shown, readOnly, badge, meta, onShown, onColour, actions, extra }: { name: string; colour: string; shown: boolean; readOnly: boolean; badge?: string; meta: string; onShown: (on: boolean) => void; onColour: (key: string) => void; actions?: ReactNode; extra?: ReactNode }) {
  const [picking, setPicking] = useState(false);
  return (
    <li className="py-1">
      <div className="flex min-h-14 items-center gap-1">
        <button type="button" aria-label={`Colour for ${name}`} aria-expanded={picking} className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-full", FOCUS)} onClick={() => setPicking((v) => !v)}>
          <span aria-hidden className="size-5 rounded-full ring-1 ring-[var(--color-input)]" style={{ background: catToken(colour) }} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {readOnly ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-muted px-1.5 py-px text-foreground ring-1 ring-[var(--color-input)]">
                <Lock className="size-3" aria-hidden />
                {badge ?? "Read-only"}
              </span>
            ) : null}
            <span className="truncate">{meta}</span>
          </p>
        </div>
        {actions}
        <span className="inline-flex size-11 shrink-0 items-center justify-center">
          <Switch checked={shown} onCheckedChange={(v) => onShown(v === true)} aria-label={`Show ${name}`} />
        </span>
      </div>
      {extra}
      {picking ? <ColourPicker name={name} value={colour} onChange={(k) => { onColour(k); setPicking(false); }} /> : null}
    </li>
  );
}

function googleMeta(c: GCalDesk, canEdit: boolean) {
  if (!canEdit) return { readOnly: true, meta: "Edit access not granted" };
  if (c.accessRole === "owner") return { readOnly: false, meta: "Owner · two-way" };
  if (c.accessRole === "writer") return { readOnly: false, meta: "Can edit · two-way" };
  if (/#contacts@group\.v\.calendar\.google\.com$/.test(c.id) || /birthday/i.test(c.label)) return { readOnly: true, meta: "From Google Contacts" };
  if (/#holiday@group\.v\.calendar\.google\.com$/.test(c.id)) return { readOnly: true, meta: "Public" };
  return { readOnly: true, meta: "View only" };
}


export function CalendarAccountsSheet({ open, onOpenChange, focusAddress = false }: { open: boolean; onOpenChange: (open: boolean) => void; focusAddress?: boolean }) {
  const acc = useCalAccounts();
  // Card 235 (Form 234): Google off → this is the "Calendars" sheet (iCal addresses + ICS files only).
  const g = features.googleCalendar;
  const titleId = useId();
  const AddrHeading = g ? "h4" : "h3";
  const address = useRef<HTMLInputElement | null>(null);
  const { gcalCals, gcalOff, events } = useAtrium(useShallow((s) => ({ gcalCals: s.gcalCals, gcalOff: s.gcalOff, events: s.events })));
  const [confirm, setConfirm] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [setupPrompt, setSetupPrompt] = useState(false);
  const file = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (open && g) void refreshStatus();
  }, [open, g]);
  const status = acc.status;
  // B3: a server "disconnected" keeps the account (and its events) visible with the banner.
  const connected = Boolean(acc.email);
  const at = acc.lastSync ? fmtTime(acc.lastSync) : "—";
  const banner: Banner = connected ? (acc.banner ?? (!acc.canEdit && status?.state === "connected" ? "partial" : null)) : null;
  const statusLine = !connected
    ? ""
    : acc.syncing
      ? "Syncing…"
      : banner === "failed"
        ? `Sync paused · Last synced ${at}`
        : banner === "offline"
          ? `Offline · Last synced ${at}`
          : banner === "expired"
            ? `Sign-in expired · Last synced ${at}`
            : banner === "disconnected"
              ? `Disconnected · Last synced ${at}`
            : !acc.canEdit
              ? `Read-only sync · Last synced ${at}`
              : `Two-way sync · Last synced ${at}`;
  const sources = icsSourcesWithLegacy(events, acc.icsSources);

  async function signIn(hint?: string) {
    if (!hasGoogleClientConfig()) {
      setSetupPrompt(true);
      toast("Import your Google OAuth JSON or enter your Client ID below first.");
      return;
    }
    try {
      await connectGoogle({ loginHint: hint });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't start Google sign-in");
    }
  }

  async function subscribe() {
    const u = url.trim();
    if (!u) return;
    setBusy("subscribe");
    try {
      const evs = await parseICSAsync(await fetchIcsUrl({ data: { url: u } }));
      let name = u;
      try {
        name = new URL(u).hostname.replace(/^www\./, "");
      } catch {
        /* keep raw */
      }
      const n = addIcsSource({ kind: "ical", name, url: u, refreshedAt: new Date().toISOString(), shown: true }, evs);
      toast(n ? `Imported ${n} event${n === 1 ? "" : "s"}` : "Already up to date");
      setUrl("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not fetch calendar");
    } finally {
      setBusy(null);
    }
  }

  const importFile = importCalendarFile;

  async function refresh(s: IcsSourceMeta) {
    if (!s.url) return;
    setBusy(s.id);
    try {
      refreshIcsSource(s.id, await parseICSAsync(await fetchIcsUrl({ data: { url: s.url } })));
      toast("Refreshed");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not fetch calendar");
    } finally {
      setBusy(null);
    }
  }

  const unconfigured = status?.state === "unconfigured";
  const unreachable = status?.state === "unreachable" && !connected;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full p-0 sm:w-[520px]"
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          if (!focusAddress) return;
          e.preventDefault();
          address.current?.focus();
        }}
      >
        <div className="flex h-16 items-center border-b border-border px-5 pr-14">
          <SheetTitle className="text-[18px] font-semibold">{g ? "Calendar accounts" : <span id={titleId}>Calendars</span>}</SheetTitle>
        </div>
        <div className="px-5 py-4">
          {g ? (
          <Section title="Google">
            {banner ? <SyncBanner kind={banner} at={at} pending={acc.pending.length} onRetry={() => void syncNow()} onSignIn={() => void signIn(acc.email ?? undefined)} onAllow={() => void signIn(acc.email ?? undefined)} /> : null}
            {connected ? (
              <div>
                <div className="flex items-center gap-3">
                  <span aria-hidden className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold" style={{ background: catToken("work"), color: catFgToken("work") }}>
                    {(acc.email ?? "?").charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold">{acc.email}</p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span aria-hidden className={cn("size-2 rounded-full", banner === "failed" || banner === "expired" || banner === "disconnected" ? "bg-destructive" : "bg-ok")} />
                      {statusLine}
                    </p>
                  </div>
                </div>
                {confirm === "google" ? (
                  <ConfirmRow
                    className="mt-3"
                    subject={acc.email ?? "this account"}
                    verb="Disconnect"
                    detail={acc.pending.length ? `Its calendars leave Atrium and ${acc.pending.length} unsynced change${acc.pending.length === 1 ? "" : "s"} are discarded. Nothing is deleted in Google.` : "Its calendars leave Atrium. Nothing is deleted in Google."}
                    triggerId="google-disconnect"
                    onCancel={() => setConfirm(null)}
                    onConfirm={() => {
                      setConfirm(null);
                      void disconnectGoogle().then(() => toast("Disconnected"));
                    }}
                  />
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button variant="outline" className="h-11" disabled={acc.syncing || banner === "disconnected" || banner === "expired"} onClick={() => void syncNow()}>
                      {acc.syncing ? <Spinner /> : null}
                      Sync now
                    </Button>
                    <Button variant="outline" className="h-11" data-confirm-trigger="google-disconnect" onClick={() => setConfirm("google")}>
                      Disconnect
                    </Button>
                  </div>
                )}
                <GoogleSecurityNote />
              </div>
            ) : acc.connecting ? (
              <div className="flex items-center gap-3 rounded-2xl bg-muted p-3" role="status">
                <Spinner className="size-5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Waiting for Google…</p>
                  <p className="text-xs text-muted-foreground">Finish signing in in your browser — Atrium connects automatically.</p>
                </div>
                <Button variant="outline" className="h-11" onClick={cancelConnect}>
                  Cancel
                </Button>
              </div>
            ) : unconfigured ? (
              <div className="rounded-2xl bg-muted/60 p-3" role="status">
                <p className="text-sm font-medium">Sign in with Google directly from this device</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Import your Google Desktop OAuth JSON once (or set <code className="font-mono">.env.local</code> at build time) for 1-click sign-in.</p>
                <GoogleOAuthSetup />
                <GoogleSecurityNote />
              </div>
            ) : unreachable ? (
              <div className="rounded-2xl bg-muted p-3" role="status">
                <p className="text-sm font-medium">Could not reach Google</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Check your connection, then open this sheet again.</p>
              </div>
            ) : (
              <div>
                <p className="text-sm">See and edit your Google calendars directly from this device — no cloud relay.</p>
                <GoogleSignInButton className="mt-3" onClick={() => void signIn()} />
                <GoogleSecurityNote />
                <GoogleOAuthSetup forceOpen={setupPrompt} onReady={() => setSetupPrompt(false)} />
              </div>
            )}
          </Section>
          ) : null}
          {g && connected && gcalCals.length ? (
            <Section title="Google calendars" hint="Shown calendars appear in Calendar and the widget.">
              <ul>
                {gcalCals.map((c) => {
                  const m = googleMeta(c, acc.canEdit);
                  return (
                    <CalendarSourceRow
                      key={c.id}
                      name={c.primary ? (acc.email ?? c.label) : c.label}
                      colour={calendarColourOf(c.id, c.colour)}
                      shown={!gcalOff.includes(c.id)}
                      readOnly={m.readOnly || !isWritableRole(c.accessRole)}
                      meta={m.meta}
                      onShown={() => void toggleGoogleCalendar(c.id)}
                      onColour={(k) => setCalendarColour(c.id, k)}
                    />
                  );
                })}
              </ul>
            </Section>
          ) : null}
          <Section title={g ? "Other calendars" : "Calendars"} hint={g ? "Read-only. Edit these where they come from." : undefined} labelledBy={g ? undefined : titleId}>
            {sources.length ? (
              <ul>
                {sources.map((s) =>
                  confirm === s.id ? (
                    <li key={s.id} className="py-1">
                      <ConfirmRow
                        subject={s.name}
                        verb="Remove"
                        detail="Its events leave Calendar. You can import it again."
                        triggerId={`src-${s.id}`}
                        onCancel={() => setConfirm(null)}
                        onConfirm={() => {
                          removeIcsSource(s.id);
                          setConfirm(null);
                          toast("Removed");
                        }}
                      />
                    </li>
                  ) : (
                    <CalendarSourceRow
                      key={s.id}
                      extra={s.kind === "ical" && s.url ? <SecretAddress url={s.url} /> : undefined}
                      name={s.name}
                      colour={calendarColourOf(s.id, s.colour)}
                      shown={s.shown !== false}
                      readOnly
                      badge={s.kind === "ical" ? "Read-only · Secret address" : "Read-only · ICS"}
                      meta={s.kind === "ical" && s.refreshedAt ? `Refreshed ${fmtTime(s.refreshedAt)}` : s.importedAt ? `Imported ${new Date(s.importedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : s.id === LEGACY_ICS ? "Imported before accounts" : ""}
                      onShown={(on) => updateIcsSource(s.id, { shown: on })}
                      onColour={(k) => updateIcsSource(s.id, { colour: k })}
                      actions={
                        <>
                          {s.kind === "ical" && s.url ? (
                            <button type="button" aria-label={`Refresh ${s.name}`} className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)} onClick={() => void refresh(s)}>
                              {busy === s.id ? <Spinner /> : <RefreshCw className="size-4" aria-hidden />}
                            </button>
                          ) : null}
                          <button type="button" data-confirm-trigger={`src-${s.id}`} aria-label={`Remove ${s.name}`} className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-destructive", FOCUS)} onClick={() => setConfirm(s.id)}>
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        </>
                      }
                    />
                  ),
                )}
              </ul>
            ) : null}
            {/* Card 237 N1: off has no list h3, so this sub-heading steps up a level (same look) to keep h2 → h3 order. */}
            <AddrHeading className="mt-3 text-xs font-medium text-muted-foreground">Add a calendar by address</AddrHeading>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input ref={address} className="h-11" type="password" autoComplete="off" spellCheck={false} placeholder="Paste a private secret address (.ics)" aria-label="Private secret address" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void subscribe()} />
              <div className="flex gap-2">
                <Button variant="secondary" className="h-11 flex-1" disabled={busy === "subscribe"} onClick={() => void subscribe()}>
                  Subscribe
                </Button>
                <Button variant="outline" className="h-11 flex-1" onClick={() => file.current?.click()}>
                  {g ? "Import ICS" : "Import calendar…"}
                </Button>
              </div>
              <input
                ref={file}
                type="file"
                accept=".ics,text/calendar"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importFile(f);
                  e.target.value = "";
                }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Treat it like a password: anyone with the address can see the calendar. Atrium keeps it on this device and never shows it in full unless you ask.</p>
          </Section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

