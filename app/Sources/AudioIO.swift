import AVFoundation

/// 마이크에서 16kHz PCM을 뽑아 내보내고, 코어가 준 24kHz PCM을 스피커로 튼다.
final class AudioIO {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let playFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!
    private let sendFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
    private var converter: AVAudioConverter?
    private var pending = Data()
    private let queue = DispatchQueue(label: "voiceos.audio")
    private var started = false

    /// 100ms(3200바이트) 단위의 16비트 모노 PCM
    var onChunk: ((Data) -> Void)?
    var onLevel: ((Float) -> Void)?

    func start() {
        guard !started else { return }
        started = true
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playFormat)
        NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in
            // 이어폰을 끼우거나 빼면 장치가 바뀐다. 다시 건다.
            self?.restart()
        }
        wire()
    }

    private func wire() {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            NSLog("VoiceOS: 마이크 입력 형식을 얻지 못했습니다")
            return
        }
        converter = AVAudioConverter(from: format, to: sendFormat)
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            self?.handle(buffer)
        }
        engine.prepare()
        do {
            try engine.start()
            player.play()
        } catch {
            NSLog("VoiceOS: 오디오 엔진 시작 실패 \(error.localizedDescription)")
        }
    }

    private func restart() {
        engine.stop()
        queue.sync { pending.removeAll() }
        wire()
    }

    private func handle(_ buffer: AVAudioPCMBuffer) {
        if let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 {
            var sum: Float = 0
            let count = Int(buffer.frameLength)
            for i in stride(from: 0, to: count, by: 4) { sum += channel[i] * channel[i] }
            onLevel?(sqrt(sum / Float(max(1, count / 4))))
        }
        guard let converter else { return }
        let ratio = sendFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: sendFormat, frameCapacity: capacity) else { return }
        var fed = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if fed {
                status.pointee = .noDataNow
                return nil
            }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        guard error == nil, out.frameLength > 0, let samples = out.int16ChannelData?[0] else { return }
        let bytes = Data(bytes: samples, count: Int(out.frameLength) * 2)
        queue.async { [weak self] in
            guard let self else { return }
            self.pending.append(bytes)
            while self.pending.count >= 3200 {
                let chunk = self.pending.prefix(3200)
                self.pending.removeFirst(3200)
                self.onChunk?(Data(chunk))
            }
        }
    }

    /// 24kHz 16비트 모노 PCM을 이어서 튼다
    func play(_ pcm: Data) {
        let frames = pcm.count / 2
        guard started, frames > 0,
              let buffer = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: AVAudioFrameCount(frames)),
              let target = buffer.floatChannelData?[0]
        else { return }
        buffer.frameLength = AVAudioFrameCount(frames)
        pcm.withUnsafeBytes { raw in
            let source = raw.bindMemory(to: Int16.self)
            for i in 0..<frames { target[i] = Float(source[i]) / 32768 }
        }
        guard engine.isRunning else { return }
        player.scheduleBuffer(buffer, completionHandler: nil)
        if !player.isPlaying { player.play() }
    }

    /// 끼어들기: 줄 서 있던 소리를 버린다
    func flush() {
        guard started, engine.isRunning else { return }
        player.stop()
        player.play()
    }
}
