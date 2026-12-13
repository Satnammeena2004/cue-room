import { useCallback, useEffect, useRef, useState } from 'react';
import type { HotkeyStatus } from '../main/types';
import { useAudioStreamer } from './audio/useAudioStreamer';
import { HomeScreen } from './components/HomeScreen';
import { LeadOverlay } from './components/LeadOverlay';
import { RoomScreen } from './components/RoomScreen';
import { SettingsModal } from './components/SettingsModal';
import { TranscriptLogModal } from './components/TranscriptLogModal';
import { useCueRoomSocket } from './hooks/useCueRoomSocket';
import { useLocalSettings } from './hooks/useLocalSettings';

export default function App() {
  const [isLeadRoute] = useState(() => window.location.hash.startsWith('#/lead'));
  if (isLeadRoute) {
    return <LeadOverlay />;
  }
  return <MainApp />;
}

function MainApp() {
  const { settings, updateSettings } = useLocalSettings();
  const socketState = useCueRoomSocket(settings.serverUrl);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [leadWindowOpen, setLeadWindowOpen] = useState(false);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus | null>(null);

  const isLockHolder = Boolean(
    socketState.session &&
      socketState.room?.lock.status === 'HELD' &&
      socketState.room.lock.userId === socketState.session.userId,
  );

  // Refs for hotkey listener closure
  const isHolderRef = useRef(isLockHolder);
  isHolderRef.current = isLockHolder;
  const inRoomRef = useRef(Boolean(socketState.room && socketState.session));
  inRoomRef.current = Boolean(socketState.room && socketState.session);
  const inputModeRef = useRef(settings.inputMode);
  inputModeRef.current = settings.inputMode;
  const lockStatusRef = useRef(socketState.room?.lock.status ?? 'IDLE');
  lockStatusRef.current = socketState.room?.lock.status ?? 'IDLE';

  const handleMicDenied = useCallback(() => {
    if (isHolderRef.current) {
      socketState.releaseLock();
    }
  }, [socketState.releaseLock]);

  const { micLevel, micError, clearMicError } = useAudioStreamer({
    serverUrl: settings.serverUrl,
    sessionToken: socketState.session?.sessionToken ?? null,
    isLockHolder,
    micDeviceId: settings.micDeviceId,
    onMicDenied: handleMicDenied,
  });

  // Register configured hotkey on mount & handle global key down/up/toggle
  useEffect(() => {
    window.cueroom?.registerHotkey(settings.hotkey)?.then(setHotkeyStatus)?.catch(() => {});
  }, []);

  useEffect(() => {
    const unsubHotkey = window.cueroom?.onHotkeyEvent((eventType) => {
      if (!inRoomRef.current) return;

      const effectiveMode =
        hotkeyStatus && !hotkeyStatus.supportsHold ? 'toggle' : inputModeRef.current;

      if (effectiveMode === 'hold') {
        if (eventType === 'down') {
          if (!isHolderRef.current) {
            socketState.requestLock(false);
          }
        } else if (eventType === 'up') {
          if (isHolderRef.current) {
            socketState.releaseLock();
          }
        } else if (eventType === 'toggle') {
          if (isHolderRef.current) {
            socketState.releaseLock();
          } else {
            socketState.requestLock(false);
          }
        }
      } else {
        // Toggle mode: trigger on keydown or toggle event, ignore keyup
        if (eventType === 'down' || eventType === 'toggle') {
          if (isHolderRef.current) {
            socketState.releaseLock();
          } else {
            socketState.requestLock(false);
          }
        }
      }
    });

    const unsubLeadClosed = window.cueroom?.onLeadWindowClosed(() => {
      setLeadWindowOpen(false);
    });

    return () => {
      unsubHotkey?.();
      unsubLeadClosed?.();
    };
  }, [hotkeyStatus, socketState.requestLock, socketState.releaseLock]);

  // Sync live state to Lead floating window
  useEffect(() => {
    if (!socketState.room) return;
    window.cueroom?.syncLeadWindowState({
      roomCode: socketState.room.roomCode,
      lock: socketState.room.lock,
      interim: socketState.room.interim,
      transcripts: socketState.room.transcripts,
      fontSize: settings.fontSize,
      theme: settings.theme,
    });
  }, [
    socketState.room,
    settings.fontSize,
    settings.theme,
  ]);

  // Close Lead overlay if room ends or user leaves
  useEffect(() => {
    if (!socketState.room && leadWindowOpen) {
      window.cueroom?.closeLeadWindow();
      setLeadWindowOpen(false);
    }
  }, [socketState.room, leadWindowOpen]);

  const handleUpdateHotkey = async (accelerator: string) => {
    updateSettings({ hotkey: accelerator });
    const status = await window.cueroom?.registerHotkey(accelerator);
    if (status) {
      setHotkeyStatus(status);
    }
  };

  const handleToggleLeadWindow = async () => {
    if (leadWindowOpen) {
      await window.cueroom?.closeLeadWindow();
      setLeadWindowOpen(false);
    } else {
      await window.cueroom?.openLeadWindow();
      setLeadWindowOpen(true);
    }
  };

  const isInRoom = Boolean(socketState.session && socketState.room);
  const isLead = socketState.session?.role === 'lead';

  return (
    <>
      {isInRoom && socketState.session && socketState.room ? (
        <RoomScreen
          session={socketState.session}
          room={socketState.room}
          connectionStatus={socketState.connectionStatus}
          latencyMs={socketState.latencyMs}
          micLevel={micLevel}
          micError={micError}
          banner={socketState.banner}
          localSettings={settings}
          leadWindowOpen={leadWindowOpen}
          onUpdateLocalSettings={updateSettings}
          onRequestLock={socketState.requestLock}
          onReleaseLock={socketState.releaseLock}
          onRevokeLock={socketState.revokeLock}
          onKickMember={socketState.kickMember}
          onLeaveRoom={socketState.leaveRoom}
          onEndRoom={socketState.endRoom}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenTranscriptLog={() => setLogOpen(true)}
          onToggleLeadWindow={handleToggleLeadWindow}
          onDismissBanner={() => socketState.setBanner(null)}
          onClearMicError={clearMicError}
          onUpdateRoomSettings={socketState.updateRoomSettings}
        />
      ) : (
        <HomeScreen
          savedName={settings.displayName}
          serverUrl={settings.serverUrl}
          connectionStatus={socketState.connectionStatus}
          isJoining={socketState.isJoining}
          banner={socketState.banner}
          onSaveName={(displayName) => updateSettings({ displayName })}
          onCreateRoom={socketState.createRoom}
          onJoinRoom={socketState.joinRoom}
          onOpenSettings={() => setSettingsOpen(true)}
          onDismissBanner={() => socketState.setBanner(null)}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        isInRoom={isInRoom}
        isLead={Boolean(isLead)}
        localSettings={settings}
        roomSettings={socketState.room?.settings}
        hotkeyStatus={hotkeyStatus}
        onUpdateLocal={updateSettings}
        onUpdateHotkey={handleUpdateHotkey}
        onUpdateRoomSettings={socketState.updateRoomSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {socketState.room && (
        <TranscriptLogModal
          open={logOpen}
          roomCode={socketState.room.roomCode}
          transcripts={socketState.room.transcripts}
          onClose={() => setLogOpen(false)}
        />
      )}
    </>
  );
}
