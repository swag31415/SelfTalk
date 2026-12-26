"use client";

import EmojiPicker, {
  Categories,
  CategoryConfig,
  EmojiClickData,
  Theme,
} from "emoji-picker-react";
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  CirclePlus,
  FileUp,
  GripVertical,
  LogIn,
  Pencil,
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
} from "react";
import { FIXED_SIDES } from "@/lib/sides";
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
type Conversation = { id: string; title: string };
type Reaction = { messageId: string; sideId: string; reaction: string };
type Message = {
  id: string;
  authorSideId: string;
  body: string;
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
  const joinsPrevious = index > 0 && canGroup(messages[index - 1], messages[index]);
  const joinsNext =
    index < messages.length - 1 && canGroup(messages[index], messages[index + 1]);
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
  const gesture = useRef({ pointerId: -1, startX: 0, startY: 0, swiping: false });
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
    <article aria-label={author?.name || "Side"}
      className={`message ${isCurrent ? "right" : "left"} group-${position} ${swipeDistance ? "swiping" : ""}`}
    >
      <span className="message-bird"><Bird side={author} flip={isCurrent} /></span>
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
          
          transform: swipeDistance ? `translateX(${swipeDistance}px)` : undefined,
        }}
        aria-label={`${message.body}. Sent ${new Intl.DateTimeFormat(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(message.createdAt))}`}
      >
        <b className="message-name">{author?.name}</b>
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
        <div className="message-actions"><button onClick={onEdit}>Edit</button><button onClick={onReassign}>Say as current side</button><button onClick={() => void navigator.clipboard.writeText(message.body)}>Copy</button>
          <button aria-label="Reply" onClick={onReply}>
            <Reply size={14} />
          </button>
          <button aria-label="React" onClick={onReact}>
            <Smile size={14} />
          </button>
          <button aria-label="Delete message" onClick={onDelete}>
            <Trash2 size={14} />
          </button>
        </div>
      )}
      {expanded && (message.reactions?.length || 0) > 0 && (
        <div className="reaction-list">
          {[...new Set(message.reactions?.map((reaction) => reaction.reaction))].map(
            (reaction) => (
              <button
                className="reaction"
                key={reaction}
                onClick={() => onReactToExisting(reaction!)}
              >
                {reaction} {message.reactions?.filter((item) => item.reaction === reaction).length}
              </button>
            ),
          )}
        </div>
      )}
      {position === "single" || position === "last" ? <small>{time}</small> : null}
    </article>
  );
}

