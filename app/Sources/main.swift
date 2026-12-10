import AppKit
import AVFoundation
import SwiftUI

/// Voice OS: 독에 뜨지 않고 뒤에서 도는 음성 계층. 보이는 것은 화면 맨 위 노치뿐이다.
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let port = Int(ProcessInfo.processInfo.environment["VOICE_OS_PORT"] ?? "") ?? 4173
    private let model = HUDModel()
    private let audio = AudioIO()
    private let hotkey = Hotkey()
    private lazy var link = CoreLink(port: port)
    private var panel: NSPanel!
    private let captions = CaptionModel()
    private var captionPanel: NSPanel!
    private var captionItem: NSMenuItem!
    private var statusItem: NSStatusItem!
    private var modeItem: NSMenuItem!
    private var core: Process?
    private var talking = false
    private var talkStartedAt = Date.distantPast
    private var sentChunks = 0
    private var peakLevel: Float = 0
    private var keyMonitor: Any?
    private var keyTimer: Timer?
    private var vision = false
    private var visionItem: NSMenuItem!
    private var micState = "asking"
    private var hotkeyOK = false
    private let recorder = Recorder()
    /// 녹화하는 동안 마이크 소리를 따로 남긴다(16kHz 16비트 모노). 영상에 내 목소리를 섞을 때 쓴다.
    private var micFile: FileHandle?
    private var recordItem: NSMenuItem!

    /// build/VoiceOS.app 에서 세 단계 위가 저장소다
    private var root: String {
        ProcessInfo.processInfo.environment["VOICE_OS_ROOT"]
            ?? Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().path
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildPanel()
        buildCaptionPanel()
        buildMenu()
        startCoreIfNeeded()

        link.onEvent = { [weak self] event in self?.handle(event) }
        link.onOpen = { [weak self] in
            guard let self else { return }
            self.link.send(["type": "hello", "audio": true])
            self.link.send(["type": "mode", "pushToTalk": self.model.pushToTalk])
            self.reportStatus()
        }
        link.onClose = { [weak self] in
            DispatchQueue.main.async { self?.model.phase = .offline }
        }
        link.connect()

        audio.onChunk = { [weak self] chunk in
            guard let self else { return }
            self.micFile?.write(chunk)
            guard !self.model.pushToTalk || self.talking else { return }
            self.sentChunks += 1
            self.link.send(["type": "audio", "data": chunk.base64EncodedString()])
        }
        audio.onLevel = { [weak self] level in
            DispatchQueue.main.async {
                guard let self else { return }
                if self.talking { self.peakLevel = max(self.peakLevel, level) }
                self.model.level = self.model.level * 0.6 + CGFloat(level) * 0.4
            }
        }
        AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
            DispatchQueue.main.async {
                self?.micState = granted ? "granted" : "denied"
                if granted { self?.audio.start() } else { NSLog("VoiceOS: 마이크 권한이 없습니다") }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self?.reportStatus("audio: \(self?.audio.diagnostics ?? "")") }
            }
        }

        Hotkey.onDown = { [weak self] in self?.talk(true) }
        Hotkey.onUp = { [weak self] in self?.talk(false) }
        hotkeyOK = hotkey.register()
        if !hotkeyOK { NSLog("VoiceOS: 단축키 ⌃⌥Space를 등록하지 못했습니다") }
        reportStatus()

        // 키 하나로 말하기: 오른쪽 Option을 누른 동안 듣는다. 다른 앱 위에서 키를 보려면 손쉬운 사용 권한이 필요하다.
        let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(prompt)
        installSingleKey()
        keyTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.installSingleKey() }
    }

    private func installSingleKey() {
        // 조합 키의 변화(flagsChanged)는 권한 없이도 들어오는 경우가 많다. 일단 걸어 두고 본다.
        guard keyMonitor == nil else { return }
        keyMonitor = NSEvent.addGlobalMonitorForEvents(matching: .flagsChanged) { [weak self] event in
            guard event.keyCode == 61 else { return } // 오른쪽 Option
            let down = event.modifierFlags.contains(.option)
            DispatchQueue.main.async { self?.talk(down) }
        }
        keyTimer?.invalidate()
    }

    private func reportStatus(_ note: String = "") {
        link.send([
            "type": "status", "mic": micState, "hotkey": hotkeyOK,
            "singleKey": keyMonitor != nil, "accessibility": AXIsProcessTrusted(), "note": note,
        ])
    }

    func applicationWillTerminate(_ notification: Notification) {
        core?.terminate()
    }

    // MARK: 노치

    private func buildPanel() {
        guard let screen = NSScreen.main else { return }
        // 메뉴 막대 높이만큼만 차지한다. 그 아래 화면은 건드리지 않는다.
        var notchWidth: CGFloat = 180
        var barHeight: CGFloat = NSStatusBar.system.thickness
        if let left = screen.auxiliaryTopLeftArea, let right = screen.auxiliaryTopRightArea {
            // 실제 노치보다 넓어 보이지 않게 조금 안쪽으로 잡는다
            notchWidth = screen.frame.width - left.width - right.width - 8
            barHeight = max(screen.safeAreaInsets.top, barHeight)
        }
        let panelWidth = max(notchWidth + 240, 460)
        let panelHeight = barHeight + 190
        let frame = NSRect(
            x: screen.frame.midX - panelWidth / 2,
            y: screen.frame.maxY - panelHeight,
            width: panelWidth, height: panelHeight
        )
        panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = NSWindow.Level(rawValue: NSWindow.Level.statusBar.rawValue + 2)
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.ignoresMouseEvents = true
        panel.isMovable = false

        let view = NotchView(model: model, notchWidth: notchWidth, barHeight: barHeight)
        panel.contentView = NSHostingView(rootView: view)
        panel.setFrame(frame, display: true)
        panel.orderFrontRegardless()
    }

    /// 화면 전체를 덮는 투명한 창. 클릭은 그대로 통과하고, 녹화할 때만 자막을 그린다.
    private func buildCaptionPanel() {
        guard let screen = NSScreen.main else { return }
        captionPanel = NSPanel(contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        captionPanel.isOpaque = false
        captionPanel.backgroundColor = .clear
        captionPanel.hasShadow = false
        captionPanel.level = NSWindow.Level(rawValue: NSWindow.Level.statusBar.rawValue + 1)
        captionPanel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        captionPanel.ignoresMouseEvents = true
        captionPanel.contentView = NSHostingView(rootView: CaptionView(model: captions))
        captionPanel.setFrame(screen.frame, display: true)
    }

    private func showCaptions(_ on: Bool) {
        captions.visible = on
        captionItem?.state = on ? .on : .off
        if on { captionPanel.orderFrontRegardless() } else { captionPanel.orderOut(nil) }
    }

    @objc private func toggleCaptions() {
        showCaptions(!captions.visible)
    }

    // MARK: 메뉴 막대

    private func buildMenu() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "waveform", accessibilityDescription: "Voice OS")
        let menu = NSMenu()
        modeItem = NSMenuItem(title: "항상 듣기", action: #selector(toggleMode), keyEquivalent: "")
        modeItem.target = self
        menu.addItem(withTitle: "누른 채 말하기: 오른쪽 ⌥  (또는 ⌃⌥Space)", action: nil, keyEquivalent: "")
        menu.addItem(modeItem)
        visionItem = item("화면 같이 보기", #selector(toggleVision))
        menu.addItem(visionItem)
        menu.addItem(.separator())
        menu.addItem(item("새 대화", #selector(newConversation)))
        menu.addItem(item("검사 창 열기", #selector(openInspector)))
        recordItem = item("시연 녹화 시작", #selector(toggleRecording))
        menu.addItem(recordItem)
        captionItem = item("자막 보이기", #selector(toggleCaptions))
        menu.addItem(captionItem)
        recorder.onNote = { [weak self] note in
            DispatchQueue.main.async { self?.reportStatus(note) }
        }
        recorder.onChange = { [weak self] recording, note in
            DispatchQueue.main.async {
                self?.recordItem.title = recording ? "시연 녹화 끝내기 (\(note))" : "시연 녹화 시작"
                self?.statusItem.button?.image = NSImage(
                    systemSymbolName: recording ? "record.circle.fill" : "waveform", accessibilityDescription: "Voice OS")
                guard let self else { return }
                // 녹화하는 동안에는 자막을 켠다
                self.showCaptions(recording)
                if recording {
                    let path = URL(fileURLWithPath: self.root).appendingPathComponent("recordings/\(note).mic.pcm").path
                    FileManager.default.createFile(atPath: path, contents: nil)
                    self.micFile = FileHandle(forWritingAtPath: path)
                } else {
                    try? self.micFile?.close()
                    self.micFile = nil
                }
                self.reportStatus(recording ? "recording \(note)" : "recording stopped \(note)")
            }
        }
        menu.addItem(.separator())
        menu.addItem(item("Voice OS 종료", #selector(quit)))
        statusItem.menu = menu
    }

    private func item(_ title: String, _ action: Selector) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        return item
    }

    @objc private func toggleMode() {
        model.pushToTalk.toggle()
        modeItem.state = model.pushToTalk ? .off : .on
        link.send(["type": "mode", "pushToTalk": model.pushToTalk])
    }

    @objc private func newConversation() {
        model.clearBubble()
        link.send(["type": "reset"])
    }

    @objc private func openInspector() {
        NSWorkspace.shared.open(URL(string: "http://127.0.0.1:\(port)/?live")!)
    }

    @objc private func toggleVision() {
        vision.toggle()
        visionItem.state = vision ? .on : .off
        reportStatus(vision ? "vision on" : "vision off")
    }

    @objc private func toggleRecording() {
        recorder.toggle(into: URL(fileURLWithPath: root).appendingPathComponent("recordings"))
    }

    @objc private func quit() {
        NSApp.terminate(nil)
    }

    // MARK: 말하기

    private func talk(_ down: Bool) {
        guard model.pushToTalk else { return }
        if down {
            guard !talking else { return }
            talking = true
            sentChunks = 0
            peakLevel = 0
            talkStartedAt = Date()
            audio.flush()
            link.send(["type": "talk", "down": true])
            reportStatus("talk")
        } else {
            guard talking else { return }
            // 스치듯 눌린 것은 말이 아니다
            if Date().timeIntervalSince(talkStartedAt) < 0.35 {
                talking = false
                link.send(["type": "talk", "down": false, "cancel": true])
                return
            }
            // 말끝이 잘리지 않게 조금 더 듣고 끊는다
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
                guard let self else { return }
                self.talking = false
                self.reportStatus("talk end: chunks \(self.sentChunks), peak \(String(format: "%.4f", self.peakLevel)), \(self.audio.diagnostics)")
                guard self.vision else {
                    self.link.send(["type": "talk", "down": false])
                    return
                }
                // 화면 같이 보기: 말을 보내기 직전에 지금 화면 한 장을 붙인다
                Task {
                    if let shot = await ScreenEye.jpeg() {
                        self.link.send(["type": "image", "data": shot.base64EncodedString()])
                    } else {
                        self.reportStatus("화면을 찍지 못했습니다(화면 기록 권한 확인)")
                    }
                    self.link.send(["type": "talk", "down": false])
                }
            }
        }
    }

    private func handle(_ event: [String: Any]) {
        guard let type = event["type"] as? String else { return }
        switch type {
        case "audio":
            if let text = event["data"] as? String, let pcm = Data(base64Encoded: text) { audio.play(pcm) }
        case "flush":
            audio.flush()
        case "shell":
            // 코어를 거쳐 들어오는 앱 조작: 녹화 켜고 끄기, 화면 같이 보기
            DispatchQueue.main.async { [weak self] in
                switch event["do"] as? String ?? "" {
                case "captions": self?.toggleCaptions()
                case "record": self?.toggleRecording()
                case "vision": self?.toggleVision()
                default: break
                }
            }
        default:
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.model.apply(event)
                self.captions.apply(event)
                self.modeItem?.state = self.model.pushToTalk ? .off : .on
            }
        }
    }

    // MARK: 코어

    /// 코어가 떠 있지 않으면 저장소의 코어를 직접 띄운다
    private func startCoreIfNeeded() {
        var request = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/api/info")!)
        request.timeoutInterval = 1
        URLSession.shared.dataTask(with: request) { [weak self] _, response, _ in
            guard let self, (response as? HTTPURLResponse)?.statusCode != 200 else { return }
            let root = self.root
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/bin/zsh")
            process.arguments = ["-lc", "cd \"\(root)\" && exec bun src/server.ts"]
            try? process.run()
            self.core = process
        }.resume()
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
