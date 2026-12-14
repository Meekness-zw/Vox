"use client";

/**
 * Chrome only cancels echo for audio it plays through WebRTC (calls). The
 * drop's voice plays through Web Audio, so the microphone heard it at full
 * volume and drowned the person out. Sending the voice through a local
 * WebRTC connection (to ourselves, never leaving the computer) makes the
 * browser treat it as call audio and remove it from the microphone.
 *
 * Returns a cleanup function, or null if WebRTC isn't available (the voice
 * then keeps playing the ordinary way).
 */
export async function playThroughCallAudio(ctx: AudioContext, node: AudioNode, signal: AbortSignal): Promise<(() => void) | null> {
  if (typeof RTCPeerConnection === "undefined") return null;
  const destination = ctx.createMediaStreamDestination();
  const sender = new RTCPeerConnection();
  const receiver = new RTCPeerConnection();
  const player = new Audio();
  player.autoplay = true;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    signal.removeEventListener("abort", cleanup);
    cancel?.();
    sender.onicecandidate = receiver.onicecandidate = receiver.ontrack = null;
    destination.stream.getTracks().forEach(track => track.stop());
    try { node.disconnect(destination); } catch {}
    player.pause();
    player.srcObject = null;
    sender.close();
    receiver.close();
  };
  try {
    signal.addEventListener("abort", cleanup, { once: true });
    sender.onicecandidate = (event) => { if (event.candidate) void receiver.addIceCandidate(event.candidate).catch(() => undefined); };
    receiver.onicecandidate = (event) => { if (event.candidate) void sender.addIceCandidate(event.candidate).catch(() => undefined); };
    const playing = new Promise<void>((resolve, reject) => {
      receiver.ontrack = (event) => {
        player.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        player.play().then(resolve, reject);
      };
      cancel = resolve;
      timer = setTimeout(() => reject(new Error("timeout")), 15_000);
    });
    void playing.catch(cleanup);
    node.connect(destination);
    for (const track of destination.stream.getAudioTracks()) sender.addTrack(track, destination.stream);
    const offer = await sender.createOffer();
    await sender.setLocalDescription(offer);
    await receiver.setRemoteDescription(offer);
    const answer = await receiver.createAnswer();
    // Voice quality: a high bitrate so the voice isn't squashed like a phone call.
    const sdp = answer.sdp?.replace(/(a=fmtp:\d+ [^\r\n]*)/, "$1;maxaveragebitrate=128000;stereo=0") ?? answer.sdp;
    await receiver.setLocalDescription({ type: "answer", sdp });
    await sender.setRemoteDescription({ type: "answer", sdp });
    await playing;
    clearTimeout(timer);
    return closed ? null : cleanup;
  } catch {
    cleanup();
    return null;
  }
}
