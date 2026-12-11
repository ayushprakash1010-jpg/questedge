"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Monitor,
  MonitorOff,
  PhoneOff,
  Maximize2,
  Minimize2,
  MessageSquare,
  X,
  Send,
  Loader2,
  Copy,
  Check,
  ShieldCheck,
  AlertCircle,
  Users,
  Volume2,
  RefreshCw,
} from "lucide-react";

interface NativeWebRtcRoomProps {
  roomName: string;
  roomUrl?: string;
  candidateJoinUrl?: string;
  signalToken?: string;
  displayName?: string;
  isAdmin?: boolean;
  onLeave?: () => void;
}

interface ChatMessage {
  id: string;
  senderName: string;
  text: string;
  time: string;
  isMe: boolean;
}

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function buildIceConfiguration(): RTCConfiguration {
  const envStun = process.env.NEXT_PUBLIC_WEBRTC_STUN_URLS
    ? process.env.NEXT_PUBLIC_WEBRTC_STUN_URLS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const stunUrls =
    envStun.length > 0
      ? envStun
      : [
          "stun:stun.l.google.com:19302",
          "stun:stun1.l.google.com:19302",
          "stun:stun2.l.google.com:19302",
          "stun:stun3.l.google.com:19302",
        ];

  const iceServers: RTCIceServer[] = stunUrls.map((urls) => ({ urls }));

  const customTurnUrl = process.env.NEXT_PUBLIC_WEBRTC_TURN_URL?.trim();
  if (customTurnUrl) {
    iceServers.push({
      urls: customTurnUrl,
      ...(process.env.NEXT_PUBLIC_WEBRTC_TURN_USERNAME
        ? { username: process.env.NEXT_PUBLIC_WEBRTC_TURN_USERNAME }
        : {}),
      ...(process.env.NEXT_PUBLIC_WEBRTC_TURN_CREDENTIAL
        ? { credential: process.env.NEXT_PUBLIC_WEBRTC_TURN_CREDENTIAL }
        : {}),
    });
  } else {
    iceServers.push(
      {
        urls: "turn:openrelay.metered.ca:80",
        username: "openrelayproject",
        credential: "openrelayproject",
      },
      {
        urls: "turn:openrelay.metered.ca:443",
        username: "openrelayproject",
        credential: "openrelayproject",
      },
      {
        urls: "turn:openrelay.metered.ca:443?transport=tcp",
        username: "openrelayproject",
        credential: "openrelayproject",
      }
    );
  }

  return {
    iceServers,
    iceCandidatePoolSize: 10,
  };
}

const ICE_SERVERS: RTCConfiguration = buildIceConfiguration();

type MediaFallbackMode = "full" | "audio-only" | "recvonly";

/** Acquires cam+mic, falling back to audio-only or view-only so hardware locks never block signaling. */
async function requestMediaWithFallback(): Promise<{
  stream: MediaStream | null;
  fallbackMode: MediaFallbackMode;
  notice: string | null;
}> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return {
      stream: null,
      fallbackMode: "recvonly",
      notice: "Media devices unavailable in this browser — joined in view-only mode.",
    };
  }

  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  const videoAttempts: MediaStreamConstraints[] = [
    {
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: audioConstraints,
    },
    { video: true, audio: true },
  ];

  let lastCamErrorName: string | undefined;
  for (const constraints of videoAttempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      return { stream, fallbackMode: "full", notice: null };
    } catch (err: any) {
      lastCamErrorName = err?.name;
    }
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    return {
      stream,
      fallbackMode: "audio-only",
      notice:
        lastCamErrorName === "NotReadableError"
          ? "Camera is already in use by another tab or app — joined with audio only."
          : "Camera unavailable — joined with audio only.",
    };
  } catch {
    return {
      stream: null,
      fallbackMode: "recvonly",
      notice: "Camera & microphone unavailable or blocked — joined in view-only mode.",
    };
  }
}

