import { PrismaClient } from "@prisma/client";

/** The ONE connection to the CENTRAL database (DATABASE_URL). It must never point at a school's database. */
export const prisma = new PrismaClient();
