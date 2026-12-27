// The encrypted preview uses a rolling second of mono audio with each requested
// image. The cursor lets viewers omit samples they have already received.
const rate = 16000;
const header = 12;
const magic = 0x494e4658;

export function previewEncoder(stream: MediaStream) {
  let context: AudioContext | undefined;
  let cursor = 0;
  const ring = new Int16Array(rate);
  const sound = stream.getAudioTracks()[0];
  async function start() {
    if (!sound || !window.AudioWorkletNode) return;
    const ctx = (context = new AudioContext({ sampleRate: rate }));
    await ctx.audioWorklet.addModule('/screen-audio.js');
    if (ctx.state === 'closed') return;
    const processor = new AudioWorkletNode(ctx, 'screen-audio');
    processor.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
      ring.set(data, cursor % rate);
      cursor += data.length;
    };
    ctx.createMediaStreamSource(new MediaStream([sound])).connect(processor);
    processor.connect(ctx.destination);
    await ctx.resume();
  }
  return {
    capture(startAt: number) {
      // Older clients request a plain JPEG with start=0.
      if (!startAt) return new ArrayBuffer(0);
      if (!context) void start().catch(() => {});
      if (!cursor || sound?.readyState !== 'live') return new ArrayBuffer(0);
      const count = Math.min(rate, cursor, Math.max(0, cursor - (startAt - 1)));
      const packet = new ArrayBuffer(header + count * 2);
      const view = new DataView(packet);
      view.setUint32(0, magic);
      view.setUint32(4, cursor);
      view.setUint32(8, count);
      const out = new Int16Array(packet, header);
      for (let i = 0; i < count; i++) out[i] = ring[(cursor - count + i) % rate];
      return packet;
    },
    close() {
      void context?.close();
    },
  };
}

export function previewPlayer() {
  let context: AudioContext | undefined;
  let next = 0,
    cursor = 0;
  let muted = false;
  let volume: GainNode | undefined;
  return {
    get start() {
      return cursor + 1;
    },
    get hasAudio() {
      return !!context;
    },
    get blocked() {
      return !!context && context.state !== 'running';
    },
    mute(value: boolean) {
      muted = value;
      if (volume) volume.gain.value = muted ? 0 : 1;
      if (!value) void context?.resume().catch(() => {});
    },
    read(packet: ArrayBuffer) {
      const data = new DataView(packet);
      if (packet.byteLength < header || data.getUint32(0) !== magic) return packet;
      const end = data.getUint32(4),
        count = data.getUint32(8);
      if (count > rate || count > end || packet.byteLength <= header + 2 * count) throw Error();
      const samples = new Int16Array(packet, header, count);
      const length = Math.min(count, end - cursor);
      cursor = end;
      if (length > 0 && window.AudioContext) {
        context ??= new AudioContext();
        if (!volume) {
          volume = context.createGain();
          volume.connect(context.destination);
          volume.gain.value = muted ? 0 : 1;
        }
        const ctx = context;
        if (ctx.state === 'running' && !muted) {
          const buffer = ctx.createBuffer(1, length, rate);
          const channel = buffer.getChannelData(0);
          for (let i = 0; i < length; i++) channel[i] = samples[count - length + i] / 32768;
          const node = ctx.createBufferSource();
          node.buffer = buffer;
          node.connect(volume);
          next = Math.max(ctx.currentTime + 0.015, next);
          if (next - ctx.currentTime < 0.45) {
            node.start(next);
            next += buffer.duration;
          }
        }
      }
      return packet.slice(header + count * 2);
    },
    close() {
      void context?.close();
    },
  };
}
