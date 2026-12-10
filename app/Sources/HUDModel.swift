import SwiftUI

enum Phase: String {
    case offline, idle, hearing, thinking, working, speaking

    var label: String {
        switch self {
        case .offline: return "연결 중"
        case .idle: return ""
        case .hearing: return "듣는 중"
        case .thinking: return "생각하는 중"
        case .working: return "실행하는 중"
        case .speaking: return "답하는 중"
        }
    }
}

/// 노치에 보이는 것 전부. 코어가 보내는 이벤트로만 바뀐다.
final class HUDModel: ObservableObject {
    @Published var phase: Phase = .offline
    @Published var expanded = false
    @Published var level: CGFloat = 0
    @Published var pushToTalk = true

    @Published var userText = ""
    @Published var answer = ""
    // 이번 차례에 각 계층이 한 일 (모델 이름, 명령, 결과)
    @Published var qwenModel = ""
    @Published var qwenLine = ""
    @Published var autoragLine = ""
    @Published var autoragResult = ""
    @Published var macLine = ""
    @Published var macDone = false

    private var collapse: DispatchWorkItem?

    func beginTurn() {
        userText = ""
        answer = ""
        qwenLine = ""
        autoragLine = ""
        autoragResult = ""
        macLine = ""
        macDone = false
        show()
    }

    func show() {
        collapse?.cancel()
        if !expanded { expanded = true }
    }

    /// 일이 끝나면 잠시 보여 주고 접는다
    func rest(after seconds: Double = 7) {
        collapse?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.phase == .idle || self.phase == .offline else { return }
            self.expanded = false
        }
        collapse = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    func apply(_ event: [String: Any]) {
        guard let type = event["type"] as? String else { return }
        switch type {
        case "state":
            if let model = event["model"] as? String { qwenModel = model }
            if let ptt = event["pushToTalk"] as? Bool { pushToTalk = ptt }
            switch event["state"] as? String ?? "" {
            case "hearing":
                if phase != .hearing { beginTurn() }
                phase = .hearing
            case "thinking": phase = .thinking; show()
            case "working": phase = .working; show()
            case "speaking": phase = .speaking; show()
            case "offline", "text-only": phase = .offline
            default:
                phase = .idle
                if expanded { rest() }
            }
        case "mode":
            if let ptt = event["pushToTalk"] as? Bool { pushToTalk = ptt }
        case "user":
            let text = event["text"] as? String ?? ""
            if !text.isEmpty { userText = text; show() }
        case "assistant":
            answer = event["text"] as? String ?? ""
            show()
        case "tool":
            let name = event["name"] as? String ?? ""
            let running = (event["status"] as? String) == "running"
            if name == "find_files" { break } // AutoRAG 줄이 따로 보여 준다
            if name == "read_file" { break } // Qwen 줄이 따로 보여 준다
            macDone = !running
            macLine = running ? toolTitle(name, args: event["args"] as? String) : (event["summary"] as? String ?? macLine)
            show()
        case "cursor":
            let label = event["label"] as? String ?? ""
            let action = event["action"] as? String ?? ""
            macDone = false
            macLine = "\(label)  \(action)"
            show()
        case "call":
            guard let entry = event["entry"] as? [String: Any] else { break }
            let kind = entry["kind"] as? String ?? ""
            let label = entry["label"] as? String ?? ""
            let detail = entry["detail"] as? String ?? ""
            let result = entry["result"] as? String ?? ""
            let ms = entry["ms"] as? Int
            if kind == "autorag" {
                if label == "파일 변화 감지" {
                    autoragLine = "새 파일 감지"
                    autoragResult = detail
                } else {
                    autoragLine = label + (label.hasSuffix("retrieve") ? " " + detail.replacingOccurrences(of: " --top-k 8", with: "") : "")
                    autoragResult = result + (ms != nil ? "  \(String(format: "%.1f", Double(ms!) / 1000))s" : "")
                }
                show()
                if phase == .idle { rest(after: 6) }
            } else if kind == "qwen" {
                if detail.hasPrefix("실시간 세션") || detail == "받아쓰기" || detail.hasPrefix("세션") { break }
                qwenModel = label
                qwenLine = detail
            }
        default:
            break
        }
    }

    private func toolTitle(_ name: String, args: String?) -> String {
        var target = ""
        if let args, let data = args.data(using: .utf8),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let path = json["path"] as? String { target = (path as NSString).lastPathComponent }
            else if let app = json["name"] as? String { target = app }
            else if let action = json["action"] as? String { target = action }
            else if let tasks = json["tasks"] as? [[String: Any]] {
                target = tasks.compactMap { $0["app"] as? String }.joined(separator: " + ")
            }
        }
        let verb: [String: String] = [
            "open_file": "open", "reveal_in_finder": "open -R", "draft_mail": "Mail 초안",
            "open_app": "open -a", "mac_control": "osascript", "use_mac": "cua-driver",
        ]
        return "\(verb[name] ?? name)  \(target)"
    }
}
