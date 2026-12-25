import { errorResponse } from "../utils/apiResponse.js";

export const validateChatBody = (body) => {
  const errors = [];
  const isObject =
    body !== null && typeof body === "object" && !Array.isArray(body);

  if (!isObject) {
    return {
      errors: [{ field: "body", message: "body must be an object" }],
      value: null
    };
  }

  for (const field of Object.keys(body).filter((key) => key !== "text")) {
    errors.push({
      field,
      message: `${field} is not allowed`
    });
  }

  if (typeof body.text !== "string") {
    errors.push({
      field: "text",
      message: "text must be a string"
    });
    return { errors, value: null };
  }

  const text = body.text.trim();
  if (!text) {
    errors.push({
      field: "text",
      message: "text cannot be empty"
    });
  } else if (text.length > 500) {
    errors.push({
      field: "text",
      message: "text must be 500 characters or fewer"
    });
  }

  return {
    errors,
    value: { text }
  };
};

const validateChatMessage = (req, res, next) => {
  const { errors, value } = validateChatBody(req.body);

  if (errors.length > 0) {
    return res
      .status(400)
      .json(errorResponse("Request validation failed", errors));
  }

  req.validatedBody = value;
  return next();
};

export default validateChatMessage;