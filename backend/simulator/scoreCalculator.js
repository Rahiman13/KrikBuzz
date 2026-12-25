const nonTeamWicketTypes = new Set([
  "retired hurt",
  "retired ill",
  "absent hurt",
  "absent ill"
]);

export const isTeamWicket = (delivery) => {
  if (!delivery.isWicket) {
    return false;
  }

  const wicketType = delivery.wicketType?.trim().toLowerCase();
  return !wicketType || !nonTeamWicketTypes.has(wicketType);
};

export const isLegalDelivery = (delivery) =>
  delivery.isLegalDelivery !== false &&
  delivery.extrasType !== "wide" &&
  delivery.extrasType !== "no-ball";

export const formatOvers = (legalBalls) => {
  if (!Number.isSafeInteger(legalBalls) || legalBalls < 0) {
    throw new RangeError("legalBalls must be a non-negative safe integer");
  }

  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
};

export const calculateScore = (deliveries = []) => {
  const score = deliveries.reduce(
    (totals, delivery) => {
      const deliveryRuns =
        delivery.totalRuns ??
        (delivery.runs || 0) + (delivery.extras || 0);

      if (!Number.isSafeInteger(deliveryRuns) || deliveryRuns < 0) {
        throw new RangeError("delivery runs must be a non-negative integer");
      }

      totals.runs += deliveryRuns;
      if (isTeamWicket(delivery)) {
        totals.wickets += 1;
      }
      if (isLegalDelivery(delivery)) {
        totals.legalBalls += 1;
      }

      return totals;
    },
    { runs: 0, wickets: 0, legalBalls: 0 }
  );

  const runRate =
    score.legalBalls === 0
      ? 0
      : Number((score.runs / (score.legalBalls / 6)).toFixed(2));

  return {
    ...score,
    overs: formatOvers(score.legalBalls),
    runRate
  };
};