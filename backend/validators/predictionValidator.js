import { PREDICTION_BUCKETS } from "../utils/constants.js";
import { errorResponse } from "../utils/apiResponse.js";

const getObjectBody = (body) =>
  body && typeof body === "object" && !Array.isArray(body) ? body : {};

export const validatePredictionBody = (body) => {
  const input = getObjectBody(body);
  const errors = [];

  if (!Number.isSafeInteger(input.innings) || input.innings < 1) {
    errors.push({
      field: "innings",
      message: "innings must be a positive integer"
    });
  }

  if (!Number.isSafeInteger(input.over) || input.over < 1) {
    errors.push({
      field: "over",
      message: "over must be a positive integer"
    });
  }

  if (!PREDICTION_BUCKETS.includes(input.bucket)) {
    errors.push({
      field: "bucket",
      message: `bucket must be one of ${PREDICTION_BUCKETS.join(", ")}`
    });
  }

  for (const field of ["points", "status"]) {
    if (Object.prototype.hasOwnProperty.call(input, field)) {
      errors.push({
        field,
        message: `${field} cannot be set when submitting a prediction`
      });
    }
  }

  return {
    errors,
    value: {
      innings: input.innings,
      over: input.over,
      bucket: input.bucket
    }
  };
};

const validatePrediction = (req, res, next) => {
  const { errors, value } = validatePredictionBody(req.body);

  if (errors.length > 0) {
    return res
      .status(400)
      .json(errorResponse("Request validation failed", errors));
  }

  req.validatedBody = value;
  return next();
};

export default validatePrediction;