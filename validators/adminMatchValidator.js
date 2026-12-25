import { MATCH_FORMATS } from "../utils/constants.js";
import { errorResponse } from "../utils/apiResponse.js";

const createFields = new Set([
  "matchId",
  "title",
  "teamA",
  "teamB",
  "venue",
  "format",
  "status",
  "metadata"
]);
const updateFields = new Set([
  "title",
  "teamA",
  "teamB",
  "venue",
  "format",
  "metadata"
]);
const matchStatuses = new Set(["scheduled", "live", "completed"]);
const unsafeMetadataKeys = new Set(["__proto__", "constructor", "prototype"]);

const isPlainObject = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const isSafeJsonValue = (value, depth = 0) => {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return typeof value !== "string" || value.length <= 1000;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (depth >= 5) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.length <= 50 && value.every((item) => isSafeJsonValue(item, depth + 1));
  }
  if (!isPlainObject(value) || Object.keys(value).length > 50) {
    return false;
  }

  return Object.entries(value).every(
    ([key, child]) =>
      /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(key) &&
      !unsafeMetadataKeys.has(key) &&
      isSafeJsonValue(child, depth + 1)
  );
};

const validateMetadata = (metadata, errors) => {
  if (
    !isPlainObject(metadata) ||
    !isSafeJsonValue(metadata) ||
    Buffer.byteLength(JSON.stringify(metadata), "utf8") > 4096
  ) {
    errors.push({
      field: "metadata",
      message: "metadata must be a safe JSON object no larger than 4096 bytes"
    });
  }
};

const validateTextField = (
  input,
  field,
  { required = false, allowEmpty = false, maxLength, errors, value }
) => {
  if (input[field] === undefined) {
    if (required) {
      errors.push({ field, message: `${field} is required` });
    }
    return;
  }
  if (typeof input[field] !== "string") {
    errors.push({ field, message: `${field} must be a string` });
    return;
  }

  const normalized = input[field].trim();
  if (!normalized && !allowEmpty) {
    errors.push({
      field,
      message: required ? `${field} is required` : `${field} cannot be empty`
    });
  } else if (normalized.length > maxLength) {
    errors.push({
      field,
      message: `${field} must be ${maxLength} characters or fewer`
    });
  } else {
    value[field] = normalized;
  }
};

const validateBodyObject = (body, allowedFields, errors) => {
  if (!isPlainObject(body)) {
    errors.push({ field: "body", message: "body must be an object" });
    return false;
  }
  for (const field of Object.keys(body)) {
    if (!allowedFields.has(field)) {
      errors.push({ field, message: `${field} cannot be set` });
    }
  }
  return true;
};

export const validateCreateMatchBody = (body) => {
  const errors = [];
  const value = {};
  if (!validateBodyObject(body, createFields, errors)) {
    return { errors, value: null };
  }

  validateTextField(body, "matchId", {
    required: true,
    maxLength: 64,
    errors,
    value
  });
  if (
    value.matchId &&
    !/^[a-z0-9][a-z0-9_-]*$/i.test(value.matchId)
  ) {
    errors.push({
      field: "matchId",
      message: "matchId must start with a letter or number and contain only letters, numbers, underscores, or hyphens"
    });
  }
  if (value.matchId) {
    value.matchId = value.matchId.toLowerCase();
  }

  validateTextField(body, "title", {
    maxLength: 120,
    allowEmpty: true,
    errors,
    value
  });
  validateTextField(body, "teamA", {
    required: true,
    maxLength: 80,
    errors,
    value
  });
  validateTextField(body, "teamB", {
    required: true,
    maxLength: 80,
    errors,
    value
  });
  validateTextField(body, "venue", {
    required: true,
    maxLength: 160,
    errors,
    value
  });

  if (!MATCH_FORMATS.includes(body.format)) {
    errors.push({
      field: "format",
      message: `format must be one of ${MATCH_FORMATS.join(", ")}`
    });
  } else {
    value.format = body.format;
  }

  if (!matchStatuses.has(body.status)) {
    errors.push({
      field: "status",
      message: "status must be scheduled, live, or completed"
    });
  } else {
    value.status = body.status;
  }

  if (body.metadata === undefined) {
    value.metadata = {};
  } else {
    validateMetadata(body.metadata, errors);
    value.metadata = body.metadata;
  }

  if (!value.title && value.teamA && value.teamB) {
    value.title = `${value.teamA} vs ${value.teamB}`;
    if (value.title.length > 120) {
      errors.push({
        field: "title",
        message: "A title is required when the generated title exceeds 120 characters"
      });
    }
  }

  return { errors, value };
};

