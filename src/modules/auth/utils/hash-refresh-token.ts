import { CryptoHasher } from 'bun'

// SHA-256, not argon2: the token is 256 random bits, so a fast hash is enough and lookups stay O(1) by unique index
export const hashRefreshToken = (refreshToken: string): string => new CryptoHasher('sha256').update(refreshToken).digest('hex')
