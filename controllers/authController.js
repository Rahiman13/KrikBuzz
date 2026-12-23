import {
  loginUser,
  registerUser
} from "../services/authService.js";
import { successResponse } from "../utils/apiResponse.js";

export const signup = async (req, res) => {
  const result = await registerUser(req.validatedBody);

  res
    .status(201)
    .json(successResponse(result, "Account created successfully"));
};

export const login = async (req, res) => {
  const result = await loginUser(req.validatedBody);

  res.status(200).json(successResponse(result, "Login successful"));
};