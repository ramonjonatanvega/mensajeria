import { useEffect, useRef, useState } from 'react';
import { PhoneOff, Mic, MicOff, Video, VideoOff, Users, ShieldCheck } from 'lucide-react';
import { Socket } from 'socket.io-client';

export interface GroupCallParticipant {
  peerId: string;
  name: string;
  avatar: string;
  stream?: MediaStream | null;
}

interface GroupCallPanelProps {
  socket: Socket | null;
  callId: string;
  roomName: string;
  myName: string;
  myAvatar: string;
  withVideo: boolean;
  onEndGroupCall: () => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function RemoteParticipantTile({
  participant,
  withVideo
}: {
  participant: GroupCallParticipant;
  withVideo: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!participant.stream) return;
    if (videoRef.current) {
      videoRef.current.srcObject = participant.stream;
      videoRef.current.play().catch(() => {});
    }
    if (audioRef.current) {
      audioRef.current.srcObject = participant.stream;
      audioRef.current.play().catch(() => {});
    }
  }, [participant.stream]);

  const hasPhoto = participant.avatar?.startsWith('data:image') || participant.avatar?.startsWith('http');
  const hasVideoTrack = Boolean(withVideo && participant.stream && participant.stream.getVideoTracks().length > 0);

  return (
    <div className="relative rounded-3xl overflow-hidden bg-gradient-to-b from-[#0e3454] to-[#081d30] border border-white/20 shadow-xl flex flex-col items-center justify-center p-4 min-h-[165px]">
      <audio ref={audioRef} autoPlay playsInline className="hidden" />

      {hasVideoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full p-0.5 bg-gradient-to-tr from-[#0ea5e9] via-white to-[#22c55e] shadow-lg overflow-hidden">
          {hasPhoto ? (
            <img src={participant.avatar} alt={participant.name} className="w-full h-full rounded-full object-cover" />
          ) : (
            <div className="w-full h-full rounded-full bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center text-2xl font-black text-[#0369a1]">
              {participant.name.slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>
      )}

      <div className="relative z-10 mt-auto pt-2 w-full flex items-center justify-center">
        <span className="px-3 py-1 rounded-full bg-black/50 backdrop-blur-md text-xs font-extrabold text-white truncate max-w-[90%] border border-white/15">
          {participant.name}
        </span>
      </div>
    </div>
  );
}

export function GroupCallPanel({
  socket,
  callId,
  roomName,
  myName,
  myAvatar,
  withVideo,
  onEndGroupCall
}: GroupCallPanelProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const hasEndedRef = useRef(false);
  const onEndRef = useRef(onEndGroupCall);

  const [participants, setParticipants] = useState<GroupCallParticipant[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(withVideo);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    onEndRef.current = onEndGroupCall;
  }, [onEndGroupCall]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const cleanupGroupCall = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        track.enabled = false;
        track.stop();
      });
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.pause();
      localVideoRef.current.srcObject = null;
    }
    peersRef.current.forEach((pc) => {
      pc.getSenders().forEach((s) => s.track?.stop());
      if (pc.signalingState !== 'closed') pc.close();
    });
    peersRef.current.clear();
    pendingIceRef.current.clear();
  };

  useEffect(() => {
    if (!socket || !callId) return;
    hasEndedRef.current = false;

    const stun1 = atob('c3R1bjpzdHVuLmwuZ29vZ2xlLmNvbToxOTMwMg==');
    const stun2 = atob('c3R1bjpzdHVuMS5sLmdvb2dsZS5jb206MTkzMDI=');
    const stun3 = atob('c3R1bjpzdHVuMi5sLmdvb2dsZS5jb206MTkzMDI=');

    const createPeerConnection = (peerId: string, peerName: string, peerAvatar: string) => {
      const existing = peersRef.current.get(peerId);
      if (existing && existing.signalingState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: stun1 }, { urls: stun2 }, { urls: stun3 }]
      });
      peersRef.current.set(peerId, pc);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socket.emit('group_call:ice', {
            callId,
            to: peerId,
            candidate: e.candidate
          });
        }
      };

      pc.ontrack = (e) => {
        const remoteStream = e.streams[0] || new MediaStream([e.track]);
        setParticipants((prev) => {
          const idx = prev.findIndex((p) => p.peerId === peerId);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], name: peerName || copy[idx].name, avatar: peerAvatar || copy[idx].avatar, stream: remoteStream };
            return copy;
          }
          return [...prev, { peerId, name: peerName, avatar: peerAvatar, stream: remoteStream }];
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          peersRef.current.delete(peerId);
          setParticipants((prev) => prev.filter((p) => p.peerId !== peerId));
        }
      };

      setParticipants((prev) =>
        prev.some((p) => p.peerId === peerId)
          ? prev
          : [...prev, { peerId, name: peerName, avatar: peerAvatar, stream: null }]
      );

      return pc;
    };

    const flushIceForPeer = async (peerId: string, pc: RTCPeerConnection) => {
      const queue = pendingIceRef.current.get(peerId) || [];
      while (queue.length > 0) {
        const cand = queue.shift();
        if (cand) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            // Ignorar duplicado
          }
        }
      }
    };

    const handlePeerJoined = async (data: { callId: string; peerId: string; peerName: string; peerAvatar: string }) => {
      if (data.callId !== callId || !data.peerId) return;
      try {
        const pc = createPeerConnection(data.peerId, data.peerName, data.peerAvatar);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('group_call:offer', {
          callId,
          to: data.peerId,
          offer,
          withVideo
        });
      } catch {
        // Ignorar error puntual
      }
    };

    const handleOffer = async (data: { callId: string; fromId: string; senderName: string; senderAvatar: string; offer: RTCSessionDescriptionInit }) => {
      if (data.callId !== callId || !data.fromId) return;
      try {
        const pc = createPeerConnection(data.fromId, data.senderName, data.senderAvatar);
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        await flushIceForPeer(data.fromId, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('group_call:answer', {
          callId,
          to: data.fromId,
          answer
        });
      } catch {
        // Ignorar
      }
    };

    const handleAnswer = async (data: { callId: string; fromId: string; answer: RTCSessionDescriptionInit }) => {
      if (data.callId !== callId || !data.fromId) return;
      const pc = peersRef.current.get(data.fromId);
      if (!pc || pc.signalingState === 'stable' || pc.signalingState === 'closed') return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
        await flushIceForPeer(data.fromId, pc);
      } catch {
        // Ignorar
      }
    };

    const handleIce = async (data: { callId: string; fromId: string; candidate: RTCIceCandidateInit }) => {
      if (data.callId !== callId || !data.fromId || !data.candidate) return;
      const pc = peersRef.current.get(data.fromId);
      if (!pc || !pc.remoteDescription) {
        const list = pendingIceRef.current.get(data.fromId) || [];
        list.push(data.candidate);
        pendingIceRef.current.set(data.fromId, list);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch {
        // Ignorar
      }
    };

    const handlePeerLeft = (data: { callId: string; peerId: string }) => {
      if (data.callId !== callId || !data.peerId) return;
      const pc = peersRef.current.get(data.peerId);
      if (pc && pc.signalingState !== 'closed') pc.close();
      peersRef.current.delete(data.peerId);
      setParticipants((prev) => prev.filter((p) => p.peerId !== data.peerId));
    };

    socket.on('group_call:peer_joined', handlePeerJoined);
    socket.on('group_call:offer', handleOffer);
    socket.on('group_call:answer', handleAnswer);
    socket.on('group_call:ice', handleIce);
    socket.on('group_call:peer_left', handlePeerLeft);

    const initLocalAndJoin = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: withVideo ? { facingMode: 'user' } : false
        });
        if (hasEndedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
      } catch {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
          localStreamRef.current = audioOnly;
        } catch {
          // Continuar como oyente si no hay micrófono
        }
      }

      if (!hasEndedRef.current) {
        socket.emit('group_call:join', { callId });
      }
    };

    initLocalAndJoin();

    return () => {
      hasEndedRef.current = true;
      socket.off('group_call:peer_joined', handlePeerJoined);
      socket.off('group_call:offer', handleOffer);
      socket.off('group_call:answer', handleAnswer);
      socket.off('group_call:ice', handleIce);
      socket.off('group_call:peer_left', handlePeerLeft);
      socket.emit('group_call:leave', { callId });
      cleanupGroupCall();
    };
  }, [socket, callId, withVideo]);

  const toggleMic = () => {
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !micOn;
    });
    setMicOn(!micOn);
  };

  const toggleCam = () => {
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !camOn;
    });
    setCamOn(!camOn);
  };

  const leaveCall = () => {
    if (!hasEndedRef.current) {
      hasEndedRef.current = true;
      socket?.emit('group_call:leave', { callId });
      cleanupGroupCall();
      onEndRef.current();
    }
  };

  const hasMyPhoto = myAvatar?.startsWith('data:image') || myAvatar?.startsWith('http');

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-[#07192c] via-[#0c2d48] to-[#081b2e] text-white p-4 sm:p-6 select-none overflow-hidden">
      {/* Cabecera de llamada grupal */}
      <div className="flex flex-col items-center text-center pt-2">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/12 border border-white/20 text-xs font-bold text-sky-200 mb-2 backdrop-blur-md">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>{withVideo ? 'Videollamada grupal · Kovio+' : 'Llamada grupal · Kovio+'}</span>
        </div>

        <h2 className="text-xl sm:text-2xl font-black tracking-tight truncate max-w-md">{roomName}</h2>
        <p className="text-xs font-bold text-emerald-300 mt-1 flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5" />
          <span>{participants.length + 1} participante(s) · {formatDuration(elapsedSeconds)}</span>
        </p>
      </div>

      {/* Mosaico de participantes (Tú + contactos unidos) */}
      <div className="my-auto py-3 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-4xl w-full mx-auto">
        {/* Mi tarjeta */}
        <div className="relative rounded-3xl overflow-hidden bg-gradient-to-b from-[#113d63] to-[#0a253d] border-2 border-emerald-400/50 shadow-xl flex flex-col items-center justify-center p-4 min-h-[165px]">
          {withVideo ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full p-0.5 bg-gradient-to-tr from-[#22c55e] via-white to-[#0ea5e9] shadow-lg overflow-hidden">
              {hasMyPhoto ? (
                <img src={myAvatar} alt={myName} className="w-full h-full rounded-full object-cover" />
              ) : (
                <div className="w-full h-full rounded-full bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center text-2xl font-black text-[#0369a1]">
                  {myName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
          )}

          <div className="relative z-10 mt-auto pt-2 w-full flex items-center justify-center">
            <span className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-md text-xs font-extrabold text-emerald-200 border border-white/15">
              Tú ({myName})
            </span>
          </div>
        </div>

        {/* Tarjetas de los demás participantes */}
        {participants.map((p) => (
          <RemoteParticipantTile key={p.peerId} participant={p} withVideo={withVideo} />
        ))}

        {participants.length === 0 && (
          <div className="rounded-3xl border border-dashed border-white/25 bg-white/5 flex flex-col items-center justify-center p-4 text-center min-h-[165px]">
            <p className="text-xs font-bold text-sky-200 animate-pulse">Esperando a que se unan los invitados...</p>
          </div>
        )}
      </div>

      {/* Barra inferior de controles */}
      <div className="pb-3 flex flex-col items-center">
        <div className="flex items-center justify-center gap-5 px-6 py-3.5 rounded-full bg-white/12 backdrop-blur-xl border border-white/20 shadow-2xl">
          <button
            type="button"
            onClick={toggleMic}
            title={micOn ? 'Silenciar micrófono' : 'Activar micrófono'}
            className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer shadow-lg ${
              micOn ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-white text-slate-900'
            }`}
          >
            {micOn ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6" />}
          </button>

          {withVideo && (
            <button
              type="button"
              onClick={toggleCam}
              title={camOn ? 'Apagar cámara' : 'Encender cámara'}
              className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer shadow-lg ${
                camOn ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-white text-slate-900'
              }`}
            >
              {camOn ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
            </button>
          )}

          <button
            type="button"
            onClick={leaveCall}
            title="Salir de la llamada grupal"
            className="w-15 h-15 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shadow-[0_0_25px_rgba(239,68,68,0.65)] transition cursor-pointer"
          >
            <PhoneOff className="w-7 h-7" />
          </button>
        </div>
      </div>
    </div>
  );
}
