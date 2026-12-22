// 마이크 입력을 손실 압축 없이 그대로 넘긴다. MediaRecorder(Opus)를 거치면 지터·시머가 달라진다.
class Recorder extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0].slice());
    return true;
  }
}
registerProcessor("recorder", Recorder);
