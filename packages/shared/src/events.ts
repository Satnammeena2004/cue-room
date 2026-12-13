export const SOCKET_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_STATE: 'room:state',
  ROOM_END: 'room:end',
  ROOM_LEAVE: 'room:leave',
  MEMBER_KICK: 'member:kick',
  PRESENCE_UPDATE: 'presence:update',
  LOCK_REQUEST: 'lock:request',
  LOCK_GRANTED: 'lock:granted',
  LOCK_DENIED: 'lock:denied',
  LOCK_RELEASE: 'lock:release',
  LOCK_REVOKE: 'lock:revoke',
  LOCK_REVOKED: 'lock:revoked',
  LOCK_QUEUE: 'lock:queue',
  TRANSCRIPT_INTERIM: 'transcript:interim',
  TRANSCRIPT_FINAL: 'transcript:final',
  SETTINGS_UPDATE: 'settings:update',
  LATENCY_PING: 'latency:ping',
  ERROR: 'error',
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
