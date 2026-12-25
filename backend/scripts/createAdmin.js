import mongoose from "mongoose";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { env } from "../config/env.js";
import connectDB from "../config/db.js";
import User from "../models/User.js";
import { USER_ROLES } from "../utils/constants.js";
import { validateSignupBody } from "../validators/authValidator.js";

const credentialEnvironmentKeys = [
  "ADMIN_NAME",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD"
];
const minimumAdminPasswordLength = 12;
const adminUniqueIndex = {
  unique: true,
  partialFilterExpression: { role: USER_ROLES.ADMIN },
  name: "one_admin_account"
};

export class AdminBootstrapError extends Error {
  constructor(message) {
    super(message);
    this.name = "AdminBootstrapError";
  }
}

export const validateAdminCredentials = (credentials) => {
  const { errors, value } = validateSignupBody(credentials);

  if (
    typeof credentials?.password === "string" &&
    [...credentials.password].length < minimumAdminPasswordLength
  ) {
    errors.push({
      field: "password",
      message: `Password must be at least ${minimumAdminPasswordLength} characters`
    });
  }

  if (errors.length > 0) {
    throw new AdminBootstrapError(
      `Invalid admin credentials: ${errors
        .map(({ message }) => message)
        .join("; ")}`
    );
  }

  return value;
};

export const promptHiddenPassword = (
  input,
  output,
  prompt = "Admin password (input hidden): ",
  nonTtyMessage = "Interactive password input requires a terminal; provide all ADMIN_* environment variables instead."
) =>
  new Promise((resolve, reject) => {
    if (!input.isTTY || typeof input.setRawMode !== "function") {
      reject(
        new AdminBootstrapError(
          nonTtyMessage
        )
      );
      return;
    }

    let password = "";
    let finished = false;
    let rawModeChanged = false;
    const wasRaw = input.isRaw;

    const finish = (error) => {
      if (finished) {
        return;
      }
      finished = true;
      input.off("keypress", onKeypress);
      input.off("end", onEnd);
      process.off("SIGINT", onSigint);
      let restoreError;
      if (rawModeChanged) {
        try {
          input.setRawMode(Boolean(wasRaw));
        } catch (terminalError) {
          restoreError = terminalError;
        }
      }
      input.pause();
      output.write("\n");
      if (restoreError) {
        reject(
          new AdminBootstrapError("Could not restore terminal input mode.")
        );
      } else if (error) {
        reject(error);
      } else {
        resolve(password);
      }
    };

    const onKeypress = (character, key = {}) => {
      if (key.ctrl && key.name === "c") {
        finish(new AdminBootstrapError("Admin setup was cancelled."));
      } else if (
        key.name === "return" ||
        key.name === "enter" ||
        character === "\r" ||
        character === "\n"
      ) {
        finish();
      } else if (key.name === "backspace") {
        password = [...password].slice(0, -1).join("");
      } else if (
        typeof character === "string" &&
        !key.ctrl &&
        !key.meta &&
        character >= " "
      ) {
        password += character;
      }
    };
    const onEnd = () =>
      finish(new AdminBootstrapError("Terminal input was closed."));
    const onSigint = () =>
      finish(new AdminBootstrapError("Admin setup was cancelled."));

    output.write(prompt);
    try {
      emitKeypressEvents(input);
      input.on("keypress", onKeypress);
      input.once("end", onEnd);
      process.once("SIGINT", onSigint);
      input.setRawMode(true);
      rawModeChanged = true;
      input.resume();
    } catch {
      finish(
        new AdminBootstrapError(
          "Could not enable hidden terminal input; password input was not started."
        )
      );
    }
  });

export const getAdminCredentials = async ({
  environment = process.env,
  input = process.stdin,
  output = process.stdout
} = {}) => {
  const suppliedKeys = credentialEnvironmentKeys.filter(
    (key) => typeof environment[key] === "string" && environment[key].length > 0
  );

  if (suppliedKeys.length === credentialEnvironmentKeys.length) {
    return {
      name: environment.ADMIN_NAME,
      email: environment.ADMIN_EMAIL,
      password: environment.ADMIN_PASSWORD
    };
  }

  if (suppliedKeys.length > 0) {
    throw new AdminBootstrapError(
      "Provide ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD together, or leave all three unset to enter them interactively."
    );
  }

  if (!input.isTTY || !output.isTTY) {
    throw new AdminBootstrapError(
      "Provide ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD, or run this command in an interactive terminal."
    );
  }

  const readline = createInterface({ input, output });
  let name;
  let email;
  try {
    name = await readline.question("Admin name: ");
    email = await readline.question("Admin email: ");
  } finally {
    readline.close();
  }

  const password = await promptHiddenPassword(input, output);
  return { name, email, password };
};

const duplicateKeyError = (error) => {
  if (error?.code !== 11000) {
    return null;
  }
  if (
    error.keyPattern?.role ||
    error.keyValue?.role === USER_ROLES.ADMIN
  ) {
    return "An admin account already exists.";
  }
  if (error.keyPattern?.email || error.keyValue?.email) {
    return "An account with this email already exists.";
  }
  return "A unique account constraint prevented admin creation.";
};

export const createFirstAdmin = async (
  credentials,
  {
    UserModel = User,
    ensureAdminIndex = () =>
      UserModel.collection.createIndex({ role: 1 }, adminUniqueIndex)
  } = {}
) => {
  const validated = validateAdminCredentials(credentials);

  if (await UserModel.exists({ role: USER_ROLES.ADMIN })) {
    throw new AdminBootstrapError("An admin account already exists.");
  }

  await ensureAdminIndex();

  if (await UserModel.exists({ email: validated.email })) {
    throw new AdminBootstrapError("An account with this email already exists.");
  }

  try {
    const user = await UserModel.create({
      ...validated,
      role: USER_ROLES.ADMIN
    });
    return {
      id: user.id || user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role
    };
  } catch (error) {
    const duplicateMessage = duplicateKeyError(error);
    if (duplicateMessage) {
      throw new AdminBootstrapError(duplicateMessage);
    }
    throw error;
  }
};

export const runAdminBootstrap = async ({
  credentials,
  UserModel = User,
  connect = connectDB,
  disconnect = () => mongoose.disconnect(),
  mongoUri = env.MONGODB_URI
}) => {
  const validated = validateAdminCredentials(credentials);
  if (typeof mongoUri !== "string" || !mongoUri.trim()) {
    throw new AdminBootstrapError("MONGODB_URI is required.");
  }

  try {
    await connect();
    return await createFirstAdmin(validated, { UserModel });
  } finally {
    await disconnect();
  }
};

const main = async () => {
  const credentials = await getAdminCredentials();
  const user = await runAdminBootstrap({ credentials });
  console.log("Admin account created successfully.");
  return user;
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    const message =
      error instanceof AdminBootstrapError
        ? error.message
        : `Admin bootstrap failed (${error.name || "Error"}).`;
    console.error(message);
    process.exitCode = 1;
  });
}
