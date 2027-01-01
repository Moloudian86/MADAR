import app from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { startConnectionSweeper } from "./modules/connect/connect.sweeper";

const server = app.listen(env.port, () => console.log(`MADAR Central API: http://localhost:${env.port}  (${env.nodeEnv})`));

const sweeper = startConnectionSweeper();
const stop = () => {
  if (sweeper) clearInterval(sweeper);
  server.close(() => prisma.$disconnect().finally(() => process.exit(0)));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
