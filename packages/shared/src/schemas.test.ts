import { describe, expect, it } from 'vitest';
import {
  ROOM_CODE_ALPHABET,
  roomCreateSchema,
  roomJoinSchema,
  settingsUpdateSchema,
} from './schemas.js';

describe('shared schemas', () => {
  it('excludes ambiguous characters 0, O, 1, I from room code alphabet', () => {
    expect(ROOM_CODE_ALPHABET).not.toContain('0');
    expect(ROOM_CODE_ALPHABET).not.toContain('O');
    expect(ROOM_CODE_ALPHABET).not.toContain('1');
    expect(ROOM_CODE_ALPHABET).not.toContain('I');
  });

  it('validates room create and join inputs', () => {
    expect(roomCreateSchema.parse({ name: '  Priya  ', password: '' })).toEqual({
      name: 'Priya',
      password: undefined,
    });

    expect(
      roomJoinSchema.parse({ roomCode: 'ab23cd', name: 'Amit' }),
    ).toMatchObject({
      roomCode: 'AB23CD',
      name: 'Amit',
    });

    expect(() =>
      roomJoinSchema.parse({ roomCode: 'AB01OI', name: 'Amit' }),
    ).toThrow();
  });

  it('validates lock settings bounds', () => {
    expect(settingsUpdateSchema.parse({ silenceTimeoutSec: 7, maxHoldSec: 60 })).toEqual({
      silenceTimeoutSec: 7,
      maxHoldSec: 60,
    });
    expect(() => settingsUpdateSchema.parse({ silenceTimeoutSec: 1, maxHoldSec: 60 })).toThrow();
  });
});
