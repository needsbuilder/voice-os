import AVFoundation
import CoreAudio

/// 마이크에서 16kHz PCM을 뽑아 내보내고, 코어가 준 24kHz PCM을 스피커로 튼다.
/// 듣기는 AVCaptureSession(마이크를 골라 잡기 쉽다), 말하기는 AVAudioEngine이 맡는다.
final class AudioIO: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let playFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!
    private let session = AVCaptureSession()
    private let captureQueue = DispatchQueue(label: "voiceos.capture")
    private var pending = Data()
    private var started = false
    private var micName = "없음"
    private var lastError = ""
    private var tapCalls = 0

    /// 100ms(3200바이트) 단위의 16비트 모노 PCM
    var onChunk: ((Data) -> Void)?
    var onLevel: ((Float) -> Void)?
    /// 진단용 한 줄
    var diagnostics: String {
        "mic \(micName), capture \(session.isRunning ? "on" : "off"), buffers \(tapCalls), speaker \(engine.isRunning ? "on" : "off")\(lastError.isEmpty ? "" : ", error \(lastError)")"
    }

    func start() {
        guard !started else { return }
        started = true
        startSpeaker()
        startMicrophone()
        NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in
            // 이어폰을 끼우거나 빼면 출력 장치가 바뀐다. 다시 건다.
            self?.engine.stop()
            self?.startSpeaker()
        }
    }

    private func startSpeaker() {
        if player.engine == nil {
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: playFormat)
        }
        engine.prepare()
        do {
            try engine.start()
            player.play()
        } catch {
            lastError = "speaker: \(error.localizedDescription)"
        }
    }

    private func startMicrophone() {
        guard let device = Self.pickMicrophone() else {
            lastError = "마이크를 찾지 못했습니다"
            return
        }
        do {
            let input = try AVCaptureDeviceInput(device: device)
            let output = AVCaptureAudioDataOutput()
            // 받을 때부터 16kHz 16비트 모노로 바꿔 달라고 한다
            output.audioSettings = [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: 16000,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsNonInterleaved: false,
            ]
            output.setSampleBufferDelegate(self, queue: captureQueue)
            session.beginConfiguration()
            if session.canAddInput(input) { session.addInput(input) }
            if session.canAddOutput(output) { session.addOutput(output) }
            session.commitConfiguration()
            micName = device.localizedName
            captureQueue.async { [weak self] in self?.session.startRunning() }
        } catch {
            lastError = "mic: \(error.localizedDescription)"
        }
    }

    /// 시스템 기본 입력이 진짜 마이크면 그대로 쓴다. BlackHole 같은 가상 장치면 사람 목소리가 들어오지 않으니
    /// 소리가 블루투스 이어폰으로 나가는 중이면 그 이어폰의 마이크, 아니면 내장 마이크를 고른다.
    private static func pickMicrophone() -> AVCaptureDevice? {
        let builtIn = Int32(bitPattern: kAudioDeviceTransportTypeBuiltIn)
        let usb = Int32(bitPattern: kAudioDeviceTransportTypeUSB)
        let bluetooth = [Int32(bitPattern: kAudioDeviceTransportTypeBluetooth), Int32(bitPattern: kAudioDeviceTransportTypeBluetoothLE)]
        let devices = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified
        ).devices
        if let chosen = AVCaptureDevice.default(for: .audio),
           chosen.transportType == builtIn || chosen.transportType == usb || bluetooth.contains(chosen.transportType) {
            return chosen
        }
        let headset = outputIsBluetooth() ? devices.first { bluetooth.contains($0.transportType) } : nil
        return headset ?? devices.first { $0.transportType == builtIn } ?? devices.first { $0.transportType == usb }
    }

    private static func outputIsBluetooth() -> Bool {
        var output = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultOutputDevice,
            mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &output)
        var transport: UInt32 = 0
        var transportSize = UInt32(MemoryLayout<UInt32>.size)
        address.mSelector = kAudioDevicePropertyTransportType
        AudioObjectGetPropertyData(output, &address, 0, nil, &transportSize, &transport)
        return transport == kAudioDeviceTransportTypeBluetooth || transport == kAudioDeviceTransportTypeBluetoothLE
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let block = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }
        let length = CMBlockBufferGetDataLength(block)
        guard length > 1 else { return }
        var bytes = Data(count: length)
        let status = bytes.withUnsafeMutableBytes { raw in
            CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: raw.baseAddress!)
        }
        guard status == kCMBlockBufferNoErr else { return }
        tapCalls += 1
        // 소리 크기
        let level: Float = bytes.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            var sum: Float = 0
            var count: Float = 0
            for i in stride(from: 0, to: samples.count, by: 4) {
                let value = Float(samples[i]) / 32768
                sum += value * value
                count += 1
            }
            return sqrt(sum / max(1, count))
        }
        onLevel?(level)
        pending.append(bytes)
        while pending.count >= 3200 {
            let chunk = pending.prefix(3200)
            pending.removeFirst(3200)
            onChunk?(Data(chunk))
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
