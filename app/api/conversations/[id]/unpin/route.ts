import { setConversation } from "@/lib/conversation-state";

export const POST = setConversation(() => ({ pinnedAt: null }));
