import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { env } from "../config/env.js";
import { errorResponse } from "../utils/apiResponse.js";

const unauthorized = (res) =>
  res.status(401).json(errorResponse("Authentication required"));

const authMiddleware = async (req, res, next) => {
  const authorization = req.get("authorization");
  const [scheme, token, ...extraParts] = authorization?.trim().split(/\s+/) || [];

  if (
    scheme?.toLowerCase() !== "bearer" ||
    !token ||
    extraParts.length > 0
  ) {
    return unauthorized(res);
  }

  let payload;

  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return unauthorized(res);
  }

  if (!payload || typeof payload === "string" || typeof payload.sub !== "string") {
    return unauthorized(res);
  }

  try {
    const user = await User.findById(payload.sub).select("_id name email role");

    if (!user) {
      return unauthorized(res);
    }

    req.user = {
      id: user.id || user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role
    };

    return next();
  } catch (error) {
    if (error?.name === "CastError") {
      return unauthorized(res);
    }
    return next(error);
  }
};

export default authMiddleware;