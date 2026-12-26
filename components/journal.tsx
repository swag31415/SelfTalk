"use client";

import EmojiPicker, {
  Categories,
  CategoryConfig,
  EmojiClickData,
  Theme,
} from "emoji-picker-react";
import {
  ArrowLeft,
  ArrowLeftRight,
  FileUp,
  LogIn,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import { FIXED_SIDES } from "@/lib/sides";
import { nameColor } from "@/lib/bird-colors";
import { SideManager } from "./side-manager";
import { Library } from "./library";
import { Bird } from "./bird";
import { InstallButton } from "./install-button";

type Side = {
  paletteKey?: string | null;
  id: string;
  name: string;
  color: string;
  position: number;
  isEnabled: number;
};
type Conversation = { id: string; title: string; lastSideId?: string | null };
type Reaction = { messageId: string; sideId: string; reaction: string };
type Message = {
  id: string;
  authorSideId: string;
  body: string;
  conversationTitle?: string;
  editedAt?: string | null;
  createdAt: string;
  replyToMessageId?: string | null;
  reactions?: Reaction[];
};
type Account = {
  user?: { name?: string | null; email?: string | null; image?: string | null };
};

type GroupPosition = "single" | "first" | "middle" | "last";

const GROUP_WINDOW_MS = 5 * 60 * 1000;

function isSameDay(first: string, second: string) {
  const firstDate = new Date(first);
  const secondDate = new Date(second);
  return (
    firstDate.getFullYear() === secondDate.getFullYear() &&
    firstDate.getMonth() === secondDate.getMonth() &&
    firstDate.getDate() === secondDate.getDate()
  );
}

function canGroup(previous: Message, message: Message) {
  return (
    previous.authorSideId === message.authorSideId &&
    !message.replyToMessageId &&
    isSameDay(previous.createdAt, message.createdAt) &&
    new Date(message.createdAt).getTime() -
      new Date(previous.createdAt).getTime() <=
      GROUP_WINDOW_MS
  );
}

function groupPosition(messages: Message[], index: number): GroupPosition {
  const joinsPrevious =
    index > 0 && canGroup(messages[index - 1], messages[index]);
  const joinsNext =
    index < messages.length - 1 &&
    canGroup(messages[index], messages[index + 1]);
  if (joinsPrevious && joinsNext) return "middle";
  if (joinsPrevious) return "last";
  if (joinsNext) return "first";
  return "single";
}

const emojiPickerCategories: CategoryConfig[] = [
  { category: Categories.SMILEYS_PEOPLE, name: "Smileys & People" },
  { category: Categories.ANIMALS_NATURE, name: "Animals & Nature" },
  { category: Categories.FOOD_DRINK, name: "Food & Drink" },
  { category: Categories.TRAVEL_PLACES, name: "Travel & Places" },
  { category: Categories.ACTIVITIES, name: "Activities" },
  { category: Categories.OBJECTS, name: "Objects" },
  { category: Categories.SYMBOLS, name: "Symbols" },
  { category: Categories.FLAGS, name: "Flags" },
];

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

// Signing in again leaves the page. This keeps unsent text for the same person, in this tab only.
const DRAFT_KEY = "selftalk-unsent";

function saveDraft(email: string, text: string) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ email, text }));
  } catch {
    // Storage is blocked, so there is nowhere to keep it.
  }
}

function takeDraft(email?: string | null): string {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
    sessionStorage.removeItem(DRAFT_KEY);
    return saved && saved.email === email ? saved.text : "";
  } catch {
    return "";
  }
}

async function api<T>(url: string, options?: RequestInit) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  if (!response.ok) {
    const { error, code } = await response.json().catch(() => ({}));
    throw new RequestError(error || "Request failed", response.status, code);
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}

type MessageItemProps = {
  message: Message;
  position: GroupPosition;
  isCurrent: boolean;
  author?: Side;
  writer?: Side;
  reply?: Message;
  replyAuthor?: Side;
  expanded: boolean;
  onToggleActions: () => void;
  onReply: () => void;
  onReact: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onReassign: () => void;
  onReactToExisting: (reaction: string) => void;
};

