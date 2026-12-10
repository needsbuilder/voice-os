import AVFoundation
import ScreenCaptureKit

/// 시연 녹화: 화면, 맥에서 나는 소리(모델 목소리), 마이크(내 목소리)를 한 파일로 남긴다.
final class Recorder: NSObject, SCRecordingOutputDelegate, SCStreamDelegate {
    private var stream: SCStream?
    private(set) var isRecording = false
    private(set) var lastFile: URL?
    var onChange: ((Bool, String) -> Void)?
    /// 진단용: 어디까지 갔는지
    var onNote: ((String) -> Void)?

    func toggle(into folder: URL) {
        if isRecording { stop() } else { start(into: folder) }
    }

    private func start(into folder: URL) {
        Task {
            do {
                self.onNote?("record: asking for screen content")
                let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
                self.onNote?("record: got \(content.displays.count) display(s)")
                guard let display = content.displays.first(where: { $0.displayID == CGMainDisplayID() }) ?? content.displays.first else {
                    throw NSError(domain: "VoiceOS", code: 1, userInfo: [NSLocalizedDescriptionKey: "화면을 찾지 못했습니다"])
                }
                let filter = SCContentFilter(display: display, excludingWindows: [])
                let config = SCStreamConfiguration()
                // 1080p 근처로 줄여 파일을 가볍게 한다
                let scale = min(2.0, 1920.0 / Double(display.width))
                config.width = Int(Double(display.width) * scale) / 2 * 2
                config.height = Int(Double(display.height) * scale) / 2 * 2
                config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
                config.showsCursor = true
                config.capturesAudio = true
                config.sampleRate = 48000
                config.channelCount = 2
                config.captureMicrophone = true

                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let stamp = DateFormatter()
                stamp.dateFormat = "HHmmss"
                let url = folder.appendingPathComponent("take-\(stamp.string(from: Date())).mov")
                let output = SCRecordingOutputConfiguration()
                output.outputURL = url
                output.outputFileType = .mov
                output.videoCodecType = .h264

                let stream = SCStream(filter: filter, configuration: config, delegate: self)
                try stream.addRecordingOutput(SCRecordingOutput(configuration: output, delegate: self))
                self.onNote?("record: starting capture")
                try await stream.startCapture()
                self.stream = stream
                self.lastFile = url
                self.isRecording = true
                self.onChange?(true, url.lastPathComponent)
            } catch {
                NSLog("VoiceOS: 녹화 시작 실패 \(error.localizedDescription)")
                self.onChange?(false, "녹화 실패: \(error.localizedDescription)")
            }
        }
    }

    private func stop() {
        guard let stream else { return }
        self.stream = nil
        isRecording = false
        Task {
            try? await stream.stopCapture()
            self.onChange?(false, self.lastFile?.lastPathComponent ?? "")
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        isRecording = false
        self.stream = nil
        onChange?(false, "녹화가 끊겼습니다: \(error.localizedDescription)")
    }

    func recordingOutput(_ recordingOutput: SCRecordingOutput, didFailWithError error: Error) {
        NSLog("VoiceOS: 녹화 파일 오류 \(error.localizedDescription)")
    }
}
