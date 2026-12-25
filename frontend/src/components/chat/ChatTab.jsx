import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, MessageSquare, Send } from "lucide-react";
import { sendChatMessage } from "../../api/chatApi";
import { useAuth } from "../../context/AuthContext";
import { formatTime } from "../../utils/formatters";
import { Spinner } from "../common/Spinner";
import { StateMessage } from "../common/StateMessage";

const MAX_CHAT_LENGTH = 500;

export function ChatTab({
  matchId,
  messages = [],
  loading = false,
  error = null,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onMessageSent,
}) {
  const { isAuthenticated, isFan, user } = useAuth();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const endRef = useRef(null);
  const prevLengthRef = useRef(messages.length);

  useEffect(() => {
    if (messages.length > prevLengthRef.current) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    prevLengthRef.current = messages.length;
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setSendError(null);
    try {
      const saved = await sendChatMessage(matchId, trimmed);
      setText("");
      if (saved) onMessageSent?.(saved);
    } catch (err) {
      setSendError(err.message || "Could not send message.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white border border-[#D5CFC0] flex flex-col">
      <div className="px-5 py-3.5 bg-[#102B24] flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-white flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#C8F169]" aria-hidden="true" />
          The Pavilion · Live Fan Chat
        </h2>
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8F169]">
          Moderated Feed
        </span>
      </div>

      {/* Messages Canvas */}
      <div className="p-5 sm:p-6 min-h-[380px] sm:h-[460px] overflow-y-auto space-y-3 bg-[#F4F1E8]/45 flex flex-col">
        {hasMore ? (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="px-4 py-1.5 border border-[#102B24] bg-white hover:bg-[#102B24] hover:text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.12em] text-[#102B24] disabled:opacity-50 cursor-pointer"
            >
              {loadingMore ? "Loading..." : "Load Earlier Messages"}
            </button>
          </div>
        ) : null}

        {loading && messages.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <Spinner label="Opening pavilion chat..." />
          </div>
        ) : error ? (
          <div className="flex-1 flex items-center justify-center">
            <StateMessage
              compact
              tone="error"
              title="Could not load chat"
              description={error}
            />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-12">
            <span className="w-12 h-12 bg-[#E9E4D7] border border-[#D5CFC0] text-[#858B83] flex items-center justify-center mb-4">
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
            </span>
            <h3 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#202522]">
              Quiet in the Pavilion
            </h3>
            <p className="text-sm text-[#858B83] mt-1.5 max-w-sm leading-relaxed">
              Send the first message and kick off the matchday conversation.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn =
              user?.name && msg.user?.name?.toLowerCase() === user.name.toLowerCase();
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] sm:max-w-[70%] border px-4 py-3 ${
                    isOwn
                      ? "bg-[#102B24] border-[#102B24] text-white"
                      : "bg-white border-[#D5CFC0] text-[#202522]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-1 text-[11px]">
                    <span
                      className={`font-display font-bold uppercase tracking-[0.12em] ${
                        isOwn ? "text-[#C8F169]" : "text-[#245C43]"
                      }`}
                    >
                      {msg.user?.name || "Fan"}
                    </span>
                    <span
                      className={`tabular-nums ${
                        isOwn ? "text-[#F4F1E8]/50" : "text-[#858B83]"
                      }`}
                    >
                      {formatTime(msg.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <div className="p-4 sm:p-5 border-t-2 border-[#102B24] bg-white">
        {!isAuthenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#59605A]">
            <span>Sign in as a fan to post in the live pavilion chat.</span>
            <Link
              to="/login"
              className="px-4 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors"
            >
              Log In
            </Link>
          </div>
        ) : !isFan ? (
          <div
            role="status"
            className="border-l-4 border-[#FF7048] bg-[#FFF2EC] px-4 py-3 text-xs font-medium text-[#8C2D12] flex items-center gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-[#FF7048] shrink-0" aria-hidden="true" />
            <span>Admin accounts can read chat, while only fan accounts can send messages.</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            {sendError ? (
              <div
                role="alert"
                className="border-l-4 border-[#FF7048] bg-[#FFF2EC] px-4 py-3 text-xs sm:text-sm font-medium text-[#8C2D12] flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-[#FF7048] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{sendError}</span>
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <label htmlFor="chat-input" className="sr-only">
                Send a chat message
              </label>
              <input
                id="chat-input"
                type="text"
                maxLength={MAX_CHAT_LENGTH}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Share your call on the match..."
                className="flex-1 border border-[#CFC9B9] bg-[#F4F1E8]/35 px-4 py-3.5 text-sm sm:text-base text-[#202522] placeholder:text-[#858B83] focus:border-[#102B24] focus:bg-white focus:outline-none transition-colors"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-extrabold uppercase tracking-[0.14em] hover:bg-[#0B211B] disabled:opacity-55 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>{sending ? "Sending..." : "Post"}</span>
              </button>
            </div>
            <div className="flex justify-end text-xs text-[#858B83] tabular-nums">
              {text.length}/{MAX_CHAT_LENGTH}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
