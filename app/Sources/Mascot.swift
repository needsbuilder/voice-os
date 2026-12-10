import SwiftUI

/// Voice OS의 마스코트: 귀가 달린 꼬마 맥. 한 가지 색의 덩어리에 흰 눈 두 개뿐이고 입은 없다.
/// 눈이 곧 상태 표시다. 들을 때는 커지고, 생각할 때는 굴리고, 말할 때는 통통 뛴다.
struct Mascot: View {
    /// 몸짓에 따라 눈을 따로 정하고 싶을 때
    enum Mood: Equatable {
        case auto
        case closed
        case happy
        case look(CGFloat)
    }

    let phase: Phase
    let level: CGFloat
    var mood: Mood = .auto

    static let body = Color(red: 0.55, green: 0.48, blue: 1.0)

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            Canvas { g, size in
                // 100x100 좌표로 그린 뒤 크기에 맞춘다
                let scale = min(size.width, size.height) / 100
                g.translateBy(x: (size.width - 100 * scale) / 2, y: (size.height - 100 * scale) / 2)
                g.scaleBy(x: scale, y: scale)
                let color = phase == .offline ? Mascot.body.opacity(0.45) : Mascot.body
                let join = StrokeStyle(lineWidth: 7, lineJoin: .round)

                // 귀 둘
                for ear in [[CGPoint(x: 20, y: 33), CGPoint(x: 25, y: 11), CGPoint(x: 43, y: 29)],
                            [CGPoint(x: 80, y: 33), CGPoint(x: 75, y: 11), CGPoint(x: 57, y: 29)]] {
                    var path = Path()
                    path.addLines(ear)
                    path.closeSubpath()
                    g.fill(path, with: .color(color))
                    g.stroke(path, with: .color(color), style: join)
                }
                // 몸(모니터)과 발
                g.fill(Path(roundedRect: CGRect(x: 11, y: 26, width: 78, height: 57), cornerRadius: 18, style: .continuous), with: .color(color))
                g.fill(Path(roundedRect: CGRect(x: 25, y: 79, width: 15, height: 13), cornerRadius: 5.5), with: .color(color))
                g.fill(Path(roundedRect: CGRect(x: 60, y: 79, width: 15, height: 13), cornerRadius: 5.5), with: .color(color))

                // 눈
                let eye = eyes(t)
                for center in [CGPoint(x: 38 + eye.dx, y: 54 + eye.dyLeft), CGPoint(x: 62 + eye.dx, y: 54 + eye.dyRight)] {
                    var layer = g
                    layer.translateBy(x: center.x, y: center.y)
                    layer.rotate(by: .degrees(eye.tilt))
                    let rect = CGRect(x: -eye.width / 2, y: -eye.height / 2, width: eye.width, height: eye.height)
                    layer.fill(Path(roundedRect: rect, cornerRadius: min(eye.width, eye.height) / 2), with: .color(.white))
                }
            }
        }
    }

    private struct Eyes {
        var width: CGFloat = 10
        var height: CGFloat = 19
        var dx: CGFloat = 0
        var dyLeft: CGFloat = 0
        var dyRight: CGFloat = 0
        var tilt: Double = 9
    }

    private func eyes(_ t: Double) -> Eyes {
        var eye = Eyes()
        switch mood {
        case .closed:
            eye.width = 13; eye.height = 3.5; eye.tilt = 0
            return eye
        case .happy:
            eye.width = 12; eye.height = 6; eye.tilt = 0; eye.dyLeft = -2; eye.dyRight = -2
            return eye
        case .look(let dx):
            eye.dx = dx
            return eye
        case .auto:
            break
        }
        switch phase {
        case .offline:
            // 자는 눈
            eye.width = 13; eye.height = 4; eye.tilt = 0
        case .idle:
            // 가끔 깜빡인다
            let cycle = t.truncatingRemainder(dividingBy: 4.2)
            if cycle < 0.13 { eye.height = 3; eye.tilt = 0 }
        case .hearing:
            // 귀 기울이는 큰 눈, 목소리가 커지면 더 커진다
            eye.height = 21 + min(1, level * 3.2) * 6
            eye.width = 11
            eye.tilt = 0
        case .thinking:
            // 눈을 굴린다
            eye.dx = CGFloat(sin(t * 3.4)) * 5
            eye.dyLeft = -3; eye.dyRight = -3
            eye.height = 15
        case .working:
            // 가늘게 뜨고 좌우로 살핀다
            eye.dx = CGFloat(sin(t * 5)) * 6
            eye.height = 9; eye.width = 11; eye.tilt = 0
        case .speaking:
            // 말소리에 맞춰 통통 뛴다
            eye.dyLeft = CGFloat(sin(t * 9)) * 2.6
            eye.dyRight = CGFloat(sin(t * 9 + 1.6)) * 2.6
            eye.height = 17 + CGFloat(sin(t * 9)) * 2
        }
        return eye
    }
}
