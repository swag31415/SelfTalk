"use client";
import { useEffect, useState } from "react";
import { Bird } from "./bird";
type Side = {
  id: string;
  name: string;
  paletteKey?: string | null;
  color: string;
};
export type Conversation = {
  id: string;
  title: string;
  pinnedAt?: string | null;
  archivedAt?: string | null;
  lastSideId?: string | null;
  sidesSpoken?: string[];
  lastMessage?: { body: string; authorSideId: string } | null;
  lastActivityAt?: string;
};
type Results = {
  truncated: boolean;
  groups: {
    conversation: Conversation;
    hits: {
      messageId: string;
      authorSideId: string;
      snippet: { text: string };
      createdAt: string;
    }[];
  }[];
};
async function request<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Couldn’t save changes.");
  return data;
}
export function Library({
  sides,
  selected,
  hidePreviews,
  onOpen,
  onCreate,
  onError,
}: {
  sides: Side[];
  selected: string | null;
  hidePreviews: boolean;
  onOpen: (c: Conversation) => void;
  onCreate: () => void;
  onError: (s: string) => void;
}) {
  const [items, setItems] = useState<Conversation[]>([]),
    [archived, setArchived] = useState(false),
    [search, setSearch] = useState(false),
    [q, setQ] = useState(""),
    [side, setSide] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [results, setResults] = useState<Results | null>(null),
    [undo, setUndo] = useState<string | null>(null);
  const refresh = () =>
    request<Conversation[]>(
      `/api/conversations${archived ? "?archived=true" : ""}`,
    )
      .then(setItems)
      .catch((e) => onError(e.message));
  useEffect(() => {
    let active = true;
    void request<Conversation[]>(
      `/api/conversations${archived ? "?archived=true" : ""}`,
    )
      .then((rows) => {
        if (active) setItems(rows);
      })
      .catch((e) => onError(e.message));
    return () => {
      active = false;
    };
  }, [archived, selected, onError]);
  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q, sideId: side });
      if (from) params.set("from", new Date(from + "T00:00:00").toISOString());
      if (to) params.set("to", new Date(to + "T23:59:59.999").toISOString());
      void fetch("/api/search?" + params, { signal: controller.signal })
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw Error(data.error);
          setResults(data);
        })
        .catch((e) => {
          if (e.name !== "AbortError") onError(e.message);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, q, side, from, to, onError]);
  async function action(c: Conversation, verb: string) {
    try {
      await request(`/api/conversations/${c.id}/${verb}`, "POST");
      if (verb === "archive") setUndo(c.id);
      await refresh();
    } catch (e) {
      onError((e as Error).message);
    }
  }
  return (
    <>
      <div className="library-top">
        <h1 className="brand">
          Self<span>Talk</span>
        </h1>
        <button onClick={onCreate} aria-label="Start a conversation">
          ＋
        </button>
        <a href="/settings" aria-label="Settings">
          ⚙
        </a>
      </div>
      <button className="library-search" onClick={() => setSearch(true)}>
        ⌕ Search everything you&apos;ve said
      </button>
      {search ? (
        <section className="global-search">
          <div className="row">
            <h2>Search</h2>
            <button onClick={() => setSearch(false)}>Done</button>
          </div>
          <input
            aria-label="Search journal"
            placeholder="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <label>
            Side
            <select value={side} onChange={(e) => setSide(e.target.value)}>
              <option value="">Any side</option>
              {sides.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input
              aria-label="From date"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              aria-label="To date"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <p role="status">
            {results?.groups.reduce((n, g) => n + g.hits.length, 0) || 0}{" "}
            messages in {results?.groups.length || 0} conversations
            {results?.truncated && " · newest 200 results"}
          </p>
          {results?.groups.map((g) => (
            <section key={g.conversation.id}>
              <h3>{g.conversation.title}</h3>
              {g.hits.map((hit) => (
                <button
                  className="search-hit"
                  key={hit.messageId}
                  onClick={() => {
                    onOpen(g.conversation);
                    setSearch(false);
                  }}
                >
                  <Bird side={sides.find((s) => s.id === hit.authorSideId)} />
                  <span>
                    {hit.snippet.text}
                    <small>
                      {sides.find((s) => s.id === hit.authorSideId)?.name} ·{" "}
                      {new Date(hit.createdAt).toLocaleDateString()}
                    </small>
                  </span>
                </button>
              ))}
            </section>
          ))}
        </section>
      ) : (
        <>
          <div className="row">
            <h2>Your conversations</h2>
            <button
              aria-pressed={archived}
              onClick={() => setArchived(!archived)}
            >
              {archived ? "Back to recent" : "Archive"}
            </button>
          </div>
          {[true, false].map((pin) => (
            <section key={String(pin)}>
              <h3 className="library-label">
                {archived ? "Archived" : pin ? "Pinned" : "Recent"}
              </h3>
              {items
                .filter((c) => Boolean(c.pinnedAt) === pin)
                .map((c) => (
                  <div className="library-entry" key={c.id}>
                    <button
                      className="conversation-card"
                      aria-current={selected === c.id}
                      onClick={() => onOpen(c)}
                    >
                      <span className="flock">
                        {(c.sidesSpoken || []).slice(0, 3).map((id) => (
                          <Bird
                            key={id}
                            side={sides.find((s) => s.id === id)}
                          />
                        ))}
                      </span>
                      <b>{c.title}</b>
                      {!hidePreviews && c.lastMessage && (
                        <small>
                          {
                            sides.find(
                              (s) => s.id === c.lastMessage?.authorSideId,
                            )?.name
                          }{" "}
                          · {c.lastMessage.body}
                        </small>
                      )}
                    </button>
                    <details>
                      <summary aria-label={`Actions for ${c.title}`}>
                        •••
                      </summary>
                      <div className="conversation-actions">
                        <button
                          onClick={() =>
                            void action(c, c.pinnedAt ? "unpin" : "pin")
                          }
                        >
                          {c.pinnedAt ? "Unpin" : "Pin"}
                        </button>
                        <button
                          onClick={() =>
                            void action(c, archived ? "restore" : "archive")
                          }
                        >
                          {archived ? "Restore" : "Archive"}
                        </button>
                        <button
                          onClick={async () => {
                            const title = window.prompt(
                              "Conversation name",
                              c.title,
                            );
                            if (title !== null)
                              try {
                                await request(
                                  `/api/conversations/${c.id}`,
                                  "PATCH",
                                  { title },
                                );
                                await refresh();
                              } catch (e) {
                                onError((e as Error).message);
                              }
                          }}
                        >
                          Rename
                        </button>
                      </div>
                    </details>
                  </div>
                ))}
            </section>
          ))}
          <p className="library-note">
            Nobody else is here. Every side of you counts.
          </p>
          <button className="new-thread" onClick={onCreate}>
            ＋ Start a conversation
          </button>
        </>
      )}
      {undo && (
        <div className="archive-undo" role="status">
          Moved to Archive{" "}
          <button
            onClick={async () => {
              try {
                await request(`/api/conversations/${undo}/restore`, "POST");
                setUndo(null);
                await refresh();
              } catch (e) {
                onError((e as Error).message);
              }
            }}
          >
            Undo
          </button>
        </div>
      )}
    </>
  );
}
