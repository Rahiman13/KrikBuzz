import apiClient from "./apiClient";

export const getChatHistory = async (matchId, { limit = 30, before } = {}) => {
  const params = { limit: String(limit) };
  if (before) params.before = before;
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    { params }
  );
  return {
    messages: Array.isArray(data?.messages) ? data.messages : [],
    nextCursor: data?.nextCursor ?? null,
  };
};

export const sendChatMessage = async (matchId, text) => {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    { text }
  );
  return data?.chatMessage ?? null;
};
