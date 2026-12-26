"use client";

import {
  ArrowDownToLine,
  ArrowLeft,
  FileUp,
  LogOut,
  Trash2,
} from "lucide-react";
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
      .then(setPreferences)
      .catch(() => {});
  }, []);
  async function preference(patch: Partial<typeof preferences>) {
    const response = await fetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      const next = { ...preferences, ...patch };
      setPreferences(next);
    } else say("Couldn’t save preferences.");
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
      const preview = await fetch("/api/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const summary = await preview.json();
      if (!preview.ok)
        throw new Error(summary.error || "Couldn’t preview import.");
      if (
        !window.confirm(
          `Import ${summary.conversations.added} conversations and ${summary.messages.added} messages? ${summary.messages.skipped} already here; ${summary.messages.unplaced} unplaced; ${summary.messages.overLimit} over the limit; ${summary.messages.deleted} deleted. ${summary.settingsRestored ? "Settings will be restored." : "Your settings will be kept."}`,
        )
      )
        return;
      const response = await fetch("/api/import", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      checkAccess(response);
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(result.error || "Couldn’t import chats.");
      const { added, skipped, unplaced } = result.messages;
      say(
        `${added} messages imported${skipped ? `, ${skipped} already here` : ""}${unplaced ? `, ${unplaced} couldn’t be placed` : ""}.`,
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
      <header className="appbar">
        <div className="brand">
          Self<span>Talk</span>
          <small>settings</small>
        </div>
        <button
          className="quiet-button settings-back"
          aria-label="Back to journal"
          onClick={() => router.push("/")}
        >
          <ArrowLeft size={18} />
          <span>Back to journal</span>
        </button>
      </header>
      <section className="settings-card">
        <h1>Settings</h1>
        <p>Keep your private journal simple and yours.</p>
        <div className="settings-account">
          {user?.image ? (
            <img src={user.image} alt="Signed-in account" />
          ) : (
            <span>
              {(user?.name || user?.email || "You").slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <b>{user?.name || "Your Google account"}</b>
            <small>{user?.email || "Loading account…"}</small>
          </div>
        </div>
        <Link className="settings-action" href="/?sides=open">
          Your sides · names and order
        </Link>
        <section className="data-controls">
          <h2>Look and feel</h2>
          <label>
            Wall or Dusk{" "}
            <select
              value={preferences.appearance}
              onChange={(e) => void preference({ appearance: e.target.value })}
            >
              <option value="day">Wall</option>
              <option value="night">Dusk</option>
              <option value="system">Match device</option>
            </select>
          </label>
          <label className="settings-action">
            <input
              type="checkbox"
              checked={preferences.mirrorFlip}
              onChange={(e) =>
                void preference({ mirrorFlip: e.target.checked })
              }
            />
            Animate side switches
          </label>
          <label className="settings-action">
            <input
              type="checkbox"
              checked={preferences.hidePreviews}
              onChange={(e) =>
                void preference({ hidePreviews: e.target.checked })
              }
            />
            Hide previews
          </label>
        </section>
        <section className="data-controls">
          <h2>Your journal</h2>
          <label>
            Download format
            <select
              aria-label="Download format"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              <option value="json">SelfTalk backup (JSON)</option>
              <option value="text">Readable text</option>
              <option value="markdown">Markdown</option>
            </select>
          </label>
          <p>
            Download a backup, add chats from a SelfTalk export, or permanently
            clear this journal.
          </p>
          <button
            className="settings-action"
            disabled={busy !== null}
            onClick={() => void exportData()}
          >
            <ArrowDownToLine size={18} />{" "}
            {busy === "export" ? "Exporting…" : "Export all data"}
          </button>
          <input
            ref={importInput}
            className="hidden"
            type="file"
            accept="application/json,.json"
            onChange={(event) => void importData(event)}
          />
          <button
            className="settings-action"
            disabled={busy !== null}
            onClick={() => importInput.current?.click()}
          >
            <FileUp size={18} />{" "}
            {busy === "import" ? "Importing…" : "Import chats"}
          </button>
          <button
            className="settings-action danger"
            disabled={busy !== null}
            onClick={() => void deleteAllData()}
          >
            <Trash2 size={18} />{" "}
            {busy === "delete" ? "Deleting…" : "Delete all data"}
          </button>
        </section>
        <InstallButton />
        <button
          className="new-thread"
          onClick={() => void signOut({ callbackUrl: window.location.origin })}
        >
          <LogOut size={18} /> Sign out
        </button>
        {notice && <p className="toast">{notice}</p>}
      </section>
    </main>
  );
}
