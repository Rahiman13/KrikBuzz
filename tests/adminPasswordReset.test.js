import assert from "node:assert/strict";
import { after, test } from "node:test";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { loginUser } from "../services/authService.js";
import { USER_ROLES } from "../utils/constants.js";
import {
  AdminPasswordResetError,
  runAdminPasswordReset
} from "../scripts/resetAdminPassword.js";

const existingPassword = "Previous-Admin-Passphrase-2030";
const newPassword = "New-Admin-Passphrase-2035";
const originalFindOne = User.findOne;

after(() => {
  User.findOne = originalFindOne;
});

const queryFor = (getResult) => ({
  select() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(getResult()).then(resolve, reject);
  }
});

const hashWithModelMiddleware = async (user) =>
  User.schema.s.hooks.execPre("save", user, [], {
    filter: (hook) => hook.fn.name === "hashPassword"
  });

const createAdmin = async ({
  email = "admin@example.test",
  name = "Existing KrikBuzz Admin"
} = {}) => {
  const user = new User({
    name,
    email,
    role: USER_ROLES.ADMIN,
    password: await bcrypt.hash(existingPassword, 4),
    createdAt: new Date("2024-01-02T03:04:05.000Z"),
    updatedAt: new Date("2024-02-03T04:05:06.000Z")
  });
  let saveCount = 0;
  user.save = async function saveWithRealPasswordMiddleware() {
    saveCount += 1;
    await hashWithModelMiddleware(this);
    return this;
  };
  return {
    user,
    getSaveCount: () => saveCount
  };
};

const createUserModel = (admins) => ({
  find(filter) {
    assert.equal(filter.role, USER_ROLES.ADMIN);
    return queryFor(() => admins);
  },
  findOne(filter) {
    return queryFor(
      () =>
        admins.find(
          (admin) =>
            admin._id.toString() === filter._id.toString() &&
            admin.role === filter.role
        ) || null
    );
  }
});

const withAuthUsers = async (admins, callback) => {
  const previous = User.findOne;
  User.findOne = ({ email }) =>
    queryFor(() => admins.find((admin) => admin.email === email) || null);
  try {
    return await callback();
  } finally {
    User.findOne = previous;
  }
};

const runReset = ({
  admins,
  promptEmail = async () => {
    throw new Error("Unexpected admin email prompt");
  },
  passwords = [newPassword, newPassword],
  authenticate = loginUser,
  counts = {}
}) =>
  runAdminPasswordReset({
    UserModel: createUserModel(admins),
    connect: async () => {
      counts.connect = (counts.connect || 0) + 1;
    },
    disconnect: async () => {
      counts.disconnect = (counts.disconnect || 0) + 1;
    },
    authenticate,
    promptEmail,
    promptPassword: async () => passwords.shift(),
    mongoUri: "mongodb://localhost/test"
  });

test("resets the sole admin password and verifies login without changing account details", async () => {
  const { user, getSaveCount } = await createAdmin();
  const original = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
  const counts = {};

  const result = await withAuthUsers([user], () =>
    runReset({ admins: [user], counts })
  );

  assert.deepEqual(result, { id: original.id, role: USER_ROLES.ADMIN });
  assert.equal(await bcrypt.compare(newPassword, user.password), true);
  assert.notEqual(user.password, newPassword);
  assert.deepEqual(
    {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    },
    original
  );
  assert.equal(getSaveCount(), 1);
  assert.deepEqual(counts, { connect: 1, disconnect: 1 });
});

test("reports no admin and still closes the database connection", async () => {
  const counts = {};

  await assert.rejects(runReset({ admins: [], counts }), {
    name: "AdminPasswordResetError",
    message: /No existing admin account was found/
  });

  assert.deepEqual(counts, { connect: 1, disconnect: 1 });
});

test("prompts for an email when multiple admins exist and updates only the selected account", async () => {
  const first = await createAdmin({ email: "first@example.test" });
  const second = await createAdmin({ email: "second@example.test" });
  const firstHash = first.user.password;
  let promptCount = 0;

  await withAuthUsers([first.user, second.user], () =>
    runReset({
      admins: [first.user, second.user],
      promptEmail: async () => {
        promptCount += 1;
        return " SECOND@example.test ";
      }
    })
  );

  assert.equal(promptCount, 1);
  assert.equal(first.user.password, firstHash);
  assert.equal(await bcrypt.compare(newPassword, second.user.password), true);
});

test("rejects an invalid password without saving or authenticating", async () => {
  const { user, getSaveCount } = await createAdmin();
  let authenticationCalls = 0;

  await assert.rejects(
    runReset({
      admins: [user],
      passwords: ["short", "short"],
      authenticate: async () => {
        authenticationCalls += 1;
      }
    }),
    {
      name: "AdminPasswordResetError",
      message: /Password must be at least 12 characters/
    }
  );

  assert.equal(getSaveCount(), 0);
  assert.equal(authenticationCalls, 0);
  assert.equal(await bcrypt.compare(existingPassword, user.password), true);
});

test("rejects mismatched password confirmation without saving", async () => {
  const { user, getSaveCount } = await createAdmin();

  await assert.rejects(
    runReset({
      admins: [user],
      passwords: [newPassword, "Different-Admin-Passphrase-2035"]
    }),
    {
      name: "AdminPasswordResetError",
      message: "Password confirmation does not match."
    }
  );

  assert.equal(getSaveCount(), 0);
  assert.equal(await bcrypt.compare(existingPassword, user.password), true);
});

test("User pre-save password middleware hashes a modified password once", async () => {
  const user = new User({
    name: "Hash Test Admin",
    email: "hash-test@example.test",
    role: USER_ROLES.ADMIN,
    password: newPassword
  });

  await hashWithModelMiddleware(user);

  assert.notEqual(user.password, newPassword);
  assert.equal(await bcrypt.compare(newPassword, user.password), true);
});

test("disconnects when database connection fails", async () => {
  let disconnectCount = 0;

  await assert.rejects(
    runAdminPasswordReset({
      connect: async () => {
        throw new Error("connection failed");
      },
      disconnect: async () => {
        disconnectCount += 1;
      },
      mongoUri: "mongodb://localhost/test"
    }),
    /connection failed/
  );

  assert.equal(disconnectCount, 1);
});