export function Journal() {
  const router = useRouter();
  const shellRef = useRef<HTMLElement>(null);
  const draftInputRef = useRef<HTMLInputElement>(null);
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
  const [undo, setUndo] = useState<{id:string; until:number; kind:"messages"|"conversations"}|null>(null);
  useEffect(() => { if (!undo) return; const timer = window.setTimeout(() => setUndo(null), Math.max(0, undo.until - Date.now())); return () => window.clearTimeout(timer); }, [undo]);
  const [onboarding, setOnboarding] = useState(false);
  const [chosen, setChosen] = useState<Record<string,string>>({});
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
  const [editingConversationId, setEditingConversationId] = useState<
    string | null
  >(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [draggedConversationId, setDraggedConversationId] = useState<
    string | null
  >(null);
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
  const say = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2800);
  };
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
      const preferences = await api<{appearance:string;mirrorFlip:boolean}>("/api/preferences");
      document.documentElement.dataset.appearance = preferences.appearance;
      document.documentElement.dataset.animate = String(preferences.mirrorFlip);
      const unsent = takeDraft(session.user.email);
      if (unsent) setDraft((typed) => typed || unsent);
      const loadedSides = await api<Side[]>("/api/sides");
      const loadedConversations = await api<Conversation[]>(
        "/api/conversations?sort=manual",
      );
      setSides(loadedSides);
      setOnboarding(!loadedSides.some(side => side.isEnabled));
      setCurrentId(
        (id) => id || loadedSides.find((side) => side.isEnabled)?.id || null,
      );
      setConversations(loadedConversations);
      setConversationId((id) => id || loadedConversations[0]?.id || null);
      setAuthRequired(false);
    } catch (error) {
      fail(error, "Couldn’t load your private journal.");
    }
  };
  useEffect(() => {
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
  async function toggleSide(side: Side) {
    try {
      const updated = await api<Side>(`/api/sides/${side.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isEnabled: !side.isEnabled }),
      });
      const next = sides.map((item) => (item.id === side.id ? updated : item));
      setSides(next);
      if (side.id === currentId && !updated.isEnabled)
        setCurrentId(next.find((item) => item.isEnabled)?.id || null);
    } catch (error) {
      fail(error, reason(error, "Couldn’t update this side."));
    }
  }
  async function send(event: FormEvent) {
    event.preventDefault();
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
  async function rename(item: Conversation) {
    const title = editingTitle.trim();
    if (!title) return setEditingConversationId(null);
    try {
      const updated = await api<Conversation>(`/api/conversations/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });
      setConversations((all) =>
        all.map((entry) => (entry.id === item.id ? updated : entry)),
      );
      setEditingConversationId(null);
    } catch (error) {
      fail(error, "Couldn’t rename conversation.");
    }
  }
  async function archive(item: Conversation) {
    try {
      await api(`/api/conversations/${item.id}/archive`, { method: "POST" });
      const remaining = conversations.filter((entry) => entry.id !== item.id);
      setConversations(remaining);
      setUndo({id:item.id,until:Date.now()+10000,kind:"conversations"});
      if (conversationId === item.id)
        setConversationId(remaining[0]?.id || null);
    } catch (error) {
      fail(error, "Couldn’t archive conversation.");
    }
  }
  async function removeConversation(item: Conversation) {
    if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`))
      return;
    try {
      await api(`/api/conversations/${item.id}`, { method: "DELETE" });
      const remaining = conversations.filter((entry) => entry.id !== item.id);
      setConversations(remaining);
      if (conversationId === item.id)
        setConversationId(remaining[0]?.id || null);
    } catch (error) {
      fail(error, "Couldn’t delete conversation.");
    }
  }
  async function reorder(sourceId: string, destinationId: string) {
    if (sourceId === destinationId) return;
    const source = conversations.findIndex((item) => item.id === sourceId);
    const destination = conversations.findIndex(
      (item) => item.id === destinationId,
    );
    if (source < 0 || destination < 0) return;
    const next = [...conversations];
    const [moved] = next.splice(source, 1);
    next.splice(destination, 0, moved);
    setConversations(next);
    try {
      await api("/api/conversations", {
        method: "PATCH",
        body: JSON.stringify({ order: next.map((item) => item.id) }),
      });
    } catch (error) {
      setConversations(conversations);
      fail(error, "Couldn’t reorder conversations.");
    }
  }
  async function deleteMessage(message: Message) {

    try {
      const deleted = await api<{restoreUntil:string}>(`/api/messages/${message.id}`, { method: "DELETE" });
      setUndo({id:message.id,until:Date.parse(deleted.restoreUntil),kind:"messages"});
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
          <img src="/telegraph/icon-1024.png" alt="A conure talking in blocks" width="240" height="240" />
          <div className="brand">
            Self<span>Talk</span>
          </div>
          <p>go ahead, talk to yourself</p>
          <small>
            {notInvited
              ? "This Google account isn’t invited to SelfTalk. Try another account."
              : "Your journal is private. Sign in with the Google account that owns it."}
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
  if (onboarding) return <main className="shell settings-shell"><section className="settings-card"><h1>Every side gets a bird.</h1><p>Pick at least two sides. Give them names that feel like you.</p><div className="sides-grid">{FIXED_SIDES.map(side => <div key={side.key}><button className="side-tile" aria-pressed={side.key in chosen} onClick={() => setChosen(previous => { const next = {...previous}; if(side.key in next) delete next[side.key]; else next[side.key] = side.key; return next; })}><Bird side={{paletteKey:side.key}} />{side.key}</button>{side.key in chosen && <input aria-label={side.key + " name"} maxLength={24} value={chosen[side.key]} onChange={event => setChosen({...chosen,[side.key]:event.target.value})}/>}</div>)}</div><button className="new-thread" disabled={Object.keys(chosen).length < 2} onClick={async () => {try {await api("/api/onboarding",{method:"POST",body:JSON.stringify({sides:Object.entries(chosen).map(([paletteKey,name])=>({paletteKey,name}))})}); await load();}catch(error){fail(error,"Couldn’t save your sides.");}}}>Start talking</button>{notice && <p role="status">{notice}</p>}</section></main>;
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
          <button className="new-thread" onClick={() => void create()}>
            <CirclePlus size={18} /> New conversation
          </button>
          <p className="library-label">Your conversations</p>
          {conversations.map((item) => (
            <div
              className={`thread-row ${item.id === conversationId ? "selected" : ""} ${item.id === draggedConversationId ? "dragging" : ""}`}
              key={item.id}
              draggable={editingConversationId !== item.id}
              onDragStart={(event) => {
                event.dataTransfer.setData("text/plain", item.id);
                setDraggedConversationId(item.id);
              }}
              onDragEnd={() => setDraggedConversationId(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                void reorder(
                  event.dataTransfer.getData("text/plain") ||
                    draggedConversationId ||
                    "",
                  item.id,
                );
                setDraggedConversationId(null);
              }}
            >
              <button
                className="drag-handle"
                aria-label={`Drag ${item.title} to reorder`}
              >
                <GripVertical size={15} />
              </button>
              {editingConversationId === item.id ? (
                <form
                  className="thread-edit"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void rename(item);
                  }}
                >
                  <input
                    autoFocus
                    value={editingTitle}
                    onChange={(event) => setEditingTitle(event.target.value)}
                    onBlur={() => void rename(item)}
                  />
                </form>
              ) : (
                <button
                  className="thread"
                  onClick={() => {
                    setConversationId(item.id);
                    setMobileView("chat");
                  }}
                >
                  <b>{item.title}</b>
                </button>
              )}
              <div className="thread-actions">
                <button
                  aria-label="Rename conversation"
                  onClick={() => {
                    setEditingConversationId(item.id);
                    setEditingTitle(item.title);
                  }}
                >
                  <Pencil size={13} />
                </button>
                <button
                  aria-label="Archive conversation"
                  onClick={() => void archive(item)}
                >
                  <Archive size={13} />
                </button>
                <button
                  aria-label="Delete conversation"
                  onClick={() => void removeConversation(item)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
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
                {current?.name || "No side available"}
              </b>
              <small>current side</small>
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
                  {(!previous || !isSameDay(previous.createdAt, message.createdAt)) && (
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
                    reply={replied}
                    replyAuthor={replied ? sides.find((side) => side.id === replied.authorSideId) : undefined}
                    expanded={expanded}
                    onToggleActions={() => setActiveMessageId(expanded ? null : message.id)}
                    onReply={() => startReply(message)}
                    onReact={() => {
                      setReactionMessageId(message.id);
                      setEmojiOpen("reaction");
                    }}
                    onEdit={async () => {const body=window.prompt("Edit message",message.body);if(body===null)return;try{await api(`/api/messages/${message.id}`,{method:"PATCH",body:JSON.stringify({body})});if(conversationId)await refreshMessages(conversationId);}catch(error){fail(error,"Couldn’t edit message.");}}}
                    onReassign={async () => {if(!current)return;try{await api(`/api/messages/${message.id}`,{method:"PATCH",body:JSON.stringify({authorSideId:current.id})});if(conversationId)await refreshMessages(conversationId);}catch(error){fail(error,"Couldn’t change side.");}}}
                    onDelete={() => void deleteMessage(message)}
                    onReactToExisting={(reaction) => void react(message.id, reaction)}
                  />
                </div>
              );
            })}
            {!shown.length && (
              <p className="empty">go ahead, talk to yourself</p>
            )}
          </div>
          <div className="perch"><span key={current?.id} className="perched"><Bird side={current} full flip /></span><div className="side-rail" role="radiogroup" aria-label="Who is talking">{enabledSides.map(side => <button key={side.id} type="button" role="radio" aria-checked={side.id === current?.id} aria-label={side.name} onClick={() => setCurrentId(side.id)}><Bird side={side}/>{side.id === current?.id && side.name}</button>)}</div><span className="sr-only" role="status">Writing as {current?.name}</span>
          <form className="composer" onSubmit={send}>
            {replyTo && (
              <div className="replying-to">
                Replying to: {replyTo.body}
                <button type="button" onClick={() => setReplyTo(null)}>
                  <X size={13} />
                </button>
              </div>
            )}
            <input
              ref={draftInputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onFocus={() => messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight })}
              placeholder="go ahead, talk to yourself"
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
                setCurrentId(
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
          </form></div>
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
      {undo && <div className="toast" role="status">Removed <button onClick={async () => {try{await api(`/api/${undo.kind}/${undo.id}/restore`,{method:"POST"});setUndo(null);await load();if(conversationId)await refreshMessages(conversationId);}catch(error){fail(error,"Undo expired.");setUndo(null);}}}>Undo</button></div>}
      {notice && <p className="toast">{notice}</p>}
      {sidesOpen && (
        <div className="modal-backdrop" onClick={() => setSidesOpen(false)}>
          <section
            className="side-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="close"
              aria-label="Close sides"
              onClick={() => setSidesOpen(false)}
            >
              <X />
            </button>
            <h2>Your sides</h2>
            <p>
              Tap a color to make it available or unavailable. Your messages
              always stay here.
            </p>
            <div className="sides-grid">
              {sides.map((side, index) => (
                <div key={side.id}><Bird side={side}/><input aria-label={`Name ${side.paletteKey || side.name}`} defaultValue={side.name} maxLength={24} onBlur={async event => {try{const updated = await api<Side>(`/api/sides/${side.id}`,{method:"PATCH",body:JSON.stringify({name:event.target.value})});setSides(all=>all.map(item=>item.id===side.id?updated:item));}catch(error){fail(error,"Couldn’t rename side.");}}}/>
                <button
                  key={side.id}
                  className={`side-tile ${side.isEnabled ? "enabled" : "disabled"} ${side.id === current?.id ? "current" : ""}`}
                  style={{ "--side-color": side.color } as React.CSSProperties}
                  aria-pressed={Boolean(side.isEnabled)}
                  onClick={() => void toggleSide(side)}
                >
                  {side.isEnabled ? "Send away" : "Add to rail"}
                </button><button disabled={index===0} onClick={async()=>{const next=[...sides];[next[index-1],next[index]]=[next[index],next[index-1]];try{await api("/api/sides/order",{method:"PATCH",body:JSON.stringify({order:next.map(item=>item.id)})});setSides(next);}catch(error){fail(error,"Couldn’t reorder sides.");}}}>Move earlier</button><button disabled={index===sides.length-1} onClick={async()=>{const next=[...sides];[next[index],next[index+1]]=[next[index+1],next[index]];try{await api("/api/sides/order",{method:"PATCH",body:JSON.stringify({order:next.map(item=>item.id)})});setSides(next);}catch(error){fail(error,"Couldn’t reorder sides.");}}}>Move later</button></div>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
