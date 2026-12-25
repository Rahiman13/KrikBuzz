import { errorResponse } from "../utils/apiResponse.js";

export const MAX_ASK_MATCH_QUESTION_LENGTH = 500;

export const validateAskMatchBody = (body) => {
  const errors = [];
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return {
      errors: [{ field: "body", message: "body must be an object" }],
      value: null
    };
  }

  for (const field of Object.keys(body)) {
    if (field !== "question" && field !== "previousQuestion") {
      errors.push({ field, message: `${field} is not allowed` });
    }
  }
  if (typeof body.question !== "string") {
    errors.push({
      field: "question",
      message: "question must be a string"
    });
    return { errors, value: null };
  }

  const question = body.question.trim();
  if (!question) {
    errors.push({
      field: "question",
      message: "question cannot be empty"
    });
  } else if (question.length > MAX_ASK_MATCH_QUESTION_LENGTH) {
    errors.push({
      field: "question",
      message: `question must be ${MAX_ASK_MATCH_QUESTION_LENGTH} characters or fewer`
    });
  }

  let previousQuestion;
  if (body.previousQuestion !== undefined && body.previousQuestion !== null) {
    if (typeof body.previousQuestion !== "string") {
      errors.push({
        field: "previousQuestion",
        message: "previousQuestion must be a string"
      });
    } else if (body.previousQuestion.trim().length > MAX_ASK_MATCH_QUESTION_LENGTH) {
      errors.push({
        field: "previousQuestion",
        message: `previousQuestion must be ${MAX_ASK_MATCH_QUESTION_LENGTH} characters or fewer`
      });
    } else if (body.previousQuestion.trim()) {
      previousQuestion = body.previousQuestion.trim();
    }
  }

  return {
    errors,
    value: {
      question,
      ...(previousQuestion ? { previousQuestion } : {})
    }
  };
};

const validateAskMatch = (req, res, next) => {
  const { errors, value } = validateAskMatchBody(req.body);
  if (errors.length > 0) {
    return res
      .status(400)
      .json(errorResponse("Request validation failed", errors));
  }
  req.validatedBody = value;
  return next();
};

export default validateAskMatch;
