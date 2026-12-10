import SwiftUI

/// 시연 녹화용 자막. 녹화하는 동안에만 화면에 뜬다.
/// 아래쪽에는 사람이 한 말과 Voice OS의 답, 왼쪽 위에는 그 순간 실제로 일어난 Qwen·AutoRAG·macOS 호출.
final class CaptionModel: ObservableObject {
    struct Call: Identifiable {
        let id = UUID()
        let tag: String
        let color: Color
        let main: String
        let sub: String
        let born = Date()
    }

    @Published var visible = false
    @Published var user = ""
    @Published var voice = ""
    @Published var calls: [Call] = []
    private var clearWork: DispatchWorkItem?

    func apply(_ event: [String: Any]) {
        guard visible, let type = event["type"] as? String else { return }
        switch type {
        case "state":
            if (event["state"] as? String) == "hearing" {
                user = ""
                voice = ""
            }
        case "user":
            let text = (event["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty { user = text; voice = "" }
            linger()
        case "assistant":
            let text = (event["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty { voice = text }
            linger()
        case "call":
            guard let entry = event["entry"] as? [String: Any], (entry["ok"] as? Bool) != false else { break }
            let kind = entry["kind"] as? String ?? ""
            let label = entry["label"] as? String ?? ""
            let detail = entry["detail"] as? String ?? ""
            let result = entry["result"] as? String ?? ""
            let ms = (entry["ms"] as? Int).map { String(format: " · %.1fs", Double($0) / 1000) } ?? ""
            var call: Call?
            if kind == "autorag" {
                if label == "파일 변화 감지" {
                    call = Call(tag: "AutoRAG", color: .green, main: "새 파일 감지", sub: detail)
                } else {
                    let command = (entry["command"] as? String)?.replacingOccurrences(of: " --json", with: "") ?? label
                    call = Call(tag: "AutoRAG", color: .green, main: command, sub: "→ \(result)\(ms)")
                }
            } else if kind == "qwen" {
                if detail.contains("세션") || detail == "받아쓰기" { break }
                call = Call(tag: "Qwen", color: Color(red: 0.72, green: 0.66, blue: 1), main: label, sub: detail)
            } else if kind == "driver" {
                // 커서의 잔걸음(창 읽기, 세션)은 빼고 눈에 보이는 동작만
                if ["session", "badge", "cursor_enabled", "list_windows", "get_window_state", "launch_app"].contains(where: label.contains) { break }
                call = Call(tag: "macOS", color: Color(red: 0.45, green: 0.72, blue: 1), main: label, sub: String(detail.prefix(46)))
            }
            if let call {
                calls.append(call)
                if calls.count > 4 { calls.removeFirst(calls.count - 4) }
                let id = call.id
                DispatchQueue.main.asyncAfter(deadline: .now() + 4.5) { [weak self] in
                    self?.calls.removeAll { $0.id == id }
                }
            }
        default:
            break
        }
    }

    /// 말이 끝나고 한참 지나면 자막을 지운다
    private func linger() {
        clearWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.user = ""
            self?.voice = ""
        }
        clearWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 9, execute: work)
    }
}

struct CaptionView: View {
    @ObservedObject var model: CaptionModel

    var body: some View {
        ZStack {
            // 왼쪽 위: 호출 기록
            VStack(alignment: .leading, spacing: 6) {
                ForEach(model.calls) { call in
                    HStack(spacing: 10) {
                        Text(call.tag)
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(call.color)
                            .frame(width: 66, alignment: .leading)
                        Text(call.main)
                            .font(.system(size: 14.5, design: .monospaced))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Text(call.sub)
                            .font(.system(size: 14))
                            .foregroundStyle(.white.opacity(0.66))
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Color.black.opacity(0.78), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .transition(.opacity.combined(with: .move(edge: .leading)))
                }
            }
            .frame(maxWidth: 760, alignment: .leading)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding(.leading, 26)
            .padding(.top, 58)

            // 아래: 사람의 말과 답
            VStack(spacing: 8) {
                if !model.user.isEmpty {
                    Text("“\(model.user)”")
                        .font(.system(size: 21, weight: .medium))
                        .foregroundStyle(.white.opacity(0.78))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                }
                if !model.voice.isEmpty {
                    Text(model.voice)
                        .font(.system(size: 25, weight: .semibold))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .lineLimit(3)
                }
            }
            .padding(.horizontal, 26)
            .padding(.vertical, 14)
            .background(
                Color.black.opacity(model.user.isEmpty && model.voice.isEmpty ? 0 : 0.78),
                in: RoundedRectangle(cornerRadius: 16, style: .continuous)
            )
            .frame(maxWidth: 1080)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            .padding(.bottom, 54)
        }
        .opacity(model.visible ? 1 : 0)
        .animation(.easeOut(duration: 0.2), value: model.calls.count)
        .animation(.easeOut(duration: 0.15), value: model.user)
        .animation(.easeOut(duration: 0.15), value: model.voice.isEmpty)
    }
}
