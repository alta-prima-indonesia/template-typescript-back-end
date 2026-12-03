import type { Prisma } from '@/generated/prisma/client'

// Accepts both PrismaClient and an interactive-transaction client (which has no $transaction)
export type PrismaTx = Prisma.TransactionClient
