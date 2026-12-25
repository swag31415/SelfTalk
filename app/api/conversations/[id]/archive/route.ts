import { setConversation } from "@/lib/conversation-state";

export const POST = setConversation(() => ({ archivedAt: new Date() }));
