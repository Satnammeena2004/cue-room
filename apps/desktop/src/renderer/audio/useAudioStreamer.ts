import { useCallback, useEffect, useRef, useState } from 'react';

export interface MicErrorState {
  code: 'PERMISSION_DENIED' | 'NO_DEVICE' | 'CAPTURE_FAILED';
  message: string;
}

interface UseAudioStreamerOptions {
  serverUrl: string;
  sessionToken: string | null;
  isLockHolder: boolean;
  micDeviceId: string;
  onMicDenied: () => void;
}

function toAudioWsUrl(serverUrl: string, token: string): string {
  const normalized = serverUrl.trim().replace(/\/+$/, '');
  const wsBase = normalized
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/audio?token=${encodeURIComponent(token)}`;
}

export function useAudioStreamer({
  serverUrl,
  sessionToken,
  isLockHolder,
  micDeviceId,
  onMicDenied,
}: UseAudioStreamerOptions) {
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<MicErrorState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const isHolderRef = useRef(isLockHolder);
  isHolderRef.current = isLockHolder;

  const clearMicError = useCallback(() => setMicError(null), []);

  // Maintain authenticated /audio WebSocket while in a room session
  useEffect(() => {
    if (!sessionToken || !serverUrl) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      const url = toAudioWsUrl(serverUrl, sessionToken);
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) setWsConnected(true);
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (!cancelled) {
          setWsConnected(false);
          reconnectTimer = setTimeout(connect, 1500);
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
    };
  }, [serverUrl, sessionToken]);

  const stopCapture = useCallback(() => {
    if (workletNodeRef.current) {
      workletNodeRef.current.port.onmessage = null;
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  // Open microphone ONLY while this client holds the lock
  useEffect(() => {
    if (!isLockHolder) {
      stopCapture();
      return;
    }

    let cancelled = false;

    const startCapture = async () => {
      setMicError(null);
      try {
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        };
        if (micDeviceId) {
          audioConstraints.deviceId = { exact: micDeviceId };
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });

        if (cancelled || !isHolderRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        const audioCtx = new AudioContext({ sampleRate: 16000 });
        audioCtxRef.current = audioCtx;
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }

        await audioCtx.audioWorklet.addModule('./pcm16-processor.js');

        if (cancelled || !isHolderRef.current) {
          stopCapture();
          return;
        }

        const source = audioCtx.createMediaStreamSource(stream);
        const worklet = new AudioWorkletNode(audioCtx, 'pcm16-processor');
        workletNodeRef.current = worklet;

        // Connect to a silent GainNode so Chromium runs the audio graph without playing mic back to speakers
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;

        worklet.port.onmessage = (event: MessageEvent<{ pcm16: ArrayBuffer; level: number }>) => {
          if (!isHolderRef.current) return;
          const { pcm16, level } = event.data;
          setMicLevel(level);
          const ws = wsRef.current;
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(pcm16);
          }
        };

        source.connect(worklet);
        worklet.connect(silentGain);
        silentGain.connect(audioCtx.destination);
      } catch (err) {
        stopCapture();
        const domErr = err as { name?: string; message?: string };
        if (
          domErr?.name === 'NotAllowedError' ||
          domErr?.name === 'PermissionDeniedError' ||
          domErr?.name === 'SecurityError'
        ) {
          setMicError({
            code: 'PERMISSION_DENIED',
            message:
              'Microphone permission was denied. Allow CueRoom to use your microphone in Windows Privacy Settings.',
          });
          onMicDenied();
        } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
          setMicError({
            code: 'NO_DEVICE',
            message: 'No microphone was found. Check your audio device in Settings.',
          });
          onMicDenied();
        } else {
          setMicError({
            code: 'CAPTURE_FAILED',
            message: domErr?.message || 'Unable to capture microphone audio.',
          });
          onMicDenied();
        }
      }
    };

    startCapture();

    return () => {
      cancelled = true;
      stopCapture();
    };
  }, [isLockHolder, micDeviceId, onMicDenied, stopCapture]);

  return {
    micLevel,
    micError,
    clearMicError,
    audioWsConnected: wsConnected,
  };
}
