// Solo para el ensayo de macOS. No abre el micrófono ni crea archivos de audio.
// El resultado del modelo es una intención, nunca un precio ni una autorización.
import Foundation
import AVFoundation
import Speech
import FoundationModels

@Generable
enum Intent: String, Codable {
    case list, recommend, tryAnother, tryNumber, cheapest, expensive, show, original, dimensions, price, quote
    case room, light, addDesk, removeDesk, unclear
}
@Generable
enum Furniture: String, Codable {
    case bed, nightstand, sofa, coffeeTable, diningTable, officeChair, chair, desk, rug, console, tv, fridge, washer, current
}
@Generable
struct Request: Codable {
    @Guide(description: "Qué solicita el visitante. Para una petición ambigua, negativa, de compra o guardar usa unclear.")
    var intent: Intent
    @Guide(description: "Mueble mencionado. Usa current si se refiere al que está viendo.")
    var furniture: Furniture
    @Guide(description: "Solo para tryNumber, posición de la opción solicitada de 1 a 3.")
    var position: Int?
    @Guide(description: "Solo para room, el ambiente solicitado.", .anyOf(["home", "inside", "living", "kitchen", "bedroom", "workspace"]))
    var room: String?
    @Guide(description: "Si pide cambiar la luz.", .anyOf(["day", "night"]))
    var lighting: String?
    @Guide(description: "Ancho máximo en centímetros, solo si se dijo una medida.")
    var maxWidthCm: Int?
    @Guide(description: "Precio máximo unitario en pesos, solo si se dijo un precio.")
    var maxUnitClp: Int?
}

@Generable
struct Turn: Codable {
    @Guide(description: "Una acción por pedido, en el orden de la frase.", .count(1...5))
    var requests: [Request]
}

func run() async throws {
    let task = CommandLine.arguments.last
    if task == "plan" {
        let model = SystemLanguageModel.default
        guard model.isAvailable, model.supportsLocale(Locale(identifier:"es_CL")) else { exit(3) }
        let session = LanguageModelSession(model:model, instructions:"""
        Interpreta una frase de una visita a un departamento. Separa los pedidos de muebles diferentes.
        list muestra alternativas, show enfoca el mueble sin cambiarlo. tryAnother prueba otro modelo.
        tryNumber elige de una lista. cheapest prueba el más barato. expensive prueba el más caro.
        recommend recomienda sin sustituir. original restaura el modelo.
        Una pregunta sobre el precio de la propuesta es quote. Living es inside, comedor es living.
        No inventes filtros, muebles ni habitaciones. Si la frase sale de ese ámbito usa unclear.
        """)
        let phrase = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as:UTF8.self)
        let result = try await session.respond(to: phrase, generating:Turn.self, options:GenerationOptions(samplingMode:.greedy))
        FileHandle.standardOutput.write(try JSONEncoder().encode(result.content))
        return
    }
    let locales = await SpeechTranscriber.installedLocales
    guard let locale = locales.first(where:{ $0.identifier == "es_CL" }) ??
            locales.first(where:{ $0.language.languageCode?.identifier == "es" }) else { exit(2) }
    let module = SpeechTranscriber(locale:locale, preset:.transcription)
    let analyzer = SpeechAnalyzer(modules:[module])
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith:[module]),
          format.sampleRate == 16000, format.channelCount == 1, format.commonFormat == .pcmFormatInt16 else { exit(3) }
    if task == "check" { print(locale.identifier); return }
    let data = FileHandle.standardInput.readDataToEndOfFile()
    let count = AVAudioFrameCount(data.count/2)
    guard let buffer = AVAudioPCMBuffer(pcmFormat:format, frameCapacity:count), let samples = buffer.int16ChannelData?[0] else { exit(4) }
    buffer.frameLength = count
    data.copyBytes(to:UnsafeMutableRawBufferPointer(start:samples,count:data.count))
    let stream = AsyncStream<AnalyzerInput> { continuation in
        continuation.yield(AnalyzerInput(buffer:buffer))
        continuation.finish()
    }
    let transcript = Task {
        var result = ""
        for try await phrase in module.results {
            if phrase.isFinal { result += String(phrase.text.characters) }
        }
        return result
    }
    _ = try await analyzer.analyzeSequence(stream)
    try await analyzer.finalizeAndFinishThroughEndOfInput()
    print(try await transcript.value)
}
do { try await run() } catch { exit(1) }