export const validateUpdateMatchBody = (body) => {
  const errors = [];
  const value = {};
  if (!validateBodyObject(body, updateFields, errors)) {
    return { errors, value: null };
  }
  if (Object.keys(body).length === 0) {
    errors.push({
      field: "body",
      message: "At least one permitted match field must be provided"
    });
  }

  for (const [field, maxLength] of [
    ["title", 120],
    ["teamA", 80],
    ["teamB", 80],
    ["venue", 160]
  ]) {
    validateTextField(body, field, {
      maxLength,
      errors,
      value
    });
  }

  if (body.format !== undefined) {
    if (!MATCH_FORMATS.includes(body.format)) {
      errors.push({
        field: "format",
        message: `format must be one of ${MATCH_FORMATS.join(", ")}`
      });
    } else {
      value.format = body.format;
    }
  }

  if (body.metadata !== undefined) {
    validateMetadata(body.metadata, errors);
    value.metadata = body.metadata;
  }

  return { errors, value };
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

const tossFields = new Set(["winner", "decision"]);
const tossDecisions = new Set(["bat", "bowl"]);

export const validateTossBody = (body) => {
  const errors = [];
  const value = {};
  if (!validateBodyObject(body, tossFields, errors)) {
    return { errors, value: null };
  }

  validateTextField(body, "winner", {
    required: true,
    maxLength: 80,
    errors,
    value
  });

  if (typeof body.decision !== "string" || !tossDecisions.has(body.decision.trim().toLowerCase())) {
    errors.push({
      field: "decision",
      message: "decision must be bat or bowl"
    });
  } else {
    value.decision = body.decision.trim().toLowerCase();
  }

  return { errors, value };
};

const followOnFields = new Set(["decision"]);
const followOnDecisions = new Set(["enforce", "decline"]);

export const validateFollowOnBody = (body) => {
  const errors = [];
  const value = {};
  if (!validateBodyObject(body, followOnFields, errors)) {
    return { errors, value: null };
  }
  if (
    typeof body.decision !== "string" ||
    !followOnDecisions.has(body.decision.trim().toLowerCase())
  ) {
    errors.push({
      field: "decision",
      message: "decision must be enforce or decline"
    });
  } else {
    value.decision = body.decision.trim().toLowerCase();
  }
  return { errors, value };
};

const completeMatchFields = new Set(["reason"]);
const completionReasons = new Set(["duration_expired", "abandoned"]);

export const validateCompleteMatchBody = (body) => {
  const errors = [];
  const value = {};
  if (!validateBodyObject(body, completeMatchFields, errors)) {
    return { errors, value: null };
  }
  if (
    typeof body.reason !== "string" ||
    !completionReasons.has(body.reason.trim().toLowerCase())
  ) {
    errors.push({
      field: "reason",
      message: "reason must be duration_expired or abandoned"
    });
  } else {
    value.reason = body.reason.trim().toLowerCase();
  }
  return { errors, value };
};

export const validateCreateMatch =
  createValidationMiddleware(validateCreateMatchBody);
export const validateUpdateMatch =
  createValidationMiddleware(validateUpdateMatchBody);
export const validateRecordToss =
  createValidationMiddleware(validateTossBody);
export const validateFollowOn =
  createValidationMiddleware(validateFollowOnBody);
export const validateCompleteMatch =
  createValidationMiddleware(validateCompleteMatchBody);
