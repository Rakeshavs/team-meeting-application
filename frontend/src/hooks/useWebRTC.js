import { useState, useEffect, useRef, useCallback } from 'react';
import {
  closeCallHistoryEntry,
  getPreJoinMediaState,
  getPreferredMediaConstraints,
  upsertCallHistoryEntry,
} from '../utils/meetingUtils';
import { buildWebSocketUrl } from '../utils/api';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:stun.voiparound.com' },
    { urls: 'stun:stun.voipstunt.com' },
    { urls: 'stun:stun.vuse-beheer.nl' },
    ...(import.meta.env.VITE_TURN_URL
      ? [
          {
            urls: import.meta.env.VITE_TURN_URL,
            username: import.meta.env.VITE_TURN_USERNAME || undefined,
            credential: import.meta.env.VITE_TURN_CREDENTIAL || undefined,
          },
        ]
      : []),
  ],
  iceCandidatePoolSize: 10,
};

function getStableClientId(roomId) {
  const storageKey = `meeting_client_${roomId}`;
  const existingId = sessionStorage.getItem(storageKey);

  if (existingId) {
    return existingId;
  }

  const nextId = Math.random().toString(36).substring(2, 10);
  sessionStorage.setItem(storageKey, nextId);
  return nextId;
}

function getDisplayName(roomId, isHost) {
  const storageKey = `meeting_name_${roomId}`;
  const existingName = sessionStorage.getItem(storageKey);

  if (existingName) {
    return existingName;
  }

  try {
    const user = JSON.parse(localStorage.getItem('user'));
    if (user && user.name) {
      sessionStorage.setItem(storageKey, user.name);
      return user.name;
    }
  } catch (e) {
    console.debug('No logged in user for display name');
  }

  const generatedName = isHost ? 'Host' : `Participant ${getStableClientId(roomId).slice(-4).toUpperCase()}`;
  sessionStorage.setItem(storageKey, generatedName);
  return generatedName;
}

