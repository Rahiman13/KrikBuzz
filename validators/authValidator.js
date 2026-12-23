import { errorResponse } from "../utils/apiResponse.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordMinimumLength = 8;
const passwordMaximumBytes = 72;

const getObjectBody = (body) =>
  body && typeof body === "object" && !Array.isArray(body) ? body : {};

const validateEmail = (email, errors) => {
  if (typeof email !== "string") {
    errors.push({ field: "email", message: "Email is required" });
    return;
  }

  const normalizedEmail = email.trim();
  if (normalizedEmail.length > 254 || !emailPattern.test(normalizedEmail)) {
    errors.push({ field: "email", message: "Enter a valid email address" });
  }
};

export const validateSignupBody = (body) => {
  const input = getObjectBody(body);
  const errors = [];
  const name = typeof input.name === "string" ? input.name.trim() : "";

  if (!name) {
    errors.push({ field: "name", message: "Name is required" });
  } else if (name.length > 80) {
    errors.push({ field: "name", message: "Name must be 80 characters or fewer" });
  }

  validateEmail(input.email, errors);

  if (typeof input.password !== "string") {
    errors.push({ field: "password", message: "Password is required" });
  } else if ([...input.password].length < passwordMinimumLength) {
    errors.push({
      field: "password",
      message: `Password must be at least ${passwordMinimumLength} characters`
    });
  } else if (Buffer.byteLength(input.password, "utf8") > passwordMaximumBytes) {
    errors.push({
      field: "password",
      message: `Password must be no more than ${passwordMaximumBytes} UTF-8 bytes`
    });
  }

  if (Object.prototype.hasOwnProperty.call(input, "role")) {
    errors.push({ field: "role", message: "Role cannot be set during signup" });
  }

  return {
    errors,
    value: {
      name,
      email: typeof input.email === "string" ? input.email.trim().toLowerCase() : "",
      password: input.password
    }
  };
};

export const validateLoginBody = (body) => {
  const input = getObjectBody(body);
  const errors = [];

  validateEmail(input.email, errors);

  if (typeof input.password !== "string" || input.password.length === 0) {
    errors.push({ field: "password", message: "Password is required" });
  }

  return {
    errors,
    value: {
      email: typeof input.email === "string" ? input.email.trim().toLowerCase() : "",
      password: input.password
    }
  };
};

const createValidationMiddleware = (validateBody) => (req, res, next) => {
  const { errors, value } = validateBody(req.body);

  if (errors.length > 0) {
    return res
      .status(400)
      .json(errorResponse("Request validation failed", errors));
  }

  req.validatedBody = value;
  return next();
};

export const validateSignup = createValidationMiddleware(validateSignupBody);
export const validateLogin = createValidationMiddleware(validateLoginBody);