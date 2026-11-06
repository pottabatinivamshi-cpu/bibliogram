import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";

import { API_URL, api, type Message } from "@/lib/api";
import { isWeb, sessionHeaders } from "@/lib/authClient";
import { useAuth } from "@/lib/auth";

type Chat = {
  socket: Socket | null;
  unread: number; // across all conversations, for the badge
  refreshUnread: () => void;
  // the chat screen tells us which conversation is open, so its messages don't count as unread
  setOpenConversation: (id: string | null) => void;
};

const ChatContext = createContext<Chat>({ socket: null, unread: 0, refreshUnread: () => {}, setOpenConversation: () => {} });

// One socket.io connection per signed-in user, shared by every screen
export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Kept with the user they belong to: after signing out (or in as someone else) the old values are ignored
  const [conn, setConn] = useState<{ userId: string; socket: Socket } | null>(null);
  const [count, setCount] = useState<{ userId: string; n: number } | null>(null);
  const open = useRef<string | null>(null);
  const socket = conn && conn.userId === user?.id ? conn.socket : null;
  const unread = count && count.userId === user?.id ? count.n : 0;

  const refreshUnread = useCallback(() => {
    const userId = user?.id;
    if (!userId) return;
    api
      .unread()
      .then((r) => setCount({ userId, n: r.unread }))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let s: Socket | null = null;
    let stopped = false;
    const listen = (socket: Socket) => {
      socket.on("connect", () => {
        setConn({ userId: user.id, socket });
        refreshUnread();
      });
      socket.on("message:new", ({ conversationId, message }: { conversationId: string; message: Message }) => {
        if (message.senderId !== user.id && conversationId !== open.current) {
          setCount((c) => ({ userId: user.id, n: (c && c.userId === user.id ? c.n : 0) + 1 }));
        }
      });
      socket.on("message:deleted", refreshUnread); // an unsent unread message no longer counts
    };
    (async () => {
      // the same session as every other request: the cookie on the web, the stored one on a phone
      const headers = await sessionHeaders();
      if (stopped) return;
      s = io(API_URL, { transports: ["websocket"], withCredentials: isWeb, extraHeaders: headers });
      listen(s);
    })();
    return () => {
      stopped = true;
      s?.disconnect();
    };
  }, [user, refreshUnread]);

  const setOpenConversation = useCallback((id: string | null) => {
    open.current = id;
  }, []);

  const value = useMemo(() => ({ socket, unread, refreshUnread, setOpenConversation }), [socket, unread, refreshUnread, setOpenConversation]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export const useChat = () => useContext(ChatContext);
