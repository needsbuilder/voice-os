import SwiftUI

enum Phase: String {
    case offline, idle, hearing, thinking, working, speaking
}

/// 노치와 말풍선에 보이는 상태 전부. 코어가 보내는 이벤트로만 바뀐다.
final class HUDModel: ObservableObject {
    @Published var phase: Phase = .offline
    @Published var activity = "연결 중"
    @Published var level: CGFloat = 0
    @Published var pushToTalk = true
    @Published var userText = ""
    @Published var replyText = ""
    @Published var engineTag = ""
    @Published var bubbleVisible = false
    let choreographer = Choreographer()

    private var hideWork: DispatchWorkItem?

    private let toolLabels: [String: (label: String, engine: String)] = [
        "find_files": ("찾는 중", "AutoRAG"),
        "read_file": ("읽는 중", "AutoRAG · Qwen"),
        "open_file": ("여는 중", "macOS"),
        "reveal_in_finder": ("여는 중", "Finder"),
        "draft_mail": ("메일 작성", "Mail"),
        "fill_form": ("작성 중", "AutoRAG · Qwen"),
        "code_agent": ("코딩 시킴", "AutoRAG · Codex"),
        "write_note": ("적는 중", "macOS"),
        "move_file": ("옮기는 중", "CUA Drag"),
        "manage_app": ("앱 실행", "macOS"),
        "running_apps": ("확인 중", "macOS"),
        "mac_control": ("설정 중", "macOS"),
        "use_mac": ("조작 중", "CUA"),
    ]

    func apply(_ event: [String: Any]) {
        guard let type = event["type"] as? String else { return }
        switch type {
        case "state":
            if let ptt = event["pushToTalk"] as? Bool { pushToTalk = ptt }
            switch event["state"] as? String ?? "" {
            case "hearing":
                cancelHide()
                userText = ""
                replyText = ""
                engineTag = ""
                bubbleVisible = true
                set(.hearing, "듣는 중")
            case "thinking":
                cancelHide()
                bubbleVisible = true
                set(.thinking, "생각 중")
            case "working":
                cancelHide()
                bubbleVisible = true
                if phase != .working { set(.working, "작업 중") }
            case "speaking":
                cancelHide()
                bubbleVisible = true
                set(.speaking, "답하는 중")
            case "offline", "text-only":
                set(.offline, "연결 중")
            default:
                set(.idle, "")
                scheduleHide(after: replyText.isEmpty ? 1.0 : 5.5)
            }
        case "mode":
            if let ptt = event["pushToTalk"] as? Bool { pushToTalk = ptt }
        case "user":
            let text = (event["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty {
                cancelHide()
                userText = text
                bubbleVisible = true
            }
        case "assistant":
            let text = (event["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty {
                cancelHide()
                replyText = text
                bubbleVisible = true
                if phase == .idle { scheduleHide(after: 5.5) }
            }
        case "tool":
            guard (event["status"] as? String) == "running", let name = event["name"] as? String else { break }
            cancelHide()
            let info = toolLabels[name] ?? ("작업 중", "Qwen")
            engineTag = info.engine
            bubbleVisible = true
            set(.working, info.label)
        case "call":
            guard let entry = event["entry"] as? [String: Any] else { break }
            let kind = entry["kind"] as? String ?? ""
            let label = entry["label"] as? String ?? ""
            if kind == "autorag" && label == "파일 변화 감지" && phase == .idle {
                cancelHide()
                engineTag = "AutoRAG"
                userText = ""
                replyText = "새 파일을 감지해 바로 색인하고 있어요."
                bubbleVisible = true
                set(.working, "색인 중")
                DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) { [weak self] in
                    if self?.activity == "색인 중" {
                        self?.set(.idle, "")
                        self?.scheduleHide(after: 1.5)
                    }
                }
            }
        default:
            break
        }
    }

    func clearBubble() {
        cancelHide()
        userText = ""
        replyText = ""
        engineTag = ""
        bubbleVisible = false
    }

    private func set(_ phase: Phase, _ activity: String) {
        self.phase = phase
        self.activity = activity
    }

    private func cancelHide() {
        hideWork?.cancel()
        hideWork = nil
    }

    private func scheduleHide(after seconds: Double) {
        cancelHide()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.phase == .idle else { return }
            self.bubbleVisible = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                guard let self, !self.bubbleVisible else { return }
                self.userText = ""
                self.replyText = ""
                self.engineTag = ""
            }
        }
        hideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }
}
