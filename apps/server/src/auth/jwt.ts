import jwt from 'jsonwebtoken';
import type { Role } from '@cueroom/shared';
import { getConfig } from '../config.js';

export interface SessionTokenPayload {
  roomCode: string;
  userId: string;
  role: Role;
  name: string;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  const { jwtSecret } = getConfig();
  // Short-lived JWT (7h) matching the 6h room idle expiration
  return jwt.sign(payload, jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '7h',
  });
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const { jwtSecret } = getConfig();
    const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    if (typeof decoded !== 'object' || decoded === null) return null;
    const { roomCode, userId, role, name } = decoded as Record<string, unknown>;
    if (
      typeof roomCode !== 'string' ||
      typeof userId !== 'string' ||
      (role !== 'lead' && role !== 'member') ||
      typeof name !== 'string'
    ) {
      return null;
    }
    return { roomCode, userId, role, name };
  } catch {
    return null;
  }
}
