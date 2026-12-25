import { errorResponse } from "../utils/apiResponse.js";

export const notFoundMiddleware = (req, res, next) => {
  res.status(404).json(errorResponse(`Route not found: ${req.method} ${req.path}`));
};

const errorMiddleware = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error.code === 11000) {
    return res.status(409).json(errorResponse("A record with this value already exists"));
  }

  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json(errorResponse("Invalid request data"));
  }

  const errorStatus = error.statusCode || error.status;
  const statusCode =
    Number.isInteger(errorStatus) && errorStatus >= 400 && errorStatus < 600
      ? errorStatus
      : 500;
  const message =
    statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : error.message || "Internal server error";

  if (statusCode >= 500) {
    console.error(`Unhandled application error: ${error.name || "Error"}`);
  }

  return res.status(statusCode).json(errorResponse(message));
};

export default errorMiddleware;