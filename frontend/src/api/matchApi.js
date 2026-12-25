import apiClient from "./apiClient";

export const getMatches = async () => {
  const { data } = await apiClient.get("/matches");
  return Array.isArray(data?.matches) ? data.matches : [];
};

export const getMatchById = async (matchId) => {
  const { data } = await apiClient.get(`/matches/${encodeURIComponent(matchId)}`);
  return data?.match ?? null;
};

export const getMatchBalls = async (matchId, since = 0) => {
  const params = since > 0 ? { since: String(since) } : {};
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/balls`,
    { params }
  );
  return Array.isArray(data?.balls) ? data.balls : [];
};

export const askMatchQuestion = async (matchId, question) => {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/ask`,
    { question }
  );
  return data?.answer ?? "";
};

export const askMatchDetailed = async (matchId, question, previousQuestion = null) => {
  const payload = previousQuestion ? { question, previousQuestion } : { question };
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/ask`,
    payload
  );
  return {
    answer: data?.answer ?? "",
    analysis: data?.analysis ?? null,
  };
};

// Admin match management endpoints
export const getAdminMatches = async ({ page = 1, limit = 20 } = {}) => {
  const { data } = await apiClient.get("/admin/matches", {
    params: { page: String(page), limit: String(limit) },
  });
  return {
    matches: Array.isArray(data?.matches) ? data.matches : [],
    pagination: data?.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0 },
  };
};

export const createAdminMatch = async (payload) => {
  const { data } = await apiClient.post("/admin/matches", payload);
  return data?.match ?? null;
};

export const updateAdminMatch = async (matchId, updates) => {
  const { data } = await apiClient.patch(
    `/admin/matches/${encodeURIComponent(matchId)}`,
    updates
  );
  return data?.match ?? null;
};

export const startMatchSimulation = async (matchId) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/simulate/start`
  );
  return data;
};

export const stopMatchSimulation = async (matchId) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/simulate/stop`
  );
  return data;
};

export const archiveAdminMatch = async (matchId) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/archive`
  );
  return data?.match ?? null;
};

export const recordAdminToss = async (matchId, { winner, decision }) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/toss`,
    { winner, decision }
  );
  return data?.match ?? null;
};

export const declareAdminInnings = async (matchId) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/declare`
  );
  return data?.match ?? null;
};

export const decideAdminFollowOn = async (matchId, decision) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/follow-on`,
    { decision }
  );
  return data?.match ?? null;
};

export const completeAdminMatch = async (matchId, reason) => {
  const { data } = await apiClient.post(
    `/admin/matches/${encodeURIComponent(matchId)}/complete`,
    { reason }
  );
  return data?.match ?? null;
};