export function useWebRTC(roomId, options = {}) {
  const {
    acquireMedia = true,
    autoJoin = true,
    initialRole,
  } = options;

  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [messages, setMessages] = useState([]);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [participantsMetadata, setParticipantsMetadata] = useState({});
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [activeJoinRequests, setActiveJoinRequests] = useState([]);
  const initialMediaState = useRef(getPreJoinMediaState(roomId));
  const [isAudioEnabled, setIsAudioEnabled] = useState(initialMediaState.current.audioEnabled);
  const [isVideoEnabled, setIsVideoEnabled] = useState(initialMediaState.current.videoEnabled);

  const isHost = useRef(
    initialRole === 'host' ||
    (
      initialRole !== 'participant' &&
      sessionStorage.getItem(`meeting_role_${roomId}`) === 'host'
    ) ||
    (
      initialRole !== 'participant' &&
      !sessionStorage.getItem(`meeting_role_${roomId}`) &&
      localStorage.getItem(`meeting_host_${roomId}`) === 'true'
    )
  );
  const clientId = useRef(getStableClientId(roomId));
  const displayName = useRef(getDisplayName(roomId, isHost.current));
  const ws = useRef(null);
  const peerConnections = useRef({});
  const originalStream = useRef(null);
  const activeStreamsRef = useRef([]);
  const joinedRoomRef = useRef(false);
  const activeSessionIdsRef = useRef({});
  const joinRoomCallbackRef = useRef(null);
  const handleSignalingDataRef = useRef(null);
  const pendingMessagesRef = useRef([]);
  const pendingCandidates = useRef({});

  const addMessage = useCallback((msg) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const getSessionId = useCallback((participantId) => activeSessionIdsRef.current[participantId], []);

  const startSessionTracking = useCallback((participantId, name, role = 'participant') => {
    if (activeSessionIdsRef.current[participantId]) {
      return;
    }

    const sessionId = `${roomId}-${participantId}-${Date.now()}`;
    activeSessionIdsRef.current[participantId] = sessionId;

    upsertCallHistoryEntry({
      sessionId,
      roomId,
      participantId,
      name,
      role,
      entryTime: new Date().toISOString(),
    });
  }, [roomId]);

  const endSessionTracking = useCallback((participantId) => {
    const sessionId = getSessionId(participantId);

    if (!sessionId) {
      return;
    }

    closeCallHistoryEntry(sessionId);
    delete activeSessionIdsRef.current[participantId];
  }, [getSessionId]);

  const sendSignalingMessage = useCallback((msg) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(msg));
      return;
    }

    pendingMessagesRef.current.push(msg);
  }, []);

  const syncParticipantState = useCallback((extraState = {}) => {
    if (!joinedRoomRef.current) {
      return;
    }

    sendSignalingMessage({
      type: 'participant-update',
      name: displayName.current,
      role: isHost.current ? 'host' : 'participant',
      isHandRaised,
      isSharingScreen,
      ...extraState,
    });
  }, [isHandRaised, isSharingScreen, sendSignalingMessage]);

  const joinRoom = useCallback(() => {
    if (!autoJoin || joinedRoomRef.current || !ws.current || ws.current.readyState !== WebSocket.OPEN) {
      return;
    }

    joinedRoomRef.current = true;
    sessionStorage.setItem(`meeting_admitted_${roomId}`, 'true');

    setParticipantsMetadata((prev) => ({
      ...prev,
      [clientId.current]: {
        ...prev[clientId.current],
        name: displayName.current,
        role: isHost.current ? 'host' : 'participant',
        isHandRaised: false,
        isSharingScreen: false,
      },
    }));

    startSessionTracking(clientId.current, displayName.current, isHost.current ? 'host' : 'participant');

    sendSignalingMessage({
      type: 'join-room',
      name: displayName.current,
      role: isHost.current ? 'host' : 'participant',
    });
  }, [autoJoin, roomId, sendSignalingMessage, startSessionTracking]);

  const makingOffer = useRef({});
  const ignoreOffer = useRef({});

  const createPeerConnection = useCallback((peerId, stream) => {
    if (peerConnections.current[peerId]) {
      return peerConnections.current[peerId];
    }

    console.log(`[WebRTC] Creating PeerConnection for ${peerId}`);
    const pc = new RTCPeerConnection(ICE_SERVERS);
    pc.peerId = peerId;
    
    pc.onnegotiationneeded = async () => {
      try {
        console.log(`[WebRTC] Negotiation needed for ${peerId}`);
        makingOffer.current[peerId] = true;
        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') return;
        await pc.setLocalDescription(offer);
        sendSignalingMessage({
          type: 'offer',
          target: peerId,
          offer: pc.localDescription
        });
      } catch (err) {
        console.error(`[WebRTC] Negotiation error for ${peerId}:`, err);
      } finally {
        makingOffer.current[peerId] = false;
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignalingMessage({
          type: 'ice-candidate',
          target: peerId,
          candidate: event.candidate,
        });
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log(`[WebRTC] ICE Connection with ${peerId}: ${pc.iceConnectionState}`);
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
        console.warn(`[WebRTC] Connection stalled with ${peerId}, attempting ICE restart...`);
        pc.restartIce();
      }
    };

    pc.onconnectionstatechange = () => {
       console.log(`[WebRTC] Total Connection State with ${peerId}: ${pc.connectionState}`);
       if (pc.connectionState === 'failed') {
         // Force entire renegotiation if connection fails
         pc.onnegotiationneeded?.();
       }
    };

    pc.ontrack = (event) => {
      console.log(`[WebRTC] Received remote track from ${peerId}`);
      setRemoteStreams((prev) => ({
        ...prev,
        [peerId]: event.streams[0],
      }));
    };

    const tracks = stream ? stream.getTracks() : [];
    if (tracks.length > 0) {
      tracks.forEach((track) => pc.addTrack(track, stream));
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
      pc.addTransceiver('video', { direction: 'recvonly' });
    }

    peerConnections.current[peerId] = pc;
    return pc;
  }, [sendSignalingMessage]);

  const handleSignalingData = useCallback(async (data, stream) => {
    const { type, sender, target, offer, answer, candidate, name } = data;
    const peerId = sender || data.client_id;

    if (type === 'waiting-room-sync') {
      setActiveJoinRequests(Array.isArray(data.requests) ? data.requests : []);
      return;
    }

    if (type === 'admit' && (!target || target === clientId.current)) {
      sessionStorage.setItem(`meeting_admitted_${roomId}`, 'true');
      window.dispatchEvent(new CustomEvent('meeting-admitted', { detail: { roomId } }));
      return;
    }

    if (type === 'deny' && (!target || target === clientId.current)) {
      window.dispatchEvent(new CustomEvent('meeting-denied', { detail: { roomId } }));
      return;
    }

    // CRITICAL: Block self-signaling to prevent ghost connections
    if (!peerId || peerId === clientId.current) return;
    
    if (target && target !== clientId.current) return;

    if (type === 'join-request') {
      setActiveJoinRequests((prev) => {
        if (prev.some((req) => req.id === peerId)) return prev;
        return [...prev, { id: peerId, name: name || 'Participant' }];
      });
      return;
    }

    try {
      const pc = createPeerConnection(peerId, stream);

      switch (type) {
        case 'user-joined':
          console.log(`[WebRTC] User ${name || peerId} joined`);
          if (name) {
            setParticipantsMetadata((prev) => ({
              ...prev,
              [peerId]: { ...prev[peerId], name },
            }));
          }
          break;

        case 'offer': {
          const polite = !isHost.current;
          const offerCollision = (Boolean(makingOffer.current[peerId]) || pc.signalingState !== 'stable');

          ignoreOffer.current[peerId] = !polite && offerCollision;
          if (ignoreOffer.current[peerId]) {
            console.log(`[WebRTC] Ignoring colliding offer from ${peerId}`);
            return;
          }

          console.log(`[WebRTC] Handling offer from ${peerId}`);
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          
          if (pendingCandidates.current[peerId]) {
            await Promise.all(pendingCandidates.current[peerId].map(c => 
              pc.addIceCandidate(new RTCIceCandidate(c)).catch(e => console.warn(e))
            ));
            delete pendingCandidates.current[peerId];
          }

          const myAnswer = await pc.createAnswer();
          await pc.setLocalDescription(myAnswer);
          sendSignalingMessage({ type: 'answer', target: peerId, answer: pc.localDescription });
          break;
        }

        case 'answer':
          console.log(`[WebRTC] Handling answer from ${peerId}`);
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
          
          if (pendingCandidates.current[peerId]) {
            await Promise.all(pendingCandidates.current[peerId].map(c => 
              pc.addIceCandidate(new RTCIceCandidate(c)).catch(e => console.warn(e))
            ));
            delete pendingCandidates.current[peerId];
          }
          break;

        case 'ice-candidate': {
          const pcIce = peerConnections.current[peerId];
          if (pcIce && pcIce.remoteDescription && pcIce.remoteDescription.type) {
            await pcIce.addIceCandidate(new RTCIceCandidate(candidate)).catch(e => console.warn(e));
          } else {
            if (!pendingCandidates.current[peerId]) pendingCandidates.current[peerId] = [];
            pendingCandidates.current[peerId].push(candidate);
          }
          break;
        }

      case 'user-left': {
        if (peerConnections.current[peerId]) {
          peerConnections.current[peerId].close();
          delete peerConnections.current[peerId];
        }

        setRemoteStreams((prev) => {
          const nextStreams = { ...prev };
          delete nextStreams[peerId];
          return nextStreams;
        });

        setParticipantsMetadata((prev) => {
          const nextMetadata = { ...prev };
          delete nextMetadata[peerId];
          return nextMetadata;
        });

        endSessionTracking(peerId);
        break;
      }

      case 'chat':
        const senderName = data.senderName || participantsMetadata[peerId]?.name || 'Participant';
        addMessage({ sender: senderName, text: data.text });
        break;

      case 'caption':
        setParticipantsMetadata((prev) => ({
          ...prev,
          [peerId]: {
            ...prev[peerId],
            name: data.senderName || prev[peerId]?.name || 'Participant',
            isSpeaking: true,
            lastCaptionTime: Date.now(),
          },
        }));

        setTimeout(() => {
          setParticipantsMetadata((prev) => {
            const metadata = prev[peerId];
            if (!metadata || Date.now() - (metadata.lastCaptionTime || 0) < 4500) {
              return prev;
            }

            return {
              ...prev,
              [peerId]: {
                ...metadata,
                isSpeaking: false,
              },
            };
          });
        }, 5000);

        window.dispatchEvent(new CustomEvent('new-caption', { detail: data }));
        break;

      case 'status-update':
        setParticipantsMetadata((prev) => ({
          ...prev,
          [peerId]: {
            ...prev[peerId],
            status: data.status,
          },
        }));
        break;

      case 'raise-hand':
        setParticipantsMetadata((prev) => ({
          ...prev,
          [peerId]: { ...prev[peerId], isHandRaised: true },
        }));
        break;

      case 'lower-hand':
        setParticipantsMetadata((prev) => ({
          ...prev,
          [peerId]: { ...prev[peerId], isHandRaised: false },
        }));
        break;

      case 'participant-update':
        setParticipantsMetadata((prev) => ({
          ...prev,
          [peerId]: {
            ...prev[peerId],
            name: data.name || prev[peerId]?.name || 'Participant',
            role: data.role || prev[peerId]?.role || 'participant',
            isHandRaised: typeof data.isHandRaised === 'boolean' ? data.isHandRaised : prev[peerId]?.isHandRaised,
            isSharingScreen: typeof data.isSharingScreen === 'boolean' ? data.isSharingScreen : prev[peerId]?.isSharingScreen,
          },
        }));
        break;

      default:
        break;
    }
    } catch (err) {
      console.error('[WebRTC] Signaling handler error:', err);
    }
  }, [
    addMessage,
    createPeerConnection,
    endSessionTracking,
    roomId,
    sendSignalingMessage,
    startSessionTracking,
    syncParticipantState,
  ]);

  useEffect(() => {
    joinRoomCallbackRef.current = joinRoom;
  }, [joinRoom]);

  useEffect(() => {
    handleSignalingDataRef.current = handleSignalingData;
  }, [handleSignalingData]);

  useEffect(() => {
    let isMounted = true;
    let heartbeatInterval = null;

    const startConnection = async () => {
      let stream = null;

      try {
        if (acquireMedia) {
          try {
            console.log('Requesting fresh media permissions for participant...');
            const constraints = {
              audio: true, // Force prompt for both to ensure 'Google Meet' experience
              video: true
            };

            stream = await navigator.mediaDevices.getUserMedia(constraints);
            console.log('Media permissions granted successfully');
            
            const audioTrack = stream.getAudioTracks()[0];
            const videoTrack = stream.getVideoTracks()[0];

            if (audioTrack) audioTrack.enabled = true;
            if (videoTrack) videoTrack.enabled = true;
          } catch (mediaErr) {
            console.warn('Initial media acquisition failed, joining with empty stream:', mediaErr.name);
            stream = new MediaStream();
            if (isMounted) {
              setMediaError(`Media Error: ${mediaErr.name}. Please ensure camera/mic are not in use by another app.`);
            }
          }

          originalStream.current = stream;
          activeStreamsRef.current.push(stream);

          if (isMounted) {
            setLocalStream(new MediaStream(stream.getTracks()));
            const audioTrack = stream.getAudioTracks()[0];
            const videoTrack = stream.getVideoTracks()[0];
            setIsAudioEnabled(audioTrack ? audioTrack.enabled : true);
            setIsVideoEnabled(videoTrack ? videoTrack.enabled : true);
          }
        }

        ws.current = new WebSocket(buildWebSocketUrl(`/ws/${roomId}/${clientId.current}`));

        ws.current.onopen = () => {
          console.log('Connected to signaling server');
          
          pendingMessagesRef.current.forEach((message) => {
            ws.current?.send(JSON.stringify(message));
          });
          pendingMessagesRef.current = [];

          if (isHost.current) {
            ws.current?.send(JSON.stringify({ type: 'host-ready' }));
          }

          if (autoJoin) {
            joinRoomCallbackRef.current?.();
          }

          // Start heartbeat to keep connection alive on Render (avoids 30s timeout)
          heartbeatInterval = setInterval(() => {
            if (ws.current?.readyState === WebSocket.OPEN) {
              ws.current.send(JSON.stringify({ type: 'ping' }));
            }
          }, 20000);
        };

        ws.current.onmessage = async (event) => {
          const message = JSON.parse(event.data);
          if (message.type === 'pong') return; // Ignore pong responses
          await handleSignalingDataRef.current?.(message, stream || originalStream.current);
        };

        ws.current.onclose = () => {
          if (heartbeatInterval) clearInterval(heartbeatInterval);
          console.log('Disconnected from signaling server');
        };
      } catch (error) {
        console.error('Error starting WebRTC connection.', error);
        if (isMounted) {
          setMediaError(error.name === 'NotAllowedError' ? 'Permission Denied' : 'Media Device Error');
        }
      }
    };

    startConnection();

    return () => {
      isMounted = false;
      if (heartbeatInterval) clearInterval(heartbeatInterval);

      if (ws.current) {
        ws.current.close();
      }

      Object.values(peerConnections.current).forEach((pc) => pc.close());
      peerConnections.current = {};

      activeStreamsRef.current.forEach((stream) => {
        stream?.getTracks().forEach((track) => track.stop());
      });
      activeStreamsRef.current = [];

      Object.keys(activeSessionIdsRef.current).forEach((participantId) => {
        endSessionTracking(participantId);
      });

      joinedRoomRef.current = false;
    };
  }, [acquireMedia, autoJoin, roomId, endSessionTracking]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      sendSignalingMessage({
        type: 'status-update',
        status: document.hidden ? 'away' : 'active',
      });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    setTimeout(handleVisibilityChange, 1000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [sendSignalingMessage]);

  const admitParticipant = useCallback((participantId) => {
    sendSignalingMessage({ type: 'admit', target: participantId });
    setActiveJoinRequests((prev) => prev.filter((request) => request.id !== participantId));
  }, [sendSignalingMessage]);

  const denyParticipant = useCallback((participantId) => {
    sendSignalingMessage({ type: 'deny', target: participantId });
    setActiveJoinRequests((prev) => prev.filter((request) => request.id !== participantId));
  }, [sendSignalingMessage]);

  const requestToJoin = useCallback((name = displayName.current) => {
    sessionStorage.setItem(`meeting_name_${roomId}`, name);
    displayName.current = name;
    sendSignalingMessage({ type: 'join-request', name });
  }, [roomId, sendSignalingMessage]);

  const toggleVideo = useCallback(async () => {
    if (!localStream) return;

    let videoTrack = localStream.getVideoTracks()[0];
    
    if (!videoTrack) {
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const newTrack = newStream.getVideoTracks()[0];
        localStream.addTrack(newTrack);
        videoTrack = newTrack;
        
        // Force state update to refresh local video player
        setLocalStream(new MediaStream(localStream.getTracks()));
        
        // Update peer connections with the new track
        Object.entries(peerConnections.current).forEach(([peerId, pc]) => {
          pc.addTrack(newTrack, localStream);
          pc.createOffer()
            .then((offer) => pc.setLocalDescription(offer))
            .then(() => sendSignalingMessage({ type: 'offer', target: pc.peerId || peerId, offer: pc.localDescription }))
            .catch((err) => console.error('[WebRTC] Renegotiate video failed:', err));
        });
      } catch (err) {
        console.error("Failed to acquire video track:", err);
        setMediaError("Permission Denied: Camera");
        return;
      }
    }

    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsVideoEnabled(videoTrack.enabled);
    }
  }, [localStream, sendSignalingMessage]);

  const toggleAudio = useCallback(async () => {
    if (!localStream) return;

    let audioTrack = localStream.getAudioTracks()[0];
    
    if (!audioTrack) {
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const newTrack = newStream.getAudioTracks()[0];
        localStream.addTrack(newTrack);
        audioTrack = newTrack;

        // Force state update to refresh UI
        setLocalStream(new MediaStream(localStream.getTracks()));

        Object.entries(peerConnections.current).forEach(([peerId, pc]) => {
          pc.addTrack(newTrack, localStream);
          pc.createOffer()
            .then((offer) => pc.setLocalDescription(offer))
            .then(() => sendSignalingMessage({ type: 'offer', target: pc.peerId || peerId, offer: pc.localDescription }))
            .catch((err) => console.error('[WebRTC] Renegotiate audio failed:', err));
        });
      } catch (err) {
        console.error("Failed to acquire audio track:", err);
        setMediaError("Permission Denied: Microphone");
        return;
      }
    }

    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsAudioEnabled(audioTrack.enabled);
    }
  }, [localStream]);

  const stopScreenShare = useCallback((screenTrack) => {
    if (screenTrack) {
      screenTrack.stop();
    }

    const cameraTrack = originalStream.current?.getVideoTracks?.()[0];

    Object.values(peerConnections.current).forEach((pc) => {
      const videoSender = pc.getSenders().find((sender) => sender.track?.kind === 'video');
      if (videoSender && cameraTrack) {
        videoSender.replaceTrack(cameraTrack);
      }
    });

    setLocalStream(originalStream.current);
    setIsSharingScreen(false);

    setParticipantsMetadata((prev) => ({
      ...prev,
      [clientId.current]: {
        ...prev[clientId.current],
        isSharingScreen: false,
      },
    }));

    sendSignalingMessage({
      type: 'participant-update',
      name: displayName.current,
      role: isHost.current ? 'host' : 'participant',
      isHandRaised,
      isSharingScreen: false,
    });
  }, [isHandRaised, sendSignalingMessage]);

  const toggleScreenShare = useCallback(async () => {
    try {
      if (!isSharingScreen) {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        activeStreamsRef.current.push(screenStream);

        const screenTrack = screenStream.getVideoTracks()[0];

        Object.values(peerConnections.current).forEach((pc) => {
          const videoSender = pc.getSenders().find((sender) => sender.track?.kind === 'video');
          if (videoSender) {
            videoSender.replaceTrack(screenTrack);
          }
        });

        screenTrack.onended = () => {
          stopScreenShare(screenTrack);
        };

        setLocalStream(screenStream);
        setIsSharingScreen(true);

        setParticipantsMetadata((prev) => ({
          ...prev,
          [clientId.current]: {
            ...prev[clientId.current],
            isSharingScreen: true,
          },
        }));

        sendSignalingMessage({
          type: 'participant-update',
          name: displayName.current,
          role: isHost.current ? 'host' : 'participant',
          isHandRaised,
          isSharingScreen: true,
        });
      } else {
        const screenTrack = localStream?.getVideoTracks?.()[0];
        stopScreenShare(screenTrack);
      }
    } catch (error) {
      console.error('Error sharing screen:', error);
    }
  }, [isHandRaised, isSharingScreen, localStream, sendSignalingMessage, stopScreenShare]);

  const toggleRaiseHand = useCallback(() => {
    const nextState = !isHandRaised;
    setIsHandRaised(nextState);

    setParticipantsMetadata((prev) => ({
      ...prev,
      [clientId.current]: {
        ...prev[clientId.current],
        isHandRaised: nextState,
      },
    }));

    sendSignalingMessage({
      type: nextState ? 'raise-hand' : 'lower-hand',
      name: displayName.current,
    });

    sendSignalingMessage({
      type: 'participant-update',
      name: displayName.current,
      role: isHost.current ? 'host' : 'participant',
      isHandRaised: nextState,
      isSharingScreen,
    });
  }, [isHandRaised, isSharingScreen, sendSignalingMessage]);

  const sendChatMessage = useCallback((text) => {
    sendSignalingMessage({ 
      type: 'chat', 
      text,
      senderName: displayName.current 
    });
    addMessage({ sender: 'Me', text });
  }, [addMessage, sendSignalingMessage]);

  const sendCaptionMessage = useCallback((text) => {
    sendSignalingMessage({
      type: 'caption',
      text,
      senderName: displayName.current,
    });
  }, [sendSignalingMessage]);

  return {
    localStream,
    remoteStreams,
    messages,
    participantsMetadata,
    isSharingScreen,
    isHandRaised,
    toggleVideo,
    toggleAudio,
    toggleScreenShare,
    toggleRaiseHand,
    sendChatMessage,
    sendCaptionMessage,
    admitParticipant,
    denyParticipant,
    requestToJoin,
    activeJoinRequests,
    isHost: isHost.current,
    mediaError,
    joinRoom,
    displayName: displayName.current,
    isAudioEnabled,
    isVideoEnabled,
  };
}
