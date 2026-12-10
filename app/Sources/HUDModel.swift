import SwiftUI

enum Phase: String {
    case offline, idle, hearing, thinking, working, speaking
}

/// 노치에 보이는 것 전부: 지금 무엇을 하는 중인가. 코어가 보내는 이벤트로만 바뀐다.
/// 글자로 된 결과는 보여 주지 않는다. 답은 소리로, 결과는 맥에서 일어나는 일로 돌아온다.
final class HUDModel: ObservableObject {
    @Published var phase: Phase = .offline
    @Published var activity = "연결 중"
    @Published var level: CGFloat = 0
    @Published var pushToTalk = true
    let choreographer = Choreographer()

    private let toolLabels: [String: String] = [
        "find_files": "찾는 중",
        "read_file": "읽는 중",
        "open_file": "여는 중",
        "reveal_in_finder": "여는 중",
        "draft_mail": "메일 작성",
        "fill_form": "작성 중",
        "code_agent": "실행 중",
        "write_note": "적는 중",
        "move_file": "옮기는 중",
        "manage_app": "실행 중",
        "running_apps": "찾는 중",
        "mac_control": "설정 중",
        "use_mac": "조작 중",
    ]

    func apply(_ event: [String: Any]) {
        guard let type = event["type"] as? String else { return }
        switch type {
        case "state":
            if let ptt = event["pushToTalk"] as? Bool { pushToTalk = ptt }
            switch event["state"] as? String ?? "" {
            case "hearing": set(.hearing, "듣는 중")
            case "thinking": set(.thinking, "생각 중")
            case "working": if phase != .working { set(.working, "실행 중") }
            case "speaking": set(.speaking, "답하는 중")
            case "offline", "text-only": set(.offline, "연결 중")
            default: set(.idle, "")
            }
        case "mode":
            if let ptt = event["pushToTalk"] as? Bool { pushToTalk = ptt }
        case "tool":
            guard (event["status"] as? String) == "running", let name = event["name"] as? String else { break }
            set(.working, toolLabels[name] ?? "실행 중")
        case "call":
            // 새 파일이 들어와 다시 색인하는 동안
            guard phase == .idle, let entry = event["entry"] as? [String: Any],
                  (entry["label"] as? String) == "파일 변화 감지" else { break }
            set(.working, "색인 중")
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) { [weak self] in
                if self?.activity == "색인 중" { self?.set(.idle, "") }
            }
        default:
            break
        }
    }

    private func set(_ phase: Phase, _ activity: String) {
        self.phase = phase
        self.activity = activity
    }
}
