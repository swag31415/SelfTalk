"use client";

import { ArrowDownToLine, ArrowLeft, FileUp, Trash2 } from "lucide-react";
import Link from "next/link";
import { InstallButton } from "@/components/install-button";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ChangeEvent, useEffect, useRef, useState } from "react";

type Account = {
  user?: { name?: string | null; email?: string | null; image?: string | null };
};

export default function SettingsPage() {
  const router = useRouter();
  const [importPreview, setImportPreview] = useState<{
    data: unknown;
    summary: {
      conversations: { added: number; skipped: number };
      messages: {
        added: number;
        skipped: number;
        unplaced: number;
        overLimit: number;
        deleted: number;
      };
      settingsRestored: boolean;
    };
  } | null>(null);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [format, setFormat] = useState("json");
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState<"export" | "import" | "delete" | null>(null);
  const [preferences, setPreferences] = useState({
    appearance: "system",
    mirrorFlip: true,
    hidePreviews: false,
  });
  useEffect(() => {
    void fetch("/api/preferences")
      .then((r) => r.json())
      .then((data) => {
        setPreferences(data);
        setPreferencesReady(true);
      })
      .catch(() => {
        setPreferencesReady(true);
      });
  }, []);
  async function preference(patch: Partial<typeof preferences>) {
    const before = preferences;
    setPreferences((previous) => ({ ...previous, ...patch }));
    const response = await fetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      setPreferences(before);
      say("Couldn’t save preferences.");
    }
  }
  useEffect(() => {
    document.documentElement.setAttribute(
      "data-appearance",
      preferences.appearance,
    );
  }, [preferences.appearance]);
  const [notice, setNotice] = useState("");
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetch("/api/auth/session", { credentials: "same-origin" })
      .then((response) => response.json())
      .then((session: Account | null) => {
        if (session?.user) setAccount(session);
        else router.replace("/");
      })
      .catch(() => setAccount(null));
  }, [router]);
  const say = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2800);
  };
  // Signed out or no longer invited: the journal page explains and offers sign-in.
  const checkAccess = (response: Response) => {
    if (response.status === 401 || response.status === 403) router.replace("/");
  };
  async function exportData() {
    setBusy("export");
    try {
      const response = await fetch(
        `/api/export?format=${format}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`,
        { credentials: "same-origin" },
      );
      checkAccess(response);
      if (!response.ok) throw new Error("Couldn’t export your data.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `selftalk-export.${format === "json" ? "json" : format === "markdown" ? "md" : "txt"}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      say(
        error instanceof Error ? error.message : "Couldn’t export your data.",
      );
    } finally {
      setBusy(null);
    }
  }
  async function importData(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("import");
    try {
      const data = JSON.parse(await file.text());
      const response = await fetch("/api/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      checkAccess(response);
      const summary = await response.json();
      if (!response.ok)
        throw Error(summary.error || "Couldn’t preview import.");
      setImportPreview({ data, summary });
    } catch (error) {
      say(error instanceof Error ? error.message : "Couldn’t preview import.");
    } finally {
      setBusy(null);
    }
  }
  async function confirmImport() {
    if (!importPreview) return;
    setBusy("import");
    try {
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(importPreview.data),
      });
      checkAccess(response);
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Couldn’t import chats.");
      setImportPreview(null);
      say(
        `${result.messages.added} messages imported, ${result.messages.skipped} already here.`,
      );
    } catch (error) {
      say(error instanceof Error ? error.message : "Couldn’t import chats.");
    } finally {
      setBusy(null);
    }
  }
  async function deleteAllData() {
    if (
      !window.confirm(
        "Delete all conversations, sides, messages, and preferences? This cannot be undone.",
      )
    )
      return;
    setBusy("delete");
    try {
      const response = await fetch("/api/data", {
        method: "DELETE",
        credentials: "same-origin",
      });
      checkAccess(response);
      if (!response.ok) throw new Error("Couldn’t delete your data.");
      say("All journal data was deleted.");
    } catch (error) {
      say(
        error instanceof Error ? error.message : "Couldn’t delete your data.",
      );
    } finally {
      setBusy(null);
    }
  }
  const user = account?.user;
  return (
    <main className="shell settings-shell">
      <section className="settings-card compact-settings">
        <header className="settings-title">
          <button aria-label="Back to journal" onClick={() => router.push("/")}>
            <ArrowLeft size={22} />
          </button>
          <h1>Settings</h1>
        </header>
        <div className="settings-account">
          <span>{(user?.name || "You").slice(0, 1)}</span>
          <div>
            <b>{user?.name || "Your Google account"}</b>
            <small>
              {user?.email
                ? user.email.slice(0, 1) + "•••@" + user.email.split("@")[1]
                : "Your private journal"}
            </small>
          </div>
          <button
            onClick={() =>
              void signOut({ callbackUrl: window.location.origin })
            }
          >
            Sign out
          </button>
        </div>
        <Link className="settings-action" href="/?sides=open">
          Your sides <small>Names and order →</small>
        </Link>
        <h2 className="settings-label">Look and feel</h2>
        <div
          className="appearance-options"
          role="radiogroup"
          aria-label="Appearance"
        >
          {[
            ["day", "Wall"],
            ["night", "Dusk"],
            ["system", "Match device"],
          ].map(([value, label]) => (
            <button
              disabled={!preferencesReady}
              role="radio"
              aria-checked={preferences.appearance === value}
              key={value}
              onClick={() => void preference({ appearance: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="preference-row">
          <span>
            <b>Animate side switches</b>
            <small>
              Your new side’s bird hops in when you switch. Off swaps it with no
              movement.
            </small>
          </span>
          <input
            disabled={!preferencesReady}
            type="checkbox"
            checked={preferences.mirrorFlip}
            onChange={(e) => void preference({ mirrorFlip: e.target.checked })}
          />
        </label>
        <label className="preference-row">
          <span>
            <b>Hide previews</b>
            <small>The conversation list shows titles only.</small>
          </span>
          <input
            type="checkbox"
            checked={preferences.hidePreviews}
            onChange={(e) =>
              void preference({ hidePreviews: e.target.checked })
            }
          />
        </label>
        <h2 className="settings-label">Your journal</h2>
        <label className="export-format">
          Download format
          <select
            disabled={!preferencesReady}
            aria-label="Download format"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            <option value="json">SelfTalk backup (JSON)</option>
            <option value="text">Readable text</option>
            <option value="markdown">Markdown</option>
          </select>
        </label>
        <button
          className="settings-action"
          aria-label="Export all data"
          disabled={busy !== null || !preferencesReady}
          onClick={() => void exportData()}
        >
          <ArrowDownToLine size={20} />
          <span>
            <b>Download a copy</b>
            <small>Readable text, or a file SelfTalk can bring back</small>
          </span>
        </button>
        <input
          ref={importInput}
          className="hidden"
          type="file"
          accept="application/json,.json"
          onChange={(e) => void importData(e)}
        />
        <button
          className="settings-action"
          aria-label="Import chats"
          disabled={busy !== null || !preferencesReady}
          onClick={() => importInput.current?.click()}
        >
          <FileUp size={20} />
          <span>
            <b>Bring in a copy</b>
            <small>See what will be added before anything changes</small>
          </span>
        </button>
        <InstallButton />
        <button
          className="settings-action danger"
          disabled={busy !== null || !preferencesReady}
          onClick={() => void deleteAllData()}
        >
          <Trash2 size={20} />
          Erase my journal…
        </button>
        {notice && (
          <p className="toast" role="status">
            {notice}
          </p>
        )}
      </section>
      {importPreview && (
        <div className="modal-backdrop">
          <section
            className="side-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-title"
          >
            <h2 id="import-title">Bring in a copy</h2>
            <p>
              {importPreview.summary.conversations.added} conversations and{" "}
              {importPreview.summary.messages.added} messages will be added.
            </p>
            <p>
              {importPreview.summary.messages.skipped} already here ·{" "}
              {importPreview.summary.messages.unplaced} unplaced ·{" "}
              {importPreview.summary.messages.overLimit} over the length limit ·{" "}
              {importPreview.summary.messages.deleted} deleted.
            </p>
            <p>
              {importPreview.summary.settingsRestored
                ? "Settings will be restored."
                : "Your settings will be kept."}
            </p>
            <button
              className="settings-action"
              disabled={busy !== null || !preferencesReady}
              onClick={() => void confirmImport()}
            >
              Import this copy
            </button>
            <button
              className="settings-action"
              disabled={busy !== null || !preferencesReady}
              onClick={() => setImportPreview(null)}
            >
              Cancel
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