function MessageItem({
  message,
  position,
  isCurrent,
  author,
  writer,
  reply,
  replyAuthor,
  expanded,
  onToggleActions,
  onReply,
  onReact,
  onDelete,
  onEdit,
  onReassign,
  onReactToExisting,
}: MessageItemProps) {
  const gesture = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    swiping: false,
  });
  const didSwipe = useRef(false);
  const [swipeDistance, setSwipeDistance] = useState(0);
  const finishSwipe = (shouldReply = false) => {
    const wasSwiping = gesture.current.swiping;
    gesture.current.swiping = false;
    setSwipeDistance(0);
    if (shouldReply) onReply();
    return wasSwiping;
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      swiping: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerId !== gesture.current.pointerId) return;
    const horizontal = event.clientX - gesture.current.startX;
    const vertical = event.clientY - gesture.current.startY;
    if (Math.abs(vertical) > Math.abs(horizontal)) {
      finishSwipe();
      return;
    }
    if (horizontal > 8) {
      gesture.current.swiping = true;
      setSwipeDistance(Math.min(horizontal, 62));
    }
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerId !== gesture.current.pointerId) return;
    const shouldReply =
      gesture.current.swiping && event.clientX - gesture.current.startX >= 52;
    didSwipe.current = gesture.current.swiping;
    finishSwipe(shouldReply);
  };
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(message.createdAt));
  return (
    <article
      style={
        {
          "--name-day": nameColor(author?.paletteKey || "Coral"),
          "--name-night": nameColor(author?.paletteKey || "Coral", true),
        } as React.CSSProperties
      }
      aria-label={author?.name || "Side"}
      className={`message ${isCurrent ? "right" : "left"} group-${position} ${swipeDistance ? "swiping" : ""}`}
    >
      <span
        className={`message-bird ${position === "middle" || position === "last" ? "group-continuation" : ""}`}
      >
        <Bird side={author} flip={isCurrent} />
      </span>
      <span className="swipe-reply-indicator" aria-hidden="true">
        <Reply size={13} />
      </span>
      <button
        className="bubble"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => finishSwipe()}
        onClick={() => {
          if (didSwipe.current) {
            didSwipe.current = false;
            return;
          }
          onToggleActions();
        }}
        style={{
          transform: swipeDistance
            ? `translateX(${swipeDistance}px)`
            : undefined,
        }}
        aria-label={`${message.body}. Sent ${new Intl.DateTimeFormat(
          undefined,
          {
            dateStyle: "medium",
            timeStyle: "short",
          },
        ).format(new Date(message.createdAt))}`}
      >
        {(position === "single" || position === "first") && (
          <b className="message-name">{author?.name}</b>
        )}
        {message.replyToMessageId && (
          <span className={`reply ${reply ? "" : "unavailable"}`}>
            {reply ? (
              <>
                Replying to {replyAuthor?.name || "a side"}: {reply.body}
              </>
            ) : (
              "Original message unavailable"
            )}
          </span>
        )}
        {message.body}
      </button>
      {expanded && (
        <div
          className="message-actions"
          role="group"
          aria-label="Message actions"
        >
          <div className="action-writer">
            React as <Bird side={writer} />
            {writer?.name}
          </div>
          <div
            className="quick-reactions"
            aria-label="React as the writing side"
          >
            {["❤️", "😂", "🤔", "😢", "👍", "🙏"].map((emoji) => (
              <button
                key={emoji}
                aria-label={`React ${emoji}`}
                onClick={() => onReactToExisting(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="action-selected">
            <Bird side={author} />
            <span>
              <b>{author?.name}</b>
              <p>{message.body}</p>
            </span>
          </div>
          <button onClick={onEdit}>Edit</button>
          <button onClick={onReassign}>Say it as another side</button>
          <button
            onClick={() => void navigator.clipboard.writeText(message.body)}
          >
            Copy
          </button>
          <button aria-label="Reply" onClick={onReply}>
            <Reply size={14} /> Reply
          </button>
          <button aria-label="React" onClick={onReact}>
            <Smile size={14} /> More reactions
          </button>
          <button aria-label="Delete message" onClick={onDelete}>
            <Trash2 size={14} /> Delete
          </button>
          <button onClick={onToggleActions}>Cancel</button>
        </div>
      )}
      {(message.reactions?.length || 0) > 0 && (
        <div className="reaction-list">
          {[
            ...new Set(message.reactions?.map((reaction) => reaction.reaction)),
          ].map((reaction) => (
            <button
              className="reaction"
              key={reaction}
              onClick={() => onReactToExisting(reaction!)}
            >
              {reaction}{" "}
              {
                message.reactions?.filter((item) => item.reaction === reaction)
                  .length
              }
            </button>
          ))}
        </div>
      )}
      {position === "single" || position === "last" ? (
        <small>
          {time}
          {message.editedAt ? " · edited" : ""}
        </small>
      ) : null}
    </article>
  );
}

export function Journal() {
  const router = useRouter();
  const shellRef = useRef<HTMLElement>(null);
  const draftInputRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const shouldScrollToBottom = useRef(false);
  const openConversationId = useRef<string | null>(null);
  const isSending = useRef(false);
  const sentCount = useRef(0);
  const [sending, setSending] = useState(false);
  const [sides, setSides] = useState<Side[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [undo, setUndo] = useState<{
    id: string;
    until: number;
    kind: "messages" | "conversations";
  } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(
      () => setUndo(null),
      Math.max(0, undo.until - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [undo]);
  const [hidePreviews, setHidePreviews] = useState(true);
  const [previousSide, setPreviousSide] = useState<string | null>(null);
  const [reassigning, setReassigning] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [sidesOpen, setSidesOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState<"draft" | "reaction" | null>(null);
  const [reactionMessageId, setReactionMessageId] = useState<string | null>(
    null,
  );
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [notInvited, setNotInvited] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [notice, setNotice] = useState("");
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"library" | "chat">("library");
  const enabledSides = sides.filter((side) => side.isEnabled);
  const current =
    enabledSides.find((side) => side.id === currentId) || enabledSides[0];
  const shown = useMemo(
    () =>
      messages.filter((message) =>
        message.body.toLowerCase().includes(query.toLowerCase()),
      ),
    [messages, query],
  );
  const say = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2800);
  }, []);
  const chooseSide = useCallback(
    (id: string | null) => {
      if (!id || id === current?.id) return;
      setPreviousSide(current?.id || null);
      setCurrentId(id);
      if (conversationId)
        void api(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          body: JSON.stringify({ lastSideId: id }),
        }).catch(() => say("Couldn’t save writing side."));
    },
    [current?.id, conversationId, say],
  );
  // Shows sign-in when the session has ended, and a short notice for anything else.
  const fail = (error: unknown, message: string) => {
    if (error instanceof RequestError && [401, 403].includes(error.status)) {
      setNotInvited(error.code === "not_invited");
      setAuthRequired(true);
    } else say(message);
  };
  const reason = (error: unknown, fallback: string) =>
    error instanceof RequestError ? error.message : fallback;
  const refreshMessages = async (id: string): Promise<void> => {
    const sentBefore = sentCount.current;
    const loaded = await api<Message[]>(`/api/messages?conversationId=${id}`);
    // A slow answer for a conversation that is no longer open must not replace this one.
    if (openConversationId.current !== id) return;
    // Something was sent meanwhile, so this answer may lack it. Ask again.
    if (sentCount.current !== sentBefore) return refreshMessages(id);
    setMessages(loaded);
  };
  const load = async () => {
    try {
      const session = await api<Account | null>("/api/auth/session");
      if (!session?.user) {
        setNotInvited(
          new URLSearchParams(window.location.search).get("error") ===
            "not_invited",
        );
        return setAuthRequired(true);
      }
      setAccount(session);
      const preferences = await api<{
        appearance: string;
        mirrorFlip: boolean;
        hidePreviews: boolean;
      }>("/api/preferences");
      document.documentElement.dataset.appearance = preferences.appearance;
      setHidePreviews(preferences.hidePreviews);
      document.documentElement.dataset.animate = String(preferences.mirrorFlip);
      const unsent = takeDraft(session.user.email);
      if (unsent) setDraft((typed) => typed || unsent);
      const loadedSides = await api<Side[]>("/api/sides");
      const loadedConversations = await api<Conversation[]>(
        "/api/conversations?sort=manual",
      );
      setSides(loadedSides);
      setOnboarding(!loadedSides.some((side) => side.isEnabled));
      setCurrentId(
        (id) =>
          id ||
          loadedConversations[0]?.lastSideId ||
          loadedSides.find((side) => side.isEnabled)?.id ||
          null,
      );
      setConversations(loadedConversations);
      setConversationId((id) => id || loadedConversations[0]?.id || null);
      setAuthRequired(false);
    } catch (error) {
      fail(error, "Couldn’t load your private journal.");
    }
  };
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("sides") === "open")
      setSidesOpen(true);
    void load();
    // Runs once, when the journal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    openConversationId.current = conversationId;
    setMessages([]);
    setReplyTo(null);
    setActiveMessageId(null);
    if (conversationId)
      refreshMessages(conversationId).catch((error) =>
        fail(error, "Couldn’t load this conversation."),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);
  useEffect(() => {
    if (authRequired && draft.trim() && account?.user?.email)
      saveDraft(account.user.email, draft);
  }, [authRequired, draft, account]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSidesOpen((open) => !open);
      }
      if (event.ctrlKey && /^[1-9]$/.test(event.key)) {
        event.preventDefault();
        const side = enabledSides[Number(event.key) - 1];
        if (side) {
          chooseSide(side.id);
        }
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [enabledSides, current, chooseSide]);
  useEffect(() => {
    if (current && current.id !== currentId) setCurrentId(current.id);
  }, [current, currentId]);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const syncViewportHeight = () => {
      shellRef.current?.style.setProperty("--vvh", `${viewport.height}px`);
      if (document.activeElement === draftInputRef.current)
        requestAnimationFrame(() =>
          messagesRef.current?.scrollTo({
            top: messagesRef.current.scrollHeight,
          }),
        );
    };
    syncViewportHeight();
    viewport.addEventListener("resize", syncViewportHeight);
    viewport.addEventListener("scroll", syncViewportHeight);
    return () => {
      viewport.removeEventListener("resize", syncViewportHeight);
      viewport.removeEventListener("scroll", syncViewportHeight);
    };
  }, []);
  useEffect(() => {
    if (!shouldScrollToBottom.current) return;
    shouldScrollToBottom.current = false;
    requestAnimationFrame(() =>
      messagesRef.current?.scrollTo({
        top: messagesRef.current.scrollHeight,
        behavior: "smooth",
      }),
    );
  }, [messages]);
  async function create() {
    try {
      const item = await api<Conversation>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ title: "Untitled conversation" }),
      });
      setConversations((all) => [item, ...all]);
      setConversationId(item.id);
      setMobileView("chat");
    } catch (error) {
      fail(error, "Couldn’t create conversation.");
    }
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (editingMessage) {
      try {
        await api(`/api/messages/${editingMessage.id}`, {
          method: "PATCH",
          body: JSON.stringify({ body: draft }),
        });
        setEditingMessage(null);
        setActiveMessageId(null);
        setDraft("");
        if (conversationId) await refreshMessages(conversationId);
      } catch (error) {
        fail(error, "Couldn’t edit message.");
      }
      return;
    }
    if (!draft.trim() || !conversationId || !current || isSending.current)
      return;
    const text = draft;
    const reply = replyTo;
    isSending.current = true;
    setSending(true);
    // Cleared now, so that whatever is typed while this sends stays in the box.
    setDraft("");
    setReplyTo(null);
    draftInputRef.current?.focus();
    try {
      const item = await api<Message>("/api/messages", {
        method: "POST",
        body: JSON.stringify({
          conversationId,
          authorSideId: current.id,
          body: text,
          replyToMessageId: reply?.id,
        }),
      });
      sentCount.current += 1;
      if (openConversationId.current === conversationId) {
        shouldScrollToBottom.current = true;
        setMessages((all) =>
          all.some((message) => message.id === item.id) ? all : [...all, item],
        );
      }
    } catch (error) {
      setDraft((typed) => (typed ? `${text} ${typed}` : text));
      if (openConversationId.current === conversationId)
        setReplyTo((chosen) => chosen ?? reply);
      fail(error, reason(error, "Couldn’t save message."));
    } finally {
      isSending.current = false;
      setSending(false);
    }
  }
  async function deleteMessage(message: Message) {
    try {
      const deleted = await api<{ restoreUntil: string }>(
        `/api/messages/${message.id}`,
        { method: "DELETE" },
      );
      setUndo({
        id: message.id,
        until: Date.parse(deleted.restoreUntil),
        kind: "messages",
      });
      setMessages((all) => all.filter((item) => item.id !== message.id));
      setReplyTo((reply) => (reply?.id === message.id ? null : reply));
    } catch (error) {
      fail(error, "Couldn’t delete message.");
    }
  }
  async function react(messageId: string, reaction: string) {
    if (!current) return;
    try {
      await api(`/api/messages/${messageId}/reactions`, {
        method: "POST",
        body: JSON.stringify({ sideId: current.id, reaction }),
      });
      if (openConversationId.current)
        await refreshMessages(openConversationId.current);
    } catch (error) {
      fail(error, "Couldn’t save reaction.");
    }
    setEmojiOpen(null);
    setReactionMessageId(null);
  }
  function pickEmoji(emoji: EmojiClickData) {
    if (emojiOpen === "reaction" && reactionMessageId)
      void react(reactionMessageId, emoji.emoji);
    else {
      setDraft((text) => `${text}${emoji.emoji}`);
      setEmojiOpen(null);
    }
  }
  function startReply(message: Message) {
    setReplyTo(message);
    setActiveMessageId(null);
    requestAnimationFrame(() => draftInputRef.current?.focus());
  }
  if (authRequired)
    return (
      <main ref={shellRef} className="shell auth-gate">
        <section className="auth-card">
          <div className="welcome-art">
            <span className="welcome-block" />
            <Bird side={{ paletteKey: "Coral" }} full />
          </div>
          <div className="brand">
            Self<span>Talk</span>
          </div>
          <p>
            A journal shaped like a chat, where every side of you gets to talk.
          </p>
          <small>
            {notInvited
              ? "This Google account isn’t invited to SelfTalk. Try another account."
              : "Your journal opens only for the account that owns it."}
          </small>
          <button
            className="new-thread"
            disabled={signingIn}
            onClick={async () => {
              setSigningIn(true);
              await signIn("google", { callbackUrl: window.location.origin });
            }}
          >
            <LogIn size={18} />{" "}
            {signingIn ? "Opening Google…" : "Continue with Google"}
          </button>
        </section>
      </main>
    );
  if (onboarding)
    return (
      <main className="shell settings-shell first-run">
        <section className="settings-card">
          <h1>Which sides of you want to talk?</h1>
          <p>
            Each side of you gets its own bird. Pick at least two to start, and
            name them if you know who they are. You can change this any time.
          </p>
          <div className="sides-grid">
            {FIXED_SIDES.map((side) => (
              <div key={side.key}>
                <button
                  className="side-tile"
                  aria-pressed={side.key in chosen}
                  onClick={() =>
                    setChosen((previous) => {
                      const next = { ...previous };
                      if (side.key in next) delete next[side.key];
                      else next[side.key] = side.key;
                      return next;
                    })
                  }
                >
                  <Bird side={{ paletteKey: side.key }} />
                  {side.key}
                </button>
              </div>
            ))}
          </div>
          <div className="first-run-names">
            {Object.entries(chosen).map(([key, name]) => (
              <label key={key}>
                <Bird side={{ paletteKey: key }} />
                <span>{key}</span>
                <input
                  aria-label={key + " name"}
                  maxLength={24}
                  value={name}
                  onChange={(e) =>
                    setChosen({ ...chosen, [key]: e.target.value })
                  }
                />
              </label>
            ))}
          </div>
          <button
            className="new-thread"
            disabled={Object.keys(chosen).length < 2}
            onClick={async () => {
              try {
                await api("/api/onboarding", {
                  method: "POST",
                  body: JSON.stringify({
                    sides: Object.entries(chosen).map(([paletteKey, name]) => ({
                      paletteKey,
                      name,
                    })),
                  }),
                });
                await load();
              } catch (error) {
                fail(error, "Couldn’t save your sides.");
              }
            }}
          >
            Start writing
          </button>
          {notice && <p role="status">{notice}</p>}
        </section>
      </main>
    );
  const theme = {
    "--accent": current?.color || "#8179c4",
  } as React.CSSProperties;
  return (
    <main ref={shellRef} className="shell" style={theme}>
      <header className="appbar">
        <div className="brand">
          Self<span>Talk</span>
          <small>talk to yourself</small>
        </div>
        <div className="account">
          <InstallButton />
          <button
            className="account-indicator"
            aria-label="Open settings"
            onClick={() => router.push("/settings")}
          >
            {account?.user?.image ? (
              <img src={account.user.image} alt="Signed-in account" />
            ) : (
              <span>
                {(account?.user?.name || account?.user?.email || "You")
                  .slice(0, 1)
                  .toUpperCase()}
              </span>
            )}
          </button>
        </div>
      </header>
      <div className={`app-layout mobile-${mobileView}`}>
        <aside className="library">
          <Library
            sides={sides}
            selected={conversationId}
            hidePreviews={hidePreviews}
            onError={say}
            onCreate={() => void create()}
            onOpen={async (item) => {
              try {
                item = await api<Conversation>(`/api/conversations/${item.id}`);
              } catch (error) {
                fail(error, "Couldn’t open conversation.");
                return;
              }
              setConversations((all) =>
                all.some((c) => c.id === item.id) ? all : [...all, item],
              );
              setConversationId(item.id);
              if (item.lastSideId) setCurrentId(item.lastSideId);
              setMobileView("chat");
            }}
          />
        </aside>
        <section className="chat">
          <header className="chat-header">
            <button
              className="mobile-back"
              aria-label="Back to conversations"
              onClick={() => setMobileView("library")}
            >
              <ArrowLeft size={22} />
            </button>
            <div className="persona">
              <b>
                {current && <i style={{ background: current.color }} />}
                {conversations.find((c) => c.id === conversationId)?.title ||
                  "Conversation name"}
              </b>
              <small>{enabledSides.map((s) => s.name).join(", ")}</small>
            </div>
            <button
              className="mobile-side-manager"
              onClick={() => setSidesOpen(true)}
            >
              Sides
            </button>
            <label className="search chat-search">
              <Search size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search messages"
              />
            </label>
          </header>
          <div className="messages" ref={messagesRef}>
            {shown.map((message, index) => {
              const previous = shown[index - 1];
              const replied = messages.find(
                (item) => item.id === message.replyToMessageId,
              );
              const expanded = activeMessageId === message.id;
              const author = sides.find(
                (side) => side.id === message.authorSideId,
              );
              return (
                <div
                  className={`message-entry ${message.authorSideId === current?.id ? "right" : "left"} group-${groupPosition(shown, index)}`}
                  key={message.id}
                >
                  {(!previous ||
                    !isSameDay(previous.createdAt, message.createdAt)) && (
                    <div className="day-divider">
                      {new Intl.DateTimeFormat(undefined, {
                        weekday: "long",
                        month: "short",
                        day: "numeric",
                      }).format(new Date(message.createdAt))}
                    </div>
                  )}
                  <MessageItem
                    message={message}
                    position={groupPosition(shown, index)}
                    isCurrent={message.authorSideId === current?.id}
                    author={author}
                    writer={current}
                    reply={replied}
                    replyAuthor={
                      replied
                        ? sides.find((side) => side.id === replied.authorSideId)
                        : undefined
                    }
                    expanded={expanded}
                    onToggleActions={() =>
                      setActiveMessageId(expanded ? null : message.id)
                    }
                    onReply={() => startReply(message)}
                    onReact={() => {
                      setReactionMessageId(message.id);
                      setEmojiOpen("reaction");
                    }}
                    onEdit={() => {
                      setActiveMessageId(null);
                      setEditingMessage(message);
                      setDraft(message.body);
                      draftInputRef.current?.focus();
                    }}
                    onReassign={() => setReassigning(message)}
                    onDelete={() => void deleteMessage(message)}
                    onReactToExisting={(reaction) =>
                      void react(message.id, reaction)
                    }
                  />
                </div>
              );
            })}
            {!shown.length && (
              <div className="empty">
                <div className="empty-card">
                  <div className="empty-ready">
                    <Bird side={current} />
                    <b>{current?.name} is ready to write</b>
                  </div>
                  <h2>Nobody&apos;s said anything yet.</h2>
                  <p>
                    Whoever is loudest right now can go first. Leave this
                    unnamed and the first words become its name.
                  </p>
                </div>
                <div className="starter-prompts">
                  {[
                    "What’s on my mind",
                    "Today, honestly",
                    "Arguing with myself",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => {
                        setDraft(prompt);
                        draftInputRef.current?.focus();
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="perch">
            {previousSide && (
              <span
                key={`old-${previousSide}-${current?.id}`}
                className="perched leaving"
              >
                <Bird
                  side={sides.find((s) => s.id === previousSide)}
                  full
                  flip
                />
              </span>
            )}
            <span key={current?.id} className="perched">
              <Bird side={current} full flip />
            </span>
            <div
              className={`side-rail ${keyboard || editingMessage ? "keyboard-hidden" : ""}`}
              role="radiogroup"
              aria-label="Who is talking"
            >
              {enabledSides.map((side) => (
                <button
                  key={side.id}
                  type="button"
                  role="radio"
                  tabIndex={side.id === current?.id ? 0 : -1}
                  onKeyDown={(event) => {
                    if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
                      event.preventDefault();
                      const index = enabledSides.findIndex(
                        (s) => s.id === side.id,
                      );
                      const next =
                        enabledSides[
                          (index +
                            (event.key === "ArrowRight"
                              ? 1
                              : enabledSides.length - 1)) %
                            enabledSides.length
                        ];
                      chooseSide(next.id);
                      const radios =
                        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                          '[role="radio"]',
                        );
                      radios?.[enabledSides.indexOf(next)]?.focus();
                    }
                  }}
                  aria-checked={side.id === current?.id}
                  aria-label={side.name}
                  onClick={() => chooseSide(side.id)}
                >
                  <Bird side={side} />
                  {side.id === current?.id && side.name}
                </button>
              ))}
            </div>
            <span className="sr-only" role="status">
              Writing as {current?.name}
            </span>
            {editingMessage && (
              <div className="editing-label">
                Editing{" "}
                {sides.find((s) => s.id === editingMessage.authorSideId)?.name}
                &apos;s message{" "}
                <button
                  onClick={() => {
                    setEditingMessage(null);
                    setDraft("");
                  }}
                >
                  Cancel
                </button>
              </div>
            )}
            <form className="composer" onSubmit={send}>
              {replyTo && (
                <div className="replying-to">
                  Replying to: {replyTo.body}
                  <button type="button" onClick={() => setReplyTo(null)}>
                    <X size={13} />
                  </button>
                </div>
              )}
              {previousSide && (
                <button
                  type="button"
                  aria-label="Swap back"
                  onClick={() => {
                    chooseSide(previousSide);
                  }}
                >
                  <Bird side={sides.find((s) => s.id === previousSide)} />
                </button>
              )}
              <textarea
                rows={editingMessage ? 4 : 1}
                aria-label={`Message as ${current?.name || "side"}`}
                ref={draftInputRef}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  event.currentTarget.style.height = "auto";
                  event.currentTarget.style.height =
                    Math.min(event.currentTarget.scrollHeight, 200) + "px";
                }}
                onFocus={() => {
                  setKeyboard(true);
                  messagesRef.current?.scrollTo({
                    top: messagesRef.current.scrollHeight,
                  });
                }}
                onBlur={() => setKeyboard(false)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send(event);
                  }
                }}
                placeholder={`${current?.name || "A side"} is talking…`}
              />
              <button
                type="button"
                className="icon-button"
                title="Attachments are not enabled"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => say("Attachments aren’t part of this journal.")}
              >
                <FileUp size={20} />
              </button>
              <span className="emoji-picker">
                <button
                  type="button"
                  className="icon-button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() =>
                    setEmojiOpen(emojiOpen === "draft" ? null : "draft")
                  }
                >
                  <Smile size={20} />
                </button>
                {emojiOpen === "draft" && (
                  <span className="emoji-options">
                    <EmojiPicker
                      theme={Theme.DARK}
                      categories={emojiPickerCategories}
                      previewConfig={{ showPreview: false }}
                      onEmojiClick={pickEmoji}
                    />
                  </span>
                )}
              </span>
              <button
                type="button"
                className="cycler"
                disabled={!enabledSides.length}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const index = enabledSides.findIndex(
                    (side) => side.id === current?.id,
                  );
                  chooseSide(
                    enabledSides[(index + 1) % enabledSides.length]?.id || null,
                  );
                }}
                aria-label="Switch to next available side"
              >
                <ArrowLeftRight size={18} />
              </button>
              <button
                type="submit"
                className="send"
                disabled={!current || sending}
                aria-label="Send message"
                onMouseDown={(event) => event.preventDefault()}
              >
                <Send size={18} />
              </button>
            </form>
          </div>
          {emojiOpen === "reaction" && (
            <div className="reaction-picker">
              <EmojiPicker
                theme={Theme.DARK}
                categories={emojiPickerCategories}
                previewConfig={{ showPreview: false }}
                onEmojiClick={pickEmoji}
              />
            </div>
          )}
        </section>
      </div>
      <button className="side-manager" onClick={() => setSidesOpen(true)}>
        Sides · {enabledSides.length} available
      </button>
      {undo && (
        <div className="toast" role="status">
          Removed{" "}
          <button
            onClick={async () => {
              try {
                await api(`/api/${undo.kind}/${undo.id}/restore`, {
                  method: "POST",
                });
                setUndo(null);
                await load();
                if (conversationId) await refreshMessages(conversationId);
              } catch (error) {
                fail(error, "Undo expired.");
                setUndo(null);
              }
            }}
          >
            Undo
          </button>
        </div>
      )}
      {notice && <p className="toast">{notice}</p>}
      {reassigning && (
        <div className="modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Say it as another side"
            className="side-modal"
          >
            <h2>Say it as another side</h2>
            {enabledSides.map((side) => (
              <button
                className="settings-action"
                key={side.id}
                onClick={async () => {
                  try {
                    await api(`/api/messages/${reassigning.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ authorSideId: side.id }),
                    });
                    setReassigning(null);
                    setActiveMessageId(null);
                    if (conversationId) await refreshMessages(conversationId);
                  } catch (error) {
                    fail(error, "Couldn’t change side.");
                  }
                }}
              >
                <Bird side={side} />
                {side.name}
              </button>
            ))}
            <button onClick={() => setReassigning(null)}>Cancel</button>
          </section>
        </div>
      )}
      {sidesOpen && (
        <SideManager
          sides={sides}
          onChange={setSides}
          onClose={() => setSidesOpen(false)}
          onError={say}
        />
      )}
    </main>
  );
}
