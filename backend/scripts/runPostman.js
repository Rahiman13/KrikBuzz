import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import newman from "newman";

const backendDirectory = join(dirname(fileURLToPath(import.meta.url)), "..");
const adminEmail = process.env.ADMIN_EMAIL?.trim();
const adminPassword = process.env.ADMIN_PASSWORD;

if (!adminEmail || !adminPassword) {
  console.error(
    "Set ADMIN_EMAIL and ADMIN_PASSWORD to credentials for an existing admin account."
  );
  process.exitCode = 1;
} else {
  newman.run(
    {
      collection: join(
        backendDirectory,
        "postman",
        "KrikBuzz_Live_API.postman_collection.json"
      ),
      environment: join(
        backendDirectory,
        "postman",
        "KrikBuzz_Local.postman_environment.json"
      ),
      envVar: [
        { key: "adminEmail", value: adminEmail },
        { key: "adminPassword", value: adminPassword }
      ],
      reporters: ["cli"],
      delayRequest: 250
    },
    (error, summary) => {
      if (error) {
        console.error("Newman could not execute the Postman collection.");
        process.exitCode = 1;
        return;
      }

      if (summary.run.failures.length > 0) {
        process.exitCode = 1;
      }
    }
  );
}
