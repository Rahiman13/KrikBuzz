import apiClient from "./apiClient";

export const getLeaderboard = async (matchId) => {
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/leaderboard`
  );
  return Array.isArray(data?.leaderboard) ? data.leaderboard : [];
};
