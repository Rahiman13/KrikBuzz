import User from "../models/User.js";
import AppError from "../utils/AppError.js";
import { USER_ROLES } from "../utils/constants.js";
import { generateToken } from "../utils/generateToken.js";

const toSafeUser = (user) => ({
  id: user.id || user._id.toString(),
  name: user.name,
  email: user.email,
  role: user.role
});

export const registerUser = async ({ name, email, password }) => {
  const existingUser = await User.findOne({ email });

  if (existingUser) {
    throw new AppError(409, "An account with this email already exists");
  }

  const user = await User.create({
    name,
    email,
    password,
    role: USER_ROLES.FAN
  });

  return {
    token: generateToken(user.id),
    user: toSafeUser(user)
  };
};

export const loginUser = async ({ email, password }) => {
  const user = await User.findOne({ email }).select("+password");
  const passwordMatches = user
    ? await user.comparePassword(password)
    : false;

  if (!passwordMatches) {
    throw new AppError(401, "Invalid email or password");
  }

  return {
    token: generateToken(user.id),
    user: toSafeUser(user)
  };
};