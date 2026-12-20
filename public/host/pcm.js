// Trozos de 32 ms para medir el nivel y detectar la pausa de una frase.
class PhraseInput extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block=new Int16Array(512)
    this.at=0
  }
  process(inputs) {
    for (const value of inputs[0]?.[0] || []) {
      this.block[this.at++]=Math.max(-32768,Math.min(32767,Math.round(value*32768)))
      if (this.at===this.block.length) {
        this.port.postMessage(this.block,[this.block.buffer])
        this.block=new Int16Array(512)
        this.at=0
      }
    }
    return true
  }
}
registerProcessor('habita-phrase',PhraseInput)