export function NativeWebRtcRoom({
  roomName,
  candidateJoinUrl,
  signalToken,
  displayName,
  isAdmin = false,
  onLeave,
}: NativeWebRtcRoomProps) {
  const cleanRoom = (roomName || "questedge-room").toLowerCase().replace(/[^a-z0-9_-]/g, "-");
  const senderRole = isAdmin ? "interviewer" : "candidate";
  const myName = displayName || (isAdmin ? "Interviewer" : "Candidate");

  // Media state
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [mediaFallbackMode, setMediaFallbackMode] = useState<"full" | "audio-only" | "recvonly">("full");

  // Connection state
  const [connectionStatus, setConnectionStatus] = useState<
    "initializing" | "waiting" | "connecting" | "connected" | "disconnected" | "error"
  >("initializing");
  const [remoteParticipantName, setRemoteParticipantName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Chat & UI state
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // WebRTC refs
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastSeqRef = useRef<number>(0);
  const pendingCandidatesRef = useRef<Array<{ item: RTCIceCandidateInit; sessionId?: string }>>([]);
  const isInitiatorRef = useRef<boolean>(isAdmin);
  const pollingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const heartbeatTimerRef = useRef<NodeJS.Timeout | null>(null);
  const candidateFlushTimerRef = useRef<NodeJS.Timeout | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const mySessionIdRef = useRef<string>(createSessionId());
  const peerSessionIdRef = useRef<string | null>(null);
  const hasAnnouncedSessionRef = useRef<boolean>(false);
  const mediaReadyRef = useRef<boolean>(false);
  const lastReadySentAtRef = useRef<number>(0);
  const lastOfferSentAtRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  // Use refs for state that signal handlers need to read without stale closures
  const connectionStatusRef = useRef(connectionStatus);
  const isChatOpenRef = useRef(isChatOpen);
  const negotiatingRef = useRef(false);
  const initiateOfferRef = useRef<((targetSessionId?: string, opts?: { iceRestart?: boolean }) => Promise<void>) | null>(null);

  // Keep refs in sync with state
  useEffect(() => { connectionStatusRef.current = connectionStatus; }, [connectionStatus]);
  useEffect(() => { isChatOpenRef.current = isChatOpen; }, [isChatOpen]);

  // Ensure remote video element plays whenever tracks or connection state update
  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (videoEl && remoteStream) {
      if (videoEl.srcObject !== remoteStream) {
        videoEl.srcObject = remoteStream;
      }
      videoEl
        .play()
        .then(() => setAutoplayBlocked(false))
        .catch((err) => {
          if (err.name === "NotAllowedError") {
            setAutoplayBlocked(true);
          }
        });
      if (remoteStream.getVideoTracks().some((t) => !t.muted && t.readyState === "live")) {
        setHasRemoteVideo(true);
      } else {
        setHasRemoteVideo(false);
      }
    }
  }, [remoteStream, connectionStatus, hasRemoteVideo]);

  // Ensure local video element plays whenever localStream updates
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch(() => {});
    }
  }, [localStream]);

  const reportRoomHttpError = useCallback((status: number) => {
    setErrorMessage(
      status === 404
        ? "This video interview room is no longer active."
        : "Video room authorization failed. Please refresh the page."
    );
    setConnectionStatus("error");
  }, []);

  // 1. Send signal helper with retry for critical handshake packets
  const sendSignal = useCallback(
    async (
      type: string,
      payload: any,
      options?: { keepalive?: boolean; retry?: boolean }
    ): Promise<boolean> => {
      const maxAttempts = options?.retry ? 3 : 1;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const res = await fetch(`/api/v2/assessment-take/video/${cleanRoom}/signal`, {
            method: "POST",
            cache: "no-store",
            keepalive: Boolean(options?.keepalive),
            headers: {
              "Content-Type": "application/json",
              ...(signalToken ? { "x-video-token": signalToken } : {}),
            },
            body: JSON.stringify({
              sender: senderRole,
              type,
              payload,
              ...(signalToken ? { roomToken: signalToken } : {}),
            }),
          });

          if (res.ok) return true;

          if ((res.status === 401 || res.status === 403 || res.status === 404) && !options?.keepalive) {
            reportRoomHttpError(res.status);
            return false;
          }

          if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          return false;
        } catch {
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          return false;
        }
      }
      return false;
    },
    [cleanRoom, reportRoomHttpError, senderRole, signalToken]
  );

  const drainPendingCandidates = useCallback(
    async (pc: RTCPeerConnection, sessionId?: string) => {
      const remaining: typeof pendingCandidatesRef.current = [];
      for (const entry of pendingCandidatesRef.current) {
        if (!sessionId || !entry.sessionId || entry.sessionId === sessionId) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(entry.item));
          } catch {
            // Ignore stale/invalid candidate
          }
        } else {
          remaining.push(entry);
        }
      }
      pendingCandidatesRef.current = remaining;
    },
    []
  );

  const announceReady = useCallback(
    async (forceReset = false, forceImmediate = false) => {
      const now = Date.now();
      if (!forceImmediate && now - lastReadySentAtRef.current < 1500) return;
      lastReadySentAtRef.current = now;
      const shouldReset = forceReset || !hasAnnouncedSessionRef.current;
      hasAnnouncedSessionRef.current = true;
      await sendSignal(
        "ready",
        {
          name: myName,
          sessionId: mySessionIdRef.current,
          reset: shouldReset,
        },
        { retry: shouldReset }
      );
    },
    [myName, sendSignal]
  );

  // Cleanly tear down the current PeerConnection without letting stale close events mutate state
  const resetPeerConnection = useCallback(() => {
    if (candidateFlushTimerRef.current) {
      clearTimeout(candidateFlushTimerRef.current);
      candidateFlushTimerRef.current = null;
    }
    negotiatingRef.current = false;
    pendingCandidatesRef.current = [];
    lastOfferSentAtRef.current = 0;

    const existing = pcRef.current;
    pcRef.current = null;
    if (existing) {
      existing.ontrack = null;
      existing.onicecandidate = null;
      existing.onconnectionstatechange = null;
      existing.oniceconnectionstatechange = null;
      existing.onsignalingstatechange = null;
      try {
        existing.close();
      } catch {
        // Ignore close errors
      }
    }

    remoteStreamRef.current = null;
    setRemoteStream(null);
    setHasRemoteVideo(false);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  const attachLocalTracks = useCallback((pc: RTCPeerConnection, isOfferer: boolean) => {
    const stream = localStreamRef.current;
    const senders = pc.getSenders();
    const transceivers = pc.getTransceivers();

    if (stream) {
      stream.getTracks().forEach((track) => {
        const alreadyAttached = senders.some((s) => s.track === track);
        if (alreadyAttached) return;

        const matchingTransceiver = transceivers.find(
          (t) =>
            t.sender.track?.kind === track.kind ||
            t.receiver.track?.kind === track.kind
        );
        if (matchingTransceiver) {
          if (matchingTransceiver.direction === "recvonly") {
            matchingTransceiver.direction = "sendrecv";
          } else if (matchingTransceiver.direction === "inactive") {
            matchingTransceiver.direction = "sendonly";
          }
          matchingTransceiver.sender.replaceTrack(track).catch(() => {});
        } else {
          try {
            pc.addTrack(track, stream);
          } catch {
            // Ignore duplicate track errors
          }
        }
      });
    }

    // Ensure the SDP offer includes both m=audio and m=video even if local device lacks camera/mic
    if (isOfferer) {
      const updatedTransceivers = pc.getTransceivers();
      (["audio", "video"] as const).forEach((kind) => {
        const hasKind = updatedTransceivers.some(
          (t) => t.sender.track?.kind === kind || t.receiver.track?.kind === kind
        );
        if (!hasKind) {
          try {
            pc.addTransceiver(kind, { direction: "recvonly" });
          } catch {
            // Ignore if not supported
          }
        }
      });
    }
  }, []);

  // 2. Create or reuse a PeerConnection for the active session
  const createPeerConnection = useCallback(() => {
    if (pcRef.current && pcRef.current.signalingState !== "closed") {
      attachLocalTracks(pcRef.current, isInitiatorRef.current);
      return pcRef.current;
    }

    const pc = new RTCPeerConnection(ICE_SERVERS);
    pcRef.current = pc;
    attachLocalTracks(pc, isInitiatorRef.current);

    // Remote track listener
    pc.ontrack = (event) => {
      if (pc !== pcRef.current) return;
      const incomingStream = event.streams && event.streams[0];
      if (incomingStream) {
        remoteStreamRef.current = incomingStream;
      } else {
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        const alreadyHasTrack = remoteStreamRef.current
          .getTracks()
          .some((t) => t.id === event.track.id);
        if (!alreadyHasTrack) {
          remoteStreamRef.current.addTrack(event.track);
        }
      }

      const activeStream = remoteStreamRef.current;
      const uiStream = new MediaStream(activeStream.getTracks());
      setRemoteStream(uiStream);
      setConnectionStatus((curr) => (curr === "connected" ? "connected" : "connecting"));

      if (event.track.kind === "video" && !event.track.muted) {
        setHasRemoteVideo(true);
      }

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = uiStream;
        remoteVideoRef.current
          .play()
          .then(() => setAutoplayBlocked(false))
          .catch((err) => {
            if (err.name === "NotAllowedError") setAutoplayBlocked(true);
          });
      }

      event.track.onunmute = () => {
        if (pc !== pcRef.current) return;
        if (event.track.kind === "video") {
          setHasRemoteVideo(true);
        }
      };

      event.track.onmute = () => {
        if (pc !== pcRef.current) return;
        if (event.track.kind === "video") {
          setHasRemoteVideo(false);
        }
      };
    };

    // ICE Candidate batching (120ms debounce) scoped to active session
    const candidateQueue: RTCIceCandidateInit[] = [];

    pc.onicecandidate = (event) => {
      if (pc !== pcRef.current) return;
      if (event.candidate && event.candidate.candidate) {
        candidateQueue.push(event.candidate.toJSON());
        if (candidateFlushTimerRef.current) {
          clearTimeout(candidateFlushTimerRef.current);
        }
        candidateFlushTimerRef.current = setTimeout(() => {
          candidateFlushTimerRef.current = null;
          if (pc !== pcRef.current || pc.signalingState === "closed") {
            candidateQueue.length = 0;
            return;
          }
          if (candidateQueue.length > 0) {
            const batch = [...candidateQueue];
            candidateQueue.length = 0;
            void sendSignal("candidate", {
              candidates: batch,
              sessionId: mySessionIdRef.current,
              ...(peerSessionIdRef.current
                ? { targetSessionId: peerSessionIdRef.current }
                : {}),
            });
          }
        }, 120);
      }
    };

    const handleIceFailure = () => {
      if (pc !== pcRef.current) return;
      if (isInitiatorRef.current) {
        if (Date.now() - lastOfferSentAtRef.current > 4000) {
          void initiateOfferRef.current?.(peerSessionIdRef.current || undefined, {
            iceRestart: true,
          });
        }
      } else {
        void announceReady(false, true);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc !== pcRef.current) return;
      const state = pc.connectionState;
      if (state === "connected") {
        setConnectionStatus("connected");
      } else if (state === "connecting") {
        setConnectionStatus((curr) => (curr === "connected" ? "connected" : "connecting"));
      } else if (state === "disconnected") {
        // Brief network blip can recover; wait briefly before showing disconnected
        setConnectionStatus((curr) => (curr === "connected" ? "connecting" : curr));
      } else if (state === "failed") {
        handleIceFailure();
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc !== pcRef.current) return;
      const iceState = pc.iceConnectionState;
      if (iceState === "connected" || iceState === "completed") {
        setConnectionStatus("connected");
      } else if (iceState === "failed") {
        handleIceFailure();
      }
    };

    return pc;
  }, [announceReady, attachLocalTracks, sendSignal]);

  const initiateOffer = useCallback(
    async (targetSessionId?: string, opts?: { iceRestart?: boolean }) => {
      if (!isInitiatorRef.current) return;
      if (negotiatingRef.current && !opts?.iceRestart) return;

      negotiatingRef.current = true;
      lastOfferSentAtRef.current = Date.now();
      setConnectionStatus((curr) => (curr === "connected" ? "connected" : "connecting"));

      try {
        const pc = createPeerConnection();
        const offer = await pc.createOffer(
          opts?.iceRestart ? { iceRestart: true } : undefined
        );
        if (pc !== pcRef.current || pc.signalingState === "closed") return;

        await pc.setLocalDescription(offer);
        await sendSignal(
          "offer",
          {
            sdp: offer.sdp,
            type: offer.type,
            name: myName,
            sessionId: mySessionIdRef.current,
            ...(targetSessionId ? { targetSessionId } : {}),
          },
          { retry: true }
        );
      } catch (err) {
        console.error("[WebRTC] Failed to create offer:", err);
      } finally {
        negotiatingRef.current = false;
      }
    },
    [createPeerConnection, myName, sendSignal]
  );

  useEffect(() => {
    initiateOfferRef.current = initiateOffer;
  }, [initiateOffer]);

  const waitForMediaReady = useCallback(async () => {
    let waited = 0;
    while (!mediaReadyRef.current && waited < 25) {
      await new Promise((r) => setTimeout(r, 100));
      waited++;
    }
  }, []);

  // 3. Handle incoming signaling messages (session-scoped so rejoins never mix states)
  const handleSignalMessage = useCallback(
    async (msg: { type: string; payload: any; sender: string }) => {
      const msgSessionId =
        msg.payload && typeof msg.payload === "object" && typeof msg.payload.sessionId === "string"
          ? msg.payload.sessionId
          : undefined;
      const targetSessionId =
        msg.payload &&
        typeof msg.payload === "object" &&
        typeof msg.payload.targetSessionId === "string"
          ? msg.payload.targetSessionId
          : undefined;

      // Drop stale targeted handshake/ICE messages meant for a prior mount session
      if (
        (msg.type === "offer" ||
          msg.type === "answer" ||
          msg.type === "candidate" ||
          msg.type === "candidates") &&
        targetSessionId &&
        targetSessionId !== mySessionIdRef.current
      ) {
        return;
      }

      switch (msg.type) {
        case "ready": {
          if (msg.payload?.name) {
            setRemoteParticipantName(msg.payload.name);
          }

          const isNewPeerSession = Boolean(
            msgSessionId && msgSessionId !== peerSessionIdRef.current
          );

          if (isInitiatorRef.current) {
            if (isNewPeerSession) {
              // Peer refreshed or rejoined: tear down any zombie PC immediately and renegotiate
              resetPeerConnection();
              peerSessionIdRef.current = msgSessionId!;
              await waitForMediaReady();
              await initiateOffer(msgSessionId);
              return;
            }

            if (msgSessionId && !peerSessionIdRef.current) {
              peerSessionIdRef.current = msgSessionId;
            }

            const pc = pcRef.current;
            if (
              pc &&
              (pc.connectionState === "connected" ||
                pc.iceConnectionState === "connected" ||
                pc.iceConnectionState === "completed")
            ) {
              return;
            }

            // Re-offer if the prior offer went unanswered or stale for >4s
            if (Date.now() - lastOfferSentAtRef.current > 4000) {
              await waitForMediaReady();
              const activePc = pcRef.current;
              const needsFreshPc =
                activePc && activePc.signalingState === "have-local-offer";
              if (needsFreshPc) {
                resetPeerConnection();
              }
              await initiateOffer(peerSessionIdRef.current || undefined);
            }
          } else {
            if (isNewPeerSession) {
              resetPeerConnection();
              peerSessionIdRef.current = msgSessionId!;
              setConnectionStatus("waiting");
              await waitForMediaReady();
              await announceReady(false, true);
              return;
            }

            if (msgSessionId && !peerSessionIdRef.current) {
              peerSessionIdRef.current = msgSessionId;
            }

            const pc = pcRef.current;
            const isAlreadyLive =
              pc &&
              (pc.connectionState === "connected" ||
                pc.iceConnectionState === "connected");
            if (!isAlreadyLive && !negotiatingRef.current) {
              await waitForMediaReady();
              await announceReady(false);
            }
          }
          break;
        }

        case "offer": {
          if (isInitiatorRef.current) return;
          if (!msg.payload?.sdp || !msg.payload?.type) return;
          negotiatingRef.current = true;
          try {
            if (msg.payload?.name) setRemoteParticipantName(msg.payload.name);
            setConnectionStatus((curr) => (curr === "connected" ? "connected" : "connecting"));

            const isNewPeer = Boolean(
              msgSessionId &&
                peerSessionIdRef.current &&
                msgSessionId !== peerSessionIdRef.current
            );
            if (msgSessionId) {
              peerSessionIdRef.current = msgSessionId;
            }

            await waitForMediaReady();

            const existingPc = pcRef.current;
            if (
              isNewPeer ||
              (existingPc && existingPc.signalingState !== "stable")
            ) {
              resetPeerConnection();
              if (msgSessionId) peerSessionIdRef.current = msgSessionId;
            }

            const pc = createPeerConnection();
            await pc.setRemoteDescription(
              new RTCSessionDescription({
                type: msg.payload.type,
                sdp: msg.payload.sdp,
              })
            );

            await drainPendingCandidates(pc, msgSessionId);

            const answer = await pc.createAnswer();
            if (pc !== pcRef.current || pc.signalingState === "closed") return;
            await pc.setLocalDescription(answer);
            await sendSignal(
              "answer",
              {
                sdp: answer.sdp,
                type: answer.type,
                name: myName,
                sessionId: mySessionIdRef.current,
                ...(msgSessionId ? { targetSessionId: msgSessionId } : {}),
              },
              { retry: true }
            );
          } catch (err) {
            console.error("[WebRTC] Failed to handle offer:", err);
          } finally {
            negotiatingRef.current = false;
          }
          break;
        }

        case "answer": {
          if (!isInitiatorRef.current) return;
          if (!msg.payload?.sdp || !msg.payload?.type) return;
          if (msgSessionId && peerSessionIdRef.current && msgSessionId !== peerSessionIdRef.current) {
            return;
          }
          try {
            if (msg.payload?.name) setRemoteParticipantName(msg.payload.name);
            const pc = pcRef.current;
            if (!pc) return;
            if (pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(
                new RTCSessionDescription({
                  type: msg.payload.type,
                  sdp: msg.payload.sdp,
                })
              );
              await drainPendingCandidates(pc, msgSessionId);
            }
          } catch (err) {
            console.error("[WebRTC] Failed to handle answer:", err);
          } finally {
            negotiatingRef.current = false;
          }
          break;
        }

        case "candidates":
        case "candidate": {
          if (msgSessionId && peerSessionIdRef.current && msgSessionId !== peerSessionIdRef.current) {
            return;
          }
          const pc = pcRef.current;
          const list: RTCIceCandidateInit[] = Array.isArray(msg.payload)
            ? msg.payload
            : Array.isArray(msg.payload?.candidates)
              ? msg.payload.candidates
              : [msg.payload];

          for (const item of list) {
            if (!item || !item.candidate) continue;
            try {
              if (pc && pc.remoteDescription && pc.remoteDescription.type) {
                await pc.addIceCandidate(new RTCIceCandidate(item));
              } else {
                pendingCandidatesRef.current.push({ item, sessionId: msgSessionId });
              }
            } catch {
              // Ignore duplicate/invalid candidates
            }
          }
          break;
        }

        case "chat": {
          const chatData = msg.payload;
          setChatMessages((prev) => [
            ...prev,
            {
              id: `${Date.now()}_${Math.random()}`,
              senderName: chatData.senderName || "Guest",
              text: chatData.text,
              time:
                chatData.time ||
                new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              isMe: false,
            },
          ]);
          if (!isChatOpenRef.current) {
            setUnreadCount((c) => c + 1);
          }
          break;
        }

        case "bye": {
          // Ignore stale 'bye' signals from a previous session
          if (
            msgSessionId &&
            (!peerSessionIdRef.current || msgSessionId !== peerSessionIdRef.current)
          ) {
            return;
          }
          resetPeerConnection();
          peerSessionIdRef.current = null;
          setConnectionStatus("waiting");
          break;
        }
      }
    },
    [
      announceReady,
      createPeerConnection,
      drainPendingCandidates,
      initiateOffer,
      myName,
      resetPeerConnection,
      sendSignal,
      waitForMediaReady,
    ]
  );

  // 4. Acquire Local Camera and Mic with automatic audio-only / view-only fallbacks
  //    so testing two profiles on the same laptop or restricted hardware never blocks joining
  const acquireLocalMedia = useCallback(
    async (renegotiateIfLive = false) => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }

      const { stream, fallbackMode, notice } = await requestMediaWithFallback();

      if (!isMountedRef.current) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);
      setMediaFallbackMode(fallbackMode);
      setMediaNotice(notice);
      setIsVideoOff(fallbackMode !== "full" || !stream?.getVideoTracks().length);
      setIsMuted(fallbackMode === "recvonly" || !stream?.getAudioTracks().length);
      mediaReadyRef.current = true;

      if (localVideoRef.current && stream) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }

      createPeerConnection();

      if (connectionStatusRef.current === "initializing" || connectionStatusRef.current === "error") {
        setConnectionStatus("waiting");
      }

      await announceReady(!hasAnnouncedSessionRef.current, true);
      if (renegotiateIfLive && isInitiatorRef.current && peerSessionIdRef.current) {
        await initiateOffer(peerSessionIdRef.current, { iceRestart: false });
      }
    },
    [announceReady, createPeerConnection, initiateOffer]
  );

  // 5. Polling signaling server with backoff + session health check
  useEffect(() => {
    let isCancelled = false;
    let backoffCount = 0;

    const pollSignals = async () => {
      if (isCancelled) return;
      if (backoffCount > 0) {
        backoffCount--;
      } else {
        try {
          const res = await fetch(
            `/api/v2/assessment-take/video/${cleanRoom}/signal?sender=${senderRole}&since=${lastSeqRef.current}`,
            {
              cache: "no-store",
              ...(signalToken ? { headers: { "x-video-token": signalToken } } : {}),
            }
          );
          if (res.status === 429) {
            backoffCount = 2;
          } else if (res.status === 401 || res.status === 403 || res.status === 404) {
            reportRoomHttpError(res.status);
            return;
          } else if (res.ok) {
            const data = await res.json();
            if (data.messages && Array.isArray(data.messages)) {
              for (const msg of data.messages) {
                if (msg.id > lastSeqRef.current) {
                  lastSeqRef.current = msg.id;
                }
                await handleSignalMessage(msg);
              }
            }
          }
        } catch {
          // Silently retry
        }
      }

      if (!isCancelled) {
        const delayMs = connectionStatusRef.current === "connected" ? 2500 : 1200;
        pollingTimerRef.current = setTimeout(pollSignals, delayMs);
      }
    };

    void pollSignals();

    return () => {
      isCancelled = true;
      if (pollingTimerRef.current) clearTimeout(pollingTimerRef.current);
    };
  }, [cleanRoom, handleSignalMessage, reportRoomHttpError, senderRole, signalToken]);

  // 6. Initialize media, periodic presence heartbeat, and unload bye cleanup
  useEffect(() => {
    isMountedRef.current = true;
    mySessionIdRef.current = createSessionId();
    peerSessionIdRef.current = null;
    hasAnnouncedSessionRef.current = false;
    mediaReadyRef.current = false;
    lastSeqRef.current = 0;

    void acquireLocalMedia(false);

    heartbeatTimerRef.current = setInterval(() => {
      const status = connectionStatusRef.current;
      if (!mediaReadyRef.current) return;
      if (status === "waiting" || status === "connecting") {
        void announceReady(false);
      }
    }, 3000);

    const handlePageHide = () => {
      void sendSignal(
        "bye",
        { sessionId: mySessionIdRef.current },
        { keepalive: true }
      );
    };
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", handlePageHide);
    }

    return () => {
      isMountedRef.current = false;
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", handlePageHide);
      }
      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
      void sendSignal(
        "bye",
        { sessionId: mySessionIdRef.current },
        { keepalive: true }
      );
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      resetPeerConnection();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReconnect = useCallback(async () => {
    setErrorMessage(null);
    setConnectionStatus("initializing");
    resetPeerConnection();
    peerSessionIdRef.current = null;
    mySessionIdRef.current = createSessionId();
    hasAnnouncedSessionRef.current = false;
    mediaReadyRef.current = false;
    await acquireLocalMedia(false);
  }, [acquireLocalMedia, resetPeerConnection]);

  // Toggle Mute Audio
  const toggleMute = () => {
    if (!localStream || localStream.getAudioTracks().length === 0) {
      void acquireLocalMedia(true);
      return;
    }
    const newMuted = !isMuted;
    localStream.getAudioTracks().forEach((track) => {
      track.enabled = !newMuted;
    });
    setIsMuted(newMuted);
  };

  // Toggle Video / Camera
  const toggleVideo = () => {
    if (!localStream || localStream.getVideoTracks().length === 0) {
      void acquireLocalMedia(true);
      return;
    }
    const newVideoOff = !isVideoOff;
    localStream.getVideoTracks().forEach((track) => {
      track.enabled = !newVideoOff;
    });
    setIsVideoOff(newVideoOff);
  };

  // Toggle Screen Sharing
  const toggleScreenShare = async () => {
    const pc = pcRef.current;
    if (!pc) return;

    if (!isScreenSharing) {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        const screenTrack = screenStream.getVideoTracks()[0];
        if (!screenTrack) return;

        const videoTransceiver = pc
          .getTransceivers()
          .find(
            (t) =>
              t.sender.track?.kind === "video" || t.receiver.track?.kind === "video"
          );
        if (videoTransceiver) {
          if (videoTransceiver.direction === "recvonly") {
            videoTransceiver.direction = "sendrecv";
          }
          await videoTransceiver.sender.replaceTrack(screenTrack);
          if (isInitiatorRef.current && peerSessionIdRef.current) {
            await initiateOffer(peerSessionIdRef.current);
          } else {
            await announceReady(false, true);
          }
        } else {
          pc.addTrack(screenTrack, screenStream);
          if (isInitiatorRef.current && peerSessionIdRef.current) {
            await initiateOffer(peerSessionIdRef.current);
          }
        }

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = screenStream;
          localVideoRef.current.play().catch(() => {});
        }

        screenTrack.onended = () => {
          void revertToCamera();
        };

        setIsScreenSharing(true);
      } catch (err) {
        console.warn("[WebRTC] Screen share cancelled or failed:", err);
      }
    } else {
      await revertToCamera();
    }
  };

  const revertToCamera = async () => {
    const pc = pcRef.current;
    if (!pc) return;

    const cameraTrack = localStream?.getVideoTracks()[0] || null;
    const videoTransceiver = pc
      .getTransceivers()
      .find(
        (t) =>
          t.sender.track?.kind === "video" || t.receiver.track?.kind === "video"
      );
    if (videoTransceiver) {
      await videoTransceiver.sender.replaceTrack(cameraTrack).catch(() => {});
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
      if (localStream) {
        localVideoRef.current.play().catch(() => {});
      }
    }
    setIsScreenSharing(false);
  };

  // Send In-Call Chat Message
  const sendChatMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim()) return;

    const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const textToSend = inputText.trim();

    sendSignal("chat", {
      senderName: myName,
      text: textToSend,
      time: timeStr,
    });

    setChatMessages((prev) => [
      ...prev,
      {
        id: `${Date.now()}_me`,
        senderName: myName,
        text: textToSend,
        time: timeStr,
        isMe: true,
      },
    ]);

    setInputText("");
  };

  // Fullscreen toggle
  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const copyCandidateLink = () => {
    if (typeof window === "undefined") return;
    navigator.clipboard.writeText(candidateJoinUrl || window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex-1 min-h-[520px] bg-slate-950 rounded-2xl overflow-hidden shadow-2xl flex flex-col border border-slate-800 select-none"
    >
      {/* ── Top Bar Status Badges ──────────────────────────────── */}
      <div className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          {connectionStatus === "connected" ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 backdrop-blur-md border border-slate-700/60 text-[11px] text-emerald-400 font-semibold shadow-lg">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              HD P2P Encrypted • Live
            </div>
          ) : connectionStatus === "connecting" ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 backdrop-blur-md border border-teal-700/60 text-[11px] text-teal-400 font-semibold shadow-lg">
              <Loader2 className="h-3 w-3 animate-spin text-teal-400" />
              Establishing Peer Connection...
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 backdrop-blur-md border border-amber-600/60 text-[11px] text-amber-300 font-semibold shadow-lg">
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-ping" />
              Waiting for {isAdmin ? "Candidate" : "Interviewer"}...
            </div>
          )}
        </div>

        {remoteParticipantName && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/80 backdrop-blur-md border border-slate-800 text-xs text-slate-300 font-medium">
            <Users className="h-3.5 w-3.5 text-emerald-400" />
            {remoteParticipantName}
          </div>
        )}
      </div>

      {/* ── Hardware Fallback Notice Banner ────────────────────── */}
      {mediaNotice && connectionStatus !== "error" && (
        <div className="absolute top-14 left-4 right-4 sm:right-auto z-20 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-950/90 border border-amber-500/40 text-[11px] text-amber-200 shadow-lg max-w-md">
          <AlertCircle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="flex-1">{mediaNotice}</span>
          <button
            type="button"
            onClick={() => void acquireLocalMedia(true)}
            className="px-2 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Autoplay Blocked Banner ────────────────────────────── */}
      {autoplayBlocked && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-2xl cursor-pointer transition-all animate-bounce">
          <Volume2 className="h-4 w-4" />
          <button
            onClick={() => {
              if (remoteVideoRef.current) {
                remoteVideoRef.current.play().then(() => setAutoplayBlocked(false));
              }
            }}
          >
            Click anywhere to enable live audio & video
          </button>
        </div>
      )}

      {/* ── Main Video Area (Remote or Waiting Radar) ──────────── */}
      <div className="relative flex-1 w-full h-full bg-slate-950 flex items-center justify-center overflow-hidden">
        {/* Remote Video element */}
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            connectionStatus === "connected"
              ? "opacity-100"
              : "opacity-0 absolute pointer-events-none"
          }`}
        />

        {/* Connected but waiting for incoming camera track */}
        {connectionStatus === "connected" && !hasRemoteVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center max-w-sm mx-auto space-y-4 z-10 pointer-events-none">
            <div className="h-16 w-16 rounded-full bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
              <Users className="h-8 w-8" />
            </div>
            <div>
              <h3 className="text-white font-bold text-base">{remoteParticipantName || "Peer"} Connected</h3>
              <p className="text-slate-400 text-xs mt-1">
                Audio connected — peer camera is off or in audio-only mode.
              </p>
            </div>
          </div>
        )}

        {/* Waiting / Radar Screen */}
        {connectionStatus !== "connected" &&
          connectionStatus !== "error" &&
          connectionStatus !== "disconnected" && (
          <div className="flex flex-col items-center justify-center p-8 text-center max-w-sm space-y-5 z-10">
            <div className="relative flex items-center justify-center">
              <div className="absolute h-24 w-24 rounded-full bg-teal-500/10 animate-ping" />
              <div className="h-20 w-20 rounded-full bg-gradient-to-tr from-teal-600 to-emerald-700 text-white flex items-center justify-center shadow-xl shadow-teal-700/30">
                <VideoIcon className="h-9 w-9" />
              </div>
            </div>

            <div>
              <h3 className="text-white font-bold text-lg">
                {connectionStatus === "connecting"
                  ? "Connecting to Peer..."
                  : isAdmin
                  ? "Waiting for Candidate to Join"
                  : "Waiting for Interviewer..."}
              </h3>
              <p className="text-slate-400 text-xs mt-1 leading-relaxed">
                {isAdmin
                  ? "Share the interview link with the candidate. As soon as they open it, you will connect automatically."
                  : "The interviewer has been notified. Please make sure your camera and microphone are ready."}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {isAdmin && (
                <button
                  onClick={copyCandidateLink}
                  className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-teal-400 text-xs font-semibold rounded-xl shadow transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Link Copied!" : "Copy Candidate Link"}
                </button>
              )}
              <button
                onClick={() => void handleReconnect()}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold rounded-xl shadow transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Signal
              </button>
            </div>
          </div>
        )}

        {/* Disconnected Overlay */}
        {connectionStatus === "disconnected" && (
          <div className="flex flex-col items-center justify-center p-8 text-center max-w-sm space-y-4 z-10">
            <div className="h-14 w-14 rounded-2xl bg-slate-800 text-slate-300 flex items-center justify-center">
              <PhoneOff className="h-7 w-7" />
            </div>
            <div>
              <h3 className="text-white font-bold text-lg">You Left the Call</h3>
              <p className="text-slate-400 text-xs mt-1">
                Click below to rejoin the interview room anytime.
              </p>
            </div>
            <button
              onClick={() => void handleReconnect()}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl shadow transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Rejoin Call
            </button>
          </div>
        )}

        {/* Error Overlay */}
        {connectionStatus === "error" && (
          <div className="flex flex-col items-center justify-center p-8 text-center max-w-md space-y-4 z-10">
            <div className="h-14 w-14 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center">
              <AlertCircle className="h-8 w-8" />
            </div>
            <h3 className="text-white font-bold text-lg">Video Room Error</h3>
            <p className="text-slate-400 text-xs leading-relaxed">{errorMessage}</p>
            <button
              onClick={() => void handleReconnect()}
              className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-xl shadow transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try Reconnecting
            </button>
          </div>
        )}

        {/* ── Picture-in-Picture Local Video ──────────────────── */}
        <div className="absolute bottom-20 right-4 z-20 w-40 sm:w-48 aspect-video rounded-2xl overflow-hidden shadow-2xl border-2 border-slate-700/80 bg-slate-900 group">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover transition-opacity ${
              isVideoOff || !localStream || mediaFallbackMode !== "full"
                ? "opacity-0"
                : "opacity-100"
            }`}
            style={{ transform: isScreenSharing ? "none" : "scaleX(-1)" }}
          />
          {(isVideoOff || !localStream || mediaFallbackMode !== "full") && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-400 text-xs space-y-1">
              <VideoOff className="h-6 w-6 text-slate-500" />
              <span className="text-[10px]">
                {mediaFallbackMode === "audio-only"
                  ? "Audio Only"
                  : mediaFallbackMode === "recvonly"
                  ? "View Only"
                  : "Camera Off"}
              </span>
            </div>
          )}
          <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-slate-950/80 backdrop-blur-md text-[10px] text-slate-200 font-semibold truncate max-w-[120px]">
            {myName} (You)
          </div>
        </div>

        {/* ── Sliding Chat Drawer ─────────────────────────────── */}
        {isChatOpen && (
          <div className="absolute top-0 right-0 bottom-16 w-80 max-w-full bg-slate-900/95 backdrop-blur-xl border-l border-slate-800 z-30 flex flex-col shadow-2xl">
            {/* Header */}
            <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-xs">
                <MessageSquare className="h-4 w-4 text-teal-400" />
                In-Call Meeting Chat
              </div>
              <button
                onClick={() => setIsChatOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 p-3 overflow-y-auto space-y-2.5 text-xs">
              {chatMessages.length === 0 ? (
                <div className="text-center text-slate-500 pt-10 text-[11px]">
                  No messages yet. Send a link, code snippet, or note to everyone in the room.
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.isMe ? "items-end" : "items-start"}`}
                  >
                    <div className="text-[10px] text-slate-400 mb-0.5 px-1">
                      {msg.isMe ? "You" : msg.senderName} • {msg.time}
                    </div>
                    <div
                      className={`px-3 py-2 rounded-2xl max-w-[85%] break-words leading-relaxed ${
                        msg.isMe
                          ? "bg-teal-700 text-white rounded-br-none"
                          : "bg-slate-800 text-slate-200 rounded-bl-none"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Input */}
            <form onSubmit={sendChatMessage} className="p-3 border-t border-slate-800 flex gap-2">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
              <button
                type="submit"
                disabled={!inputText.trim()}
                className="p-2 bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white rounded-xl transition-all"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* ── Floating Controls Bar ──────────────────────────────── */}
      <div className="h-16 bg-slate-900/90 backdrop-blur-md border-t border-slate-800 flex items-center justify-between px-4 sm:px-6 z-20">
        {/* Left: Branding & Status */}
        <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span className="font-semibold text-slate-300">QuestEdge WebRTC</span>
        </div>

        {/* Center: Controls Pill */}
        <div className="flex items-center gap-2 mx-auto">
          {/* Mute Mic */}
          <button
            onClick={toggleMute}
            title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
            className={`p-3 rounded-2xl transition-all shadow-md ${
              isMuted
                ? "bg-rose-600 hover:bg-rose-700 text-white"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200"
            }`}
          >
            {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          {/* Toggle Camera */}
          <button
            onClick={toggleVideo}
            title={isVideoOff ? "Turn Camera On" : "Turn Camera Off"}
            className={`p-3 rounded-2xl transition-all shadow-md ${
              isVideoOff
                ? "bg-rose-600 hover:bg-rose-700 text-white"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200"
            }`}
          >
            {isVideoOff ? <VideoOff className="h-5 w-5" /> : <VideoIcon className="h-5 w-5" />}
          </button>

          {/* Screen Share */}
          <button
            onClick={toggleScreenShare}
            title={isScreenSharing ? "Stop Sharing" : "Share Screen"}
            className={`p-3 rounded-2xl transition-all shadow-md ${
              isScreenSharing
                ? "bg-teal-700 hover:bg-teal-800 text-white"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200"
            }`}
          >
            {isScreenSharing ? <MonitorOff className="h-5 w-5" /> : <Monitor className="h-5 w-5" />}
          </button>

          {/* Chat Toggle */}
          <button
            onClick={() => {
              setIsChatOpen(!isChatOpen);
              if (!isChatOpen) setUnreadCount(0);
            }}
            title="Toggle Chat"
            className="relative p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-all shadow-md"
          >
            <MessageSquare className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 h-5 min-w-[20px] px-1 bg-teal-700 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
            className="p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-all shadow-md"
          >
            {isFullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
          </button>

          {/* Leave Call */}
          <button
            onClick={() => {
              void sendSignal(
                "bye",
                { sessionId: mySessionIdRef.current },
                { keepalive: true }
              );
              if (localStreamRef.current) {
                localStreamRef.current.getTracks().forEach((t) => t.stop());
                localStreamRef.current = null;
              }
              setLocalStream(null);
              resetPeerConnection();
              peerSessionIdRef.current = null;
              setConnectionStatus("disconnected");
              onLeave?.();
            }}
            title="Leave Call"
            className="p-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white transition-all shadow-md ml-2"
          >
            <PhoneOff className="h-5 w-5" />
          </button>
        </div>

        {/* Right: Connection Status Badge */}
        <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
          <span
            className={`h-2 w-2 rounded-full ${
              connectionStatus === "connected"
                ? "bg-emerald-400"
                : connectionStatus === "connecting"
                ? "bg-teal-400 animate-pulse"
                : "bg-amber-400"
            }`}
          />
          Peer-to-Peer
        </div>
      </div>
    </div>
  );
}
