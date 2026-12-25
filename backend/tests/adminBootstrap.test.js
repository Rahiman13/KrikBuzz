import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { PassThrough } from "node:stream";
import mongoose from "mongoose";
import {
  AdminBootstrapError,
  createFirstAdmin,
  getAdminCredentials,
  promptHiddenPassword,
  runAdminBootstrap,
  validateAdminCredentials
} from "../scripts/createAdmin.js";
import { USER_ROLES } from "../utils/constants.js";

const validCredentials = {
  name: "Krikbuzz Admin",
  email: "ADMIN@example.com",
  password: "A-Strong-Admin-Passphrase-2030"
};

const createTerminal = () => {
  const input = new PassThrough();
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = (enabled) => {
    input.isRaw = enabled;
  };
  const output = new PassThrough();
  output.isTTY = true;
  let outputText = "";
  output.on("data", (chunk) => {
    outputText += chunk.toString("utf8");
  });
  return {
    input,
    output,
    get outputText() {
      return outputText;
    }
  };
};

const waitForPrompt = async (terminal, prompt) => {
  if (terminal.outputText.includes(prompt)) {
    return;
  }

  await new Promise((resolve) => {
    const onData = () => {
      if (terminal.outputText.includes(prompt)) {
        terminal.output.off("data", onData);
        resolve();
      }
    };
    terminal.output.on("data", onData);
  });
};

const createMockUserModel = ({
  existingAdmin = false,
  existingEmail = false,
  createIndex = async () => {},
  create = async (user) => ({
    ...user,
    id: new mongoose.Types.ObjectId().toString(),
    _id: new mongoose.Types.ObjectId()
  })
} = {}) => ({
  collection: {
    createIndex
  },
  exists: async (filter) => {
    if (filter.role === USER_ROLES.ADMIN) {
      return existingAdmin ? { _id: "existing-admin" } : null;
    }
    if (filter.email === validCredentials.email.toLowerCase()) {
      return existingEmail ? { _id: "existing-email" } : null;
    }
    return null;
  },
  create
});

test("creates the first admin and delegates password hashing to User.create", async () => {
  let storedUser;
  let createdIndex;
  const UserModel = createMockUserModel({
    createIndex: async (keys, options) => {
      createdIndex = { keys, options };
    },
    create: async (user) => {
      storedUser = {
        ...user,
        password: await bcrypt.hash(user.password, 4),
        id: new mongoose.Types.ObjectId().toString()
      };
      return storedUser;
    }
  });

  const created = await createFirstAdmin(validCredentials, { UserModel });

  assert.equal(created.role, USER_ROLES.ADMIN);
  assert.equal(created.email, "admin@example.com");
  assert.notEqual(storedUser.password, validCredentials.password);
  assert.equal(
    await bcrypt.compare(validCredentials.password, storedUser.password),
    true
  );
  assert.deepEqual(createdIndex, {
    keys: { role: 1 },
    options: {
      unique: true,
      partialFilterExpression: { role: USER_ROLES.ADMIN },
      name: "one_admin_account"
    }
  });
});

test("refuses creation when an admin already exists", async () => {
  let createCalled = false;
  const UserModel = createMockUserModel({
    existingAdmin: true,
    create: async () => {
      createCalled = true;
    }
  });

  await assert.rejects(
    createFirstAdmin(validCredentials, { UserModel }),
    { name: "AdminBootstrapError", message: "An admin account already exists." }
  );
  assert.equal(createCalled, false);
});

test("refuses an email already assigned to an account", async () => {
  const UserModel = createMockUserModel({ existingEmail: true });

  await assert.rejects(
    createFirstAdmin(validCredentials, { UserModel }),
    {
      name: "AdminBootstrapError",
      message: "An account with this email already exists."
    }
  );
});

test("validates missing credentials, email format, role injection, and password strength", () => {
  assert.throws(
    () => validateAdminCredentials({}),
    { name: "AdminBootstrapError" }
  );
  assert.throws(
    () =>
      validateAdminCredentials({
        ...validCredentials,
        email: "invalid-email"
      }),
    { name: "AdminBootstrapError" }
  );
  assert.throws(
    () =>
      validateAdminCredentials({
        ...validCredentials,
        password: "short"
      }),
    { name: "AdminBootstrapError" }
  );
  assert.throws(
    () =>
      validateAdminCredentials({
        ...validCredentials,
        role: USER_ROLES.FAN
      }),
    { name: "AdminBootstrapError" }
  );
});

