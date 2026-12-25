import jwt from "jsonwebtoken";
import { env, validateJwtConfiguration } from "../config/env.js";

export const generateToken = (userId) => {
  validateJwtConfiguration(env.JWT_SECRET, env.JWT_EXPIRES_IN);

  return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN
  });
};