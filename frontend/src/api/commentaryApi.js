import apiClient from "./apiClient";

export const getCommentary = async (matchId, { limit = 30, before } = {}) => {
  const params = { limit: String(limit) };
  if (before !== undefined && before !== null) params.before = String(before);
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/commentary`,
    { params }
  );
  return {
    commentary: Array.isArray(data?.commentary) ? data.commentary : [],
    nextCursor: data?.nextCursor ?? null,
  };
};
