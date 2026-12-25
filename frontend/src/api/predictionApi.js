import apiClient from "./apiClient";

export const getMyPredictions = async (matchId) => {
  const { data } = await apiClient.get(
    `/matches/${encodeURIComponent(matchId)}/predictions`
  );
  return Array.isArray(data?.predictions) ? data.predictions : [];
};

export const submitPrediction = async (matchId, { innings, over, bucket }) => {
  const { data } = await apiClient.post(
    `/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      innings: Number(innings),
      over: Number(over),
      bucket,
    }
  );
  return data?.prediction ?? null;
};