test("requires all environment credentials together and never prompts without a TTY", async () => {
  await assert.rejects(
    getAdminCredentials({
      environment: { ADMIN_NAME: validCredentials.name },
      input: { isTTY: false },
      output: { isTTY: false }
    }),
    AdminBootstrapError
  );
  await assert.rejects(
    getAdminCredentials({
      environment: {},
      input: { isTTY: false },
      output: { isTTY: false }
    }),
    AdminBootstrapError
  );
});

test("prompts interactively for name, email, then hidden password", async () => {
  const terminal = createTerminal();
  const credentialsPromise = getAdminCredentials({
    environment: {},
    input: terminal.input,
    output: terminal.output
  });

  await waitForPrompt(terminal, "Admin name: ");
  terminal.input.write("Krikbuzz Admin\r");
  await waitForPrompt(terminal, "Admin email: ");
  terminal.input.write("admin@example.com\r");
  await waitForPrompt(terminal, "Admin password (input hidden): ");
  terminal.input.write("Hidden-Admin-Passphrase-2030\r");

  const credentials = await credentialsPromise;
  assert.deepEqual(credentials, {
    name: "Krikbuzz Admin",
    email: "admin@example.com",
    password: "Hidden-Admin-Passphrase-2030"
  });
  assert.equal(terminal.outputText.includes("Admin name: "), true);
  assert.equal(terminal.outputText.includes("Admin email: "), true);
  assert.equal(
    terminal.outputText.includes("Hidden-Admin-Passphrase-2030"),
    false
  );
  terminal.input.destroy();
  terminal.output.destroy();
});

test("uses all supplied environment credentials without prompting", async () => {
  const terminal = createTerminal();
  const credentials = await getAdminCredentials({
    environment: {
      ADMIN_NAME: validCredentials.name,
      ADMIN_EMAIL: validCredentials.email,
      ADMIN_PASSWORD: validCredentials.password
    },
    input: terminal.input,
    output: terminal.output
  });

  assert.deepEqual(credentials, validCredentials);
  assert.equal(terminal.outputText, "");
  terminal.input.destroy();
  terminal.output.destroy();
});

test("reads hidden password input through terminal key events without echoing it", async () => {
  const terminal = createTerminal();
  const passwordPromise = promptHiddenPassword(
    terminal.input,
    terminal.output
  );

  terminal.input.write("Hidden-Passphrase-42");
  terminal.input.write("\r");

  assert.equal(await passwordPromise, "Hidden-Passphrase-42");
  assert.equal(
    terminal.outputText.includes("Hidden-Passphrase-42"),
    false
  );
  assert.equal(terminal.input.isRaw, false);
  terminal.input.destroy();
  terminal.output.destroy();
});

test("accepts Enter as an empty password for validation to reject", async () => {
  const terminal = createTerminal();
  const passwordPromise = promptHiddenPassword(
    terminal.input,
    terminal.output
  );

  terminal.input.write("\r");

  assert.equal(await passwordPromise, "");
  assert.equal(
    terminal.outputText.includes("Admin password (input hidden): "),
    true
  );
  assert.equal(terminal.input.isRaw, false);
  terminal.input.destroy();
  terminal.output.destroy();
});

test("handles backspace and treats Ctrl+C as cancellation", async () => {
  const terminal = createTerminal();
  const passwordPromise = promptHiddenPassword(
    terminal.input,
    terminal.output
  );
  terminal.input.write("WrongX\u007fRight-Password-42\r");

  assert.equal(await passwordPromise, "WrongRight-Password-42");
  assert.equal(
    terminal.outputText.includes("WrongRight-Password-42"),
    false
  );
  assert.equal(terminal.input.isRaw, false);
  terminal.input.destroy();
  terminal.output.destroy();

  const cancelledTerminal = createTerminal();
  const cancelledPromise = promptHiddenPassword(
    cancelledTerminal.input,
    cancelledTerminal.output
  );
  cancelledTerminal.input.write("\u0003");

  await assert.rejects(cancelledPromise, {
    name: "AdminBootstrapError",
    message: "Admin setup was cancelled."
  });
  assert.equal(cancelledTerminal.input.isRaw, false);
  cancelledTerminal.input.destroy();
  cancelledTerminal.output.destroy();
});

test("disconnects after successful creation and after database failures", async () => {
  let disconnectCount = 0;
  const dependencies = {
    credentials: validCredentials,
    UserModel: createMockUserModel(),
    connect: async () => {},
    disconnect: async () => {
      disconnectCount += 1;
    },
    mongoUri: "mongodb://localhost/test"
  };

  await runAdminBootstrap(dependencies);
  assert.equal(disconnectCount, 1);

  await assert.rejects(
    runAdminBootstrap({
      ...dependencies,
      connect: async () => {
        throw new Error("connection failed");
      }
    }),
    /connection failed/
  );
  assert.equal(disconnectCount, 2);
});
