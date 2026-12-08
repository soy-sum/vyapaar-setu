// Hands raw microphone audio to the page, 128 samples at a time, for an app-to-phone call.
// The page brings it down to 8 kHz and sends it to the call server (lib/finale/app-call.ts).
class SetuMic extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor("setu-mic", SetuMic);
