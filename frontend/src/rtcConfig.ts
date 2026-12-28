// Share concurrent requests, but refresh temporary relay credentials on later connections.
let cached: Promise<RTCConfiguration> | undefined;
let refreshAt = 0;
export function mediaConfiguration() {
  if (cached && Date.now() < refreshAt) return cached;
  refreshAt = Date.now() + 30_000;
  cached = fetch('/api/ice', { cache: 'no-store', signal: AbortSignal.timeout?.(6000) })
    .then(async response => {
      if (!response.ok) throw new Error('ICE configuration unavailable');
      const config: RTCConfiguration = await response.json();
      if (!Array.isArray(config.iceServers)) throw new Error('Missing ICE servers');
      const iceServers = config.iceServers.filter(server => {
        const urls = [server?.urls].flat();
        return urls.length && urls.every(url =>
          typeof url === 'string' && (/^stuns?:[^\s]+$/i.test(url) ||
            (/^turns?:[^\s]+$/i.test(url) && server.username && server.credential)));
      });
      if (!iceServers.length) throw new Error('Missing ICE servers');
      if (iceServers.some(s => [s.urls].flat().some(url => /^turns?:/i.test(url))))
        refreshAt = Date.now() + 30 * 60_000;
      return { ...config, iceServers };
    })
    .catch(() => ({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }));
  return cached;
}

// The receiver creates its peer from the description. Hold early candidates until
// the room server has forwarded that description, including on high-latency links.
export async function publishDescription(
  pc: RTCPeerConnection,
  send: (data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => Promise<unknown>,
) {
  const early: RTCIceCandidateInit[] = [];
  let sent = false;
  const forward = (candidate: RTCIceCandidateInit) => void send({ candidate }).catch(() => {});
  pc.onicecandidate = ({ candidate }) => {
    if (!candidate) return;
    if (sent) forward(candidate.toJSON());
    else early.push(candidate.toJSON());
  };
  await pc.setLocalDescription();
  await send({ description: pc.localDescription!.toJSON() });
  sent = true;
  if (pc.signalingState !== 'closed') early.forEach(forward);
}
