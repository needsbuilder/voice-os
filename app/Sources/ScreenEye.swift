import AppKit
import ScreenCaptureKit

/// 화면 같이 보기: 말하는 순간의 화면 한 장을 모델에 보여 준다. 메뉴에서 켰을 때만 쓴다.
enum ScreenEye {
    /// 주 화면을 가로 1280 근처의 JPEG로 찍는다. 실시간 모델의 한도(인코딩 후 256KB)에 맞춰 줄인다.
    static func jpeg(maxWidth: Double = 1280) async -> Data? {
        guard let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true),
              let display = content.displays.first(where: { $0.displayID == CGMainDisplayID() }) ?? content.displays.first
        else { return nil }
        let config = SCStreamConfiguration()
        let scale = min(1.0, maxWidth / Double(display.width))
        config.width = Int(Double(display.width) * scale)
        config.height = Int(Double(display.height) * scale)
        config.showsCursor = true
        let filter = SCContentFilter(display: display, excludingWindows: [])
        guard let image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) else { return nil }
        let rep = NSBitmapImageRep(cgImage: image)
        var quality = 0.62
        while quality > 0.15 {
            if let data = rep.representation(using: .jpeg, properties: [.compressionFactor: quality]), data.count < 185_000 {
                return data
            }
            quality -= 0.12
        }
        return nil
    }
}
