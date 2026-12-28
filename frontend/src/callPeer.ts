import { request } from './lib';
import { mediaConfiguration } from './rtcConfig';

export type CallSignal = {
  from: string;
  revision?: number;
  recover?: boolean;
  rebuild?: boolean;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};
type Payload = Omit<CallSignal, 'from'>;
type Options = {
  to: string;
  offerer: boolean;
  outgoing(kind: string): MediaStreamTrack | null;
  show(stream: MediaStream): void;
  failed(value: boolean): void;
};
let sequence = 0;
const now = () => performance.now();

// Each pair owns its negotiation queue, timeout and retry budget. Only the
// smaller participant ID offers. Its revision is echoed by the answerer.
export function callPeer({ to, offerer, outgoing, show, failed }: Options) {
  let pc: RTCPeerConnection | undefined;
  let queue = Promise.resolve();
  let closed = false,
    online = true,
    exhausted = false;
  let revision = 0,
    attempts = 0,
    deadline = 0,
    healthySince = 0;
  let pending: Payload[] = [];
  let lastRecovery = -Infinity;
  let sampleDue = 0;
  let sampling = false;
  let lastPacket = 0;
  let packetCount = 0;
  let expectAudio = false,
    expectVideo = false;
  let reason = 'negotiating';
  let lastFailure = '';
  let lastStates: ReturnType<typeof states> | undefined;
  function states() {
    return {
      connection: pc?.connectionState,
      ice: pc?.iceConnectionState,
      gathering: pc?.iceGatheringState,
      signaling: pc?.signalingState,
    };
  }
  const started = now();
  const metrics = {
    restarts: 0,
    recreations: 0,
    ackErrors: 0,
    candidateErrors: 0,
    replaceErrors: 0,
    negotiationErrors: 0,
    statsErrors: 0,
    mediaStalls: 0,
    negotiationMs: -1,
    firstAudioMs: -1,
    firstVideoMs: -1,
    connectedMs: -1,
    lastError: '',
  };
  let negotiationStarted = started;
  const valid = (p: RTCPeerConnection) => !closed && pc === p;
  const healthy = () =>
    pc?.connectionState === 'connected' &&
    ['connected', 'completed'].includes(pc.iceConnectionState) &&
    pc.signalingState === 'stable';
  function arm(ms: number, why: string) {
    if (closed || exhausted) return;
    // Repeated browser failure events cannot collapse the retry backoff.
    const due = Math.max(now() + ms, lastRecovery + attempts * 1500);
    if (!deadline || deadline > due) {
      deadline = due;
      reason = why;
    }
  }
  function enqueue(work: () => Promise<void>) {
    queue = queue
      .then(async () => {
        if (!closed && !exhausted) await work();
      })
      .catch(() => {
        metrics.negotiationErrors++;
        metrics.lastError = 'negotiation';
        arm(1200, 'negotiation');
      });
    return queue;
  }
  async function signal(data: Payload) {
    if (closed || !online) return false;
    try {
      await request('call:signal', { to, ...data }, 3000);
      return true;
    } catch {
      metrics.ackErrors++;
      metrics.lastError = data.candidate ? 'candidate delivery' : 'signaling';
      // A dropped candidate alone is harmless if another pair succeeds.
      if (!healthy() && data.revision === revision) arm(2500, 'signaling');
      return false;
    }
  }
  function state(p: RTCPeerConnection) {
    if (!valid(p)) return;
    if (healthy()) {
      if (!healthySince) {
        healthySince = now();
        lastPacket = healthySince;
        sampleDue = 0;
      }
      if (metrics.connectedMs < 0) metrics.connectedMs = Math.round(now() - started);
      if (reason !== 'track replacement') deadline = 0;
      reason = deadline ? reason : 'connected';
      failed(false);
    } else {
      healthySince = 0;
      if (p.connectionState === 'failed' || p.iceConnectionState === 'failed')
        arm(800, 'ICE failed');
      else if (p.connectionState === 'disconnected' || p.iceConnectionState === 'disconnected')
        arm(3200, 'disconnected');
      else arm(6000, 'connecting');
    }
  }
  async function create() {
    const config = await mediaConfiguration();
    if (closed || exhausted || !online) return;
    if (pc) {
      metrics.recreations++;
      pc.close();
      pc = undefined;
    }
    const p = new RTCPeerConnection(config);
    pc = p;
    healthySince = 0;
    packetCount = 0;
    const stream = new MediaStream();
    p.ontrack = ({ track }) => {
      if (!valid(p)) return;
      stream.addTrack(track);
      const update = () => {
        if (!valid(p)) return;
        show(new MediaStream(stream.getTracks()));
      };
      track.onunmute = update;
      track.onended = () => {
        if (valid(p)) arm(1000, 'track replacement');
      };
      update();
    };
    p.onconnectionstatechange = p.oniceconnectionstatechange = () => state(p);
    if (offerer)
      for (const kind of ['audio', 'video'])
        p.addTransceiver(outgoing(kind) || kind, { direction: 'sendrecv' });
    return p;
  }
  async function replace(p: RTCPeerConnection) {
    for (const t of p.getTransceivers()) {
      if (!valid(p)) return;
      const track = outgoing(t.receiver.track.kind);
      t.direction = 'sendrecv';
      if (track === t.sender.track) continue;
      try {
        await t.sender.replaceTrack(track);
      } catch {
        if (!valid(p)) return;
        metrics.replaceErrors++;
        metrics.lastError = 'track replacement';
        arm(500, 'track replacement');
      }
    }
  }
  async function publish(p: RTCPeerConnection, rebuild = false) {
    const rev = revision;
    if (offerer) negotiationStarted = now();
    // Bind to this exact local description. A subsequent restart retires
    // both the old candidate callback and any outstanding acknowledgments.
    const early: RTCIceCandidateInit[] = [];
    let sent = false;
    const forward = (candidate: RTCIceCandidateInit) => {
      if (!valid(p) || rev !== revision) return;
      if (
        candidate.usernameFragment &&
        !p.localDescription?.sdp.includes('a=ice-ufrag:' + candidate.usernameFragment + '\r\n')
      )
        return;
      void signal({ candidate, revision: rev });
    };
    p.onicecandidate = ({ candidate }) => {
      if (!candidate || !valid(p) || rev !== revision) return;
      if (sent) forward(candidate.toJSON());
      else if (early.length < 128) early.push(candidate.toJSON());
    };
    await p.setLocalDescription();
    if (!valid(p) || !p.localDescription) return;
    sent = await signal({ description: p.localDescription.toJSON(), revision: rev, rebuild });
    if (sent) early.forEach(forward);
    if (!offerer && sent) metrics.negotiationMs = Math.round(now() - negotiationStarted);
    if (healthy()) state(p);
  }
  async function offer(rebuild: boolean) {
    const fresh = rebuild || !pc || pc.signalingState !== 'stable';
    const p = fresh ? await create() : pc;
    if (!p || !valid(p)) return;
    if (!fresh) {
      const config = await mediaConfiguration();
      if (!valid(p)) return;
      p.setConfiguration(config);
      p.restartIce();
      metrics.restarts++;
    }
    revision = sequence = Math.max(Date.now(), sequence + 1);
    pending = [];
    await publish(p, fresh);
  }
  function recover(rebuild = false) {
    if (closed || exhausted || !online) return;
    if (now() - lastRecovery < 1000) return;
    lastRecovery = now();
    lastFailure =
      reason === 'track replacement' || reason === 'signaling' || reason === 'negotiation'
        ? reason
        : !pc
          ? 'waiting for offer'
          : pc.signalingState !== 'stable'
            ? 'description timeout'
            : !pc.remoteDescription
              ? 'missing remote description'
              : healthy()
                ? 'media or remote recovery request'
                : 'ICE or transport failure';
    if (attempts >= 3) {
      lastStates = states();
      reason = 'unavailable';
      exhausted = true;
      deadline = 0;
      failed(true);
      pc?.close();
      pc = undefined;
      pending = [];
      return;
    }
    attempts++;
    deadline = now() + [0, 4500, 7000, 10000][attempts];
    const reset = rebuild || attempts >= 2 || reason === 'track replacement';
    reason = 'recovering';
    if (offerer) void enqueue(() => offer(reset));
    else void signal({ recover: true, rebuild: reset, revision });
  }
  async function add(p: RTCPeerConnection, candidate: RTCIceCandidateInit) {
    if (!valid(p)) return;
    try {
      await p.addIceCandidate(candidate);
    } catch {
      metrics.candidateErrors++;
      metrics.lastError = 'remote candidate';
    }
  }
  function receive(data: Payload) {
    const { description, candidate, revision: rev } = data;
    if (closed || (rev && rev < revision)) return;
    // A returning answerer may be the only side to see the network change.
    if (
      exhausted &&
      offerer &&
      data.recover &&
      (!rev || rev === revision) &&
      now() - lastRecovery > 10000
    ) {
      exhausted = false;
      attempts = 0;
    }
    if (exhausted && !offerer && description?.type === 'offer' && rev && rev > revision) {
      exhausted = false;
      arm(7000, 'remote recovery');
    }
    void enqueue(async () => {
      if (rev && rev < revision) return;
      if (!description && !candidate) {
        // Initial hello and retransmissions are idempotent, even after connect.
        if (offerer && data.recover && (!rev || rev === revision)) recover(data.rebuild);
        return;
      }
      if (candidate) {
        if (rev && offerer && rev !== revision) return;
        if (
          !pc?.remoteDescription ||
          (rev && rev !== revision) ||
          pc.signalingState === 'have-local-offer'
        ) {
          if (pending.length < 128) pending.push(data);
        } else await add(pc, candidate);
        return;
      }
      if (!description || (description.type === 'offer') === offerer) return;
      if (offerer && (pc?.signalingState !== 'have-local-offer' || (rev && rev !== revision)))
        return;
      if (!offerer && rev && rev === revision && pc?.remoteDescription) return;
      if (!offerer) {
        revision = rev || 0;
        negotiationStarted = now();
      }
      const p = !pc || (!offerer && data.rebuild) ? await create() : pc;
      if (!p || !valid(p)) return;
      if (!offerer && p.remoteDescription) {
        const config = await mediaConfiguration();
        if (!valid(p)) return;
        p.setConfiguration(config);
      }
      await p.setRemoteDescription(description);
      if (offerer) metrics.negotiationMs = Math.round(now() - negotiationStarted);
      if (!valid(p)) return;
      const buffered = pending;
      pending = [];
      for (const msg of buffered) {
        if (msg.revision && msg.revision > revision) pending.push(msg);
        else if ((!msg.revision || msg.revision === revision) && msg.candidate)
          await add(p, msg.candidate);
      }
      if (!offerer) {
        await replace(p);
        if (valid(p)) await publish(p);
      }
      if (valid(p)) state(p);
    });
  }
  function resume() {
    lastPacket = now();
    if (!online || closed || healthy()) return;
    if (exhausted) {
      exhausted = false;
      attempts = 0;
    }
    arm(1200, 'network change');
  }
  // An unmuted receiver can precede the first RTP packet. Sample briefly at
  // startup, then infrequently. Only a complete inbound stall with active
  // remote media warrants intervention; silence or camera-off alone do not.
  async function sample(p: RTCPeerConnection) {
    sampling = true;
    try {
      const stats = await p.getStats();
      if (!valid(p) || !healthy()) return;
      let packets = 0;
      for (const row of stats.values()) {
        if (row.type !== 'inbound-rtp' || !row.packetsReceived) continue;
        const audio = (row.kind || row.mediaType) === 'audio';
        // A working black/silent stand-in must not hide a stalled active track.
        if (audio ? expectAudio : expectVideo) packets += row.packetsReceived;
        const key = audio ? 'firstAudioMs' : 'firstVideoMs';
        if (metrics[key] < 0) metrics[key] = Math.round(now() - started);
      }
      if (packets !== packetCount || (!expectAudio && !expectVideo) || document.hidden)
        lastPacket = now();
      packetCount = packets;
      if (now() - lastPacket > 9000 && !deadline) {
        metrics.mediaStalls++;
        metrics.lastError = 'no inbound media';
        lastPacket = now();
        recover();
      }
    } catch {
      metrics.statsErrors++;
    } finally {
      sampling = false;
      sampleDue = now() + (now() - started < 3000 ? 400 : 3000);
    }
  }
  const timer = setInterval(() => {
    if (closed || !online || exhausted) return;
    if (
      healthySince &&
      now() - healthySince > 15000 &&
      healthy() &&
      now() - lastPacket < 5000 &&
      now() - lastRecovery > 15000
    )
      attempts = 0;
    if (pc && healthy() && !sampling && now() >= sampleDue) void sample(pc);
    if (deadline && now() >= deadline) recover();
  }, 400);
  arm(6500, 'initial negotiation');
  if (offerer) void enqueue(() => offer(true));
  else void signal({ revision: 0 });
  return {
    receive,
    resume,
    networkChanged() {
      // Network Information also fires for small bandwidth estimates. Never
      // reset a connected pair or replenish its retry budget for these.
      if (online && !healthy() && !exhausted && pc?.connectionState === 'disconnected')
        arm(1800, 'network change');
    },
    expectMedia(audio: boolean, video: boolean) {
      if (expectAudio !== audio || expectVideo !== video) lastPacket = now();
      expectAudio = audio;
      expectVideo = video;
    },
    setOnline(value: boolean) {
      if (online === value) return;
      online = value;
      if (online) resume();
    },
    replace: () =>
      enqueue(async () => {
        if (pc) await replace(pc);
      }),
    close() {
      closed = true;
      clearInterval(timer);
      pc?.close();
      pending = [];
    },
    async stats() {
      const p = pc;
      const summary = {
        ...metrics,
        attempts,
        elapsedMs: Math.round(now() - started),
        offerer,
        reason,
        exhausted,
        online,
        lastFailure,
        ...(p ? states() : lastStates),
      };
      if (!p) return summary;
      try {
        const stats = await p.getStats();
        const media: object[] = [];
        let selected;
        for (const row of stats.values()) {
          if (row.type === 'transport' && row.selectedCandidatePairId)
            selected = stats.get(row.selectedCandidatePairId);
          if (row.type === 'candidate-pair' && row.nominated && row.state === 'succeeded')
            selected ??= row;
          if (row.type === 'inbound-rtp')
            media.push({
              kind: row.kind || row.mediaType,
              bytes: row.bytesReceived,
              packets: row.packetsReceived,
              lost: row.packetsLost,
              frames: row.framesDecoded,
            });
        }
        return {
          ...summary,
          media,
          rtt: selected?.currentRoundTripTime,
          localType: stats.get(selected?.localCandidateId)?.candidateType,
          remoteType: stats.get(selected?.remoteCandidateId)?.candidateType,
        };
      } catch {
        return { ...summary, statsUnavailable: true };
      }
    },
  };
}
