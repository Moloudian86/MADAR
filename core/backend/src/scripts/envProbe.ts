// Used only by provisionTest.ts: loads the real config/env.ts in a child process and prints what it resolved (no secret).
import { env } from "../config/env";
console.log(JSON.stringify({ uploadsDir: env.uploadsDir, privateUploadsDir: env.privateUploadsDir, isProd: env.isProd, secretIsDev: env.jwtSecret === "dev-secret-change-me" }));
