import mongoose from "mongoose";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { env } from "../config/env.js";
import connectDB from "../config/db.js";
import User from "../models/User.js";
import { USER_ROLES } from "../utils/constants.js";
import { loginUser } from "../services/authService.js";
import {
  AdminBootstrapError,
  promptHiddenPassword,
  validateAdminCredentials
} from "./createAdmin.js";

export class AdminPasswordResetError extends Error {
  constructor(message) {
    super(message);
    this.name = "AdminPasswordResetError";
  }
}

export const promptAdminEmail = async (input, output) => {
  if (!input.isTTY || !output.isTTY) {
    throw new AdminPasswordResetError(
      "Multiple admin accounts exist. Run this command in an interactive terminal to select one."
    );
  }

  const readline = createInterface({ input, output });
  try {
    return await readline.question(
      "Multiple admin accounts found. Enter the email of the account to reset: "
    );
  } finally {
    readline.close();
  }
};

const selectAdmin = async (admins, promptEmail) => {
  if (admins.length === 0) {
    throw new AdminPasswordResetError(
      "No existing admin account was found. Create one with npm run admin:create before resetting a password."
    );
  }

  if (admins.length === 1) {
    return admins[0];
  }

  const enteredEmail = await promptEmail();
  const normalizedEmail =
    typeof enteredEmail === "string" ? enteredEmail.trim().toLowerCase() : "";
  const selectedAdmin = admins.find(
    (admin) => admin.email.toLowerCase() === normalizedEmail
  );

  if (!selectedAdmin) {
    throw new AdminPasswordResetError(
      "No admin account matches the provided email."
    );
  }

  return selectedAdmin;
};

export const runAdminPasswordReset = async ({
  UserModel = User,
  connect = connectDB,
  disconnect = () => mongoose.disconnect(),
  authenticate = loginUser,
  input = process.stdin,
  output = process.stdout,
  promptEmail = () => promptAdminEmail(input, output),
  promptPassword = (message) =>
    promptHiddenPassword(
      input,
      output,
      message,
      "Admin password reset requires an interactive terminal; passwords are not accepted from environment variables."
    ),
  mongoUri = env.MONGODB_URI
} = {}) => {
  if (typeof mongoUri !== "string" || !mongoUri.trim()) {
    throw new AdminPasswordResetError("MONGODB_URI is required.");
  }

  try {
    await connect();

    const admins = await UserModel.find({ role: USER_ROLES.ADMIN })
      .select("_id email name role");
    const selectedAdmin = await selectAdmin(admins, promptEmail);
    const accountId =
      selectedAdmin.id || selectedAdmin._id?.toString();
    const account = await UserModel.findOne({
      _id: selectedAdmin._id,
      role: USER_ROLES.ADMIN
    }).select("_id email name role");

    if (!account || (account.id || account._id?.toString()) !== accountId) {
      throw new AdminPasswordResetError(
        "The selected admin account is no longer available."
      );
    }

    const password = await promptPassword(
      "New admin password (input hidden): "
    );
    const confirmation = await promptPassword(
      "Confirm new admin password (input hidden): "
    );

    if (password !== confirmation) {
      throw new AdminPasswordResetError(
        "Password confirmation does not match."
      );
    }

    let validated;
    try {
      validated = validateAdminCredentials({
        name: account.name,
        email: account.email,
        password
      });
    } catch (error) {
      if (error instanceof AdminBootstrapError) {
        throw new AdminPasswordResetError(error.message);
      }
      throw error;
    }

    account.password = validated.password;
    await account.save({ timestamps: false });

    const authentication = await authenticate({
      email: account.email,
      password: validated.password
    });
    const authenticatedId =
      authentication?.user?.id || authentication?.user?._id?.toString();
    if (
      !authentication?.user ||
      authenticatedId !== accountId ||
      authentication.user.role !== USER_ROLES.ADMIN
    ) {
      throw new AdminPasswordResetError(
        "Password was updated, but login verification failed."
      );
    }

    return {
      id: accountId,
      role: USER_ROLES.ADMIN
    };
  } finally {
    await disconnect();
  }
};

const main = async () => {
  await runAdminPasswordReset();
  console.log(
    "Existing admin password reset successfully; login verification succeeded."
  );
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    const message =
      error instanceof AdminPasswordResetError
        ? error.message
        : error instanceof AdminBootstrapError
          ? error.message
          : `Admin password reset failed (${error.name || "Error"}).`;
    console.error(message);
    process.exitCode = 1;
  });
}
