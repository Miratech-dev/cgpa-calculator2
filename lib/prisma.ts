import { PrismaClient } from "@prisma/client/edge";
import { PrismaNeonHTTP } from "@prisma/adapter-neon";

const adapter = new PrismaNeonHTTP(process.env.DATABASE_URL!, {});

export const prisma = new PrismaClient({ adapter });