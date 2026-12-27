// Collect 40ms of the presenter's shared audio. No microphone or speaker output.
class ScreenAudio extends AudioWorkletProcessor {
  samples = new Int16Array(640);
  at = 0;
  process(inputs) {
    const channels = inputs[0];
    if (!channels.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      const sample = channels.length === 1 ? channels[0][i] : (channels[0][i] + channels[1][i]) / 2;
      this.samples[this.at++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.at === this.samples.length) {
        this.port.postMessage(this.samples);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor('screen-audio', ScreenAudio);
