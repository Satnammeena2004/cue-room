import { z } from 'zod';

// Unambiguous alphabet: uppercase letters + digits excluding 0, O, 1, I
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(ROOM_CODE_REGEX, 'Room code must be 6 valid characters (no 0/O/1/I)');

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(32, 'Name must be at most 32 characters');

export const passwordSchema = z
  .string()
  .max(64, 'Password must be at most 64 characters')
  .optional()
  .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined));

export const roomCreateSchema = z.object({
  name: displayNameSchema,
  password: passwordSchema,
});

export const roomJoinSchema = z.object({
  roomCode: roomCodeSchema,
  name: displayNameSchema,
  password: passwordSchema,
  sessionToken: z.string().min(1).optional(),
});

export const roomEndSchema = z.object({
  roomCode: roomCodeSchema.optional(),
});

export const memberKickSchema = z.object({
  targetUserId: z.string().min(1, 'Target user ID is required'),
});

export const lockRequestSchema = z.object({
  force: z.boolean().optional().default(false),
});

export const lockReleaseSchema = z.object({
  targetUserId: z.string().min(1).optional(),
});

export const lockRevokeSchema = z.object({
  targetUserId: z.string().min(1).optional(),
});

export const settingsUpdateSchema = z.object({
  silenceTimeoutSec: z.number().int().min(2).max(30),
  maxHoldSec: z.number().int().min(10).max(300),
});

export const latencyPingSchema = z.object({
  clientSentAt: z.number().finite(),
});

export const roleSchema = z.enum(['lead', 'member']);
export const connectionStatusSchema = z.enum(['connected', 'reconnecting', 'disconnected']);

export const participantSchema = z.object({
  userId: z.string(),
  name: z.string(),
  role: roleSchema,
  connectionStatus: connectionStatusSchema,
  isSpeaking: z.boolean(),
  joinedAt: z.number(),
});

export const lockStateSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('IDLE') }),
  z.object({
    status: z.literal('HELD'),
    userId: z.string(),
    userName: z.string(),
    since: z.number(),
    expiresAt: z.number(),
  }),
]);

export const lockQueueItemSchema = z.object({
  userId: z.string(),
  name: z.string(),
  requestedAt: z.number(),
});

export const transcriptEntrySchema = z.object({
  id: z.string(),
  userId: z.string(),
  speakerName: z.string(),
  text: z.string(),
  isFinal: z.boolean(),
  timestamp: z.number(),
});

export const roomStatePayloadSchema = z.object({
  roomCode: z.string(),
  createdAt: z.number(),
  settings: settingsUpdateSchema,
  participants: z.array(participantSchema),
  lock: lockStateSchema,
  queue: z.array(lockQueueItemSchema),
  transcripts: z.array(transcriptEntrySchema),
  interim: transcriptEntrySchema.nullable(),
});

export const presenceUpdatePayloadSchema = z.object({
  participants: z.array(participantSchema),
});

export const lockGrantedPayloadSchema = z.object({
  lock: lockStateSchema,
  queue: z.array(lockQueueItemSchema),
});

export const lockDeniedPayloadSchema = z.object({
  reason: z.string(),
  queuePosition: z.number().int().nonnegative().optional(),
  lock: lockStateSchema,
  queue: z.array(lockQueueItemSchema),
});

export const lockRevokedPayloadSchema = z.object({
  userId: z.string(),
  reason: z.enum([
    'manual',
    'silence_timeout',
    'max_hold_timeout',
    'lead_override',
    'lead_revoked',
    'disconnected',
    'kicked',
    'room_ended',
  ]),
  lock: lockStateSchema,
  queue: z.array(lockQueueItemSchema),
});

export const lockQueuePayloadSchema = z.object({
  queue: z.array(lockQueueItemSchema),
});

export const transcriptPayloadSchema = transcriptEntrySchema;

export const errorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export type RoomCreateInput = z.infer<typeof roomCreateSchema>;
export type RoomJoinInput = z.infer<typeof roomJoinSchema>;
export type MemberKickInput = z.infer<typeof memberKickSchema>;
export type LockRequestInput = z.infer<typeof lockRequestSchema>;
export type LockReleaseInput = z.infer<typeof lockReleaseSchema>;
export type SettingsUpdateInput = z.infer<typeof settingsUpdateSchema>;
export type LatencyPingInput = z.infer<typeof latencyPingSchema>;
