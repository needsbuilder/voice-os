import Foundation

/// 로컬 코어(Qwen 커널, AutoRAG, 맥 조작 도구)와의 연결. 끊기면 다시 붙는다.
final class CoreLink: NSObject, URLSessionWebSocketDelegate {
    private let url: URL
    private var session: URLSession!
    private var task: URLSessionWebSocketTask?
    private var open = false

    var onEvent: (([String: Any]) -> Void)?
    var onOpen: (() -> Void)?
    var onClose: (() -> Void)?

    init(port: Int) {
        url = URL(string: "ws://127.0.0.1:\(port)/ws")!
        super.init()
        session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
    }

    func connect() {
        let task = session.webSocketTask(with: url)
        task.maximumMessageSize = 16 * 1024 * 1024
        self.task = task
        task.resume()
        receive(task)
    }

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            guard let self, task === self.task else { return }
            switch result {
            case .success(let message):
                var data: Data?
                switch message {
                case .string(let text): data = text.data(using: .utf8)
                case .data(let raw): data = raw
                @unknown default: break
                }
                if let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                    self.onEvent?(json)
                }
                self.receive(task)
            case .failure:
                self.retry()
            }
        }
    }

    private func retry() {
        guard task != nil else { return }
        task = nil
        if open {
            open = false
            onClose?()
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.connect() }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        open = true
        onOpen?()
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        if webSocketTask === task { retry() }
    }

    func send(_ event: [String: Any]) {
        guard open, let task,
              let data = try? JSONSerialization.data(withJSONObject: event),
              let text = String(data: data, encoding: .utf8)
        else { return }
        task.send(.string(text)) { _ in }
    }
}
